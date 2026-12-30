# Vadi v0.38.0 doğrulama

## Tekrar üretme (Node.js, bağımlılık yok)
```sh
node nuvio-tr/build.js
node sources/open-archives/build.js
node tests/audit.js
node tests/open-archives.js
```

30 Aralık 2026: Node 24.24.0, 559 kontrol başarılı, 0 hata.
- Manifest: 1; 29 modül yükleme + 4 ana sağlayıcı giriş noktası: 33.
- 171 Türkçe ve 65 Global adaptör: desteklenen medya türlerine göre 362 olumsuz senaryo (sahte HTTP 404).
- 25 alternatif: 145 olumlu/olumsuz senaryo; 18 açık arşiv senaryosu.
- 25 alternatifin 24'ü ana Türkçe adaptörlerle isim/alan adı düzeyinde örtüşüyor. Ayrı alternatif olarak kapalı bırakıldı.

## HTTP erişim kontrolü
Tekrar çalıştırmak için: `python3 tests/http-audit.py tests/http-audit-yeni.json` (ağ istekleri yapar).
`http-audit-2026-12-30.json`: 262 kaynak kaydı, 243 benzersiz birincil HTTPS adresi. HEAD isteği, yönlendirmeler takip edilmedi, hiçbir medya dosyası alınmadı.
- 104 HTTP 200.
- 33 yönlendirme (27 × 301, 5 × 302, 1 × 308).
- 64 zaman aşımı.
- 42 diğer durum (23 × 403, 7 × 404, 4 × 405, 6 × 503, 1 × 500, 1 × 521).
- HTTP 200 sağlayıcının yayın çözümlediğini kanıtlamaz; 4xx veya zaman aşımı da kalıcı kapanma kanıtı değildir.
- Mevcut kaynaklar otomatik silinmedi veya etkinleştirilmedi.
- `open-archive-metadata-2026-12-30.json`: Wikidata ve Commons metadata uçları 200/JSON; LOC 403. Ek metadata denetimi: Wikidata TMDB 775 → Commons P10 ilişkisi 1 kayıt; MIME video/webm ve Public domain etiketi doğrulandı. Medya indirilmedi.
- Nuvio cihaz testi, gerçek video reproduksiyonu, tüm yayınların hakları ve alternatif alan adları doğrulanmadı.

Açık arşiv kaynakları deneysel ve varsayılan kapalıdır. Sadece doğrulanabilir hak ve eşleşme bilgisi olan MP4/WebM sonuçları üretilir.

## v0.39.0 — dayanıklılık
```sh
node tests/reliability.js
```
Toplam 914 yürütülen yerel kontrol (559 önceki + 355 yeni; tamamı başarılı).
Yeni kontroller: 29 sağlayıcının tarayıcı globals olmadan yüklenmesi; 25 alternatifin engelli/boş ağda güvenli sonuç vermesi; 2 ana kolektörün hatalı ve geciken adaptörlerden bağımsız dönmesi; mevcut alan adlarının ve sağlayıcı kimliklerinin korunması; TMDB v4/Wikidata ve mevcut yedek adres geçişi.

Tüm 289 kayıt, 266 benzersiz ana/yedek HTTPS adresi: 142 HTTP 200, 47 yönlendirme, 13 zaman aşımı, 64 diğer HTTP sonuçları. Önceki rapordaki yanıtlar birleştirildi; ilk geçişte zaman aşımı olanlar ve eksik yedekler tekrar kontrol edildi. Ayrıntı: `http-audit-all-2026-12-30.json`.
Hiçbir kaynak kaydı silinmedi; otomatik etkinlik tercihleri değişmedi.
Bu testler gerçek Nuvio/QuickJS cihazı veya tüm yayınların oynatılması yerine Node VM benzetimi ve HTTP metadata denetimi kullanır.

## v0.40.0 — dil ve kalite
- 40 sıralama testi; 15 keşif testi; önceki 914 kontrol yeniden çalıştırıldı. Toplam 969 kontrol başarılı.
- 4K/UHD/2160p aynı çözünürlük katmanı; 60fps, x265, HDR sayıları çözünürlükle karıştırılmıyor. Dolby Vision ile Dolby Atmos ayrı.
- Türkçe ses ve altyazı sağlayıcı beyanına göre öncelikli. Dil veya format belirsizse tahmin yok.
- 7 aday resmi kanıt bağlantılarıyla `sources/provider-candidates.json` içinde kayıtlı. Doğrudan Nuvio oynatma yetkisi doğrulanmadı, aktif scraper sayısı değişmedi.
- Watch Providers aracı sahte API yanıtlarıyla sınandı; gerçek TMDB çağrısı için kullanıcı anahtarı gerekir.

## v0.41.0 — dış manifest karşılaştırması ve metadata

`node tests/compare-manifests.mjs`: 34 kontrol; altı manifestte 279 kayıt, 229 GitHub dosya yolu varlığı, 50 kontrol edilmemiş dosya, tekrar/bozuk kayıt doğrulaması. Ayrıntı: `external-manifest-comparison-2026-12-30.json`.

`node tests/stream-ranking.js`: 61 kontrol (21 yeni); çoklu ses izleri, altyazı dil alanı önceliği, bitişik fps, HDR10+ / Dolby Vision ve iki sağlayıcıdaki metadata aktarımı. Tüm önceki testler yeniden çalıştırıldı: 1+33+362+145+18+355+61+15+34 = **1024 başarılı yerel kontrol**. Gerçek cihaz/oynatma ve yayın hakları doğrulanmadı; dış sağlayıcı kodları çalıştırılmadı. 29 kayıt ve 236 ana adaptör korundu.

