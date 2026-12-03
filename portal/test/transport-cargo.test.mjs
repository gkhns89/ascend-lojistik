import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeTransport} from '../transport.mjs';
import {createTenantStore} from '../tenant-store.mjs';

const row={id:'IN-2026-0001',company:'Vicem Yapı'};

test('without a container both package count and weight are required',()=>{
 assert.throws(()=>normalizeTransport([row]),/Konteyner değilse kap ve kilo zorunludur/);
 assert.throws(()=>normalizeTransport([{...row,packages:5}]),/zorunludur/);
 assert.throws(()=>normalizeTransport([{...row,weight:1200}]),/zorunludur/);
 assert.throws(()=>normalizeTransport([{...row,container:false,packages:5}]),/zorunludur/);
 const [saved]=normalizeTransport([{...row,packages:'5',weight:'1200.456'}]);
 assert.equal(saved.packages,5);assert.equal(saved.weight,1200.46);
});

test('a container needs neither, and its number is kept only while it is a container',()=>{
 const [saved]=normalizeTransport([{...row,container:true,containerNo:' mscu1234567 '}]);
 assert.equal(saved.container,true);
 assert.equal('packages' in saved,false);assert.equal('weight' in saved,false);
 assert.equal(saved.containerNo,'MSCU1234567','buyuk harfe cevrilir, bosluk atilir');
 const [dropped]=normalizeTransport([{...row,container:false,containerNo:'MSCU1234567',packages:1,weight:2}]);
 assert.equal('containerNo' in dropped,false,'konteyner degilse numara tutulmaz');
 const [blank]=normalizeTransport([{...row,container:true,containerNo:''}]);
 assert.equal('containerNo' in blank,false);
 const [filled]=normalizeTransport([{...row,container:true,packages:2,weight:30}]);
 assert.equal(filled.packages,2);assert.equal(filled.weight,30,'konteynerde de girilebilir');
});

test('package count and weight are checked when given',()=>{
 assert.throws(()=>normalizeTransport([{...row,packages:2.5,weight:10}]),/Kap pozitif bir tam sayı/);
 assert.throws(()=>normalizeTransport([{...row,packages:0,weight:10}]),/Kap pozitif/);
 assert.throws(()=>normalizeTransport([{...row,packages:3,weight:-1}]),/Kilo pozitif/);
 assert.throws(()=>normalizeTransport([{...row,packages:3,weight:'abc'}]),/Kilo pozitif/);
 assert.throws(()=>normalizeTransport([{...row,container:'evet'}]),/Konteyner evet\/hayır/);
});

test('records saved before the rule are not blocked until their cargo changes',async()=>{
 // Kural sonradan geldi: eski kayitlarda kap ve kilo yok. Ekran her kayitta tum
 // listeyi gonderdigi icin, kural eski satira uygulansaydi hicbir sey kaydedilemezdi.
 const legacy=[{id:'IN-2026-0001',company:'Eski Firma'}];
 assert.doesNotThrow(()=>normalizeTransport([{...legacy[0],warehouse:'Yeni depo'},{...row,id:'IN-2026-0002',packages:1,weight:5}],legacy));
 assert.throws(()=>normalizeTransport([{...legacy[0],container:false,packages:4}],legacy),/zorunludur/,'yuk bilgisine dokunan eski kayit kurala uyar');
 assert.doesNotThrow(()=>normalizeTransport([{...legacy[0],container:true}],legacy));

 const store=await createTenantStore();
 try{
  const admin=store.principal({headers:{cookie:'ascend_sid='+store.login('yonetici.demo','AscendDemo!2026').token}});
  await assert.rejects(store.sync(admin,{_revision:store.revision(),transport:[row]}),/zorunludur/);
  await store.sync(admin,{_revision:store.revision(),transport:[{...row,container:true}]});
  assert.equal(store.data(admin).transport[0].container,true);
 }finally{store.close();}
});

