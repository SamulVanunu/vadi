// Nuvio "Türkçe Kaynaklar" sağlayıcısı.
// Tek dosya: Nuvio QuickJS çalışma zamanı yerel require desteklemiyor.
'use strict';

var TR_MAP = {
  'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u',
  'â': 'a', 'î': 'i', 'û': 'u', 'ê': 'e', 'ô': 'o'
};

// Başlığı karşılaştırılabilir hale getirir: küçük harf, Türkçe harf katlama,
// noktalama → boşluk. "Aşk-ı Memnu (2008)" → "ask i memnu 2008"
function normalizeTitle(s) {
  if (!s) return '';
  var v = String(s)
    .replace(/İ/g, 'i').replace(/I/g, 'i')
    .toLowerCase()
    .replace(/[çğıöşüâîûêô]/g, function (ch) { return TR_MAP[ch] || ch; })
    .replace(/[^a-z0-9]+/g, ' ');
  return v.trim().replace(/\s+/g, ' ');
}

function tokens(s) {
  var n = normalizeTitle(s);
  return n ? n.split(' ') : [];
}

// Aday başlığın sorguya benzerliği (0..1). Yıl farkı çarpımsal ceza:
// aynı yıl 1, ±1 yıl 0.85, 2+ yıl 0.25. Yıl yoksa ceza yok.
function titleScore(query, queryYear, candidate, candidateYear) {
  if (!candidate) return 0;
  var a = tokens(query);
  var b = tokens(candidate);
  if (!a.length || !b.length) return 0;

  var setA = new Set(a);
  var setB = new Set(b);
  var inter = 0;
  setA.forEach(function (t) { if (setB.has(t)) inter += 1; });
  var union = setA.size + setB.size - inter;
  var sim = union > 0 ? inter / union : 0;
  // Sorgunun tüm kelimeleri adayda geçiyorsa (ör. "Inception" ⊂
  // "Başlangıç - Inception") benzerliği güçlendir.
  var allIn = true;
  setA.forEach(function (t) { if (!setB.has(t)) allIn = false; });
  if (allIn) sim = Math.max(sim, 0.9);

  // Tersine kapsam: site başlığı TMDB başlığının kısaltması olabiliyor
  // ("Ayla" ⊂ "Ayla: Savaşın Kızı"). Yıl çarpanı yanlış eşleşmeyi eliyor.
  var allBack = true;
  setB.forEach(function (t) { if (!setA.has(t)) allBack = false; });
  if (allBack) sim = Math.max(sim, 0.85);

  var yearFactor = 1;
  if (candidateYear !== null && candidateYear !== undefined && queryYear) {
    var diff = Math.abs(Number(candidateYear) - Number(queryYear));
    if (diff >= 2) yearFactor = 0.25;
    else if (diff === 1) yearFactor = 0.85;
  }

  return sim * yearFactor;
}

// TMDB başlığı çoğu zaman alt başlıklı ("Ayla: Savaşın Kızı"), siteler ise kısa
// adı listeliyor. Aramada sırayla denenacak sorguları üretir.
function queryVariants(details) {
  var out = [];
  var ekle = function (metin) {
    var s = String(metin == null ? '' : metin).replace(/\s+/g, ' ').trim();
    if (!s) return;
    if (out.indexOf(s) === -1) out.push(s);
    var kisa = s.split(/[:|]/)[0].replace(/\s*\((?:19|20)\d\d\)\s*$/, '').trim();
    if (kisa.length >= 4 && out.indexOf(kisa) === -1) out.push(kisa);
  };
  ekle(details && details.title);
  ekle(details && details.originalTitle);
  return out;
}

var ADAPTERS = [];

// Bir akış nesnesi üretir. Nuvio alanları: name, title, url, quality, type, headers.
function buildStream(opts) {
  opts = opts || {};
  var parts = [];
  if (opts.quality) parts.push(opts.quality);
  if (opts.audio) parts.push(opts.audio);
  (opts.subs || []).forEach(function (lang) { parts.push(lang + ' Altyazı'); });
  return {
    name: opts.site || 'Türkçe Kaynak',
    title: parts.join(' · ') || 'Akış',
    url: opts.url,
    quality: opts.quality || '',
    type: opts.kind || 'hls',
    headers: opts.headers || {},
    subtitles: opts.subtitles || [],
    provider: opts.site || 'Türkçe Kaynak',
    language: 'tr'
  };
}

function qualityRank(q) {
  var n = parseInt(String(q || '').replace(/[^0-9]/g, ''), 10);
  return isNaN(n) ? 0 : n;
}

// Adaptörleri paralel çalıştırır. Bütçe dolmuşsa adaptör çalıştırılmaz;
// patlayan adaptör diğerlerini etkilemez. Sonuçlar url'e göre tekilleşir,
// kaliteye göre azalan sıralanır.
async function collect(adapters, deadline) {
  var list = [];
  var now = Date.now();
  if (!deadline || now < deadline) {
    var settled = await Promise.allSettled(adapters.map(function (a) {
      return a.run();
    }));
    settled.forEach(function (r, i) {
      if (r.status === 'fulfilled' && Array.isArray(r.value)) {
        list = list.concat(r.value);
      } else if (r.status === 'rejected') {
        console.log('[turkce] ' + (adapters[i].id || 'adaptör') + ' hatası: ' +
          (r.reason && r.reason.message ? r.reason.message : r.reason));
      }
    });
  }
  var seen = new Set();
  var out = [];
  list.forEach(function (s) {
    if (!s || !s.url || seen.has(s.url)) return;
    seen.add(s.url);
    out.push(s);
  });
  out.sort(function (a, b) { return qualityRank(b.quality) - qualityRank(a.quality); });
  return out;
}

// Nuvio giriş noktası. deps yalnızca testlerde enjekte edilir.
async function getStreams(tmdbId, mediaType, season, episode, deps) {
  deps = deps || {};
  // Nuvio hiçbir bağımlılık vermez; kendi HTTP yardımcıları kullanılır.
  // (Eskiden yalnızca getJson takılıyordu, uydurucular http.get bulamıyor ve
  //  her kaynak sessizce boş dönüyordu.)
  var enjekte = deps.http || {};
  var http = {
    get: enjekte.get || function (url, opts) { return httpGet(url, opts); },
    postForm: enjekte.postForm || function (url, fields, opts) { return httpPostForm(url, fields, opts); },
    getJson: enjekte.getJson || function (url, opts) { return getJson(url, opts); }
  };
  var ctx = {
    http: http,
    fetchText: deps.fetchText || function (url) { return httpGet(url).then(function (r) { return r.text; }); },
    deadline: deps.deadline || (Date.now() + 55000)
  };
  var config = await loadConfig(ctx);
  ctx.config = config;
  var details = await tmdbDetails(ctx, tmdbId, mediaType);
  if (!details) {
    console.log('[turkce] TMDB çözümlenemedi, kaynaklar atlandı');
    return [];
  }
  var req = { details: details, mediaType: mediaType, season: season, episode: episode };
  var runnable = ADAPTERS.filter(function (a) {
    if (a.types && a.types.indexOf(mediaType === 'series' ? 'tv' : mediaType) === -1) return false;
    return candidates(config, a.id).length > 0;
  }).map(function (a) {
    return {
      id: a.id,
      // Her adaptöre kendi ctx kopyası: paralel çalışırken `ctx.base`
      // yazan adaptörler birbirinin alan adını ezmesin.
      run: function () { return a.run(Object.assign({}, ctx), req); }
    };
  });
  return collect(runnable, ctx.deadline);
}

function tmdbKey(ctx) {
  // Nuvio kendi anahtarını global olarak veriyor; yoksa config'deki yedek.
  if (typeof TMDB_API_KEY !== 'undefined' && TMDB_API_KEY) return String(TMDB_API_KEY);
  return (ctx && ctx.config && ctx.config.tmdbApiKey) || '';
}

function yearOf(dateStr) {
  var y = parseInt(String(dateStr || '').slice(0, 4), 10);
  return isNaN(y) ? null : y;
}

// TMDB id → başlık, orijinal başlık, yıl, imdb id. Hata → null + günlük.
// ---- başlık/yıl çözümü (TMDB + Wikidata yedeği) ----

// Wikimedia, tarayıcı taklidi User-Agent'lı betik isteklerini 403/429 ile
// karşılıyor; kendisini tanıtan bir metin göndermek gerekiyor.
var WIKIDATA_UA = 'NuvioTurkceKaynaklar/0.2 (kisisel Nuvio eklentisi; TMDB kimligi ile baslik cozumleme)';

// TMDB kaydını çeker. Nuvio'nun verdiği anahtar bazen v3 (?api_key=), bazen
// v4 okuma anahtarıdır (Authorization: Bearer); ikisi de denenir.
async function tmdbRequest(ctx, tmdbId, kind, key) {
  var temel = 'https://api.themoviedb.org/3/' + kind + '/' + encodeURIComponent(tmdbId) +
    '?language=tr-TR&append_to_response=external_ids';
  var denemeler = key ? [
    { url: temel + '&api_key=' + encodeURIComponent(key), headers: null },
    { url: temel, headers: { Authorization: 'Bearer ' + key } }
  ] : [];
  for (var i = 0; i < denemeler.length; i += 1) {
    try {
      var data = await ctx.http.getJson(denemeler[i].url, denemeler[i].headers ? { headers: denemeler[i].headers } : undefined);
      if (data && (data.title || data.name)) return data;
      if (data && data.success === false) {
        console.log('[turkce] TMDB reddetti (' + (data.status_code || '?') + '): ' + (data.status_message || ''));
      }
    } catch (e) {
      console.log('[turkce] TMDB isteği başarısız: ' + (e && e.message ? e.message : e));
    }
  }
  return null;
}

// Wikidata sorgusu: TMDB kimliğinden başlık/yıl/IMDb üretir. Anahtar
// istemediği için TMDB anahtarı bozuk kurulumlarda yedek olarak kullanılır.
function wikidataSorgu(tmdbId, isTv) {
  var ozellik = isTv ? 'P4983' : 'P4947';
  var kimlik = String(tmdbId == null ? '' : tmdbId).replace(/[^0-9]/g, '');
  if (!kimlik) return null;
  var doldurulmus = kimlik.length >= 4 ? kimlik : ('0000' + kimlik).slice(-4);
  return 'SELECT ?item ?trLabel ?enLabel ?yil ?imdb WHERE {' +
    'VALUES ?id { "' + kimlik + '" "' + doldurulmus + '" } ' +
    '?item wdt:' + ozellik + ' ?id . ' +
    'OPTIONAL { ?item rdfs:label ?trLabel FILTER (LANG(?trLabel) = "tr") } ' +
    'OPTIONAL { ?item rdfs:label ?enLabel FILTER (LANG(?enLabel) = "en") } ' +
    'OPTIONAL { ?item wdt:P577 ?yil } ' +
    'OPTIONAL { ?item wdt:P345 ?imdb } } LIMIT 20';
}

async function wikidataDetails(ctx, tmdbId, mediaType) {
  var isTv = mediaType === 'tv' || mediaType === 'series';
  var sorgu = wikidataSorgu(tmdbId, isTv);
  if (!sorgu) return null;
  var url = 'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(sorgu);
  var basliklar = { tr: '', en: '', yil: null, imdb: '' };
  var sonuc = false;

  // Uç nokta ara sıra 429/502 veriyor; temiz sonuç alınana dek iki kez denenir.
  for (var deneme = 0; deneme < 2 && !sonuc; deneme += 1) {
    try {
      var data = await ctx.http.getJson(url, {
        headers: {
          'Accept': 'application/sparql-results+json, application/json',
          // Wikimedia tarayıcı taklidi istemcileri engelliyor; tanıtıcı UA şart.
          'User-Agent': WIKIDATA_UA
        }
      });
      sonuc = true;
      var veriler = data && data.results && data.results.bindings ? data.results.bindings : [];
      // OPTIONAL’lar satırlara dağılabiliyor; ilk dolu değerler birleştirilir.
      var al = function (satir, ad) {
        var hucre = satir[ad];
        return hucre && hucre.value ? String(hucre.value) : '';
      };
      veriler.forEach(function (satir) {
        if (!basliklar.tr) basliklar.tr = al(satir, 'trLabel');
        if (!basliklar.en) basliklar.en = al(satir, 'enLabel');
        if (!basliklar.yil) basliklar.yil = yearOf(al(satir, 'yil'));
        if (!basliklar.imdb) basliklar.imdb = al(satir, 'imdb');
      });
    } catch (e) {
      console.log('[turkce] Wikidata SPARQL denemesi başarısız: ' + (e && e.message ? e.message : e));
    }
  }

  var baslik = basliklar.tr || basliklar.en;
  if (baslik) {
    return {
      title: baslik,
      originalTitle: basliklar.en && basliklar.en !== baslik ? basliklar.en
        : (basliklar.tr && basliklar.tr !== baslik ? basliklar.tr : baslik),
      year: basliklar.yil,
      imdbId: basliklar.imdb || null
    };
  }

  // Son çare: Viki araması (`haswbstatement`). Küçük yanıt verir; parçanın
  // ilk satırı maddenin İngilizce etiketidir, yıl/IMDb gelmez.
  var arama = await wikidataArama(ctx, tmdbId, isTv);
  if (!arama) return null;
  return { title: arama, originalTitle: arama, year: null, imdbId: null };
}

// `haswbstatement:P4947=<id>` araması; SPARQL’a ulaşılamadığında kullanılır.
async function wikidataArama(ctx, tmdbId, isTv) {
  var ozellik = isTv ? 'P4983' : 'P4947';
  var kimlik = String(tmdbId == null ? '' : tmdbId).replace(/[^0-9]/g, '');
  if (!kimlik) return '';
  var doldurulmus = kimlik.length >= 4 ? kimlik : ('0000' + kimlik).slice(-4);
  var metin = kimlik === doldurulmus
    ? 'haswbstatement:' + ozellik + '=' + kimlik
    : 'haswbstatement:' + ozellik + '=' + kimlik + ' OR haswbstatement:' + ozellik + '=' + doldurulmus;
  var url = 'https://www.wikidata.org/w/api.php?action=query&list=search&format=json&formatversion=2&srlimit=1&srsearch=' +
    encodeURIComponent(metin);
  try {
    var data = await ctx.http.getJson(url, {
      headers: { 'Accept': 'application/json', 'User-Agent': WIKIDATA_UA }
    });
    var arama = data && data.query && data.query.search && data.query.search[0];
    if (!arama || !arama.snippet) return '';
    // Etiketler satırlara ayrılmış; ilk satır maddenin İngilizce adı.
    // Satır ayırma, boşlukları tekilleştiren temizliklerden ÖNCE yapılmalı.
    var ham = String(arama.snippet).split('\n')[0];
    var ilkSatir = stripTags(decodeEntities(ham)).trim();
    return ilkSatir;
  } catch (e) {
    console.log('[turkce] Wikidata araması başarısız: ' + (e && e.message ? e.message : e));
    return '';
  }
}

