# Medosa çalışanlarının personel hesabı

- **Öncelik:** Yüksek
- **Kim:** karar (verildi)
- **Boyut:** küçük
- **Kaynak:** 3 Aralık 2026, Kullanıcı Yönetimi ekran görüntüsü ve "Medosa kim?"
  sorusuna gelen cevap: "nakliyeyi talep eden firma"

## Durum

Canlıda iki `@medosa.com.tr` hesabı **Operasyon** (personel) rolünde:
Esma Evran (NCTS / T1) ve Elif Nur Uzuner (İç Nakliye). Medosa nakliyeyi
talep eden firma, yani müşteri tarafıysa:

- Personel rolü firma süzmesi yapmaz: Elif **bütün firmaların** İç Nakliye
  kayıtlarını, Esma bütün NCTS dosyalarını görür, düzenler ve PDF alır.
- Proje kuralı müşterinin İç Nakliye'ye girmesini yasaklıyor; personel rolü
  bu kuralı fiilen aşıyor.
- "Araç hazır" e-postası Elif'e her firmanın kaydı için gider.

Finans alanları kapalı (yetki tablosunda finans işaretli değil), bu yüzden
ücret/ödeme sızmıyor; sorun kayıt kapsamı.

Medosa Ascend ile aynı grup ve bu kişiler fiilen Ascend operasyonunu
yürütüyorsa sorun yoktur; bu dosya o durumda kararla kapatılır.

## Karar

- Medosa çalışanları Ascend adına mı çalışıyor (grup şirketi), yoksa Medosa
  Ascend'in müşterisi mi?
- Müşteriyse: İç Nakliye'de firma bazlı süzme (yalnız kendi firmasının
  kayıtları) ve bildirimin yalnız o firmanın kayıtlarına gitmesi gerekir; bu
  da "müşteri İç Nakliye'ye giremez" kuralının değişmesi demektir.

## Yapılacak

- [ ] Kullanıcıdan cevabı al.
- [ ] Müşteriyse: firmaya bağlı İç Nakliye görünümü ve bildirim süzmesi
      (`tenant-store.mjs` `records()`, `transportSubscribers`), kuralın
      `AGENTS.md`'de güncellenmesi.

## Sonuç (3 Aralık 2026)

Kullanıcı kararı: **Medosa, Ascend ile aynı grup.** `@medosa.com.tr`
hesapları Ascend operasyonunu yürüten personeldir; Operasyon rolü ve tüm
firmaların kayıtlarını görmeleri doğrudur. Kod değişikliği gerekmedi,
"müşteri İç Nakliye'ye giremez" kuralı aynen geçerli.
