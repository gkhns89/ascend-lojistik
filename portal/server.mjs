import {mailImportService} from './mail-import.mjs';
import {monitoring} from './monitoring.mjs';
import {offerService} from './offers.mjs';
import {createMailTransport} from './smtp-transport.mjs';
import {createDriveUploader} from './drive-backup.mjs';
import {quoteService} from './quotes.mjs';
import {portalOperations} from './operations.mjs';
import { createTenantStore } from './tenant-store.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, timingSafeEqual } from 'node:crypto';
import { permissionsFor } from './permissions.mjs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const assets = new Map([
  ['/quote-volume.mjs','quote-volume.mjs'],
  ['/quote-center.html','quote-center.html'],
  ['/offer-center.html','offer-center.html'],
  ['/monitor-center.html','monitor-center.html'],
  ['/mail-import.html','mail-import.html'],
  ['/control-center.html','control-center.html'],
  ['/world-countries.svg','world-countries.svg'],
  ['/tenant-bridge.js','tenant-bridge.js'],
  ['/portal-shell.js','portal-shell.js'],
  ['/portal-shell.css','portal-shell.css'],
  ['/portal-theme.css','portal-theme.css'],
  ['/ascend-logo-dark.svg','ascend-logo-dark.svg'],
  ['/ascend-logo-light.svg','ascend-logo-light.svg'],
  ['/dm-sans-0.ttf','dm-sans-0.ttf'],
  ['/dm-sans-1.ttf','dm-sans-1.ttf'],
  ['/dm-sans-2.ttf','dm-sans-2.ttf'],
  ['/dm-sans-3.ttf','dm-sans-3.ttf'],
  ['/manrope-0.ttf','manrope-0.ttf'],
  ['/manrope-1.ttf','manrope-1.ttf'],
  ['/manrope-2.ttf','manrope-2.ttf'],
  ['/manrope-3.ttf','manrope-3.ttf'],
  ['/portal-fonts.css','portal-fonts.css'],
  ['/portal-theme.js','portal-theme.js'],
  ['/space-grotesk-0.ttf','space-grotesk-0.ttf'],
  ['/space-grotesk-1.ttf','space-grotesk-1.ttf'],
  ['/space-grotesk-2.ttf','space-grotesk-2.ttf'],
  ['/role-preview.html','role-preview.html'],
  ['/portal-design.css','portal-design.css'],
  ['/portal-reports.js','portal-reports.js'],
  ['/world-map.svg','world-map.svg'],
  ['/shared-portal.js', 'shared-portal.js'],
  ['/notification-templates.js', 'notification-templates.js'],
  ['/account-ledger.js', 'account-ledger.js'],
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/01_NCTS_BRANDED_v15.html', '01_NCTS_BRANDED_v15.html'],
  ['/ic-nakliye.html', 'ic-nakliye.html'],
  ['/finans.html', 'finans.html'],
  ['/finance-center.js', 'finance-center.js'],
  ['/data-table.css', 'data-table.css'],
  ['/data-table.js', 'data-table.js'],
  ['/02_LOJISTIK_PORTAL_BRANDED_v14.html', '02_LOJISTIK_PORTAL_BRANDED_v14.html'],
  ['/03_KULLANICI_YONETIMI.html', '03_KULLANICI_YONETIMI.html'],
  ['/ascend_logo_correct.png', 'ascend_logo_correct.png'],
]);
const digest = (value) => createHash('sha256').update(value).digest();

