# Vadi — yeni kaynak araştırması ve kalite sıralaması

## Kaynak keşfi (Türkiye)
`provider-candidates.json` film/dizi, anime ve Kore dizileri için 7 bağımsız servis adayını, resmi kanıt bağlantılarını ve bölge/kalite/dil durumunu içerir. Bu adaylar henüz Nuvio scraper'ı değildir. Yetkili doğrudan oynatma arayüzü doğrulanmadığı için mevcut manifeste eklenmemiştir.

Örnekler: Viki'nin seçili Kore dizilerinde Türkçe altyazı kanıtı vardır; Crunchyroll'da dil desteği yapıma ve bölüme bağlıdır. Netflix/Disney+/Apple TV yüksek kalite seçenekleri cihaz, plan ve yapıma göre değişir. Plex ücretsiz reklamlı katalog sunar. KOCOWA'nın resmi ülke listesinde Türkiye bulunmamaktadır. Aday kayıtları film bazlı oynatma garantisi vermez.

## Film/dizi bazında resmi izleme bilgisi
```sh
# TMDB_API_KEY ortam değişkenine kendi TMDB anahtarınızı yerel ve güvenli şekilde girin.
# Anahtarı repoya veya komut çıktısına koymayın.
node tools/watch-guide.mjs movie 123 TR
node tools/watch-guide.mjs tv 123 TR
```
TMDB Watch Providers / JustWatch verisi ülkeye göre abonelik, ücretsiz, reklamlı, kiralama ve satın alma bilgilerini gösterir. Bu API **oynatma URL'si, ses dili, altyazı veya video formatı vermez**; bu alanlar bilinmiyor olarak tutulur.
- https://developer.themoviedb.org/reference/movie-watch-providers
- https://developer.themoviedb.org/reference/tv-series-watch-providers
- Attribution: JustWatch via TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.

## Sıralama
Öncelik: sağlayıcının açıkça bildirdiği Türkçe ses/dublaj, ardından Türkçe altyazı, ardından diğerleri. Her grupta gerçek bildirilmiş çözünürlük 8K/4K/1080p/720p, eşit çözünürlükte Dolby Vision/HDR10+/HDR. Dolby Atmos ses formatı olarak değerlendirilir, Dolby Vision sayılmaz. 4K etiketi HDR kanıtı değildir. Genel sağlayıcı dili tek başına dublaj kanıtı değildir. Kalite ve ses etiketleri sağlayıcı beyanıdır; codec/gerçek track doğrulaması değildir.

`node tools/update-ranking.mjs` ortak sıralama kodunu iki ana sağlayıcıya derler.
```sh
node tests/stream-ranking.js
node tests/watch-guide.mjs
```
