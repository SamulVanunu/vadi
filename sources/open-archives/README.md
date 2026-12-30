# Açık arşiv sağlayıcıları

İki ayrı sağlayıcı; varsayılan kapalı. Video verisini bu betikler indirmez, sadece JSON metadata kullanır ve uygun MP4/WebM adreslerini döndürür.

- Wikimedia Commons: Wikidata P4947 (TMDB film kimliği) ve P10 video ilişkisi, Commons imageinfo ile açık Public Domain/CC0 etiketi ve MP4/WebM denetimi.
- Library of Congress: Wikidata'dan başlık/yıl, LOC aramasında tam başlık ve yıl, resmi item metadata içinde açık hak beyanı ve kısıtlanmamış MP4.
- Eşleşme, açıklık veya dosya türü belirsiz ise sonuç yok. Diğer formatlar ve atıf gerektiren lisanslar bu sürümün kapsamı dışındadır. LOC 403 nedeniyle canlı doğrulanamadı.

Derleme: `node sources/open-archives/build.js`
Test: `node tests/open-archives.js`

Dokümantasyon:
- https://www.wikidata.org/wiki/Property:P4947
- https://www.mediawiki.org/wiki/API:Imageinfo
- https://www.loc.gov/apis/json-and-yaml/responses/item-and-resource/

## v0.43.0 — Doğrulanmış Klasikler

Yeni varsayılan açık sağlayıcı: `providers/open-archives/verified-classics.js`.
Tek doğrulanmış film: TMDB 160, L'Arrivée d'un train en gare de La Ciotat (1896). Kimlik ACMI katalog kaydıyla eşleştirildi: https://www.acmi.net.au/works/61157--the-arrival-of-a-train-at-la-ciotat/. Commons dosya kaydı kamu malı ve yalnız video olarak işaretli. Sağlayıcı yalnız bu film için WebM URL'si döndürür ve diğer filmler/diziler için boş liste verir. Mevcut deneysel Commons ve LOC sağlayıcıları değiştirilmedi.

Gerçek dosya çözümleme: `python tools/verify-classics.py` (Node, FFmpeg ve ffprobe gerekir). Test önce hak, ses parçası yokluğu, MIME, kaynak ve boyut doğrular; bu eşleşme olmazsa dosya alınmaz. Dosya GitHub'a konmaz. Sonuç: 51.7 saniye, VP8 540×360, 1551 kare, FFmpeg tam çözümleme başarılı. Nuvio cihaz testi yapılmadı.
