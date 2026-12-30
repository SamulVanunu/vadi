# Vadi — Nuvio eklentisi

Nuvio için film ve dizi kaynakları. İki ana sağlayıcı, 25 isteğe bağlı alternatif kaynak ve iki açık arşiv sağlayıcısı içerir:

- **Türkçe Kaynaklar** — Türkçe dublaj/altyazılı film ve diziler, yerli diziler
  (ATV, Show TV, Kanal D, puhutv, TRT1, TV8, Star TV, NOW, DMAX, TLC, TV2, Kanal 7 ve Minika'daki ücretsiz bölümler dahil;
  kanal siteleri yalnız Türkiye'den açılabilir).
- **Global Kaynaklar** — Türkçe dışı kaynaklar; akışlara Türkçe/İngilizce altyazı ekler.

## Doğrulanmış alan adı güncelleyici

`node scripts/update-domains.js` önizleme, `node scripts/update-domains.js --apply` kontrollü değişiklik, `node --test tests/update-domains.test.cjs` test. GitHub Actions her 6 saatte bir ve elle çalıştırılabilir.

`sources/domain-migrations.json` dosyası başlangıçta boştur. Bir geçiş kaydı yalnız aynı kaynak olduğu doğrulanmış eski/yeni HTTPS originleri, sağlayıcıya ait kanıt, medya olmayan kontrol yolu ve tam dosya/match sayılarıyla onaylanabilir. Örnek yapı (örnek adresler için gerçek ağ çağrısı yapılmaz):

```json
{
  "schema": 1,
  "migrations": [
    {
      "id": "verified-provider",
      "from": "https://old.example.com",
      "to": "https://new.example.com",
      "approved": true,
      "identityVerified": true,
      "evidence": "https://example.com/announcement",
      "healthPath": "/",
      "files": [{"path": "providers/example.js", "count": 1}]
    }
  ]
}
```

Yalnız `domains`, `base` ve `BASE_URL` alanlarındaki kesin origin eşleşmeleri değişir. Yerel yapılandırma ve alternatif kaynak dosyaları da taranır; eşleşme adedi veya dosya listesi farklıysa hiçbir değişiklik yapılmaz. Eski adres HTTP 200 dönüyorsa korunur; hata/timeout/403/429/5xx, onaysız yönlendirme, özel DNS adresi veya başarısız hedef varsa atlanır. Yalnız kayıtlı aynı sağlayıcının hedef adresi HEAD ile kontrol edilir. Otomatik numaralı domain taraması, medya indirme ve engel aşma yoktur. HTTP 200 yayın çalışırlığı değildir. Gerçek dosya farkı oluşursa sözdizimi, Git diff ve mevcut test kapısı sonrasında normal Git push yapılır; korumalı dal kuralları aşılmaz.

## Kaynak yenileme ve eski bağlantı denetimi

`node tools/link-health.mjs`: son kayıtlı HEAD denetimini kaynak bazında sınıflandırır. 200, yönlendirme, erişim reddi, 404/410, zaman aşımı ve geçici sunucu hataları ayrı tutulur. Eski sonuçlar yeni ölçüm gibi gösterilmez, URL'ler rapora girmez. Yedeğin önceki HEAD başarısı oynatma veya kullanım onayı değildir.

`node tools/link-health.mjs --refresh`: yalnızca kayıtlı altı dış deponun manifest metadata bilgisini yeniler. Başarılı son snapshot `.vadi-cache/manifest-health.json` dosyasında korunur; bir sonraki ağ hatasında o son iyi snapshot kullanılır ve eski olarak işaretlenir. `--output rapor.json` ile rapor dosyasına yazılabilir.

`python3 tools/homepage-recheck.py --output homepage-recheck.json`: önceki rapordaki incelemeye alınmış 112 kaynağın mevcut HTTPS ana sayfalarını HEAD ile tekrar kontrol eder. Yalnız kök adresleri, normal TLS sertifika kontrolü ve doğrudan ağda herkese açık sabitlenmiş DNS adresleri; yönlendirme takibi yok. Kısıtlı ağda erişilebilirliği kanıtlanmayan adresler ağ hatası olarak kalır. Medya adresleri, özel IP'ler ve kimlik bilgileri test edilmez.

GitHub Actions her gün ve elle çalıştırılabilir; son iyi snapshot önbelleğe, URL'siz metadata ve yeni ana sayfa raporları iş çıktısına kaydedilir. Sağlayıcı kodu çalıştırılmaz, medya indirilmez, yeni alan adı aranmaz ve kaynaklar otomatik etkinleştirilmez. Bozuk yayın adresi ancak doğrulanmış yeni adres sağlandığında değiştirilir.

## v0.44.1 — depo kilidi düzeltmesi

Nuvio'da `enabled: false` kullanıcı tercihi değil depo kilididir. Açık arşiv sağlayıcıları Wikimedia Commons ve Library of Congress için kilit kaldırıldı. Hak, kimlik, URL ve dosya türü filtreleri korunur; 25 doğrulanmamış alternatif devre dışı ve tüm 30 kayıt korunur. Yerel sahte yanıt testleri dışında gerçek cihazda oynatma doğrulanmadı.

## v0.44.0 — film kimliği yedek çözümleme

TMDB/SPARQL hatalarında Wikidata varlık API'si üzerinden kesin kimlik doğrulaması ve P1476 başlık yedeği; JWT anahtarı Bearer başlığında kalır. [Canlı metadata testi](tests/metadata-live-2026-12-30.json): üç film için iki ana sağlayıcıda 6/6 çözümleme. 2252 yerel kontrol başarılı. Yeni oynatılabilir kaynak veya medya testi eklenmedi; 30 sağlayıcı korunur.

## v0.43.0 — doğrulanmış doğrudan film sağlayıcısı

Doğrulanmış Klasikler yeni ve varsayılan açık: TMDB 160 (1896 sessiz kısa film), gerçek HTTP 200, 51.7 saniye, 1551 VP8 görüntü karesi, tam FFmpeg çözümleme başarılı. [Gerçek dosya raporu](tests/verified-classics-live-2026-12-30.json), `python tools/verify-classics.py`. 30 kayıt (önceki 29 korunur), 236 ana adaptör ve 2228 yerel kontrol. Tek film kapsamı; Nuvio cihazında, dizi/anime oynatmada veya altı dış depodan yeni oynatılabilir kaynaklarda doğrulama yoktur.

## v0.42.0 — manifest federasyonu ve sonuç tekilleştirme

Altı dış manifest, 279 kayıt, 36 ortak kimlik: `node tools/manifest-federation.mjs --refresh` ile canlı metadata yenileme, hata halinde snapshot, ad alanı ve format normalizasyonu. Altı HTTPS manifest isteği başarılı. İki ana sağlayıcıda URL ve HTTP başlıklarına göre tekilleştirme, altyazı izlerinin birleştirilmesi. 2208 yerel kontrol, yedi test paketi: `node tools/test-all.mjs`. 29 sağlayıcı ve 236 ana adaptör korunur. Yeni dış kaynaklar yalnız metadata federasyonunda yer alır; aktif oynatma entegrasyonu veya gerçek cihaz oynatma testi yapılmadı.

## v0.41.0 — dış depo denetimi ve metadata

Altı Nuvio manifesti, 279 kayıt: 179 birebir eşleşme, 40 benzersiz farklı kimlik ve 57 opak/gruplu kayıt. Beş GitHub deposunda 229 sağlayıcı dosyasının varlığı doğrulandı. [Karşılaştırma raporu](tests/external-manifest-comparison-2026-12-30.json) ve `node tools/compare-manifests.mjs` ile yerel karşılaştırma. Dış kod otomatik çalıştırılmaz; yayın izni doğrulanmadığından yeni oynatılabilir kaynak eklenmedi. Çoklu ses, altyazı dili, bitişik FPS ve HDR metadata sıralaması iyileştirildi. 1024 yerel kontrol başarılı, gerçek cihaz testi yapılmadı. 29 sağlayıcı ve 236 ana adaptör korundu.

## v0.40.0 — dil, kalite ve kaynak keşfi

Türkçe dublaj ve altyazı önceliği, 4K/UHD, HDR10+ ve Dolby Vision tanıma iki ana sağlayıcıda iyileştirildi. Mevcut 29 sağlayıcı ve 236 adaptör korunuyor. 969 yerel kontrol başarılı; cihazda gerçek oynatma doğrulanmadı. [7 yeni aday](sources/provider-candidates.json) doğrudan oynatma yetkisi doğrulanmadığından aktif sağlayıcı olarak eklenmedi. [TMDB yayın rehberi](sources/README.md) ayrı bir keşif aracıdır; gerçek API çağrısı kullanıcı anahtarı gerektirir.

## v0.39.0 — dayanıklılık ve tam envanter

29 sağlayıcı ve 236 ana adaptör korunur. 25 alternatifin ortak motoruna metadata yedekleri, mevcut alan adı yedekleri ve sınırlı çalışma zamanı uyumluluğu eklendi. Ana kolektörler zaman sınırında mevcut sonuçları döndürür; geciken kaynak diğerlerini durdurmaz. 914 yerel kontrol ve 266 benzersiz ana/yedek adres denetimi: [rapor](tests/README.md). Gerçek oynatma doğrulanmadı.

## v0.38.0 — denetim ve açık arşivler

Wikimedia Commons ve Library of Congress deneysel olarak eklendi. Varsayılan kapalı; açık hak beyanı ve film eşleşmesi olmayan kayıtlar dönmez. 559 yerel kontrol ve 243 benzersiz birincil adresin HEAD denetim sonuçları [test raporunda](tests/README.md). Gerçek oynatma doğrulanmadı.

## Türkçe Kaynaklar'daki siteler

HDFilmCehennemi, DiziYou, HDFilmDelisi, FilmModu, DiziBak, DDiziBox, SetFilmizle,
HDFilmizle (.best ve .live/.to/.vip), DiziFilmizle, DDizi, ATV, Show TV, Kanal D,
puhutv, TRT1, TV8, Star TV, NOW, DMAX, TLC, TV2, Kanal 7, Minika Çocuk, Minika Go, YabancıDizi, Dizibal, LiderFilm, HDFilmDiziIzle, DiziPod, SinemaIzle,
Dizimanya, RoketDizi, SinemaCX, HintFilmIzle, Filmizyon, WebteIzle, FilmMakinesi,
FilmizleTV, DiziFilmNow, HDFilmizleyelim, Dizirex, Dizigom, CanliDizi, DDizimag,
DiziAbi, Dizibaba, DiziBol, DiziCehennemi, Diziizle, DiziMom, DiziBox, DiziSol,
Dizilla, FullHDFilmizlesene, JetFilmizle, KultFilmler, BuzFilmizle, ZipFilmizle, Sinezy,
BiCaps, FilmDozu, FilmiFullizle, HDFilmizle (biz), FilmKovasi, IzleFilm, KralFilmizle,
LoveFilm, NetFilmizle, OnlineFilmizle, WebFilmizle, FilmciBaba, VenusFilmizle, FilmGecesi,
DiziDad, DiziCan, DiziFon, DiziKutusu, Dizirella, Dizilab, TrDiziIzle, ZDizi, DiziLife,
WebDramaTurkey, KoreanTurk, DiziKorea, AsyaFanatikleri, AsyaDizi, AsyaDizileriIzle, AsyaMax,
AsyaFilmizle, BirAsyaDizi, AsyaAnimeleri, AsyaWatch, Sinemakolik, DiziPal, SelcukFlix,
DiziRoll, Dizist, 720pIzle, SezonlukDizi, FilmEkseni, FullHDFilm, TvDiziler, DiziBoxIzle,
UltraFilmizle, SiyahFilmizle, Dizi75, Dizi78, FilmizleHub, StreamCore, JPVid, Arc018, HDFilm (hdfilm.us), 666Film, SuperFilmizle, TavsiyeFilmizle, SinemaTV, DiziWatch, SuperFilmGeldi, UğurFilm, DiziPalHub, DiziPal Orjinal, 4KFilmİzlesene, Wfilmizle.

Kore/Asya ve diğer diziler: Sinemetrik, FilmizleCH, HDKore, DramaDizilerim, DramaDünyam,
DramaVakti, MiniDiziİzle, YerliDiziler, Weboo, OnlineDizi, DiziAsia, DiziAsya, AsyaLog, Shortizle, TürkçeDizi,
FilmizleHell, YeşilçamTV, Film Mirasım (Kültür Bakanlığı arşivi), BelgeselX, YouTube (resmi
kanallardaki tam bölüm / tek parça filmler), DiziGecesi (Filemoon oynatıcısı), RecTV, İnat TV ve SineWix
(uygulama arayüzleri).

Anime: Aniarşiv, AnimeciX, Animeler, AnimeTR, Animexe, TürkAnime, TürkçeAnime, TurkAnime TV,
SonAnime, OpenAnime, SeiCode, AniMOM, AnimeIzle, Anizium, AnimePrax, TRanimaci, OnePaceTR (yalnız One Piece).
Çizgi film: ÇizgiMax, Çizgi Site, Türkçe Çizgi Film Arşivi, ÇizgiVeDizi, ÇizgiDizi.
Anime siteleri yalnız TMDB'de animasyon türündeki Japon/Çin/Kore yapımlarında, çizgi film
siteleri yalnız animasyonlarda aranır; diğer yapımlarda bu sitelere istek gitmez.

Alan adları `config.json` ve `providers/turkce.js` içindeki `DEFAULT_CONFIG`'te durur;
bir site adres değiştirirse ikisinde de güncellenir.

## Global Kaynaklar'daki siteler

VixSrc (İngilizce/İtalyanca HLS), Internet Archive (kamu malı filmler), OpenSubtitles
(Türkçe/İngilizce altyazı ekleme).

Hint indirme siteleri (Hintçe/çift ses, 480p–4K MKV): HDHub4u, 4KHDHub, MoviesDrive,
VegaMovies, MoviesMod, UHDMovies (HubCloud, HubCdn, Hubstream, Pixeldrain, StreamTape,
Driveseed/Video-Seed zincirleri çözülür; ölü dosya bağlantıları elenir), MultiMovies ve
HDPlay4u (HLS), KMMovies (R2 / Pixeldrain / Skydrop), 4KHDClub (TakeFile 4K), DesiFlix.

Hint dilleri: Einthusan (Hintçe, Tamil, Telugu, Malayalam, Kannada, Bengalce; yalnız bu
dillerdeki yapımlarda aranır).

Hintçe dublajlı çizgi film ve anime: ToonStream, PureToons, AnimeSalt (Abyss oynatıcısı
eklentinin içinde çözülür), LS2AllAnimes, TopCartoons (yalnız animasyonlarda aranır).

Yayın API'leri (İngilizce/çok dilli HLS, 4K'ya kadar): Castle, MovieBox (çok dilli ses, DASH, Türkçe altyazı), DahmerMovies, VidFast, VidCore, VidUp, Hexa, Xpass, Velarium (iş kanıtı eklentide çözülür), BingeBang, CineCat, Watch2Movies, FlixNetwork. VidFast/VidCore/Velarium akışlarına Türkçe ve İngilizce altyazı eklenir.

