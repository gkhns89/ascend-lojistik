// Ic Nakliye kayitlari: firma (istege bagli kisa adiyla), gumruk, depo,
// teslim adresi, yuk bilgisi, 'Cikabilir' / 'Arac hazir' durumlari, tasima
// ucreti ve odemenin alinip alinmadigi. Ucret, odeme ve doviz finans alanidir;
// kimin gorecegi permissions.mjs'te belirlenir.
//
// Gelen satirlar izin listesiyle yeniden kurulur. Bilinmeyen bir alan
// saklanmaz: kayda gizlice eklenen bir alan sonra baska bir ekranda HTML
// olarak basilabilir ya da yetki kontrolunden kacabilir.

export const TRANSPORT_CURRENCIES = ['TRY', 'EUR', 'USD', 'GBP', 'CHF'];

// Operasyon durumlari ('Cikabilir', 'Arac hazir') ve isaret konunca e-posta
// alacak kisiyi belirleyen kullanici tercihi. Tercih Kullanici Yonetimi'nde
// kisi bazinda acilir; yalniz Ic Nakliye erisimi olan kisi e-posta alir.
export const TRANSPORT_EVENTS = ['releasableAt', 'vehicleReadyAt'];
export const TRANSPORT_EVENT_LABELS = { releasableAt: 'Çıkabilir', vehicleReadyAt: 'Araç hazır' };
export const TRANSPORT_EVENT_FLAGS = { releasableAt: 'notifyReleasable', vehicleReadyAt: 'notifyVehicleReady' };
export const NOTIFY_FLAGS = ['notifyTransport', ...Object.values(TRANSPORT_EVENT_FLAGS)];

const text = (value, label, max, required) => {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw Error(label + ' metin olmalı');
  const trimmed = value.trim();
  if (required && !trimmed) throw Error(label + ' zorunludur');
  if (trimmed.length > max) throw Error(label + ' en fazla ' + max + ' karakter olabilir');
  return trimmed;
};

// Yuk bilgisi: kap (tam sayi), kilo ve konteyner. Konteyner isaretliyse kap
// ve kilo istege baglidir; degilse ikisi de zorunludur. Konteyner numarasi
// istege baglidir ve yalniz konteyner isaretliyken tutulur.
const positive = (value, label, integer) => {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > 1e7 || (integer && !Number.isInteger(number))) {
    throw Error(label + (integer ? ' pozitif bir tam sayı olmalı' : ' pozitif bir sayı olmalı'));
  }
  return integer ? number : Math.round(number * 100) / 100;
};