test('short company name is optional and limited',()=>{
 const [saved]=normalizeTransport([{...row,container:true,companyShort:'  Vicem '}]);
 assert.equal(saved.companyShort,'Vicem');
 const [blank]=normalizeTransport([{...row,container:true,companyShort:''}]);
 assert.equal('companyShort' in blank,false);
 assert.throws(()=>normalizeTransport([{...row,container:true,companyShort:'x'.repeat(41)}]),/en fazla 40/);
});

test('releasable and vehicle-ready are stamped times, cleared with null',()=>{
 const [saved]=normalizeTransport([{...row,container:true,releasableAt:'2026-12-03T09:15:00+03:00',vehicleReadyAt:'2026-12-03T10:00:00.000Z'}]);
 assert.equal(saved.releasableAt,'2026-12-03T06:15:00.000Z');
 assert.equal(saved.vehicleReadyAt,'2026-12-03T10:00:00.000Z');
 const [cleared]=normalizeTransport([{...saved,releasableAt:null,vehicleReadyAt:''}]);
 assert.equal('releasableAt' in cleared,false);assert.equal('vehicleReadyAt' in cleared,false);
 assert.throws(()=>normalizeTransport([{...row,container:true,releasableAt:'yarın'}]),/Çıkabilir zamanı geçersiz/);
 assert.throws(()=>normalizeTransport([{...row,container:true,vehicleReadyAt:true}]),/Araç hazır zamanı geçersiz/);
});

test('staff without finance can set the new fields and clear them again',async()=>{
 // Personelin satiri sunucuda eski kayitla birlestirilir: alan gonderilmezse
 // eski deger kalir. Temizleme bu yuzden bos/null gondererek yapilir.
 const store=await createTenantStore();
 try{
  const admin=store.principal({headers:{cookie:'ascend_sid='+store.login('yonetici.demo','AscendDemo!2026').token}});
  const users=store.data(admin).users.map(u=>u.username==='personel.demo'?{...u,permissions:{transport:{access:true,finance:false}}}:u);
  await store.sync(admin,{_revision:store.revision(),users});
  const staff=store.principal({headers:{cookie:'ascend_sid='+store.login('personel.demo','AscendDemo!2026').token}});
  await store.sync(admin,{_revision:store.revision(),transport:[{...row,container:true,fee:900,currency:'EUR'}]});
  const [mine]=store.data(staff).transport;
  assert.equal('fee' in mine,false);
  await store.sync(staff,{_revision:store.revision(),transport:[{...mine,containerNo:'TGHU7654321',companyShort:'Vicem',releasableAt:'2026-12-03T08:00:00.000Z'}]});
  let [after]=store.data(admin).transport;
  assert.equal(after.containerNo,'TGHU7654321');assert.equal(after.companyShort,'Vicem');assert.equal(after.releasableAt,'2026-12-03T08:00:00.000Z');
  assert.equal(after.fee,900,'finans alani korunur');
  await store.sync(staff,{_revision:store.revision(),transport:[{...store.data(staff).transport[0],container:false,packages:3,weight:40,containerNo:'',companyShort:'',releasableAt:null}]});
  [after]=store.data(admin).transport;
  assert.equal('containerNo' in after,false);assert.equal('companyShort' in after,false);assert.equal('releasableAt' in after,false);
  assert.equal(after.fee,900);
 }finally{store.close();}
});

test('transport date is an optional real calendar day',()=>{
 const [saved]=normalizeTransport([{...row,container:true,transportDate:'2026-12-05'}]);
 assert.equal(saved.transportDate,'2026-12-05');
 const [blank]=normalizeTransport([{...row,container:true,transportDate:''}]);
 assert.equal('transportDate' in blank,false);
 for(const bad of ['05.12.2026','2026-02-30','2026-13-01','yarın'])assert.throws(()=>normalizeTransport([{...row,container:true,transportDate:bad}]),/Taşıma tarihi geçersiz/,bad);
});