async function tmdbDetails(ctx, tmdbId, mediaType) {
  var isTv = mediaType === 'tv' || mediaType === 'series';
  var key = tmdbKey(ctx);
  var data = await tmdbRequest(ctx, tmdbId, isTv ? 'tv' : 'movie', key);
  if (data) {
    var baslik = isTv ? data.name : data.title;
    var sonuc = {
      title: baslik,
      originalTitle: isTv ? data.original_name : data.original_title,
      year: yearOf(isTv ? data.first_air_date : data.release_date),
      imdbId: (data.external_ids && data.external_ids.imdb_id) || data.imdb_id || null
    };
    // Mutlak bölüm numarası kullanan kaynaklar (kanal siteleri) için.
    if (isTv && Array.isArray(data.seasons)) {
      sonuc.seasons = data.seasons.map(function (x) {
        return { season_number: x.season_number, episode_count: x.episode_count };
      });
    }
    return sonuc;
  }

  // Anahtar yoksa/geçersizse anahtarsız kaynağa düş.
  var wd = await wikidataDetails(ctx, tmdbId, mediaType);
  if (wd) {
    console.log('[turkce] başlık Wikidata’dan alındı: ' + wd.title);
    return wd;
  }
  console.log('[turkce] başlık çözülemedi (id=' + tmdbId + ')');
  return null;
}

var DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
// fastplay CDN'i tarayıcı UA'sıyla 404 veriyor; oynatıcı isteklerinde bu şart.
var EXOPLAYER_UA = 'ExoPlayerLib/2.19.1';

// Cloudflare / JS challenge sayfası mı? 200 dönse bile akış sayılmamalı.
function looksBlocked(text) {
  if (!text) return false;
  return /Just a moment|cf-browser|challenges\.cloudflare|Attention Required|Enable JavaScript and cookies/i
    .test(String(text).slice(0, 4000));
}

// fetch sarmalayıcı: zaman aşımı, varsayılan başlıklar, düzgün hata.
// Not: QuickJS'te sinyal uçuştaki isteği kesmez; asıl koruma çağrı bütçesidir.
async function request(url, opts) {
  opts = opts || {};
  var timeoutMs = opts.timeoutMs || 20000;
  var headers = Object.assign({
    'User-Agent': DEFAULT_UA,
    'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8'
  }, opts.headers || {});
  var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  var timedOut = false;
  var timer = null;
  if (controller && typeof setTimeout === 'function') {
    timer = setTimeout(function () {
      timedOut = true;
      try { controller.abort(); } catch (e) { /* yok say */ }
    }, timeoutMs);
  }
  try {
    var init = {
      method: opts.method || 'GET',
      headers: headers,
      redirect: opts.redirect
    };
    if (controller) init.signal = controller.signal;
    if (opts.body) init.body = opts.body;
    var res = await fetch(url, init);
    if (timedOut) throw new Error('zaman aşımı');
    var text = await res.text();
    return { status: res.status, text: text, finalUrl: res.url || url };
  } catch (e) {
    if (timedOut) throw new Error('zaman aşımı');
    if (e && /abort/i.test(e.name || '')) throw new Error('zaman aşımı');
    throw e;
  } finally {
    if (timer && typeof clearTimeout === 'function') clearTimeout(timer);
  }
}

function httpGet(url, opts) {
  return request(url, Object.assign({ method: 'GET' }, opts || {}));
}

function formEncode(fields) {
  return Object.keys(fields || {}).map(function (k) {
    return encodeURIComponent(k) + '=' + encodeURIComponent(fields[k] == null ? '' : fields[k]);
  }).join('&');
}

function httpPostForm(url, fields, opts) {
  opts = opts || {};
  var headers = Object.assign({
    'Content-Type': 'application/x-www-form-urlencoded',
    'X-Requested-With': 'XMLHttpRequest'
    // Not: `Accept: application/json...` bazı sitelerde (hdfilmcehennemi) 400 döndürüyor.
  }, opts.headers || {});
  return request(url, {
    method: 'POST',
    body: formEncode(fields),
    headers: headers,
    timeoutMs: opts.timeoutMs,
    redirect: opts.redirect
  });
}

async function getJson(url, opts) {
  var res = await httpGet(url, opts);
  if (res.status >= 400) throw new Error('HTTP ' + res.status);
  return JSON.parse(res.text);
}

// Uzak yapılandırma. VDS alan adı belliyken doldurulur:
//   var CONFIG_URL = 'https://<vds>/config.json';
// Boşken yalnızca gömülü DEFAULT_CONFIG kullanılır (ek gecikme yok).
var CONFIG_URL = '';

// Uzak config'e ulaşılamazsa kullanılan gömülü varsayılan (config.json ile aynı).
var DEFAULT_CONFIG = {
  version: 1,
  tmdbApiKey: '',
  sources: {
    hdfilmcehennemi: { enabled: true, priority: 1, domains: ['https://www.hdfilmcehennemi.land', 'https://www.hdfilmcehennemi2.biz'] },
    diziyou: { enabled: true, priority: 2, domains: ['https://diziyou.net', 'https://www.diziyou.love'] },
    hdfilmdelisi: {
      enabled: true, priority: 3,
      domains: ['https://hdfilmdelisi1.com'], embed: ['https://ha.vixolity.com']
    },
    dizibak: {
      enabled: true, priority: 4,
      domains: ['https://dizibak.net'], player: ['https://player.dizibak.net']
    },
    filmmodu: {
      enabled: true, priority: 5,
      domains: ['https://filmmodu.live'], player: ['https://play2.pilavyerplay.top']
    },
    ddizibox: {
      enabled: true, priority: 6,
      domains: ['https://ddizibox.org'], player: ['https://play2.pilavyerplay.top']
    },
    setfilmizle: {
      enabled: true, priority: 7,
      domains: ['https://www.setfilmizle.ltd']
    },
    hdfilmizle: {
      enabled: true, priority: 8,
      domains: ['https://www.hdfilmizle.best']
    },
    dizifilmizle: {
      enabled: true, priority: 9,
      domains: ['https://dizifilmizle.to']
    },
    ddizi: {
      enabled: true, priority: 10,
      domains: ['https://www.ddizi.tel']
    },
    atv: {
      enabled: true, priority: 11,
      domains: ['https://www.atv.com.tr']
    },
    showtv: {
      enabled: true, priority: 12,
      domains: ['https://www.showtv.com.tr']
    },
    kanald: {
      enabled: true, priority: 13,
      domains: ['https://www.kanald.com.tr'], cdn: ['https://kanaldvod.duhnet.tv']
    },
    puhutv: {
      enabled: true, priority: 14,
      domains: ['https://puhutv.com'], api: ['https://dygvideo.dygdigital.com']
    },
    yabancidizi: {
      enabled: true, priority: 15,
      domains: ['https://yabancidizi.news'], player: ['https://vidmoly.biz']
    },
    dizibal: {
      enabled: true, priority: 16,
      domains: ['https://dizibal.org'], player: ['https://play2.pilavyerplay.top']
    }
  }
};

function cloneConfig(c) {
  return JSON.parse(JSON.stringify(c));
}

// Uzak config yalnızca verdiği kaynakları ezer; gerisi gömülü varsayılandan gelir.
function mergeConfig(base, remote) {
  var out = cloneConfig(base);
  if (!remote) return out;
  if (remote.tmdbApiKey) out.tmdbApiKey = remote.tmdbApiKey;
  if (remote.version) out.version = remote.version;
  var sources = remote.sources || {};
  Object.keys(sources).forEach(function (id) {
    out.sources[id] = Object.assign({}, out.sources[id] || {}, sources[id]);
  });
  return out;
}

// Çağrı başına bir kez çekilir; ctx üzerinde saklanır.
// CONFIG_URL boşken hiçbir ağ isteği yapılmaz; ctx.configUrl yalnız testte kullanılır.
async function loadConfig(ctx) {
  if (ctx._config) return ctx._config;
  var cfg = cloneConfig(DEFAULT_CONFIG);
  var url = ctx.configUrl || CONFIG_URL;
  if (url && typeof ctx.fetchText === 'function') {
    try {
      var txt = await ctx.fetchText(url);
      cfg = mergeConfig(DEFAULT_CONFIG, JSON.parse(txt));
    } catch (e) {
      console.log('[turkce] config alınamadı, gömülü varsayılan: ' + (e && e.message ? e.message : e));
    }
  }
  ctx._config = cfg;
  return cfg;
}

// Kaynağın denenecek alan adları; kaynak kapalıysa boş dizi.
function candidates(config, sourceId) {
  var src = config && config.sources ? config.sources[sourceId] : null;
  if (!src || !src.enabled) return [];
  return (src.domains || []).slice();
}

// Kaynağın ek uç noktaları (ör. oynatıcı sunucusu, embed CDN'i).
function sourceList(config, sourceId, field) {
  var src = config && config.sources ? config.sources[sourceId] : null;
  if (!src) return [];
  var v = src[field];
  return Array.isArray(v) ? v.slice() : [];
}

// Alan adlarını sırayla dener; 4xx/engel sayfası → sıradaki. Hiçbiri → null.
async function firstWorking(bases, fn) {
  for (var i = 0; i < bases.length; i += 1) {
    var base = bases[i];
    try {
      var res = await fn(base);
      if (res && res.status && res.status < 400 && !looksBlocked(res.text)) {
        return Object.assign({ base: base }, res);
      }
      console.log('[turkce] ' + base + ' → HTTP ' + (res && res.status));
    } catch (e) {
      console.log('[turkce] ' + base + ' → ' + (e && e.message ? e.message : e));
    }
  }
  return null;
}

// ---- Ortak metin yardımcıları ----

function decodeEntities(s) {
  return String(s == null ? '' : s)
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCharCode(parseInt(n, 16)); })
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

function stripTags(s) {
  return decodeEntities(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

// Nuvio'nun QuickJS çalışma zamanında URL sınıfı YOK (polyfill yalnız console,
// fetch, atob/btoa, AbortController veriyor). Bu yüzden adres ayrıştırmasını
// elle yapıyoruz; `new URL(...)` kullanılırsa her uydurucu sessizce çöker.
function urlParts(url) {
  var m = /^([a-z][a-z0-9+.-]*:)?\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i.exec(String(url || '').trim());
  if (!m || !m[2]) return null;
  var protokol = (m[1] || 'https:').toLowerCase();
  var yol = m[3] || '/';
  return {
    protocol: protokol,
    host: m[2],
    hostname: m[2].replace(/:\d+$/, ''),
    pathname: yol,
    search: m[4] || '',
    origin: protokol + '//' + m[2]
  };
}

function urlOrigin(url) {
  var p = urlParts(url);
  return p ? p.origin : '';
}

// Göreli/klasör üstü adresleri çözer (site kökü + yol kalıpları için yeterli).
function urlJoin(base, ref) {
  var b = String(base || '');
  var r = String(ref || '');
  if (!r) return b;
  if (/^https?:/i.test(r)) return r;
  if (/^\/\//.test(r)) return 'https:' + r;
  var p = urlParts(b);
  if (!p) return r;
  if (r.charAt(0) === '/') return p.origin + r;
  return dirUrl(b) + r;
}

function absUrl(href, base) {
  if (!href) return '';
  if (/^https?:/i.test(href)) return href;
  if (href.indexOf('//') === 0) return 'https:' + href;
  return base.replace(/\/+$/, '') + (href.charAt(0) === '/' ? '' : '/') + href;
}

// ---- hdfilmcehennemi ----

function hfcHeaders(referer) {
  var h = { 'User-Agent': DEFAULT_UA, 'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8' };
  if (referer) h.Referer = referer;
  return h;
}

function b64Bytes(s) {
  var clean = String(s || '').replace(/\\\//g, '/');
  var bin = atob(clean);
  var out = [];
  for (var i = 0; i < bin.length; i += 1) out.push(bin.charCodeAt(i));
  return out;
}

// setplay'in SPG.cerceve(<a>,<b>) çerçevesi: base64 çöz, XOR, "|" öncesi.
function xorDecode(aB64, bB64) {
  var a = b64Bytes(aB64);
  var b = b64Bytes(bB64);
  if (!a.length || !b.length) return null;
  var s = '';
  for (var i = 0; i < a.length; i += 1) {
    s += String.fromCharCode(a[i] ^ b[i % b.length]);
  }
  return s.split('|')[0];
}

function parseSearchArticles(html, base, kind) {
  var out = [];
  var re = /<article[^>]*>([\s\S]*?)<\/article>/gi;
  var m;
  while ((m = re.exec(html))) {
    var block = m[1];
    var tm = /<div class="title">\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(block);
    if (!tm) continue;
    var url = absUrl(tm[1], base);
    if (kind === 'tv' && url.indexOf('/dizi/') === -1) continue;
    if (kind === 'movie' && url.indexOf('/film/') === -1) continue;
    var yearM = /<span class="year">\s*(\d{4})\s*<\/span>/.exec(block);
    out.push({
      url: url,
      title: stripTags(tm[2]),
      year: yearM ? parseInt(yearM[1], 10) : null
    });
  }
  return out;
}

function hfcPlayers(html) {
  var out = [];
  var re = /<a\b[^>]*data-post-id="[^"]*"[^>]*>/gi;
  var m;
  while ((m = re.exec(html))) {
    var tag = m[0];
    var pid = /data-post-id="([^"]*)"/.exec(tag);
    var pname = /data-player-name="([^"]*)"/.exec(tag);
    var pkey = /data-part-key="([^"]*)"/.exec(tag);
    if (pid && pname && pname[1] && pname[1].indexOf('$') === -1) {
      out.push({ postId: pid[1], name: pname[1], key: pkey ? pkey[1] : '' });
    }
  }
  return out;
}

