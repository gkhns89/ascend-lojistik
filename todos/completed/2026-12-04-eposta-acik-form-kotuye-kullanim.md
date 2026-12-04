# Açık teklif formu ve onay e-postası kötüye kullanımı

- **Öncelik:** Yüksek
- **Kim:** karar + kod
- **Boyut:** küçük
- **Kaynak:** commit `64b9bd3`, hafıza `mail-resend.md`

## Durum

Teklif formu herkese açık. Her başarılı talepte portal, formdaki adrese
`info@ascendlojistik.com` adına onay e-postası kuyruğa alıyor. Biri başkasının
adresini yazıp onun kutusuna posta göndertebilir; bu, alan adının itibarını
zedeler. Resend ücretsiz katmanı günde 100 postayla sınırlı; kötüye kullanım
bu kotayı da tüketir.

Tek koruma ziyaretçi başına saatte 10 talep sınırı (4 Aralık 2026'da
düzeltildi: [completed/2026-12-04-guvenlik-teklif-formu-hiz-siniri.md](completed/2026-12-04-guvenlik-teklif-formu-hiz-siniri.md)).

## Karar

- Bal küpü alanı (görünmez alan; dolduran bottur) yeterli mi, yoksa
  doğrulama (Cloudflare Turnstile gibi) mı gerekli?
- Günlük onay e-postası üst sınırı olsun mu?

**Karar (4 Aralık 2026, kullanıcı):** önce tuzak alan; Turnstile şimdilik
yok. Günlük üst sınır 50 onay e-postası.

## Yapılacak

- [x] Önce hız sınırını düzelt.
- [x] Bal küpü alanı ekle.
- [x] Günlük üst sınır: aşılırsa talep kaydedilir, onay e-postası atlanır.

## Yapılan (4 Aralık 2026)

- **Tuzak alan:** Sitedeki teklif formunda görünmez `website` alanı (ekran
  dışında, `aria-hidden`, `tabIndex=-1`, `autoComplete=off`). Portal bu alan
  dolu gelirse talebi kaydetmez, onay e-postası kuyruğa almaz, denetim
  günlüğüne `quote.honeypot` yazar ve `400 Talep kaydedilemedi.` döner.
  Sahte "alındı" mesajı gösterilmez.
- **Günlük sınır:** Son 24 saatte siteden gelen talep sayısı 50'ye ulaştıysa
  talep yine kaydedilir ve referans numarası verilir; yalnız onay e-postası
  atlanır, denetim günlüğüne `quote.ack-skipped` yazılır. Yanıtta
  `acknowledged:false` döner; site "Onay e-postası şu an gönderilemedi;
  lütfen referans numaranızı not alın." der. Sınır `quoteService(store,
  {dailyAckLimit})` ile değiştirilebilir (varsayılan 50).

## Doğrulama

- Portal testleri 152/152 (yeni: tuzak alan, sınır aşımı ve 24 saat sonrası,
  varsayılan 50).
- Yerelde site + portal, headless Chrome ile form gerçekten dolduruldu:
  normal gönderim referans numarası aldı; tuzak alanı dolu gönderim
  "Talep kaydedilemedi." gösterdi; 50 talepten sonraki gönderim
  "Onay e-postası şu an gönderilemedi" gösterdi. Tuzak alan ekranda
  görünmüyor, sayfa yatay taşmıyor.
