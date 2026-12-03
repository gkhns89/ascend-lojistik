# İç Nakliye için ek alanlar

- **Öncelik:** Orta
- **Kim:** karar → kod
- **Boyut:** küçük
- **Kaynak:** 10 Kasım 2026 isteği; Atakan'ın elle tuttuğu iş tablosundaki iç
  nakliye sayfası; 3 Aralık 2026 operasyon iyileştirme listesi
- **Bitti:** 3 Aralık 2026

## Yapılanlar

10 Kasım 2026: **Kap, Kilo ve Konteyner.** Konteyner işaretliyse kap ve kilo
isteğe bağlı; değilse ikisi de zorunlu. Kural yalnız yeni kayda ve yük bilgisi
değişen kayda uygulanıyor; eski kayıtlar kaydetmeyi engellemiyor.

3 Aralık 2026 (`001510f`): **Konteyner no, firma kısa adı, Çıkabilir / Araç
hazır.** Konteyner işaretlenince "Konteyner no" alanı açılır (isteğe bağlı,
büyük harf, konteyner kaldırılınca silinir); listede, Finans tablosunda,
PDF'lerde ve bildirimde "Konteyner"in altında görünür. Kayda özel "Firma kısa
adı" listede tam unvanın yerine geçer. Satırdaki "Çıkabilir" ve "Araç hazır"
düğmeleri işaretlendiği anı kaydeder, tekrar basınca kalkar; operasyon
alanıdır, finans değildir.

3 Aralık 2026 (`af4e047`): **Durum e-postaları ve kartta kısa ad.** Kullanıcı
Yönetimi'nde kişi bazında "Çıkabilir işaretlenince e-posta" ve "Araç hazır
işaretlenince e-posta" seçenekleri. Yeni kayıt bildirimiyle aynı kural: yalnız
İç Nakliye erişimi olana açılır, erişim gönderimde yeniden denetlenir, işareti
koyan kişiye gitmez, kaldırılan işaret bildirilmez. Kullanıcı kararı: info@
(yönetici hesabı) Çıkabilir'i, Elif Nur Uzuner (Operasyon) Araç hazır'ı alır —
seçenekleri yönetici Kullanıcı Yönetimi'nden açar. Formda yazılan kısa ad,
Firma Kartı'nda kısa ad yoksa karta da yazılır.

3 Aralık 2026: **Taşıma tarihi.** İsteğe bağlı gün (YYYY-AA-GG saklanır).
Listede kayıt numarasının altında (ayrı sütun 1280 px ekranda tabloyu
taşırıyordu), PDF'te ayrı sütun ve satır, bildirimde satır. Aramaya "12.2026"
yazmak o ayın taşımalarını bırakır.

## Kararlar (3 Aralık 2026)

- Taşıma tarihi: **evet** — eklendi.
- Nakliyeci: **hayır**.
- Alınan / verilen fiyat ve kazanç ayrı tutulsun mu: **hayır**; tek taşıma
  ücreti kalır.
- Kayda belge (PDF) eklenebilsin mi: **hayır**.

## Doğrulama

`node --test test/*.test.mjs` (145/145), `bun run typecheck`, `bun run build`.
Ekran 1440 / 1280 / 390 px'de ve iki PDF görüntüyle kontrol edildi; tablo
1280 px'de taşmıyor.