Ek yayın kaynakları: VidCloud, NetMirror (Netflix / Prime Video / Hotstar yansısı), VidRock, VidLink, Watch2Movies, Goojara, HDRezka (varsa Türkçe dublaj önce gelir), PlayIMDb.

Japonca anime (altyazılı/İngilizce dublaj; bölüm AniList üzerinden eşlenir, yalnız animasyonlarda aranır): Kurage, ReAnime (FlixCloud MKV), AniZone, AnimeWorld (Hintçe dublaj, Abyss), AniKoto (MegaPlay), AniKage.

TMDB kimliğiyle çalışan ek yayın API'leri: VidBolt (7 sunucu, çoklu ses), Cinezo (4K/HDR), VidSpark (6 arka uç), FrameX TV, ThugTV, VidRift (4K'ya kadar), NetMirrors (Hintçe ve diğer dublajlar), 123Movies, Movix (Fransızca VF/VOSTFR). Ölü bağlantılar ve 1080p altı kopyalar (daha iyisi varken) elenir.

Doğrulamalı indirme arşivleri: FzMovies ve TvSeries.in (IMDb kimliği eşleşmeli MP4), Waploaded (film/dizi, İngilizce/Türkçe altyazı), PurStream (Fransızca, TMDB kimliği eşleşmeli), RareFilmm (nadir eski filmler, ok.ru).