function hlsLanguages(text) {
  var audio = [];
  var sub = [];
  var re = /#EXT-X-MEDIA:[^\r\n]*/g;
  var m;
  while ((m = re.exec(String(text || '')))) {
    var line = m[0];
    var typeM = /TYPE=(AUDIO|SUBTITLES)/.exec(line);
    var langM = /LANGUAGE="([^"]+)"/.exec(line);
    if (!typeM || !langM) continue;
    var code = langM[1].toLowerCase().split('-')[0];
    var label = code === 'tr' || code === 'tur' ? 'TR' : (code === 'en' || code === 'eng' ? 'EN' : code.toUpperCase());
    var list = typeM[1] === 'AUDIO' ? audio : sub;
    if (list.indexOf(label) === -1) list.push(label);
  }
  return {
    audio: audio.map(function (l) {
      if (l === 'TR') return 'TR Dublaj';
      return l + ' Orijinal';
    }).join(' + '),
    subs: sub
  };
}

async function resolveFastplay(ctx, url, site) {
  var origin = urlOrigin(url);
  if (!origin) return [];
  var res = await ctx.http.get(url, { headers: hfcHeaders(origin + '/') });
  if (!res || res.status >= 400 || looksBlocked(res.text)) return [];
  var m = /(?:src|stream)\s*:\s*["'](\/manifests\/[^"']+)["']/.exec(res.text);
  if (!m) return [];
  var pathPart = decodeEntities(m[1]);
  var manifestUrl = /^https?:/i.test(pathPart) ? pathPart : origin + pathPart;
  var headers = { 'User-Agent': EXOPLAYER_UA, 'Referer': origin + '/', 'Origin': origin };
  var langs = {};
  try {
    var master = await ctx.http.get(manifestUrl, { headers: headers });
    if (master && master.status < 400) langs = hlsLanguages(master.text);
  } catch (e) { /* etiket süsü, akış yine döner */ }
  return [buildStream({
    site: site || 'HDFilmCehennemi',
    url: manifestUrl,
    quality: '1080p',
    audio: langs.audio || '',
    subs: langs.subs || [],
    headers: headers,
    kind: 'hls'
  })];
}

// Göreli adresleri çözmek için sayfa adresinin dizinini üretir.
function dirUrl(url) {
  var clean = String(url || '').replace(/[?#].*$/, '');
  var i = clean.lastIndexOf('/');
  return i > -1 ? clean.slice(0, i + 1) : clean + '/';
}

// Bir nesne değişkeninin `{ ... }` gövdesini metinden koparır.
function scopeFor(html, name) {
  return extractBalancedObject(html, 'window.' + name) || extractBalancedObject(html, name) || '';
}

// setplay.skin üç biçim kullanıyor:
//   1) `SPG.cerceve(...)` → fastplay (aşağıda ayrı)
//   2) HDFilmCehennemi SetPlayer: `window.STP = { stream: "manifest.php?t=…" }`
//   3) SetFilmizle köprüsü: `window.STF_KOPRU = { src: "manifest.php?t=…" }`
// Manifest GÖRELİDİR ve yalnız ExoPlayer benzeri bir User-Agent ile gelir
// (tarayıcı UA'sı 404). Dizin, oynatıcı sayfasının kendi adresinden türer.
async function resolveSetplay(ctx, playerUrl, html, site) {
  var text = String(html || '');
  var scope = scopeFor(text, 'STP');
  var stream = /["']?stream["']?\s*:\s*["']([^"']+)["']/.exec(scope);
  if (!stream) {
    scope = scopeFor(text, 'STF_KOPRU');
    stream = /["']?src["']?\s*:\s*["']([^"']+)["']/.exec(scope);
  }
  if (!stream) return [];
  var base = dirUrl(playerUrl);
  var manifestUrl = absUrl(decodeEntities(stream[1]), base);

  var headers = { 'User-Agent': EXOPLAYER_UA };
  var subtitleHeaders = { 'User-Agent': DEFAULT_UA };
  var subs = [];
  var tracks = /(?:tracks|subtitles)["']?\s*:\s*\[([\s\S]{0,4000}?)\]/.exec(scope);
  if (tracks && tracks[1].indexOf('{') !== -1) {
    var re = /\{[^{}]*\}/g;
    var item;
    while ((item = re.exec(tracks[1]))) {
      var obj = item[0];
      var src = /(?:file|src|url)["']?\s*:\s*["']([^"']+)["']/.exec(obj);
      if (!src) continue;
      var lang = /(?:lang|language)["']?\s*:\s*["']([^"']+)["']/.exec(obj);
      var label = /(?:label|name|title)["']?\s*:\s*["']([^"']+)["']/.exec(obj);
      subs.push({
        id: src[1],
        url: absUrl(decodeEntities(src[1]), base),
        language: lang ? lang[1] : 'unknown',
        name: label ? label[1] : 'SetPlay',
        headers: subtitleHeaders
      });
    }
  }

  var quality = null;
  var langs = {};
  try {
    var master = await ctx.http.get(manifestUrl, { headers: headers });
    if (master && master.status < 400 && /#EXTM3U/.test(master.text)) {
      quality = hlsQuality(master.text);
      langs = hlsLanguages(master.text);
    }
  } catch (e) { /* kalite etiketi süsü */ }

  return [buildStream({
    site: site || 'SetPlay',
    url: manifestUrl,
    quality: quality,
    audio: langs.audio,
    subs: langs.subs || [],
    headers: headers,
    subtitles: subs,
    kind: 'hls'
  })];
}

async function resolvePlayer(ctx, url, referer, site) {
  if (/setplay\./i.test(url)) {
    var sp = await ctx.http.get(url, { headers: hfcHeaders(referer) });
    if (!sp || sp.status >= 400 || looksBlocked(sp.text)) return [];
    var m = /SPG\.cerceve\(\s*["'][^"']*["']\s*,\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']\s*\)/.exec(sp.text);
    var fast = m ? xorDecode(m[1], m[2]) : null;
    if (!fast) {
      var f = /https?:\/\/fastplay\.[a-z]+\/[^"'<>\s\\]+/i.exec(sp.text);
      if (f) fast = f[0];
    }
    if (fast) {
      var viaFast = await resolveFastplay(ctx, fast, site);
      if (viaFast.length) return viaFast;
    }
    var stp = await resolveSetplay(ctx, url, sp.text, site);
    return stp;
  }
  if (/fastplay\./i.test(url)) return resolveFastplay(ctx, url, site);
  return [];
}

async function hfcSearch(ctx, title, year, kind) {
  var base = ctx.base || 'https://www.hdfilmcehennemi.land';
  var res = await ctx.http.get(base + '/?s=' + encodeURIComponent(title), {
    headers: hfcHeaders(base + '/')
  });
  if (!res || res.status >= 400 || looksBlocked(res.text)) return [];
  var items = parseSearchArticles(res.text, base, kind);
  items.forEach(function (it) {
    it.score = titleScore(title, year, it.title, it.year);
  });
  return items
    .filter(function (it) { return it.score >= 0.5; })
    .sort(function (a, b) { return b.score - a.score; });
}

async function hfcResolve(ctx, pageUrl) {
  var base = ctx.base || urlOrigin(pageUrl);
  if (!base) return [];
  var page = await ctx.http.get(pageUrl, { headers: hfcHeaders(base + '/') });
  if (!page || page.status >= 400 || looksBlocked(page.text)) return [];
  var nonceM = /nonce\s*:\s*["']([A-Za-z0-9]+)["']/.exec(page.text);
  var nonce = nonceM ? nonceM[1] : '';
  var ajaxM = /ajaxurl\s*:\s*["']([^"']+)["']/.exec(page.text);
  var ajaxUrl = ajaxM ? ajaxM[1].replace(/\\\//g, '/') : base + '/wp-admin/admin-ajax.php';
  var players = hfcPlayers(page.text);
  if (!nonce || !players.length) return [];

  var streams = [];
  for (var i = 0; i < players.length && i < 4; i += 1) {
    var p = players[i];
    try {
      var ajax = await ctx.http.postForm(ajaxUrl, {
        action: 'get_video_url',
        nonce: nonce,
        post_id: p.postId,
        player_name: p.name,
        part_key: p.key
      }, { headers: hfcHeaders(pageUrl) });
      if (!ajax || ajax.status >= 400) continue;
      var data = JSON.parse(ajax.text);
      var target = data && data.data && data.data.url
        ? String(data.data.url).replace(/\\\//g, '/') : '';
      if (!target) continue;
      var got = await resolvePlayer(ctx, target, pageUrl);
      if (got.length) streams = streams.concat(got);
    } catch (e) {
      console.log('[turkce] hdfilmcehennemi oynatıcı ' + p.name + ': ' +
        (e && e.message ? e.message : e));
    }
  }
  return dedupeStreams(streams);
}

function dedupeStreams(list) {
  var seen = new Set();
  var out = [];
  (list || []).forEach(function (s) {
    if (!s || !s.url || seen.has(s.url)) return;
    seen.add(s.url);
    out.push(s);
  });
  return out;
}

// Sezon sayfasındaki bölüm bağlantılarından (sezon, bölüm) eşleşmesi.
function hfcEpisodeUrl(html, season, episode) {
  var re = /(https?:\/\/[^"'\s<>]+?-(\d+)-sezon-(\d+)-bolum[^"'\s<>]*)/g;
  var m;
  while ((m = re.exec(String(html || '')))) {
    if (parseInt(m[2], 10) === Number(season) && parseInt(m[3], 10) === Number(episode)) {
      return m[1];
    }
  }
  return null;
}

var hdfilmcehennemi = {
  id: 'hdfilmcehennemi',
  name: 'HDFilmCehennemi',
  types: ['movie', 'tv'],
  search: hfcSearch,
  resolve: hfcResolve,
  episodeUrl: hfcEpisodeUrl,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'hdfilmcehennemi');
    if (!bases.length) return [];
    var details = req.details;
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(details);

    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      ctx.base = base;
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var hits = await hfcSearch(ctx, queries[q], details.year, isTv ? 'tv' : 'movie');
        if (hits.length) hit = hits[0];
      }
      if (!hit) continue;

      if (!isTv) {
        var movieStreams = await hfcResolve(ctx, hit.url);
        if (movieStreams.length) return movieStreams;
        continue;
      }

      var page = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      if (!page || page.status >= 400) continue;
      var epUrl = hfcEpisodeUrl(page.text, req.season, req.episode);
      if (!epUrl) continue;
      var epStreams = await hfcResolve(ctx, epUrl);
      if (epStreams.length) return epStreams;
    }
    return [];
  }
};

ADAPTERS.push(hdfilmcehennemi);

// ---- diziyou ----

// "..." içindeki süslü parantezleri atlayarak dengeli bir nesne çıkarır.
function extractBalancedObject(text, marker) {
  var at = text.indexOf(marker);
  if (at === -1) return null;
  var start = text.indexOf('{', at);
  if (start === -1) return null;
  var depth = 0;
  var inStr = false;
  var quote = '';
  var esc = false;
  for (var i = start; i < text.length; i += 1) {
    var c = text.charAt(i);
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === quote) inStr = false;
      continue;
    }
    if (c === '"' || c === "'") { inStr = true; quote = c; continue; }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

function hlsQuality(text) {
  var re = /RESOLUTION=\d+x(\d+)/g;
  var best = 0;
  var m;
  while ((m = re.exec(String(text || '')))) {
    var h = parseInt(m[1], 10);
    if (h > best) best = h;
  }
  return best ? best + 'p' : '';
}

function dzEpisodeUrl(seriesUrl, season, episode) {
  var m = /^(https?:\/\/[^/]+)\/dizi\/([^/]+)\/?/.exec(seriesUrl);
  if (!m) return null;
  return m[1] + '/bolum/' + m[2] + '-' + season + '-sezon-' + episode + '-bolum/';
}

function dzParseEmbed(html) {
  var m = /"embedUrl"\s*:\s*"([^"]+)"/.exec(String(html || ''));
  if (!m) return null;
  var url = decodeEntities(m[1]).replace(/\\\//g, '/');
  return /^https?:/i.test(url) ? url : null;
}

function dzParsePlayerConfig(html) {
  var objText = extractBalancedObject(String(html || ''), 'NP_CONFIG');
  if (!objText) return null;
  var cfg;
  try { cfg = JSON.parse(objText); } catch (e) { return null; }
  var source = cfg && cfg.sources && cfg.sources[0];
  if (!source || !source.master) return null;
  var subtitles = (cfg.subtitles || []).map(function (s) {
    return {
      id: s.label || s.lang || s.url,
      url: s.url,
      language: s.lang || 'unknown',
      name: 'Diziyou'
    };
  }).filter(function (s) { return s.url; });
  return { master: String(source.master).replace(/\\\//g, '/'), subtitles: subtitles };
}

function dzParseSearch(html, kind) {
  var out = [];
  var re = /<article class="card">([\s\S]*?)<\/article>/gi;
  var m;
  while ((m = re.exec(html))) {
    var block = m[1];
    var a = /<a\s+href="([^"]+)"/.exec(block);
    var t = /<h3>([\s\S]*?)<\/h3>/.exec(block);
    if (!a || !t) continue;
    var url = a[1];
    if (kind === 'tv' && url.indexOf('/dizi/') === -1) continue;
    if (kind === 'movie' && url.indexOf('/film/') === -1) continue;
    var meta = /<div class="card__meta">([\s\S]*?)<\/div>/.exec(block);
    var yearM = meta ? /(\d{4})/.exec(meta[1]) : null;
    out.push({
      url: url,
      title: stripTags(t[1]),
      year: yearM ? parseInt(yearM[1], 10) : null
    });
  }
  return out;
}

async function dzSearch(ctx, title, year, kind) {
  var base = ctx.base || 'https://diziyou.net';
  var res = await ctx.http.get(base + '/?s=' + encodeURIComponent(title), {
    headers: hfcHeaders(base + '/')
  });
  if (!res || res.status >= 400 || looksBlocked(res.text)) return [];
  var items = dzParseSearch(res.text, kind);
  items.forEach(function (it) {
    it.score = titleScore(title, year, it.title, it.year);
  });
  return items
    .filter(function (it) { return it.score >= 0.5; })
    .sort(function (a, b) { return b.score - a.score; });
}

async function dzResolve(ctx, pageUrl) {
  var siteBase = ctx.base || 'https://diziyou.net';
  var page = await ctx.http.get(pageUrl, { headers: hfcHeaders(siteBase + '/') });
  if (!page || page.status >= 400 || looksBlocked(page.text)) return [];
  var embedUrl = dzParseEmbed(page.text);
  if (!embedUrl) return [];

  var embed = await ctx.http.get(embedUrl, { headers: hfcHeaders(pageUrl) });
  if (!embed || embed.status >= 400 || looksBlocked(embed.text)) return [];
  var cfg = dzParsePlayerConfig(embed.text);
  if (!cfg) return [];

  var origin = urlOrigin(cfg.master);
  if (!origin) return [];
  var headers = { 'User-Agent': DEFAULT_UA, 'Referer': origin + '/', 'Origin': origin };
  var subs = cfg.subtitles.map(function (s) {
    return {
      id: s.id,
      url: s.url,
      language: s.language,
      name: 'Diziyou',
      headers: { 'User-Agent': DEFAULT_UA, 'Referer': origin + '/' }
    };
  });

  var quality = 'HD';
  var langs = {};
  try {
    var master = await ctx.http.get(cfg.master, { headers: headers });
    if (master && master.status < 400) {
      quality = hlsQuality(master.text) || quality;
      langs = hlsLanguages(master.text);
    }
  } catch (e) { /* kalite etiketi süsü */ }

  return [buildStream({
    site: 'Diziyou',
    url: cfg.master,
    quality: quality,
    audio: langs.audio || '',
    subs: langs.subs || [],
    headers: headers,
    subtitles: subs,
    kind: 'hls'
  })];
}

var diziyou = {
  id: 'diziyou',
  name: 'Diziyou',
  types: ['movie', 'tv'],
  episodeUrl: dzEpisodeUrl,
  parseEmbed: dzParseEmbed,
  parsePlayerConfig: dzParsePlayerConfig,
  search: dzSearch,
  resolve: dzResolve,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'diziyou');
    if (!bases.length) return [];
    var details = req.details;
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(details);

    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      ctx.base = base;
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var hits = await dzSearch(ctx, queries[q], details.year, isTv ? 'tv' : 'movie');
        if (hits.length) hit = hits[0];
      }
      if (!hit) continue;

      var target = hit.url;
      if (isTv) {
        target = dzEpisodeUrl(hit.url, req.season, req.episode);
        if (!target) {
          // Sezon sayfasından bölüm bağlantısı (farklı kalıp) yedek yolu.
          var seriesPage = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
          if (!seriesPage || seriesPage.status >= 400) continue;
          target = hfcEpisodeUrl(seriesPage.text, req.season, req.episode);
          if (!target) continue;
        }
      }
      var streams = await dzResolve(ctx, target);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(diziyou);

// ---- hdfilmdelisi (film) ----

var hdfilmdelisi = {
  id: 'hdfilmdelisi',
  name: 'HDFilmDelisi',
  types: ['movie'],

  // TMDB'den gelen imdb kimliği doğrudan HLS master'a karşılık gelir.
  async run(ctx, req) {
    var imdb = req.details && req.details.imdbId;
    if (!imdb || !/^tt\d+$/.test(imdb)) return [];
    var siteBases = candidates(ctx.config, 'hdfilmdelisi');
    var referer = (siteBases[0] || 'https://hdfilmdelisi1.com') + '/';
    var bases = sourceList(ctx.config, 'hdfilmdelisi', 'embed');
    if (!bases.length) bases = ['https://ha.vixolity.com'];
    for (var i = 0; i < bases.length; i += 1) {
      var url = bases[i].replace(/\/+$/, '') + '/vs/' + encodeURIComponent(imdb);
      try {
        var res = await ctx.http.get(url, { headers: hfcHeaders(referer) });
        if (!res || res.status >= 400 || !/#EXTM3U/.test(res.text)) continue;
        var langs = hlsLanguages(res.text);
        return [buildStream({
          site: 'HDFilmDelisi',
          url: url,
          quality: hlsQuality(res.text) || '1080p',
          audio: langs.audio,
          subs: langs.subs,
          headers: { 'User-Agent': DEFAULT_UA, 'Referer': 'https://pl.vixolity.com/' },
          kind: 'hls'
        })];
      } catch (e) {
        console.log('[turkce] hdfilmdelisi: ' + (e && e.message ? e.message : e));
      }
    }
    return [];
  }
};

ADAPTERS.push(hdfilmdelisi);

// ---- filmmodu ----

function fmParseSearch(html, base) {
  var out = [];
  var re = /<a[^>]+href="(https?:\/\/[^"]*\/film\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(html))) {
    var text = stripTags(m[2]);
    if (!text) continue;
    var yearM = /(\d{4})\s*$/.exec(text);
    out.push({
      url: absUrl(m[1], base),
      title: text,
      year: yearM ? parseInt(yearM[1], 10) : null
    });
  }
  return out;
}

async function fmSearch(ctx, title, year) {
  var bases = candidates(ctx.config, 'filmmodu');
  var base = ctx.base || bases[0];
  if (!base) return [];
  var res = await ctx.http.get(base + '/ara?q=' + encodeURIComponent(title), {
    headers: hfcHeaders(base + '/')
  });
  if (!res || res.status >= 400 || looksBlocked(res.text)) return [];
  var items = fmParseSearch(res.text, base);
  items.forEach(function (it) {
    it.score = titleScore(title, year, it.title, it.year);
  });
  return items
    .filter(function (it) { return it.score >= 0.5; })
    .sort(function (a, b) { return b.score - a.score; });
}

// Oynatıcı alan adı sayfada yazılıdır (aynı barındırma birkaç host kullanıyor:
// `play2.pilavyerplay.top`, `pilavyerplay.top` …). Yanlış host s.php'de 404 verir.
function pilavyerHost(html) {
  var m = /<script[^>]+src="(https?:\/\/[^"]+?)\/assets\/js\/core\.js"/i.exec(String(html || ''));
  return m ? m[1].replace(/\/+$/, '') : '';
}

// Pilavyer oynatıcı zinciri: sayfadaki `data-pv` → `/assets/js/s.php?s=<slug>`
// → `window.__PLAYER__` → `stream.php` (HLS master). FilmModu ve DDiziBox
// aynı oynatıcıyı kullanır; bu yüzden tek yerde tutulur.
async function pilavyerResolve(ctx, pageUrl, opts) {
  opts = opts || {};
  var siteBase = opts.siteBase || ctx.base || '';
  var siteName = opts.name || 'Pilavyer';

  var page = await ctx.http.get(pageUrl, { headers: hfcHeaders(siteBase + '/') });
  if (!page || page.status >= 400 || looksBlocked(page.text)) return [];
  var pv = /data-pv="([^"]+)"/.exec(page.text);
  if (!pv) return [];

  var playerBase = (pilavyerHost(page.text) || opts.playerBase || 'https://play2.pilavyerplay.top')
    .replace(/\/+$/, '');

  // Gömme sayfası yalnız site refereriyle geliyor.
  var embedUrl = playerBase + '/assets/js/s.php?s=' + encodeURIComponent(pv[1]);
  var embed = await ctx.http.get(embedUrl, { headers: hfcHeaders(siteBase + '/') });
  if (!embed || embed.status >= 400) return [];
  var cfgText = extractBalancedObject(embed.text, '__PLAYER__');
  if (!cfgText) return [];
  var cfg;
  try { cfg = JSON.parse(cfgText); } catch (e) { return []; }
  if (!cfg || !cfg.stream) return [];

  var headers = { 'User-Agent': DEFAULT_UA, 'Referer': playerBase + '/' };
  var subtitleHeaders = { 'User-Agent': DEFAULT_UA, 'Referer': headers.Referer };
  var subs = (cfg.subs || []).map(function (s) {
    return {
      id: s.sid || s.lang || s.src,
      url: s.src,
      language: s.lang || 'unknown',
      name: siteName,
      headers: subtitleHeaders
    };
  }).filter(function (s) { return s.url; });

  var quality = '1080p';
  var langs = {};
  try {
    var master = await ctx.http.get(cfg.stream, { headers: headers });
    if (master && master.status < 400 && /#EXTM3U/.test(master.text)) {
      quality = hlsQuality(master.text) || quality;
      langs = hlsLanguages(master.text);
    }
  } catch (e) { /* kalite etiketi süsü */ }

  var audio = langs.audio;
  if (!audio) {
    audio = (cfg.audios || []).map(function (a) { return a.label; }).filter(Boolean).join(' + ');
  }

  return [buildStream({
    site: siteName,
    url: cfg.stream,
    quality: quality,
    audio: audio,
    subs: langs.subs || [],
    headers: headers,
    subtitles: subs,
    kind: 'hls'
  })];
}

async function fmResolve(ctx, filmPageUrl) {
  var playerBases = sourceList(ctx.config, 'filmmodu', 'player');
  return pilavyerResolve(ctx, filmPageUrl, {
    siteBase: ctx.base || 'https://filmmodu.live',
    playerBase: playerBases[0] || 'https://play2.pilavyerplay.top',
    name: 'FilmModu'
  });
}

var filmmodu = {
  id: 'filmmodu',
  name: 'FilmModu',
  types: ['movie'],
  search: fmSearch,
  resolve: fmResolve,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'filmmodu');
    if (!bases.length) return [];
    var details = req.details;
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var hits = await fmSearch(ctx, queries[q], details.year);
        if (hits.length) hit = hits[0];
      }
      if (!hit) continue;
      var streams = await fmResolve(ctx, hit.url);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(filmmodu);

// ---- dizibak ----

function unpackPacked(src) {
  var m = /eval\(function\s*\(p,a,c,k,e,d\)\{[\s\S]*?\}\('([\s\S]*?)',(\d+),(\d+),'([\s\S]*?)'\s*\.split\('\|'\),0,\{\}\)\)/.exec(String(src || ''));
  if (!m) return null;
  var packed = m[1];
  var radix = parseInt(m[2], 10);
  var count = parseInt(m[3], 10);
  var words = m[4].split('|');

  function base(n) {
    var digits = '0123456789abcdefghijklmnopqrstuvwxyz';
    var s = '';
    if (n === 0) return '0';
    while (n > 0) {
      s = digits.charAt(n % radix) + s;
      n = Math.floor(n / radix);
    }
    return s;
  }

  var out = packed;
  for (var i = 0; i < count; i += 1) {
    if (!words[i]) continue;
    out = out.split(new RegExp('\\b' + base(i) + '\\b', 'g')).join(words[i]);
  }
  return out;
}

function dbEpisodeUrl(showUrl, season, episode) {
  var m = /^(https?:\/\/[^/]+)\/(?:diziler\/)?([^/]+)\/?$/.exec(showUrl);
  if (!m) return null;
  return m[1] + '/' + m[2] + '-' + season + '-sezon-' + episode + '-bolum/';
}

async function dbNonce(ctx, base) {
  var home = await ctx.http.get(base + '/', { headers: hfcHeaders(base + '/') });
  if (!home || home.status >= 400) return '';
  var m = /live_search_obj\s*=\s*\{[^}]*"nonce"\s*:\s*"([^"]+)"/.exec(home.text);
  return m ? m[1] : '';
}

