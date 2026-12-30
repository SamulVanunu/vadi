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

## v0.41.0 — altı Nuvio deposu karşılaştırması

`external-manifests-2026-12-30.json`: Kullanıcı tarafından belirtilen altı manifestin 279 kayıtlık salt metadata envanteri. Beş GitHub deposunun manifest blob ve ağaç SHA değerleriyle 229 sağlayıcı dosyası varlığı kontrol edildi; İzleLan'ın 50 modül dosyası kontrol edilmedi. CDN manifesti gözlemlendi. Burhan dosya yollarındaki sürüm sorgusu karşılaştırmada yok sayıldı.

`node tools/compare-manifests.mjs`: Vadi adaptörleri ve manifest kayıtlarıyla karşılaştırır, aynı kimlikleri ayırır, tekrarları ve dosya durumlarını raporlar. İsteğe bağlı yerel snapshot yolu kabul eder; dış kodu indirmez/çalıştırmaz.
- 179 birebir kimlik eşleşmesi, 43 farklı kimlik kaydı (40 benzersiz), 57 opak/gruplu kimlik.
- MIT: BigBull ve Nuvio TR HD. GPL-3.0: CVNFLIX, MHR-1453, re-cox. İzleLan lisansı doğrulanmadı. Vadi kökünde lisans yok.
- Kod lisansı, yayınların yeniden dağıtım/oynatma izni değildir; dış sağlayıcılar manifestte otomatik etkinleştirilmedi. Benzer kimlikler bağımsız kaynak kanıtı değildir.
- 4K/1080p ve bitişik kare hızı, açıkça bildirilen çoklu ses izleri ve altyazı dili, HDR10+ ve Dolby Vision metadata sıralaması iyileştirildi.

## v0.42.0 — federasyon katmanı

`sources/external-repositories.json` kullanıcı tarafından belirtilen altı manifestin kayıt defteridir. `node tools/manifest-federation.mjs` mevcut snapshot ile çakışmasız bir JSON envanteri oluşturur. `node tools/manifest-federation.mjs --refresh` yalnızca kayıtlı HTTPS manifestlerini günceller; beklenmeyen yönlendirmeleri reddeder, hatada son bilinen snapshot'a döner, 12 saniye ve 2 MB sınırı uygular. İzleLan'ın bilinen CDN yönlendirmesi izinlidir. Çıktı kaynak kimliğiyle ad alanı, yerel kimlik eşleşmesi, format/tür normalizasyonu ve tazelik durumu içerir. Dış JavaScript veya medya indirme/çalıştırma yoktur. Yeni dış kaynaklar oynatıcı manifestine eklenmedi; sonuçlar yalnızca metadata envanteridir.

Ana sağlayıcılarda aynı URL ve eşdeğer HTTP başlıklarıyla gelen kayıtlar tekilleştirilirken altyazı izleri korunur; farklı başlık gereksinimi olan kayıtlar ayrı tutulur.

## v0.44.0 — film kimlik çözümleme

SPARQL/TMDB arızasında doğrulanmış Wikidata arama + varlık API'si: TMDB kimliği claim ile birebir doğrulanır, etiket yoksa P1476 orijinal başlık alınır, farklı/çakışan kimlikler reddedilir. İngilizce ve Türkçe etiket tercihleri mevcut sağlayıcıya göre korunur. JWT anahtarı URL'ye konulmadan Bearer başlığıyla kullanılır. `node tools/update-metadata.mjs` iki sağlayıcıya gömer.