export async function createPortalServer(env = process.env) {
  // Portalin acik olup olmadigi. Yeni ad PORTAL_ENABLED; eski
  // PORTAL_PREVIEW_ENABLED gecis icin hala okunur. Yeni ad verilmisse o kazanir.
  const preview = (env.PORTAL_ENABLED ?? env.PORTAL_PREVIEW_ENABLED) === 'true';
  const publicOrigin=env.PORTAL_PUBLIC_ORIGIN||'';
  if(publicOrigin){const url=new URL(publicOrigin);if(url.protocol!=='https:'||url.origin!==publicOrigin)throw Error('PORTAL_PUBLIC_ORIGIN must be an HTTPS origin without a path.');}
  const secureCookie=publicOrigin?'; Secure':'';
  const username = env.PORTAL_PREVIEW_USER ?? '';
  const password = env.PORTAL_PREVIEW_PASSWORD ?? '';
  // Eski onizleme kapisi (Basic auth) secimlidir. Gercek kimlik dogrulama
  // giris ekranindadir. Kapi yalniz PORTAL_PREVIEW_REQUIRE_AUTH=true iken ya
  // da kullanici adi/parola tanimliyken calisir; =false her durumda kapatir.
  // Hicbir degisken yoksa kapi kapalidir: tek bir degiskenin silinmesi
  // portalin acilmasini engellememeli (10 Kasim 2026'da kimlikler silindi).
  const gateSetting = env.PORTAL_PREVIEW_REQUIRE_AUTH;
  const requireGate = gateSetting === 'false' ? false : gateSetting === 'true' || Boolean(username || password);
  if (preview && requireGate && (!username || username.includes(':') || password.length < 24)) {
    throw new Error('Preview requires a username without a colon and a password of at least 24 characters.');
  }
  // Read the complete release before declaring readiness. Never serve arbitrary paths.
  const files = new Map();
  if (preview) {
    for (const name of new Set(assets.values())) {
      files.set(name, await readFile(new URL(`./prototype/${name}`, import.meta.url)));
    }
  }
  // Ilk yoneticinin parolasi cevre degiskeninden gelir; depoda sabit bir
  // kimlik bilgisi tutulmaz. Yalnizca veritabani bos oldugunda kullanilir ve
  // yonetici kendi parolasini belirleyince kendiliginden gecersizlesir.
  // Veriyi kaliciya yazan her kurulum bootstrap parolasi vermek zorundadir;
  // aksi halde demo hesaplarla acilirdi ve o hesaplarin parolasi acik depoda
  // yaziyor. Kalici dosyasi olmayan ornekler (testler, gecici deneme) eski
  // demo fixture'lariyla calismaya devam eder.
  const bootstrapPassword = env.PORTAL_BOOTSTRAP_PASSWORD ?? '';
  if (env.PORTAL_DATA_FILE && bootstrapPassword.length < 16) {
    throw new Error('PORTAL_BOOTSTRAP_PASSWORD en az 16 karakter olmalidir; ilk yonetici bu parolayla olusturulur.');
  }
  const tenants=await createTenantStore(env.PORTAL_DATA_FILE,{
    backupDirectory:env.PORTAL_BACKUP_DIRECTORY,
    backupIntervalHours:env.PORTAL_BACKUP_INTERVAL_HOURS,
    driveUploader:createDriveUploader(env),
    ...(bootstrapPassword?{bootstrapPassword}:{}),
  });
  // Yonetici parolasini unuttugunda tek cikis yolu. Sifirlama jetonunu normalde
  // oturum acmis bir yonetici uretir; kimse giremiyorsa o kapi kapalidir. Railway'de
  // PORTAL_RECOVERY=true verilince acilista tek aktif yoneticiye 15 dakikalik bir
  // jeton uretilir ve dagitim gunlugune yazilir. Gunluge parola degil jeton duser;
  // yeni parolayi kullanici control-center.html uzerinden kendisi belirler.
  // Bu yol yetki sinirini genisletmez: degiskeni yazabilen kisi zaten kodu ve
  // ortami degistirebiliyor. Islem denetim gunlugune de yazilir.
  // Kurtarma bittikten sonra degisken KALDIRILMALIDIR.
  if(env.PORTAL_RECOVERY==='true'){
    try{
      const system={username:'system',role:'Yönetici'};
      const admins=tenants.data(system).users.filter(x=>x.active&&x.role==='Yönetici');
      const wanted=String(env.PORTAL_RECOVERY_USERNAME||'').trim();
      const target=wanted?admins.find(x=>x.username===wanted):(admins.length===1?admins[0]:null);
      if(!target){
        console.warn('[kurtarma] Hedef secilemedi. Aktif yoneticiler: '+(admins.map(x=>x.username).join(', ')||'(yok)')+'. PORTAL_RECOVERY_USERNAME ile birini secin.');
      }else{
        const {token,expiresMinutes}=await tenants.security('reset-create',system,{username:target.username});
        console.warn('[kurtarma] Kullanici adi: '+target.username);
        console.warn('[kurtarma] Jeton ('+expiresMinutes+' dakika gecerli): '+token);
        console.warn('[kurtarma] control-center.html > Sifre sifirla bolumune bu jetonu ve yeni parolani gir (en az 8 karakter).');
        console.warn('[kurtarma] Bittiginde PORTAL_RECOVERY degiskenini SIL.');
      }
    }catch(error){
      // Kurtarma basarisiz olsa bile portal ayaga kalkmali.
      console.warn('[kurtarma] Jeton uretilemedi: '+error.message);
    }
  }
  const operations=portalOperations(tenants),quotes=quoteService(tenants),offers=offerService(tenants),monitor=monitoring(tenants),mailImports=mailImportService(tenants,quotes,offers),intakeLimits=new Map();
  const mailTransport=createMailTransport(env);let mailTimer;if(mailTransport){mailTimer=setInterval(()=>operations.deliver(mailTransport).catch(()=>tenants.database.audit('system','mail.worker-failed')),60000);mailTimer.unref();}
  // Hiz siniri icin ziyaretcinin adresi. Railway'de TCP adresi Railway'in
  // vekil sunucusudur; tum ziyaretciler ayni sayaci paylasirdi. Railway'in
  // kenar vekili X-Real-IP'yi gercek istemci adresiyle doldurur ve
  // istemcinin gonderdigi kopyanin uzerine yazar (X-Forwarded-For icin bu
  // garanti yok). Railway her konteynere RAILWAY_ENVIRONMENT_ID verir; o
  // yokken (yerel, test) basliga guvenilmez, yoksa sahte baslikla sinir
  // asilirdi. PORTAL_CLIENT_IP_HEADER baska bir vekil icin basligi secer.
  const clientIpHeader=String(env.PORTAL_CLIENT_IP_HEADER||(env.RAILWAY_ENVIRONMENT_ID?'x-real-ip':'')).trim().toLowerCase();
  const clientAddress=(req)=>{const value=clientIpHeader?req.headers[clientIpHeader]:'';const first=String(Array.isArray(value)?value[0]:value||'').trim().slice(0,64);return first||req.socket.remoteAddress||'';};
  const expected = digest(`Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`);
  const server=createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if(publicOrigin)res.setHeader('Strict-Transport-Security','max-age=31536000');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    const send = (status, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': type });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (!['GET', 'HEAD'].includes(req.method) && !req.url.startsWith('/api/tenant/')&&!req.url.startsWith('/api/quote-request')) {
      res.setHeader('Allow', 'GET, HEAD');
      return send(405, 'Method not allowed');
    }
    let pathname;
    try { pathname = new URL(req.url, 'http://localhost').pathname; }
    catch { return send(400, 'Bad request'); }
    if (pathname === '/healthz') return send(200, '{"status":"ok"}', 'application/json');
    if (pathname === '/robots.txt') return send(200, 'User-agent: *\nDisallow: /\n');
    if (!preview) return send(503, 'Portal önizlemesi kapalı.');
    if(pathname==='/api/quote-request'){
      const origin=env.PORTAL_QUOTE_ORIGIN||'https://www.ascendlojistik.com';
      if(env.PORTAL_PUBLIC_QUOTES!=='true')return send(503,JSON.stringify({error:'Teklif bağlantısı henüz etkin değil.'}),'application/json');
      if(req.headers.origin&&req.headers.origin!==origin)return send(403,'Origin denied');
      res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Content-Type');res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
      if(req.method==='OPTIONS')return send(204,'');if(req.method!=='POST')return send(405,'Method not allowed');
      const key=clientAddress(req),now=Date.now();
      if(intakeLimits.size>1000)for(const [k,v] of intakeLimits)if(v.until<=now)intakeLimits.delete(k);
      const prior=intakeLimits.get(key),live=prior&&prior.until>now;
      if(live&&prior.count>=10)return send(429,JSON.stringify({error:'Çok fazla talep. Daha sonra tekrar deneyin.'}),'application/json');
      intakeLimits.set(key,{count:(live?prior.count:0)+1,until:live?prior.until:now+3600000});
      try{let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>30000)return send(413,'Too large');}const result=quotes.intake(JSON.parse(raw));return send(201,JSON.stringify(result),'application/json');}catch(e){return send(400,JSON.stringify({error:e.message}),'application/json');}
    }
    if (requireGate && !timingSafeEqual(digest(req.headers.authorization ?? ''), expected)) {
      // Realm cevre degiskeninden okunur. Tarayicilar Basic kimlik bilgisini
      // (origin + realm) ciftine gore onbellege alir; realm degistiginde yeni
      // bir koruma alani sayip yeniden sorarlar. Kayitli yanlis parola bir
      // kullaniciyi disarida birakirsa realm'i degistirmek cozer.
      const realm = (env.PORTAL_PREVIEW_REALM || 'Ascend internal preview').split('"').join('');
      res.setHeader('WWW-Authenticate', `Basic realm="${realm}", charset="UTF-8"`);
      return send(401, 'Kimlik doğrulama gerekli.');
    }

    const principal=tenants.principal(req);
    if(pathname.startsWith('/api/tenant/')){
      const json=(status,data)=>send(status,JSON.stringify(data),'application/json; charset=utf-8');
      try{
        if(req.method==='POST' && (req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&req.headers.origin!== (publicOrigin||'http://'+req.headers.host))))return json(403,{error:'Origin denied'});
        let body={};if(req.method==='POST'){let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>5000000)return json(413,{error:'Too large'});}body=JSON.parse(raw||'{}');}
        if(pathname==='/api/tenant/login'&&req.method==='POST'){const result=tenants.login(String(body.username||''),String(body.password||''),String(body.code||''));if(!result)return json(401,{error:'Kullanıcı adı veya şifre hatalı.'});res.setHeader('Set-Cookie','ascend_sid='+result.token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800'+secureCookie);return json(200,result.user);}
        if(pathname==='/api/tenant/security/reset-complete'&&req.method==='POST')return json(200,await tenants.security('reset-complete',null,body));
        if(!principal)return json(401,{error:'Giriş gerekli'});
        if(pathname==='/api/tenant/logout'&&req.method==='POST'){tenants.logout(req);res.setHeader('Set-Cookie','ascend_sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'+secureCookie);return json(200,{});}
        if(pathname==='/api/tenant/data'&&req.method==='GET')return json(200,tenants.data(principal));
        if(pathname==='/api/tenant/sync'&&req.method==='POST'){if(!Number.isInteger(body._revision))return json(409,{error:'Sayfayı yenileyin: kayıt sürümü gerekli.'});const {created,marked}=await tenants.sync(principal,body);
          // Kayit zaten kaydedildi; bildirim kuyruga alinamazsa kaydi geri
          // almayiz, denetim gunlugune yazariz.
          try{operations.transportCreated(principal,created,publicOrigin);}catch(error){tenants.database.audit(principal.username,'transport.notice-failed',{error:error.message});}
          try{operations.transportMarked(principal,marked,publicOrigin);}catch(error){tenants.database.audit(principal.username,'transport.state-notice-failed',{error:error.message});}
          return json(200,{revision:tenants.revision()});}
        // Ic Nakliye PDF'i: tek kayit GET ile, secili liste POST ile.
        if(pathname==='/api/tenant/transport/pdf'&&(req.method==='GET'||req.method==='POST')){
          const ids=req.method==='GET'?[new URL(req.url,'http://localhost').searchParams.get('id')].filter(Boolean):body.ids;
          const pdf=await operations.transportPdf(principal,ids,req.method==='GET'?'record':'list');
          res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(pdf.name));
          return send(200,pdf.body,'application/pdf');
        }
        if(pathname.startsWith('/api/tenant/security/')&&req.method==='POST')return json(200,await tenants.security(pathname.split('/').pop(),principal,body));
        if(pathname==='/api/tenant/mail-import/inspect'&&req.method==='POST')return json(200,await mailImports.inspect(principal,body));
        if(pathname==='/api/tenant/mail-import/commit'&&req.method==='POST')return json(200,mailImports.commit(principal,body));
        if(pathname==='/api/tenant/monitor'&&req.method==='GET')return json(200,monitor.list(principal));
        if(pathname==='/api/tenant/monitor/due'&&req.method==='POST')return json(200,await monitor.due(principal,body));
        if(pathname==='/api/tenant/offers'&&req.method==='GET')return json(200,offers.list(principal));
        if(pathname==='/api/tenant/offers/convert'&&req.method==='POST')return json(200,await offers.convert(principal,body));
        if(pathname==='/api/tenant/offers/save'&&req.method==='POST')return json(200,offers.save(principal,body));
        if(pathname==='/api/tenant/offers/send'&&req.method==='POST')return json(200,offers.send(principal,body));
        if(pathname==='/api/tenant/quotes'&&req.method==='GET')return json(200,quotes.list(principal));
        if(pathname==='/api/tenant/quotes'&&req.method==='POST')return json(201,quotes.create(principal,body));
        if(pathname==='/api/tenant/quotes/prepare'&&req.method==='POST')return json(200,quotes.prepare(body.id,principal));
        if(pathname==='/api/tenant/quotes/approve'&&req.method==='POST')return json(200,quotes.approve(principal,body));
      if(pathname==='/api/tenant/quotes/dismiss'&&req.method==='POST')return json(200,quotes.dismiss(principal,body));
        if(pathname==='/api/tenant/audit'&&req.method==='GET')return json(200,operations.audit(principal));
        if(pathname==='/api/tenant/backup'&&req.method==='POST')return json(200,await operations.backup(principal));
      // Yedegi sunucuda biriktirmek yerine yoneticiye indirtir; kaydedilecek
      // yeri tarayicinin indirme penceresi belirler.
      if(pathname==='/api/tenant/backup/download'&&req.method==='GET'){
        const result=await operations.backup(principal);
        const body=await tenants.database.readBackup(result.file);
        res.setHeader('Content-Disposition',`attachment; filename="${result.file}"`);
        return send(200,body,'application/octet-stream');
      }
        if(pathname==='/api/tenant/recipients'&&req.method==='GET'){const q=new URL(req.url,'http://localhost').searchParams;return json(200,operations.recipients(principal,q.get('module'),q.get('record'),q.get('event')));}
        if(pathname==='/api/tenant/outbox'&&req.method==='GET')return json(200,operations.outbox(principal));
        if(pathname==='/api/tenant/outbox'&&req.method==='POST')return json(200,operations.queue(principal,body));
        if(pathname==='/api/tenant/archive'&&req.method==='GET'){const query=new URL(req.url,'http://localhost').searchParams;return json(200,operations.list(principal,query.get('module'),query.get('record')));}
        if(pathname==='/api/tenant/archive'&&req.method==='POST')return json(200,operations.upload(principal,body));
        if(pathname==='/api/tenant/archive/publish'&&req.method==='POST')return json(200,operations.publish(principal,body));
        if(pathname.startsWith('/api/tenant/archive/file/')&&req.method==='GET'){const doc=operations.download(principal,pathname.split('/').pop());res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(doc.name));return send(200,doc.body,doc.mime);}
        if(pathname.startsWith('/api/tenant/document/')&&req.method==='GET'){
          const [,module,id]=pathname.match(/^\/api\/tenant\/document\/(shipments|ncts)\/(.+)$/)||[];
          if(!module)return json(404,{error:'Belge bulunamadı'});
          const record=tenants.records(principal,module).find(r=>String(r.id||r.fileNo||r.no)===decodeURIComponent(id));
          if(!record)return json(404,{error:'Belge bulunamadı'});return json(200,record);
        }
        return json(404,{error:'Not found'});
      }catch(error){return json(error.status||400,{error:error.status===403?'Bu işlem için yetkiniz yok.':error.message||'İşlem kaydedilemedi.'});}
    }
    if(principal&&tenants.customer(principal)&&['/03_KULLANICI_YONETIMI.html','/role-preview.html'].includes(pathname))return send(403,'Bu sayfaya erişim yetkiniz yok.');
    // Modul sayfasi: asil sinir records()'tadir ve veri zaten suzulur; bu
    // kontrol yetkisiz kullaniciya bos bir ekran yerine acik bir ret gosterir.
    // Lojistik sayfasi burada yok: ayni sayfa Firma Kartlari'ni da tasir.
    const pageModule={'/01_NCTS_BRANDED_v15.html':'ncts','/ic-nakliye.html':'transport'}[pathname];
    if(principal&&pageModule&&!permissionsFor(principal)[pageModule].access)return send(403,'Bu modüle erişim yetkiniz yok.');
    // Finans alani: yonetici ya da en az bir modulde finans yetkisi olan.
    // Sekmeler sayfada yetkiye gore acilir; veri zaten records()'tan suzulmus gelir.
    if(principal&&pathname==='/finans.html'&&!Object.values(permissionsFor(principal)).some(p=>p.finance))return send(403,'Finans bilgisi için yetkiniz yok.');

    const filename = assets.get(pathname);
    if (!filename) return send(404, 'Not found');
    let content=files.get(filename);
    if(principal && (filename.endsWith('.html')||filename.endsWith('.js'))){
      content=content.toString().replace(/\blocalStorage\b/g,'portalLocal').replace(/\bsessionStorage\b/g,'portalSession');
      if(filename.endsWith('.html')){
        const state=JSON.stringify(tenants.data(principal)).replace(/</g,'\\u003c');
        content=content.replace(/<head([^>]*)>/,'<head$1><script>window.portalBootstrap='+state+';</script><script src="tenant-bridge.js"></script><link rel="stylesheet" href="portal-shell.css"><script src="portal-shell.js"></script>');
      }
    }
    return send(200, content, filename.endsWith('.ttf') ? 'font/ttf' : filename.endsWith('.css') ? 'text/css; charset=utf-8' : filename.endsWith('.svg') ? 'image/svg+xml' : filename.endsWith('.png') ? 'image/png' : (filename.endsWith('.js')||filename.endsWith('.mjs')) ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8');
  });
  server.once('close',()=>{clearInterval(mailTimer);mailTransport?.close();tenants.close();});
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  const server = await createPortalServer();
  server.listen(port, '0.0.0.0', () => console.log(`Ascend portal listening on port ${port}`));
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(1), 10000).unref();
    });
  }
}
