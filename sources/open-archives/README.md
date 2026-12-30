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
