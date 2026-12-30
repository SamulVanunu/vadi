# Vadi — Nuvio alternatif kaynakları

Bu klasör, Vadi ana deposuna eklenen 25 bağımsız alternatif sağlayıcının kaynak kodudur.
Ana manifestten ayrı ayrı etkinleştirilir; mevcut Türkçe ve Global sağlayıcıları değiştirmez.

Nuvio → Ayarlar → Local Scrapers / Plugins → Add Repository:

`https://raw.githubusercontent.com/SamulVanunu/vadi/master/manifest.json`

Alternatifleri yalnız gerektiğinde açın; mevcut birleşik sağlayıcıyla örtüşebilirler.
Kaynakların güncel çalışırlığı ve yayın izinleri ayrıca doğrulanmalıdır.

## Derleme

Depo kökünden `node nuvio-tr/build.js` çalıştırın. Bu komut
`providers/nuvio-tr/` altındaki tek dosyalık sağlayıcıları ve
`nuvio-tr/scrapers.json` manifest kayıtlarını yeniden üretir.
Ana manifestteki alternatif kayıtları bu liste ile eşleştirin.

Her sitenin yapılandırması `src/sites/`, ortak motor `src/core.js` altındadır.