## v0.42.0 — manifest federasyonu ve akış tekilleştirme

- `node tests/manifest-federation.mjs`: 1174 kontrol; 279 kayıt, 6 depo, 36 ortak kimlik, her kayıt için benzersiz ad alanı ve format kontrolü. Başarısız HTTP, izin verilmeyen yönlendirme, büyük/belirsiz manifest ve tekrar senaryoları.
- `node tests/stream-ranking.js`: 71 kontrol; aynı URL/başlıklı sonuçların altyazı birleştirmesi, farklı başlıklı sonuçların korunması, giriş verisinin değişmemesi.
- Tüm testler tekrar yürütüldü: **2208 yerel kontrol başarılı** (önceki 1024 + 10 sıralama + 1174 federasyon).
- `node tools/manifest-federation.mjs --refresh`: 6/6 gerçek HTTPS manifest isteği başarılı, 279 kayıt. Özet: `manifest-refresh-2026-12-30.json`. Akış/medya dosyası alınmadı; dış sağlayıcı JS çalıştırılmadı; gerçek Nuvio cihazında oynatma doğrulanmadı.
- 29 Vadi sağlayıcı kaydı ve 236 ana adaptör korundu, yeni dış oynatma sağlayıcısı eklenmedi.

Tek komutla yerel test: `node tools/test-all.mjs`.

## v0.43.0 — gerçek film dosyası

Yeni varsayılan açık sağlayıcı, TMDB 160 için doğrulanmış WebM döndürür. `node tools/test-all.mjs`: 8 paket, 2228 yerel kontrol başarılı (2208 önceki + 2 yeni manifest yükleme kontrolü + 18 yeni sağlayıcı kontrolü).

`python tools/verify-classics.py`: kamu malı, ses parçası olmayan kaynak için gerçek HTTP 200, 5.590.218 byte, 51.7 saniye, VP8 540×360, 1551 video karesi; tam FFmpeg çözümleme başarılı. Sağlayıcının URL'si indirilen dosyayla birebir aynı. `verified-classics-live-2026-12-30.json` raporu. Video dosyası depoya eklenmedi. Gerçek Nuvio cihazı, dizi ve anime oynatma doğrulanmadı. Dış altı depodan yeni oynatılabilir kaynak eklenmedi.

## v0.44.0 — film metadata yedeği

24 yeni kontrol; 9 test paketi, toplam **2252 yerel kontrol** başarılı. `node tools/verify-metadata.mjs` gerçek Wikidata metadata testi; SPARQL hatası benzetildi, Yıldızlararası, Dune: Part Two, Başlangıç için iki sağlayıcıda 6/6 kimlik çözümü. İlk denemede Dune etiket yokluğu nedeniyle başarısızdı, P1476 ile giderildi ve tekrar doğrulandı. `metadata-live-2026-12-30.json` raporu. Medya veya yayın adresi test edilmedi, yeni film oynatma sağlayıcısı eklenmedi.

## Kaynak yenileme

`node tests/link-health.mjs`: 30 yerel kontrol; HTTP sınıflandırması, eski gözlem, URL'siz rapor, yinelenen kayıt reddi ve son başarılı metadata snapshot'ının geçici ağ hatasında korunması. 30 Aralık 2026 yerel gerçek manifest metadata yenilemesi: 6/6 başarılı, 279 kayıt. Tarihli önceki HEAD raporunda 289 gözlem, 266 benzersiz adres, 262 kaynak, 112 inceleme gerektiren birincil gözlem; bunlardan 4'ünde geçmişte erişilebilir yedek görülmüş. Medya dosyası veya sağlayıcı betiği çalıştırılmadı.

## 31 Aralık 2026 TSİ: güncel ana sayfa tekrar denetimi

`python3 tests/homepage-recheck.py`: 5 test başarılı; HTTPS kök adres filtresi, özel IP reddi, HEAD sınıflandırması, tekrar ayıklama ve yönetilen ağ proxy'si HEAD garantisi. 112 kaynak, 123 benzersiz uygun ana sayfa, 136 kayıt. Saat 00:06 TSİ yönetilen ağ proxy'sinden sonuç: 1 erişilebilir, 39 yönlendirme, 25 erişim reddi, 24 ağ hatası, 11 geçici hata, 6 HTTP 404, 3 HEAD desteklenmiyor ve 3 kök adres olmadığı için atlandı. DMAX/TLC resmi adresleri yayın yerine kurumsal bilgi sayfasına yönleniyor. Sonuçlar `homepage-recheck-2026-12-31.json`: medya, kaynak betiği veya yayın oynatma testi değil; hiçbir yeni yayın adresi etkinleştirilmedi.

## 31 Aralık 2026: güvenli domain güncelleyici

`node --test tests/update-domains.test.cjs`: 17/17 test. Doğrulanmamış yönlendirme ve sayısal domain taraması yok; 403/429/503 veya timeout durumunda değişiklik yapılmaz. Kesin alan/dosya sayısı, özel IP reddi, hedef 200, sözdizimi denetimi ve boş kayıtla no-op doğrulandı. Ana depo üzerinde 56 dosya tarandı, 0 doğrulanmış geçiş ve 0 değişiklik. `node tools/test-all.mjs`: 10 yerel paket başarılı. Canlı yayın veya sağlayıcı adresleri değiştirilmedi.