async function dbSearch(ctx, base, nonce, query, kind) {
  var res = await ctx.http.postForm(base + '/wp-admin/admin-ajax.php', {
    action: 'live_search',
    keyword: query,
    nonce: nonce
  }, { headers: hfcHeaders(base + '/') });
  if (!res || res.status >= 400) return [];
  var data;
  try { data = JSON.parse(res.text); } catch (e) { return []; }
  var list = (data && data.data && data.data[kind === 'movie' ? 'filmler' : 'diziler']) || [];
  return list.map(function (item) {
    return {
      url: item.link,
      title: item.title,
      year: null,
      score: titleScore(query, null, item.title, null)
    };
  }).filter(function (it) { return it.score >= 0.5; })
    .sort(function (a, b) { return b.score - a.score; });
}

async function dbResolvePage(ctx, pageUrl) {
  var playerBases = sourceList(ctx.config, 'dizibak', 'player');
  var playerBase = playerBases[0] || 'https://player.dizibak.net';
  var page = await ctx.http.get(pageUrl, { headers: hfcHeaders(pageUrl) });
  if (!page || page.status >= 400 || looksBlocked(page.text)) return [];
  var pid = /data-post-id="(\d+)"/.exec(page.text);
  var nonce = /data-nonce="([^"]+)"/.exec(page.text);
  if (!pid || !nonce) return [];

  var base = ctx.base || urlOrigin(pageUrl);
  if (!base) return [];
  var ajaxRes = await ctx.http.postForm(base + '/wp-admin/admin-ajax.php', {
    action: 'load_player_content',
    post_id: pid[1],
    nonce: nonce[1]
  }, { headers: hfcHeaders(pageUrl) });
  if (!ajaxRes || ajaxRes.status >= 400) return [];
  var data;
  try { data = JSON.parse(ajaxRes.text); } catch (e) { return []; }
  var html = data && data.data;
  if (typeof html !== 'string') return [];
  var iframe = /<iframe[^>]+src=["']([^"']+)["']/i.exec(html);
  if (!iframe) return [];

  var embedUrl = decodeEntities(iframe[1]).replace(/\\\//g, '/');
  if (/^\/\//.test(embedUrl)) embedUrl = 'https:' + embedUrl;
  else if (!/^https?:/i.test(embedUrl)) embedUrl = 'https:' + embedUrl;

  // Oynatıcı alan adı değişmişse yapılandırmadaki host'a çevir.
  var u = urlParts(embedUrl);
  if (!u) return [];
  if (u.hostname.indexOf('dizibak.net') !== -1) {
    embedUrl = playerBase.replace(/\/+$/, '') + u.pathname + u.search;
  }

  var embed = await ctx.http.get(embedUrl, {
    // Oynatıcı sunucusu kendi alan adını refereri görünce ana sayfaya yönlendiriyor;
    // yalnız site refereriyle gerçek oynatıcı HTML'i geliyor.
    headers: hfcHeaders(base.replace(/\/+$/, '') + '/')
  });
  if (!embed || embed.status >= 400) return [];
  var decoded = unpackPacked(embed.text) || embed.text;
  var fileRe = /file["']?\s*:\s*["']([^"']+)["']/g;
  var urls = [];
  var fm;
  while ((fm = fileRe.exec(decoded))) {
    var url = decodeEntities(fm[1]).replace(/\\\\\//g, '/').replace(/\\\//g, '/');
    if (/\.m3u8|\.mp4/i.test(url) && urls.indexOf(url) === -1) urls.push(url);
  }
  if (!urls.length) return [];

  return urls.map(function (url) {
    return buildStream({
      site: 'DiziBak',
      url: url,
      quality: /index\.m3u8$/i.test(url) ? '720p' : 'HD',
      headers: {
        'User-Agent': DEFAULT_UA,
        'Referer': playerBase.replace(/\/+$/, '') + '/'
      },
      kind: /\.m3u8/i.test(url) ? 'hls' : 'mp4'
    });
  });
}

var dizibak = {
  id: 'dizibak',
  name: 'DiziBak',
  types: ['movie', 'tv'],
  episodeUrl: dbEpisodeUrl,
  unpackPacked: unpackPacked,
  search: dbSearch,
  resolve: dbResolvePage,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'dizibak');
    if (!bases.length) return [];
    var details = req.details;
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      ctx.base = base;
      var nonce = await dbNonce(ctx, base);
      if (!nonce) continue;
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var hits = await dbSearch(ctx, base, nonce, queries[q], isTv ? 'tv' : 'movie');
        if (hits.length) hit = hits[0];
      }
      if (!hit) continue;
      var target = hit.url;
      if (isTv) {
        target = dbEpisodeUrl(hit.url, req.season, req.episode);
        if (!target) continue;
      }
      var streams = await dbResolvePage(ctx, target);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(dizibak);

// ---- ddizibox ----

function dzbxEpisodeUrl(showUrl, season, episode) {
  var m = /^(https?:\/\/[^/]+)\/dizi\/([^/?#]+)\/?$/.exec(String(showUrl || ''));
  if (!m) return null;
  return m[1] + '/dizi/' + m[2] + '/sezon-' + season + '/bolum-' + episode;
}

// ddizibox araması HTML değil JSON öneri ucu veriyor: GET /ara/oneri?q=...
// `?s=` adresi yok; ana sayfayı döndürüyor (yanlış pozitif riski).
function dzbxItems(data, kind) {
  var groups = kind === 'movie' ? ['movies'] : ['series', 'anime'];
  var out = [];
  groups.forEach(function (group) {
    ((data && data[group]) || []).forEach(function (item) {
      if (!item || !item.url) return;
      // Bölüm bağlantısı (…/dizi/<slug>/sezon-1/bolum-3) ise köke in.
      var root = /^(https?:\/\/[^/]+\/[^/]+\/[^/?#]+)/i.exec(item.url);
      var title = String(item.title || '').trim();
      out.push({
        url: root ? root[1] : item.url,
        title: title,
        alt: item.alt ? String(item.alt).trim() : '',
        year: item.year ? parseInt(item.year, 10) : null,
        exact: !!item.exact
      });
    });
  });
  return out;
}

async function dzbxSearch(ctx, title, year, kind) {
  var base = ctx.base || 'https://ddizibox.org';
  var res = await ctx.http.get(base + '/ara/oneri?q=' + encodeURIComponent(title), {
    headers: hfcHeaders(base + '/')
  });
  if (!res || res.status >= 400) return [];
  var data;
  try { data = JSON.parse(res.text); } catch (e) { return []; }

  var items = dzbxItems(data, kind);
  items.forEach(function (it) {
    var score = titleScore(title, year, it.title, it.year);
    if (it.alt) score = Math.max(score, titleScore(title, year, it.alt, it.year));
    // Site birebir eşleşmeyi işaretliyor; başlık çevirisi olsa da güvenilir.
    // Yine de hiç ortak kelime yoksa (yanlış kayıt) güçlendirme yapılmaz.
    if (it.exact && score > 0) score = Math.max(score, 0.95);
    it.score = score;
  });
  return items
    .filter(function (it) { return it.score >= 0.5; })
    .sort(function (a, b) { return b.score - a.score; });
}

var ddizibox = {
  id: 'ddizibox',
  name: 'DDiziBox',
  types: ['movie', 'tv'],
  episodeUrl: dzbxEpisodeUrl,
  search: dzbxSearch,

  resolve: function (ctx, pageUrl) {
    var playerBases = sourceList(ctx.config, 'ddizibox', 'player');
    return pilavyerResolve(ctx, pageUrl, {
      siteBase: ctx.base || 'https://ddizibox.org',
      playerBase: playerBases[0] || 'https://play2.pilavyerplay.top',
      name: 'DDiziBox'
    });
  },

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'ddizibox');
    if (!bases.length) return [];
    var details = req.details;
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(details);

    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var hits = await dzbxSearch(ctx, queries[q], details.year, isTv ? 'tv' : 'movie');
        if (hits.length) hit = hits[0];
      }
      if (!hit) continue;

      var target = hit.url;
      if (isTv) {
        target = dzbxEpisodeUrl(hit.url, req.season, req.episode);
        if (!target) continue;
      }
      var streams = await ddizibox.resolve(ctx, target);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(ddizibox);

// ---- setfilmizle ----

// Site WordPress; kart bağlantıları `<a class="card-link" href="…">`, başlık
// `card-ad`, yıl `meta` içinde. Oynatıcı ise admin-ajax `get_video_url` ile
// geliyor ve setplay.skin köprüsüne bağlanıyor.
function sfParseSearch(html, base, kind) {
  var out = [];
  var re = /class="card-link"[^>]+href="([^"]+)"/g;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var href = m[1];
    var turM = /\/(film|dizi|bolum)\//.exec(href);
    if (!turM) continue;
    var tur = turM[1];
    if (kind === 'movie' && tur !== 'film') continue;
    if (kind !== 'movie' && tur !== 'dizi' && tur !== 'bolum') continue;

    var blok = String(html).slice(m.index, m.index + 4000);
    var baslik = /class="card-ad"[^>]*>([^<]+)</.exec(blok);
    var yil = /class="meta"[^>]*>\s*(\d{4})/.exec(blok);
    var title = baslik ? stripTags(baslik[1]).trim() : '';
    if (!title) continue;

    // Bölüm kartı bulunursa dizi köküne in (bölüm kalıptan üretiliyor).
    var url = absUrl(href, base);
    if (tur === 'bolum') {
      var slug = /\/bolum\/(.+?)-\d+-sezon-\d+-bolum\/?$/i.exec(url);
      if (slug) url = urlJoin(base, '/dizi/' + slug[1]);
    }
    var duplicate = out.some(function (o) { return o.url === url; });
    if (duplicate) continue;
    out.push({ url: url, title: title, year: yil ? parseInt(yil[1], 10) : null });
  }
  return out;
}

async function sfSearch(ctx, title, year, kind) {
  var base = ctx.base || 'https://www.setfilmizle.ltd';
  var res = await ctx.http.get(base + '/?s=' + encodeURIComponent(title), {
    headers: hfcHeaders(base + '/')
  });
  if (!res || res.status >= 400 || looksBlocked(res.text)) return [];
  var items = sfParseSearch(res.text, base, kind);
  items.forEach(function (it) {
    it.score = titleScore(title, year, it.title, it.year);
  });
  return items
    .filter(function (it) { return it.score >= 0.5; })
    .sort(function (a, b) { return b.score - a.score; });
}

function sfEpisodeUrl(showUrl, season, episode) {
  var m = /^(https?:\/\/[^/]+)\/dizi\/([^/?#]+)\/?$/i.exec(String(showUrl || ''));
  if (!m) return null;
  return m[1] + '/bolum/' + m[2] + '-' + season + '-sezon-' + episode + '-bolum/';
}

// Oynatıcı sekmeleri: `data-player-name` + `data-part-key`. Bölüm sayfalarında
// parça "turkcedublaj"/"turkcealtyazi", filmlerde boş olabiliyor.
function sfPlayers(html) {
  var out = [];
  var re = /data-player-name="([^"]*)"[^>]*data-part-key="([^"]*)"/g;
  var m;
  while ((m = re.exec(String(html || '')))) {
    if (!m[1]) continue;
    var duplicate = out.some(function (o) { return o.name === m[1] && o.key === m[2]; });
    if (!duplicate) out.push({ name: m[1], key: m[2] });
  }
  return out;
}

async function sfResolve(ctx, pageUrl) {
  var base = ctx.base || 'https://www.setfilmizle.ltd';
  var page = await ctx.http.get(pageUrl, { headers: hfcHeaders(base + '/') });
  if (!page || page.status >= 400 || looksBlocked(page.text)) return [];

  var ajaxScope = extractBalancedObject(page.text, 'STF_AJAX');
  if (!ajaxScope) return [];
  var ajaxUrl = /url\s*:\s*["']([^"']+)["']/.exec(ajaxScope);
  var nonce = /video\s*:\s*["']([^"']+)["']/.exec(ajaxScope);
  var postId = /data-post-id="(\d+)"/.exec(page.text);
  var players = sfPlayers(page.text);
  if (!ajaxUrl || !nonce || !postId || !players.length) return [];

  var streams = [];
  for (var i = 0; i < players.length && i < 4; i += 1) {
    try {
      var ajax = await ctx.http.postForm(ajaxUrl[1].replace(/\\\//g, '/'), {
        action: 'get_video_url',
        nonce: nonce[1],
        post_id: postId[1],
        player_name: players[i].name,
        part_key: players[i].key
      }, { headers: hfcHeaders(pageUrl) });
      if (!ajax || ajax.status >= 400) continue;
      var data = JSON.parse(ajax.text);
      var akis = data && data.data && data.data.stream;
      var target = akis && akis.url ? String(akis.url).replace(/\\\//g, '/') : '';
      if (!target) continue;
      var got = await resolvePlayer(ctx, target, pageUrl, 'SetFilmizle');
      if (got.length) streams = streams.concat(got);
    } catch (e) {
      console.log('[turkce] setfilmizle oynatıcı ' + players[i].name + ': ' +
        (e && e.message ? e.message : e));
    }
  }
  return dedupeStreams(streams);
}

var setfilmizle = {
  id: 'setfilmizle',
  name: 'SetFilmizle',
  types: ['movie', 'tv'],
  episodeUrl: sfEpisodeUrl,
  search: sfSearch,
  resolve: sfResolve,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'setfilmizle');
    if (!bases.length) return [];
    var details = req.details;
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(details);

    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var hits = await sfSearch(ctx, queries[q], details.year, isTv ? 'tv' : 'movie');
        if (hits.length) hit = hits[0];
      }
      if (!hit) continue;

      var target = hit.url;
      if (isTv) {
        target = sfEpisodeUrl(hit.url, req.season, req.episode);
        if (!target) continue;
      }
      var streams = await sfResolve(ctx, target);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(setfilmizle);

// ---- hdfilmizle (film) ----

// Kart: `<a class="item" … data-title="…" href=".../film/<slug>/">`, başlık
// `div.title`, yıl `.hdf-item-footer .info` içindeki ilk `<span>`.
// Tuzak: eşleşme zayıfsa site popüler içerik listeliyor → puanla elenmeli.
function hdzParseSearch(html, base) {
  var out = [];
  var re = /<a\s+class="item"([^>]*)>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var attrs = m[1];
    var body = m[2];
    var href = /href="([^"]+)"/.exec(attrs);
    if (!href || href[1].indexOf('/film/') === -1) continue;
    var dt = /data-title="([^"]*)"/.exec(attrs);
    var tt = /<div class="title">([\s\S]*?)<\/div>/.exec(body);
    var info = /<div class="info">\s*<span>\s*(\d{4})\s*<\/span>/.exec(body);
    var score = /data-score="([^"]*)"/.exec(attrs);
    var slug = /\/film\/([^/?#]+)\/?/.exec(href[1]);
    out.push({
      url: absUrl(href[1], base),
      title: stripTags(tt ? tt[1] : (dt ? dt[1] : '')),
      slugTitle: slug ? slug[1].replace(/-(19|20)\d\d$/, '').replace(/-/g, ' ') : '',
      year: info ? parseInt(info[1], 10) : null,
      imdb: score ? parseFloat(score[1]) || null : null
    });
  }
  return out;
}

