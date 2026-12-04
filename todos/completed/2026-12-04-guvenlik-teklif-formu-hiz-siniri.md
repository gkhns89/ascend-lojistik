# Teklif formu hız sınırı proxy adresine bağlı

- **Öncelik:** Yüksek
- **Kim:** kod
- **Boyut:** küçük
- **Kaynak:** `portal/server.mjs:152`

## Durum

Herkese açık teklif ucu (`/api/public/quotes`) her adres için saatte 10 talep
sınırı uyguluyor. Anahtar `req.socket.remoteAddress`. Railway'de istek
Railway'in vekil sunucusu üzerinden gelir; bu adres ziyaretçinin değil
vekilin adresidir. Sonuç: tüm ziyaretçiler aynı sayacı paylaşabilir ve
saatte 10 talepten sonra herkes `429 Çok fazla talep` alır.

`intakeLimits` Map'i de hiç temizlenmiyor.

## Yapılacak

- [x] Railway'in gerçek istemci adresini hangi başlıkta ve nasıl verdiğini
      doğrula (`X-Forwarded-For` ekleniyor mu, üzerine mi yazılıyor).
      Doğrulamadan düzeltme yapma: yanlış başlığa güvenmek, ziyaretçinin
      sahte başlıkla sınırı aşmasına yol açar.
- [x] Anahtarı vekilin eklediği değerden al.
- [x] Süresi geçmiş kayıtları Map'ten temizle.
- [x] İki farklı istemci adresiyle sınırın ayrı sayıldığını gösteren test.

## Bitti sayılır

Bir ziyaretçinin sınırı doldurması başka bir ziyaretçiyi etkilemiyor.

## Yapılan (4 Aralık 2026, commit `be73305`)

- Railway'de (`RAILWAY_ENVIRONMENT_ID` varken) anahtar `X-Real-IP`'den
  alınıyor. Railway personelinin forum yanıtlarına göre kenar vekili bu
  başlığın üzerine yazar; `X-Forwarded-For` için yanıtlar çelişkili olduğundan
  ona güvenilmedi. Railway dışında başlık yok sayılır, TCP adresi kullanılır.
  Başka bir vekil için `PORTAL_CLIENT_IP_HEADER`.
- Pencere artık sabit bir saat (önceden her kabul edilen talep süreyi
  uzatıyordu). Map 1000 kaydı geçince süresi dolanlar silinir.
- Testler (`portal/test/server.test.mjs`): iki farklı `X-Real-IP` ayrı
  sayılıyor; Railway dışında sahte başlık sınırı aşamıyor.

## Doğrulama

- Canlıda 11 geçersiz gövdeli istek (kayıt oluşturmaz), her birinde farklı
  sahte `X-Real-IP` ve `X-Forwarded-For`: ilk 10'u 400, 11.'si 429. Sahte
  başlık sınırı aşamıyor, yani Railway başlığın üzerine yazıyor.
- Railway servis değişkenlerinde `RAILWAY_ENVIRONMENT_ID` mevcut.
- İki farklı gerçek ziyaretçinin ayrı sayıldığı canlıda gözlenmedi (ikinci
  adres yoktu); bu, birim testiyle doğrulandı.
