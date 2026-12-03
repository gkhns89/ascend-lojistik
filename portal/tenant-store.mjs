import {openPortalDatabase} from './database.mjs';
import {base32,verifyTotp,secretVault} from './security.mjs';
import {createHash} from 'node:crypto';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import {customerRoles,MODULES,moduleForCollection,permissionsFor,sanitizePermissions,staffView,staffWrite} from './permissions.mjs';
import {normalizeTransport,NOTIFY_FLAGS,TRANSPORT_EVENTS} from './transport.mjs';
import {rejectNewMarkup} from './text-guard.mjs';
import {normalizeLedger} from './ledger.mjs';
import {normalizeShareholders,normalizeShareTransfers} from './shares.mjs';
const hash=(password,salt)=>scryptSync(password,salt,32).toString('hex');
// Kullanici sifresinin en kisa uzunlugu. Kaba kuvvete karsi asil koruma
// kademeli kilitlenme (bes hatali denemede 15 dakika) ve scrypt ozetidir.
export const MIN_PASSWORD_LENGTH=8;
const pick=(obj,keys)=>Object.fromEntries(keys.filter(k=>obj[k]!==undefined).map(k=>[k,obj[k]]));
const publicLogistics=['id','fileNo','direction','shipper','consignee','country','packages','weight','loadingDate','departureIssued','departureDate','arrivalDate','plate','billNo','containerNo','goods','originalDocs','reg','warehouse','warehouseNo','salePrice','financeCurrency','currency','value','paymentDate','customs','doc'];
const publicNcts=['id','no','date','sender','receiver','origin','packages','gross','destCustoms','items'];
const publicNctsFields=['nctsNo','nctsFormDate','nSender','field_4','field_5','nReceiver','field_9','field_10','field_16','field_17','nOriginCountry','nTotalPackages','nGross','field_21','field_22','nDestCustoms','field_30','field_31','nValueCurrency','field_32','field_33','field_34'];
export async function createTenantStore(path,options={}){
 let state={users:[],companies:[],shipments:[],ncts:[],transport:[],ledger:[],shareholders:[],shareTransfers:[]};
 const database=await openPortalDatabase(path,options),vault=await secretVault(path);let revision=database.current()?.revision??-1;if(database.current())state=JSON.parse(database.current().body);
 // Ic Nakliye sonradan eklendi; onceki surumlerin kaydinda bu anahtar yoktur.
 if(!Array.isArray(state.transport))state.transport=[];
 // Cari sunucuya 10 Kasim 2026'da tasindi; onceki kayitlarda bu anahtar yoktur.
 if(!Array.isArray(state.ledger))state.ledger=[];
 // Pay sahipleri ve aktarimlari 10 Kasim 2026'da eklendi.
 if(!Array.isArray(state.shareholders))state.shareholders=[];
 if(!Array.isArray(state.shareTransfers))state.shareTransfers=[];
 function user(data){const salt=randomBytes(16).toString('hex');return {...pick(data,['username','name','role','companyId','companyName','active','email',...NOTIFY_FLAGS]),salt,passwordHash:hash(data.password,salt)};}
 // Ilk acilista tek bir yonetici olusturulur ve parolasi cagirandan gelir.
 // Uretimde bu deger PORTAL_BOOTSTRAP_PASSWORD'dur (bkz. server.mjs); boylece
 // depoda saklanan sabit bir parola production'a hic sizmaz. Yonetici kendi
 // parolasini belirledigi anda saklanan ozet degisir ve bootstrap degeri
 // kendiliginden gecersizlesir; ayrica bir islem gerekmez.
 //
 // Parola verilmezse demo hesaplar kurulur. Bu yol yalnizca testler icindir:
 // server.mjs bootstrap parolasi olmadan baslamayi reddeder.
 if(!state.users.length){
  const bootstrap=options.bootstrapPassword;
  if(bootstrap){
   state.users=[user({username:'ascend lojistik',name:'Ascend Lojistik',email:'info@ascendlojistik.com',role:'Yönetici',password:bootstrap,active:true})];
   state.companies=[];
  }else{
   state.users=[user({username:'yonetici.demo',name:'Demo Yönetici',role:'Yönetici',password:'AscendDemo!2026',active:true}),user({username:'personel.demo',name:'Demo Personel',role:'Operasyon',password:'AscendDemo!2026',active:true}),user({username:'musteri.demo',name:'Demo Müşteri',role:'Görüntüleme',companyId:'demo-anadolu',password:'AscendDemo!2026',active:true})];
   state.companies=[{id:'demo-anadolu',name:'DEMO Anadolu Dış Ticaret Ltd. Şti.'}];
  }
 }
 function bind(record,module){if(Array.isArray(record.customerCompanyIds))return record;const names=module==='ncts'?[record.sender,record.receiver]:[record.shipper,record.consignee];return {...record,customerCompanyIds:state.companies.filter(c=>names.includes(c.name)).map(c=>String(c.id||c.name))};}
 state.shipments=state.shipments.map(r=>bind(r,'shipments'));state.ncts=state.ncts.map(r=>bind(r,'ncts'));
 function persist(actor='system',detail={}){revision=database.save(state,revision,actor,detail);return Promise.resolve();}
 if(!database.current())await persist();const sessions=new Map(),failures=new Map(),enrollments=new Map();
 const fingerprint=u=>u.passwordHash+'|'+u.role+'|'+u.companyId+'|'+u.active;
 const visibleUser=u=>pick(u,['username','name','role','companyId','companyName','email','active','permissions',...NOTIFY_FLAGS]);
 function principal(req){const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('ascend_sid='))?.slice(11);const session=sessions.get(token);if(!session||session.expires<Date.now())return null;return state.users.find(u=>u.username===session.username&&u.active&&fingerprint(u)===session.fingerprint)||null;}
 function own(u,r,module){if(!customerRoles.has(u.role))return true;if(!u.companyId)return false;const c=state.companies.find(c=>String(c.id||c.name)===u.companyId);if(!c)return false;const ids=r.customerCompanyIds;if(Array.isArray(ids))return ids.includes(u.companyId);return false;}
 // Sunucudan cikan her kayit buradan gecer: sayfaya gomulen veri, belgeler,
 // bildirimler ve yuklemeler. Modul erisimi yoksa liste bostur; finans
 // yetkisi yoksa o modulun finans alanlari silinir (bkz. permissions.mjs).
 function records(u,module){const key=moduleForCollection(module);const permission=key&&permissionsFor(u)[key];if(!permission?.access)return [];return state[module].filter(r=>own(u,r,module)).map(r=>{if(customerRoles.has(u.role)){if(module==='shipments')return pick(r,publicLogistics);return {...pick(r,publicNcts),fields:pick(r.fields||{},publicNctsFields)};}return staffView(r,permissionsFor(u),key);});}
 function data(u){const companies=customerRoles.has(u.role)?state.companies.filter(c=>String(c.id||c.name)===u.companyId).map(c=>pick(c,['id','name','shortName','country','address'])):state.companies;return {revision,user:{...visibleUser(u),permissions:permissionsFor(u),twoFactorEnabled:!!u.totpSecret},companies,shipments:records(u,'shipments'),ncts:records(u,'ncts'),transport:records(u,'transport'),ledger:u.role==='Yönetici'?state.ledger:[],shareholders:u.role==='Yönetici'?state.shareholders:[],shareTransfers:u.role==='Yönetici'?state.shareTransfers:[],users:u.role==='Yönetici'?state.users.map(visibleUser):[]};}
 let stateAuditChanges=[];
 async function sync(u,body){
 stateAuditChanges=[];
 for(const collection of ['companies','shipments','ncts','transport','ledger','shareholders','shareTransfers','users'])if(Array.isArray(body[collection]))for(const row of body[collection]){const id=row.id||row.fileNo||row.no||row.username||row.name;const old=state[collection].find(x=>(x.id||x.fileNo||x.no||x.username||x.name)===id)||{};const fields=Object.keys(row).filter(k=>!['password','salt','passwordHash','totpSecret','lastTotpStep'].includes(k)&&JSON.stringify(row[k])!==JSON.stringify(old[k]));if(fields.length)stateAuditChanges.push({collection,id,fields,...(collection==='users'?{}:{before:pick(old,fields),after:pick(row,fields)})});}

 if(customerRoles.has(u.role))throw Object.assign(Error('Yetkisiz'),{status:403});
 if(u.role!=='Yönetici'){
 if(body.users||body.ledger!==undefined||body.shareholders!==undefined||body.shareTransfers!==undefined)throw Object.assign(Error('Yetkisiz'),{status:403});
 const cleaned={},granted=permissionsFor(u);
 for(const key of ['shipments','ncts','transport'])if(body[key]){
 const module=moduleForCollection(key);
 // Erisimi olmayan modula yazma reddedilir; sessizce yok sayilsaydi arayuz
 // 'kaydedildi' der, kullanici verisinin kayboldugunu fark etmezdi.
 if(!granted[module].access)throw Object.assign(Error('Bu modüle erişim yetkiniz yok: '+MODULES[module].label),{status:403});
 cleaned[key]=state[key].map(r=>({...r}));
 for(const incoming of body[key]){const id=incoming.id||incoming.fileNo||incoming.no;if(!id)throw Error('Dosya no gerekli');const index=cleaned[key].findIndex(r=>(r.id||r.fileNo||r.no)===id);const safe=staffWrite(incoming,module,granted);if(index<0)cleaned[key].push(safe);else cleaned[key][index]={...cleaned[key][index],...safe};}
 }
 if(body.companies)cleaned.companies=body.companies;
 body=cleaned;
 }
// Yeni ya da degisen metinde '<' kabul edilmez (bkz. text-guard.mjs).
for(const key of ['companies','shipments','ncts','transport','ledger','shareholders','shareTransfers','users'])rejectNewMarkup(key,body[key],state[key]);
if(body.transport!==undefined)body.transport=normalizeTransport(body.transport,state.transport);
// Cari kaydi degistirilemez; silinen kayit icerigiyle denetim gunlugune yazilir.
if(body.ledger!==undefined){const {rows,removed}=normalizeLedger(body.ledger,state.ledger);for(const r of removed)stateAuditChanges.push({collection:'ledger',id:r.id,removed:r});state.ledger=rows;}
// Pay sahipleri ve aktarimlari birlikte dogrulanir: aktarim tanimli bir pay
// sahibine yapilir, aktarimi olan pay sahibi silinemez (pasife alinir).
if(body.shareholders!==undefined||body.shareTransfers!==undefined){
const holders=body.shareholders!==undefined?normalizeShareholders(body.shareholders,state.shareholders):{rows:state.shareholders,removed:[]};
const kept=body.shareTransfers!==undefined?body.shareTransfers:state.shareTransfers;
for(const h of holders.removed)if(Array.isArray(kept)&&kept.some(t=>t?.holderId===h.id))throw Error('Aktarımı olan pay sahibi silinemez; pasife alın.');
const transfers=normalizeShareTransfers(kept,state.shareTransfers,holders.rows);
for(const r of holders.removed)stateAuditChanges.push({collection:'shareholders',id:r.id,removed:r});
for(const r of transfers.removed)stateAuditChanges.push({collection:'shareTransfers',id:r.id,removed:r});
state.shareholders=holders.rows;state.shareTransfers=transfers.rows;}
for(const key of ['companies','shipments','ncts','transport'])if(body[key]!==undefined){if(!Array.isArray(body[key]))throw Error('Invalid data');if(key==='companies'){for(const account of state.users){const previous=state.companies.find(c=>String(c.id||c.name)===account.companyId);const replacement=previous&&body[key].find(c=>c.name===previous.name);if(replacement)account.companyId=String(replacement.id||replacement.name);}}if(key==='companies'){const ids=new Set(),names=new Set();for(const c of body[key]){for(const contact of c.contacts||[]){if(contact.transportModes!==undefined&&(!Array.isArray(contact.transportModes)||contact.transportModes.some(mode=>!['Hava','Kara','Deniz','Demiryolu'].includes(mode))))throw Error('Geçersiz taşıma türü seçimi');}if(c.isCarrier&&(!(c.serviceCountries||[]).length||!(c.contacts||[]).some(x=>(x.transportModes||[x.transportMode]).some(mode=>['Hava','Kara','Deniz','Demiryolu'].includes(mode))&&/^\S+@\S+\.\S+$/.test(x.email||''))))throw Error('Acente hizmet ülkesi ve birim e-postası gerekli');const id=String(c.id||c.name),name=String(c.name||'').trim().toLocaleLowerCase('tr');if(!id||!name||ids.has(id)||names.has(name))throw Error('Firma kimliği ve unvanı benzersiz olmalı');ids.add(id);names.add(name);}}state[key]=body[key];if(key==='shipments'||key==='ncts')state[key]=state[key].map(r=>bind(r,key));}
 if(body.users){if(new Set(body.users.map(v=>v.username)).size!==body.users.length)throw Error('Kullanıcı adları benzersiz olmalı');if(!Array.isArray(body.users))throw Error('Invalid users');const withPermissions=(record,v,old)=>{const sent=v.permissions!==undefined?v.permissions:old?.permissions;const permissions=sanitizePermissions(v.role,sent);const result={...record};delete result.permissions;if(permissions)result.permissions=permissions;return result;};
 const next=body.users.map(v=>{const old=state.users.find(x=>x.username===v.username);for(const flag of NOTIFY_FLAGS)if(v[flag]!==undefined&&typeof v[flag]!=='boolean')throw Error('Bildirim tercihi evet/hayır olmalı');if(v.active&&customerRoles.has(v.role)&&!state.companies.some(c=>String(c.id||c.name)===v.companyId))throw Error('Firma seçimi zorunlu');if(!['Yönetici','Operasyon','Finans','Görüntüleme','Müşteri'].includes(v.role))throw Error('Geçersiz rol');if(v.password){if(v.password.length<MIN_PASSWORD_LENGTH)throw Error('Şifre en az '+MIN_PASSWORD_LENGTH+' karakter olmalı');return withPermissions(user(v),v,old);}if(!old)throw Error('Şifre gerekli');return withPermissions({...old,...pick(v,['name','email','role','active','companyId','companyName',...NOTIFY_FLAGS])},v,old);});if(!next.some(v=>v.username===u.username&&v.active&&v.role==='Yönetici'))throw Error('Kendi yönetici erişiminiz kaldırılamaz');state.users=next;}
 await persist(u.username,{collections:Object.keys(body).filter(k=>k!=='_revision'),changes:stateAuditChanges});}

 async function security(action,u,body={}){
 const admin=()=>{if(u?.role!=='Yönetici')throw Object.assign(Error('Yetkisiz'),{status:403});};
 const revoke=username=>{for(const [key,value] of sessions)if(value.username===username)sessions.delete(key);};
 if(action==='reset-complete'){
 const tokenHash=createHash('sha256').update(String(body.token||'')).digest('hex');const row=database.db.prepare('SELECT * FROM resets WHERE token_hash=? AND expires>?').get(tokenHash,Date.now());if(!row||String(body.password||'').length<MIN_PASSWORD_LENGTH)throw Error('Geçersiz bağlantı veya en az '+MIN_PASSWORD_LENGTH+' karakterli şifre gerekli.');const target=state.users.find(x=>x.username===row.username);if(!target)throw Error('Geçersiz bağlantı');const updated=user({...target,password:body.password});Object.assign(target,{salt:updated.salt,passwordHash:updated.passwordHash});database.db.prepare('DELETE FROM resets WHERE username=?').run(target.username);await persist(target.username,{security:'password.reset'});revoke(target.username);return {};
 }
 if(!u)throw Object.assign(Error('Giriş gerekli'),{status:401});
 if(action==='reset-create'){admin();const target=state.users.find(x=>x.username===body.username&&x.active);if(!target)throw Error('Kullanıcı bulunamadı');const token=randomBytes(32).toString('hex');database.db.prepare('INSERT INTO resets VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),target.username,Date.now()+15*60000);database.audit(u.username,'password.reset-issued',{username:target.username});return {token,expiresMinutes:15};}
 if(action==='totp-start'){if(!timingSafeEqual(Buffer.from(hash(String(body.password||''),u.salt),'hex'),Buffer.from(u.passwordHash,'hex')))throw Error('Mevcut şifreni doğrula');if(u.totpSecret&&verifyTotp(vault.decrypt(u.totpSecret),body.code,u.lastTotpStep)===null)throw Error('Mevcut doğrulama kodu gerekli');const secret=base32(randomBytes(20));enrollments.set(u.username,{secret,expires:Date.now()+10*60000});return {secret,uri:'otpauth://totp/Ascend:'+encodeURIComponent(u.username)+'?secret='+secret+'&issuer=Ascend'};}
 if(action==='totp-confirm'){const pending=enrollments.get(u.username);const step=pending&&pending.expires>Date.now()?verifyTotp(pending.secret,body.code):null;if(step===null)throw Error('Doğrulama kodu geçersiz');u.totpSecret=vault.encrypt(pending.secret);u.lastTotpStep=step;enrollments.delete(u.username);await persist(u.username,{security:'totp.enabled'});return {};}
 if(action==='setup'){admin();if(String(body.password||'').length<MIN_PASSWORD_LENGTH)throw Error('Şifre en az '+MIN_PASSWORD_LENGTH+' karakter olmalı');if(state.users.some(x=>x.username==='ascend lojistik'&&x.active))throw Error('Gerçek yönetici zaten kurulmuş');state.users.push(user({username:'ascend lojistik',name:'Ascend Lojistik',email:'info@ascendlojistik.com',role:'Yönetici',active:true,password:body.password}));state.users.forEach(x=>{if(x.username.endsWith('.demo')||x.username==='demo')x.active=false;});await persist(u.username,{security:'real-admin.activated'});sessions.clear();return {};}
 throw Error('Geçersiz işlem');
 }
 let mutations=Promise.resolve();
 // Yeni Ic Nakliye kaydinda e-posta alacak kisiler: yoneticinin Kullanici
 // Yonetimi'nde isaretledigi, aktif, gecerli e-postasi olan ve Ic Nakliye
 // erisimi suren kullanicilar. Erisimi sonradan kapanan kisi isaretli kalsa
 // bile e-posta almaz. Kaydi acan kisiye kendi kaydi bildirilmez.
 function transportSubscribers(except,flag='notifyTransport'){if(!NOTIFY_FLAGS.includes(flag))throw Error('Bilinmeyen bildirim');return state.users.filter(x=>x.active&&x[flag]===true&&x.username!==except&&!customerRoles.has(x.role)&&permissionsFor(x).transport?.access&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(x.email||'').trim())).map(x=>({username:x.username,name:x.name,email:String(x.email).trim().toLowerCase()}));}
 return {principal,data,records,database,security,transportSubscribers,revision:()=>revision,close:()=>database.close(),async sync(u,b){const operation=mutations.then(async()=>{const before=structuredClone(state);try{if(b._revision!==undefined&&b._revision!==revision)throw Object.assign(Error('Kayıt başka bir oturumda değişti. Sayfayı yenileyin.'),{status:409});await sync(u,b);}catch(e){state=before;throw e;}
 // Bildirim icin cagirana doner (bkz. operations): yeni acilan Ic Nakliye
 // kayitlari ve bu kayitta 'Cikabilir' / 'Arac hazir' isareti yeni konan
 // kayitlar. Isaretin kaldirilmasi bildirilmez.
 const known=new Map(before.transport.map(r=>[r.id,r]));
 const created=state.transport.filter(r=>!known.has(r.id)).map(r=>({...r}));
 const marked=[];for(const r of state.transport)for(const event of TRANSPORT_EVENTS)if(r[event]&&r[event]!==known.get(r.id)?.[event])marked.push({event,record:{...r}});
 return {created,marked};});mutations=operation.catch(()=>{});return operation;},login(username,password,code){
 const attempts=failures.get(username);if(attempts?.until>Date.now()&&attempts.count>=5)throw Object.assign(Error('Çok fazla deneme. 15 dakika sonra tekrar deneyin.'),{status:429});
 const u=state.users.find(u=>u.username===username&&u.active);
 const valid=u&&timingSafeEqual(Buffer.from(hash(password,u.salt),'hex'),Buffer.from(u.passwordHash,'hex'));
 let step=null;if(valid&&u.totpSecret)step=verifyTotp(vault.decrypt(u.totpSecret),code,u.lastTotpStep);
 if(!valid||(u.totpSecret&&step===null)){const previous=attempts?.until>Date.now()?attempts.count:0;failures.set(username,{count:previous+1,until:Date.now()+15*60000});database.audit(username,'login.failed');return null;}
 failures.delete(username);if(step!==null){u.lastTotpStep=step;persist(u.username,{security:'totp.login'});}
 const token=randomBytes(32).toString('hex');sessions.set(token,{username,expires:Date.now()+8*3600000,fingerprint:fingerprint(u)});database.audit(username,'login.success');return {token,user:visibleUser(u)};
},logout(req){const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('ascend_sid='))?.slice(11);sessions.delete(token);},customer:u=>customerRoles.has(u?.role)};
}
