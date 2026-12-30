# Vadi — Nuvio alternatif kaynakları

Bu klasör, Vadi ana deposuna eklenen 25 bağımsız alternatif sağlayıcının kaynak kodudur.
Ana manifestte depo tarafından devre dışı tutulur; mevcut Türkçe ve Global sağlayıcıları değiştirmez.

Nuvio → Ayarlar → Local Scrapers / Plugins → Add Repository:

`https://raw.githubusercontent.com/SamulVanunu/vadi/master/manifest.json`

Nuvio, `enabled: false` ile işaretlenen kayıtların düğmesini kilitler. Mevcut birleşik sağlayıcılarla örtüşebilirler.
Kaynakların güncel çalışırlığı ve yayın izinleri ayrıca doğrulanmalıdır.

## Derleme

Depo kökünden `node nuvio-tr/build.js` çalıştırın. Bu komut
`providers/nuvio-tr/` altındaki tek dosyalık sağlayıcıları ve
`nuvio-tr/scrapers.json` manifest kayıtlarını yeniden üretir.
Ana manifestteki alternatif kayıtları bu liste ile eşleştirin.

Her sitenin yapılandırması `src/sites/`, ortak motor `src/core.js` altındadır.

## v1.1.0
- Geçici TMDB hatası veya API anahtarı yokluğunda Wikidata ve TMDB sayfası yedekleri.
- Mevcut Vadi config'inde tanımlı yedek alan adları, ana adres başarısızken sırayla denenir.
- Tarayıcı URL API'sine bağımlılık kaldırıldı. Aynı origin denetimi, bozuk URL ve tekrar eden sonuç koruması eklendi.