LMScript (film/dizi API'si, IMDb/TMDB kimliği eşleşmeli). VidCloud'a yedek API adresi eklendi. Zenkaii (ReAnime gömüsü, FlixCloud MKV; yalnız animasyonlarda). DocumentaryArea (belgeseller, HD/SD MP4 + altyazı). AnimeAV1 ve AnimeYTX (İspanyolca altyazılı/dublajlı anime; yalnız animasyonlarda; Byse, BurstCloud, FireLoad, Mytsumi, Abyss oynatıcıları).

Global alan adları `providers/global.js` içindeki `DEFAULT_CONFIG`'te durur.

## Kurulum

1. Nuvio → **Ayarlar → Local Scrapers** (sürüme göre *Plugins*) → **Add Repository**
2. Adresi gir:

   ```
   https://raw.githubusercontent.com/SamulVanunu/vadi/master/manifest.json
   ```

3. Ana iki sağlayıcıyı aç; bir film ya da dizi seçince akışlar gelir.
4. v0.44.1: Wikimedia Commons ve Library of Congress kullanıcı tarafından açılıp kapatılabilir. 25 **(Alternatif)** sağlayıcı depo tarafından devre dışı tutulur; Nuvio'da anahtarı kilitlidir. Bu kaynaklar doğrulanmadan etkinleştirilmez.

Alternatif sağlayıcıların kaynak kodu ve derleme/test komutları: [`nuvio-tr/`](nuvio-tr/README.md).

## Vadi Katalog (Canlı TV, kanal dizileri, yabancı film ve diziler)

Nuvio eklentileri (Local Scrapers) katalog gösteremez; canlı yayınlar, kanal dizileri ve
yabancı film/dizi satırları ayrı bir katalog eklentisi olarak gelir.

1. Nuvio → **Ayarlar → Addons** (sürüme göre *Eklentiler*) → **Add Addon**
2. Adresi gir:

   ```
   https://raw.githubusercontent.com/SamulVanunu/vadi/master/katalog/manifest.json
   ```

3. Ana sayfada kategori kategori satırlar çıkar:
   - **Canlı TV · Tümü** ve tür satırları: Ulusal, Haber, Spor, Çocuk, Belgesel, Müzik,
     Dini, Eğitim. Kanala dokununca canlı yayın açılır.
   - **ATV, Show TV, Kanal D, Star TV, NOW, TRT 1, TV8, Kanal 7, TV2 Dizileri**: yeniden
     eskiye sıralı; her kanal satırında türe göre süzme (Dram, Komedi, Aile…) vardır.
   - **Yabancı Film** ve **Yabancı Dizi**: Popüler, Yeni Çıkanlar, En Yüksek Puanlı ve tür
     satırları (Aksiyon, Macera, Animasyon, Biyografi, Komedi, Suç, Belgesel, Dram, Aile,
     Fantastik, Tarih, Korku, Gizem, Romantik, Bilim Kurgu, Spor, Gerilim, Savaş, Western;
     dizilerde ayrıca Gerçeklik, Talk Show, Yarışma). Her satır 300 yapıma kadar sayfa sayfa
     yüklenir.

   Film/dizi sayfası ve bölüm listesi bu katalog eklentisinden gelir; bölüm ya da film
   seçince akışlar Vadi eklentisinden (Türkçe ve Global Kaynaklar) gelir. İstemediğin
   satırları Nuvio'nun katalog ayarlarından gizleyebilirsin.

Kanallar ve yayın adresleri `katalog/kanallar.json`, kanalların dizileri
`katalog/diziler/<kanal>.txt` (her satır `IMDb kimliği|dizi adı|yıllar`), dizilerin bölüm
listeleri `katalog/bolumler.json`, yabancı film/dizi listeleri ve bölümleri
`katalog/yabanci.json` içinde durur; bölüm listesi olmayan dizi katalogda çıkmaz.
Düzenledikten sonra `node tools/katalog.mjs` (kapak resimleri için `python3 tools/resimler.py`)
dosyaları yeniden üretir. Kanal yayınlarının çoğu yalnız Türkiye'den açılır.

## Güncelleme

Yeni sürüm yayınlandığında Nuvio eklentiyi kendisi yeniler. Gelmezse depoyu
Nuvio'dan kaldırıp yeniden ekle.

## Not

Bu depo yalnızca bağlantı bulan betikler içerir; hiçbir video barındırmaz.
Kullanım sorumluluğu kullanıcıya aittir.
