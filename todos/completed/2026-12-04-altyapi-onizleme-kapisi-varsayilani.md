# Önizleme kapısı değişkeni silinirse portal açılmaz

- **Öncelik:** Yüksek
- **Kim:** kod
- **Boyut:** küçük
- **Kaynak:** `portal/server.mjs` (`requireGate`), hafıza `railway-environment.md` (10 Kasım 2026)

## Durum

Kapı şu kodla kapalı tutuluyor:
`requireGate = env.PORTAL_PREVIEW_REQUIRE_AUTH !== 'false'`.

21 Ekim 2026 Railway güvenlik olayının ardından `PORTAL_PREVIEW_USER` ve
`PORTAL_PREVIEW_PASSWORD` silindi. Bu yüzden `PORTAL_PREVIEW_REQUIRE_AUTH`
panelden silinirse kapı yeniden açılmak ister, kullanıcı adı ve parola
bulamaz ve portal açılışta hata verip başlamaz.

Tek bir değişkenin silinmesi bütün portalı düşürüyor.

## Yapılacak

- [x] Kapıyı açık seçime çevir: yalnız `PORTAL_PREVIEW_REQUIRE_AUTH=true`
      iken etkin olsun; değişken yoksa kapalı kalsın.
- [x] Kapının tamamen kaldırılmasını değerlendir. Gerçek kimlik doğrulama
      giriş ekranında; kapı artık kullanılmıyor.
- [x] "Preview" adlı bayrakları (`PORTAL_PREVIEW_ENABLED`) üretim için
      anlamlı adlara taşı; geçişte eski adı bir süre daha kabul et.
- [x] Değişken yokken portalın açıldığını gösteren test.

## Bitti sayılır

Railway'de herhangi bir önizleme değişkeninin silinmesi portalın açılmasını
engellemiyor.

## Yapılan (4 Aralık 2026, commit `be73305`)

- Kapı yalnız `PORTAL_PREVIEW_REQUIRE_AUTH=true` iken ya da
  `PORTAL_PREVIEW_USER`/`_PASSWORD` tanımlıyken çalışır; `=false` her durumda
  kapatır. Değişken yoksa kapı kapalıdır ve portal açılır.
- Açma anahtarının yeni adı `PORTAL_ENABLED`; eski `PORTAL_PREVIEW_ENABLED`
  hâlâ okunur, ikisi birden varsa yeni ad kazanır. Railway'de şu an eski ad
  duruyor; değiştirmek zorunlu değil. Değiştirilecekse önce `PORTAL_ENABLED=true`
  eklenmeli, eskisi sonra silinmeli.
- Kapının tamamen kaldırılması: birçok test Basic auth'u kullanıyor; kapı
  artık varsayılan olarak kapalı olduğundan tehlikesi kalmadı. Kaldırma,
  prototip temizliğiyle birlikte ([React Faz 4](../react-faz4-temizlik.md))
  yapılabilir.
- Testler: değişken yokken portal açılıyor ve Basic auth istemiyor;
  `PORTAL_ENABLED` eski adı geçersiz kılıyor.

## Doğrulama

Yerel test paketi 149/149. Canlıda dağıtım SUCCESS, `/healthz` 200.