async function hdzSearch(ctx, title, year) {
  var base = ctx.base || 'https://www.hdfilmizle.best';
  var res = await ctx.http.get(base + '/?s=' + encodeURIComponent(title), {
    headers: hfcHeaders(base + '/')
  });
  if (!res || res.status >= 400 || looksBlocked(res.text)) return [];
  var items = hdzParseSearch(res.text, base);
  items.forEach(function (it) {
    var s = titleScore(title, year, it.title, it.year);
    // Adres kısa adı çoğu zaman orijinal (İngilizce) başlık.
    if (it.slugTitle) s = Math.max(s, titleScore(title, year, it.slugTitle, it.year));
    it.score = s;
  });
  return items
    .filter(function (it) { return it.score >= 0.5; })
    .sort(function (a, b) { return b.score - a.score; });
}

// Film sayfası → `data-post` + `_hdfNonce_` → POST /ajax/videosrc/ (gövde boş,
// `X-HDF-Nonce` başlığı) → `{sonuc:"ok", src, tracks}`. Master, Referer
// olmadan 403 veriyor; çerez gerekmiyor.
async function hdzResolve(ctx, pageUrl) {
  var base = ctx.base || urlOrigin(pageUrl);
  if (!base) return [];
  var page = await ctx.http.get(pageUrl, { headers: hfcHeaders(base + '/') });
  if (!page || page.status >= 400 || looksBlocked(page.text)) return [];
  var post = /class="hdf-pjs"[^>]*data-post="(\d+)"/.exec(page.text) || /data-post="(\d+)"/.exec(page.text);
  var nonce = /_hdfNonce_\s*=\s*["']([^"']+)["']/.exec(page.text);
  if (!post || !nonce) return [];

  var ajaxUrl = base + '/ajax/videosrc/?id=' + post[1] + '&lang=tr&mr=0';
  var reqHeaders = hfcHeaders(pageUrl);
  reqHeaders['X-HDF-Nonce'] = nonce[1];
  var ajax = await ctx.http.postForm(ajaxUrl, {}, { headers: reqHeaders });
  if (!ajax || ajax.status >= 400) return [];
  var data;
  try { data = JSON.parse(ajax.text); } catch (e) { return []; }
  if (!data || data.sonuc !== 'ok' || !data.src) return [];
  var src = String(data.src).replace(/\\\//g, '/');
  if (!/^https?:/i.test(src)) src = urlJoin(base + '/', src);

  var headers = { 'User-Agent': EXOPLAYER_UA, 'Referer': base + '/' };
  var subtitles = (data.tracks || []).filter(function (t) { return t && t.src; }).map(function (t) {
    return {
      id: t.src,
      url: String(t.src).replace(/\\\//g, '/'),
      language: t.srclang || 'unknown',
      name: t.label || 'HDFilmizle',
      headers: headers
    };
  });

  var quality = '1080p';
  var langs = {};
  try {
    var master = await ctx.http.get(src, { headers: headers });
    if (master && master.status < 400 && /#EXTM3U/.test(master.text)) {
      quality = hlsQuality(master.text) || quality;
      langs = hlsLanguages(master.text);
    }
  } catch (e) { /* etiket süsü */ }

  return [buildStream({
    site: 'HDFilmizle',
    url: src,
    quality: quality,
    audio: langs.audio || '',
    subs: langs.subs || [],
    headers: headers,
    subtitles: subtitles,
    kind: 'hls'
  })];
}

var hdfilmizle = {
  id: 'hdfilmizle',
  name: 'HDFilmizle',
  types: ['movie'],
  parseSearch: hdzParseSearch,
  search: hdzSearch,
  resolve: hdzResolve,

  async run(ctx, req) {
    // Yalnız film; getStreams türü süzer ama doğrudan çağrılara (canlı tablo) karşı da korunur.
    if (req.mediaType === 'tv' || req.mediaType === 'series') return [];
    var bases = candidates(ctx.config, 'hdfilmizle');
    if (!bases.length) return [];
    var details = req.details;
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var hits = await hdzSearch(ctx, queries[q], details.year);
        if (hits.length) hit = hits[0];
      }
      if (!hit) continue;
      var streams = await hdzResolve(ctx, hit.url);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(hdfilmizle);

// ---- dosyaload (ortak oynatıcı) ----

// Gömme sayfası yalnız içeriği yayınlayan sitenin refereriyle geliyor (kendi
// kökeniyle 404). Veri `<script id="dl-player-options">` JSON'unda:
// `source: "/list/<b64>"` → master. Master yalnız `Referer: dosyaload` ile 200
// (refersiz/yanlış referer 404); segmentler (`playhls*.pics`) referer istemiyor.
function dlParseOptions(html) {
  var text = String(html || '');
  var m = /<script[^>]*id=["']dl-player-options["'][^>]*>([\s\S]*?)<\/script>/i.exec(text);
  if (m) {
    try { return JSON.parse(m[1]); } catch (e) { /* aşağıdaki yedeğe düş */ }
  }
  var s = /"source"\s*:\s*"([^"]+)"/.exec(text);
  return s ? { source: s[1], tracks: [] } : null;
}

async function dosyaloadResolve(ctx, embedUrl, siteReferer, siteName) {
  var origin = urlOrigin(embedUrl);
  if (!origin) return [];
  var embed = await ctx.http.get(embedUrl, { headers: hfcHeaders(siteReferer) });
  if (!embed || embed.status >= 400 || looksBlocked(embed.text)) return [];
  var opts = dlParseOptions(embed.text);
  if (!opts || !opts.source) return [];
  var master = urlJoin(origin + '/', String(opts.source).replace(/\\\//g, '/'));

  var headers = { 'User-Agent': DEFAULT_UA, 'Referer': origin + '/' };
  var subtitles = (opts.tracks || []).filter(function (t) {
    return t && t.file && t.language && /caption|subtitle/i.test(t.kind || 'captions');
  }).map(function (t) {
    return {
      id: t.file,
      url: urlJoin(origin + '/', String(t.file).replace(/\\\//g, '/')),
      language: t.language,
      name: t.label || 'Dosyaload',
      headers: headers
    };
  });

  var quality = 'HD';
  var langs = {};
  try {
    var res = await ctx.http.get(master, { headers: headers });
    if (!res || res.status >= 400 || !/#EXTM3U/.test(res.text)) return [];
    quality = hlsQuality(res.text) || quality;
    langs = hlsLanguages(res.text);
  } catch (e) {
    return [];
  }

  return [buildStream({
    site: siteName || 'Dosyaload',
    url: master,
    quality: quality,
    audio: langs.audio || '',
    subs: langs.subs || [],
    headers: headers,
    subtitles: subtitles,
    kind: 'hls'
  })];
}

// ---- dizifilmizle (film + yabancı dizi) ----

// Arama JSON: {results:[{title, original_title, slug, year|start_year, content_type}]}.
async function dfzSearch(ctx, title, year, kind) {
  var base = ctx.base || 'https://dizifilmizle.to';
  var res = await ctx.http.get(base + '/api/search?q=' + encodeURIComponent(title), {
    headers: hfcHeaders(base + '/')
  });
  if (!res || res.status >= 400) return [];
  var data;
  try { data = JSON.parse(res.text); } catch (e) { return []; }
  var want = kind === 'movie' ? 'movie' : 'series';
  var items = ((data && data.results) || []).filter(function (r) {
    return r && r.slug && r.content_type === want;
  }).map(function (r) {
    var y = r.year || r.start_year || null;
    var score = titleScore(title, year, r.title, y);
    if (r.original_title) score = Math.max(score, titleScore(title, year, r.original_title, y));
    return {
      url: base + (want === 'movie' ? '/film/' : '/dizi/') + r.slug,
      title: r.title,
      year: y ? parseInt(y, 10) : null,
      score: score
    };
  });
  return items
    .filter(function (it) { return it.score >= 0.5; })
    .sort(function (a, b) { return b.score - a.score; });
}

function dfzEpisodeUrl(showUrl, season, episode) {
  var m = /^(https?:\/\/[^/]+)\/dizi\/([^/?#]+)\/?$/.exec(String(showUrl || ''));
  if (!m) return null;
  return m[1] + '/dizi/' + m[2] + '/sezon-' + season + '/bolum-' + episode;
}

function dfzEmbedsIn(segment) {
  var out = [];
  var re = /"(?:embed_player_url_\d|url|player_url)"\s*:\s*"(https?:\/\/[^"]+\/embed\/[^"]+)"/g;
  var m;
  while ((m = re.exec(segment))) {
    if (out.indexOf(m[1]) === -1) out.push(m[1]);
  }
  return out;
}

// Sayfanın RSC verisi (`self.__next_f.push`) kaçışlı JSON taşır. Bölüm
// sayfası tüm sezonların listesini de içerir; istenen (sezon, bölüm) nesnesi
// seçilir. Bazı dizilerde kayıtlarda `season_number` yok → sayfanın kendi
// `"episode":{…}` nesnesi kullanılır. Filmde `parts[].url`.
function dfzParseEmbeds(html, season, episode) {
  var u = String(html || '').replace(/\\"/g, '"').replace(/\\\//g, '/');
  var cut = function (from) {
    var next = u.indexOf('{"id"', from + 5);
    return u.slice(from, next === -1 ? from + 4000 : Math.min(next, from + 4000));
  };
  if (season != null && episode != null) {
    var re = /"season_number":(\d+),"episode_number":(\d+)/g;
    var m;
    while ((m = re.exec(u))) {
      if (Number(m[1]) === Number(season) && Number(m[2]) === Number(episode)) {
        var found = dfzEmbedsIn(cut(m.index));
        if (found.length) return found;
      }
    }
    var at = u.indexOf('"episode":{');
    if (at !== -1) {
      var seg = cut(at + 11);
      var en = /"episode_number":(\d+)/.exec(seg);
      var sn = /"season_number":(\d+)/.exec(seg);
      if (en && Number(en[1]) === Number(episode) && (!sn || Number(sn[1]) === Number(season))) {
        return dfzEmbedsIn(seg);
      }
    }
    return [];
  }
  var parts = /"parts":\[([\s\S]*?)\]/.exec(u);
  return parts ? dfzEmbedsIn(parts[1]) : [];
}

async function dfzResolve(ctx, pageUrl, season, episode) {
  var base = ctx.base || urlOrigin(pageUrl);
  if (!base) return [];
  var page = await ctx.http.get(pageUrl, { headers: hfcHeaders(base + '/') });
  if (!page || page.status >= 400 || looksBlocked(page.text)) return [];
  var embeds = dfzParseEmbeds(page.text, season, episode).filter(function (e) {
    // vidmixi AES'li (bePlayer + CryptoJS) → kapsam dışı.
    var p = urlParts(e);
    return p && /dosyaload/i.test(p.hostname);
  });
  var streams = [];
  for (var i = 0; i < embeds.length && i < 3; i += 1) {
    try {
      var got = await dosyaloadResolve(ctx, embeds[i], base + '/', 'DiziFilmizle');
      streams = streams.concat(got);
      if (got.length) break;
    } catch (e) {
      console.log('[turkce] dizifilmizle dosyaload: ' + (e && e.message ? e.message : e));
    }
  }
  return dedupeStreams(streams);
}

var dizifilmizle = {
  id: 'dizifilmizle',
  name: 'DiziFilmizle',
  types: ['movie', 'tv'],
  episodeUrl: dfzEpisodeUrl,
  parseEmbeds: dfzParseEmbeds,
  search: dfzSearch,
  resolve: dfzResolve,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'dizifilmizle');
    if (!bases.length) return [];
    var details = req.details;
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var hits = await dfzSearch(ctx, queries[q], details.year, isTv ? 'tv' : 'movie');
        if (hits.length) hit = hits[0];
      }
      if (!hit) continue;
      var streams = isTv
        ? await dfzResolve(ctx, dfzEpisodeUrl(hit.url, req.season, req.episode), req.season, req.episode)
        : await dfzResolve(ctx, hit.url);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(dizifilmizle);

// ---- ddizi (yerli dizi) ----

// Arama yalnız POST /arama/ (arama=<q>) ile çalışıyor (`?s=` çalışmıyor).
// Sonuçlar `.dizi-boxpost-cat` kutularında; sayfadaki diğer bağlantılar kenar
// çubuğu menüsü olduğu için sayılmaz. Sitede yıl bilgisi yok.
function ddzBoxes(html) {
  var out = [];
  var re = /<div class="dizi-boxpost-cat">\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(String(html || '')))) {
    out.push({ url: m[1], text: stripTags(m[2]) });
  }
  return out;
}

async function ddzSearch(ctx, title) {
  var base = ctx.base || 'https://www.ddizi.tel';
  var res = await ctx.http.postForm(base + '/arama/', { arama: title }, { headers: hfcHeaders(base + '/') });
  if (!res || res.status >= 400 || looksBlocked(res.text)) return [];
  return ddzBoxes(res.text).filter(function (b) {
    return /\/diziler\/\d+\//.test(b.url);
  }).map(function (b) {
    return { url: absUrl(b.url, base), title: b.text, year: null, score: titleScore(title, null, b.text, null) };
  }).filter(function (it) { return it.score >= 0.5; })
    .sort(function (a, b) { return b.score - a.score; });
}

// Bölüm kutuları: `/izle/<epId>/<dizi>-<N>-bolum-….htm` (sayfa başına 10, yeniden eskiye).
function ddzParseEpisodes(html) {
  var out = [];
  ddzBoxes(html).forEach(function (b) {
    var n = /\/izle\/\d+\/[^"]*?-(\d+)-bolum[^/]*\.htm$/i.exec(b.url);
    if (!n) return;
    out.push({ url: b.url, number: parseInt(n[1], 10), title: b.text });
  });
  return out;
}

// Yerli diziler sitede tek sezon (mutlak bölüm numarası). İstenen bölüm ilk
// sayfada yoksa sayfa numarası hesaplanıp (±1 komşuyla) aranır; bulunamazsa
// Bulunamazsa en yeni bölüm (fallback=true). Liste boşsa null.
async function ddzFindEpisode(ctx, seriesUrl, number) {
  var base = ctx.base || urlOrigin(seriesUrl);
  var first = await ctx.http.get(seriesUrl, { headers: hfcHeaders(base + '/') });
  if (!first || first.status >= 400 || looksBlocked(first.text)) return null;
  var eps = ddzParseEpisodes(first.text);
  if (!eps.length) return null;
  var hit = eps.filter(function (e) { return e.number === Number(number); })[0];
  if (hit) return Object.assign({ fallback: false }, hit);

  var latest = eps[0].number;
  var oldest = eps[eps.length - 1].number;
  var per = eps.length;
  var want = Number(number);
  if (want >= 1 && want < oldest && per > 0) {
    var guess = Math.floor((latest - want) / per);
    var tried = {};
    var pages = [guess, guess + 1, guess - 1];
    for (var i = 0; i < pages.length; i += 1) {
      var p = pages[i];
      if (p < 1 || tried[p]) continue;
      tried[p] = true;
      var res = await ctx.http.get(seriesUrl.replace(/\/+$/, '') + '/sayfa-' + p, { headers: hfcHeaders(seriesUrl) });
      if (!res || res.status >= 400) continue;
      var found = ddzParseEpisodes(res.text).filter(function (e) { return e.number === want; })[0];
      if (found) return Object.assign({ fallback: false }, found);
    }
  }
  return Object.assign({ fallback: true }, eps[0]);
}

// Oynatıcı: bölüm sayfasındaki iframe `/player/oynat/<md5>` → JWPlayer
// `sources[].file`. `/player/mp4/<base64>.mp4` base64 çözülerek gerçek medya
// adresine çevrilir. twimg HLS Referer ile 403 verebildiği için başlık boş.
// telif/YouTube (googlevideo dahil) oynatılamaz; tabii.com DRM'li platform →
// kapsam dışı.
var DDZ_SKIP = /youtube\.com|youtu\.be|googlevideo\.com|tabii\.com|\/player\/telif\//i;

function ddzMediaUrl(file) {
  var f = decodeEntities(String(file || '')).replace(/\\\//g, '/');
  var mp4 = /\/player\/mp4\/([A-Za-z0-9+/=_-]+?)(?:\.mp4)?(?:[?#].*)?$/.exec(f);
  if (mp4) {
    try {
      var real = atob(mp4[1].replace(/-/g, '+').replace(/_/g, '/'));
      return /^https?:\/\//i.test(real) ? real : '';
    } catch (e) {
      return '';
    }
  }
  return /^https?:\/\//i.test(f) ? f : '';
}

async function ddzResolve(ctx, episodeUrl, label) {
  var base = ctx.base || urlOrigin(episodeUrl);
  if (!base) return [];
  var page = await ctx.http.get(episodeUrl, { headers: hfcHeaders(base + '/') });
  if (!page || page.status >= 400 || looksBlocked(page.text)) return [];
  var iframe = /<iframe[^>]+src="([^"]+)"/i.exec(page.text);
  if (!iframe || DDZ_SKIP.test(iframe[1]) || !/\/player\/oynat\//.test(iframe[1])) return [];
  var playerUrl = urlJoin(base + '/', decodeEntities(iframe[1]));
  var player = await ctx.http.get(playerUrl, { headers: hfcHeaders(base + '/') });
  if (!player || player.status >= 400) return [];

  var streams = [];
  // Her kaynak `{file:"…", label:"720p", type:"mp4"}` nesnesi; kalite etiketten.
  var re = /\{[^{}]*?file\s*:\s*["']([^"']+)["'][^{}]*\}/g;
  var m;
  while ((m = re.exec(player.text))) {
    if (DDZ_SKIP.test(m[1])) continue;
    var url = ddzMediaUrl(m[1]);
    if (!url || DDZ_SKIP.test(url)) continue;
    var isHls = /\.m3u8(?:[?#]|$)/i.test(url);
    if (!isHls && !/\.mp4(?:[?#]|$)/i.test(url)) continue;
    var etiket = /label\s*:\s*["'](\d{3,4}p)["']/i.exec(m[0]);
    var quality = isHls ? '' : (etiket ? etiket[1] : 'HD');
    if (isHls) {
      try {
        var master = await ctx.http.get(url, {});
        if (!master || master.status >= 400 || !/#EXTM3U/.test(master.text)) continue;
        quality = hlsQuality(master.text) || 'HD';
      } catch (e) {
        continue;
      }
    }
    var s = buildStream({ site: 'DDizi', url: url, quality: quality, headers: {}, kind: isHls ? 'hls' : 'mp4' });
    if (label) s.title = s.title + ' · ' + label;
    streams.push(s);
  }
  return dedupeStreams(streams);
}

var ddizi = {
  id: 'ddizi',
  name: 'DDizi',
  types: ['tv'],
  search: ddzSearch,
  parseEpisodes: ddzParseEpisodes,
  findEpisode: ddzFindEpisode,
  resolve: ddzResolve,

  async run(ctx, req) {
    // Yalnız dizi (yerli diziler); film isteği boş döner.
    if (req.mediaType !== 'tv' && req.mediaType !== 'series') return [];
    var bases = candidates(ctx.config, 'ddizi');
    if (!bases.length) return [];
    var details = req.details;
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var hits = await ddzSearch(ctx, queries[q], details.year, 'tv');
        if (hits.length) hit = hits[0];
      }
      if (!hit) continue;
      var ep = await ddzFindEpisode(ctx, hit.url, req.episode);
      if (!ep) continue;
      var label = ep.number + '. Bölüm' + (ep.fallback ? ' (en yeni)' : '');
      var streams = await ddzResolve(ctx, ep.url, label);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(ddizi);

// ---- atv (kanalın resmi sitesi; ücretsiz tam bölümler) ----
// /<kısa-ad>/<N>-bolum/izle sayfasının schema.org VideoObject `contentUrl`
// alanı doğrudan MP4 (atv-vod.ercdn.net veya *.erbvr.com). Şifre/çerez yok.
// Bölümler mutlak numaralı: TMDB sezon/bölüm sezonların bölüm sayılarından
// mutlak numaraya çevrilir. Sezon bilgisi yoksa yalnız 1. sezon eşlenir.

function atvSlug(title) {
  return normalizeTitle(title).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function atvAbsoluteEpisode(seasons, season, episode) {
  var s = parseInt(season, 10);
  var e = parseInt(episode, 10);
  if (!(s >= 1) || !(e >= 1)) return null;
  if (!Array.isArray(seasons) || !seasons.length) return s === 1 ? e : null;
  var toplam = 0;
  var bulundu = false;
  seasons.slice().sort(function (a, b) { return a.season_number - b.season_number; })
    .forEach(function (x) {
      if (bulundu || !(x.season_number >= 1)) return;
      if (x.season_number === s) {
        bulundu = true;
        if (e > (x.episode_count || 0)) toplam = -1;
        else toplam += e;
      } else {
        toplam += x.episode_count || 0;
      }
    });
  return bulundu && toplam > 0 ? toplam : null;
}

function atvParsePage(html) {
  var text = String(html || '');
  var re = /<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
  var m;
  while ((m = re.exec(text))) {
    var url = /"contentUrl"\s*:\s*"([^"]+)"/.exec(m[1]);
    if (!url || !/\.mp4(?:[?#]|$)/i.test(url[1])) continue;
    var ad = /"name"\s*:\s*"([^"]*)"/.exec(m[1]);
    var h1 = /<h1[^>]*class="video-title"[^>]*>([\s\S]*?)<span>\s*(\d+)\.\s*B/i.exec(text);
    return {
      url: url[1].replace(/\\\//g, '/'),
      series: stripTags(decodeEntities(h1 ? h1[1] : (ad ? ad[1] : ''))).trim(),
      episode: h1 ? parseInt(h1[2], 10) : null
    };
  }
  return null;
}

// ercdn dosya sonekleri bitrate; gözlenen yükseklikler.
var ATV_RENDITIONS = { '1800': '1080p', '1200': '720p', '0800': '480p', '0400': '360p' };

function atvQuality(url) {
  var p = /_(\d{3,4})p_\d+k\.mp4/i.exec(url);
  if (p) return p[1] + 'p';
  var r = /_(\d{4})\.mp4(?:[?#]|$)/.exec(url);
  return r && ATV_RENDITIONS[r[1]] ? ATV_RENDITIONS[r[1]] : 'HD';
}

async function atvUpgrade(ctx, url) {
  var r = /^(https:\/\/atv-vod\.ercdn\.net\/.+_)(\d{4})(\.mp4)$/.exec(url);
  if (!r) return url;
  var sirali = ['1800', '1200'];
  for (var i = 0; i < sirali.length; i += 1) {
    if (sirali[i] === r[2]) return url;
    if (parseInt(sirali[i], 10) < parseInt(r[2], 10)) return url;
    var aday = r[1] + sirali[i] + r[3];
    try {
      var res = await ctx.http.get(aday, { headers: { Range: 'bytes=0-1' }, timeoutMs: 8000 });
      if (res && (res.status === 206 || res.status === 200)) return aday;
    } catch (e) { /* sonraki */ }
  }
  return url;
}

async function atvResolve(ctx, title, number) {
  var base = ctx.base || 'https://www.atv.com.tr';
  var slug = atvSlug(title);
  if (!slug || !(number >= 1)) return [];
  var page = await ctx.http.get(base + '/' + slug + '/' + number + '-bolum/izle', {});
  if (!page || page.status >= 400) return [];
  var v = atvParsePage(page.text);
  if (!v) return [];
  // Kısa ad başka diziye denk gelirse sayfa başlığı tutmaz.
  if (normalizeTitle(v.series) !== normalizeTitle(title) && titleScore(title, null, v.series, null) < 0.85) return [];
  if (v.episode && v.episode !== number) return [];
  var url = await atvUpgrade(ctx, v.url);
  var s = buildStream({ site: 'ATV', url: url, quality: atvQuality(url), headers: {}, kind: 'mp4' });
  s.title = s.title + ' · ' + number + '. Bölüm';
  return [s];
}

var atv = {
  id: 'atv',
  name: 'ATV',
  types: ['tv'],
  slug: atvSlug,
  absoluteEpisode: atvAbsoluteEpisode,
  parsePage: atvParsePage,
  resolve: atvResolve,

  async run(ctx, req) {
    if (req.mediaType !== 'tv' && req.mediaType !== 'series') return [];
    var bases = candidates(ctx.config, 'atv');
    var details = req.details || {};
    var number = atvAbsoluteEpisode(details.seasons, req.season, req.episode);
    if (!bases.length || !number) return [];
    var adlar = [];
    [details.originalTitle, details.title].concat(queryVariants(details)).forEach(function (t) {
      var sl = atvSlug(t || '');
      if (sl && adlar.every(function (a) { return atvSlug(a) !== sl; })) adlar.push(t);
    });
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b];
      for (var i = 0; i < adlar.length; i += 1) {
        var streams = await atvResolve(ctx, adlar[i], number);
        if (streams.length) return streams;
      }
    }
    return [];
  }
};

ADAPTERS.push(atv);

// ---- showtv (kanalın resmi sitesi; ücretsiz tam bölümler) ----
// /arama/oneriler?q= JSON → /dizi/tanitim/<ad>/<id> (tüm bölüm bağlantıları,
// sezon numaralı) → bölüm sayfası data-hope-video JSON'u → vmcdn.ciner.com.tr
// HLS + MP4. Şifre/çerez yok; CDN yalnız Türkiye'den açılıyor (geoChecker TR).

function shCleanTitle(t) {
  return normalizeTitle(t).replace(/\s+(final bolumu|tum bolumleri|sahneleri|fragmanlari?|bolumleri)$/, '');
}

function shPickSeries(jsonText, title, base) {
  var data;
  try { data = JSON.parse(jsonText); } catch (e) { return null; }
  var items = data && Array.isArray(data.items) ? data.items : [];
  var hedefSlug = atvSlug(title);
  var hedefAd = normalizeTitle(title);
  for (var i = 0; i < items.length; i += 1) {
    var m = /^\/dizi\/tanitim\/([a-z0-9-]+)\/(\d+)$/.exec(String(items[i].url || ''));
    if (!m) continue;
    if (m[1] === hedefSlug || shCleanTitle(items[i].title) === hedefAd) return base + m[0];
  }
  return null;
}

function shParseEpisodes(html, slug) {
  var re = new RegExp('/dizi/tum_bolumler/' + slug + '-sezon-(\\d+)-bolum-(\\d+)-izle/\\d+', 'g');
  var seen = {};
  var out = [];
  var m;
  while ((m = re.exec(String(html || '')))) {
    if (seen[m[0]]) continue;
    seen[m[0]] = true;
    out.push({ url: m[0], season: parseInt(m[1], 10), number: parseInt(m[2], 10) });
  }
  return out;
}

function shPickEpisode(eps, season, episode) {
  var s = parseInt(season, 10);
  var e = parseInt(episode, 10);
  var list = eps.filter(function (x) { return x.season === s; })
    .sort(function (a, b) { return a.number - b.number; });
  return e >= 1 && list[e - 1] ? list[e - 1] : null;
}

function shParseMedia(html) {
  var m = /data-hope-video="([^"]+)"/.exec(String(html || ''));
  if (!m) return null;
  var j;
  try { j = JSON.parse(decodeEntities(m[1])); } catch (e) { return null; }
  var media = j && j.media ? j.media : {};
  var hls = Array.isArray(media.m3u8) && media.m3u8[0] ? media.m3u8[0].src : '';
  var best = null;
  (Array.isArray(media.mp4) ? media.mp4 : []).forEach(function (x) {
    if (!x || !x.src) return;
    if (!best || qualityRank(x.label) > qualityRank(best.quality)) best = { url: x.src, quality: x.label || 'HD' };
  });
  if (!hls && !best) return null;
  return { title: j.title || '', hls: hls || '', mp4: best };
}

async function shResolve(ctx, episodeUrl, label) {
  var base = ctx.base || 'https://www.showtv.com.tr';
  var page = await ctx.http.get(base + episodeUrl, {});
  if (!page || page.status >= 400) return [];
  var media = shParseMedia(page.text);
  if (!media) return [];
  var streams = [];
  if (media.hls) {
    try {
      var master = await ctx.http.get(media.hls, {});
      if (master && master.status < 400 && /#EXTM3U/.test(master.text)) {
        streams.push(buildStream({ site: 'Show TV', url: media.hls, quality: hlsQuality(master.text) || 'HD', headers: {}, kind: 'hls' }));
      }
    } catch (e) { /* MP4 yeterli */ }
  }
  if (media.mp4) {
    streams.push(buildStream({ site: 'Show TV', url: media.mp4.url, quality: media.mp4.quality, headers: {}, kind: 'mp4' }));
  }
  streams.forEach(function (x) { x.title = x.title + ' · ' + label; });
  return streams;
}

var showtv = {
  id: 'showtv',
  name: 'Show TV',
  types: ['tv'],
  pickSeries: shPickSeries,
  parseEpisodes: shParseEpisodes,
  pickEpisode: shPickEpisode,
  parseMedia: shParseMedia,
  resolve: shResolve,

  async run(ctx, req) {
    if (req.mediaType !== 'tv' && req.mediaType !== 'series') return [];
    var bases = candidates(ctx.config, 'showtv');
    if (!bases.length) return [];
    var queries = queryVariants(req.details || {});
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b];
      for (var q = 0; q < queries.length; q += 1) {
        var oneri = await ctx.http.get(ctx.base + '/arama/oneriler?q=' + encodeURIComponent(queries[q]), {
          headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' }
        });
        if (!oneri || oneri.status >= 400) continue;
        var tanitim = shPickSeries(oneri.text, queries[q], ctx.base);
        if (!tanitim) continue;
        var slug = /\/dizi\/tanitim\/([a-z0-9-]+)\//.exec(tanitim)[1];
        var page = await ctx.http.get(tanitim, {});
        if (!page || page.status >= 400) continue;
        var ep = shPickEpisode(shParseEpisodes(page.text, slug), req.season, req.episode);
        if (!ep) return [];
        var streams = await shResolve(ctx, ep.url, ep.number + '. Bölüm');
        if (streams.length) return streams;
      }
    }
    return [];
  }
};

ADAPTERS.push(showtv);

// ---- kanald (kanalın resmi sitesi; ücretsiz tam bölümler) ----
// /<dizi>/bolumler/<dizi>-<N>-bolum sayfasının schema.org VideoObject
// `contentUrl` alanı şifresiz HLS (kanaldvod.duhnet.tv; göreli de olabiliyor).
// Bölümler mutlak numaralı (ATV ile aynı eşleme). Site çoğu dizide yalnız
// son bölümleri tutuyor; 20 dakikadan kısa kayıtlar kesit sayılıp atlanıyor.

function kdMinutes(iso) {
  var m = /^PT(?:(\d+)H)?(?:(\d+)M)?/.exec(String(iso || ''));
  if (!m) return null;
  return (parseInt(m[1] || '0', 10) * 60) + parseInt(m[2] || '0', 10);
}

function kdParsePage(html, cdn) {
  var text = String(html || '');
  var re = /<script[^>]+ld(?:\+|&#x2B;|&#43;)json[^>]*>([\s\S]*?)<\/script>/gi;
  var m;
  while ((m = re.exec(text))) {
    if (!/VideoObject/.test(m[1])) continue;
    var cu = /"contentUrl"\s*:\s*"([^"]+)"/.exec(m[1]);
    if (!cu || !/\.m3u8(?:[?#]|$)/i.test(cu[1])) continue;
    var url = cu[1].replace(/\\\//g, '/');
    if (!/^https?:\/\//i.test(url)) url = String(cdn || '').replace(/\/+$/, '') + '/' + url.replace(/^\/+/, '');
    var sure = /"duration"\s*:\s*"([^"]+)"/.exec(m[1]);
    var h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(text);
    var baslik = stripTags(decodeEntities(h1 ? h1[1] : ''));
    var bm = /^(.*?)\s+(\d+)\.\s*B[öo]l[üu]m\s*$/i.exec(baslik);
    return {
      url: url,
      series: bm ? bm[1].trim() : baslik,
      episode: bm ? parseInt(bm[2], 10) : null,
      minutes: sure ? kdMinutes(sure[1]) : null
    };
  }
  return null;
}

async function kdResolve(ctx, title, number) {
  var base = ctx.base || 'https://www.kanald.com.tr';
  var cdn = sourceList(ctx.config, 'kanald', 'cdn')[0] || 'https://kanaldvod.duhnet.tv';
  var slug = atvSlug(title);
  if (!slug || !(number >= 1)) return [];
  var page = await ctx.http.get(base + '/' + slug + '/bolumler/' + slug + '-' + number + '-bolum', {});
  if (!page || page.status >= 400) return [];
  var v = kdParsePage(page.text, cdn);
  if (!v) return [];
  if (normalizeTitle(v.series) !== normalizeTitle(title) && titleScore(title, null, v.series, null) < 0.85) return [];
  if (v.episode && v.episode !== number) return [];
  if (v.minutes !== null && v.minutes < 20) return [];
  var master = await ctx.http.get(v.url, {});
  if (!master || master.status >= 400 || !/#EXTM3U/.test(master.text)) return [];
  var s = buildStream({ site: 'Kanal D', url: v.url, quality: hlsQuality(master.text) || 'HD', headers: {}, kind: 'hls' });
  s.title = s.title + ' · ' + number + '. Bölüm';
  return [s];
}

var kanald = {
  id: 'kanald',
  name: 'Kanal D',
  types: ['tv'],
  parsePage: kdParsePage,
  resolve: kdResolve,

  async run(ctx, req) {
    if (req.mediaType !== 'tv' && req.mediaType !== 'series') return [];
    var bases = candidates(ctx.config, 'kanald');
    var details = req.details || {};
    var number = atvAbsoluteEpisode(details.seasons, req.season, req.episode);
    if (!bases.length || !number) return [];
    var adlar = [];
    [details.originalTitle, details.title].concat(queryVariants(details)).forEach(function (t) {
      var sl = atvSlug(t || '');
      if (sl && adlar.every(function (a) { return atvSlug(a) !== sl; })) adlar.push(t);
    });
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b];
      for (var i = 0; i < adlar.length; i += 1) {
        var streams = await kdResolve(ctx, adlar[i], number);
        if (streams.length) return streams;
      }
    }
    return [];
  }
};

ADAPTERS.push(kanald);

// ---- puhutv (ücretsiz resmi platform; birçok kanalın dizi arşivi) ----
// /<dizi>-<S>-sezon-bolumleri sayfasının __NEXT_DATA__ verisi sezonun tüm
// bölümlerini (video_id, mutlak konum) taşıyor. video_id, sitenin kendi
// oynatıcısının kullandığı video_info ucuna verilir → flavors.hls (imzalı,
// şifresiz HLS). Referer gerekmiyor.
var PUHU_API_QS = '&akamai=true&PublisherId=29&SecretKey=NtvApiSecret2014*';

function puNextData(html) {
  var m = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/i.exec(String(html || ''));
  if (!m) return null;
  try {
    var nd = JSON.parse(m[1]);
    return nd && nd.props && nd.props.pageProps ? nd.props.pageProps : null;
  } catch (e) {
    return null;
  }
}

function puParseSeason(html) {
  var pp = puNextData(html);
  var sezon = pp && pp.episodes && pp.episodes.data;
  if (!sezon || !Array.isArray(sezon.episodes)) return null;
  var det = pp.details && pp.details.data;
  var episodes = sezon.episodes.map(function (e) {
    return {
      videoId: e.video_id || '',
      position: e.meta && e.meta.position ? parseInt(e.meta.position, 10) : null,
      name: e.name || ''
    };
  }).filter(function (e) { return e.videoId && e.position; })
    .sort(function (a, b) { return a.position - b.position; });
  return { series: det ? (det.name || '') : '', episodes: episodes };
}

async function puResolve(ctx, videoId, label) {
  var api = sourceList(ctx.config, 'puhutv', 'api')[0] || 'https://dygvideo.dygdigital.com';
  var info = await ctx.http.get(api + '/api/video_info?ReferenceId=' + encodeURIComponent(videoId) + PUHU_API_QS, {});
  if (!info || info.status >= 400) return [];
  var data;
  try { data = JSON.parse(info.text); } catch (e) { return []; }
  var hls = data && data.data && data.data.flavors ? data.data.flavors.hls : '';
  if (!hls || !/^https:\/\//.test(hls)) return [];
  var master = await ctx.http.get(hls, {});
  if (!master || master.status >= 400 || !/#EXTM3U/.test(master.text)) return [];
  var s = buildStream({ site: 'puhutv', url: hls, quality: hlsQuality(master.text) || 'HD', headers: {}, kind: 'hls' });
  s.title = s.title + ' · ' + label;
  return [s];
}

var puhutv = {
  id: 'puhutv',
  name: 'puhutv',
  types: ['tv'],
  parseSeason: puParseSeason,
  resolve: puResolve,

  async run(ctx, req) {
    if (req.mediaType !== 'tv' && req.mediaType !== 'series') return [];
    var bases = candidates(ctx.config, 'puhutv');
    var sezon = parseInt(req.season, 10);
    var bolum = parseInt(req.episode, 10);
    if (!bases.length || !(sezon >= 1) || !(bolum >= 1)) return [];
    var details = req.details || {};
    var adlar = [];
    [details.originalTitle, details.title].concat(queryVariants(details)).forEach(function (t) {
      var sl = atvSlug(t || '');
      if (sl && adlar.every(function (a) { return atvSlug(a) !== sl; })) adlar.push(t);
    });
    for (var b = 0; b < bases.length; b += 1) {
      for (var i = 0; i < adlar.length; i += 1) {
        var page = await ctx.http.get(bases[b] + '/' + atvSlug(adlar[i]) + '-' + sezon + '-sezon-bolumleri', {});
        if (!page || page.status >= 400) continue;
        var s = puParseSeason(page.text);
        if (!s) continue;
        if (normalizeTitle(s.series) !== normalizeTitle(adlar[i]) && titleScore(adlar[i], null, s.series, null) < 0.85) continue;
        var ep = s.episodes[bolum - 1];
        if (!ep) return [];
        var streams = await puResolve(ctx, ep.videoId, ep.position + '. Bölüm');
        if (streams.length) return streams;
      }
    }
    return [];
  }
};

ADAPTERS.push(puhutv);

// ---- yabancidizi (yabancı dizi/film, Türkçe dublaj/altyazı) ----
// POST /search?qr= (JSON) → /dizi/<link>/sezon-S/bolum-E veya /film/<link> →
// sayfadaki düz "İndir" bağlantıları (vidmoly.*/dl/<id>) → vidmoly
// embed-<id>.html (site Referer'ıyla) → `file:` HLS master. Sayfadaki şifreli
// data-eid/data-link alanları kullanılmıyor.

function ydParseLinks(html) {
  var out = [];
  var seen = {};
  var re = /<a[^>]+href="https?:\/\/vidmoly\.[a-z0-9]+\/(?:dl\/|embed-)([a-zA-Z0-9_-]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    if (seen[m[1]]) continue;
    seen[m[1]] = true;
    out.push({ id: m[1], label: stripTags(m[2]).replace(/\s*İndir\s*$/i, '').trim() });
  }
  return out;
}

function ydParseEmbed(html) {
  var m = /file\s*:\s*['"](https?:\/\/[^'"<>\s]+\.m3u8[^'"<>\s]*)['"]/i.exec(String(html || ''));
  return m ? m[1] : '';
}

async function ydSearch(ctx, title, year, kind) {
  var res = await ctx.http.postForm(ctx.base + '/search?qr=' + encodeURIComponent(title), {}, {
    headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/javascript, */*; q=0.01', Referer: ctx.base + '/' }
  });
  if (!res || res.status >= 400) return null;
  var data;
  try { data = JSON.parse(res.text); } catch (e) { return null; }
  var list = data && data.data && Array.isArray(data.data.result) ? data.data.result : [];
  var best = null;
  var bestScore = 0;
  list.forEach(function (r) {
    var tip = String(r.s_type) === '1' ? 'movie' : 'tv';
    if (tip !== kind || !r.s_link) return;
    var sc = titleScore(title, year, r.s_name, r.s_year ? parseInt(r.s_year, 10) : null);
    if (sc > bestScore) { bestScore = sc; best = r; }
  });
  return bestScore >= 0.8 ? best : null;
}

async function ydResolve(ctx, pageUrl) {
  var page = await ctx.http.get(pageUrl, { headers: { Referer: ctx.base + '/' } });
  if (!page || page.status >= 400) return [];
  var player = (sourceList(ctx.config, 'yabancidizi', 'player')[0] || 'https://vidmoly.biz').replace(/\/+$/, '');
  var streams = [];
  var links = ydParseLinks(page.text);
  for (var i = 0; i < links.length; i += 1) {
    try {
      var emb = await ctx.http.get(player + '/embed-' + links[i].id + '.html', { headers: { Referer: ctx.base + '/' } });
      if (!emb || emb.status >= 400) continue;
      var url = ydParseEmbed(emb.text);
      if (!url) continue;
      var master = await ctx.http.get(url, { headers: { Referer: player + '/' } });
      if (!master || master.status >= 400 || !/#EXTM3U/.test(master.text)) continue;
      streams.push(buildStream({
        site: 'YabanciDizi', url: url, quality: hlsQuality(master.text) || 'HD',
        audio: links[i].label, headers: { Referer: player + '/' }, kind: 'hls'
      }));
    } catch (e) { /* sonraki kaynak */ }
  }
  return streams;
}

var yabancidizi = {
  id: 'yabancidizi',
  name: 'YabanciDizi',
  types: ['movie', 'tv'],
  parseLinks: ydParseLinks,
  parseEmbed: ydParseEmbed,
  resolve: ydResolve,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'yabancidizi');
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var details = req.details || {};
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      for (var q = 0; q < queries.length; q += 1) {
        var hit = await ydSearch(ctx, queries[q], details.year, isTv ? 'tv' : 'movie');
        if (!hit) continue;
        var link = String(hit.s_link).replace(/^\/?(?:dizi|film)\//, '').replace(/\/+$/, '');
        var url = isTv
          ? ctx.base + '/dizi/' + link + '/sezon-' + parseInt(req.season, 10) + '/bolum-' + parseInt(req.episode, 10)
          : ctx.base + '/film/' + link;
        var streams = await ydResolve(ctx, url);
        if (streams.length) return streams;
        break;
      }
    }
    return [];
  }
};

ADAPTERS.push(yabancidizi);

// ---- dizibal (DDiziBox ile aynı altyapı; yabancı dizi + film) ----
// /ara/oneri?q= (JSON) → /series/<ad>/season/S/episode/E veya /movie/<ad> →
// data-pv + sayfadaki core.js alan adı → pilavyer s.php __PLAYER__ (HLS).

function dblEpisodeUrl(showUrl, season, episode) {
  var m = /^(https?:\/\/[^/]+)\/series\/([^/?#]+)\/?$/.exec(String(showUrl || ''));
  if (!m) return null;
  return m[1] + '/series/' + m[2] + '/season/' + season + '/episode/' + episode;
}

var dizibal = {
  id: 'dizibal',
  name: 'Dizibal',
  types: ['movie', 'tv'],
  episodeUrl: dblEpisodeUrl,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'dizibal');
    if (!bases.length) return [];
    var details = req.details || {};
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(details);
    var playerBases = sourceList(ctx.config, 'dizibal', 'player');
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var hits = await dzbxSearch(ctx, queries[q], details.year, isTv ? 'tv' : 'movie');
        if (hits.length) hit = hits[0];
      }
      if (!hit) continue;
      var target = isTv ? dblEpisodeUrl(hit.url, req.season, req.episode) : hit.url;
      if (!target) continue;
      var streams = await pilavyerResolve(ctx, target, {
        siteBase: ctx.base,
        playerBase: playerBases[0] || 'https://play2.pilavyerplay.top',
        name: 'Dizibal'
      });
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(dizibal);

module.exports = {
  getStreams,
  adapters: ADAPTERS,
  _t: {
    normalizeTitle: normalizeTitle,
    titleScore: titleScore,
    tmdbDetails: tmdbDetails,
    loadConfig: loadConfig,
    candidates: candidates,
    firstWorking: firstWorking,
    httpGet: httpGet,
    httpPostForm: httpPostForm,
    getJson: getJson,
    looksBlocked: looksBlocked,
    buildStream: buildStream,
    collect: collect,
    xorDecode: xorDecode,
    resolvePlayer: resolvePlayer,
    resolveSetplay: resolveSetplay,
    hdfilmcehennemi: hdfilmcehennemi,
    diziyou: diziyou,
    hdfilmdelisi: hdfilmdelisi,
    filmmodu: filmmodu,
    dizibak: dizibak,
    ddizibox: ddizibox,
    setfilmizle: setfilmizle,
    hdfilmizle: hdfilmizle,
    dizifilmizle: dizifilmizle,
    dosyaloadResolve: dosyaloadResolve,
    ddizi: ddizi,
    atv: atv,
    showtv: showtv,
    kanald: kanald,
    puhutv: puhutv,
    yabancidizi: yabancidizi,
    dizibal: dizibal,
    queryVariants: queryVariants
  }
};