// previous: koleksiyonun su anki hali. Zorunluluk kurali yalniz yeni kayda ve
// yuk bilgisi degisen kayda uygulanir. Kural sonradan geldi; eski kayitlarda
// kap ve kilo yok ve ekran her kayitta tum listeyi gonderiyor. Kural her
// satira uygulansaydi, tek bir eski kayit yuzunden hicbir sey kaydedilemezdi.
export function normalizeTransport(rows, previous = []) {
  if (!Array.isArray(rows)) throw Error('İç nakliye kayıtları liste olmalı');
  const ids = new Set();
  const before = new Map((previous || []).map((row) => [row.id, row]));
  return rows.map((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('İç nakliye kaydı geçersiz');
    const id = text(row.id, 'Kayıt numarası', 40, true);
    if (ids.has(id)) throw Error('Kayıt numarası tekrar ediyor: ' + id);
    ids.add(id);

    const record = {
      id,
      company: text(row.company, 'Firma', 200, true),
    };
    // Listede yer kazanmak icin kayda ozel kisa ad. Bos birakilirsa ekran
    // Firma Kartlari'ndaki kisa adi, o da yoksa tam unvani gosterir.
    const companyShort = text(row.companyShort, 'Firma kısa adı', 40, false);
    if (companyShort) record.companyShort = companyShort;
    Object.assign(record, {
      customs: text(row.customs, 'Gümrük adı', 200, false),
      warehouse: text(row.warehouse, 'Depo', 200, false),
      deliveryAddress: text(row.deliveryAddress, 'Teslim adresi', 1000, false),
    });
    // Tasimanin yapildigi gun (YYYY-AA-GG). Istege bagli: eski kayitlarda yok.
    // Kayit tarihi (createdAt) kaydin acildigi andir, bundan farkli olabilir.
    const transportDate = text(row.transportDate, 'Taşıma tarihi', 10, false);
    if (transportDate) {
      const time = Date.parse(transportDate + 'T00:00:00Z');
      const valid = /^\d{4}-\d{2}-\d{2}$/.test(transportDate) && Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === transportDate;
      if (!valid) throw Error('Taşıma tarihi geçersiz');
      record.transportDate = transportDate;
    }
    // Kaydin nereden geldigi (or. 'NCTS ASC-2026-0007'). Aktarilan kaynak kayit
    // silindiginde iz kaybolmasin diye tutulur.
    const source = text(row.source, 'Kaynak', 60, false);
    if (source) record.source = source;

    if (row.container !== undefined && typeof row.container !== 'boolean') throw Error('Konteyner evet/hayır olmalı');
    const container = row.container === true;
    const packages = positive(row.packages, 'Kap', true);
    const weight = positive(row.weight, 'Kilo', false);
    const old = before.get(id);
    const cargoChanged = !old || (old.container === true) !== container
      || (old.packages ?? null) !== packages || (old.weight ?? null) !== weight;
    if (cargoChanged && !container && (packages === null || weight === null)) {
      throw Error('Konteyner değilse kap ve kilo zorunludur (' + id + ')');
    }
    if (row.container !== undefined || old?.container !== undefined) record.container = container;
    if (packages !== null) record.packages = packages;
    if (weight !== null) record.weight = weight;
    // Konteyner kaldirilinca numara da duser. Personelin satiri sunucuda eski
    // kayitla birlestirildigi icin numara burada silinmezse geri gelirdi.
    const containerNo = text(row.containerNo, 'Konteyner no', 100, false).toUpperCase();
    if (container && containerNo) record.containerNo = containerNo;

    // Operasyon durumlari: isaretlendigi an tutulur; bos (null) gelirse
    // isaret kalkar. Finans alani degildir, erisimi olan herkes isaretler.
    for (const key of TRANSPORT_EVENTS) {
      const value = row[key];
      if (value === undefined || value === null || value === '') continue;
      if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw Error(TRANSPORT_EVENT_LABELS[key] + ' zamanı geçersiz');
      record[key] = new Date(value).toISOString();
    }

    // Finans alanlari: finans yetkisi olmayan personelin satirinda bunlar
    // hic gelmez, eski deger birlestirmede korunur. Gelirse dogrulanir.
    if (row.fee !== undefined && row.fee !== null && row.fee !== '') {
      const fee = Number(row.fee);
      if (!Number.isFinite(fee) || fee < 0 || fee > 1e9) throw Error('Taşıma ücreti geçersiz');
      record.fee = Math.round(fee * 100) / 100;
    } else if (row.fee !== undefined) {
      record.fee = null;
    }
    if (row.currency !== undefined && row.currency !== null && row.currency !== '') {
      if (!TRANSPORT_CURRENCIES.includes(row.currency)) throw Error('Döviz geçersiz');
      record.currency = row.currency;
    }
    if (row.paid !== undefined) {
      if (typeof row.paid !== 'boolean') throw Error('Ödeme durumu evet/hayır olmalı');
      record.paid = row.paid;
    }
    if (row.createdAt !== undefined) {
      if (typeof row.createdAt !== 'string' || !Number.isFinite(Date.parse(row.createdAt))) throw Error('Kayıt tarihi geçersiz');
      record.createdAt = row.createdAt;
    }
    return record;
  });
}
