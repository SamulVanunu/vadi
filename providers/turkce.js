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
    audio: opts.audio || '',
    audioLanguage: opts.audioLanguage || '',
    audioTracks: Array.isArray(opts.audioTracks) ? opts.audioTracks : [],
    dynamicRange: opts.dynamicRange || '',
    type: opts.kind || 'hls',
    headers: opts.headers || {},
    subtitles: opts.subtitles || [],
    provider: opts.site || 'Türkçe Kaynak',
    language: 'tr'
  };
}

// BEGIN VADI RANKING — generated from sources/stream-ranking.js
// Vadi stream ranking: provider-reported data only, never invent missing metadata.
function qualityRank(q) {
  var t = String(q || '').toLowerCase().replace(/(4320|2160|1440|1080|720|480)p(?:120|60|50|30|25|24)\b/g, '$1p');
  if (/\b(?:8k|4320p?)\b/.test(t)) return 4320;
  if (/\b(?:4k|2160p?|uhd|ultra\s*hd)\b/.test(t)) return 2160;
  var dims = /\b(\d{3,4})\s*[x×]\s*(\d{3,4})\b/.exec(t);
  if (dims) {
    var width = Number(dims[1]), height = Number(dims[2]);
    if (width >= 7680) return 4320;
    if (width >= 3840) return 2160;
    return height;
  }
  var m = /\b(1440|1080|900|720|576|540|480|360|240|144)p?\b/.exec(t);
  if (m) return Number(m[1]);
  if (/\b(?:qhd|2k)\b/.test(t)) return 1440;
  if (/\b(?:fhd|full\s*hd)\b/.test(t)) return 1080;
  if (/\bhd\b/.test(t)) return 720;
  if (/\bsd\b/.test(t)) return 480;
  return 0;
}
function vadiText(s) {
  return String(s || '').replace(/İ/g,'i').toLowerCase().replace(/ı/g,'i').replace(/ü/g,'u').replace(/ç/g,'c').replace(/ş/g,'s').replace(/ö/g,'o').replace(/ğ/g,'g');
}
function vadiTrLanguage(x) {
  return /^(tr(?:[-_]tr)?|tur|turkish|turkce)$/.test(vadiText(x).trim());
}
function vadiTrackLanguage(track) {
  if (typeof track === 'string') return vadiTrLanguage(track);
  return !!track && vadiTrLanguage(track.language || track.lang || track.srclang || track.label);
}
function vadiLanguageRank(s) {
  var audio = s.audio || s.audioLanguage || '';
  var a = vadiText(audio);
  var tracks = Array.isArray(audio) ? audio : (Array.isArray(s.audioTracks) ? s.audioTracks : [audio]);
  if (tracks.some(vadiTrackLanguage)) return 2;
  var title = vadiText(s.title || '');
  // The generic language field may be source language, not audio. Don't infer dubbing.
  if (vadiTrLanguage(a) || /\b(?:turkce|turkish|tr|tur)\s*[-: ]*\s*(?:dublaj|dubbed|dub|ses|audio)\b|\b(?:dublaj|dubbed|dub|ses|audio)\s*[-: ]*\s*(?:turkce|turkish|tr|tur)\b/.test(a+' '+title)) return 2;
  if (/\b(?:turkce|turkish|tr|tur)\s*[-: ]*\s*(?:altyazi(?:li)?|sub(?:title(?:d|s)?|bed)?|cc)\b/.test(a+' '+title) ||
      (Array.isArray(s.subtitles)?s.subtitles:[]).some(function(x){return vadiTrackLanguage(x);})) return 1;
  return 0;
}
function vadiDynamicRangeRank(s) {
  var t = String((s.title || '')+' '+(s.dynamicRange || '')+' '+(s.quality || '')).toLowerCase();
  if (/\bdolby[ ._-]*vision\b|\bdv\b|\bdovi\b/.test(t)) return 3;
  if (/\bhdr[ ._-]*10\+|\bhdr[ ._-]*10[ ._-]*plus\b/.test(t)) return 2;
  if (/\bhdr(?:[ ._-]*10)?\b|\bhlg\b/.test(t)) return 1;
  return 0;
}
function vadiCompare(a,b) {
  return vadiLanguageRank(b)-vadiLanguageRank(a) ||
    (qualityRank(b.quality)||qualityRank(b.title))-(qualityRank(a.quality)||qualityRank(a.title)) ||
    vadiDynamicRangeRank(b)-vadiDynamicRangeRank(a);
}
function vadiSortStreams(list) {
  return list.map(function(s,i){return {s:s,i:i};}).sort(function(a,b){return vadiCompare(a.s,b.s)||a.i-b.i;}).map(function(x){return x.s;});
}
function vadiStreamKey(s) {
  var h = s.headers && typeof s.headers === 'object' ? s.headers : {};
  var pairs = Object.keys(h).map(function(k){return [k.toLowerCase(), String(h[k])];});
  pairs.sort(function(a,b){return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0;});
  return JSON.stringify([s.url,pairs]);
}
function vadiMergeSubtitleTracks(a,b) {
  var seen = new Set(), out = [];
  (Array.isArray(a)?a:[]).concat(Array.isArray(b)?b:[]).forEach(function(t){
    if (!t || typeof t !== 'object') return;
    var url=t.url || t.src || t.file;
    if (typeof url !== 'string' || !url) {out.push(t);return;}
    var key=JSON.stringify([url, vadiText(t.language || t.lang || t.srclang || t.label)]);
    if (!seen.has(key)) {seen.add(key);out.push(t);}
  });
  return out;
}
function vadiDeduplicateStreams(list) {
  var map = new Map(), out=[];
  vadiSortStreams(list.filter(function(s){return s && typeof s.url==='string' && s.url.trim();})).forEach(function(s){
    var key=vadiStreamKey(s);
    if (!map.has(key)) {
      var copy=Object.assign({},s);
      map.set(key,copy);out.push(copy);
    } else {
      var existing=map.get(key);
      var merged=vadiMergeSubtitleTracks(existing.subtitles,s.subtitles);
      if (merged.length) existing.subtitles=merged;
    }
  });
  return vadiSortStreams(out);
}
// END VADI RANKING

// Adaptörleri paralel çalıştırır. Bütçe dolmuşsa adaptör çalıştırılmaz;
// patlayan adaptör diğerlerini etkilemez. Sonuçlar url'e göre tekilleşir,
// kaliteye göre azalan sıralanır.
// If the runtime supplies timers, keep the outer scrape deadline even when a
// metadata/subtitle request hangs. Otherwise the host controls the timeout.
async function beforeDeadline(promise, deadline, fallback) {
  if (!deadline || typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return promise;
  var timer;
  try {
    return await Promise.race([Promise.resolve(promise), new Promise(function (resolve) {
      timer = setTimeout(function () { resolve(fallback); }, Math.max(0, deadline - Date.now()));
    })]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function collect(adapters, deadline) {
  var list = [];
  if (!deadline || Date.now() < deadline) {
    var jobs = adapters.map(function (a) {
      return Promise.resolve().then(function () { return a.run(); }).then(function (v) {
        if (Array.isArray(v)) list = list.concat(v);
      }, function (e) {
        console.log('[Vadi] ' + (a.id || 'adaptör') + ' hatası: ' + (e && e.message ? e.message : e));
      });
    });
    var all = Promise.all(jobs);
    if (deadline && typeof setTimeout === 'function' && typeof clearTimeout === 'function') {
      var timer;
      try {
        await Promise.race([all, new Promise(function (resolve) {
          timer = setTimeout(resolve, Math.max(0, deadline - Date.now()));
        })]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    } else {
      await all;
    }
  }
  return vadiDeduplicateStreams(list);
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
    getJson: enjekte.getJson || function (url, opts) { return getJson(url, opts); },
    // Ham gövdeli POST (JSON vb.); postForm form kodlaması yapar.
    post: enjekte.post || function (url, body, opts) {
      return request(url, Object.assign({}, opts || {}, { method: 'POST', body: body }));
    }
  };
  var ctx = {
    http: http,
    fetchText: deps.fetchText || function (url) { return httpGet(url).then(function (r) { return r.text; }); },
    deadline: deps.deadline || (Date.now() + 55000)
  };
  var config = await loadConfig(ctx);
  ctx.config = config;
  var details = await beforeDeadline(tmdbDetails(ctx, tmdbId, mediaType), ctx.deadline, null);
  if (!details) {
    console.log('[turkce] TMDB çözümlenemedi, kaynaklar atlandı');
    return [];
  }
  var req = { details: details, mediaType: mediaType, season: season, episode: episode, tmdbId: tmdbId };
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
  var denemeler = key ? (/^[^.]+\.[^.]+\.[^.]+$/.test(key) ? [
    { url: temel, headers: { Authorization: 'Bearer ' + key } }
  ] : [
    { url: temel + '&api_key=' + encodeURIComponent(key), headers: null },
    { url: temel, headers: { Authorization: 'Bearer ' + key } }
  ]) : [];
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
  return vadiWikidataEntityDetails(ctx, tmdbId, isTv, true);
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

// BEGIN VADI METADATA — generated
// Independent official metadata fallback: verified external ID, never HTML snippets.
function vadiClaimValues(entity, property) {
  var list = entity && entity.claims && entity.claims[property];
  return (Array.isArray(list)?list:[]).filter(function(c){return c && c.rank!=='deprecated' && c.mainsnak && c.mainsnak.datavalue;}).map(function(c){return c.mainsnak.datavalue.value;});
}
async function vadiWikidataEntityDetails(ctx,id,isTv,preferTr) {
  var number=String(id==null?'':id);
  if(!/^\d{1,12}$/.test(number))return null;
  var canonical=number.replace(/^0+(?=\d)/,'');
  var property=isTv?'P4983':'P4947';
  var variants=[number,canonical,('0000'+canonical).slice(-Math.max(4,canonical.length))].filter(function(v,i,a){return a.indexOf(v)===i;});
  var q=variants.map(function(v){return 'haswbstatement:'+property+'='+v;}).join(' OR ');
  var base='https://www.wikidata.org/w/api.php?';
  var opts={headers:{Accept:'application/json','User-Agent':'VadiMetadata/1.0 (TMDB ID title resolution)'}};
  try {
    var s=await ctx.http.getJson(base+'action=query&list=search&format=json&formatversion=2&srlimit=5&srsearch='+encodeURIComponent(q),opts);
    var hits=s&&s.query&&s.query.search;
    var ids=(Array.isArray(hits)?hits:[]).map(function(r){return r.title;}).filter(function(v){return /^Q\d+$/.test(v||'');}).slice(0,5);
    if(!ids.length)return null;
    var d=await ctx.http.getJson(base+'action=wbgetentities&format=json&props=labels%7Cclaims&languages=tr%7Cen&ids='+encodeURIComponent(ids.join('|')),opts);
    var entities=d&&d.entities||{};
    var matching=ids.map(function(v){return entities[v];}).filter(function(e){
      return vadiClaimValues(e,property).some(function(v){return typeof v==='string'&&/^\d+$/.test(v)&&v.replace(/^0+(?=\d)/,'')===canonical;});
    });
    if(matching.length!==1)return null; // refuse ambiguous IDs
    var e=matching[0],l=e.labels||{},tr=l.tr&&l.tr.value,en=l.en&&l.en.value;
    var titles=vadiClaimValues(e,'P1476').filter(function(v){return v&&typeof v.text==='string'&&v.text.trim();});
    if(!tr) {var t= titles.filter(function(v){return v.language==='tr';})[0];tr=t&&t.text;}
    if(!en) {var t2=titles.filter(function(v){return /^en(?:-|$)/.test(v.language||'');})[0];en=t2&&t2.text;}
    var title=preferTr?(tr||en):(en||tr);
    if(!title&&titles.length===1)title=titles[0].text;
    if(!title)return null;
    var years=vadiClaimValues(e,'P577').map(function(v){return v&&typeof v.time==='string'?/^\+(\d{4})-/.exec(v.time):null;}).filter(Boolean).map(function(m){return Number(m[1]);});
    var imdb=vadiClaimValues(e,'P345').filter(function(v){return typeof v==='string'&&/^tt\d+$/.test(v);})[0]||null;
    return {title:title,originalTitle:en||tr||title,year:years.length?Math.min.apply(null,years):null,imdbId:imdb};
  }catch(e){return null;}
}
// END VADI METADATA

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
      imdbId: (data.external_ids && data.external_ids.imdb_id) || data.imdb_id || null,
      // Anime/çizgi film kaynaklarının yalnız ilgili yapımlarda çalışması için.
      genreIds: Array.isArray(data.genres) ? data.genres.map(function (g) { return g && g.id; }) : undefined,
      originalLanguage: data.original_language || null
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
    var setCookie = '';
    var location = '';
    try {
      if (res.headers && typeof res.headers.get === 'function') {
        setCookie = res.headers.get('set-cookie') || '';
        location = res.headers.get('location') || '';
      }
    } catch (e) { /* başlık okunamadı */ }
    return { status: res.status, text: text, finalUrl: res.url || url, setCookie: setCookie, location: location };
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
    hdfilmcehennemi: { enabled: true, priority: 1, domains: ['https://www.hdfilmcehennemi.nl', 'https://www.hdfilmcehennemi.land', 'https://www.hdfilmcehennemi2.biz'] },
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
      domains: ['https://filmmodu.icu', 'https://filmmodu.live'], player: ['https://play2.pilavyerplay.top']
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
      domains: ['https://ybncidizi.com', 'https://yabancidizi.news'], player: ['https://vidmoly.biz']
    },
    dizibal: {
      enabled: true, priority: 16,
      domains: ['https://dizibal.org'], player: ['https://play2.pilavyerplay.top']
    },
    liderfilmizle: { enabled: true, priority: 17, domains: ['https://liderfilmizle.vip'] },
    hdfilmdiziizle: { enabled: true, priority: 18, domains: ['https://www.hdfilmdiziizle.com'] },
    dizipod: { enabled: true, priority: 19, domains: ['https://dizipod.com'], player: ['https://player.dizipod.com'] },
    sinemaizle: { enabled: true, priority: 20, domains: ['https://sinemaizle.org'] },
    dizimanya: { enabled: true, priority: 21, domains: ['https://dizimanya.com'] },
    hdfilmizlelive: { enabled: true, priority: 22, domains: ['https://www.hdfilmizle.ink', 'https://www.hdfilmizle.live', 'https://www.hdfilmizle.to', 'https://www.hdfilmizle.vip'] },
    roketdizi: { enabled: true, priority: 23, domains: ['https://roketdizi.life'] },
    sinemacx: { enabled: true, priority: 24, domains: ['https://sinemacc.com'] },
    hintfilmizle: { enabled: true, priority: 25, domains: ['https://www.hintfilmizle.com'] },
    filmizyon: { enabled: true, priority: 26, domains: ['https://www.filmizyon.net'], embed: ['https://ha.vixolity.com'] },
    webteizle: { enabled: true, priority: 27, domains: ['https://webteizle.info'] },
    filmmakinesi: { enabled: true, priority: 28, domains: ['https://filmmakinesi.co', 'https://filmmakinesi.to'] },
    filmizletv: { enabled: true, priority: 29, domains: ['https://filmizletv.to'] },
    dizifilmnow: { enabled: true, priority: 30, domains: ['https://dizifilmnow.com'] },
    hdfilmizleyelim: { enabled: true, priority: 31, domains: ['https://hdfilmizleyelim3.com'], player: ['https://player.izlsene.shop'] },
    dizirex: { enabled: true, priority: 32, domains: ['https://dizirex.com'] },
    dizigom: { enabled: true, priority: 33, domains: ['https://dizigom2.biz'] },
    canlidizi: { enabled: true, priority: 34, domains: ['https://canlidizi.sbs'] },
    ddizimag: { enabled: true, priority: 35, domains: ['https://ddizimag2.icu'] },
    diziabi: { enabled: true, priority: 36, domains: ['https://www.diziabi.net'] },
    dizibaba: { enabled: true, priority: 37, domains: ['https://dizibaba.biz'] },
    dizibol: { enabled: true, priority: 38, domains: ['https://dizibol.org'] },
    dizicehennemi: { enabled: true, priority: 39, domains: ['https://dizicehennemi.live'] },
    diziizle: { enabled: true, priority: 40, domains: ['https://diziizle3.biz'] },
    dizimom: { enabled: true, priority: 41, domains: ['https://ddizimom.icu', 'https://ddizimom.biz'] },
    dizibox: { enabled: true, priority: 42, domains: ['https://www.dizibox.live'] },
    dizisol: { enabled: true, priority: 43, domains: ['https://dizisol.com'] },
    dizilla: { enabled: true, priority: 44, domains: ['https://dizilla.la'], player: ['https://dizilla.now/'] },
    fullhdfilmizlesene: { enabled: true, priority: 45, domains: ['https://www.fullhdfilmizlesene.now'] },
    jetfilmizle: { enabled: true, priority: 46, domains: ['https://jetfilmizle.app', 'https://jetfilmizle.eu'] },
    kultfilmler: { enabled: true, priority: 47, domains: ['https://kultfilmler.net'] },
    buzfilmizle: { enabled: true, priority: 48, domains: ['https://www.buzfilmizle3.com'] },
    zipfilmizle: { enabled: true, priority: 49, domains: ['https://www.zipfilmizle.org'] },
    sinezy: { enabled: true, priority: 50, domains: ['https://sinezy.si'] },
    bicaps: { enabled: true, priority: 51, domains: ['https://www.bicaps.live'] },
    filmdozu: { enabled: true, priority: 52, domains: ['https://filmdozu.com'] },
    filmifullizle: { enabled: true, priority: 53, domains: ['https://www.filmifullizle.news'] },
    hdfilmizlebiz: { enabled: true, priority: 54, domains: ['https://hdfilmizle.biz'] },
    filmkovasi: { enabled: true, priority: 55, domains: ['https://filmkovasi.co'] },
    izlefilm: { enabled: true, priority: 56, domains: ['https://izlefilm.net'] },
    kralfilmizle: { enabled: true, priority: 57, domains: ['https://filmizlehd.click'] },
    lovefilm: { enabled: true, priority: 58, domains: ['https://lovefilmizle.net'] },
    netfilmizle: { enabled: true, priority: 59, domains: ['https://netfilmizle.com'] },
    onlinefilmizle: { enabled: true, priority: 60, domains: ['https://onlinefilmizle.net'] },
    webfilmizle: { enabled: true, priority: 61, domains: ['https://webfilmizle.com'] },
    filmcibaba: { enabled: true, priority: 62, domains: ['https://filmizleme.click'] },
    venusfilmizle: { enabled: true, priority: 63, domains: ['https://venusfilmizle.com'] },
    filmgecesi: { enabled: true, priority: 64, domains: ['https://www.filmgecesi.vip'] },
    dizidad: { enabled: true, priority: 65, domains: ['https://www.dizidad.com'] },
    dizican: { enabled: true, priority: 66, domains: ['https://dizican.cc'] },
    dizifon: { enabled: true, priority: 67, domains: ['https://www.dizifon.cc'] },
    dizikutusu: { enabled: true, priority: 68, domains: ['https://dizikutusu.com'] },
    dizirella: { enabled: true, priority: 69, domains: ['https://dizirella.one'] },
    dizilab: { enabled: true, priority: 70, domains: ['https://dizilab.cc'] },
    trdiziizle: { enabled: true, priority: 71, domains: ['https://www.trdiziizle.tv'] },
    zdizi: { enabled: true, priority: 72, domains: ['https://zdizi.com'] },
    dizilife: { enabled: true, priority: 73, domains: ['https://dizi89.life'] },
    webdramaturkey: { enabled: true, priority: 74, domains: ['https://webdramaturkey2.com'] },
    koreanturk: { enabled: true, priority: 75, domains: ['https://koreanturk.tv'] },
    dizikorea: { enabled: true, priority: 76, domains: ['https://dizikorea3.com'] },
    asyafanatikleri: { enabled: true, priority: 77, domains: ['https://asyafanatikleri.vip'] },
    asyadizi: { enabled: true, priority: 78, domains: ['https://asyadizi.com'] },
    asyadizileriizle: { enabled: true, priority: 79, domains: ['https://asyadizileriizle.com'] },
    asyamax: { enabled: true, priority: 80, domains: ['https://asyamax.com'] },
    asyafilmizle: { enabled: true, priority: 81, domains: ['https://asyafilmizle.com'] },
    birasyadizi: { enabled: true, priority: 82, domains: ['https://www.birasyadizi.cx'] },
    asyaanimeleri: { enabled: true, priority: 83, domains: ['https://asyaanimeleri.top'] },
    asyawatch: { enabled: true, priority: 84, domains: ['https://asyawatch.com'] },
    sinemakolik: { enabled: true, priority: 85, domains: ['https://sinemakolik.com'] },
    dizipal: { enabled: true, priority: 86, domains: ['https://dizipal2165.com', 'https://dizipal2166.com', 'https://dizipal1603.com'] },
    selcukflix: { enabled: true, priority: 87, domains: ['https://selcukflix.app'] },
    diziroll: { enabled: true, priority: 88, domains: ['https://diziroll.club'] },
    dizist: { enabled: true, priority: 89, domains: ['https://dizist.live'] },
    p720pizle: { enabled: true, priority: 90, domains: ['https://720pizle.my'] },
    sezonlukdizi: { enabled: true, priority: 91, domains: ['https://sezonlukdizi.cc'] },
    filmekseni: { enabled: true, priority: 92, domains: ['https://filmekseni.pro'] },
    fullhdfilmbox: { enabled: true, priority: 93, domains: ['https://fullhdfilmizlebox.vip'] },
    tvdiziler: { enabled: true, priority: 94, domains: ['https://tvdiziler.tv'] },
    diziboxizle: { enabled: true, priority: 95, domains: ['https://diziboxizle.com'] },
    ultrafilmizle: { enabled: true, priority: 96, domains: ['https://hdultraizle.com'] },
    trt1: { enabled: true, priority: 97, domains: ['https://www.trt1.com.tr'] },
    tv8: { enabled: true, priority: 98, domains: ['https://www.tv8.com.tr'] },
    startv: { enabled: true, priority: 99, domains: ['https://www.startv.com.tr'] },
    nowtv: { enabled: true, priority: 100, domains: ['https://www.nowtv.com.tr'] },
    dmax: { enabled: true, priority: 101, domains: ['https://www.dmax.com.tr'] },
    tv2: { enabled: true, priority: 102, domains: ['https://www.tv2.com.tr'] },
    minikacocuk: { enabled: true, priority: 103, domains: ['https://www.minikacocuk.com.tr'] },
    minikago: { enabled: true, priority: 104, domains: ['https://www.minikago.com.tr'] },
    tlctr: { enabled: true, priority: 105, domains: ['https://www.tlctv.com.tr'] },
    izle7: { enabled: true, priority: 106, domains: ['https://www.izle7.com'] },
    aniarsiv: { enabled: true, priority: 107, domains: ['https://aniarsiv.com'] },
    animecix: { enabled: true, priority: 108, domains: ['https://animecix.tv'] },
    animeler: { enabled: true, priority: 109, domains: ['https://animeler.live'] },
    animetr: { enabled: true, priority: 110, domains: ['https://animetr.co'] },
    animexe: { enabled: true, priority: 111, domains: ['https://animexe.com'] },
    turkanime: { enabled: true, priority: 112, domains: ['https://turkanime.info'] },
    onepacetr: { enabled: true, priority: 113, domains: ['https://onepacetr.net'] },
    sonanime: { enabled: true, priority: 114, domains: ['https://sonanime.com'] },
    openanime: { enabled: true, priority: 115, domains: ['https://openani.me'] },
    cizgimax: { enabled: true, priority: 116, domains: ['https://cizgimax.online'] },
    cizgisite: { enabled: true, priority: 117, domains: ['https://www.cizgi.site'] },
    turkcecizgi: { enabled: true, priority: 118, domains: ['https://turkcecizgifilmarsivi.online'] },
    turkceanime: { enabled: true, priority: 119, domains: ['https://turkceanime.com'] },
    turkanimetv: { enabled: true, priority: 120, domains: ['https://turkanime.live'] },
    sinemetrik: { enabled: true, priority: 121, domains: ['https://www.sinemetrik.com'] },
    filmizlech: { enabled: true, priority: 122, domains: ['https://filmizlech.net'] },
    hdkore: { enabled: true, priority: 123, domains: ['https://hdkore1.com'] },
    dramadizilerim: { enabled: true, priority: 124, domains: ['https://dramadizilerim1.com'] },
    dramadunyam: { enabled: true, priority: 125, domains: ['https://dramadunyam.org'] },
    dramavakti: { enabled: true, priority: 126, domains: ['https://dramavakti.com'] },
    minidiziizle: { enabled: true, priority: 127, domains: ['https://minidiziizle.com'] },
    yerlidiziler: { enabled: true, priority: 128, domains: ['https://yerlidiziler.com.tr'] },
    weboo: { enabled: true, priority: 129, domains: ['https://weboo.com.tr'] },
    onlinedizi: { enabled: true, priority: 130, domains: ['https://onlinedizi.eu'] },
    diziasia: { enabled: true, priority: 131, domains: ['https://diziasia.com'] },
    shortizle: { enabled: true, priority: 132, domains: ['https://shortizle.com'] },
    yesilcamtv: { enabled: true, priority: 133, domains: ['https://yesilcamtv.com.tr'] },
    filmmirasim: { enabled: true, priority: 134, domains: ['https://filmmirasim.ktb.gov.tr'] },
    filmizlehell: { enabled: true, priority: 135, domains: ['https://filmizlehell.net'] },
    seicode: { enabled: true, priority: 136, domains: ['https://seicode.net'] },
    belgeselx: { enabled: true, priority: 137, domains: ['https://belgeselx.com'] },
    turkcedizi: { enabled: true, priority: 138, domains: ['https://turkcedizi.com'] },
    youtubedizifilm: { enabled: true, priority: 139, domains: ['https://www.youtube.com'] },
    dizigecesi: { enabled: true, priority: 140, domains: ['https://dizigecesi.com'] },
    rectv: { enabled: true, priority: 141, domains: ['https://a.psrectv80.xyz'] },
    inattv: { enabled: true, priority: 142, domains: ['https://diziboxen.top'], hosts: ['diziboxen.top', 'sprbox.top', 'dizilabmedia.top'] },
    siyahfilmizle: { enabled: true, priority: 143, domains: ['https://siyahfilmizle.vip'] },
    dizi75: { enabled: true, priority: 144, domains: ['https://dizi75.life'] },
    filmizlehub: { enabled: true, priority: 145, domains: ['https://filmizlehub.live'] },
    streamcore: { enabled: true, priority: 146, domains: ['https://streamcorecdn.com'] },
    jpvid: { enabled: true, priority: 147, domains: ['https://japierdolevid.com'] },
    arc018: { enabled: true, priority: 148, domains: ['https://arc018.stream'] },
    animom: { enabled: true, priority: 149, domains: ['https://animom.org'] },
    hdfilmus: { enabled: true, priority: 150, domains: ['https://hdfilm.us'] },
    dizi78: { enabled: true, priority: 151, domains: ['https://dizi88.life'] },
    animeizle: { enabled: true, priority: 152, domains: ['https://animeizle.org'] },
    sinewix: { enabled: true, priority: 153, domains: ['https://ydfvfdizipanel.ru'] },
    film666: { enabled: true, priority: 154, domains: ['https://666filmizle.site'], player: ['https://p.rapidplay.website'] },
    superfilmizle: { enabled: true, priority: 155, domains: ['https://superfilmizle2.icu'] },
    tavsiyefilmizle: { enabled: true, priority: 156, domains: ['https://tavsiyefilmizle.net'] },
    sinematv: { enabled: true, priority: 157, domains: ['https://sinematv.az'] },
    diziwatch: { enabled: true, priority: 158, domains: ['https://diziwatch.app'] },
    cizgivedizi: { enabled: true, priority: 159, domains: ['https://www.cizgivedizi.com'] },
    superfilmgeldi: { enabled: true, priority: 160, domains: ['https://www.superfilmgeldi.me'] },
    ugurfilm: { enabled: true, priority: 161, domains: ['https://ugurfilm8.com'] },
    anizium: { enabled: true, priority: 162, domains: ['https://api.anizium.co'], player: ['https://anizium.co'] },
    animeprax: { enabled: true, priority: 163, domains: ['https://animeprax.com'] },
    dizipalhub: { enabled: true, priority: 164, domains: ['https://ddizipal.biz'] },
    asyalog: { enabled: true, priority: 165, domains: ['https://asyalog.co'] },
    cizgidizinet: { enabled: true, priority: 166, domains: ['https://www.cizgidizi.net'] },
    wfilmizle: { enabled: true, priority: 167, domains: ['https://wfilmizle.click', 'https://wfilmizle.pro'] },
    tranimaci: { enabled: true, priority: 168, domains: ['https://tranimaci.com'], player: ['https://api.animeuzayi.com'] },
    dizipalorjinal: { enabled: true, priority: 169, domains: ['https://dizipalorjinal20.com'] },
    diziasya: { enabled: true, priority: 170, domains: ['https://diziasya.com'], api: ['https://api.diziasya.com/v2'] },
    filmizlesene4k: { enabled: true, priority: 171, domains: ['https://www.4kfilmizlesene.us'] }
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
        var streams = await yabancidizi.resolve(ctx, url);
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

// ---- kripto (saf JS; QuickJS'te crypto.subtle yok) ----
// Bayt dizileri düz sayı dizisi (0..255) olarak taşınır.

function strBytes(s) {
  var out = [];
  var str = String(s == null ? '' : s);
  for (var i = 0; i < str.length; i += 1) out.push(str.charCodeAt(i) & 255);
  return out;
}

function utf8Bytes(s) {
  var out = [];
  var str = String(s == null ? '' : s);
  for (var i = 0; i < str.length; i += 1) {
    var c = str.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < str.length) {
      var d = str.charCodeAt(i + 1);
      if (d >= 0xdc00 && d < 0xe000) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i += 1;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

function utf8Text(bytes) {
  var out = '';
  var i = 0;
  while (i < bytes.length) {
    var c = bytes[i++];
    if (c < 0x80) out += String.fromCharCode(c);
    else if (c >= 0xc0 && c < 0xe0) out += String.fromCharCode(((c & 31) << 6) | (bytes[i++] & 63));
    else if (c >= 0xe0 && c < 0xf0) {
      out += String.fromCharCode(((c & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63));
    } else if (c >= 0xf0) {
      var cp = ((c & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023));
    } else {
      out += String.fromCharCode(c);
    }
  }
  return out;
}

function hexBytes(hex) {
  var s = String(hex || '').replace(/[^0-9a-f]/gi, '');
  var out = [];
  for (var i = 0; i + 1 < s.length; i += 2) out.push(parseInt(s.substr(i, 2), 16));
  return out;
}

var B64_ALFABE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// atob'a güvenmeden (url-safe ve boşluklu girdiye de dayanıklı) base64 → bayt.
function base64Bytes(s) {
  var clean = String(s || '').replace(/\\\//g, '/').replace(/-/g, '+').replace(/_/g, '/')
    .replace(/[^A-Za-z0-9+/]/g, '');
  var out = [];
  for (var i = 0; i < clean.length; i += 4) {
    var a = B64_ALFABE.indexOf(clean.charAt(i));
    var b = B64_ALFABE.indexOf(clean.charAt(i + 1));
    var c = i + 2 < clean.length ? B64_ALFABE.indexOf(clean.charAt(i + 2)) : -1;
    var d = i + 3 < clean.length ? B64_ALFABE.indexOf(clean.charAt(i + 3)) : -1;
    if (a < 0 || b < 0) break;
    out.push(((a << 2) | (b >> 4)) & 255);
    if (c >= 0) out.push((((b & 15) << 4) | (c >> 2)) & 255);
    if (d >= 0) out.push((((c & 3) << 6) | d) & 255);
  }
  return out;
}

function base64Latin1(s) {
  var b = base64Bytes(s);
  var out = '';
  for (var i = 0; i < b.length; i += 1) out += String.fromCharCode(b[i]);
  return out;
}

// --- MD5 ---
var MD5_S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
var MD5_K = (function () {
  var k = [];
  for (var i = 0; i < 64; i += 1) k.push(Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0);
  return k;
})();

function md5(bytes) {
  var msg = bytes.slice();
  var bitLen = bytes.length * 8;
  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  for (var i = 0; i < 8; i += 1) msg.push(Math.floor(bitLen / Math.pow(2, 8 * i)) & 255);
  var a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (var off = 0; off < msg.length; off += 64) {
    var M = [];
    for (var j = 0; j < 16; j += 1) {
      var p = off + j * 4;
      M.push((msg[p] | (msg[p + 1] << 8) | (msg[p + 2] << 16) | (msg[p + 3] << 24)) >>> 0);
    }
    var A = a0, B = b0, C = c0, D = d0;
    for (var t = 0; t < 64; t += 1) {
      var F, g;
      if (t < 16) { F = (B & C) | (~B & D); g = t; }
      else if (t < 32) { F = (D & B) | (~D & C); g = (5 * t + 1) % 16; }
      else if (t < 48) { F = B ^ C ^ D; g = (3 * t + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * t) % 16; }
      F = (F + A + MD5_K[t] + M[g]) >>> 0;
      A = D; D = C; C = B;
      B = (B + ((F << MD5_S[t]) | (F >>> (32 - MD5_S[t])))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  var out = [];
  [a0, b0, c0, d0].forEach(function (w) {
    out.push(w & 255, (w >>> 8) & 255, (w >>> 16) & 255, (w >>> 24) & 255);
  });
  return out;
}

// --- SHA-256 (kelime çıktısı + bayt çıktısı) ---
var SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];

function sha256Words(bytes) {
  var msg = bytes.slice();
  var bitLen = bytes.length * 8;
  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  for (var i = 7; i >= 0; i -= 1) msg.push(Math.floor(bitLen / Math.pow(2, 8 * i)) & 255);
  var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  var W = new Array(64);
  for (var off = 0; off < msg.length; off += 64) {
    for (var t = 0; t < 16; t += 1) {
      var p = off + t * 4;
      W[t] = ((msg[p] << 24) | (msg[p + 1] << 16) | (msg[p + 2] << 8) | msg[p + 3]) >>> 0;
    }
    for (t = 16; t < 64; t += 1) {
      var x = W[t - 15], y = W[t - 2];
      var s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      var s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }
    var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (t = 0; t < 64; t += 1) {
      var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      var ch = (e & f) ^ (~e & g);
      var t1 = (h + S1 + ch + SHA256_K[t] + W[t]) >>> 0;
      var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      var maj = (a & b) ^ (a & c) ^ (b & c);
      var t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H;
}

// --- SHA-512 (64 bit kelimeler hi/lo 32 bit çiftleri) ---
var SHA512_K = (function () {
  var hex = '428a2f98d728ae22 7137449123ef65cd b5c0fbcfec4d3b2f e9b5dba58189dbbc 3956c25bf348b538 ' +
    '59f111f1b605d019 923f82a4af194f9b ab1c5ed5da6d8118 d807aa98a3030242 12835b0145706fbe ' +
    '243185be4ee4b28c 550c7dc3d5ffb4e2 72be5d74f27b896f 80deb1fe3b1696b1 9bdc06a725c71235 ' +
    'c19bf174cf692694 e49b69c19ef14ad2 efbe4786384f25e3 0fc19dc68b8cd5b5 240ca1cc77ac9c65 ' +
    '2de92c6f592b0275 4a7484aa6ea6e483 5cb0a9dcbd41fbd4 76f988da831153b5 983e5152ee66dfab ' +
    'a831c66d2db43210 b00327c898fb213f bf597fc7beef0ee4 c6e00bf33da88fc2 d5a79147930aa725 ' +
    '06ca6351e003826f 142929670a0e6e70 27b70a8546d22ffc 2e1b21385c26c926 4d2c6dfc5ac42aed ' +
    '53380d139d95b3df 650a73548baf63de 766a0abb3c77b2a8 81c2c92e47edaee6 92722c851482353b ' +
    'a2bfe8a14cf10364 a81a664bbc423001 c24b8b70d0f89791 c76c51a30654be30 d192e819d6ef5218 ' +
    'd69906245565a910 f40e35855771202a 106aa07032bbd1b8 19a4c116b8d2d0c8 1e376c085141ab53 ' +
    '2748774cdf8eeb99 34b0bcb5e19b48a8 391c0cb3c5c95a63 4ed8aa4ae3418acb 5b9cca4f7763e373 ' +
    '682e6ff3d6b2b8a3 748f82ee5defb2fc 78a5636f43172f60 84c87814a1f0ab72 8cc702081a6439ec ' +
    '90befffa23631e28 a4506cebde82bde9 bef9a3f7b2c67915 c67178f2e372532b ca273eceea26619c ' +
    'd186b8c721c0c207 eada7dd6cde0eb1e f57d4f7fee6ed178 06f067aa72176fba 0a637dc5a2c898a6 ' +
    '113f9804bef90dae 1b710b35131c471b 28db77f523047d84 32caab7b40c72493 3c9ebe0a15c9bebc ' +
    '431d67c49c100d4c 4cc5d4becb3e42b6 597f299cfc657e2a 5fcb6fab3ad6faec 6c44198c4a475817';
  return hex.split(' ').map(function (h) {
    return [parseInt(h.slice(0, 8), 16) >>> 0, parseInt(h.slice(8), 16) >>> 0];
  });
})();

// hi/lo 32 bit çiftleri; ara dizi üretmeden tek blok sıkıştırma.
var SHA512_IV = [0x6a09e667, 0xf3bcc908, 0xbb67ae85, 0x84caa73b, 0x3c6ef372, 0xfe94f82b, 0xa54ff53a, 0x5f1d36f1,
  0x510e527f, 0xade682d1, 0x9b05688c, 0x2b3e6c1f, 0x1f83d9ab, 0xfb41bd6b, 0x5be0cd19, 0x137e2179];
var SHA512_KF = (function () {
  var out = [];
  SHA512_K.forEach(function (p) { out.push(p[0] | 0, p[1] | 0); });
  return out;
})();
var SHA512_W = new Array(160);
var TWO32 = 4294967296;

function sha512Block(H, m, off) {
  var W = SHA512_W;
  var t, i;
  for (t = 0; t < 16; t += 1) {
    i = off + t * 8;
    W[2 * t] = (m[i] << 24) | (m[i + 1] << 16) | (m[i + 2] << 8) | m[i + 3];
    W[2 * t + 1] = (m[i + 4] << 24) | (m[i + 5] << 16) | (m[i + 6] << 8) | m[i + 7];
  }
  for (t = 16; t < 80; t += 1) {
    var xh = W[2 * (t - 15)], xl = W[2 * (t - 15) + 1];
    var yh = W[2 * (t - 2)], yl = W[2 * (t - 2) + 1];
    var s0h = ((xh >>> 1) | (xl << 31)) ^ ((xh >>> 8) | (xl << 24)) ^ (xh >>> 7);
    var s0l = ((xl >>> 1) | (xh << 31)) ^ ((xl >>> 8) | (xh << 24)) ^ ((xl >>> 7) | (xh << 25));
    var s1h = ((yh >>> 19) | (yl << 13)) ^ ((yl >>> 29) | (yh << 3)) ^ (yh >>> 6);
    var s1l = ((yl >>> 19) | (yh << 13)) ^ ((yh >>> 29) | (yl << 3)) ^ ((yl >>> 6) | (yh << 26));
    var lo = (s0l >>> 0) + (s1l >>> 0) + (W[2 * (t - 16) + 1] >>> 0) + (W[2 * (t - 7) + 1] >>> 0);
    W[2 * t] = (s0h + s1h + W[2 * (t - 16)] + W[2 * (t - 7)] + Math.floor(lo / TWO32)) | 0;
    W[2 * t + 1] = lo | 0;
  }
  var ah = H[0], al = H[1], bh = H[2], bl = H[3], ch = H[4], cl = H[5], dh = H[6], dl = H[7];
  var eh = H[8], el = H[9], fh = H[10], fl = H[11], gh = H[12], gl = H[13], hh = H[14], hl = H[15];
  for (t = 0; t < 80; t += 1) {
    var S1h = ((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23));
    var S1l = ((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23));
    var chh = (eh & fh) ^ (~eh & gh);
    var chl = (el & fl) ^ (~el & gl);
    var t1l = (hl >>> 0) + (S1l >>> 0) + (chl >>> 0) + (SHA512_KF[2 * t + 1] >>> 0) + (W[2 * t + 1] >>> 0);
    var t1h = (hh + S1h + chh + SHA512_KF[2 * t] + W[2 * t] + Math.floor(t1l / TWO32)) | 0;
    t1l = t1l | 0;
    var S0h = ((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25));
    var S0l = ((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25));
    var mjh = (ah & bh) ^ (ah & ch) ^ (bh & ch);
    var mjl = (al & bl) ^ (al & cl) ^ (bl & cl);
    var t2l = (S0l >>> 0) + (mjl >>> 0);
    var t2h = (S0h + mjh + Math.floor(t2l / TWO32)) | 0;
    hh = gh; hl = gl; gh = fh; gl = fl; fh = eh; fl = el;
    var nel = (dl >>> 0) + (t1l >>> 0);
    eh = (dh + t1h + Math.floor(nel / TWO32)) | 0; el = nel | 0;
    dh = ch; dl = cl; ch = bh; cl = bl; bh = ah; bl = al;
    var nal = (t1l >>> 0) + (t2l >>> 0);
    ah = (t1h + t2h + Math.floor(nal / TWO32)) | 0; al = nal | 0;
  }
  var cur = [ah, al, bh, bl, ch, cl, dh, dl, eh, el, fh, fl, gh, gl, hh, hl];
  for (i = 0; i < 16; i += 2) {
    var sl = (H[i + 1] >>> 0) + (cur[i + 1] >>> 0);
    H[i] = (H[i] + cur[i] + Math.floor(sl / TWO32)) | 0;
    H[i + 1] = sl | 0;
  }
}

// state: başlangıç durumu (kopyalanır); prefixLen: o duruma kadar işlenmiş bayt sayısı.
function sha512Run(state, prefixLen, bytes) {
  var H = state.slice();
  var msg = bytes.slice();
  var bitLen = (prefixLen + bytes.length) * 8;
  msg.push(0x80);
  while (msg.length % 128 !== 112) msg.push(0);
  for (var z = 0; z < 8; z += 1) msg.push(0);
  for (var i = 7; i >= 0; i -= 1) msg.push(Math.floor(bitLen / Math.pow(2, 8 * i)) & 255);
  for (var off = 0; off < msg.length; off += 128) sha512Block(H, msg, off);
  return H;
}

function sha512Out(H) {
  var out = [];
  for (var i = 0; i < 16; i += 1) {
    var w = H[i];
    out.push((w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255);
  }
  return out;
}

function sha512(bytes) {
  return sha512Out(sha512Run(SHA512_IV, 0, bytes));
}

// HMAC anahtar blokları bir kez sıkıştırılır (PBKDF2'de tur başına 2 blok).
function hmacSha512Keyed(key) {
  var k = key.length > 128 ? sha512(key) : key.slice();
  while (k.length < 128) k.push(0);
  var ip = [];
  var op = [];
  for (var i = 0; i < 128; i += 1) { ip.push(k[i] ^ 0x36); op.push(k[i] ^ 0x5c); }
  var inner = SHA512_IV.slice();
  var outer = SHA512_IV.slice();
  sha512Block(inner, ip, 0);
  sha512Block(outer, op, 0);
  return function (message) {
    return sha512Out(sha512Run(outer, 128, sha512Out(sha512Run(inner, 128, message))));
  };
}

function hmacSha512(key, message) {
  return hmacSha512Keyed(key)(message);
}

// PBKDF2-HMAC-SHA512.
function pbkdf2Sha512(password, salt, rounds, size) {
  var mac = hmacSha512Keyed(password);
  var out = [];
  for (var block = 1; out.length < size; block += 1) {
    var u = mac(salt.concat([(block >>> 24) & 255, (block >>> 16) & 255, (block >>> 8) & 255, block & 255]));
    var acc = u.slice();
    for (var r = 1; r < rounds; r += 1) {
      u = mac(u);
      for (var j = 0; j < acc.length; j += 1) acc[j] ^= u[j];
    }
    out = out.concat(acc);
  }
  return out.slice(0, size);
}

// --- AES (yalnız çözme; 128/192/256 bit anahtar) ---
var AES_SBOX = [];
var AES_INV = [];
(function () {
  var p = 1;
  var q = 1;
  AES_SBOX[0] = 0x63;
  do {
    p = (p ^ ((p << 1) & 255) ^ (p & 0x80 ? 0x1b : 0)) & 255;
    q ^= q << 1;
    q ^= q << 2;
    q ^= q << 4;
    q &= 255;
    if (q & 0x80) q ^= 0x09;
    var x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4));
    AES_SBOX[p] = (x ^ 0x63) & 255;
  } while (p !== 1);
  for (var i = 0; i < 256; i += 1) AES_INV[AES_SBOX[i]] = i;
})();

function gfMul(a, b) {
  var r = 0;
  for (var i = 0; i < 8; i += 1) {
    if (b & 1) r ^= a;
    var hi = a & 0x80;
    a = (a << 1) & 255;
    if (hi) a ^= 0x1b;
    b >>= 1;
  }
  return r;
}

function aesExpandKey(key) {
  var nk = key.length / 4;
  var nr = nk + 6;
  var w = [];
  for (var i = 0; i < nk; i += 1) w.push([key[4 * i], key[4 * i + 1], key[4 * i + 2], key[4 * i + 3]]);
  var rcon = 1;
  for (i = nk; i < 4 * (nr + 1); i += 1) {
    var t = w[i - 1].slice();
    if (i % nk === 0) {
      t = [AES_SBOX[t[1]] ^ rcon, AES_SBOX[t[2]], AES_SBOX[t[3]], AES_SBOX[t[0]]];
      rcon = gfMul(rcon, 2);
    } else if (nk > 6 && i % nk === 4) {
      t = [AES_SBOX[t[0]], AES_SBOX[t[1]], AES_SBOX[t[2]], AES_SBOX[t[3]]];
    }
    w.push([w[i - nk][0] ^ t[0], w[i - nk][1] ^ t[1], w[i - nk][2] ^ t[2], w[i - nk][3] ^ t[3]]);
  }
  return { w: w, nr: nr };
}

function aesDecryptBlock(ks, block) {
  var s = block.slice();
  var w = ks.w;
  var nr = ks.nr;
  function addRound(r) {
    for (var c = 0; c < 4; c += 1) for (var b = 0; b < 4; b += 1) s[c * 4 + b] ^= w[r * 4 + c][b];
  }
  addRound(nr);
  for (var round = nr - 1; round >= 0; round -= 1) {
    // ters satır kaydırma
    var t = s.slice();
    for (var c = 0; c < 4; c += 1) {
      for (var r = 0; r < 4; r += 1) s[c * 4 + r] = t[((c - r + 4) % 4) * 4 + r];
    }
    for (var i = 0; i < 16; i += 1) s[i] = AES_INV[s[i]];
    addRound(round);
    if (round > 0) {
      for (c = 0; c < 4; c += 1) {
        var a0 = s[c * 4], a1 = s[c * 4 + 1], a2 = s[c * 4 + 2], a3 = s[c * 4 + 3];
        s[c * 4] = gfMul(a0, 14) ^ gfMul(a1, 11) ^ gfMul(a2, 13) ^ gfMul(a3, 9);
        s[c * 4 + 1] = gfMul(a0, 9) ^ gfMul(a1, 14) ^ gfMul(a2, 11) ^ gfMul(a3, 13);
        s[c * 4 + 2] = gfMul(a0, 13) ^ gfMul(a1, 9) ^ gfMul(a2, 14) ^ gfMul(a3, 11);
        s[c * 4 + 3] = gfMul(a0, 11) ^ gfMul(a1, 13) ^ gfMul(a2, 9) ^ gfMul(a3, 14);
      }
    }
  }
  return s;
}

// AES-CBC çözme + PKCS#7 dolgu temizliği.
function aesCbcDecrypt(key, iv, data) {
  var ks = aesExpandKey(key);
  var out = [];
  var prev = iv;
  for (var off = 0; off + 16 <= data.length; off += 16) {
    var block = data.slice(off, off + 16);
    var plain = aesDecryptBlock(ks, block);
    for (var i = 0; i < 16; i += 1) out.push(plain[i] ^ prev[i]);
    prev = block;
  }
  var pad = out[out.length - 1];
  if (pad > 0 && pad <= 16) out = out.slice(0, out.length - pad);
  return out;
}

// CryptoJS uyumlu parola tabanlı AES-256-CBC (EVP_BytesToKey, MD5, tek tur).
function evpDecrypt(cipherB64, password, saltHex, ivHex) {
  var pw = utf8Bytes(password);
  var salt = hexBytes(saltHex);
  var d1 = md5(pw.concat(salt));
  var d2 = md5(d1.concat(pw).concat(salt));
  return utf8Text(aesCbcDecrypt(d1.concat(d2), hexBytes(ivHex), base64Bytes(cipherB64)));
}

// ---- ortak yardımcılar (yeni kaynaklar) ----

// Set-Cookie başlığından "ad=değer; ad2=değer2" üretir.
function cookieHeader(setCookie) {
  if (!setCookie) return '';
  var out = [];
  String(setCookie).split(/,\s*(?=[A-Za-z0-9_\-.]+=)/).forEach(function (p) {
    var kv = p.split(';')[0].trim();
    if (kv && kv.indexOf('=') > 0) out.push(kv);
  });
  return out.join('; ');
}

// JS dizgisi içindeki kaçışları çözer ('…' içinden çıkarılmış metin için).
function jsUnescape(s) {
  return String(s == null ? '' : s)
    .replace(/\\u([0-9a-fA-F]{4})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
    .replace(/\\x([0-9a-fA-F]{2})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
    .replace(/\\\//g, '/')
    .replace(/\\(["'\\])/g, '$1');
}

// text[start] '{' ya da '[' iken dengeli bloğu döndürür (dizgileri atlar).
function sliceBalancedAt(text, start) {
  var open = text.charAt(start);
  var close = open === '[' ? ']' : '}';
  if (open !== '[' && open !== '{') return null;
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
    if (c === open) depth += 1;
    else if (c === close) {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

// "İŞARET … {" ya da "İŞARET … [" sonrasındaki ilk JSON'u ayrıştırır.
function jsonAfter(text, marker, opener) {
  var t = String(text || '');
  var at = t.indexOf(marker);
  if (at === -1) return null;
  var start = t.indexOf(opener || '{', at + marker.length);
  if (start === -1) return null;
  var raw = sliceBalancedAt(t, start);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

// Sonuçlar arasından sorgulara en çok benzeyeni seçer.
function pickBest(items, queries, year, min) {
  var best = null;
  var bestScore = 0;
  (items || []).forEach(function (it) {
    if (!it || !it.url) return;
    var names = [it.title, it.altTitle, it.slugTitle].filter(Boolean);
    queries.forEach(function (q) {
      names.forEach(function (n) {
        var s = titleScore(q, year, n, it.year == null ? null : it.year);
        if (s > bestScore) { bestScore = s; best = it; }
      });
    });
  });
  return bestScore >= (min || 0.6) ? best : null;
}

function yearIn(text) {
  var m = /\b(19\d\d|20\d\d)\b/.exec(String(text || ''));
  return m ? parseInt(m[1], 10) : null;
}

function cleanSiteTitle(t) {
  return stripTags(t)
    .replace(/\s*\((?:19|20)\d\d\)\s*/g, ' ')
    .replace(/\s*(?:türkçe\s+)?(?:dublaj\s+)?(?:altyaz[ıi]l[ıi]\s+)?(?:full\s+)?(?:hd\s+)?(?:film\s+)?izle\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Dean Edwards paketleyicisi; standart kalıp + 62 tabanlı esnek kalıp.
function unpackAny(src) {
  var direct = unpackPacked(src);
  if (direct) return direct;
  var m = /\}\s*\(\s*'([\s\S]*?)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'([\s\S]*?)'\.split\(\s*'\|'\s*\)/.exec(String(src || '')) ||
    /\}\s*\(\s*"([\s\S]*?)"\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*"([\s\S]*?)"\.split\(\s*"\|"\s*\)/.exec(String(src || ''));
  if (!m) return null;
  var code = m[1].replace(/\\'/g, "'").replace(/\\"/g, '"');
  var radix = parseInt(m[2], 10);
  var count = parseInt(m[3], 10);
  var keys = m[4].split('|');
  if (radix < 2 || radix > 62) return null;
  function enc(n) {
    var d = n % radix;
    var ch = d > 35 ? String.fromCharCode(d + 29) : d.toString(36);
    return (n < radix ? '' : enc(Math.floor(n / radix))) + ch;
  }
  while (count--) {
    if (keys[count]) code = code.replace(new RegExp('\\b' + enc(count) + '\\b', 'g'), keys[count]);
  }
  return code;
}

// HLS ana listesini yoklayıp etiketli akış üretir; yoklama başarısızsa yine döner.
async function hlsStream(ctx, url, headers, opts) {
  opts = opts || {};
  var quality = opts.quality || '';
  var langs = {};
  if (opts.probe !== false) {
    try {
      var master = await ctx.http.get(url, { headers: headers, timeoutMs: 10000 });
      if (master && master.status < 400 && /#EXTM3U/.test(master.text)) {
        quality = hlsQuality(master.text) || quality;
        langs = hlsLanguages(master.text);
      }
    } catch (e) { /* etiket süsü */ }
  }
  return [buildStream({
    site: opts.site,
    url: url,
    quality: quality || '1080p',
    audio: [opts.audio, langs.audio].filter(Boolean).join(' · '),
    subs: langs.subs || [],
    headers: headers,
    subtitles: opts.subtitles || [],
    kind: 'hls'
  })];
}

function fileStream(url, headers, opts) {
  opts = opts || {};
  var isHls = /\.m3u8|master\.txt|\/m3u8\//i.test(url) || opts.kind === 'hls';
  return buildStream({
    site: opts.site,
    url: url,
    quality: opts.quality || (/(2160|1440|1080|720|480|360)p/i.exec(url) || [])[0] || (isHls ? '1080p' : '720p'),
    audio: opts.audio,
    headers: headers,
    subtitles: opts.subtitles || [],
    kind: isHls ? 'hls' : 'mp4'
  });
}

function subLangCode(label) {
  var k = normalizeTitle(label);
  if (/\b(en|eng|english|ingilizce)\b/.test(k)) return 'en';
  return 'tr';
}

// ---- vidrame / vidmoxy / be-player / NP_CONFIG ayrıştırıcıları ----

// vidrame: file:(function(d,k){…})([sayılar],"anahtar")
function vidrameXor(nums, key) {
  var o = '';
  for (var i = 0; i < nums.length; i += 1) {
    o += String.fromCharCode(nums[i] ^ key.charCodeAt(i % key.length) ^ ((i * 17 + 13) & 255));
  }
  return o;
}

function vidrameFind(html) {
  var re = /\(\s*\[([\d,\s]+)\]\s*,\s*["']([^"']+)["']\s*\)/g;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var nums = m[1].split(',').map(function (x) { return parseInt(x, 10); }).filter(function (n) { return !isNaN(n); });
    var out = vidrameXor(nums, m[2]);
    if (/^https?:\/\//i.test(out)) return out;
  }
  return null;
}

function vidrameTracks(html) {
  var list = jsonAfter(html, 'configs.tracks', '[') || [];
  var out = [];
  list.forEach(function (t, i) {
    if (!t || !t.fx || !t.fx.d || !t.fx.k) return;
    var u = vidrameXor(t.fx.d, t.fx.k);
    if (!/^https?:/i.test(u)) return;
    out.push({ id: 'vr' + i, url: u, language: t.language === 'eng' ? 'en' : 'tr', name: t.label || 'Altyazı' });
  });
  return out;
}

// vidmoxy: EE.dd("…") → base64 → ters → rot13
function rot13(s) {
  return String(s).replace(/[a-zA-Z]/g, function (c) {
    var b = c <= 'Z' ? 65 : 97;
    return String.fromCharCode((c.charCodeAt(0) - b + 13) % 26 + b);
  });
}

function vidmoxyFind(html) {
  var m = /EE\.dd\s*\(\s*["']([^"']+)["']\s*\)/i.exec(String(html || ''));
  if (!m) return null;
  var out = rot13(base64Latin1(m[1]).split('').reverse().join(''));
  return /^https?:\/\//i.test(out) ? out : null;
}

// bePlayer('parola','{"ct":…,"s":…,"iv":…}') ya da #be-player-config → CryptoJS AES.
// "s" (tuz) yoksa anahtar SHA-256(parola), iv verilmezse sıfır.
function beDecrypt(pass, p) {
  if (!p || !p.ct) return null;
  var plain;
  if (p.s) {
    plain = evpDecrypt(p.ct, pass, p.s, p.iv);
  } else {
    var key = [];
    sha256Words(utf8Bytes(pass)).forEach(function (w) { key.push((w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255); });
    var iv = p.iv ? hexBytes(p.iv) : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    plain = utf8Text(aesCbcDecrypt(key, iv, base64Bytes(p.ct)));
  }
  plain = String(plain || '').trim();
  try {
    var v = JSON.parse(plain);
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return { raw: v }; } }
    return v;
  } catch (e) { return { raw: plain }; }
}

function bePlayerFind(html) {
  var text = String(html || '');
  try {
    var m = /bePlayer\(\s*['"]([^'"]+)['"]\s*,\s*(['"]?)(\{[\s\S]*?\})\2\s*\)/.exec(text);
    if (m) {
      var dec = beDecrypt(m[1], JSON.parse(m[3].replace(/\\"/g, '"')));
      if (dec) return dec;
    }
    var cfgM = /id=["']be-player-config["'][^>]*data-config="([^"]+)"/i.exec(text);
    if (cfgM) {
      var cfg = JSON.parse(decodeEntities(cfgM[1]));
      var st = typeof cfg.settings === 'string' ? JSON.parse(cfg.settings) : cfg.settings;
      if (cfg.videoId && st && st.ct) return beDecrypt(String(cfg.videoId), st);
    }
  } catch (e) { /* çözülemedi */ }
  return null;
}

// Çözülmüş oynatıcı verisinden akış adresi (video_location ya da m3u/list/m3u8/mp4 içeren alan).
function beStreamUrl(be) {
  if (!be) return null;
  if (/^https?:\/\//i.test(String(be.video_location || ''))) return String(be.video_location).trim();
  var text = (be.raw || JSON.stringify(be)).replace(/\\\//g, '/');
  var re = /"(?:video_location|file|src|url)"\s*:\s*"([^"]+)"/g;
  var m;
  while ((m = re.exec(text))) {
    if (/^https?:/i.test(m[1]) && /\/m3u\/|\/list\/|\.m3u8|\.mp4/i.test(m[1])) return m[1];
  }
  var d = /https?:\/\/[^"'\s\\<>)]+(?:\.m3u8|\/m3u\/|\/list\/)[^"'\s\\<>)]*/i.exec(text);
  return d ? d[0] : null;
}

// NP_GATE: nm.php / nsub.php adresleri SHA-256 iş kanıtı ("p=") ister.
function npSign(html, url) {
  var u = String(url || '');
  if ((u.indexOf('/nm.php') === -1 && u.indexOf('/nsub.php') === -1) || /[?&]p=/.test(u)) return u;
  var text = String(html || '');
  var gm = /"gate"\s*:\s*\{\s*"n"\s*:\s*"([^"]+)"(?:\s*,\s*"b"\s*:\s*(\d+))?/.exec(text);
  if (!gm) return u;
  var n = gm[1];
  var bits = parseInt(gm[2], 10) || 12;
  var sep = u.indexOf('?') !== -1 ? '&p=' : '?p=';
  var LIMIT = 1000000;
  var fn = /window\.NP_GATE\s*=\s*function\(\s*(\w+)\s*,\s*(\w+)\s*\)\s*\{([\s\S]*?)\};/.exec(text);
  if (!fn) {
    for (var i = 0; i < LIMIT; i += 1) {
      if ((sha256Words(strBytes(n + ':' + i))[0] >>> (32 - bits)) === 0) return u + sep + i;
    }
    return u;
  }
  var nVar = fn[1];
  var body = fn[3];
  var cm = /var\s+(\w+)\s*=\s*String\.fromCharCode\(([\d,\s]+)\)/.exec(body);
  var nm = /var\s+(\w+)\s*=\s*(?:\w+\.toString\((\d*)\)|String\(\w+\))/.exec(body);
  var im = /\(\s*\w+\(([^)]+)\)\[(\d+)\]\s*(>>>|&)\s*(\d+)\s*\)\s*===?\s*0/.exec(body);
  if (!cm || !nm || !im) return u;
  var saltVar = cm[1];
  var salt = cm[2].split(',').map(function (x) { return String.fromCharCode(parseInt(x.trim(), 10)); }).join('');
  var nonceVar = nm[1];
  var radix = parseInt(nm[2], 10) || 10;
  var parts = im[1].split('+').map(function (s) { return s.trim(); });
  var wordIdx = parseInt(im[2], 10) || 0;
  var op = im[3];
  var rhs = parseInt(im[4], 10) >>> 0;
  for (var k = 0; k < LIMIT; k += 1) {
    var nonce = k.toString(radix);
    var msg = '';
    for (var p = 0; p < parts.length; p += 1) {
      var tok = parts[p];
      if (tok === nVar) msg += n;
      else if (tok === saltVar) msg += salt;
      else if (tok === nonceVar) msg += nonce;
      else msg += tok.replace(/^["']|["']$/g, '');
    }
    var w = sha256Words(strBytes(msg))[wordIdx] >>> 0;
    if ((op === '>>>' ? (w >>> rhs) : ((w & rhs) >>> 0)) === 0) return u + sep + nonce;
  }
  return u;
}

// Oynatıcı sayfasını tanınan biçimlerden biriyle çözer.
async function parseEmbedPage(ctx, url, html, opts) {
  opts = opts || {};
  var site = opts.site;
  var text = String(html || '');
  var clean = text.replace(/\\\//g, '/');
  var origin = urlOrigin(url);
  var baseHref = (/<base\s+href="([^"]+)"/i.exec(text) || [])[1] || '';
  var browser = { 'User-Agent': DEFAULT_UA, 'Referer': url };

  // 1) NP_CONFIG (dizimanya, roketdizi oynatıcıları)
  var np = jsonAfter(text, 'NP_CONFIG', '{');
  if (np && Array.isArray(np.sources)) {
    var npSubs = [];
    (np.subtitles || []).forEach(function (t, i) {
      if (!t) return;
      var raw = /^https?:/i.test(t.url || '') ? t.url : (t.tok ? origin + '/nsub.php?v=' + t.tok : '');
      if (!raw) return;
      npSubs.push({ id: 'np' + i, url: npSign(text, raw), language: subLangCode(t.lang || t.label), name: t.label || t.lang || 'Türkçe' });
    });
    var npOut = [];
    np.sources.forEach(function (s) {
      var u = s && (s.master || s.file);
      if (!u || !/^https?:/i.test(u)) return;
      npOut.push(fileStream(npSign(text, u), { 'User-Agent': DEFAULT_UA, 'Referer': opts.npReferer || origin + '/' },
        { site: site, audio: [opts.audio, s.title].filter(Boolean).join(' · '), subtitles: npSubs.slice(0, 6), quality: opts.quality, kind: 'hls' }));
    });
    if (npOut.length) return npOut;
  }
  var ps = jsonAfter(text, 'PSOURCE_CONFIG', '{');
  if (ps && Array.isArray(ps.parts)) {
    var psOut = [];
    ps.parts.forEach(function (pt) {
      if (pt && /^https?:/i.test(String(pt.url || ''))) {
        psOut.push(fileStream(pt.url, browser, { site: site, audio: [opts.audio, pt.label].filter(Boolean).join(' · ') }));
      }
    });
    if (psOut.length) return psOut;
  }

  // 1b) FirePlayer: FirePlayer("hash") ya da /video/<hash> → POST ?do=getVideo → securedLink
  var fpScan = text.indexOf('p,a,c,k,e,') !== -1 ? (unpackAny(text) || '') + '\n' + text : text;
  var fpM = /FirePlayer\(\s*["']([a-f0-9]{8,})["']/i.exec(fpScan);
  var fpV = /\/video\/([a-f0-9]{16,})(?:[/?#]|$)/i.exec(url);
  if (fpM || (fpV && /getVideo|FirePlayer|player\/index\.php/i.test(fpScan))) {
    var fpHash = fpM ? fpM[1] : fpV[1];
    var fpOrigin = urlOrigin(url);
    var fpPosts = [url.split('?')[0] + '?do=getVideo', fpOrigin + '/player/index.php?data=' + fpHash + '&do=getVideo'];
    for (var fi = 0; fi < fpPosts.length; fi += 1) {
      try {
        var fr = await ctx.http.postForm(fpPosts[fi], { hash: fpHash, r: opts.referer || fpOrigin + '/' }, { headers: { Referer: url, Origin: fpOrigin } });
        var fj = JSON.parse(fr.text);
        var fs = String(fj.securedLink || fj.videoSource || '').replace(/\\\//g, '/');
        if (/^https?:/i.test(fs)) return hlsStream(ctx, fs, { 'User-Agent': DEFAULT_UA, 'Referer': fpOrigin + '/' }, { site: site, audio: opts.audio });
        if (fj.videoSrc && fj.videoSrc !== url && (opts.depth || 0) < 2) {
          return resolveEmbed(ctx, String(fj.videoSrc).replace(/\\\//g, '/'), Object.assign({}, opts, { referer: url, depth: (opts.depth || 0) + 1 }));
        }
      } catch (e) { /* sıradaki uç */ }
    }
  }

  // 2) bePlayer / be-player-config (CryptoJS AES)
  var be = bePlayerFind(text);
  var beUrl = beStreamUrl(be);
  if (beUrl) {
    var beBase = urlOrigin(url);
    var beSubs = [];
    (be.strSubtitles || []).forEach(function (s, i) {
      var f = String((s && s.file) || '').trim();
      if (!f) return;
      beSubs.push({ id: 'be' + i, url: urlJoin(beBase + '/', f), language: subLangCode(s.label), name: s.label || 'Altyazı' });
    });
    return hlsStream(ctx, beUrl, { 'User-Agent': DEFAULT_UA, 'Referer': baseHref || url },
      { site: site, audio: opts.audio, subtitles: beSubs });
  }

  // 3) vidrame XOR
  var vr = vidrameFind(text);
  if (vr) {
    var vrRef = (baseHref ? urlOrigin(baseHref) : origin) + '/';
    var vrHeaders = { 'User-Agent': EXOPLAYER_UA, 'Referer': vrRef };
    if (/\.mp4(\?|$)/i.test(vr)) return [fileStream(vr, vrHeaders, { site: site, audio: opts.audio })];
    return hlsStream(ctx, vr, vrHeaders, { site: site, audio: opts.audio, subtitles: vidrameTracks(text) });
  }

  // 4) vidmoxy
  var vm = vidmoxyFind(text);
  if (vm) {
    var vmSubs = [];
    var tr = jsonAfter(text, 'tracks', '[') || [];
    tr.forEach(function (t, i) {
      if (t && typeof t.file === 'string' && t.file.indexOf('.vtt') !== -1) {
        vmSubs.push({ id: 'vm' + i, url: urlJoin(origin + '/', t.file), language: t.language === 'eng' ? 'en' : 'tr', name: t.label || 'Altyazı' });
      }
    });
    return hlsStream(ctx, vm, { 'User-Agent': EXOPLAYER_UA, 'Referer': origin + '/' }, { site: site, audio: opts.audio, subtitles: vmSubs });
  }

  // 5) WORKER_BASE + VIDEO_ID (doğrudan MP4 işçisi)
  var wBase = /WORKER_BASE\s*=\s*"([^"]+)"/.exec(text);
  var wId = /VIDEO_ID\s*=\s*(\d+)/.exec(text);
  if (wBase && wId) {
    var wb = wBase[1].replace(/\\\//g, '/').replace(/\/+$/, '');
    var wHeaders = { 'User-Agent': DEFAULT_UA, 'Referer': wb + '/' };
    var qs = [];
    try {
      var info = await ctx.http.get(wb + '/v/' + wId[1] + '/info', { headers: { Referer: url } });
      var qm = /"qualities"\s*:\s*\[([^\]]*)\]/.exec(info && info.text || '');
      if (qm) qs = qm[1].split(',').map(function (x) { return parseInt(x, 10); }).filter(Boolean).sort(function (a, b) { return b - a; });
    } catch (e) { /* tek kalite */ }
    if (!qs.length) return [fileStream(wb + '/v/' + wId[1], wHeaders, { site: site, audio: opts.audio, kind: 'mp4' })];
    return qs.map(function (q) {
      return fileStream(wb + '/v/' + wId[1] + '?q=' + q, wHeaders, { site: site, audio: opts.audio, quality: q + 'p', kind: 'mp4' });
    });
  }

  // 6) paketlenmiş JS içindeki file:/sources
  var unpacked = text.indexOf('p,a,c,k,e,') !== -1 ? unpackAny(text) : null;
  var scan = (unpacked ? unpacked.replace(/\\\//g, '/') + '\n' : '') + clean;
  var fileM = /["']?file["']?\s*:\s*["'](https?:\/\/[^"']+\.(?:m3u8|mp4)[^"']*)["']/i.exec(scan);
  var ld = /"contentUrl"\s*:\s*"(https?:\/\/[^"]+)"/i.exec(clean);
  var direct = fileM ? fileM[1] : (ld && /\.(m3u8|mp4)|master\.txt/i.test(ld[1]) ? ld[1] : null);
  if (!direct) {
    var dm = /(https?:\/\/[^"'\s<>\\]+?\.(?:m3u8|mp4)(?:\?[^"'\s<>\\]*)?)/i.exec(scan);
    if (dm && dm[1].indexOf('cloudflare.com/static/') === -1) direct = dm[1];
  }
  if (direct) {
    var dHeaders = { 'User-Agent': DEFAULT_UA, 'Referer': origin + '/' };
    if (/\.mp4(\?|$)/i.test(direct)) return [fileStream(direct, dHeaders, { site: site, audio: opts.audio })];
    return hlsStream(ctx, direct, dHeaders, { site: site, audio: opts.audio });
  }

  // 7) iç içe iframe (en fazla bir kat daha)
  if ((opts.depth || 0) < 1) {
    var ifr = /<iframe[^>]+(?:data-src|src)=["'](https?:\/\/[^"']+)["']/i.exec(text);
    if (ifr && ifr[1].indexOf('about:blank') === -1 && !/youtube|youtu\.be/i.test(ifr[1])) {
      return resolveEmbed(ctx, decodeEntities(ifr[1]), Object.assign({}, opts, { referer: url, depth: (opts.depth || 0) + 1 }));
    }
  }
  return [];
}

// ---- tanınmış barındırıcılar ----

async function resolveOkru(ctx, url, opts) {
  var id = /(?:videoembed|video)\/(\d+)/.exec(url);
  if (!id) return [];
  var res = await ctx.http.postForm('https://ok.ru/dk?cmd=videoPlayerMetadata&mid=' + id[1], {}, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13)', Referer: 'https://ok.ru/' }
  });
  if (!res || res.status >= 400) return [];
  var data;
  try { data = JSON.parse(res.text); } catch (e) { return []; }
  var qmap = { lowest: '240p', low: '360p', sd: '480p', hd: '720p', full: '1080p', quad: '1440p', ultra: '2160p' };
  var headers = { 'User-Agent': DEFAULT_UA, 'Referer': 'https://ok.ru/' };
  var out = [];
  (data.videos || []).forEach(function (v) {
    if (!v || v.disallowed || /^mobile$/i.test(v.name || '')) return;
    var u = String(v.url || '').replace(/\\\//g, '/');
    if (!/^http/.test(u)) return;
    out.push(fileStream(u, headers, { site: opts.site, audio: opts.audio, quality: qmap[String(v.name || '').toLowerCase()] || '', kind: 'mp4' }));
  });
  if (out.length) return out;
  var hls = String(data.hlsManifestUrl || data.ondemandHls || '').replace(/\\\//g, '/');
  return /^http/.test(hls) ? hlsStream(ctx, hls, headers, { site: opts.site, audio: opts.audio }) : [];
}

async function resolveVidmoly(ctx, url, opts) {
  var target = url.replace(/\/\/(?:www\.)?vidmoly\.[a-z]+\//i, '//vidmoly.biz/')
    .replace(/\/dl\/([a-zA-Z0-9_-]+).*$/, '/embed-$1.html');
  var vh = { 'Sec-Fetch-Dest': 'iframe' };
  if (opts.referer) vh.Referer = opts.referer;
  var res = await ctx.http.get(target, { headers: vh });
  if (!res || res.status >= 400) return [];
  var text = res.text;
  var unpacked = text.indexOf('p,a,c,k,e,') !== -1 ? unpackAny(text) || '' : '';
  var m = /file\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i.exec(unpacked + '\n' + text);
  if (!m) return [];
  return hlsStream(ctx, m[1].replace(/\\\//g, '/'), { 'User-Agent': DEFAULT_UA, 'Referer': urlOrigin(target) + '/' },
    { site: opts.site, audio: opts.audio });
}

async function resolveSibnet(ctx, url, opts) {
  var vid = /videoid=(\d+)/i.exec(url);
  var target = vid ? 'https://video.sibnet.ru/shell.php?videoid=' + vid[1] : url;
  var res = await ctx.http.get(target, { headers: { Referer: opts.referer || 'https://video.sibnet.ru/' } });
  if (!res || res.status >= 400) return [];
  var m = /player\.src\(\[\s*\{\s*src\s*:\s*["']([^"']+)["']/i.exec(res.text);
  if (!m) return [];
  return [fileStream(urlJoin('https://video.sibnet.ru/', m[1]), { 'User-Agent': DEFAULT_UA, 'Referer': 'https://video.sibnet.ru/' },
    { site: opts.site, audio: opts.audio, quality: '720p', kind: 'mp4' })];
}

async function resolveMailru(ctx, url, opts) {
  var vm = /\/embed\/(\d+)/.exec(url) || /meta\/(\d+)/.exec(url);
  if (!vm) return [];
  var res = await ctx.http.get('https://my.mail.ru/+/video/meta/' + vm[1], { headers: { Referer: url } });
  if (!res || res.status >= 400) return [];
  var data;
  try { data = JSON.parse(res.text); } catch (e) { return []; }
  var cookie = cookieHeader(res.setCookie);
  var headers = { 'User-Agent': DEFAULT_UA, 'Referer': url };
  if (cookie) headers.Cookie = cookie;
  return (data.videos || []).filter(function (v) { return v && v.url; }).map(function (v) {
    var u = String(v.url);
    if (u.indexOf('//') === 0) u = 'https:' + u;
    return fileStream(u, headers, { site: opts.site, audio: opts.audio, quality: v.key || '', kind: 'mp4' });
  });
}

// Gömme adresini barındırıcısına göre çözer.
async function resolveEmbed(ctx, rawUrl, opts) {
  opts = opts || {};
  var url = decodeEntities(String(rawUrl || '').trim());
  if (url.indexOf('//') === 0) url = 'https:' + url;
  if (!/^https?:\/\//i.test(url) || /youtube\.com|youtu\.be|about:blank/i.test(url)) return [];
  try {
    if (/ok\.ru|odnoklassniki/i.test(url)) return await resolveOkru(ctx, url, opts);
    if (/vidmoly\./i.test(url)) return await resolveVidmoly(ctx, url, opts);
    if (/sibnet\.ru/i.test(url)) return await resolveSibnet(ctx, url, opts);
    if (/mail\.ru/i.test(url)) return await resolveMailru(ctx, url, opts);
    if (/setplay\.|fastplay\./i.test(url)) {
      var sp = await resolvePlayer(ctx, url, opts.referer, opts.site);
      if (opts.audio) sp.forEach(function (s) { s.title = opts.audio + ' · ' + s.title; });
      return sp;
    }
    if (/\.m3u8(\?|#|$)|\/master\.txt/i.test(url)) {
      return await hlsStream(ctx, url, { 'User-Agent': DEFAULT_UA, 'Referer': opts.referer || urlOrigin(url) + '/' }, opts);
    }
    if (/\.mp4(\?|#|$)/i.test(url)) {
      return [fileStream(url, { 'User-Agent': DEFAULT_UA, 'Referer': opts.referer || urlOrigin(url) + '/' }, opts)];
    }
    var res = await ctx.http.get(url, { headers: hfcHeaders(opts.referer) });
    if (!res || res.status >= 400 || looksBlocked(res.text)) return [];
    return await parseEmbedPage(ctx, res.finalUrl || url, res.text, opts);
  } catch (e) {
    console.log('[turkce] gömme ' + url + ': ' + (e && e.message ? e.message : e));
    return [];
  }
}

// Gömme listesini sırayla dener; ilk `limit` taneden toplananları döndürür.
async function resolveEmbeds(ctx, list, opts, limit) {
  var seen = {};
  var urls = [];
  (list || []).forEach(function (u) {
    var v = typeof u === 'string' ? { url: u } : u;
    if (!v || !v.url || seen[v.url]) return;
    seen[v.url] = true;
    urls.push(v);
  });
  var picked = urls.slice(0, limit || 4);
  var settled = await Promise.allSettled(picked.map(function (v) {
    return resolveEmbed(ctx, v.url, Object.assign({}, opts, v.audio ? { audio: v.audio } : {}));
  }));
  var out = [];
  settled.forEach(function (r) { if (r.status === 'fulfilled' && Array.isArray(r.value)) out = out.concat(r.value); });
  return dedupeStreams(out);
}

// Sayfadaki iframe ve data-* oynatıcı adresleri.
function pageEmbeds(html, pageUrl) {
  var out = [];
  var re = /<iframe\b[^>]*>/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var tag = m[0];
    var src = /(?:data-litespeed-src|data-lazy-src|data-src|src)=["']([^"']+)["']/i.exec(tag);
    if (src) out.push(urlJoin(pageUrl, decodeEntities(src[1])));
  }
  var kod = /(?:ilkpartkod|partkod|iframeKod)\s*=\s*'([A-Za-z0-9+/=]{16,})'/.exec(String(html || ''));
  if (kod) {
    var dec = base64Latin1(kod[1]);
    var ks = /src=["']([^"']+)["']/i.exec(dec);
    if (ks) out.push(urlJoin(pageUrl, ks[1]));
  }
  var re2 = /data-(?:video_url|video-url|video|url)=["'](https?:\/\/[^"']+|\/\/[^"']+)["']/gi;
  while ((m = re2.exec(String(html || '')))) out.push(urlJoin(pageUrl, decodeEntities(m[1])));
  return out.filter(function (u) {
    return /^https?:/i.test(u) &&
      !/youtube\.com|youtu\.be|about:blank|\.(?:jpe?g|png|webp|gif|svg)(\?|$)/i.test(u) &&
      !/facebook\.com|twitter\.com|\/\/x\.com|whatsapp|t\.me\/|telegram\.|pinterest\.|reddit\.com|instagram\.com/i.test(u);
  });
}

// ---- liderfilmizle (film + dizi) ----
// /api/search.php?q= (JSON) → /<slug> veya /dizi/<slug>/sezon-S/bolum-E →
// window._vs (base64 JSON kaynak listesi) → /vod/ oynatıcısı ya da iç iframe + /dl? JSON.

async function lfSearch(ctx, q, isTv) {
  var res = await ctx.http.get(ctx.base + '/api/search.php?q=' + encodeURIComponent(q), {
    headers: { Accept: 'application/json, text/plain, */*', Referer: ctx.base + '/' }
  });
  if (!res || res.status >= 400) return [];
  var data;
  try { data = JSON.parse(res.text); } catch (e) { return []; }
  var list = data && Array.isArray(data.results) ? data.results : [];
  return list.filter(function (r) {
    return r && r.slug && (isTv ? r.type === 'series' : r.type !== 'series');
  }).map(function (r) {
    return { url: r.slug, title: r.title, altTitle: r.original_title, year: r.year ? parseInt(r.year, 10) : null };
  });
}

function lfSources(html) {
  var m = /window\._vs\s*=\s*['"]([^'"]+)['"]/.exec(String(html || ''));
  if (!m) return [];
  try {
    var list = JSON.parse(utf8Text(base64Bytes(m[1])));
    return Array.isArray(list) ? list : [];
  } catch (e) { return []; }
}

async function lfResolveSource(ctx, src, pageUrl) {
  var raw = String((src && src.url) || '');
  if (!raw || src.id === 'trailer' || /youtube\.com|youtu\.be/i.test(raw)) return [];
  var url = urlJoin(pageUrl, raw);
  var audio = src.label || src.name || src.title || '';
  var res = await ctx.http.get(url, { headers: hfcHeaders(pageUrl) });
  if (!res || res.status >= 400) return [];
  if (url.indexOf('/vod/') !== -1) {
    var f = /file\s*:\s*["'](\/player\/stream\.php\?url=[^"']+)["']/i.exec(res.text) ||
      /sources\s*:\s*\[\s*\{\s*file\s*:\s*["']([^"']+)["']/i.exec(res.text);
    if (!f) return [];
    var stream = urlJoin(url, f[1].replace(/\\/g, ''));
    var subs = [];
    var tre = /file\s*:\s*["']([^"']+\.vtt[^"']*)["']\s*,\s*label\s*:\s*["']([^"']+)["']/gi;
    var tm;
    while ((tm = tre.exec(res.text))) {
      subs.push({ id: 'lf' + subs.length, url: urlJoin(url, tm[1].replace(/\\/g, '')), language: subLangCode(tm[2]), name: tm[2] });
    }
    return [fileStream(stream, { 'User-Agent': DEFAULT_UA, 'Referer': url }, { site: 'LiderFilm', audio: audio, subtitles: subs, kind: 'hls' })];
  }
  var ifr = /<iframe[^>]+src=["']([^"']+)["']/i.exec(res.text);
  if (!ifr) return parseEmbedPage(ctx, url, res.text, { site: 'LiderFilm', audio: audio });
  var inner = urlJoin(url, decodeEntities(ifr[1]));
  var ir = await ctx.http.get(inner, { headers: hfcHeaders(url) });
  if (!ir || ir.status >= 400) return [];
  var dl = /fetch\(\s*['"](\/dl\?[^'"]+)['"]/.exec(ir.text);
  if (!dl) return parseEmbedPage(ctx, inner, ir.text, { site: 'LiderFilm', audio: audio });
  var origin = urlOrigin(inner);
  var dr = await ctx.http.get(urlJoin(inner, decodeEntities(dl[1])), { headers: { Referer: inner, Origin: origin } });
  if (!dr || dr.status >= 400) return [];
  var data;
  try { data = JSON.parse(dr.text); } catch (e) { return []; }
  if (!data || !data.url) return [];
  return [fileStream(String(data.url), { 'User-Agent': DEFAULT_UA, 'Referer': origin + '/' }, { site: 'LiderFilm', audio: audio, kind: /\.mp4(\?|$)/i.test(data.url) ? 'mp4' : 'hls' })];
}

var liderfilmizle = {
  id: 'liderfilmizle',
  name: 'LiderFilm',
  types: ['movie', 'tv'],
  search: lfSearch,
  sources: lfSources,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'liderfilmizle');
    var details = req.details || {};
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        hit = pickBest(await lfSearch(ctx, queries[q], isTv), queries, details.year, 0.6);
      }
      if (!hit) continue;
      var slug = String(hit.url).replace(/^\/+|\/+$/g, '');
      var page = isTv
        ? ctx.base + '/dizi/' + slug + '/sezon-' + parseInt(req.season, 10) + '/bolum-' + parseInt(req.episode, 10)
        : ctx.base + '/' + slug;
      var res = await ctx.http.get(page, { headers: hfcHeaders(ctx.base + '/') });
      if (!res || res.status >= 400) continue;
      var list = lfSources(res.text).slice(0, 5);
      var settled = await Promise.allSettled(list.map(function (s) { return lfResolveSource(ctx, s, page); }));
      var out = [];
      settled.forEach(function (r) { if (r.status === 'fulfilled') out = out.concat(r.value || []); });
      if (out.length) return dedupeStreams(out);
    }
    return [];
  }
};

ADAPTERS.push(liderfilmizle);

// ---- hdfilmdiziizle (film + dizi) ----
// /wp-json/wp/v2/search → sayfa → .playhd-btn[data-source] → admin-ajax get_source_url
// (sabit anahtarlı AES-256-CBC) → gömme adresi (vidmoly, ok.ru, be-player, vidrame, MP4 işçisi…).

var HDDI_KEY = strBytes('0123456789abcdef0123456789abcdef');
var HDDI_IV = strBytes('abcdef9876543210');
var HDDI_PRIO = { web_vidmoly_url: 0, web_vidmoly_altyazili_url: 1, web_okru_url: 2, web_okru_altyazili_url: 3, ufilm_url: 4, web_dzen_url: 5, vidrame_url: 7 };

function hddiDecrypt(value) {
  var c = base64Bytes(String(value || '').replace(/^"|"$/g, ''));
  if (c.length < 16) return '';
  return utf8Text(aesCbcDecrypt(HDDI_KEY, HDDI_IV, c)).trim();
}

async function hddiSearch(ctx, q, isTv) {
  var query = String(q).replace(/^(?:the|a|an)\s+/i, '');
  var res = await ctx.http.get(ctx.base + '/wp-json/wp/v2/search?search=' + encodeURIComponent(query) + '&per_page=20', {
    headers: { Accept: 'application/json', Referer: ctx.base + '/', Origin: ctx.base }
  });
  if (!res || res.status >= 400) return [];
  var arr;
  try { arr = JSON.parse(res.text); } catch (e) { return []; }
  if (!Array.isArray(arr)) return [];
  var out = [];
  arr.forEach(function (it) {
    var url = absUrl(it && it.url, ctx.base);
    var p = urlParts(url);
    if (!p) return;
    var path = p.pathname;
    var series = path.indexOf('/dizi/') === 0 || path.indexOf('/seri/') !== -1;
    if (path.indexOf('/dizi/') !== 0 && path.indexOf('/film/') !== 0 && path.indexOf('/film_series/') !== 0) return;
    if (series !== isTv) return;
    var t = cleanSiteTitle(it.title);
    if (t) out.push({ url: url, title: t, year: yearIn(it.title) });
  });
  return out;
}

function hddiEpisode(html, showUrl, season, episode) {
  var sp = urlParts(showUrl);
  var showPath = sp ? sp.pathname.replace(/\/+$/, '') : '';
  var slug = showPath.split('/').pop().replace(/-(?:film-)?izle$/, '');
  var re = /href="([^"]*(?:bolum|episode)[^"]*)"/gi;
  var m;
  var fallback = null;
  while ((m = re.exec(String(html || '')))) {
    var eu = absUrl(decodeEntities(m[1]), urlOrigin(showUrl));
    var ep = urlParts(eu);
    var epPath = ep ? ep.pathname : '';
    if (showPath && epPath.indexOf(showPath) !== 0 && (!slug || epPath.indexOf(slug) === -1)) continue;
    var sm = /(?:sezon|season)[-_/]?(\d+).*?(?:bolum|episode)[-_/]?(\d+)/i.exec(epPath) ||
      /(\d+)[-_]sezon[-_/](\d+)[-_]bolum/i.exec(epPath);
    if (sm) {
      if (parseInt(sm[1], 10) === season && parseInt(sm[2], 10) === episode) return eu;
      continue;
    }
    var em = parseInt((/(?:bolum|episode)[-_/]?(\d+)/i.exec(epPath) || /(\d+)[-_]bolum/i.exec(epPath) || [])[1] || '0', 10);
    if (season === 1 && em === episode && !fallback) fallback = eu;
  }
  return fallback;
}

function hddiButtons(html) {
  var out = [];
  var seen = {};
  var re = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var attrs = m[1];
    if (!/class="[^"]*playhd-btn/.test(attrs)) continue;
    var src = /data-source="([^"]+)"/.exec(attrs);
    if (!src || src[1] === 'fragman_url' || seen[src[1]]) continue;
    seen[src[1]] = true;
    var label = stripTags(m[2]) || src[1].replace(/_url$/, '');
    if (src[1] === 'ufilm_url' && /^uhd$/i.test(label)) label = 'UFilm';
    out.push({ src: src[1], label: label });
  }
  out.sort(function (a, b) {
    var pa = Object.prototype.hasOwnProperty.call(HDDI_PRIO, a.src) ? HDDI_PRIO[a.src] : 6;
    var pb = Object.prototype.hasOwnProperty.call(HDDI_PRIO, b.src) ? HDDI_PRIO[b.src] : 6;
    return pa - pb;
  });
  return out;
}

async function hddiResolve(ctx, playUrl) {
  var page = await ctx.http.get(playUrl, { headers: hfcHeaders(ctx.base + '/') });
  if (!page || page.status >= 400 || looksBlocked(page.text)) return [];
  var postId = (/postid-(\d+)/.exec(page.text) || /data-id="(\d+)"/.exec(page.text) || [])[1];
  var buttons = hddiButtons(page.text);
  if (!postId || !buttons.length) return [];
  var settled = await Promise.allSettled(buttons.slice(0, 3).map(async function (btn) {
    var ajax = await ctx.http.postForm(ctx.base + '/wp-admin/admin-ajax.php', {
      action: 'get_source_url', post_id: postId, source: btn.src
    }, { headers: { Referer: playUrl, Origin: ctx.base } });
    if (!ajax || ajax.status >= 400) return [];
    var enc = String(ajax.text || '').trim();
    if (!enc || enc === '0' || enc === 'error') return [];
    var target = urlJoin(playUrl, hddiDecrypt(enc));
    if (!/^https?:/i.test(target)) return [];
    return resolveEmbed(ctx, target, { referer: playUrl, site: 'HDFilmDiziIzle', audio: btn.label });
  }));
  var out = [];
  settled.forEach(function (r) { if (r.status === 'fulfilled') out = out.concat(r.value || []); });
  return dedupeStreams(out);
}

var hdfilmdiziizle = {
  id: 'hdfilmdiziizle',
  name: 'HDFilmDiziIzle',
  types: ['movie', 'tv'],
  search: hddiSearch,
  decrypt: hddiDecrypt,
  buttons: hddiButtons,
  episode: hddiEpisode,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'hdfilmdiziizle');
    var details = req.details || {};
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        hit = pickBest(await hddiSearch(ctx, queries[q], isTv), queries, details.year, 0.6);
      }
      if (!hit) continue;
      var target = hit.url;
      if (isTv) {
        var show = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
        if (!show || show.status >= 400) continue;
        target = hddiEpisode(show.text, hit.url, parseInt(req.season, 10), parseInt(req.episode, 10));
        if (!target) continue;
      }
      var streams = await hddiResolve(ctx, target);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(hdfilmdiziizle);

// ---- dizipod (dizi + film) ----
// admin-ajax dp_live_search → bölüm/film sayfası data-post-id →
// admin-ajax get_episode_player → player.dizipod.com (paketli JS, sources[]).

async function dpSearch(ctx, q, isTv) {
  var out = [];
  try {
    var res = await ctx.http.postForm(ctx.base + '/wp/wp-admin/admin-ajax.php', { action: 'dp_live_search', q: q }, {
      headers: { Referer: ctx.base + '/' }
    });
    var data = JSON.parse(res.text);
    var list = data && data.success && data.data ? (isTv ? data.data.series : data.data.films) : [];
    (list || []).forEach(function (it) {
      if (it && it.url) out.push({ url: it.url, title: stripTags(it.title), year: yearIn(it.year || it.title) });
    });
  } catch (e) { /* yedek arama */ }
  if (out.length) return out;
  var page = await ctx.http.get(ctx.base + '/?s=' + encodeURIComponent(q), { headers: hfcHeaders(ctx.base + '/') });
  if (!page || page.status >= 400) return [];
  var re = new RegExp('href="((?:https?://[^/"]+)?/' + (isTv ? 'diziler' : 'film') + '/[^"]+)"[^>]*>[\\s\\S]*?<div class="title">([^<]+)</div>', 'g');
  var m;
  while ((m = re.exec(page.text))) out.push({ url: absUrl(m[1], ctx.base), title: decodeEntities(m[2]).trim() });
  return out;
}

function dpPostId(html) {
  var m = /data-post-id="(\d+)"/.exec(String(html || ''));
  return m ? m[1] : null;
}

async function dpEpisodePostId(ctx, showUrl, season, episode) {
  var slug = (/\/(?:diziler|dizi)\/([^/?#]+)/.exec(showUrl) || [])[1];
  if (!slug) return null;
  var direct = await ctx.http.get(ctx.base + '/' + slug + '-' + season + '-sezon-' + episode + '-bolum/', { headers: hfcHeaders(showUrl) });
  if (direct && direct.status < 400) {
    var id = dpPostId(direct.text);
    if (id) return { id: id, url: direct.finalUrl };
  }
  var pages = [ctx.base + '/dizi/' + slug + '/' + slug + '-' + season + '-sezon/', showUrl];
  var re = new RegExp('href="([^"]+-' + season + '-sezon-' + episode + '-bolum/?)"', 'i');
  for (var i = 0; i < pages.length; i += 1) {
    var p = await ctx.http.get(pages[i], { headers: hfcHeaders(ctx.base + '/') });
    if (!p || p.status >= 400) continue;
    var m = re.exec(p.text);
    if (!m) continue;
    var epUrl = absUrl(m[1], ctx.base);
    var ep = await ctx.http.get(epUrl, { headers: hfcHeaders(pages[i]) });
    if (ep && ep.status < 400 && dpPostId(ep.text)) return { id: dpPostId(ep.text), url: epUrl };
  }
  return null;
}

function dpSources(text) {
  var out = [];
  var re = /["']?file["']?\s*:\s*["']([^"']+\.m3u8[^"']*)["'](?:\s*,\s*["']?label["']?\s*:\s*["']([^"']+)["'])?/gi;
  var m;
  while ((m = re.exec(String(text || '')))) out.push({ file: m[1].replace(/\\/g, ''), label: m[2] || '' });
  return out;
}

async function dpResolve(ctx, postId, referer) {
  var ajax = await ctx.http.get(ctx.base + '/wp/wp-admin/admin-ajax.php?action=get_episode_player&post_id=' + postId, {
    headers: { Referer: referer, 'X-Requested-With': 'XMLHttpRequest' }
  });
  if (!ajax || ajax.status >= 400) return [];
  var data;
  try { data = JSON.parse(ajax.text); } catch (e) { return []; }
  if (!data || !data.success || !data.data) return [];
  var src = /src=\\?"([^"\\]+)\\?"/.exec(String(data.data)) || /src='([^']+)'/.exec(String(data.data));
  if (!src) return [];
  var playerBase = (sourceList(ctx.config, 'dizipod', 'player')[0] || 'https://player.dizipod.com').replace(/\/+$/, '');
  var embed = /^https?:/i.test(src[1]) ? src[1] : urlJoin(playerBase + '/', src[1]);
  var emb = await ctx.http.get(embed, { headers: hfcHeaders(ctx.base + '/') });
  if (!emb || emb.status >= 400) return [];
  var unpacked = unpackAny(emb.text) || '';
  var list = dpSources(unpacked);
  if (!list.length) list = dpSources(emb.text.replace(/\\\//g, '/'));
  if (!list.length) return parseEmbedPage(ctx, embed, emb.text, { site: 'DiziPod' });
  var headers = { 'User-Agent': DEFAULT_UA, 'Referer': urlOrigin(embed) + '/' };
  return dedupeStreams(list.map(function (s) {
    return fileStream(s.file, headers, { site: 'DiziPod', quality: /\d{3,4}p/i.test(s.label) ? s.label : '', audio: 'TR Altyazı', kind: 'hls' });
  }));
}

var dizipod = {
  id: 'dizipod',
  name: 'DiziPod',
  types: ['movie', 'tv'],
  search: dpSearch,
  sources: dpSources,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'dizipod');
    var details = req.details || {};
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        hit = pickBest(await dpSearch(ctx, queries[q], isTv), queries, details.year, 0.6);
      }
      if (!hit) continue;
      var post;
      if (isTv) {
        post = await dpEpisodePostId(ctx, hit.url, parseInt(req.season, 10), parseInt(req.episode, 10));
      } else {
        var film = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
        post = film && film.status < 400 && dpPostId(film.text) ? { id: dpPostId(film.text), url: hit.url } : null;
      }
      if (!post) continue;
      var streams = await dpResolve(ctx, post.id, post.url);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(dizipod);

// ---- "bx" altyapısı: sinemaizle, filmizletv, dizifilmnow (film + dizi) ----
// arama → sayfa (çerez + csrf) → x-data="bx(JSON.parse('[…]'))" öğeleri →
// POST /px {i,s} → gömme adresi (çoğunlukla vidmixi bePlayer, CryptoJS AES).

function smzParse(html, base, isTv) {
  var out = [];
  var seen = {};
  var re = /<a\b[^>]*href="((?:https?:\/\/[^/"]+)?\/(film|dizi)\/[^"/?#]+)\/?"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    if ((m[2] === 'dizi') !== isTv) continue;
    var url = absUrl(m[1], base);
    if (seen[url]) continue;
    var raw = (/class="ad"[^>]*>([^<]+)</i.exec(m[3]) || /alt="([^"]+)"/i.exec(m[3]) || /title="([^"]+)"/i.exec(m[0]) || [])[1];
    if (!raw) continue;
    seen[url] = true;
    out.push({ url: url, title: cleanSiteTitle(decodeEntities(raw)), year: yearIn(raw) });
  }
  return out;
}

// /arama/oneri JSON yanıtı: dizi ya da {films, series, results, data} grupları.
function bxParseJson(text, base, isTv) {
  var data;
  try { data = JSON.parse(text); } catch (e) { return null; }
  var list = [];
  if (Array.isArray(data)) list = data;
  else if (data && typeof data === 'object') {
    ['films', 'series', 'results', 'data', 'items'].forEach(function (k) { if (Array.isArray(data[k])) list = list.concat(data[k]); });
  }
  var out = [];
  list.forEach(function (o) {
    if (!o || !o.url || !o.title) return;
    var url = absUrl(String(o.url), base);
    if ((url.indexOf('/dizi/') !== -1) !== isTv) return;
    out.push({ url: url, title: cleanSiteTitle(o.title), year: yearIn(o.year || o.title) });
  });
  return out;
}

function smzItems(html) {
  var m = /x-data="bx\(JSON\.parse\('([\s\S]*?)'\)\)"/.exec(String(html || ''));
  if (!m) return [];
  try {
    var list = JSON.parse(jsUnescape(decodeEntities(m[1])));
    return Array.isArray(list) ? list : [];
  } catch (e) { return []; }
}

function bxEpisodeLink(html, season, episode) {
  var re = /href="([^"]*\/sezon-(\d+)\/bolum-(\d+))\/?"/g;
  var m;
  while ((m = re.exec(String(html || '')))) {
    if (parseInt(m[2], 10) === season && parseInt(m[3], 10) === episode) return m[1];
  }
  return null;
}

async function bxResolveItem(ctx, item, st, site) {
  var headers = { Accept: 'application/json', Referer: st.watchUrl, Origin: ctx.base };
  if (st.token) headers['X-CSRF-TOKEN'] = st.token;
  if (st.cookies) headers.Cookie = st.cookies;
  var res = await ctx.http.postForm(ctx.base + '/px', { i: item.i, s: item.s }, { headers: headers });
  if (!res || res.status >= 400) return [];
  var data;
  try { data = JSON.parse(res.text); } catch (e) { return []; }
  var embed = String((data && data.u) || '').replace(/\\\//g, '/').replace(/\\u0026/g, '&').trim();
  if (!/^https?:\/\//i.test(embed)) return [];
  return resolveEmbed(ctx, embed, { referer: ctx.base + '/', site: site });
}

function makeBxAdapter(conf) {
  return {
    id: conf.id,
    name: conf.name,
    types: ['movie', 'tv'],
    parse: smzParse,
    parseJson: bxParseJson,
    items: smzItems,

    async run(ctx, req) {
      var bases = candidates(ctx.config, conf.id);
      var details = req.details || {};
      var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
      var queries = queryVariants(details);
      var se = parseInt(req.season, 10);
      var ep = parseInt(req.episode, 10);
      for (var b = 0; b < bases.length; b += 1) {
        ctx.base = bases[b].replace(/\/+$/, '');
        var hit = null;
        for (var q = 0; q < queries.length && !hit; q += 1) {
          for (var sp = 0; sp < conf.searchPaths.length && !hit; sp += 1) {
            var path = conf.searchPaths[sp];
            var json = /oneri/.test(path);
            var s = await ctx.http.get(ctx.base + path + encodeURIComponent(queries[q]), {
              headers: json ? { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', Referer: ctx.base + '/' } : hfcHeaders(ctx.base + '/')
            });
            if (!s || s.status >= 400) continue;
            var items = (json ? bxParseJson(s.text, ctx.base, isTv) : null) || smzParse(s.text, ctx.base, isTv);
            hit = pickBest(items, queries, details.year, 0.6);
          }
        }
        if (!hit) continue;
        var detail = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
        if (!detail || detail.status >= 400) continue;
        var st = { watchUrl: hit.url, token: '', cookies: cookieHeader(detail.setCookie) };
        var html = detail.text;
        if (isTv) {
          var link = bxEpisodeLink(detail.text, se, ep);
          if (!link) {
            var seasonPage = await ctx.http.get(hit.url.replace(/\/+$/, '') + '/sezon-' + se, { headers: hfcHeaders(hit.url) });
            if (seasonPage && seasonPage.status < 400) link = bxEpisodeLink(seasonPage.text, se, ep);
          }
          if (!link) continue;
          st.watchUrl = absUrl(link, ctx.base);
          var epRes = await ctx.http.get(st.watchUrl, { headers: Object.assign(hfcHeaders(hit.url), st.cookies ? { Cookie: st.cookies } : {}) });
          if (!epRes || epRes.status >= 400) continue;
          st.cookies = cookieHeader(epRes.setCookie) || st.cookies;
          html = epRes.text;
        }
        st.token = (/name="csrf-token"[^>]*content="([^"]+)"/i.exec(html) || [])[1] || '';
        var list = smzItems(html).slice(0, 3);
        var out = [];
        for (var i = 0; i < list.length; i += 1) {
          try { out = out.concat(await bxResolveItem(ctx, list[i], st, conf.name)); } catch (e) { /* sonraki */ }
        }
        if (out.length) return dedupeStreams(out);
      }
      return [];
    }
  };
}

var sinemaizle = makeBxAdapter({ id: 'sinemaizle', name: 'SinemaIzle', searchPaths: ['/arama?q='] });
var filmizletv = makeBxAdapter({ id: 'filmizletv', name: 'FilmizleTV', searchPaths: ['/arama/oneri?q=', '/arama?q='] });
var dizifilmnow = makeBxAdapter({ id: 'dizifilmnow', name: 'DiziFilmNow', searchPaths: ['/arama/oneri?q=', '/arama?q='] });

ADAPTERS.push(sinemaizle);
ADAPTERS.push(filmizletv);
ADAPTERS.push(dizifilmnow);

// ---- dizimanya (yabancı dizi) ----
// /?s= kartları → dizi sayfasındaki "-S-sezon-E-bolum/" bağlantısı → oynatıcılar (NP_CONFIG / PSOURCE_CONFIG).

function dmParse(html, base) {
  var out = [];
  var cards = String(html || '').split(/<div class="single-item"/i);
  for (var i = 1; i < cards.length; i += 1) {
    var c = cards[i];
    var u = (/<div class="cat-img"[\s\S]*?href="([^"]+)"/i.exec(c) || /href="([^"]*\/dizi\/[^"]+)"/i.exec(c) || [])[1];
    var t = (/<div class="categorytitle"[^>]*>\s*<a[^>]*>([^<]+)<\/a>/i.exec(c) || /alt="([^"]+)"/i.exec(c) || [])[1];
    if (!u || !t) continue;
    u = absUrl(decodeEntities(u), base);
    if (u.indexOf('/dizi/') === -1) continue;
    out.push({ url: u, title: cleanSiteTitle(decodeEntities(t)), year: yearIn(t) });
  }
  return out;
}

function dmEpisode(html, base, season, episode) {
  var re = /href="([^"]*-(\d+)-sezon-(\d+)-bolum\/?)"/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    if (parseInt(m[2], 10) === season && parseInt(m[3], 10) === episode) return absUrl(m[1], base);
  }
  return null;
}

var dizimanya = {
  id: 'dizimanya',
  name: 'Dizimanya',
  types: ['tv'],
  parse: dmParse,
  episode: dmEpisode,

  async run(ctx, req) {
    if (!(req.mediaType === 'tv' || req.mediaType === 'series')) return [];
    var bases = candidates(ctx.config, 'dizimanya');
    var details = req.details || {};
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(ctx.base + '/?s=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(ctx.base + '/') });
        if (s && s.status < 400) hit = pickBest(dmParse(s.text, ctx.base), queries, details.year, 0.6);
      }
      if (!hit) continue;
      var show = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
      if (!show || show.status >= 400) continue;
      var epUrl = dmEpisode(show.text, ctx.base, parseInt(req.season, 10), parseInt(req.episode, 10));
      if (!epUrl) continue;
      var ep = await ctx.http.get(epUrl, { headers: hfcHeaders(hit.url) });
      if (!ep || ep.status >= 400) continue;
      var players = pageEmbeds(ep.text, epUrl);
      var dz = ep.text.match(/https?:\/\/[^"'\s]+dzembed\.php\?id=[\w-]+/g) || [];
      var streams = await resolveEmbeds(ctx, players.concat(dz), { referer: epUrl, site: 'Dizimanya' }, 4);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(dizimanya);

// ---- hdfilmizle.live / .to / .vip (film) ----
// POST /search/ (JSON) → film sayfasındaki `let parts = […]` iframe'leri
// (vidrame XOR, vidmoxy, fastplay/setplay); yoksa get_video_url ajax'ı.

function hflParseCards(html, base) {
  var out = [];
  var re = /<article[^>]+class="[^"]*\bitem\b[^"]*"[^>]*>([\s\S]*?)<\/article>/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var href = (/<a[^>]+href="([^"]+)"/i.exec(m[1]) || [])[1];
    var t = (/<h[23][^>]*>([\s\S]*?)<\/h[23]>/i.exec(m[1]) || /alt="([^"]*)"/i.exec(m[1]) || [])[1];
    if (href && t) out.push({ url: absUrl(href, base), title: cleanSiteTitle(t), year: yearIn(m[1]) });
  }
  return out;
}

async function hflSearch(ctx, q) {
  try {
    var res = await ctx.http.postForm(ctx.base + '/search/', { query: q }, { headers: { Referer: ctx.base + '/' } });
    var items = JSON.parse(res.text);
    if (Array.isArray(items) && items.length) {
      return items.filter(function (it) { return it && it.slug; }).map(function (it) {
        return { url: ctx.base + '/' + String(it.slug).replace(/^\/+|\/+$/g, '') + '/', title: it.name, year: it.year ? parseInt(it.year, 10) : null };
      });
    }
  } catch (e) { /* HTML aramaya düş */ }
  var page = await ctx.http.get(ctx.base + '/?s=' + encodeURIComponent(q), { headers: hfcHeaders(ctx.base + '/') });
  return page && page.status < 400 ? hflParseCards(page.text, ctx.base) : [];
}

function hflParts(html) {
  var list = jsonAfter(html, 'let parts', '[') || jsonAfter(html, 'var parts', '[') || [];
  var out = [];
  list.forEach(function (p) {
    if (!p || !p.data) return;
    var src = /src=["']([^"']+)["']/i.exec(String(p.data));
    if (!src) return;
    var audio = p.lang === 'tr' ? 'TR Dublaj' : (p.lang === 'dual' ? 'TR Dublaj + Orijinal' : 'TR Altyazı');
    out.push({ url: src[1].replace(/\\\//g, '/'), audio: audio });
  });
  return out;
}

async function hflAjax(ctx, html, pageUrl) {
  var nonces = [];
  var stf = /window\.STF_AJAX[\s\S]*?video\s*:\s*"([a-z0-9]+)"/.exec(html);
  if (stf) nonces.push(stf[1]);
  var nre = /data-nonce="([a-z0-9]+)"/gi;
  var nm;
  while ((nm = nre.exec(html))) { if (nonces.indexOf(nm[1]) === -1) nonces.push(nm[1]); }
  var post = /data-post-id="(\d+)"/.exec(html);
  var players = [];
  var bre = /data-player-name="([^"]+)"[^>]*data-part-key="([^"]*)"/gi;
  var bm;
  while ((bm = bre.exec(html))) { if (bm[1].indexOf('$') === -1) players.push({ name: bm[1], key: bm[2] || '' }); }
  if (!nonces.length || !post || !players.length) return [];
  var ajaxUrl = ((/["'](https?:[^"']*wp-admin\/admin-ajax\.php)["']/.exec(html) || [])[1] || ctx.base + '/wp-admin/admin-ajax.php').replace(/\\\//g, '/');
  for (var i = 0; i < players.length && i < 4; i += 1) {
    for (var n = 0; n < nonces.length; n += 1) {
      try {
        var res = await ctx.http.postForm(ajaxUrl, {
          action: 'get_video_url', nonce: nonces[n], post_id: post[1], player_name: players[i].name, part_key: players[i].key
        }, { headers: { Referer: pageUrl, Origin: ctx.base } });
        var data = JSON.parse(res.text);
        var target = data && data.data && ((data.data.stream && data.data.stream.url) || data.data.url);
        if (!target) continue;
        var got = await resolvePlayer(ctx, String(target).replace(/\\\//g, '/'), pageUrl, 'HDFilmizle');
        if (got.length) return got;
      } catch (e) { /* sıradaki nonce */ }
    }
  }
  return [];
}

var hdfilmizlelive = {
  id: 'hdfilmizlelive',
  name: 'HDFilmizle (live)',
  types: ['movie'],
  parts: hflParts,
  parseCards: hflParseCards,

  async run(ctx, req) {
    if (req.mediaType === 'tv' || req.mediaType === 'series') return [];
    var bases = candidates(ctx.config, 'hdfilmizlelive');
    var details = req.details || {};
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        hit = pickBest(await hflSearch(ctx, queries[q]), queries, details.year, 0.6);
      }
      if (!hit) continue;
      var page = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
      if (!page || page.status >= 400 || looksBlocked(page.text)) continue;
      var streams = await resolveEmbeds(ctx, hflParts(page.text), { referer: hit.url, site: 'HDFilmizle' }, 4);
      if (!streams.length) streams = await hflAjax(ctx, page.text, hit.url);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(hdfilmizlelive);

// ---- roketdizi (dizi + film) ----
// /arama-yap?s= kartları → sayfadaki "enc" alanı (PBKDF2-SHA512 + AES-256-CBC) →
// oynatıcı NP_CONFIG (nm.php/nsub.php adresleri NP_GATE iş kanıtıyla imzalanır).

function rkParse(html, base, isTv) {
  var out = [];
  var re = /<a\b[^>]*class="[^"]*(?:tc|rk-mv|rk-rank-item|rk-ep)[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var tag = m[0];
    var href = (/href="([^"]+)"/.exec(tag) || [])[1];
    if (!href) continue;
    href = href.split('?')[0].replace(/\/sezon-\d+\/bolum-\d+.*$/, '');
    var isMovie = href.indexOf('/film/') !== -1;
    if (!isMovie && (href.indexOf('/dizi/') === -1 || href.indexOf('/dizi/tur/') !== -1)) continue;
    if (isTv === isMovie) continue;
    var tt = (/<span class="(?:tt|rk-card-t)"[^>]*>([^<]+)<\/span>/.exec(m[1]) || [])[1];
    var aria = (/aria-label="([^"]+)"/.exec(tag) || [])[1] || '';
    var title = tt || aria.replace(/^\d+\.\s*sırada,\s*/, '').split(',')[0];
    if (!title) continue;
    out.push({ url: absUrl(href, base), title: decodeEntities(title).trim() });
  }
  return out;
}

function rkEpisode(html, base, season, episode) {
  var clean = String(html || '').replace(/\\"/g, '"');
  var re = new RegExp('"(?:href|url)"\\s*:\\s*"([^"]*/sezon-' + season + '/bolum-' + episode + '(?:[^"0-9][^"]*)?)"', 'i');
  var hit = re.exec(clean) || new RegExp('href="([^"]*/sezon-' + season + '/bolum-' + episode + '(?:[^"0-9][^"]*)?)"', 'i').exec(clean);
  return hit ? absUrl(hit[1].replace(/[?#].*$/, ''), base) : null;
}

function rkDecryptEmbed(html) {
  var clean = String(html || '').replace(/\\"/g, '"');
  var at = clean.indexOf('"enc":{');
  if (at < 0) return null;
  var sub = clean.slice(at, at + 1800);
  var ct = (/"ciphertext":"([^"]+)"/.exec(sub) || [])[1];
  var iv = (/"iv":"([^"]+)"/.exec(sub) || [])[1];
  var salt = (/"salt":"([^"]+)"/.exec(sub) || [])[1];
  var pass = null;
  var kre = /"k":"([^"]+)"/g;
  var km;
  while ((km = kre.exec(sub))) { if (km[1].indexOf('/') === -1) { pass = km[1]; break; } }
  if (!ct || !iv || !salt || !pass) return null;
  var key = pbkdf2Sha512(strBytes(pass), hexBytes(salt), 999, 32);
  var url = utf8Text(aesCbcDecrypt(key, hexBytes(iv), base64Bytes(ct))).replace(/^[\s\u000f]+|[\s\u000f]+$/g, '');
  if (url.slice(0, 2) === '//') url = 'https:' + url;
  if (/^http:\/\//i.test(url)) url = url.replace(/^http/i, 'https');
  return /^https?:\/\//i.test(url) ? url : null;
}

var roketdizi = {
  id: 'roketdizi',
  name: 'RoketDizi',
  types: ['movie', 'tv'],
  parse: rkParse,
  episode: rkEpisode,
  decryptEmbed: rkDecryptEmbed,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'roketdizi');
    var details = req.details || {};
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(ctx.base + '/arama-yap?s=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(ctx.base + '/') });
        if (s && s.status < 400) hit = pickBest(rkParse(s.text, ctx.base, isTv), queries, details.year, 0.6);
      }
      if (!hit) continue;
      var page = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
      if (!page || page.status >= 400) continue;
      var html = page.text;
      if (isTv) {
        var ep = rkEpisode(html, ctx.base, parseInt(req.season, 10), parseInt(req.episode, 10));
        if (!ep) continue;
        var epRes = await ctx.http.get(ep, { headers: hfcHeaders(ctx.base + '/') });
        if (!epRes || epRes.status >= 400) continue;
        html = epRes.text;
      }
      var qm = /"quality"\s*:\s*"(\d{3,4})[pP]?/.exec(html.replace(/\\"/g, '"'));
      var player = rkDecryptEmbed(html);
      if (!player) continue;
      var pr = await ctx.http.get(player, { headers: hfcHeaders(ctx.base + '/') });
      if (!pr || pr.status >= 400) continue;
      var streams = await parseEmbedPage(ctx, player, pr.text, {
        site: 'RoketDizi', quality: qm ? qm[1] + 'p' : '', npReferer: player
      });
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(roketdizi);

// ---- sinemacx / sinemacc (film) ----
// /?s= (a.baslik / a.resim) → film sayfası iframe data-vsrc (base64) →
// player.filmizle.in getVideo → securedLink (HLS).

function scxParse(html, base) {
  var out = [];
  var seen = {};
  var re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var attrs = m[1];
    if (!/class="[^"]*\b(?:baslik|resim)\b/.test(attrs)) continue;
    var href = (/href="([^"]+)"/.exec(attrs) || [])[1];
    if (!href || href.indexOf('/film/') === -1 || /\/(?:category|search|tag)\//.test(href)) continue;
    var url = absUrl(href, base);
    if (seen[url]) continue;
    seen[url] = true;
    var t = (/title="([^"]+)"/.exec(attrs) || [])[1] || stripTags(m[2]);
    out.push({ url: url, title: cleanSiteTitle(decodeEntities(t)), year: yearIn(t) || yearIn(url) });
  }
  return out;
}

function scxIframes(html) {
  var out = [];
  var re = /<iframe\b[^>]*>/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var src = (/data-vsrc="([^"]+)"/i.exec(m[0]) || /\bsrc="([^"]+)"/i.exec(m[0]) || [])[1];
    if (!src) continue;
    src = decodeEntities(src);
    if (!/^https?:\/\//i.test(src) && src.indexOf('//') !== 0) src = base64Latin1(src);
    if (src.indexOf('//') === 0) src = 'https:' + src;
    if (/^https?:\/\//i.test(src)) out.push(src);
  }
  return out;
}

async function scxFilmizle(ctx, iframeUrl, pageUrl) {
  var clean = iframeUrl.split('?')[0];
  var id = clean.split('/').pop();
  var origin = urlOrigin(clean);
  if (!id || !origin) return [];
  var res = await ctx.http.postForm(origin + '/player/index.php?data=' + encodeURIComponent(id) + '&do=getVideo', { hash: id, r: pageUrl }, {
    headers: { Referer: clean.toLowerCase() }
  });
  if (!res || res.status >= 400) return [];
  var data;
  try { data = JSON.parse(res.text); } catch (e) { return []; }
  if (!data || !data.securedLink) return [];
  return hlsStream(ctx, String(data.securedLink), { 'User-Agent': DEFAULT_UA, 'Referer': origin + '/', 'Origin': origin }, { site: 'SinemaCX' });
}

var sinemacx = {
  id: 'sinemacx',
  name: 'SinemaCX',
  types: ['movie'],
  parse: scxParse,
  iframes: scxIframes,

  async run(ctx, req) {
    if (req.mediaType === 'tv' || req.mediaType === 'series') return [];
    var bases = candidates(ctx.config, 'sinemacx');
    var details = req.details || {};
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(ctx.base + '/?s=' + encodeURIComponent(queries[q].toLowerCase()), { headers: hfcHeaders(ctx.base + '/') });
        if (s && s.status < 400) hit = pickBest(scxParse(s.text, ctx.base), queries, details.year, 0.6);
      }
      if (!hit) continue;
      var page = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
      if (!page || page.status >= 400) continue;
      var frames = scxIframes(page.text);
      var out = [];
      for (var i = 0; i < frames.length && !out.length; i += 1) {
        if (/filmizle\.in/i.test(frames[i])) out = await scxFilmizle(ctx, frames[i], hit.url);
      }
      if (!out.length) out = await resolveEmbeds(ctx, frames.filter(function (f) { return !/filmizle\.in/i.test(f); }), { referer: hit.url, site: 'SinemaCX' }, 3);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(sinemacx);

// ---- hintfilmizle (film) ----
// /?s= → /film/ sayfası → iframe'ler (çoğu vidrame XOR).

function hintParse(html, base) {
  var out = [];
  var seen = {};
  var re = /<a\b([^>]*href="([^"]*\/film\/[^"]*)"[^>]*)>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var url = absUrl(decodeEntities(m[2]), base);
    if (seen[url] || /\/(?:tur|yapim|koleksiyon)\//.test(url) || url.replace(/\/+$/, '') === base) continue;
    var name = (/title="([^"]+)"/.exec(m[1]) || /alt="([^"]+)"/.exec(m[3]) || [])[1] || stripTags(m[3]);
    name = cleanSiteTitle(decodeEntities(name).replace(/[​-‏﻿]/g, ''));
    if (!name) continue;
    seen[url] = true;
    out.push({ url: url, title: name, year: yearIn(m[0]) });
  }
  return out;
}

var hintfilmizle = {
  id: 'hintfilmizle',
  name: 'HintFilmIzle',
  types: ['movie'],
  parse: hintParse,

  async run(ctx, req) {
    if (req.mediaType === 'tv' || req.mediaType === 'series') return [];
    var bases = candidates(ctx.config, 'hintfilmizle');
    var details = req.details || {};
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(ctx.base + '/?s=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(ctx.base + '/') });
        if (s && s.status < 400) hit = pickBest(hintParse(s.text, ctx.base), queries, details.year, 0.6);
      }
      if (!hit) continue;
      var page = await ctx.http.get(hit.url, { headers: hfcHeaders(hit.url) });
      if (!page || page.status >= 400) continue;
      var streams = await resolveEmbeds(ctx, pageEmbeds(page.text, hit.url), { referer: hit.url, site: 'HintFilmIzle' }, 4);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(hintfilmizle);

// ---- filmizyon (film + dizi) ----
// Sitenin oynatıcısı vixolity: videoId film için tt<imdb>, bölüm için
// tt<imdb>/s<S>/e<E>; ha.vixolity.com/vs/<videoId> doğrudan HLS ana listesi.

var filmizyon = {
  id: 'filmizyon',
  name: 'Filmizyon',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    if (!candidates(ctx.config, 'filmizyon').length) return [];
    var imdb = req.details && req.details.imdbId;
    if (!imdb || !/^tt\d+$/.test(imdb)) return [];
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var videoId = isTv ? imdb + '/s' + parseInt(req.season, 10) + '/e' + parseInt(req.episode, 10) : imdb;
    var bases = sourceList(ctx.config, 'filmizyon', 'embed');
    if (!bases.length) bases = ['https://ha.vixolity.com'];
    var headers = { 'User-Agent': DEFAULT_UA, 'Referer': 'https://pl.vixolity.com/' };
    for (var i = 0; i < bases.length; i += 1) {
      var url = bases[i].replace(/\/+$/, '') + '/vs/' + videoId;
      try {
        var res = await ctx.http.get(url, { headers: headers });
        if (!res || res.status >= 400 || !/#EXTM3U/.test(res.text)) continue;
        var langs = hlsLanguages(res.text);
        return [buildStream({
          site: 'Filmizyon', url: url, quality: hlsQuality(res.text) || '1080p',
          audio: langs.audio, subs: langs.subs, headers: headers, kind: 'hls'
        })];
      } catch (e) {
        console.log('[turkce] filmizyon: ' + (e && e.message ? e.message : e));
      }
    }
    return [];
  }
};

ADAPTERS.push(filmizyon);

// ---- webteizle (film + dizi) ----
// /ajax/arama.asp → sayfa (data-id, #wip) → dataAlternatif3.asp (dil 0=dublaj, 1=altyazı)
// → dataEmbed.asp → vidmoly / ok.ru / sibnet / mail.ru gömmeleri.

function wtSlug(t) {
  return normalizeTitle(t).replace(/ /g, '-');
}

function wtFilmId(html) {
  var m = /data-id="(\d+)"[^>]*id="wip"/.exec(html) || /id="wip"[^>]*data-id="(\d+)"/.exec(html) || /data-id="(\d+)"/.exec(html);
  return m ? m[1] : null;
}

function wtEmbedUrl(html) {
  var text = String(html || '');
  var ifr = /<iframe[^>]+src=["']([^"']+)["']/i.exec(text);
  if (ifr && ifr[1].indexOf('reCAPTCHADATA') === -1) return decodeEntities(ifr[1]);
  var sm = /(vidmoly|okru|sibnet|mailru)\s*\(\s*'([^']+)'/i.exec(text);
  if (!sm) return null;
  var kind = sm[1].toLowerCase();
  var vid = sm[2];
  if (kind === 'vidmoly') return 'https://vidmoly.biz/embed-' + vid + '.html';
  if (kind === 'okru') return 'https://ok.ru/videoembed/' + vid;
  if (kind === 'sibnet') return 'https://video.sibnet.ru/shell.php?videoid=' + vid;
  return 'https://my.mail.ru/' + vid.replace(/^\/+/, '').replace(/^([^/]+\/[^/]+)\/(.+)$/, '$1/video/embed/$2');
}

async function wtFindPage(ctx, queries, year) {
  for (var q = 0; q < queries.length; q += 1) {
    try {
      var ar = await ctx.http.postForm(ctx.base + '/ajax/arama.asp', { q: queries[q] }, { headers: { Referer: ctx.base + '/' } });
      var data = JSON.parse(ar.text);
      var items = [];
      if (data && data.status === 'success' && data.results) {
        Object.keys(data.results).forEach(function (g) {
          var grp = data.results[g];
          if (grp && Array.isArray(grp.results)) items = items.concat(grp.results);
        });
      }
      items = items.filter(function (x) { return x && x.url && x.url.indexOf('/fragman/') === -1; });
      var mapped = items.map(function (x) {
        return { url: absUrl(x.url, ctx.base), title: cleanSiteTitle(x.title || x.name || x.baslik || ''), year: yearIn(x.year || x.yil || x.title) };
      });
      var hit = pickBest(mapped, queries, year, 0.6) || (mapped.length === 1 && !mapped[0].title ? mapped[0] : null);
      if (hit) {
        var p = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
        if (p && p.status < 400) return { url: hit.url, html: p.text };
      }
    } catch (e) { /* adres tahminine düş */ }
  }
  for (var i = 0; i < queries.length; i += 1) {
    var slug = wtSlug(queries[i]);
    if (!slug) continue;
    var paths = ['/hakkinda/', '/izle/dublaj/', '/izle/altyazi/'];
    for (var j = 0; j < paths.length; j += 1) {
      var url = ctx.base + paths[j] + slug;
      var r = await ctx.http.get(url, { headers: hfcHeaders(ctx.base + '/') });
      if (r && r.status < 400 && /data-id=["']?\d+/i.test(r.text) && r.text.indexOf('wip') !== -1) return { url: url, html: r.text };
    }
  }
  return null;
}

var webteizle = {
  id: 'webteizle',
  name: 'WebteIzle',
  types: ['movie', 'tv'],
  embedUrl: wtEmbedUrl,
  filmId: wtFilmId,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'webteizle');
    var details = req.details || {};
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var page = await wtFindPage(ctx, queries, details.year);
      if (!page) continue;
      var filmId = wtFilmId(page.html);
      if (!filmId) continue;
      var langs = [];
      if (page.html.indexOf('/izle/dublaj/') !== -1 || page.url.indexOf('/izle/dublaj/') !== -1) langs.push({ dil: '0', audio: 'TR Dublaj' });
      if (page.html.indexOf('/izle/altyazi/') !== -1 || page.url.indexOf('/izle/altyazi/') !== -1) langs.push({ dil: '1', audio: 'TR Altyazı' });
      if (!langs.length) langs = [{ dil: '0', audio: 'TR Dublaj' }, { dil: '1', audio: 'TR Altyazı' }];
      var embeds = [];
      for (var l = 0; l < langs.length; l += 1) {
        try {
          var alt = await ctx.http.postForm(ctx.base + '/ajax/dataAlternatif3.asp', {
            filmid: filmId, dil: langs[l].dil, s: isTv ? parseInt(req.season, 10) : '', b: isTv ? parseInt(req.episode, 10) : '', bot: '0'
          }, { headers: { Referer: page.url, Origin: ctx.base } });
          var data = JSON.parse(alt.text);
          var list = data && data.status === 'success' && Array.isArray(data.data) ? data.data : [];
          list = list.filter(function (it) { var x = String(it.baslik || '').toLowerCase(); return x !== 'pixel' && x !== 'netu'; }).slice(0, 4);
          for (var k = 0; k < list.length; k += 1) {
            var er = await ctx.http.postForm(ctx.base + '/ajax/dataEmbed.asp', { id: list[k].id }, { headers: { Referer: page.url, Origin: ctx.base } });
            var src = er && er.status < 400 ? wtEmbedUrl(er.text) : null;
            if (src) embeds.push({ url: src, audio: langs[l].audio });
          }
        } catch (e) { /* sıradaki dil */ }
      }
      var streams = await resolveEmbeds(ctx, embeds, { referer: ctx.base + '/', site: 'WebteIzle' }, 6);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(webteizle);

// ---- filmmakinesi (film + dizi) ----
// /arama/?s=<imdb ya da başlık> → sayfa iframe'leri / a[data-video_url] →
// closeload/rapid oynatıcısı; akış adresi her sürümde farklı karıştırılıyor
// (JSON-LD contentUrl, dc_* dizileri, paketli JS) → aşağıdaki çözücüler sırayla denenir.

var FM_BLOCKED = /playmix\.uno/i;

// Oynatıcının kendi base64 çözücüsüyle aynı davranış (geçersiz karakterde durur).
function fmBase64(str) {
  var clean = String(str || '').replace(/[\r\n\t =]+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  var out = '';
  for (var i = 0; i < clean.length; i += 4) {
    var a = B64_ALFABE.indexOf(clean.charAt(i));
    var b = i + 1 < clean.length ? B64_ALFABE.indexOf(clean.charAt(i + 1)) : -1;
    var c = i + 2 < clean.length ? B64_ALFABE.indexOf(clean.charAt(i + 2)) : -1;
    var d = i + 3 < clean.length ? B64_ALFABE.indexOf(clean.charAt(i + 3)) : -1;
    if (a === -1 || b === -1) break;
    out += String.fromCharCode(((a << 2) | (b >> 4)) & 255);
    if (c !== -1) {
      out += String.fromCharCode((((b & 15) << 4) | (c >> 2)) & 255);
      if (d !== -1) out += String.fromCharCode((((c & 3) << 6) | d) & 255);
    }
  }
  return out;
}

function fmRot(s, shift) {
  return String(s).replace(/[a-zA-Z]/g, function (c) {
    var b = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - b + shift) % 26 + 26) % 26 + b);
  });
}

function fmUrlFrom(out) {
  var m = /https?:\/\/[^\s"'<>\0\u0080-￿]+/.exec(String(out || ''));
  if (!m) return null;
  return m[0].replace(/\/txt\/master\.txt/i, '/master.m3u8').replace(/\/master\.txt/i, '/master.m3u8');
}

function fmShuffleBack(s, lcg, mul, add, mod) {
  var len = s.length;
  var idx = [];
  var l = lcg;
  for (var i = len - 1; i >= 1; i -= 1) {
    l = (l * mul + add) % mod;
    idx[i] = l % (i + 1);
  }
  var arr = s.split('');
  for (i = 1; i < len; i += 1) {
    var j = idx[i];
    var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr.join('');
}

function fmDecodeVn(html) {
  var arrM = /var\s+[\w$]+\s*=\s*[\w$]+\s*\(\s*(\[[\s\S]*?\])\s*\);/.exec(html);
  var keyM = /var\s+[\w$]+\s*=\s*["']([\w-]{10,})["'][\s\S]*?var\s+[\w$]+\s*=\s*["']([\w-]{2,10})["']/.exec(html);
  if (!arrM || !keyM) return null;
  var arr;
  try { arr = JSON.parse(arrM[1]); } catch (e) { arr = (arrM[1].match(/"([^"]+)"|'([^']+)'/g) || []).map(function (x) { return x.slice(1, -1); }); }
  var s = arr.join('');
  var key1 = keyM[1];
  var ops = keyM[2];
  var h1 = 0;
  var h2 = 0;
  for (var i = 0; i < key1.length; i += 1) {
    var c = key1.charCodeAt(i);
    h1 = (h1 * 31 + c) % 251;
    h2 = (h2 ^ (c + i)) & 255;
  }
  var seed = (h1 + h2) % 256;
  var step = (h1 % 13) + 3;
  var lcg = ((h1 * 256 + h2) % 65521) + 1;
  for (i = ops.length - 1; i >= 0; i -= 1) {
    var ch = ops.charAt(i);
    if (ch === 'b') s = fmBase64(s);
    else if (ch === 'v') s = s.split('').reverse().join('');
    else s = fmRot(s, (26 - ((ch.charCodeAt(0) - 64) % 26)) % 26);
  }
  s = fmShuffleBack(s, lcg, 75, 74, 65537);
  var kb = seed;
  var out = '';
  for (i = 0; i < s.length; i += 1) {
    var cc = s.charCodeAt(i);
    kb = (kb + step) % 256;
    out += String.fromCharCode(cc ^ kb);
    kb = (kb + cc) % 256;
  }
  return fmUrlFrom(out);
}

function fmDecodePn(code) {
  var modM = /charCode\s*-\s*\((\d+)\s*%\s*\(\s*i\s*\+\s*9\s*\)\)/.exec(code);
  var arrM = /var\s+\w+\s*=\s*dc_\w+\s*\(\s*(\[[\s\S]*?\])\s*\);/.exec(code);
  if (!modM || !arrM) return null;
  var mod = parseInt(modM[1], 10);
  var arr;
  try { arr = JSON.parse(arrM[1]); } catch (e) { arr = (arrM[1].match(/"([^"]+)"|'([^']+)'/g) || []).map(function (x) { return x.slice(1, -1); }); }
  var s = fmBase64(fmRot(arr.join('').split('').reverse().join(''), 13));
  var out = '';
  for (var i = 0; i < s.length; i += 1) {
    out += String.fromCharCode((((s.charCodeAt(i) - (mod % (i + 9))) % 256) + 256) % 256);
  }
  return fmUrlFrom(out);
}

function fmDecodeYe(parts) {
  if (!Array.isArray(parts) || parts.length < 5) return null;
  var copy = parts.slice();
  var n = copy.length - 2;
  var pos1 = n % 7;
  var pos2 = 8 + (n % 5);
  if (pos2 >= copy.length || pos1 >= copy.length) return null;
  var opKey = copy.splice(pos2, 1)[0];
  var seedKey = copy.splice(pos1, 1)[0];
  var s = copy.join('');
  if (opKey.length > 2048) s = s.split('').reverse().join('');
  var h1 = 0;
  var h2 = 0;
  for (var i = 0; i < seedKey.length; i += 1) {
    var c = seedKey.charCodeAt(i);
    h1 = (h1 * 37 + c) % 241;
    h2 = (h2 + ((c << 1) ^ i)) & 255;
  }
  var seed = (h1 * 3 + h2) % 256;
  var step = (h2 % 11) + 5;
  var lcg = ((h2 * 251 + h1) % 65519) + 1;
  for (i = opKey.length - 1; i >= 0; i -= 1) {
    var ch = opKey.charAt(i);
    if (ch === '7') s = fmBase64(s);
    else if (ch === '3') s = s.split('').reverse().join('');
    else s = fmRot(s, (26 - ((ch.charCodeAt(0) - 96) % 26)) % 26);
  }
  if (seedKey.length > 4096) s = fmBase64(s);
  s = fmShuffleBack(s, lcg, 97, 41, 65519);
  var kb = seed;
  var out = '';
  for (i = 0; i < s.length; i += 1) {
    var cc = s.charCodeAt(i);
    kb = (kb * 5 + step) % 256;
    out += String.fromCharCode(cc ^ kb);
    kb = (kb + cc) % 256;
  }
  return fmUrlFrom(out);
}

function fmDecodeHello(code) {
  var re = /dc_hello\(\s*["']([^"']*)["']\s*\)/gi;
  var m;
  while ((m = re.exec(code))) {
    try {
      var s = fmBase64(fmBase64(m[1]).split('').reverse().join(''));
      var sep = ['+', ' ', '|'].filter(function (x) { return s.indexOf(x) !== -1; })[0];
      var u = fmUrlFrom(sep ? s.slice(s.lastIndexOf(sep) + 1) : s);
      if (u) return u;
    } catch (e) { /* sıradaki */ }
  }
  return null;
}

function fmStreamUrl(html) {
  var text = String(html || '');
  var ok = function (u) { return u && /^https?:/i.test(u) && !FM_BLOCKED.test(u) ? u : null; };
  var ld = /"contentUrl"\s*:\s*"([^"]+)"/i.exec(text);
  if (ld && /\.(m3u8|mp4)|master\.txt/i.test(ld[1])) return ok(fmUrlFrom(ld[1].replace(/\\\//g, '/')));
  var srcVar = /sources:\s*\[\{\s*file:\s*([\w$]+)/i.exec(text);
  if (srcVar) {
    var name = srcVar[1].replace(/\$/g, '\\$');
    var sm = new RegExp('var\\s+' + name + '\\s*=\\s*[\\w$]+\\s*\\(\\s*["\']([\\s\\S]*?)["\']\\s*\\.split\\(\\s*["\']([^"\']+)["\']\\s*\\)\\s*\\);').exec(text);
    if (sm) {
      var u1 = ok(fmDecodeYe(sm[1].replace(/\\\//g, '/').split(sm[2])));
      if (u1) return u1;
    }
    var am = new RegExp('var\\s+' + name + '\\s*=\\s*[\\w$]+\\s*\\(\\s*(\\[[\\s\\S]*?\\])\\s*\\);').exec(text);
    if (am) {
      try { var u2 = ok(fmDecodeYe(JSON.parse(am[1]))); if (u2) return u2; } catch (e) { /* devam */ }
      var u3 = ok(fmDecodeVn(text));
      if (u3) return u3;
    }
  }
  var re2 = /var\s+[\w$]+\s*=\s*[\w$]+\s*\(\s*["']([\s\S]*?)["']\.split\(\s*["']([^"']+)["']\s*\)\s*\);/g;
  var m2;
  while ((m2 = re2.exec(text))) {
    if (m2[1].length > 50 && m2[2].length <= 3) {
      var u4 = ok(fmDecodeYe(m2[1].replace(/\\\//g, '/').split(m2[2])));
      if (u4) return u4;
    }
  }
  var scripts = [text];
  var sre = /<script[^>]*>([\s\S]*?)<\/script>/gi;
  var sx;
  while ((sx = sre.exec(text))) scripts.push(sx[1]);
  for (var i = 0; i < scripts.length; i += 1) {
    var code = scripts[i];
    if (code.indexOf('p,a,c,k,e,') !== -1) {
      var unpacked = unpackAny(code);
      if (unpacked) {
        var u5 = ok(fmDecodePn(unpacked)) || ok(fmDecodeHello(unpacked));
        if (u5) return u5;
        var mm = /https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/i.exec(unpacked);
        if (mm && ok(mm[0])) return mm[0];
      }
    }
    var u6 = (i > 0 ? ok(fmDecodeVn(code)) : null) || ok(fmDecodeHello(code));
    if (u6) return u6;
  }
  var direct = /https?:\/\/[^\s"'<>]+\/master\.m3u8[^\s"'<>]*/i.exec(text);
  return direct ? ok(direct[0]) : null;
}

function fmSubtitles(html, base) {
  var list = jsonAfter(html, 'tracks', '[') || [];
  var out = [];
  list.forEach(function (t) {
    if (!t || !t.file || /get_slides/.test(t.file) || t.kind === 'thumbnails') return;
    out.push({ id: 'fm' + out.length, url: urlJoin(base + '/', String(t.file).replace(/\\\//g, '/')), language: subLangCode(t.label), name: t.label || 'Türkçe' });
  });
  return out;
}

function fmLinks(html, base, isTv) {
  var out = [];
  var re = /href=["']((?:https?:\/\/[^"']*)?\/(?:film|dizi)\/[^"']+)["']/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var u = m[1];
    if (/\/filmler-|\/yabanci-dizi-|\/tur\/|\/ulke\//.test(u)) continue;
    if ((u.indexOf('/dizi/') !== -1) !== isTv) continue;
    var abs = absUrl(u, base).replace(/\/sezon-\d+.*$/, '/');
    if (out.indexOf(abs) === -1) out.push(abs);
  }
  return out;
}

function fmEpisode(html, base, season, episode) {
  var re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var se = /sezon-(\d+)\/bolum-(\d+)/i.exec(m[1]);
    if (se && parseInt(se[1], 10) === season && parseInt(se[2], 10) === episode) return absUrl(m[1], base);
    var t = normalizeTitle(stripTags(m[2]));
    var sm = /(\d+) sezon/.exec(t);
    var em = /(\d+) bolum/.exec(t);
    if (sm && em && parseInt(sm[1], 10) === season && parseInt(em[1], 10) === episode) return absUrl(m[1], base);
  }
  return null;
}

async function fmResolvePage(ctx, pageUrl) {
  var page = await ctx.http.get(pageUrl, { headers: hfcHeaders(ctx.base + '/') });
  if (!page || page.status >= 400) return [];
  var players = [];
  var fre = /<iframe\b[^>]*?(?:data-src|src)=["']([^"']+)["']/gi;
  var m;
  while ((m = fre.exec(page.text))) players.push({ label: '', url: m[1] });
  var are = /<a\b[^>]*data-video_url=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  while ((m = are.exec(page.text))) players.push({ label: stripTags(m[2]), url: m[1] });
  players = players.filter(function (p) { return !/youtube\.com|youtu\.be/.test(p.url); });
  players.sort(function (a, b) {
    var sc = function (p) { return (/closeload/.test(p.url) ? 4 : 0) + (/rapid/.test(p.url) ? 3 : 0) + (/altyaz/i.test(p.label) ? 1 : 0); };
    return sc(b) - sc(a);
  });
  var seen = {};
  for (var i = 0; i < players.length && i < 5; i += 1) {
    var pUrl = urlJoin(pageUrl, decodeEntities(players[i].url.trim()));
    if (seen[pUrl]) continue;
    seen[pUrl] = true;
    try {
      var pr = await ctx.http.get(pUrl, { headers: hfcHeaders(pageUrl) });
      if (!pr || pr.status >= 400) continue;
      var stream = fmStreamUrl(pr.text);
      if (!stream) continue;
      var origin = urlOrigin(pUrl);
      var dub = /dublaj|dual/i.test(players[i].label) || /dual|trdub/i.test(stream);
      var subs = fmSubtitles(pr.text, origin);
      return [fileStream(stream, { 'User-Agent': 'okhttp/4.9.2', 'Referer': origin + '/', 'Origin': origin }, {
        site: 'FilmMakinesi', audio: dub ? 'TR Dublaj' : (subs.length ? 'TR Altyazı' : ''), subtitles: subs, kind: /\.mp4(\?|$)/i.test(stream) ? 'mp4' : 'hls'
      })];
    } catch (e) { /* sıradaki oynatıcı */ }
  }
  return [];
}

var filmmakinesi = {
  id: 'filmmakinesi',
  name: 'FilmMakinesi',
  types: ['movie', 'tv'],
  streamUrl: fmStreamUrl,
  decodeYe: fmDecodeYe,
  decodeVn: fmDecodeVn,
  decodePn: fmDecodePn,
  links: fmLinks,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'filmmakinesi');
    var details = req.details || {};
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var terms = [];
    if (details.imdbId) terms.push(details.imdbId);
    terms = terms.concat(queryVariants(details));
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var content = null;
      for (var t = 0; t < terms.length && !content; t += 1) {
        var s = await ctx.http.get(ctx.base + '/arama/?s=' + encodeURIComponent(terms[t]), { headers: hfcHeaders(ctx.base + '/') });
        if (!s || s.status >= 400) continue;
        var links = fmLinks(s.text, ctx.base, isTv);
        if (!links.length) continue;
        if (t === 0 && details.imdbId) { content = links[0]; break; }
        var named = links.map(function (u) {
          var slug = (/\/(?:film|dizi)\/([^/?#]+)/.exec(u) || [])[1] || '';
          return { url: u, slugTitle: slug.replace(/-izle$/, '').replace(/-(19|20)\d\d$/, '').replace(/-/g, ' '), year: yearIn(slug) };
        });
        var hit = pickBest(named, queryVariants(details), details.year, 0.6);
        if (hit) content = hit.url;
      }
      if (!content) continue;
      var target = content;
      if (isTv) {
        var show = await ctx.http.get(content, { headers: hfcHeaders(ctx.base + '/') });
        var se = parseInt(req.season, 10);
        var ep = parseInt(req.episode, 10);
        target = (show && show.status < 400 && fmEpisode(show.text, ctx.base, se, ep)) ||
          content.replace(/\/+$/, '') + '/sezon-' + se + '/bolum-' + ep + '/';
      }
      var streams = await fmResolvePage(ctx, target);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(filmmakinesi);

// ---- hdfilmizleyelim (film + dizi) ----
// WP REST /wp-json/wp/v2/posts?search= (içerik dahil) → içerikteki
// player.izlsene.shop iframe'i (?video=<yol>) → <oynatıcı><yol> HLS.
// Dizide her yazı bir sezon; bölümler <!--nextpage--> ile ayrılır.

function hzySlugCore(slug) {
  return String(slug || '').toLowerCase()
    .replace(/-\d+-sezon(?=-|$)/, '')
    .replace(/-(?:\d{4}-)?(?:turkce|full|hd|izle|altyazili|dublaj|tr)(?:-.*)?$/, '')
    .replace(/-\d{4}$/, '');
}

function hzyFrames(html, episode, playerBase) {
  var blocks = String(html || '').split(/<!--nextpage-->/);
  var block = blocks[Math.max(0, (episode || 1) - 1)] || '';
  var out = [];
  var re = /<iframe[^>]+src=["']([^"']+)["']/gi;
  var m;
  while ((m = re.exec(block))) {
    var src = decodeEntities(m[1]);
    var v = /[?&]video=([^&#]+)/.exec(src);
    if (!v) continue;
    var path = decodeURIComponent(v[1]).replace(/^\.\./, '');
    var origin = urlOrigin(src) || playerBase;
    out.push({ url: origin + (path.charAt(0) === '/' ? '' : '/') + path, referer: origin + '/', label: (/<!--baslik:([^>]*)-->/.exec(block) || [])[1] || '' });
  }
  return out;
}

var hdfilmizleyelim = {
  id: 'hdfilmizleyelim',
  name: 'HDFilmizleyelim',
  types: ['movie', 'tv'],
  frames: hzyFrames,
  slugCore: hzySlugCore,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'hdfilmizleyelim');
    var details = req.details || {};
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(details);
    var wanted = queries.map(function (q) { return normalizeTitle(q).replace(/ /g, '-'); });
    var playerBase = (sourceList(ctx.config, 'hdfilmizleyelim', 'player')[0] || 'https://player.izlsene.shop').replace(/\/+$/, '');
    var season = parseInt(req.season, 10) || 1;
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var res = await ctx.http.get(ctx.base + '/wp-json/wp/v2/posts?search=' + encodeURIComponent(queries[q]) + '&per_page=10&_fields=id,slug,title,content', {
          headers: { Accept: 'application/json', Referer: ctx.base + '/' }
        });
        if (!res || res.status >= 400) continue;
        var list;
        try { list = JSON.parse(res.text); } catch (e) { continue; }
        if (!Array.isArray(list)) continue;
        for (var i = 0; i < list.length && !hit; i += 1) {
          var post = list[i];
          var slug = String(post.slug || '');
          if (wanted.indexOf(hzySlugCore(slug)) === -1) continue;
          var title = stripTags(post.title && post.title.rendered);
          var isSeriesPost = /sezon/i.test(slug + ' ' + title) || /<!--nextpage-->/.test(post.content && post.content.rendered || '');
          if (isTv) {
            var sm = /(\d+)\s*\.?\s*sezon|sezon\s*(\d+)/i.exec(title) || /-(\d+)-sezon/.exec(slug);
            var ps = sm ? parseInt(sm[1] || sm[2], 10) : 1;
            if (ps !== season) continue;
          } else {
            if (isSeriesPost) continue;
            var ys = yearIn(slug);
            if (ys && details.year && Math.abs(ys - details.year) > 1) continue;
          }
          hit = post;
        }
      }
      if (!hit) continue;
      var frames = hzyFrames(hit.content && hit.content.rendered, isTv ? parseInt(req.episode, 10) : 1, playerBase);
      var out = [];
      for (var f = 0; f < frames.length; f += 1) {
        var audio = /trd|dublaj/i.test(frames[f].label) ? 'TR Dublaj' : (/altyaz|trs/i.test(frames[f].label) ? 'TR Altyazı' : '');
        out = out.concat(await hlsStream(ctx, frames[f].url, { 'User-Agent': DEFAULT_UA, 'Referer': frames[f].referer }, { site: 'HDFilmizleyelim', audio: audio }));
      }
      if (out.length) return dedupeStreams(out);
    }
    return [];
  }
};

ADAPTERS.push(hdfilmizleyelim);

// ---- dizirex (dizi) ----
// Sitede arama kutusu yok; dizi sayfası arama denemesiyle ya da adres tahminiyle
// (/dizi/<ad>-izle, /dizi/<ad>-izle-dzrx) bulunur. Bölüm bağlantıları
// "<ad>-S-sezon-E-bolum-izle…" biçiminde; oynatıcı genel çözücüyle açılır.

function drxSeriesLinks(html, base) {
  var out = [];
  var re = /<a\b[^>]*href="((?:https?:\/\/[^/"]+)?\/dizi\/[^"/?#]+)\/?"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var raw = (/alt="([^"]+)"/i.exec(m[2]) || /title="([^"]+)"/i.exec(m[0]) || [])[1] || stripTags(m[2]);
    var slug = (/\/dizi\/([^/?#]+)/.exec(m[1]) || [])[1] || '';
    out.push({ url: absUrl(m[1], base), title: cleanSiteTitle(decodeEntities(raw)), slugTitle: slug.replace(/-izle.*$/, '').replace(/-/g, ' ') });
  }
  return out;
}

function drxEpisode(html, base, season, episode) {
  var re = new RegExp('href="([^"]*-' + season + '-sezon-' + episode + '-bolum(?:-[^"]*)?)"', 'i');
  var m = re.exec(String(html || ''));
  return m ? absUrl(m[1], base) : null;
}

var dizirex = {
  id: 'dizirex',
  name: 'Dizirex',
  types: ['tv'],
  seriesLinks: drxSeriesLinks,
  episode: drxEpisode,

  async run(ctx, req) {
    if (!(req.mediaType === 'tv' || req.mediaType === 'series')) return [];
    var bases = candidates(ctx.config, 'dizirex');
    var details = req.details || {};
    var queries = queryVariants(details);
    var se = parseInt(req.season, 10);
    var ep = parseInt(req.episode, 10);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var show = null;
      for (var q = 0; q < queries.length && !show; q += 1) {
        var paths = ['/?s=', '/arama?q='];
        for (var p = 0; p < paths.length && !show; p += 1) {
          var s = await ctx.http.get(ctx.base + paths[p] + encodeURIComponent(queries[q]), { headers: hfcHeaders(ctx.base + '/') });
          if (!s || s.status >= 400) continue;
          var hit = pickBest(drxSeriesLinks(s.text, ctx.base), queries, details.year, 0.7);
          if (hit) show = hit.url;
        }
      }
      var pageHtml = null;
      if (show) {
        var sp = await ctx.http.get(show, { headers: hfcHeaders(ctx.base + '/') });
        if (sp && sp.status < 400) pageHtml = sp.text;
      }
      for (var g = 0; g < queries.length && !pageHtml; g += 1) {
        var slug = normalizeTitle(queries[g]).replace(/ /g, '-');
        var guesses = ['/dizi/' + slug + '-izle', '/dizi/' + slug + '-izle-dzrx'];
        for (var k = 0; k < guesses.length && !pageHtml; k += 1) {
          var gr = await ctx.http.get(ctx.base + guesses[k], { headers: hfcHeaders(ctx.base + '/') });
          if (gr && gr.status < 400 && drxEpisode(gr.text, ctx.base, se, ep)) { pageHtml = gr.text; show = ctx.base + guesses[k]; }
        }
      }
      if (!pageHtml) continue;
      var epUrl = drxEpisode(pageHtml, ctx.base, se, ep);
      if (!epUrl) continue;
      var epPage = await ctx.http.get(epUrl, { headers: hfcHeaders(show) });
      if (!epPage || epPage.status >= 400) continue;
      var streams = await resolveEmbeds(ctx, pageEmbeds(epPage.text, epUrl), { referer: epUrl, site: 'Dizirex' }, 4);
      if (!streams.length) streams = await parseEmbedPage(ctx, epUrl, epPage.text, { site: 'Dizirex', depth: 1 });
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(dizirex);

// ===== Parti 1 =====

// ---- Pilavyer ailesi (dizigom, canlidizi, ddizimag, diziabi, dizibaba, dizibol, dizicehennemi, diziizle, dizimom) ----
// Arama sonucu kartı → dizi/film sayfası → bölüm sayfası (data-pv) → pilavyer s.php __PLAYER__.

function pvCards(html, base, segs) {
  var out = [];
  var seen = {};
  var text = String(html || '');
  var re = new RegExp('<a\\b[^>]*href="((?:https?://[^/"]+)?/(?:' + segs.join('|') + ')/[^"?#/]+)/?"[^>]*>([\\s\\S]*?)</a>', 'gi');
  var m;
  while ((m = re.exec(text))) {
    var url = absUrl(m[1], base).replace(/\/+$/, '');
    if (seen[url]) continue;
    var raw = (/<h[234][^>]*>([\s\S]*?)<\/h[234]>/i.exec(m[2]) || /alt="([^"]+)"/i.exec(m[2]) || /title="([^"]+)"/i.exec(m[0]) || [])[1];
    if (!raw) {
      var tail = text.slice(re.lastIndex, re.lastIndex + 1500);
      var nx = tail.indexOf('<a ');
      raw = (/<h[234][^>]*>([\s\S]*?)<\/h[234]>/i.exec(nx > 0 ? tail.slice(0, nx) : tail) || [])[1];
    }
    raw = raw || stripTags(m[2]);
    var title = cleanSiteTitle(decodeEntities(raw).replace(/\s+(?:dizi|film)\s*$/i, ''));
    if (!title) continue;
    seen[url] = true;
    out.push({ url: url, title: title, year: yearIn(m[2]) });
  }
  return out;
}

function pvEpisodeIn(html, base, se, ep) {
  var re = /href=["']([^"']*?(?:[-/](\d+)-sezon-(\d+)-bolum|(?:sezon|season)[-_/]?(\d+)[^"']*?(?:bolum|episode)[-_/]?(\d+))(?![0-9])[^"']*)["']/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var s = parseInt(m[2] || m[4], 10);
    var e = parseInt(m[3] || m[5], 10);
    if (s === se && e === ep) return absUrl(decodeEntities(m[1]), base);
  }
  return null;
}

function makePvAdapter(conf) {
  return {
    id: conf.id,
    name: conf.name,
    types: conf.types,

    async run(ctx, req) {
      var bases = candidates(ctx.config, conf.id);
      var details = req.details || {};
      var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
      if (conf.types.indexOf(isTv ? 'tv' : 'movie') === -1) return [];
      var queries = queryVariants(details);
      var se = parseInt(req.season, 10);
      var ep = parseInt(req.episode, 10);
      var playerBase = sourceList(ctx.config, conf.id, 'player')[0] || 'https://pilavyerplay.top';
      for (var b = 0; b < bases.length; b += 1) {
        ctx.base = bases[b].replace(/\/+$/, '');
        var hit = null;
        for (var q = 0; q < queries.length && !hit; q += 1) {
          var s = await ctx.http.get(ctx.base + conf.search + encodeURIComponent(queries[q]), { headers: hfcHeaders(ctx.base + '/') });
          if (s && s.status < 400) hit = pickBest(pvCards(s.text, ctx.base, isTv ? conf.tv : conf.movie), queries, details.year, 0.6);
        }
        if (!hit) continue;
        var pages = [];
        if (isTv) {
          var show = await ctx.http.get(hit.url + (conf.slash ? '/' : ''), { headers: hfcHeaders(ctx.base + '/') });
          var found = show && show.status < 400 ? pvEpisodeIn(show.text, ctx.base, se, ep) : null;
          if (!found) {
            var sp = await ctx.http.get(hit.url + '?sezon=' + se, { headers: hfcHeaders(hit.url) });
            if (sp && sp.status < 400) found = pvEpisodeIn(sp.text, ctx.base, se, ep);
          }
          if (found) pages.push(found);
          var slug = hit.url.split('/').pop();
          (conf.epFallback || ['{show}/sezon-{s}/bolum-{e}']).forEach(function (tpl) {
            var u = tpl.replace('{show}', hit.url).replace('{base}', ctx.base).replace('{slug}', slug).replace('{s}', se).replace('{e}', ep);
            if (pages.indexOf(u) === -1) pages.push(u);
          });
        } else {
          pages = [hit.url, hit.url + '/izle'];
        }
        for (var p = 0; p < pages.length && p < 3; p += 1) {
          var streams = await pilavyerResolve(ctx, pages[p], { siteBase: ctx.base, playerBase: playerBase, name: conf.name });
          if (streams.length) return streams;
        }
      }
      return [];
    }
  };
}

var PV_SITES = [
  { id: 'dizigom', name: 'Dizigom', types: ['movie', 'tv'], search: '/ara?q=', tv: ['diziler', 'dizi'], movie: ['film'], slash: true },
  { id: 'canlidizi', name: 'CanliDizi', types: ['tv'], search: '/ara?q=', tv: ['dizi'] },
  { id: 'ddizimag', name: 'DDizimag', types: ['movie', 'tv'], search: '/ara?q=', tv: ['dizi'], movie: ['film'] },
  { id: 'diziabi', name: 'DiziAbi', types: ['tv'], search: '/ara?q=', tv: ['dizi'], slash: true, epFallback: ['{base}/bolum/{slug}-{s}-sezon-{e}-bolum/', '{show}/sezon-{s}/bolum-{e}'] },
  { id: 'dizibaba', name: 'Dizibaba', types: ['movie'], search: '/ara?q=', movie: ['film'] },
  { id: 'dizibol', name: 'DiziBol', types: ['movie', 'tv'], search: '/?s=', tv: ['series'], movie: ['movie'], epFallback: ['{show}/season/{s}/episode/{e}'] },
  { id: 'dizicehennemi', name: 'DiziCehennemi', types: ['movie', 'tv'], search: '/ara?q=', tv: ['dizi', 'anime'], movie: ['film'] },
  { id: 'diziizle', name: 'Diziizle', types: ['tv'], search: '/ara?q=', tv: ['dizi'] },
  { id: 'dizimom', name: 'DiziMom', types: ['tv'], search: '/ara?q=', tv: ['dizi'] }
];
PV_SITES.forEach(function (c) { ADAPTERS.push(makePvAdapter(c)); });

// ---- filmizle.in / vidpapi getVideo (ortak) ----
// iframe /video/<hash> → POST <köken>/player/index.php?data=<hash>&do=getVideo → securedLink.
async function getVideoResolve(ctx, iframeUrl, pageUrl, opts) {
  opts = opts || {};
  var clean = iframeUrl.split('?')[0].replace(/\/+$/, '');
  var hash = clean.split('/').pop();
  var origin = urlOrigin(clean);
  if (!hash || !origin) return [];
  var res = await ctx.http.postForm(origin + '/player/index.php?data=' + encodeURIComponent(hash) + '&do=getVideo', { hash: hash, r: pageUrl }, {
    headers: { Referer: opts.lowerReferer ? clean.toLowerCase() : iframeUrl, Origin: origin }
  });
  if (!res || res.status >= 400) return [];
  var data;
  try { data = JSON.parse(res.text); } catch (e) { return []; }
  var link = String((data && data.securedLink) || '').replace(/\\\//g, '/').trim();
  if (!/^https?:\/\//i.test(link)) return [];
  var subs = [];
  if (opts.subs !== false) {
    try {
      var emb = await ctx.http.get(iframeUrl, { headers: hfcHeaders(pageUrl) });
      var pool = (unpackAny(emb.text) || '') + '\n' + emb.text;
      (jsonAfter(pool.replace(/\\\//g, '/'), 'tracks', '[') || []).forEach(function (t, i) {
        var kind = String(t && t.kind || '').toLowerCase();
        if (!t || (kind && kind !== 'captions' && kind !== 'subtitles')) return;
        var u = urlJoin(origin + '/', String(t.file || t.url || ''));
        if (/^https?:/i.test(u)) subs.push({ id: 'gv' + i, url: u, language: subLangCode(t.label || t.language), name: t.label || 'Türkçe' });
      });
    } catch (e) { /* altyazısız */ }
  }
  var headers = opts.headers || { 'User-Agent': DEFAULT_UA, 'Referer': iframeUrl };
  return hlsStream(ctx, link, headers, { site: opts.site, audio: opts.audio, subtitles: subs.slice(0, 4) });
}

// ---- dizibox (dizi) ----
// /search/<sorgu>/ → dizi sayfası (a.season-episode) → bölüm → king.php → embed → /embed/sheila/ HLS.

var dizibox = {
  id: 'dizibox',
  name: 'DiziBox',
  types: ['tv'],

  async run(ctx, req) {
    if (!(req.mediaType === 'tv' || req.mediaType === 'series')) return [];
    var bases = candidates(ctx.config, 'dizibox');
    var details = req.details || {};
    var queries = queryVariants(details);
    var se = parseInt(req.season, 10);
    var ep = parseInt(req.episode, 10);
    var epRe = new RegExp('-' + se + '-sezon-' + ep + '-bolum(?![0-9])');
    function links(html) {
      var out = [];
      var re = /<a\b[^>]*>/g;
      var m;
      while ((m = re.exec(String(html || '')))) {
        if (!/season-episode/.test(m[0])) continue;
        var h = /href=["']([^"']+)["']/.exec(m[0]);
        if (h) out.push(absUrl(h[1], ctx.base));
      }
      return out;
    }
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(ctx.base + '/search/' + encodeURIComponent(queries[q]).replace(/%20/g, '+') + '/', { headers: hfcHeaders(ctx.base + '/') });
        if (!s || s.status >= 400) continue;
        var items = [];
        var re = /<article class="detailed-article"[\s\S]*?<h3[^>]*><a href="([^"]+)"[^>]*>([^<]*)/g;
        var m;
        while ((m = re.exec(s.text))) items.push({ url: absUrl(m[1], ctx.base), title: decodeEntities(m[2]).trim() });
        hit = pickBest(items, queries, details.year, 0.6);
      }
      if (!hit) continue;
      var show = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
      if (!show || show.status >= 400) continue;
      var epUrl = links(show.text).filter(function (u) { return epRe.test(u); })[0];
      if (!epUrl) {
        var tab = new RegExp('href=["\']([^"\']*/' + se + '-sezon-[^/"\']+/)["\']').exec(show.text);
        if (tab) {
          var sp = await ctx.http.get(absUrl(tab[1], ctx.base), { headers: hfcHeaders(hit.url) });
          if (sp && sp.status < 400) epUrl = links(sp.text).filter(function (u) { return epRe.test(u); })[0];
        }
      }
      if (!epUrl) continue;
      var page = await ctx.http.get(epUrl, { headers: hfcHeaders(hit.url) });
      var src = page && /id="video-area"[\s\S]*?<iframe[^>]+src="([^"]+)"/.exec(page.text);
      if (!src) continue;
      var player = urlJoin(epUrl, decodeEntities(src[1]));
      if (player.indexOf('king.php') === -1) continue;
      var king = await ctx.http.get(player.replace('king.php?v=', 'king.php?wmode=opaque&v='), { headers: hfcHeaders(epUrl) });
      var inner = king && /id="Player"[\s\S]*?<iframe[^>]+src="([^"]+)"/.exec(king.text);
      if (!inner) continue;
      var embed = urlJoin(epUrl, decodeEntities(inner[1]));
      var stream = embed.replace('/embed/', '/embed/sheila/');
      if (stream === embed) continue;
      var headers = { 'User-Agent': DEFAULT_UA, 'Referer': embed };
      var pl = await ctx.http.get(stream, { headers: headers });
      if (!pl || pl.status >= 400 || pl.text.indexOf('#EXTM3U') === -1) continue;
      return [buildStream({ site: 'DiziBox', url: stream, quality: hlsQuality(pl.text) || '1080p', headers: headers, kind: 'hls' })];
    }
    return [];
  }
};

ADAPTERS.push(dizibox);

// ---- dizisol (film + dizi) ----
// TMDB kimliğiyle /api/movies/by-tmdb → workers.dev kaynakları → /api/playback/<sağlayıcı> imzalı adres.

function dsProvider(cfg, origin) {
  var low = String(origin || '').replace(/\/+$/, '').toLowerCase();
  if (cfg && cfg.providers) {
    for (var k in cfg.providers) {
      var list = cfg.providers[k] || [];
      for (var i = 0; i < list.length; i += 1) if (String(list[i]).replace(/\/+$/, '').toLowerCase() === low) return k;
    }
  }
  var host = low.replace(/^https?:\/\//, '').split('/')[0];
  var map = [['load-mixi', 'load-mixi'], ['closeload', 'closeload'], ['cortina', 'cortina'], ['rapid', 'rapidrame'], ['dizipal', 'dizipal3008'], ['dizilla', 'dizilla'], ['ydx', 'ydx'], ['videoplays', 'videoplays'], ['filmekseni', 'filmekseni']];
  for (var j = 0; j < map.length; j += 1) if (host.indexOf(map[j][0]) === 0) return map[j][1];
  return 'load-mixi';
}

var dizisol = {
  id: 'dizisol',
  name: 'DiziSol',
  types: ['movie', 'tv'],
  provider: dsProvider,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'dizisol');
    if (!req.tmdbId || !/^\d+$/.test(String(req.tmdbId))) return [];
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var q = isTv ? '?season=' + parseInt(req.season, 10) + '&episode=' + parseInt(req.episode, 10) + '&type=tv' : '?type=movie';
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b].replace(/\/+$/, '');
      var detail;
      try { detail = JSON.parse((await ctx.http.get(base + '/api/movies/by-tmdb/' + req.tmdbId + q, { headers: { Accept: 'application/json', Referer: base + '/' } })).text); } catch (e) { continue; }
      if (!detail) continue;
      var cands = [];
      var seen = {};
      if (detail.m3u8Url && /workers\.dev/.test(detail.m3u8Url)) { seen[detail.m3u8Url] = true; cands.push({ url: detail.m3u8Url, sourceId: null }); }
      (detail.sources || []).forEach(function (s) {
        if (!s || s.isActive === false || !/^https?:/i.test(s.m3u8Url || '') || seen[s.m3u8Url] || !/workers\.dev/.test(s.m3u8Url)) return;
        seen[s.m3u8Url] = true;
        cands.push({ url: s.m3u8Url, sourceId: s.id || null });
      });
      if (!cands.length) continue;
      var cfg = null;
      try { cfg = JSON.parse((await ctx.http.post(base + '/api/playback/load-mixi/config', '', { headers: { Referer: base + '/' } })).text); } catch (e) { /* varsayılan */ }
      var out = [];
      for (var i = 0; i < cands.length && i < 2; i += 1) {
        try {
          var org = urlOrigin(cands[i].url);
          var provider = dsProvider(cfg, org);
          var bound = !cfg || !cfg.ipBindingOrigins || cfg.ipBindingOrigins.some(function (o) { return String(o).replace(/\/+$/, '').toLowerCase() === org.toLowerCase(); });
          var proof = '';
          if (bound) {
            try { proof = JSON.parse((await ctx.http.get(org + '/viewer-proof')).text).proof || ''; } catch (e) { proof = ''; }
          }
          var payload = { movieId: detail.id || 0, playUrl: cands[i].url };
          if (cands[i].sourceId) payload.sourceId = cands[i].sourceId;
          if (proof) payload.networkProof = proof;
          var tr = await ctx.http.post(base + '/api/playback/' + provider, JSON.stringify(payload), {
            headers: { 'Content-Type': 'application/json', 'x-playback-intent': provider + '-v1', Referer: base + '/' }
          });
          var ticket = JSON.parse(tr.text);
          if (!ticket || !/^https?:/i.test(ticket.playUrl || '')) continue;
          var subs = [];
          if (/^https?:/i.test(ticket.subtitleTr || '')) subs.push({ id: 'tr', url: ticket.subtitleTr, language: 'tr', name: 'Türkçe' });
          if (/^https?:/i.test(ticket.subtitleEn || '')) subs.push({ id: 'en', url: ticket.subtitleEn, language: 'en', name: 'English' });
          out = out.concat(await hlsStream(ctx, ticket.playUrl, { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, { site: 'DiziSol', audio: provider, subtitles: subs }));
        } catch (e) { /* sıradaki kaynak */ }
      }
      if (out.length) return dedupeStreams(out);
    }
    return [];
  }
};

ADAPTERS.push(dizisol);

// ---- dizilla (dizi) ----
// /ara?q= (a.pcard aria-label) → dizi sayfası JSON-LD (TVSeries bölümleri) → bölüm "sources":[…] →
// her oynatıcı NP_CONFIG (dizilla.now refereriyle).

var dizilla = {
  id: 'dizilla',
  name: 'Dizilla',
  types: ['tv'],

  async run(ctx, req) {
    if (!(req.mediaType === 'tv' || req.mediaType === 'series')) return [];
    var bases = candidates(ctx.config, 'dizilla');
    var details = req.details || {};
    var queries = queryVariants(details);
    var se = parseInt(req.season, 10);
    var ep = parseInt(req.episode, 10);
    var playerRef = sourceList(ctx.config, 'dizilla', 'player')[0] || 'https://dizilla.now/';
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(ctx.base + '/ara?q=' + encodeURIComponent(queries[q]) + '&page=1', { headers: hfcHeaders(ctx.base + '/') });
        if (!s || s.status >= 400) continue;
        var items = [];
        var re = /<a[^>]*class="[^"]*pcard[^"]*"[^>]*>/g;
        var m;
        while ((m = re.exec(s.text))) {
          var href = /href="([^"]*)"/.exec(m[0]);
          var label = /aria-label="([^"]*)"/.exec(m[0]);
          if (href && label) items.push({ url: absUrl(href[1], ctx.base), title: decodeEntities(label[1]).split(',')[0].trim() });
        }
        hit = pickBest(items, queries, details.year, 0.6);
      }
      if (!hit) continue;
      var show = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
      if (!show || show.status >= 400) continue;
      var epUrl = null;
      var lre = /<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g;
      var lm;
      while ((lm = lre.exec(show.text)) && !epUrl) {
        var obj;
        try { obj = JSON.parse(lm[1]); } catch (e) { continue; }
        if (!obj || obj['@type'] !== 'TVSeries') continue;
        var seasons = obj.containsSeason || [];
        if (!Array.isArray(seasons)) seasons = [seasons];
        seasons.forEach(function (sn, si) {
          var sno = parseInt(sn.seasonNumber, 10) || si + 1;
          (sn.episode || []).forEach(function (e, ei) {
            if (!epUrl && e && e.url && sno === se && (parseInt(e.episodeNumber, 10) || ei + 1) === ep) epUrl = e.url;
          });
        });
      }
      if (!epUrl) continue;
      var page = await ctx.http.get(absUrl(epUrl, ctx.base), { headers: hfcHeaders(hit.url) });
      if (!page || page.status >= 400) continue;
      var list = jsonAfter(page.text.replace(/\\"/g, '"'), '"sources":', '[') || [];
      var out = [];
      for (var i = 0; i < list.length && i < 4; i += 1) {
        var it = list[i];
        if (!it || it.trailer || !/^https?:/i.test(String(it.src || ''))) continue;
        try {
          var pr = await ctx.http.get(it.src, { headers: hfcHeaders(playerRef) });
          if (!pr || pr.status >= 400) continue;
          var h = parseInt((/(\d{3,4})/.exec(String(it.quality || '')) || [])[1], 10);
          out = out.concat(await parseEmbedPage(ctx, it.src, pr.text, {
            site: 'Dizilla', npReferer: it.src, quality: h ? h + 'p' : '',
            audio: [it.langLabel || it.lang, it.name].filter(Boolean).join(' · ')
          }));
        } catch (e) { /* sıradaki */ }
      }
      if (out.length) return dedupeStreams(out);
    }
    return [];
  }
};

ADAPTERS.push(dizilla);

// ---- fullhdfilmizlesene (film) ----
// /arama/<sorgu> (li.film) → film sayfası `var scx = {…}` → rot13+base64 gömme adresleri →
// rapidvid (atomCodecTelemetry / _p8 / jwSetup.sources av(…)) ya da doğrudan m3u8.

function fhdAvDecode(value) {
  var first = base64Latin1(String(value || '').split('').reverse().join(''));
  var salt = 'K9L';
  var shifted = '';
  for (var i = 0; i < first.length; i += 1) {
    shifted += String.fromCharCode(first.charCodeAt(i) - ((salt.charCodeAt(i % salt.length) % 5) + 1));
  }
  return base64Latin1(shifted);
}

function fhdCards(html) {
  var out = [];
  var re = /<li class="film">([\s\S]*?)<\/li>/g;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var href = (/<a class="tt" href="([^"]+)"/.exec(m[1]) || /href="([^"]+)"/.exec(m[1]) || [])[1];
    if (!href) continue;
    var local = (/<span class="film-title">([^<]*)</.exec(m[1]) || />([^<]*) izle</.exec(m[1]) || [])[1] || '';
    var orig = (/<span class="kt">([^<]*)</.exec(m[1]) || [])[1] || '';
    var yr = (/<span class="film-yil">(\d{4})</.exec(m[1]) || [])[1];
    out.push({ url: href, title: decodeEntities(local).trim(), altTitle: decodeEntities(orig).trim(), year: yr ? parseInt(yr, 10) : null });
  }
  return out;
}

async function fhdAtom(ctx, embed, base) {
  var res = await ctx.http.get(embed, { headers: hfcHeaders(base + '/') });
  if (!res || res.status >= 400) return null;
  var html = res.text;
  var tele = {};
  try { tele = JSON.parse((/atomCodecTelemetry=(\{[\s\S]*?\});/.exec(html) || [])[1] || '{}'); } catch (e) { tele = {}; }
  var p8 = null;
  var p8Raw = /window\._p8\s*=\s*['"]([^'"]+)['"]/.exec(html);
  if (p8Raw) { try { p8 = JSON.parse(fhdAvDecode(p8Raw[1])); } catch (e) { p8 = null; } }
  var sources = (/jwSetup\.sources\s*=\s*(\[[\s\S]*?\]);/.exec(html) || [])[1];
  var enc = sources ? (/av\('([^']+)'\)/.exec(sources) || [])[1] : null;
  var plain = sources ? (/"file"\s*:\s*"([^"]+)"/.exec(sources) || [])[1] : null;
  var stream = /^http/.test(tele.h264 || '') ? tele.h264 : /^http/.test(tele.av1 || '') ? tele.av1 :
    p8 && /^http/.test(p8.cm || '') ? p8.cm : p8 && /^http/.test(p8.tm || '') ? p8.tm : enc ? fhdAvDecode(enc) : plain;
  if (!/^http/.test(stream || '')) return null;
  var tracks = p8 && Array.isArray(p8.ct) ? p8.ct : null;
  if (!tracks) { try { tracks = JSON.parse((/jwSetup\.tracks\s*=\s*(\[[\s\S]*?\]);/.exec(html) || [])[1] || '[]'); } catch (e) { tracks = []; } }
  var subs = [];
  (tracks || []).forEach(function (t, i) { if (t && t.file && subs.length < 4) subs.push({ id: 'fhd' + i, url: t.file, language: subLangCode(t.label), name: t.label || 'Altyazı' }); });
  return { url: stream.replace(/\\\//g, '/'), subtitles: subs };
}

var fullhdfilmizlesene = {
  id: 'fullhdfilmizlesene',
  name: 'FullHDFilmizlesene',
  types: ['movie'],
  cards: fhdCards,
  avDecode: fhdAvDecode,

  async run(ctx, req) {
    if (req.mediaType === 'tv' || req.mediaType === 'series') return [];
    var bases = candidates(ctx.config, 'fullhdfilmizlesene');
    var details = req.details || {};
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(ctx.base + '/arama/' + encodeURIComponent(queries[q]).replace(/%20/g, '+'), { headers: hfcHeaders(ctx.base + '/') });
        if (s && s.status < 400) hit = pickBest(fhdCards(s.text).map(function (c) { c.url = absUrl(c.url, ctx.base); return c; }), queries, details.year, 0.6);
      }
      if (!hit) continue;
      var page = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
      if (!page || page.status >= 400) continue;
      var scx;
      try { scx = JSON.parse((/var scx = (\{[\s\S]*?\});/.exec(page.text) || [])[1]); } catch (e) { continue; }
      var jobs = [];
      Object.keys(scx || {}).forEach(function (key) {
        var src = scx[key];
        if (!src || !src.sx || !src.sx.t) return;
        var entries = Array.isArray(src.sx.t) ? src.sx.t : Object.keys(src.sx.t).map(function (k) { return src.sx.t[k]; });
        var label = base64Latin1(src.tt || '').trim() || key;
        entries.forEach(function (e) { jobs.push({ embed: base64Latin1(rot13(String(e || ''))), label: label }); });
      });
      var out = [];
      for (var j = 0; j < jobs.length && j < 6; j += 1) {
        var emb = jobs[j].embed;
        if (!/^https?:/i.test(emb)) continue;
        try {
          var headers = { 'User-Agent': DEFAULT_UA, 'Referer': hit.url };
          if (emb.indexOf('.m3u8') !== -1) { out = out.concat(await hlsStream(ctx, emb, headers, { site: 'FullHDFilmizlesene', audio: jobs[j].label })); continue; }
          if (emb.indexOf('rapidvid.') === -1) continue;
          var at = await fhdAtom(ctx, emb, ctx.base);
          if (at) out = out.concat(await hlsStream(ctx, at.url, headers, { site: 'FullHDFilmizlesene', audio: jobs[j].label, subtitles: at.subtitles }));
        } catch (e) { /* sıradaki */ }
      }
      if (out.length) return dedupeStreams(out);
    }
    return [];
  }
};

ADAPTERS.push(fullhdfilmizlesene);

// ---- jetfilmizle (film) ----
// /arama?q= → film sayfası film_id + data-player-group / data-source-index → POST /jetplayer →
// iframe (playerx, videopark apollo/go, vidmoly, genel).

async function jetPlayer(ctx, url, referer, label) {
  var opts = { referer: referer, site: 'JetFilmizle', audio: label };
  if (url.indexOf('videopark.top/apollo/') !== -1) {
    var id = /[?&]id=([^&]+)/.exec(url);
    if (!id) return [];
    var base = url.replace(/[?#].*$/, '');
    var r = await ctx.http.postForm(base + 'get_video.php', { id: decodeURIComponent(id[1]) }, { headers: { Referer: url } });
    var hls = r && /"hlsUrl"\s*:\s*"([^"]+)"/.exec(r.text);
    return hls ? hlsStream(ctx, urlJoin(base, hls[1].replace(/\\\//g, '/')), { 'User-Agent': DEFAULT_UA, 'Referer': url }, opts) : [];
  }
  if (url.indexOf('playerx.info') !== -1) {
    var px = await ctx.http.get(url, { headers: hfcHeaders(referer) });
    if (!px || px.status >= 400) return [];
    var cfg = (/var\s+initialPlayback\s*=\s*(\{[\s\S]*?\});/.exec(px.text) || [])[1] || px.text;
    var st = (/"sources"\s*:\s*\[\s*\{\s*"file"\s*:\s*"([^"]+)"/.exec(cfg) || /"file"\s*:\s*"([^"]+\.(?:m3u8|mp4)[^"]*)"/.exec(cfg) || [])[1];
    if (!st) return [];
    var full = urlJoin('https://playerx.info/', st.replace(/\\\//g, '/'));
    var ph = { 'User-Agent': DEFAULT_UA, 'Referer': 'https://playerx.info/' };
    return /\.mp4(\?|$)/i.test(full) ? [fileStream(full, ph, opts)] : hlsStream(ctx, full, ph, opts);
  }
  return resolveEmbed(ctx, url, opts);
}

var jetfilmizle = {
  id: 'jetfilmizle',
  name: 'JetFilmizle',
  types: ['movie'],

  async run(ctx, req) {
    if (req.mediaType === 'tv' || req.mediaType === 'series') return [];
    var bases = candidates(ctx.config, 'jetfilmizle');
    var details = req.details || {};
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(ctx.base + '/arama?q=' + encodeURIComponent(queries[q].replace(/^(?:the|a|an)\s+/i, '')), { headers: hfcHeaders(ctx.base + '/') });
        if (!s || s.status >= 400) continue;
        var items = [];
        var re = /<a href="([^"]*\/film\/[^"]+)"[^>]*title="([^"]*)"/g;
        var m;
        while ((m = re.exec(s.text))) items.push({ url: absUrl(m[1], ctx.base), title: cleanSiteTitle(decodeEntities(m[2])), year: yearIn(m[2]) });
        hit = pickBest(items, queries, details.year, 0.6);
      }
      if (!hit) continue;
      var page = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
      if (!page || page.status >= 400) continue;
      var filmId = (/input[^>]*name=["']?film_id["']?[^>]*value=["']([^"']+)/i.exec(page.text) || /input[^>]*value=["']([^"']+)["'][^>]*name=["']?film_id/i.exec(page.text) || [])[1];
      if (!filmId) continue;
      var groups = [];
      var gre = /data-player-group="([^"]*)"/g;
      var gm;
      while ((gm = gre.exec(page.text))) groups.push({ type: gm[1], at: gm.index });
      var slots = [];
      groups.forEach(function (g, gi) {
        var chunk = page.text.slice(g.at, gi < groups.length - 1 ? groups[gi + 1].at : page.text.length);
        var bre = /data-source-index="(\d+)"[^>]*>\s*([^<]*)/g;
        var bm;
        while ((bm = bre.exec(chunk))) slots.push({ type: g.type, index: bm[1], label: bm[2].trim() });
      });
      var out = [];
      for (var i = 0; i < slots.length && i < 6; i += 1) {
        try {
          var jp = await ctx.http.postForm(ctx.base + '/jetplayer', { film_id: filmId, source_index: slots[i].index, player_type: slots[i].type }, { headers: { Referer: hit.url } });
          var ifr = jp && /<iframe[^>]+src=['"]([^'"]+)/.exec(jp.text);
          if (!ifr) continue;
          out = out.concat(await jetPlayer(ctx, absUrl(decodeEntities(ifr[1]), ctx.base), hit.url, [slots[i].type, slots[i].label].filter(Boolean).join(' · ')));
        } catch (e) { /* sıradaki */ }
      }
      if (out.length) return dedupeStreams(out);
    }
    return [];
  }
};

ADAPTERS.push(jetfilmizle);

// ---- kultfilmler (film) ----
// /?s= (a.mcard) ya da admin-ajax kf_live_search → film sayfası #kf-srcdata (iframe'ler) →
// vidpapi getVideo → securedLink.

var kultfilmler = {
  id: 'kultfilmler',
  name: 'KultFilmler',
  types: ['movie'],

  async run(ctx, req) {
    if (req.mediaType === 'tv' || req.mediaType === 'series') return [];
    var bases = candidates(ctx.config, 'kultfilmler');
    var details = req.details || {};
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(ctx.base + '/?s=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(ctx.base + '/') });
        var items = [];
        if (s && s.status < 400) {
          var re = /<a[^>]+class="[^"]*\bmcard\b[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
          var m;
          while ((m = re.exec(s.text))) {
            var t = (/<h3[^>]*>([^<]+)<\/h3>/i.exec(m[2]) || /alt="([^"]+)"/i.exec(m[2]) || [])[1];
            if (t) items.push({ url: absUrl(m[1], ctx.base), title: cleanSiteTitle(decodeEntities(t)), year: yearIn(stripTags(m[2])) });
          }
        }
        hit = pickBest(items, queries, details.year, 0.6);
        if (!hit) {
          try {
            var lj = JSON.parse((await ctx.http.get(ctx.base + '/wp-admin/admin-ajax.php?action=kf_live_search&q=' + encodeURIComponent(queries[q]), { headers: { Referer: ctx.base + '/' } })).text);
            hit = pickBest((lj.data || []).filter(function (it) { return it && it.type === 'Film' && it.url; }).map(function (it) {
              return { url: absUrl(it.url, ctx.base), title: it.title, year: it.year ? parseInt(it.year, 10) : null };
            }), queries, details.year, 0.6);
          } catch (e) { /* bulunamadı */ }
        }
      }
      if (!hit) continue;
      var page = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
      if (!page || page.status >= 400) continue;
      var embeds = [];
      try {
        (JSON.parse((/<script[^>]+id="kf-srcdata"[^>]*>([\s\S]*?)<\/script>/i.exec(page.text) || [])[1] || '[]') || []).forEach(function (it) {
          var src = /src=["']([^"']+)["']/i.exec(String(it && it.html || ''));
          if (src) embeds.push({ url: urlJoin(hit.url, src[1]), label: String(it.langLabel || '').trim() });
        });
      } catch (e) { /* yedek iframe */ }
      if (!embeds.length) {
        var fb = /<iframe[^>]+src=["']([^"']*vidpapi[^"']*)["']/i.exec(page.text);
        if (fb) embeds.push({ url: urlJoin(hit.url, fb[1]), label: '' });
      }
      var out = [];
      for (var i = 0; i < embeds.length && i < 6; i += 1) {
        try { out = out.concat(await getVideoResolve(ctx, embeds[i].url, hit.url, { site: 'KultFilmler', audio: embeds[i].label })); } catch (e) { /* sıradaki */ }
      }
      if (out.length) return dedupeStreams(out);
    }
    return [];
  }
};

ADAPTERS.push(kultfilmler);

// ===== Parti 2 =====

// ---- Genel site yapısı ----
// Arama sayfası → başlığı eşleşen kart → (dizide) bölüm bağlantısı → sayfadaki
// iframe / data-* oynatıcıları (FirePlayer, vidmoly, ok.ru, NP_CONFIG, vidrame…).

var GEN_SKIP = /\/(?:tag|etiket|kategori|category|tur|turler|yil|yillar|oyuncu|oyuncular|yonetmen|ulke|page|sayfa|wp-[a-z]+|feed|author|uye|giris|kayit|iletisim|dmca|hakkimizda|sitemap)\b/i;

function genCards(html, base, segs) {
  var out = [];
  var seen = {};
  var host = (urlParts(base) || {}).hostname || '';
  var re = /<a\b([^>]*?)href=["']([^"'#]+)["']([^>]*)>([\s\S]*?)<\/a>/gi;
  var m;
  var text = String(html || '');
  while ((m = re.exec(text))) {
    var url = absUrl(decodeEntities(m[2]), base).replace(/[?#].*$/, '');
    var p = urlParts(url);
    if (!p || p.hostname.replace(/^www\./, '') !== host.replace(/^www\./, '')) continue;
    if (p.pathname.length < 3 || GEN_SKIP.test(p.pathname)) continue;
    if (segs && segs.length && !new RegExp('/(?:' + segs.join('|') + ')/', 'i').test(p.pathname)) continue;
    var attrs = m[1] + ' ' + m[3];
    var raw = (/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i.exec(m[4]) || /title=["']([^"']{2,200})["']/i.exec(attrs) || /alt=["']([^"']{2,200})["']/i.exec(m[4]) || [])[1] || stripTags(m[4]);
    var title = cleanSiteTitle(decodeEntities(raw || '').replace(/\s+(?:dizi|film)\s*$/i, ''));
    if (!title || title.length > 150) continue;
    var key = url.replace(/\/+$/, '');
    if (seen[key]) continue;
    seen[key] = true;
    out.push({ url: url, title: title, year: yearIn(raw) || yearIn(m[4]), slugTitle: p.pathname.split('/').filter(Boolean).pop().replace(/-(?:izle|hd|full|turkce|dublaj|altyazili).*$/, '').replace(/-/g, ' ') });
  }
  return out;
}

function genEpisodeIn(html, base, se, ep, allowBare) {
  var text = String(html || '');
  var hit = pvEpisodeIn(text, base, se, ep);
  if (hit) return hit;
  var re = /href=["']([^"']*?\/(\d+)-sezon\/(\d+)-bolum(?![0-9])[^"']*)["']/gi;
  var m;
  while ((m = re.exec(text))) if (parseInt(m[2], 10) === se && parseInt(m[3], 10) === ep) return absUrl(m[1], base);
  if (allowBare && se === 1) {
    var re2 = /href=["']([^"']*?[-/](\d+)-bolum(?![0-9])[^"']*)["']/gi;
    while ((m = re2.exec(text))) if (parseInt(m[2], 10) === ep && !/sezon/i.test(m[1])) return absUrl(m[1], base);
  }
  return null;
}

async function genPlay(ctx, pageUrl, referer, site, audio) {
  var page = await ctx.http.get(pageUrl, { headers: hfcHeaders(referer) });
  if (!page || page.status >= 400 || looksBlocked(page.text)) return [];
  var streams = await resolveEmbeds(ctx, pageEmbeds(page.text, pageUrl), { referer: pageUrl, site: site, audio: audio }, 4);
  if (!streams.length) streams = await parseEmbedPage(ctx, pageUrl, page.text, { site: site, audio: audio, depth: 1 });
  return streams;
}

function makeGenericAdapter(conf) {
  return {
    id: conf.id,
    name: conf.name,
    types: conf.types,
    generic: true,

    async run(ctx, req) {
      var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
      if (conf.types.indexOf(isTv ? 'tv' : 'movie') === -1) return [];
      var bases = candidates(ctx.config, conf.id);
      var details = req.details || {};
      var queries = queryVariants(details);
      var se = parseInt(req.season, 10);
      var ep = parseInt(req.episode, 10);
      var segs = isTv ? conf.tv : conf.movie;
      for (var b = 0; b < bases.length; b += 1) {
        ctx.base = bases[b].replace(/\/+$/, '');
        var hit = null;
        for (var q = 0; q < queries.length && !hit; q += 1) {
          var term = conf.plus ? encodeURIComponent(queries[q]).replace(/%20/g, '+') : encodeURIComponent(queries[q]);
          var s = await ctx.http.get(ctx.base + conf.search + term, { headers: hfcHeaders(ctx.base + '/') });
          if (s && s.status < 400 && !looksBlocked(s.text)) hit = pickBest(genCards(s.text, ctx.base, segs), queries, details.year, 0.7);
        }
        if (!hit) continue;
        var target = hit.url;
        if (isTv) {
          var show = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
          if (!show || show.status >= 400) continue;
          target = genEpisodeIn(show.text, ctx.base, se, ep, conf.bareEpisodes);
          if (!target) {
            var sp = await ctx.http.get(hit.url.replace(/\/+$/, '') + (hit.url.indexOf('?') === -1 ? '/?sezon=' : '&sezon=') + se, { headers: hfcHeaders(hit.url) });
            if (sp && sp.status < 400) target = genEpisodeIn(sp.text, ctx.base, se, ep, conf.bareEpisodes);
          }
          if (!target) continue;
        }
        var streams = await genPlay(ctx, target, hit.url, conf.name);
        if (streams.length) return dedupeStreams(streams);
      }
      return [];
    }
  };
}

var GEN_SITES = [
  // filmler
  { id: 'buzfilmizle', name: 'BuzFilmizle', types: ['movie'], search: '/?s=' },
  { id: 'zipfilmizle', name: 'ZipFilmizle', types: ['movie'], search: '/?s=' },
  { id: 'sinezy', name: 'Sinezy', types: ['movie'], search: '/arama/?s=' },
  { id: 'bicaps', name: 'BiCaps', types: ['movie'], search: '/?s=' },
  { id: 'filmdozu', name: 'FilmDozu', types: ['movie'], search: '/ara?q=', movie: ['film'] },
  { id: 'filmifullizle', name: 'FilmiFullizle', types: ['movie'], search: '/?s=' },
  { id: 'hdfilmizlebiz', name: 'HDFilmizle (biz)', types: ['movie'], search: '/ara?q=', movie: ['film'] },
  { id: 'filmkovasi', name: 'FilmKovasi', types: ['movie'], search: '/?s=' },
  { id: 'izlefilm', name: 'IzleFilm', types: ['movie'], search: '/arama?q=', movie: ['film'] },
  { id: 'kralfilmizle', name: 'KralFilmizle', types: ['movie'], search: '/?s=' },
  { id: 'lovefilm', name: 'LoveFilm', types: ['movie'], search: '/?s=' },
  { id: 'netfilmizle', name: 'NetFilmizle', types: ['movie'], search: '/arama/?s=' },
  { id: 'onlinefilmizle', name: 'OnlineFilmizle', types: ['movie'], search: '/?s=', movie: ['film'] },
  { id: 'webfilmizle', name: 'WebFilmizle', types: ['movie'], search: '/?s=' },
  { id: 'filmcibaba', name: 'FilmciBaba', types: ['movie'], search: '/?s=' },
  { id: 'venusfilmizle', name: 'VenusFilmizle', types: ['movie'], search: '/ara?q=' },
  { id: 'filmgecesi', name: 'FilmGecesi', types: ['movie', 'tv'], search: '/arama/?s=' },
  // diziler
  { id: 'dizidad', name: 'DiziDad', types: ['tv'], search: '/?s=', bareEpisodes: true },
  { id: 'dizican', name: 'DiziCan', types: ['tv'], search: '/?s=' },
  { id: 'dizifon', name: 'DiziFon', types: ['tv'], search: '/?s=' },
  { id: 'dizikutusu', name: 'DiziKutusu', types: ['tv'], search: '/?s=' },
  { id: 'dizirella', name: 'Dizirella', types: ['tv'], search: '/?s=' },
  { id: 'dizilab', name: 'Dizilab', types: ['tv'], search: '/?s=', tv: ['dizi'] },
  { id: 'trdiziizle', name: 'TrDiziIzle', types: ['tv'], search: '/?s=', tv: ['diziler'] },
  { id: 'zdizi', name: 'ZDizi', types: ['movie', 'tv'], search: '/?s=' },
  { id: 'dizilife', name: 'DiziLife', types: ['movie', 'tv'], search: '/ara?q=', tv: ['dizi'], movie: ['film'] },
  { id: 'webdramaturkey', name: 'WebDramaTurkey', types: ['movie', 'tv'], search: '/arama/', tv: ['dizi', 'anime'], movie: ['film'] },
  // Asya
  { id: 'koreanturk', name: 'KoreanTurk', types: ['tv'], search: '/?s=', bareEpisodes: true },
  { id: 'dizikorea', name: 'DiziKorea', types: ['tv'], search: '/ara?q=', bareEpisodes: true },
  { id: 'asyafanatikleri', name: 'AsyaFanatikleri', types: ['movie', 'tv'], search: '/ara?q=', bareEpisodes: true },
  { id: 'asyadizi', name: 'AsyaDizi', types: ['movie', 'tv'], search: '/?s=', bareEpisodes: true },
  { id: 'asyadizileriizle', name: 'AsyaDizileriIzle', types: ['movie', 'tv'], search: '/?s=', bareEpisodes: true },
  { id: 'asyamax', name: 'AsyaMax', types: ['movie', 'tv'], search: '/?s=', bareEpisodes: true },
  { id: 'asyafilmizle', name: 'AsyaFilmizle', types: ['movie', 'tv'], search: '/?s=', bareEpisodes: true },
  { id: 'birasyadizi', name: 'BirAsyaDizi', types: ['movie', 'tv'], search: '/?s=', bareEpisodes: true },
  { id: 'asyaanimeleri', name: 'AsyaAnimeleri', types: ['tv'], search: '/?s=', bareEpisodes: true },
  { id: 'asyawatch', name: 'AsyaWatch', types: ['movie', 'tv'], search: '/ara?q=', bareEpisodes: true }
];
GEN_SITES.forEach(function (c) { ADAPTERS.push(makeGenericAdapter(c)); });

// sinemakolik: "bx" altyapısı (/px).
ADAPTERS.push(makeBxAdapter({ id: 'sinemakolik', name: 'Sinemakolik', searchPaths: ['/arama?q='] }));

// ---- DiziPal tipi siteler (dizipal, selcukflix, diziroll, dizist, 720pizle) ----
// Arama: POST /api/mj {action:searchContent} ya da cKey/cValue formlu /bg/searchcontent.
// Sonuç used_slug → sayfa → bölüm → iframe oynatıcı (NP_CONFIG, nm.php iş kanıtı).

async function dpcSearch(ctx, conf, term) {
  if (conf.api === 'mj') {
    var r = await ctx.http.post(ctx.base + '/api/mj', JSON.stringify({ action: 'searchContent', params: [term] }), {
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/plain, */*', Origin: ctx.base, Referer: ctx.base + '/' }
    });
    try { return JSON.parse(r.text).result || []; } catch (e) { return []; }
  }
  var home = await ctx.http.get(ctx.base + (conf.boot || '/'), { headers: hfcHeaders(ctx.base + '/') });
  if (!home || home.status >= 400) return [];
  var cookies = cookieHeader(home.setCookie);
  var html = home.text;
  var cKey = (/name=["']?cKey["']?[^>]*value=["']([^"']+)["']/.exec(html) || [])[1];
  var cValue = (/name=["']?cValue["']?[^>]*value=["']([^"']+)["']/.exec(html) || [])[1];
  var appKey = (/window\.appCKey\s*=\s*'([^']+)'/.exec(html) || [])[1];
  if (!cKey || !cValue) return [];
  var headers = { Accept: 'application/json, text/javascript, */*; q=0.01', Origin: ctx.base, Referer: ctx.base + (conf.boot || '/') };
  if (appKey) headers['x-global-ckey'] = appKey;
  if (cookies) headers.Cookie = cookies;
  var res = await ctx.http.postForm(ctx.base + (conf.api === 'fulltext' ? '/bg/searchcontentfulltext' : '/bg/searchcontent'), { cKey: cKey, cValue: cValue, searchTerm: term }, { headers: headers });
  try {
    var data = (JSON.parse(res.text) || {}).data || {};
    return data.state ? (data.result || []) : [];
  } catch (e) { return []; }
}

function makeDpcAdapter(conf) {
  return {
    id: conf.id,
    name: conf.name,
    types: conf.types,

    async run(ctx, req) {
      var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
      if (conf.types.indexOf(isTv ? 'tv' : 'movie') === -1) return [];
      var bases = candidates(ctx.config, conf.id);
      var details = req.details || {};
      var queries = queryVariants(details);
      var se = parseInt(req.season, 10);
      var ep = parseInt(req.episode, 10);
      for (var b = 0; b < bases.length; b += 1) {
        ctx.base = bases[b].replace(/\/+$/, '');
        var hit = null;
        for (var q = 0; q < queries.length && !hit; q += 1) {
          var rows = [];
          try { rows = await dpcSearch(ctx, conf, queries[q]); } catch (e) { rows = []; }
          var items = rows.filter(function (r) { return r && r.used_slug; }).map(function (r) {
            var slug = String(r.used_slug).replace(/^\/+/, '');
            return { url: ctx.base + '/' + slug, title: r.object_name, imdb: r.object_related_imdb_id, series: /^dizi\//.test(slug) };
          }).filter(function (it) { return conf.api === 'fulltext' ? true : it.series === isTv; });
          hit = items.filter(function (it) { return details.imdbId && it.imdb === details.imdbId; })[0] || pickBest(items, queries, details.year, 0.7);
        }
        if (!hit) continue;
        var target = hit.url;
        if (isTv) {
          var show = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
          target = show && show.status < 400 ? genEpisodeIn(show.text, ctx.base, se, ep, false) : null;
          if (!target) continue;
        }
        var streams = await genPlay(ctx, target, hit.url, conf.name);
        if (streams.length) return dedupeStreams(streams);
      }
      return [];
    }
  };
}

[
  { id: 'dizipal', name: 'DiziPal', types: ['movie', 'tv'], api: 'mj' },
  { id: 'selcukflix', name: 'SelcukFlix', types: ['movie', 'tv'], api: 'mj' },
  { id: 'diziroll', name: 'DiziRoll', types: ['tv'], api: 'bg' },
  { id: 'dizist', name: 'Dizist', types: ['tv'], api: 'bg', boot: '/arsiv/' },
  { id: 'p720pizle', name: '720pIzle', types: ['movie'], api: 'fulltext' }
].forEach(function (c) { ADAPTERS.push(makeDpcAdapter(c)); });

// ===== Parti 3 =====

// ---- sezonlukdizi (dizi) ----
// /ajax/arama.asp → /bolumler/<ad> tablosu (…-S-sezon-E-bolum….html) → bölüm #dilsec data-id →
// dataAlternatif22.asp (dil 1 altyazı, 0 dublaj) → dataEmbed22.asp → gömme.

var sezonlukdizi = {
  id: 'sezonlukdizi',
  name: 'SezonlukDizi',
  types: ['tv'],

  async run(ctx, req) {
    if (!(req.mediaType === 'tv' || req.mediaType === 'series')) return [];
    var bases = candidates(ctx.config, 'sezonlukdizi');
    var details = req.details || {};
    var queries = queryVariants(details);
    var se = parseInt(req.season, 10);
    var ep = parseInt(req.episode, 10);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        try {
          var ar = await ctx.http.postForm(ctx.base + '/ajax/arama.asp', { q: queries[q] }, { headers: { Referer: ctx.base + '/' } });
          var res = JSON.parse(ar.text).results;
          var list = (res && res.diziler && res.diziler.results) || [];
          hit = pickBest(list.filter(function (x) { return x && x.url; }).map(function (x) {
            return { url: absUrl(x.url, ctx.base), title: String(x.title || '').replace(/\s*\(\d{4}\)\s*$/, '').trim(), year: yearIn(x.title) };
          }), queries, details.year, 0.6);
        } catch (e) { /* sıradaki sorgu */ }
      }
      if (!hit) continue;
      var slug = hit.url.replace(/\/+$/, '').split('/').pop();
      var tbl = await ctx.http.get(ctx.base + '/bolumler/' + slug, { headers: hfcHeaders(hit.url) });
      if (!tbl || tbl.status >= 400) continue;
      var epUrl = null;
      var re = /href=['"]([^'"]*[-/](\d+)-sezon-(\d+)-bolum[^'"]*\.html)['"]/g;
      var m;
      while ((m = re.exec(tbl.text))) {
        if (parseInt(m[2], 10) === se && parseInt(m[3], 10) === ep) { epUrl = absUrl(m[1], ctx.base); break; }
      }
      if (!epUrl) continue;
      var page = await ctx.http.get(epUrl, { headers: hfcHeaders(ctx.base + '/') });
      var bid = page && /id="dilsec"[^>]*data-id="([^"]+)"/.exec(page.text);
      if (!bid) continue;
      var embeds = [];
      var langs = [{ dil: '1', audio: 'TR Altyazı' }, { dil: '0', audio: 'TR Dublaj' }];
      for (var l = 0; l < langs.length; l += 1) {
        try {
          var alt = await ctx.http.postForm(ctx.base + '/ajax/dataAlternatif22.asp', { bid: bid[1], dil: langs[l].dil }, { headers: { Referer: epUrl } });
          var items = (JSON.parse(alt.text).data || []).slice(0, 4);
          for (var k = 0; k < items.length; k += 1) {
            if (!items[k] || !items[k].id) continue;
            var er = await ctx.http.postForm(ctx.base + '/ajax/dataEmbed22.asp', { id: items[k].id }, { headers: { Referer: epUrl } });
            var src = er && /src="([^"]+)"/.exec(er.text);
            if (src && src[1].charAt(0) !== '/' || (src && src[1].indexOf('//') === 0)) embeds.push({ url: decodeEntities(src[1]), audio: langs[l].audio });
          }
        } catch (e) { /* sıradaki dil */ }
      }
      var streams = await resolveEmbeds(ctx, embeds, { referer: epUrl, site: 'SezonlukDizi' }, 6);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(sezonlukdizi);

// ---- filmekseni / fullhdfilmizlebox (film) — aynı altyapı ----
// /api/search?q= (JSON data[]) → /<slug>/ → videoPlayerData(JSON.parse('…')) →
// dil grupları; her öğede base64 HTML şablonu ({url}/{slug}) → gömme.

function makeVpdAdapter(conf) {
  return {
    id: conf.id,
    name: conf.name,
    types: ['movie'],

    async run(ctx, req) {
      if (req.mediaType === 'tv' || req.mediaType === 'series') return [];
      var bases = candidates(ctx.config, conf.id);
      var details = req.details || {};
      var queries = queryVariants(details);
      for (var b = 0; b < bases.length; b += 1) {
        ctx.base = bases[b].replace(/\/+$/, '');
        var hit = null;
        for (var q = 0; q < queries.length && !hit; q += 1) {
          try {
            var r = await ctx.http.get(ctx.base + '/api/search?q=' + encodeURIComponent(queries[q]), {
              headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', Referer: ctx.base + '/' }
            });
            var rows = (JSON.parse(r.text) || {}).data || [];
            hit = pickBest(rows.filter(function (x) { return x && x.slug && (!x.contentableType || /Movie$/.test(x.contentableType)); }).map(function (x) {
              return { url: ctx.base + '/' + String(x.slug).replace(/^\/+|\/+$/g, '') + '/', title: x.title, year: x.releaseYear ? parseInt(x.releaseYear, 10) : null };
            }), queries, details.year, 0.6);
          } catch (e) { /* sıradaki sorgu */ }
        }
        if (!hit) continue;
        var page = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
        if (!page || page.status >= 400) continue;
        var raw = (/videoPlayerData\(JSON\.parse\('([^']+)'\)/.exec(page.text) || /JSON\.parse\('([^']+)'\)/.exec(page.text) || [])[1];
        var data;
        try { data = JSON.parse(jsUnescape(raw)); } catch (e) { continue; }
        var embeds = [];
        Object.keys(data || {}).forEach(function (lang) {
          var list = data[lang];
          if (!Array.isArray(list)) return;
          var audio = /dub|tr|dublaj/i.test(lang) && !/sub|altyaz/i.test(lang) ? 'TR Dublaj' : (/sub|altyaz|en/i.test(lang) ? 'TR Altyazı' : lang);
          list.forEach(function (it) {
            if (!it || !it.template || !it.link || embeds.length >= 6) return;
            var tpl = base64Latin1(it.template);
            var srcTpl = (/(?:data-)?src="([^"]+)"/i.exec(tpl) || [])[1];
            if (!srcTpl) return;
            var u = absUrl(srcTpl.replace(/\{url\}/g, String(it.link)).replace(/\{slug\}/g, String(it.service_slug || it.slug || '')), ctx.base);
            if (/^https?:/i.test(u)) embeds.push({ url: u, audio: [audio, it.service_name].filter(Boolean).join(' · ') });
          });
        });
        var streams = await resolveEmbeds(ctx, embeds, { referer: hit.url, site: conf.name }, 6);
        if (streams.length) return streams;
      }
      return [];
    }
  };
}

ADAPTERS.push(makeVpdAdapter({ id: 'filmekseni', name: 'FilmEkseni' }));
ADAPTERS.push(makeVpdAdapter({ id: 'fullhdfilmbox', name: 'FullHDFilm' }));

// ---- tvdiziler (dizi) ----
// POST /search?qr= (JSON {data: html}) → dizi kartı → bölüm (…-S-sezon-E-bolum ya da 1. sezonda …-E-bolum) → oynatıcı.

var tvdiziler = {
  id: 'tvdiziler',
  name: 'TvDiziler',
  types: ['tv'],

  async run(ctx, req) {
    if (!(req.mediaType === 'tv' || req.mediaType === 'series')) return [];
    var bases = candidates(ctx.config, 'tvdiziler');
    var details = req.details || {};
    var queries = queryVariants(details);
    var se = parseInt(req.season, 10);
    var ep = parseInt(req.episode, 10);
    for (var b = 0; b < bases.length; b += 1) {
      ctx.base = bases[b].replace(/\/+$/, '');
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        try {
          var r = await ctx.http.postForm(ctx.base + '/search?qr=' + encodeURIComponent(queries[q]), {}, { headers: { Referer: ctx.base + '/' } });
          var html = String((JSON.parse(r.text) || {}).data || '');
          hit = pickBest(genCards(html, ctx.base, ['dizi']), queries, details.year, 0.6);
        } catch (e) { /* sıradaki sorgu */ }
      }
      if (!hit) continue;
      var show = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
      var target = show && show.status < 400 ? genEpisodeIn(show.text, ctx.base, se, ep, true) : null;
      if (!target) continue;
      var streams = await genPlay(ctx, target, hit.url, 'TvDiziler');
      if (streams.length) return dedupeStreams(streams);
    }
    return [];
  }
};

ADAPTERS.push(tvdiziler);

// ---- WordPress REST aramalı siteler (diziboxizle, ultrafilmizle) ----

function makeWpAdapter(conf) {
  return {
    id: conf.id,
    name: conf.name,
    types: conf.types,

    async run(ctx, req) {
      var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
      if (conf.types.indexOf(isTv ? 'tv' : 'movie') === -1) return [];
      var bases = candidates(ctx.config, conf.id);
      var details = req.details || {};
      var queries = queryVariants(details);
      var se = parseInt(req.season, 10);
      var ep = parseInt(req.episode, 10);
      for (var b = 0; b < bases.length; b += 1) {
        ctx.base = bases[b].replace(/\/+$/, '');
        var hit = null;
        for (var q = 0; q < queries.length && !hit; q += 1) {
          try {
            var r = await ctx.http.get(ctx.base + '/wp-json/wp/v2/search?search=' + encodeURIComponent(queries[q]) + '&per_page=20', { headers: { Accept: 'application/json', Referer: ctx.base + '/' } });
            var arr = JSON.parse(r.text);
            hit = pickBest((Array.isArray(arr) ? arr : []).filter(function (x) { return x && x.url; }).map(function (x) {
              return { url: absUrl(x.url, ctx.base), title: cleanSiteTitle(x.title), year: yearIn(x.title) };
            }).filter(function (x) { return !conf.tvPath || (new RegExp(conf.tvPath).test(x.url) === isTv); }), queries, details.year, 0.6);
          } catch (e) { /* sıradaki sorgu */ }
        }
        if (!hit) continue;
        var target = hit.url;
        if (isTv) {
          var show = await ctx.http.get(hit.url, { headers: hfcHeaders(ctx.base + '/') });
          target = show && show.status < 400 ? genEpisodeIn(show.text, ctx.base, se, ep, true) : null;
          if (!target) continue;
        }
        var streams = await genPlay(ctx, target, hit.url, conf.name);
        if (streams.length) return dedupeStreams(streams);
      }
      return [];
    }
  };
}

ADAPTERS.push(makeWpAdapter({ id: 'diziboxizle', name: 'DiziBoxIzle', types: ['tv'] }));
ADAPTERS.push(makeWpAdapter({ id: 'ultrafilmizle', name: 'UltraFilmizle', types: ['movie'] }));

// ===== Parti 4: TV kanalları =====
// Kanal siteleri bölümleri baştan sona numaralar; TMDB sezon/bölüm → mutlak bölüm numarası.

function absEpisode(req) {
  return atvAbsoluteEpisode(req.details && req.details.seasons, req.season, req.episode);
}

var DYG_INFO = 'https://dygvideo.dygdigital.com/api/video_info';
var DYG_SECRET = 'NtvApiSecret2014*';

async function dygMaster(ctx, publisherId, referenceId, referer) {
  var url = DYG_INFO + '?akamai=true&PublisherId=' + publisherId + '&ReferenceId=' + encodeURIComponent(referenceId) + '&SecretKey=' + encodeURIComponent(DYG_SECRET);
  try {
    var r = await ctx.http.get(url, { headers: { Referer: referer } });
    var flavors = ((JSON.parse(r.text) || {}).data || {}).flavors || {};
    var u = String(flavors.hls || (flavors['0'] && flavors['0'].file_url_1) || '').trim();
    return /^https?:/i.test(u) && !/geoblock/i.test(u) ? u : null;
  } catch (e) { return null; }
}

function channelStream(ctx, site, master, referer) {
  return hlsStream(ctx, master, { 'User-Agent': DEFAULT_UA, 'Referer': referer }, { site: site });
}

// ---- TRT1 ----
// /arama/<ad>?contenttype=series (__NEXT_DATA__ GridGenerator) → /<dizi>/bolum[/sayfa] → /bolum/N → MediaDetailCard.media.src.

function trtComponent(html, name) {
  var raw = (/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i.exec(String(html || '')) || [])[1];
  if (!raw) return null;
  try {
    var list = (((JSON.parse(raw).props || {}).pageProps || {}).pageComponents || {}).componentData || [];
    for (var i = 0; i < list.length; i += 1) {
      var d = (list[i] || {}).data;
      if (d && d.component === name) return d;
    }
  } catch (e) { /* bozuk JSON */ }
  return null;
}

function trtMatch(grid, base, n) {
  var items = (grid && grid.data) || [];
  for (var i = 0; i < items.length; i += 1) {
    var it = items[i] || {};
    if (it.type === 'series-episode' && it.path && parseInt((/\/bolum\/(\d+)/.exec(it.path) || [])[1], 10) === n) return base + it.path;
  }
  return null;
}

var trt1 = {
  id: 'trt1',
  name: 'TRT1',
  types: ['tv'],

  async run(ctx, req) {
    if (!(req.mediaType === 'tv' || req.mediaType === 'series')) return [];
    var n = absEpisode(req);
    if (!n) return [];
    var bases = candidates(ctx.config, 'trt1');
    var details = req.details || {};
    var queries = queryVariants(details);
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b].replace(/\/+$/, '');
      var show = null;
      for (var q = 0; q < queries.length && !show; q += 1) {
        var s = await ctx.http.get(base + '/arama/' + encodeURIComponent(queries[q]) + '?contenttype=series', { headers: hfcHeaders(base + '/') });
        var grid = s && s.status < 400 ? trtComponent(s.text, 'GridGenerator') : null;
        var items = ((grid && grid.data) || []).filter(function (it) { return it && it.type === 'series' && it.path; })
          .map(function (it) { return { url: base + it.path, title: it.title }; });
        var hit = pickBest(items, queries, null, 0.7);
        if (hit) show = hit.url;
      }
      if (!show) continue;
      var listUrl = show.replace(/\/+$/, '') + '/bolum';
      var lp = await ctx.http.get(listUrl, { headers: hfcHeaders(base + '/') });
      var lg = lp && lp.status < 400 ? trtComponent(lp.text, 'GridGenerator') : null;
      var epUrl = trtMatch(lg, base, n);
      if (!epUrl && lg) {
        var total = Math.max(1, parseInt((lg.pagination || {}).totalPages, 10) || 1);
        var items2 = lg.data || [];
        var maxEp = 0;
        items2.forEach(function (it) { var k = parseInt((/\/bolum\/(\d+)/.exec((it || {}).path || '') || [])[1], 10) || 0; if (k > maxEp) maxEp = k; });
        var per = items2.length || 12;
        var guess = maxEp > n ? Math.min(total, Math.max(2, Math.floor((maxEp - n) / per) + 1)) : total;
        var tries = [guess, guess - 1, guess + 1, total].filter(function (p, i, a) { return p >= 2 && p <= total && a.indexOf(p) === i; });
        for (var t = 0; t < tries.length && !epUrl; t += 1) {
          var pp = await ctx.http.get(listUrl + '/' + tries[t], { headers: hfcHeaders(base + '/') });
          if (pp && pp.status < 400) epUrl = trtMatch(trtComponent(pp.text, 'GridGenerator'), base, n);
        }
      }
      if (!epUrl) continue;
      var ep = await ctx.http.get(epUrl, { headers: hfcHeaders(base + '/') });
      var card = ep && ep.status < 400 ? trtComponent(ep.text, 'MediaDetailCard') : null;
      var media = ((card || {}).data || {}).media || {};
      if (media.platform !== 'asset' || !/^https?:/i.test(String(media.src || ''))) continue;
      return channelStream(ctx, 'TRT1', media.src, base + '/');
    }
    return [];
  }
};

ADAPTERS.push(trt1);

// ---- TV8 ----
// /diziler, /programlar, /yarismalar kartları → /<ad>/tum-bolumler(?page=) → "-N-bolum…-video.htm" → hls: "…".

var tv8 = {
  id: 'tv8',
  name: 'TV8',
  types: ['tv'],

  async run(ctx, req) {
    if (!(req.mediaType === 'tv' || req.mediaType === 'series')) return [];
    var n = absEpisode(req);
    if (!n) return [];
    var bases = candidates(ctx.config, 'tv8');
    var queries = queryVariants(req.details || {});
    var STATIC = { programlar: 1, 'canli-yayin': 1, 'yayin-akisi': 1 };
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b].replace(/\/+$/, '');
      var items = [];
      var pages = ['/diziler', '/programlar', '/yarismalar'];
      for (var p = 0; p < pages.length; p += 1) {
        var pg = await ctx.http.get(base + pages[p], { headers: hfcHeaders(base + '/') });
        if (!pg || pg.status >= 400) continue;
        var re = /<article[^>]*class="[^"]*now-(?:program-)?thumb[^"]*"[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/article>/gi;
        var m;
        while ((m = re.exec(pg.text))) {
          var u = absUrl(m[1], base);
          var path = u.replace(base, '').split('?')[0].replace(/^\/+|\/+$/g, '');
          if (!path || path.indexOf('/') !== -1 || STATIC[path]) continue;
          var t = (/alt="([^"]+)"/.exec(m[2]) || /class="now-thumb-prog"[^>]*>([^<]+)</.exec(m[2]) || [])[1] || path.replace(/-/g, ' ');
          items.push({ url: u, title: decodeEntities(t), slugTitle: path.replace(/-/g, ' ') });
        }
      }
      var hit = pickBest(items, queries, null, 0.7);
      if (!hit) continue;
      var slug = hit.url.replace(base, '').replace(/^\/+|\/+$/g, '');
      var listUrl = hit.url.replace(/\/+$/, '') + '/tum-bolumler';
      var pick = function (html) {
        var are = /<article[^>]*class="now-thumb"[\s\S]*?<\/article>/gi;
        var am;
        while ((am = are.exec(String(html || '')))) {
          var href = (/href="([^"]*-video\.htm)"/.exec(am[0]) || [])[1];
          if (!href || href.indexOf('/' + slug + '/') === -1 || /tanitim|fragman/i.test(href)) continue;
          if (parseInt((/(\d+)-bolum/i.exec(href) || [])[1], 10) === n) return absUrl(href, base);
        }
        return null;
      };
      var lp = await ctx.http.get(listUrl, { headers: hfcHeaders(base + '/') });
      var epUrl = lp && lp.status < 400 ? pick(lp.text) : null;
      if (!epUrl && lp) {
        var nums = (lp.text.match(/\?page=(\d+)/g) || []).map(function (x) { return parseInt(x.replace(/\D/g, ''), 10); });
        var last = nums.length ? Math.max.apply(null, nums) : 1;
        var tries = (n <= 24 ? [last, last - 1, 2] : [2, 3, last]).filter(function (x, i, a) { return x > 1 && x <= last && a.indexOf(x) === i; });
        for (var k = 0; k < tries.length && !epUrl; k += 1) {
          var ph = await ctx.http.get(listUrl + '?page=' + tries[k], { headers: hfcHeaders(listUrl) });
          if (ph && ph.status < 400) epUrl = pick(ph.text);
        }
      }
      if (!epUrl) continue;
      var ep = await ctx.http.get(epUrl, { headers: hfcHeaders(base + '/') });
      if (!ep || ep.status >= 400) continue;
      var raw = (/hls:\s*"([^"]+)"/.exec(ep.text) || /(https?:\/\/[^"'\\ ]+\.m3u8[^"'\\ ]*)/.exec(ep.text) || [])[1];
      if (!raw) continue;
      var master = raw.replace(/\\\//g, '/').replace(/&amp;/g, '&');
      if (!/^https?:/i.test(master) || /(?:\/live\/|[-_.]live[-_.]|canli|livestream)/i.test(master)) continue;
      return channelStream(ctx, 'TV8', master, epUrl);
    }
    return [];
  }
};

ADAPTERS.push(tv8);

// ---- Star TV ----
// /dizi, /program, arama sonuçları → /<dizi>/bolumler/N-bolum → dyg:tags / referenceId → DYG (Publisher 1, StarTv_<id>).

var startv = {
  id: 'startv',
  name: 'Star TV',
  types: ['tv'],

  async run(ctx, req) {
    if (!(req.mediaType === 'tv' || req.mediaType === 'series')) return [];
    var n = absEpisode(req);
    if (!n) return [];
    var bases = candidates(ctx.config, 'startv');
    var queries = queryVariants(req.details || {});
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b].replace(/\/+$/, '');
      var items = [];
      var pages = ['/dizi', '/program'].concat(queries.slice(0, 1).map(function (q) { return '/arama-sonuclari?q=' + encodeURIComponent(q); }));
      for (var p = 0; p < pages.length; p += 1) {
        var pg = await ctx.http.get(base + pages[p], { headers: hfcHeaders(base + '/') });
        if (!pg || pg.status >= 400) continue;
        var re = /<a[^>]*href="(\/(?:dizi|program)\/[^"/?#]+)"[^>]*>([\s\S]{0,600}?)<\/a>/gi;
        var m;
        while ((m = re.exec(pg.text))) {
          var t = (/title="([^"]+)"/.exec(m[2]) || /alt="([^"]+)"/.exec(m[2]) || [])[1];
          items.push({ url: base + m[1], title: t ? decodeEntities(t) : '', slugTitle: m[1].split('/').pop().replace(/-/g, ' ') });
        }
        var jre = /"name"\s*:\s*"([^"]+)"\s*,\s*"slug"\s*:\s*"([^"]+)"/g;
        var unesc = pg.text.replace(/\\"/g, '"');
        while ((m = jre.exec(unesc))) items.push({ url: base + '/dizi/' + m[2], title: m[1] });
      }
      var hit = pickBest(items, queries, null, 0.7);
      if (!hit) continue;
      var bl = await ctx.http.get(hit.url + '/bolumler', { headers: hfcHeaders(base + '/') });
      var href = bl && bl.status < 400 ? (new RegExp('href="([^"]*\\/bolumler\\/' + n + '-bolum(?:-izle)?(?:\\/?|[?#][^"]*))"', 'i').exec(bl.text) || [])[1] : null;
      if (href && /fragman|tanitim|ozet|teaser|canli-yayin/i.test(href)) href = null;
      var epUrl = href ? absUrl(href, base) : hit.url + '/bolumler/' + n + '-bolum';
      var ep = await ctx.http.get(epUrl, { headers: hfcHeaders(base + '/') });
      if (!ep || ep.status >= 400) continue;
      var tags = (/dyg:tags"\s+content="([^"]+)"/.exec(ep.text) || [])[1];
      var cid = tags ? tags.split(',').pop().trim() : (/"referenceId"\s*:\s*"([a-f0-9]{24})"/.exec(ep.text) || [])[1];
      if (!cid) continue;
      var master = await dygMaster(ctx, 1, 'StarTv_' + cid, base + '/');
      if (master) return channelStream(ctx, 'Star TV', master, base + '/');
    }
    return [];
  }
};

ADAPTERS.push(startv);

// ---- NOW ----
// POST /arama (query) → dizi/film kartı → /bolumler (video-finder-changer seçenekleri) → data-video-id → POST /ajax/stream.

var nowtv = {
  id: 'nowtv',
  name: 'NOW',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var n = isTv ? absEpisode(req) : null;
    if (isTv && !n) return [];
    var bases = candidates(ctx.config, 'nowtv');
    var queries = queryVariants(req.details || {});
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b].replace(/\/+$/, '');
      var found = null;
      for (var q = 0; q < queries.length && !found; q += 1) {
        var sr = await ctx.http.postForm(base + '/arama', { query: queries[q] }, { headers: { Referer: base + '/' } });
        if (!sr || sr.status >= 400) continue;
        var secs = sr.text.split(/<h2[^>]*>/i);
        var items = [];
        for (var i = 1; i < secs.length; i += 1) {
          var head = secs[i].slice(0, 80);
          var isMovieSec = /film/i.test(head);
          var isSeriesSec = /dizi|program/i.test(head);
          if (isTv ? !isSeriesSec : !isMovieSec) continue;
          var re = /<div class="poster"[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
          var m;
          while ((m = re.exec(secs[i]))) {
            var u = absUrl(m[1], base);
            if (u.indexOf('/oyuncular/') !== -1) continue;
            var alt = (/alt="([^"]+)"/.exec(m[2]) || /<strong>([^<]+)<\/strong>/.exec(m[2]) || [])[1] || '';
            items.push({ url: u, title: decodeEntities(alt), slugTitle: u.replace(base, '').replace(/^\/+|\/+$/g, '').replace(/\/izle$/, '').split('/').pop().replace(/-/g, ' ') });
          }
        }
        var hit = pickBest(items, queries, null, 0.7);
        if (hit) found = hit.url;
      }
      if (!found) continue;
      var target = found;
      if (isTv && !/\/bolum\/\d+/.test(found)) {
        var bl = await ctx.http.get(found.replace(/\/+$/, '').replace(/\/izle$/, '') + '/bolumler', { headers: hfcHeaders(base + '/') });
        target = null;
        if (bl && bl.status < 400) {
          var sel = (/<select[^>]*id="video-finder-changer"[^>]*>([\s\S]*?)<\/select>/i.exec(bl.text) || [])[1] || bl.text;
          var ore = /<option[^>]*>/gi;
          var om;
          while ((om = ore.exec(sel)) && !target) {
            var val = parseInt((/value="(\d+)"/.exec(om[0]) || [])[1], 10);
            var tgt = (/data-target="([^"]+)"/.exec(om[0]) || [])[1];
            if (tgt && val === n) target = absUrl(tgt, base);
          }
        }
        if (!target) continue;
      }
      var ep = await ctx.http.get(target, { headers: hfcHeaders(base + '/') });
      var vid = ep && /data-video-id="([^"]+)"/.exec(ep.text);
      if (!vid) continue;
      try {
        var st = await ctx.http.postForm(base + '/ajax/stream', { video_id: vid[1] }, { headers: { Referer: target } });
        var master = String((JSON.parse(st.text) || {}).video_url || '').replace(/\\\//g, '/');
        if (/^https?:/i.test(master)) return channelStream(ctx, 'NOW', master, base + '/');
      } catch (e) { /* akış yok */ }
    }
    return [];
  }
};

ADAPTERS.push(nowtv);

// ---- DMAX ----
// Ana sayfadaki program kartları → program sayfası "-S-sezon-E-bolum" → data-video-code → DYG (Publisher 27)
// ya da /player/info?referenceId= flavors.

var dmax = {
  id: 'dmax',
  name: 'DMAX',
  types: ['tv'],

  async run(ctx, req) {
    if (!(req.mediaType === 'tv' || req.mediaType === 'series')) return [];
    var se = parseInt(req.season, 10);
    var ep = parseInt(req.episode, 10);
    var bases = candidates(ctx.config, 'dmax');
    var queries = queryVariants(req.details || {});
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b].replace(/\/+$/, '');
      var home = await ctx.http.get(base + '/', { headers: hfcHeaders(base + '/') });
      if (!home || home.status >= 400) continue;
      var parts = home.text.split('data-type="program"');
      var items = [];
      for (var i = 1; i < parts.length; i += 1) {
        var seg = parts[i].slice(0, 900);
        var href = (/href="(https?:\/\/[^"?#]+)"/.exec(seg) || [])[1];
        var alt = (/alt="([^"]*)"/.exec(seg) || [])[1];
        if (href && href.indexOf(base.replace(/^https?:\/\//, '')) !== -1) items.push({ url: href, title: decodeEntities(alt || ''), slugTitle: href.split('/').pop().replace(/-/g, ' ') });
      }
      var hit = pickBest(items, queries, null, 0.7);
      if (!hit) continue;
      var prog = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      if (!prog || prog.status >= 400) continue;
      var re = /href="([^"]*\/(\d+)-sezon-(\d+)-bolum[^"]*)"/g;
      var m;
      var target = null;
      while ((m = re.exec(prog.text))) {
        if (parseInt(m[2], 10) === se && parseInt(m[3], 10) === ep) { target = absUrl(m[1], base); break; }
      }
      if (!target) continue;
      var page = await ctx.http.get(target, { headers: hfcHeaders(hit.url) });
      var code = page && /data-video-code="([^"]+)"/.exec(page.text);
      if (!code) continue;
      var master = await dygMaster(ctx, 27, code[1], target);
      if (!master) {
        try {
          var info = await ctx.http.get(base + '/player/info?referenceId=' + encodeURIComponent(code[1]), { headers: { Referer: target } });
          var vData = (JSON.parse(info.text).video || {}).data || {};
          var alt2 = parseInt(vData.main_publisher_id, 10) || 0;
          if (alt2 > 0 && alt2 !== 27) master = await dygMaster(ctx, alt2, code[1], target);
          if (!master) {
            var f = vData.flavors || {};
            var fu = String(f.hls || (f['0'] && f['0'].file_url_1) || '');
            if (/^https?:/i.test(fu) && !/geoblock/i.test(fu)) master = fu;
          }
        } catch (e) { /* bilgi yok */ }
      }
      if (master) return channelStream(ctx, 'DMAX', master, base + '/');
    }
    return [];
  }
};

ADAPTERS.push(dmax);

// ===== Parti 5: kalan kanallar =====

// ---- TV2 ----
// /diziler + /arama?q= kartları → dizi sayfası /bolumler bağlantısı → a.thumbnail (-N-bolum ya da "N. Bölüm") →
// #video-element data-id → /action/media/<id> (ServiceUrl + SecurePath .m3u8).

var tv2 = {
  id: 'tv2',
  name: 'TV2',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var n = isTv ? absEpisode(req) : null;
    if (isTv && !n) return [];
    var bases = candidates(ctx.config, 'tv2');
    var queries = queryVariants(req.details || {});
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b].replace(/\/+$/, '');
      var pages = isTv ? ['/diziler'] : ['/filmler', '/filmler?page=2'];
      pages.push('/arama?q=' + encodeURIComponent(queries[0] || ''));
      var items = [];
      for (var p = 0; p < pages.length; p += 1) {
        var pg = await ctx.http.get(base + pages[p], { headers: hfcHeaders(base + '/') });
        if (pg && pg.status < 400) items = items.concat(genCards(pg.text, base, isTv ? ['dizi', 'diziler', 'program', 'programlar'] : ['film', 'filmler']));
      }
      var hit = pickBest(items, queries, (req.details || {}).year, 0.7);
      if (!hit) continue;
      var target = hit.url;
      if (isTv) {
        var show = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
        var lh = show && /href="([^"]*\/bolumler[^"]*)"/.exec(show.text);
        if (!lh) continue;
        var listUrl = absUrl(lh[1], base);
        var match = function (html) {
          var re = /<a\b([^>]+)>([\s\S]*?)<\/a>/gi;
          var m;
          while ((m = re.exec(String(html || '')))) {
            if (!/class="[^"]*thumbnail/i.test(m[1])) continue;
            var href = (/href="([^"]+)"/.exec(m[1]) || [])[1];
            if (!href) continue;
            var alt = (/alt="([^"]+)"/.exec(m[2]) || [])[1] || '';
            var num = parseInt((/-(\d+)-bolum/.exec(href) || /(\d+)\.\s*Bölüm/i.exec(alt) || [])[1], 10);
            if (num === n) return absUrl(href, base);
          }
          return null;
        };
        var bl = await ctx.http.get(listUrl, { headers: hfcHeaders(hit.url) });
        target = bl && bl.status < 400 ? match(bl.text) : null;
        if (!target && bl) {
          var nums = (bl.text.match(/[?&]page=(\d+)/g) || []).map(function (x) { return parseInt(x.replace(/\D/g, ''), 10); });
          var last = nums.length ? Math.max.apply(null, nums) : 1;
          var tries = (n <= 24 ? [last, 2] : [2, last]).filter(function (x, i, a) { return x > 1 && x <= last && a.indexOf(x) === i; });
          for (var t = 0; t < tries.length && !target; t += 1) {
            var ph = await ctx.http.get(listUrl + (listUrl.indexOf('?') === -1 ? '?' : '&') + 'page=' + tries[t], { headers: hfcHeaders(listUrl) });
            if (ph && ph.status < 400) target = match(ph.text);
          }
        }
        if (!target) continue;
      }
      var ep = await ctx.http.get(target, { headers: hfcHeaders(base + '/') });
      var vid = ep && (/id="video-element"[^>]*data-id="([^"]+)"/.exec(ep.text) || /data-id="([^"]+)"[^>]*id="video-element"/.exec(ep.text));
      if (!vid) continue;
      try {
        var media = await ctx.http.get(base + '/action/media/' + encodeURIComponent(vid[1]), { headers: { Referer: target } });
        var link = ((JSON.parse(media.text) || {}).Media || {}).Link || {};
        var service = String(link.ServiceUrl || '').replace(/\/+$/, '');
        var path = String(link.SecurePath || '').split(/\s+/).filter(function (x) { return x.indexOf('.m3u8') !== -1; })[0];
        if (!path) continue;
        var master = /^https?:/i.test(path) ? path : service + '/' + path.replace(/^\/+/, '');
        return channelStream(ctx, 'TV2', master, target);
      } catch (e) { /* medya yok */ }
    }
    return [];
  }
};

ADAPTERS.push(tv2);

// ---- Minika Çocuk / Minika Go ----
// /programlar + /webtv vitrinleri → program sayfası "S. Sezon E. Bölüm" kartı → bölüm sayfası contentUrl (MP4/HLS).

function makeMinikaAdapter(conf) {
  return {
    id: conf.id,
    name: conf.name,
    types: ['tv'],

    async run(ctx, req) {
      if (!(req.mediaType === 'tv' || req.mediaType === 'series')) return [];
      var se = parseInt(req.season, 10);
      var ep = parseInt(req.episode, 10);
      var bases = candidates(ctx.config, conf.id);
      var queries = queryVariants(req.details || {});
      var cardRe = /<div class="showcase animated">([\s\S]*?)<\/div>\s*<\/div>/gi;
      for (var b = 0; b < bases.length; b += 1) {
        var base = bases[b].replace(/\/+$/, '');
        var items = [];
        var pages = ['/programlar', '/webtv'];
        for (var p = 0; p < pages.length; p += 1) {
          var pg = await ctx.http.get(base + pages[p], { headers: hfcHeaders(base + '/') });
          if (!pg || pg.status >= 400) continue;
          var m;
          cardRe.lastIndex = 0;
          while ((m = cardRe.exec(pg.text))) {
            var href = (/href="([^"]+)"[^>]*class="showcase-content"/.exec(m[1]) || /class="showcase-content"[^>]*href="([^"]+)"/.exec(m[1]) || [])[1];
            if (!href) continue;
            var raw = (/showcase-(?:txt|lightbox)-title[^>]*>([\s\S]*?)<\/[^>]+>/.exec(m[1]) || [])[1] || '';
            var clean = stripTags(raw).replace(/\s*(?:Her\s+G[üu]n\s+Minika|\|).*$/i, '').trim();
            var slug = href.replace(/\/bolum\/.*$/, '').replace(/^\/?(?:programlar|webtv)\//, '').replace(/-/g, ' ');
            items.push({ url: absUrl(href.charAt(0) === '/' ? href : '/' + href, base), title: clean, slugTitle: slug });
          }
        }
        var hit = pickBest(items, queries, null, 0.7);
        if (!hit) continue;
        var epUrl = null;
        if (hit.url.indexOf('/bolum/') !== -1) epUrl = hit.url;
        else {
          var show = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
          if (!show || show.status >= 400) continue;
          var fallback = null;
          cardRe.lastIndex = 0;
          var sm;
          while ((sm = cardRe.exec(show.text)) && !epUrl) {
            var h = (/href="([^"]*\/bolum\/[^"]+)"/.exec(sm[1]) || [])[1];
            if (!h || /her-gun|tanitim|fragman|yakinda/i.test(h)) continue;
            var t = decodeEntities((/showcase-txt-title[^>]*>([\s\S]*?)<\/[^>]+>/.exec(sm[1]) || [])[1] || '');
            var x = /(\d+)\.\s*Sezon\s*(\d+)\.\s*Bölüm/i.exec(t);
            if (x && parseInt(x[1], 10) === se && parseInt(x[2], 10) === ep) epUrl = absUrl(h, base);
            if (!fallback) fallback = absUrl(h, base);
          }
          if (!epUrl && se === 1 && ep === 1) epUrl = fallback;
        }
        if (!epUrl) continue;
        var page = await ctx.http.get(epUrl, { headers: hfcHeaders(base + '/') });
        if (!page || page.status >= 400) continue;
        var html = page.text.replace(/\\\//g, '/').replace(/&quot;/g, '"');
        var out = [];
        var seen = {};
        var re = /contentUrl["']?\s*:\s*["']([^"']+)/g;
        var cm;
        while ((cm = re.exec(html))) {
          var u = cm[1];
          if (!/^https?:/i.test(u) || !/\.mp4|\.m3u8/i.test(u) || seen[u]) continue;
          seen[u] = true;
          out.push(fileStream(u, { 'User-Agent': DEFAULT_UA, 'Referer': epUrl }, { site: conf.name, audio: 'TR Dublaj' }));
        }
        if (out.length) return out;
      }
      return [];
    }
  };
}

ADAPTERS.push(makeMinikaAdapter({ id: 'minikacocuk', name: 'Minika Çocuk' }));
ADAPTERS.push(makeMinikaAdapter({ id: 'minikago', name: 'Minika Go' }));

// ---- TLC ----
// /arama?sorgu= (GAEventTracker kartları) → program sayfası data-program-id + sezon seçenekleri →
// POST /ajax/more (bölüm sayfaları) → "-S-sezon-E-bolum" → data-video-code → DYG (Publisher 20).

var tlctr = {
  id: 'tlctr',
  name: 'TLC',
  types: ['tv'],

  async run(ctx, req) {
    if (!(req.mediaType === 'tv' || req.mediaType === 'series')) return [];
    var se = parseInt(req.season, 10);
    var ep = parseInt(req.episode, 10);
    var bases = candidates(ctx.config, 'tlctr');
    var queries = queryVariants(req.details || {});
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b].replace(/\/+$/, '');
      var program = null;
      for (var q = 0; q < queries.length && !program; q += 1) {
        var s = await ctx.http.get(base + '/arama?sorgu=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        if (!s || s.status >= 400) continue;
        var items = [];
        var re = /GAEventTracker\('SEARCH_[A-Z_]+',\s*'[A-Z_]+',\s*'([^']+)'\);?"\s*href="([^"]+)"/g;
        var m;
        while ((m = re.exec(s.text))) items.push({ url: absUrl(m[2], base), title: decodeEntities(m[1]) });
        var hit = pickBest(items, queries, null, 0.7);
        if (hit) program = hit.url;
      }
      if (!program) continue;
      var pp = await ctx.http.get(program, { headers: hfcHeaders(base + '/') });
      if (!pp || pp.status >= 400) continue;
      var programId = (/data-program-id="(\d+)"/.exec(pp.text) || [])[1];
      var videoUrl = null;
      var epRe = new RegExp('href="(https?://[^"]*[-/]' + se + '-sezon-' + ep + '-bolum(?![0-9])[^"]*)"');
      var direct = epRe.exec(pp.text);
      if (direct) videoUrl = direct[1];
      if (!videoUrl && programId) {
        var seasons = [];
        var ore = /<option[^>]*value="([^"]+)"/g;
        var om;
        while ((om = ore.exec(pp.text))) if (om[1]) seasons.push(om[1]);
        if (!seasons.length) seasons = [''];
        for (var si = 0; si < seasons.length && !videoUrl; si += 1) {
          for (var pi = 0; pi < 5 && !videoUrl; pi += 1) {
            var fr = await ctx.http.postForm(base + '/ajax/more', { type: 'episodes', program_id: programId, page: pi, season: seasons[si] }, { headers: { Referer: program } });
            if (!fr || fr.status >= 400 || !/href="https?:/.test(fr.text)) break;
            var dm = epRe.exec(fr.text);
            if (dm) videoUrl = dm[1];
          }
        }
      }
      if (!videoUrl) continue;
      var page = await ctx.http.get(videoUrl, { headers: hfcHeaders(program) });
      var code = page && /data-video-code="([^"]+)"/.exec(page.text);
      if (!code) continue;
      var master = await dygMaster(ctx, 20, code[1], videoUrl);
      if (!master) {
        var rd = await ctx.http.get('https://dygvideo.dygdigital.com/api/redirect?PublisherId=20&ReferenceId=' + encodeURIComponent(code[1]) + '&SecretKey=' + encodeURIComponent(DYG_SECRET), { headers: { Referer: videoUrl } });
        if (rd && /\.m3u8/i.test(rd.finalUrl || '') && !/geoblock/i.test(rd.finalUrl)) master = rd.finalUrl;
        else if (rd) master = (/(https?:\/\/[^"'\s]+\.m3u8[^"'\s]*)/i.exec(rd.text) || [])[1] || null;
      }
      if (master) return channelStream(ctx, 'TLC', master, base + '/');
    }
    return [];
  }
};

ADAPTERS.push(tlctr);

// ---- Kanal 7 (izle7) ----
// /kanal7/diziler + /kanal7/hint-dizileri kategori kartları (ya da "<ad> N bolum" araması) →
// kategori sayfası (?page=) "N. Bölüm" kartı → play_video / dailymotion kimliği → Dailymotion metadata HLS.

function izle7Cards(html, base) {
  var main = (/<main[\s\S]*?>([\s\S]*?)<\/main>/i.exec(String(html || '')) || [])[1] || String(html || '');
  var out = [];
  var re = /<a[^>]*class="[^"]*category-item[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>|<a[^>]*href="([^"]+)"[^>]*class="[^"]*category-item[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(main))) {
    var inner = m[2] || m[4] || '';
    var t = (/class="category-item-title"[^>]*>([\s\S]*?)<\/[^>]+>/.exec(inner) || /alt="([^"]+)"/.exec(inner) || [])[1] || '';
    t = decodeEntities(stripTags(t)).trim();
    if (t) out.push({ url: absUrl(m[1] || m[3], base), title: t });
  }
  return out;
}

function izle7Episode(cards, queries, n) {
  for (var i = 0; i < cards.length; i += 1) {
    var c = cards[i];
    if (c.url.indexOf('/kategori/') !== -1 || /fragman|tanitim/i.test(c.url) || /fragman|tanıtım/i.test(c.title)) continue;
    if (queries) {
      var clean = c.title.replace(/\s*[-–|]\s*\d+\.?\s*b[oö]l[uü]m.*$/i, '').replace(/\s+\d+\.?\s*b[oö]l[uü]m.*$/i, '').replace(/\s+izle\s*$/i, '').trim();
      if (!pickBest([{ url: c.url, title: clean }], queries, null, 0.85)) continue;
    }
    var num = parseInt((/(\d+)\.?\s*b[oö]l[uü]m/i.exec(c.title) || /-(\d+)-?bolum/i.exec(c.url) || [])[1], 10);
    if (num === n) return c.url;
  }
  return null;
}

var izle7 = {
  id: 'izle7',
  name: 'Kanal 7',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var n = isTv ? absEpisode(req) : null;
    if (isTv && !n) return [];
    var bases = candidates(ctx.config, 'izle7');
    var queries = queryVariants(req.details || {});
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b].replace(/\/+$/, '');
      var target = null;
      if (!isTv) {
        var s = await ctx.http.get(base + '/arama?q=' + encodeURIComponent(queries[0] || ''), { headers: hfcHeaders(base + '/') });
        var films = s && s.status < 400 ? izle7Cards(s.text, base).filter(function (c) { return c.url.indexOf('/kategori/') === -1; }) : [];
        var fh = pickBest(films, queries, (req.details || {}).year, 0.8);
        target = fh && fh.url;
      } else {
        var sr = await ctx.http.get(base + '/arama?q=' + encodeURIComponent((queries[0] || '') + ' ' + n + ' bolum'), { headers: hfcHeaders(base + '/') });
        if (sr && sr.status < 400) target = izle7Episode(izle7Cards(sr.text, base), queries, n);
        if (!target) {
          var cats = [];
          var lists = ['/kanal7/diziler', '/kanal7/hint-dizileri'];
          for (var l = 0; l < lists.length; l += 1) {
            var lp = await ctx.http.get(base + lists[l], { headers: hfcHeaders(base + '/') });
            if (lp && lp.status < 400) cats = cats.concat(izle7Cards(lp.text, base).filter(function (c) { return c.url.indexOf('/kategori/') !== -1; }));
          }
          var cat = pickBest(cats, queries, null, 0.75);
          if (!cat) continue;
          var ch = await ctx.http.get(cat.url, { headers: hfcHeaders(base + '/') });
          if (!ch || ch.status >= 400) continue;
          target = izle7Episode(izle7Cards(ch.text, base), null, n);
          if (!target) {
            var nums = (ch.text.match(/page=(\d+)/g) || []).map(function (x) { return parseInt(x.replace(/\D/g, ''), 10); });
            var last = nums.length ? Math.max.apply(null, nums) : 1;
            var tries = (n <= 32 ? [last, 2] : [2, 3]).filter(function (x, i, a) { return x > 1 && x <= last && a.indexOf(x) === i; });
            for (var t = 0; t < tries.length && !target; t += 1) {
              var ph = await ctx.http.get(cat.url + (cat.url.indexOf('?') === -1 ? '?' : '&') + 'page=' + tries[t], { headers: hfcHeaders(cat.url) });
              if (ph && ph.status < 400) target = izle7Episode(izle7Cards(ph.text, base), null, n);
            }
          }
        }
      }
      if (!target) continue;
      var page = await ctx.http.get(target, { headers: hfcHeaders(base + '/') });
      if (!page || page.status >= 400) continue;
      var vid = (/play_video\s*=\s*["']([\w-]+)["']/.exec(page.text) || /dailymotion\.com\/(?:crawler\/)?(?:embed\/)?video\/([\w-]+)/.exec(page.text) || [])[1];
      if (!vid) continue;
      var meta = await ctx.http.get('https://www.dailymotion.com/player/metadata/video/' + encodeURIComponent(vid) + '?embedder=' + encodeURIComponent(base + '/'), { headers: { Referer: base + '/' } });
      try {
        var auto = ((JSON.parse(meta.text) || {}).qualities || {}).auto || [];
        var master = auto[0] && auto[0].url;
        if (!/^https?:/i.test(master || '')) continue;
        return hlsStream(ctx, master, { 'User-Agent': DEFAULT_UA, 'Referer': 'https://www.dailymotion.com/', 'Origin': 'https://www.dailymotion.com' }, { site: 'Kanal 7' });
      } catch (e) { /* metadata yok */ }
    }
    return [];
  }
};

ADAPTERS.push(izle7);

// ===== Parti 6: anime ve çizgi film siteleri =====

// ---- ortak anime yardımcıları ----

function sha256Bytes(bytes) {
  var w = sha256Words(bytes);
  var out = [];
  for (var i = 0; i < w.length; i += 1) out.push((w[i] >>> 24) & 255, (w[i] >>> 16) & 255, (w[i] >>> 8) & 255, w[i] & 255);
  return out;
}

function bytesHex(bytes) {
  var s = '';
  for (var i = 0; i < bytes.length; i += 1) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  return s;
}

function hmacSha256(key, message) {
  var k = key.slice();
  if (k.length > 64) k = sha256Bytes(k);
  while (k.length < 64) k.push(0);
  var inner = [];
  var outer = [];
  for (var i = 0; i < 64; i += 1) { inner.push(k[i] ^ 0x36); outer.push(k[i] ^ 0x5c); }
  return sha256Bytes(outer.concat(sha256Bytes(inner.concat(message))));
}

var B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64Encode(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i += 3) {
    var b1 = i + 1 < bytes.length;
    var b2 = i + 2 < bytes.length;
    var n = (bytes[i] << 16) | ((b1 ? bytes[i + 1] : 0) << 8) | (b2 ? bytes[i + 2] : 0);
    out += B64_CHARS.charAt((n >> 18) & 63) + B64_CHARS.charAt((n >> 12) & 63) +
      (b1 ? B64_CHARS.charAt((n >> 6) & 63) : '=') + (b2 ? B64_CHARS.charAt(n & 63) : '=');
  }
  return out;
}

// Anime aramaları için başlıklar (TMDB + Cinemeta İngilizce adı) ve mutlak bölüm numarası.
// Aynı istek içindeki tüm anime adaptörleri tek sonucu paylaşır.
function animeInfo(ctx, req) {
  if (req._anime) return req._anime;
  req._anime = (async function () {
    var d = req.details || {};
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var queries = queryVariants(d);
    var absEp = isTv ? absEpisode(req) : null;
    if (d.imdbId) {
      try {
        var r = await ctx.http.get('https://v3-cinemeta.strem.io/meta/' + (isTv ? 'series' : 'movie') + '/' + d.imdbId + '.json', { timeoutMs: 8000 });
        var meta = (JSON.parse(r.text) || {}).meta || {};
        var name = String(meta.name || '').trim();
        if (name && queries.indexOf(name) === -1) queries.unshift(name);
        if (isTv) {
          var vids = (meta.videos || []).filter(function (v) { return v && Number(v.season) > 0; });
          vids.sort(function (a, b) { return (Number(a.season) - Number(b.season)) || (Number(a.episode || a.number) - Number(b.episode || b.number)); });
          for (var i = 0; i < vids.length; i += 1) {
            if (Number(vids[i].season) === parseInt(req.season, 10) && Number(vids[i].episode || vids[i].number) === parseInt(req.episode, 10)) { absEp = i + 1; break; }
          }
        }
      } catch (e) { /* yalnız TMDB başlıkları */ }
    }
    return { queries: queries, absEp: absEp || (parseInt(req.season, 10) === 1 ? parseInt(req.episode, 10) : 0) };
  })();
  return req._anime;
}

// TMDB türü belliyse: anime siteleri yalnız Japon/Çin/Kore animasyonlarında, çizgi film siteleri animasyonlarda çalışır.
function animeAllowed(req, kind) {
  var d = req.details || {};
  if (!Array.isArray(d.genreIds)) return true;
  if (d.genreIds.indexOf(16) === -1) return false;
  if (kind === 'anime') return !d.originalLanguage || ['ja', 'zh', 'ko', 'cn'].indexOf(d.originalLanguage) !== -1;
  return true;
}

function seasonBonus(text, want) {
  var t = normalizeTitle(text);
  var m = /(?:season|sezon)\s*(\d+)|(\d+)\s*(?:nd|rd|th|st|\.)?\s*(?:season|sezon)/.exec(t);
  if (!m) return 0;
  return parseInt(m[1] || m[2], 10) === want ? 0.2 : -0.15;
}

function pickNamed(list, namesOf, queries, min, bonus) {
  var best = null;
  var bestScore = 0;
  (list || []).forEach(function (it) {
    if (!it) return;
    var names = (namesOf(it) || []).filter(Boolean);
    var s = 0;
    queries.forEach(function (q) {
      names.forEach(function (n) { s = Math.max(s, titleScore(q, null, decodeEntities(String(n)), null)); });
    });
    if (s < (min || 0.75)) return;
    s += bonus ? bonus(it) : 0;
    if (s > bestScore) { bestScore = s; best = it; }
  });
  return best;
}

function animeEpisodeOrder(want, wantEp, absEp, seasonSpecific) {
  var list = (seasonSpecific || want === 1) ? [wantEp, absEp] : [absEp, wantEp];
  return list.filter(function (x, i, a) { return x > 0 && a.indexOf(x) === i; });
}

var TAU_BASE = 'https://tau-video.xyz';

async function tauStreams(ctx, embedOrKey, site, label, referer) {
  var key = (/\/embed\/([^/?#]+)/.exec(String(embedOrKey)) || [])[1] || (/^[\w-]+$/.test(String(embedOrKey)) ? String(embedOrKey) : null);
  if (!key) return [];
  try {
    var r = await ctx.http.get(TAU_BASE + '/api/video/' + encodeURIComponent(key), { headers: { Referer: referer || TAU_BASE + '/' } });
    var urls = (JSON.parse(r.text) || {}).urls || [];
    var out = [];
    urls.forEach(function (row) {
      var u = String((row && row.url) || '').trim();
      if (!/^https?:/i.test(u)) return;
      var q = (/(\d{3,4})p?/i.exec(String(row.label || '')) || [])[1];
      out.push(fileStream(u, { 'User-Agent': DEFAULT_UA, 'Referer': referer || TAU_BASE + '/' }, { site: site, audio: label, quality: q ? q + 'p' : undefined }));
    });
    return out;
  } catch (e) { return []; }
}

// FirePlayer türü (anizmplayer, /video/<hash>): POST /player/index.php?do=getVideo → videoSource / securedLink.
async function fireVideo(ctx, embed, referer, site, label) {
  var clean = String(embed).split('?')[0].replace(/\/+$/, '');
  var hash = (/\/video\/([A-Za-z0-9]+)/.exec(clean) || [])[1] || clean.split('/').pop();
  var origin = urlOrigin(clean);
  if (!hash || !origin) return [];
  try {
    var r = await ctx.http.postForm(origin + '/player/index.php?data=' + encodeURIComponent(hash) + '&do=getVideo', { hash: hash, r: referer || origin + '/' }, {
      headers: { Referer: embed, Origin: origin, 'X-Requested-With': 'XMLHttpRequest' }
    });
    var data = JSON.parse(r.text) || {};
    var link = String(data.videoSource || data.securedLink || '').replace(/\\\//g, '/').trim();
    if (!/^https?:/i.test(link)) return [];
    var headers = { 'User-Agent': DEFAULT_UA, 'Referer': origin + '/', 'Accept': '*/*' };
    if (/\.m3u8|master\.txt/i.test(link) || data.hls) return hlsStream(ctx, link, headers, { site: site, audio: label });
    return [fileStream(link, headers, { site: site, audio: label })];
  } catch (e) { return []; }
}

async function vkStreams(ctx, frame, referer, site, label) {
  var target = String(frame).replace('vkvideo.ru', 'vk.com');
  try {
    var page = await ctx.http.get(target, { headers: hfcHeaders(referer) });
    var html = page.text;
    var out = [];
    var seen = {};
    var push = function (key, u) {
      if (!/^https?:/i.test(u) || seen[u] || (!/^mp4_/.test(key) && !/^hls/.test(key))) return;
      seen[u] = true;
      var q = (/mp4_(\d+)/.exec(key) || [])[1];
      out.push(fileStream(u, { 'User-Agent': DEFAULT_UA, 'Referer': target }, { site: site, audio: label, quality: q ? q + 'p' : undefined, kind: /^hls/.test(key) ? 'hls' : undefined }));
    };
    var re = /"(mp4_\d+|hls|hls_fmp4)"\s*:\s*"(https?:[^"]+)"/g;
    var m;
    while ((m = re.exec(html))) push(m[1], m[2].replace(/\\\\\//g, '/').replace(/\\\//g, '/').replace(/\\u0026/g, '&'));
    if (out.length) return out.reverse();
    var oid = (/[?&]oid=(-?\d+)/.exec(target) || [])[1];
    var vid = (/[?&]id=(\d+)/.exec(target) || [])[1];
    var hash = (/[?&]hash=([0-9a-fA-F]+)/.exec(target) || [])[1] || '';
    var tok = (/access_token"\s*:\s*"(anonym\.[^"]+)"/.exec(html) || [])[1];
    if (!oid || !vid || !tok) return [];
    var api = await ctx.http.postForm('https://api.vk.com/method/video.getEmbed?v=5.289&client_id=6287487',
      { owner_id: oid, video_id: vid, hash: hash, access_token: tok }, { headers: { Origin: 'https://vk.com', Referer: 'https://vk.com/' } });
    var files = ((((JSON.parse(api.text) || {}).response) || {}).video || {}).files || {};
    Object.keys(files).forEach(function (k) { push(k, String(files[k] || '')); });
    return out.reverse();
  } catch (e) { return []; }
}

async function gdriveStream(ctx, url, site, label) {
  var id = (/\/file\/d\/([A-Za-z0-9_-]+)/.exec(url) || /[?&]id=([A-Za-z0-9_-]+)/.exec(url) || [])[1];
  if (!id) return [];
  var dl = 'https://drive.usercontent.google.com/download?id=' + id + '&export=download&confirm=t';
  try {
    var r = await ctx.http.get(dl, { headers: { Range: 'bytes=0-0' }, timeoutMs: 8000 });
    if (!r || (r.status !== 200 && r.status !== 206) || /^\s*</.test(r.text)) return [];
  } catch (e) { return []; }
  return [fileStream(dl, { 'User-Agent': DEFAULT_UA, 'Referer': 'https://drive.google.com/' }, { site: site, audio: label })];
}

async function makiseStreams(ctx, embed, site, label) {
  var id = (/makisekurisu\.site\/embed\/([^/?#]+)/.exec(embed) || /makisekurisu\.site\/([^/?#]+)/.exec(embed) || [])[1];
  if (!id) return [];
  try {
    var r = await ctx.http.get('https://makisekurisu.site/api/player/v1/videos/' + encodeURIComponent(id), { headers: { Referer: embed, Accept: 'application/json' } });
    var master = (JSON.parse(r.text) || {}).master;
    if (!/^https?:/i.test(master || '')) return [];
    return hlsStream(ctx, master, { 'User-Agent': DEFAULT_UA, 'Referer': embed }, { site: site, audio: label });
  } catch (e) { return []; }
}

async function pageM3u8(ctx, url, referer, streamReferer, site, label) {
  try {
    var r = await ctx.http.get(url, { headers: hfcHeaders(referer) });
    var m = /https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/.exec(String(r.text || '').replace(/\\u0026/g, '&').replace(/\\\//g, '/'));
    if (!m) return [];
    return [fileStream(m[0].replace(/&amp;/g, '&'), { 'User-Agent': DEFAULT_UA, 'Referer': streamReferer || url }, { site: site, audio: label, kind: 'hls' })];
  } catch (e) { return []; }
}

// Anime sitelerinde görülen oynatıcıları çözer; tanımadıklarını ortak gömme çözücüsüne bırakır.
async function animeEmbed(ctx, url, referer, site, label) {
  url = decodeEntities(String(url || '').trim());
  if (url.indexOf('//') === 0) url = 'https:' + url;
  if (!/^https?:/i.test(url)) return [];
  if (/tau-video\./i.test(url)) return tauStreams(ctx, url, site, label, url);
  if (/makisekurisu\.site/i.test(url)) return makiseStreams(ctx, url, site, label);
  if (/drive\.google\.com|drive\.usercontent/i.test(url)) return gdriveStream(ctx, url, site, label);
  if (/vk\.com\/video_ext|vkvideo\.ru|video_ext\.php/i.test(url)) return vkStreams(ctx, url, referer, site, label);
  if (/dzen\.ru\//i.test(url)) return pageM3u8(ctx, url, referer, 'https://dzen.ru/', site, label);
  if (/nuvorel\./i.test(url)) return pageM3u8(ctx, url, referer, url, site, label);
  var pd = /pixeldrain\.com\/(?:u|e|file|api\/file)\/([A-Za-z0-9_-]+)/i.exec(url);
  if (pd) return [fileStream('https://pixeldrain.com/api/file/' + pd[1], { 'User-Agent': DEFAULT_UA, 'Referer': url }, { site: site, audio: label, kind: 'mp4' })];
  if (/anizmplayer\./i.test(url) || (/\/video\/[A-Za-z0-9]{8,}/.test(url) && !/sibnet|ok\.ru|vk\.com|dailymotion|mail\.ru/i.test(url))) {
    var fp = await fireVideo(ctx, url, referer, site, label);
    if (fp.length) return fp;
  }
  return resolveEmbed(ctx, url, { referer: referer, site: site, audio: label });
}

async function animeEmbedAll(ctx, jobs, limit) {
  var picked = jobs.slice(0, limit || 6);
  var settled = await Promise.allSettled(picked.map(function (j) { return typeof j === 'function' ? j() : j; }));
  var out = [];
  settled.forEach(function (s) { if (s.status === 'fulfilled' && Array.isArray(s.value)) out = out.concat(s.value); });
  return dedupeStreams(out);
}

function animeBase(ctx, id) {
  return candidates(ctx.config, id).map(function (b) { return b.replace(/\/+$/, ''); });
}

function animeTv(req) {
  return req.mediaType === 'tv' || req.mediaType === 'series';
}

// ---- Aniarşiv ----
// /api/animes?q= → /api/anime/<slug> (bolumler) → /api/bolum/<slug>: cdn_video MP4 + links (tau / anizmplayer / doğrudan).

var aniarsiv = {
  id: 'aniarsiv',
  name: 'Aniarşiv',
  types: ['tv'],

  async run(ctx, req) {
    if (!animeTv(req) || !animeAllowed(req, 'anime')) return [];
    var info = await animeInfo(ctx, req);
    var want = parseInt(req.season, 10) || 1;
    var wantEp = parseInt(req.episode, 10) || 1;
    var bases = animeBase(ctx, 'aniarsiv');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < info.queries.length && !hit; q += 1) {
        try {
          var s = await ctx.http.get(base + '/api/animes?q=' + encodeURIComponent(info.queries[q]), { headers: { Referer: base + '/', Accept: 'application/json' } });
          hit = pickNamed(((JSON.parse(s.text) || {}).items || []).filter(function (x) { return x && x.slug; }),
            function (x) { return [x.baslik, x.ingilizce, x.romaji]; }, info.queries, 0.75,
            function (x) { return want > 1 ? seasonBonus([x.baslik, x.ingilizce, x.slug].join(' '), want) : 0; });
        } catch (e) { /* sıradaki başlık */ }
      }
      if (!hit) continue;
      var detail;
      try { detail = JSON.parse((await ctx.http.get(base + '/api/anime/' + encodeURIComponent(hit.slug), { headers: { Referer: base + '/' } })).text) || {}; } catch (e) { continue; }
      var bolumler = detail.bolumler || [];
      var specific = seasonBonus([hit.baslik, hit.ingilizce, hit.slug].join(' '), want) > 0;
      var order = animeEpisodeOrder(want, wantEp, info.absEp, specific);
      var epSlug = null;
      for (var o = 0; o < order.length && !epSlug; o += 1) {
        for (var i = 0; i < bolumler.length; i += 1) {
          var bl = bolumler[i] || {};
          if (!bl.slug) continue;
          var idx = Number(bl.index) || parseInt((/-(\d+)-bolum/.exec(String(bl.slug)) || [])[1], 10) || 0;
          if (idx === order[o]) { epSlug = bl.slug; break; }
        }
      }
      if (!epSlug) continue;
      var epPage = base + '/bolum/' + epSlug;
      var root;
      try { root = JSON.parse((await ctx.http.get(base + '/api/bolum/' + encodeURIComponent(epSlug), { headers: { Referer: epPage } })).text) || {}; } catch (e) { continue; }
      var out = [];
      var cdn = root.cdn_video;
      if (cdn && !cdn.is_short && /^https?:/i.test(String(cdn.video_url || ''))) {
        out.push(fileStream(String(cdn.video_url), { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, { site: 'Aniarşiv', audio: 'CDN', quality: cdn.height ? cdn.height + 'p' : undefined }));
      }
      var jobs = [];
      (root.links || []).forEach(function (l) {
        var embed = String((l && l.url) || '').trim();
        if (!/^https?:/i.test(embed)) return;
        var tag = [String(l.player || 'Kaynak').trim(), l.fansub ? '(' + String(l.fansub).trim() + ')' : ''].filter(Boolean).join(' ');
        if (/tau-video\.|anizmplayer\./i.test(embed) || /\.(?:mp4|m3u8)(?:\?|$)/i.test(embed)) {
          jobs.push(function () {
            if (/\.(?:mp4|m3u8)(?:\?|$)/i.test(embed)) return [fileStream(embed, { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, { site: 'Aniarşiv', audio: tag })];
            return animeEmbed(ctx, embed, epPage, 'Aniarşiv', tag);
          });
        }
      });
      out = out.concat(await animeEmbedAll(ctx, jobs, 6));
      if (out.length) return dedupeStreams(out);
    }
    return [];
  }
};

ADAPTERS.push(aniarsiv);

// ---- AnimeciX ----
// /secure/search/<ad> → /secure/related-videos (sezon) → bölüm adresi yönlendirmesi /embed/<anahtar> → tau-video API.

var animecix = {
  id: 'animecix',
  name: 'AnimeciX',
  types: ['tv'],

  async run(ctx, req) {
    if (!animeTv(req) || !animeAllowed(req, 'anime')) return [];
    var info = await animeInfo(ctx, req);
    var want = parseInt(req.season, 10) || 1;
    var wantEp = parseInt(req.episode, 10) || 1;
    var bases = animeBase(ctx, 'animecix');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < info.queries.length && !hit; q += 1) {
        try {
          var s = await ctx.http.get(base + '/secure/search/' + encodeURIComponent(info.queries[q]) + '?limit=20', { headers: { Referer: base + '/' } });
          hit = pickNamed(((JSON.parse(s.text) || {}).results || []).filter(function (x) { return x && x.id; }),
            function (x) { return [x.name, x.name_english, x.name_romanji]; }, info.queries, 0.75);
        } catch (e) { /* sıradaki başlık */ }
      }
      if (!hit) continue;
      var videos;
      try {
        var rv = await ctx.http.get(base + '/secure/related-videos?episode=1&season=' + want + '&videoId=0&titleId=' + encodeURIComponent(hit.id), { headers: { Referer: base + '/' } });
        videos = (JSON.parse(rv.text) || {}).videos || [];
      } catch (e) { continue; }
      var chosen = videos.filter(function (v) { return v && Number(v.season_num) === want && Number(v.episode_num) === wantEp; })[0];
      if (!chosen || !chosen.url) continue;
      var path = String(chosen.url);
      var epUrl = /^https?:/i.test(path) ? path : base + '/' + path.replace(/^\/+/, '');
      var key = (/\/embed\/([A-Za-z0-9]+)/.exec(epUrl) || [])[1];
      if (!key) {
        try {
          var er = await ctx.http.get(epUrl, { headers: { Referer: base + '/' } });
          key = (/\/embed\/([A-Za-z0-9]+)/.exec(er.finalUrl || '') || /tau-video\.[a-z]+\/embed\/([A-Za-z0-9]+)/.exec(er.text || '') || [])[1];
        } catch (e) { /* yönlendirme yok */ }
      }
      if (!key) continue;
      var out = await tauStreams(ctx, key, 'AnimeciX', 'TR Altyazı', TAU_BASE + '/');
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(animecix);

// ---- Animeler ----
// /filtre?search= (article.mac kartları) → dizi sayfası /bolum-N → bölüm sayfasındaki makisekurisu / ok.ru / mail.ru / vidmoly.

var animeler = {
  id: 'animeler',
  name: 'Animeler',
  types: ['tv'],

  async run(ctx, req) {
    if (!animeTv(req) || !animeAllowed(req, 'anime')) return [];
    var info = await animeInfo(ctx, req);
    var want = parseInt(req.season, 10) || 1;
    var wantEp = parseInt(req.episode, 10) || 1;
    var bases = animeBase(ctx, 'animeler');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < info.queries.length && !hit; q += 1) {
        var s = await ctx.http.get(base + '/filtre?search=' + encodeURIComponent(info.queries[q]), { headers: hfcHeaders(base + '/') });
        if (!s || s.status >= 400) continue;
        var items = [];
        var re = /<article[^>]*class="mac"([^>]*)>([\s\S]*?)<\/article>/gi;
        var m;
        while ((m = re.exec(s.text))) {
          var href = (/href="([^"]+)"/.exec(m[2]) || [])[1];
          if (!href || /^\/(?:filtre|genre\/)/.test(href.split('?')[0])) continue;
          var names = [/data-title-main="([^"]*)"/.exec(m[1]), /data-title-en="([^"]*)"/.exec(m[1]), /data-title-jp="([^"]*)"/.exec(m[1]), /title="([^"]*)"/.exec(m[2])]
            .map(function (x) { return x ? x[1].replace(/\s+\d+\.\s*B[oö]l[uü]m.*$/i, '').trim() : ''; })
            .filter(function (x) { return x && !/\b(?:movie|film|ova|special)\b/i.test(x); });
          items.push({ url: absUrl(href, base), names: names });
        }
        hit = pickNamed(items, function (x) { return x.names; }, info.queries, 0.75, function (x) { return want > 1 ? seasonBonus(x.names[0] || '', want) : 0; });
      }
      if (!hit) continue;
      var detail = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      if (!detail || detail.status >= 400) continue;
      var seriesPath = hit.url.replace(base, '').split('?')[0].replace(/\/+$/, '');
      var map = {};
      var er = /href="([^"]*\/bolum-(\d+)[^"]*)"/g;
      var em;
      while ((em = er.exec(detail.text))) {
        if (em[1].indexOf(seriesPath + '/bolum-') === -1) continue;
        var n = parseInt(em[2], 10);
        if (!map[n]) map[n] = absUrl(em[1], base);
      }
      var specific = seasonBonus(hit.names[0] || '', want) > 0;
      var epUrl = animeEpisodeOrder(want, wantEp, info.absEp, specific).map(function (x) { return map[x]; }).filter(Boolean)[0];
      if (!epUrl) continue;
      var page = await ctx.http.get(epUrl, { headers: hfcHeaders(hit.url) });
      if (!page || page.status >= 400) continue;
      var raw = page.text.replace(/\\\//g, '/').replace(/\\"/g, '"');
      var jobs = [];
      var seen = {};
      var add = function (u) { if (!seen[u]) { seen[u] = true; jobs.push(function () { return animeEmbed(ctx, u, epUrl, 'Animeler', 'TR Altyazı'); }); } };
      var pats = [
        /https?:\/\/makisekurisu\.site\/embed\/[^"'\s<>\\]+/g,
        /https?:\/\/(?:www\.)?(?:ok\.ru|odnoklassniki\.ru)\/videoembed\/\d+/g,
        /https?:\/\/my\.mail\.ru\/video\/embed\/\d+/g,
        /https?:\/\/(?:www\.)?vidmoly\.[a-z]+\/embed-[^"'\s<>\\]+/g
      ];
      pats.forEach(function (p) { var x; while ((x = p.exec(raw))) add(x[0]); });
      var out = await animeEmbedAll(ctx, jobs, 8);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(animeler);

// ---- AnimeTR ----
// /seriler?title= (anime-card) → dizi sayfası /bolum-N → #epspage-data JSON (fansubs[].players[]) → oynatıcılar.

var animetr = {
  id: 'animetr',
  name: 'AnimeTR',
  types: ['tv'],

  async run(ctx, req) {
    if (!animeTv(req) || !animeAllowed(req, 'anime')) return [];
    var info = await animeInfo(ctx, req);
    var want = parseInt(req.season, 10) || 1;
    var wantEp = parseInt(req.episode, 10) || 1;
    var bases = animeBase(ctx, 'animetr');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var seriesUrl = null;
      var detailHtml = null;
      for (var q = 0; q < info.queries.length && !seriesUrl; q += 1) {
        var s = await ctx.http.get(base + '/seriler?title=' + encodeURIComponent(info.queries[q]), { headers: hfcHeaders(base + '/') });
        if (!s || s.status >= 400) continue;
        var cards = [];
        var re = /<a[^>]+href="([^"]+)"[^>]*class="[^"]*anime-card[^"]*"[\s\S]*?(?:aria-label="([^"]*)"|alt="([^"]*)")[\s\S]*?<\/a>/gi;
        var m;
        while ((m = re.exec(s.text))) {
          var label = (/<[^>]*class="[^"]*seri-title[^"]*"[^>]*>([^<]+)/.exec(m[0]) || [])[1] || m[2] || m[3] || '';
          cards.push({ url: absUrl(m[1], base), title: label });
        }
        var hit = pickNamed(cards, function (x) { return [x.title]; }, info.queries, 0.75, function (x) {
          var sm = /-(\d+)-sezon(?:[/?#]|$)/.exec(x.url);
          var ps = sm ? parseInt(sm[1], 10) : 1;
          return ps === want ? 0.25 : (want > 1 ? -0.2 : 0);
        });
        if (hit) { seriesUrl = hit.url; continue; }
        for (var c = 0; c < cards.length && c < 3 && !seriesUrl; c += 1) {
          var det = await ctx.http.get(cards[c].url, { headers: hfcHeaders(base + '/') });
          if (!det || det.status >= 400) continue;
          var kw = ((/<meta[^>]+name="keywords"[^>]+content="([^"]+)"/i.exec(det.text) || [])[1] || '').split(',').map(function (x) { return x.replace(/\s+izle\s*$/i, '').trim(); });
          kw.push(stripTags((/<h1[^>]*>([^<]+)<\/h1>/i.exec(det.text) || [])[1] || ''));
          if (pickNamed([{ url: cards[c].url }], function () { return kw; }, info.queries, 0.95)) { seriesUrl = cards[c].url; detailHtml = det.text; }
        }
      }
      if (!seriesUrl) continue;
      if (!detailHtml) {
        var d = await ctx.http.get(seriesUrl, { headers: hfcHeaders(base + '/') });
        if (!d || d.status >= 400) continue;
        detailHtml = d.text;
      }
      var map = {};
      var er = /href="([^"]*\/bolum-(\d+)[^"]*)"/g;
      var em;
      while ((em = er.exec(detailHtml))) { var n = parseInt(em[2], 10); if (!map[n]) map[n] = absUrl(em[1], base); }
      var specific = /-(\d+)-sezon(?:[/?#]|$)/.test(seriesUrl);
      var epUrl = animeEpisodeOrder(want, wantEp, info.absEp, specific).map(function (x) { return map[x]; }).filter(Boolean)[0];
      if (!epUrl) continue;
      var page = await ctx.http.get(epUrl, { headers: hfcHeaders(seriesUrl) });
      var rawJson = page && (/<script type="application\/json" id="epspage-data">([\s\S]*?)<\/script>/.exec(page.text) || [])[1];
      if (!rawJson) continue;
      var root;
      try { root = JSON.parse(rawJson) || {}; } catch (e) { continue; }
      var jobs = [];
      var seen = {};
      (root.fansubs || []).forEach(function (fs) {
        ((fs && fs.players) || []).forEach(function (p) {
          if (!p || p.embeddable === false) return;
          var embed = String(p.embed_url || p.original_url || '').trim();
          if (!/^https?:/i.test(embed) || seen[embed]) return;
          seen[embed] = true;
          var label = [String(p.provider || 'Kaynak').trim(), fs.name ? '(' + String(fs.name).trim() + ')' : ''].filter(Boolean).join(' ');
          jobs.push(function () {
            if (/\.(?:mp4|m3u8)(?:\?|$)/i.test(embed)) return [fileStream(embed, { 'User-Agent': DEFAULT_UA, 'Referer': epUrl }, { site: 'AnimeTR', audio: label })];
            return animeEmbed(ctx, embed, base + '/', 'AnimeTR', label);
          });
        });
      });
      var out = await animeEmbedAll(ctx, jobs, 8);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(animetr);

// ---- Animexe ----
// /search/suggest?q= → /anime/<slug> (/watch/<slug>/S/E bağlantıları) → izleme sayfası VIDEO_SOURCES + SUBS dizileri.

var animexe = {
  id: 'animexe',
  name: 'Animexe',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    if (!animeAllowed(req, 'anime')) return [];
    var info = await animeInfo(ctx, req);
    var isTv = animeTv(req);
    var want = isTv ? (parseInt(req.season, 10) || 1) : 1;
    var wantEp = isTv ? (parseInt(req.episode, 10) || 1) : 1;
    var bases = animeBase(ctx, 'animexe');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < info.queries.length && !hit; q += 1) {
        try {
          var s = await ctx.http.get(base + '/search/suggest?q=' + encodeURIComponent(info.queries[q]), { headers: { Referer: base + '/' } });
          hit = pickNamed(((JSON.parse(s.text) || {}).results || []).filter(function (x) { return x && String(x.slug || '').trim(); }),
            function (x) { return [x.title, x.title_en]; }, info.queries, 0.8);
        } catch (e) { /* sıradaki başlık */ }
      }
      if (!hit) continue;
      var slug = String(hit.slug).trim();
      var detail = await ctx.http.get(base + '/anime/' + slug, { headers: { Referer: base + '/' } });
      if (!detail || detail.status >= 400) continue;
      var esc = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      var pairs = [];
      var wr = new RegExp('/watch/' + esc + '/(\\d+)/(\\d+)', 'g');
      var wm;
      while ((wm = wr.exec(detail.text))) pairs.push([parseInt(wm[1], 10), parseInt(wm[2], 10)]);
      var pair = pairs.filter(function (p) { return p[0] === want && p[1] === wantEp; })[0] || (pairs.length === 1 && wantEp === 1 ? pairs[0] : null);
      if (!pair) continue;
      var watchUrl = base + '/watch/' + slug + '/' + pair[0] + '/' + pair[1];
      var page = await ctx.http.get(watchUrl, { headers: { Referer: base + '/anime/' + slug } });
      if (!page || page.status >= 400) continue;
      var subs = [];
      (jsonAfter(page.text, 'const SUBS =', '[') || []).forEach(function (row, i) {
        var u = String((row && row.url) || '').trim();
        if (!u) return;
        var lang = subLangCode(String(row.lang || '') + ' ' + String(row.label || ''));
        subs.push({ id: 'ax' + i, url: absUrl(u, base), language: lang, name: String(row.label || (lang === 'en' ? 'İngilizce' : 'Türkçe')) });
      });
      subs.sort(function (a, b2) { return (a.language === 'tr' ? 0 : 1) - (b2.language === 'tr' ? 0 : 1); });
      var cands = [];
      (jsonAfter(page.text, 'const VIDEO_SOURCES =', '[') || []).forEach(function (row, j) {
        var rawU = String((row && row.url) || '').trim();
        if (!rawU) return;
        var real = '';
        var um = /[?&]u=([^&#]+)/.exec(rawU);
        if (um) { try { real = base64Latin1(decodeURIComponent(um[1]).replace(/-/g, '+').replace(/_/g, '/')); } catch (e) { real = ''; } }
        var rm = /(?:^|[\/._-])(2160|1440|1080|720|480|360)p(?=$|[\/._-])/i.exec(real) || /\b(2160|1440|1080|720|480|360)p?\b/i.exec(String(row.quality || row.label || ''));
        var res = rm ? parseInt(rm[1], 10) : 0;
        var dub = /(?:^|[\/._-])(?:tr[-_]?dub|turkce[-_]?dub|dublaj)(?=$|[\/._-])/i.test(real);
        var enDub = /(?:^|[\/._-])(?:en[-_]?dub|eng[-_]?dub)(?=$|[\/._-])/i.test(real);
        cands.push({ res: res, dub: dub, enDub: enDub, idx: j, url: absUrl(rawU, base), hls: /(?:\.m3u8|\/m3u8(?:\?|\/|$))/i.test(real) });
      });
      if (cands.some(function (c) { return !c.enDub; })) cands = cands.filter(function (c) { return !c.enDub; });
      cands.sort(function (a, c) { return (c.res - a.res) || (a.idx - c.idx); });
      var out = [];
      var seenKey = {};
      cands.forEach(function (c) {
        var k = c.res + ':' + (c.dub ? 1 : 0);
        if (seenKey[k]) return;
        seenKey[k] = true;
        out.push(fileStream(c.url, { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, {
          site: 'Animexe', audio: c.dub ? 'TR Dublaj' : 'TR Altyazı', quality: c.res ? c.res + 'p' : undefined,
          kind: c.hls ? 'hls' : 'mp4', subtitles: subs.slice(0, 4)
        }));
      });
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(animexe);

// ---- TürkAnime (turkanime.info) ----
// /arama?q= (v3-catalog-card) → bölüm ızgarası → data-episode-id + çevirmenler →
// /bolum/<id>/cevirmen/<id> (videolar) → /player/<id> yönlendirmesi → anizmplayer / puffytr / ok.ru / vidmoly.

var turkanime = {
  id: 'turkanime',
  name: 'TürkAnime',
  types: ['tv'],

  async run(ctx, req) {
    if (!animeTv(req) || !animeAllowed(req, 'anime')) return [];
    var info = await animeInfo(ctx, req);
    var want = parseInt(req.season, 10) || 1;
    var wantEp = parseInt(req.episode, 10) || 1;
    var bases = animeBase(ctx, 'turkanime');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < info.queries.length && !hit; q += 1) {
        var s = await ctx.http.get(base + '/arama?q=' + encodeURIComponent(info.queries[q]), { headers: hfcHeaders(base + '/') });
        if (!s || s.status >= 400) continue;
        var cards = [];
        var re = /<article class="v3-catalog-card">([\s\S]*?)<\/article>/gi;
        var m;
        while ((m = re.exec(s.text))) {
          var href = (/<a[^>]+class="[^"]*v3-catalog-poster[^"]*"[^>]+href="([^"]+)"/.exec(m[1]) || [])[1];
          var label = (/<h2[^>]*>\s*<a[^>]+>([^<]+)<\/a>/.exec(m[1]) || [])[1];
          if (href && label) cards.push({ url: absUrl(href, base), title: label });
        }
        hit = pickNamed(cards, function (x) { return [x.title]; }, info.queries, 0.75, function (x) { return want > 1 ? seasonBonus(x.title, want) : 0; });
      }
      if (!hit) continue;
      var detail = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      if (!detail || detail.status >= 400) continue;
      var grid = (/class="v3-anime-episode-grid"([\s\S]*?)<\/div>\s*<\/section>/.exec(detail.text) || [])[1] || detail.text;
      var map = {};
      var ar = /<a[^>]+href="([^"]+)"[^>]*>/gi;
      var am;
      while ((am = ar.exec(grid))) {
        var num = parseInt((/data-episode-number="(\d+)"/.exec(am[0]) || /-(\d+)-bolum/.exec(am[1]) || [])[1], 10);
        if (num > 0 && !map[num]) map[num] = absUrl(am[1], base);
      }
      var epUrl = animeEpisodeOrder(want, wantEp, info.absEp, seasonBonus(hit.title, want) > 0).map(function (x) { return map[x]; }).filter(Boolean)[0];
      if (!epUrl) continue;
      var ep = await ctx.http.get(epUrl, { headers: hfcHeaders(hit.url) });
      var episodeId = ep && (/data-episode-id="(\d+)"/.exec(ep.text) || [])[1];
      if (!episodeId) continue;
      var trs = [];
      var tre = /<button[^>]+data-v3-translator[^>]*>/gi;
      var tm;
      while ((tm = tre.exec(ep.text)) && trs.length < 2) {
        var tid = (/data-translator-id="(\d+)"/.exec(tm[0]) || [])[1];
        if (!tid || trs.some(function (t) { return t.id === tid; })) continue;
        var tname = ((/title="([^"]*)"/.exec(tm[0]) || [])[1] || '').trim();
        trs.push({ id: tid, name: tname === '-' ? '' : decodeEntities(tname) });
      }
      var perTr = await Promise.all(trs.map(async function (tr) {
        try {
          var r = await ctx.http.get(base + '/bolum/' + episodeId + '/cevirmen/' + tr.id, { headers: { Referer: epUrl, 'X-Requested-With': 'XMLHttpRequest' } });
          return ((JSON.parse(r.text) || {}).videos || []).filter(function (v) { return v && v.id; }).slice(0, 4).map(function (v) {
            var sn = String(v.name || 'Video').trim();
            return { id: v.id, label: tr.name ? sn + ' · ' + tr.name : sn };
          });
        } catch (e) { return []; }
      }));
      var mirrors = [];
      for (var rank = 0; rank < 4 && mirrors.length < 6; rank += 1) {
        for (var t = 0; t < perTr.length && mirrors.length < 6; t += 1) if (perTr[t][rank]) mirrors.push(perTr[t][rank]);
      }
      var jobs = mirrors.map(function (mir) {
        return async function () {
          var pr = await ctx.http.get(base + '/player/' + mir.id, { headers: { Referer: epUrl } });
          var target = pr && pr.finalUrl && pr.finalUrl !== base + '/player/' + mir.id ? pr.finalUrl : null;
          if (!target && pr) target = (/<iframe[^>]+src="([^"]+)"/i.exec(pr.text) || [])[1] || null;
          if (!target) return [];
          target = absUrl(target, base);
          if (/puffytr/i.test(target) && target.indexOf('/watch/') !== -1) {
            var origin = target.split('/watch/')[0];
            var pslug = target.split('/').pop().split('?')[0];
            return hlsStream(ctx, origin + '/stream/' + pslug + '/master.txt', { 'User-Agent': DEFAULT_UA, 'Referer': target, 'Accept': '*/*' }, { site: 'TürkAnime', audio: mir.label });
          }
          return animeEmbed(ctx, target, epUrl, 'TürkAnime', mir.label);
        };
      });
      var out = await animeEmbedAll(ctx, jobs, 6);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(turkanime);

// ---- OnePaceTR ----
// Yalnız One Piece: 1. sezon /bolum/<n>; diğer sezonlar /yolculuk → /ark/<ad> bölüm sırası → bölüm sayfası "players" JSON.

var ONEPACE_SKIP = ['abyssplayer', 'short.icu', 'short.ink', 'gett.su', 'listeamed.net', 'upns.live'];

var onepacetr = {
  id: 'onepacetr',
  name: 'OnePaceTR',
  types: ['tv'],

  async run(ctx, req) {
    if (!animeTv(req) || !animeAllowed(req, 'anime')) return [];
    var d = req.details || {};
    var info = await animeInfo(ctx, req);
    var isOnePiece = d.imdbId === 'tt0388629' || String(req.tmdbId) === '37854' ||
      info.queries.some(function (q) { var n = normalizeTitle(q); return n === 'one piece' || n === 'one pace'; });
    if (!isOnePiece) return [];
    var want = parseInt(req.season, 10) || 1;
    var wantEp = parseInt(req.episode, 10) || 1;
    var bases = animeBase(ctx, 'onepacetr');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var epUrl = null;
      if (want === 1) epUrl = base + '/bolum/' + wantEp;
      else {
        var y = await ctx.http.get(base + '/yolculuk', { headers: hfcHeaders(base + '/') });
        var arc = null;
        if (y && y.status < 400) {
          y.text.split('wanted-season-row').slice(1).forEach(function (row) {
            var sn = parseInt((/class="ws-num"[^>]*>\s*S(\d+)\s*</i.exec(row) || [])[1], 10);
            if (sn === want && !arc) arc = (/href="(\/ark\/[^"]+)"/i.exec(row) || [])[1];
          });
        }
        if (arc) {
          var ah = await ctx.http.get(base + arc, { headers: hfcHeaders(base + '/yolculuk') });
          var links = [];
          var lr = /href="(\/bolum\/\d+)"/gi;
          var lm;
          while (ah && (lm = lr.exec(ah.text))) if (links.indexOf(lm[1]) === -1) links.push(lm[1]);
          if (wantEp >= 1 && wantEp <= links.length) epUrl = base + links[wantEp - 1];
        }
        if (!epUrl && info.absEp > 0) epUrl = base + '/bolum/' + info.absEp;
      }
      if (!epUrl) continue;
      var page = await ctx.http.get(epUrl, { headers: hfcHeaders(base + '/') });
      if (!page || page.status >= 400) continue;
      var data = null;
      var sr = /<script[^>]*>([\s\S]*?)<\/script>/gi;
      var sm;
      while (!data && (sm = sr.exec(page.text))) {
        var body = String(sm[1] || '').trim();
        if (body.charAt(0) === '{' && body.indexOf('"players"') !== -1) { try { data = JSON.parse(body); } catch (e) { /* sıradaki */ } }
      }
      if (!data) continue;
      var jobs = [];
      var seen = {};
      (data.players || []).forEach(function (p) {
        var embed = String((p && p.url) || '').trim();
        if (!embed || seen[embed] || /^(gettsu|vidguard)$/i.test(String(p.name || ''))) return;
        seen[embed] = true;
        if (ONEPACE_SKIP.some(function (x) { return embed.indexOf(x) !== -1; })) return;
        jobs.push(function () {
          if (p.mode === 'video' || /\.(?:mp4|m3u8)(?:\?|$)/i.test(embed)) {
            return [fileStream(embed, { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, { site: 'OnePaceTR', audio: 'TR Altyazı' })];
          }
          if (!/drive\.google|ok\.ru|odnoklassniki|vidmoly\./i.test(embed)) return [];
          return animeEmbed(ctx, embed, base + '/', 'OnePaceTR', 'TR Altyazı');
        });
      });
      var out = await animeEmbedAll(ctx, jobs, 8);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(onepacetr);

// ===== Parti 6 (devam): anime ve çizgi film siteleri =====

// ---- SonAnime ----
// api.<alan>/api/anime/search?q= → /link/<slug> (episodes: episode_link_<kalite>) → doğrudan MP4.

var sonanime = {
  id: 'sonanime',
  name: 'SonAnime',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    if (!animeAllowed(req, 'anime')) return [];
    var info = await animeInfo(ctx, req);
    var isTv = animeTv(req);
    var want = isTv ? (parseInt(req.season, 10) || 1) : 1;
    var wantEp = isTv ? (parseInt(req.episode, 10) || 1) : 1;
    var bases = animeBase(ctx, 'sonanime');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var api = base.replace('://www.', '://').replace('://', '://api.') + '/api/anime';
      var hit = null;
      for (var q = 0; q < info.queries.length && !hit; q += 1) {
        try {
          var s = await ctx.http.get(api + '/search?q=' + encodeURIComponent(info.queries[q]), { headers: { Referer: base + '/', Origin: base } });
          var arr = JSON.parse(s.text);
          hit = pickNamed((Array.isArray(arr) ? arr : (arr.results || [])).filter(function (x) { return x && String(x.anime_link || '').trim(); }),
            function (x) { return [x.anime_name, x.anime_name_en]; }, info.queries, 0.75,
            function (x) { return (String(x.anime_type || '').toLowerCase() === 'movie') === !isTv ? 0.1 : 0; });
        } catch (e) { /* sıradaki başlık */ }
      }
      if (!hit) continue;
      var eps;
      try { eps = (JSON.parse((await ctx.http.get(api + '/link/' + encodeURIComponent(String(hit.anime_link).trim()), { headers: { Referer: base + '/', Origin: base } })).text) || {}).episodes || []; } catch (e) { continue; }
      var chosen = null;
      var byAbs = null;
      eps.forEach(function (e) {
        if (!e || chosen) return;
        var se = Number(e.anime_season) || 1;
        var en = Number(e.episode_number) || 0;
        if (se === want && en === wantEp) chosen = e;
        else if (info.absEp > 0 && se === 1 && en === info.absEp && !byAbs) byAbs = e;
      });
      chosen = chosen || byAbs || (!isTv && eps.length === 1 ? eps[0] : null);
      if (!chosen) continue;
      var out = [];
      ['2160', '1440', '1080', '720', '480', '360'].forEach(function (k) {
        var link = String(chosen['episode_link_' + k] || '').trim();
        if (!link) return;
        out.push(fileStream(absUrl(link, base), { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, { site: 'SonAnime', audio: 'TR Altyazı', quality: k + 'p', kind: 'mp4' }));
      });
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(sonanime);

// ---- OpenAnime ----
// api.<alan>: /session/init → gateway-token (HMAC-SHA256 imzalı) → /anime/search → /anime/<slug>/season/S/episode/E
// (+ diğer fansub'lar) → CDN (/animes/<slug>/<S>/<dosya>) MP4; OpenSubtitles'tan Türkçe altyazı eklenir.

var OPENANIME_KEY = 'pvxFURPt1O76RX9yoPPE4R2AHgkh';
var openanimeSession = null;
var openanimeCdn = null;

function openanimeUuid() {
  var hex = '0123456789abcdef';
  var out = '';
  for (var i = 0; i < 36; i += 1) {
    if (i === 8 || i === 13 || i === 18 || i === 23) out += '-';
    else if (i === 14) out += '4';
    else { var r = Math.floor(Math.random() * 16); out += hex.charAt(i === 19 ? ((r & 3) | 8) : r); }
  }
  return out;
}

function openanimeToken(sessionId, host) {
  var d = new Date();
  var p2 = function (n) { return n < 10 ? '0' + n : String(n); };
  var ts = d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) + 'T' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ':' + p2(d.getUTCSeconds()) + 'Z';
  var sig = bytesHex(hmacSha256(utf8Bytes(OPENANIME_KEY), utf8Bytes(sessionId + ':' + ts + ':' + host)));
  return base64Encode(utf8Bytes(JSON.stringify({ session_id: sessionId, timestamp: ts, hostname: host, hmac: sig })));
}

async function openanimeApi(ctx, api, host, path, retried) {
  if (retried || !openanimeSession || Date.now() - openanimeSession.at > 360000 || openanimeSession.api !== api) {
    var init = await ctx.http.post(api + '/session/init', JSON.stringify({ cr: openanimeUuid() }), { headers: { 'Content-Type': 'application/json', Accept: 'application/json' } });
    var sid = String(((JSON.parse(init.text) || {}).sessionId) || '').trim();
    if (!sid) throw new Error('oturum yok');
    openanimeSession = { id: sid, at: Date.now(), api: api };
  }
  var r = await ctx.http.get(api + path, { headers: { Accept: 'application/json', 'gateway-token': openanimeToken(openanimeSession.id, host) } });
  if ((r.status === 400 || r.status === 401 || r.status === 403) && !retried) return openanimeApi(ctx, api, host, path, true);
  if (r.status >= 400) throw new Error('HTTP ' + r.status);
  return JSON.parse(r.text);
}

var openanime = {
  id: 'openanime',
  name: 'OpenAnime',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    if (!animeAllowed(req, 'anime')) return [];
    var info = await animeInfo(ctx, req);
    var isTv = animeTv(req);
    var se = isTv ? (parseInt(req.season, 10) || 1) : 1;
    var ep = isTv ? (parseInt(req.episode, 10) || 1) : 1;
    var bases = animeBase(ctx, 'openanime');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var host = base.replace(/^https?:\/\//, '').replace(/^www\./, '');
      var api = 'https://api.' + host;
      try {
        var slug = null;
        for (var q = 0; q < info.queries.length && !slug; q += 1) {
          var rows = await openanimeApi(ctx, api, host, '/anime/search?q=' + encodeURIComponent(info.queries[q]));
          var hit = pickNamed((Array.isArray(rows) ? rows : []).filter(function (x) {
            return x && String(x.slug || '').trim() && (String(x.type || '').toLowerCase() === 'movie') === !isTv;
          }), function (x) { return [x.english, x.turkish, x.romaji, x.originalName]; }, info.queries, 0.8);
          if (hit) slug = String(hit.slug).trim();
        }
        if (!slug) continue;
        var epPath = '/anime/' + slug + '/season/' + se + '/episode/' + ep;
        var baseEp = await openanimeApi(ctx, api, host, epPath);
        if (!openanimeCdn || Date.now() - openanimeCdn.at > 600000 || openanimeCdn.base !== base) {
          var home = await ctx.http.get(base + '/', { headers: hfcHeaders() });
          var cm = /random_cdn_host\s*:\s*"(https:\/\/[^"]+)"/.exec(home.text || '');
          if (!cm) continue;
          openanimeCdn = { host: cm[1].replace(/\/+$/, ''), at: Date.now(), base: base };
        }
        var cdn = openanimeCdn.host;
        var defaultId = String((((baseEp.episodeData || {}).fansub) || {}).id || '');
        var alts = (baseEp.fansubs || []).filter(function (f) { return f && String(f.id || '').trim() && String(f.id) !== defaultId; })
          .sort(function (a, c) { return (c.is4K ? 1 : 0) - (a.is4K ? 1 : 0); }).slice(0, 2);
        var all = [baseEp];
        for (var a = 0; a < alts.length; a += 1) {
          try { all.push(await openanimeApi(ctx, api, host, epPath + '?fansub=' + encodeURIComponent(alts[a].id))); } catch (e) { /* fansub yok */ }
        }
        var files = [];
        all.forEach(function (obj) {
          var data = (obj && obj.episodeData) || {};
          var fs = String((data.fansub && data.fansub.name) || 'OpenAnime').trim();
          (data.files || []).forEach(function (f) {
            var fn = String((f && f.file) || '').trim();
            if (fn) files.push({ res: parseInt(f.resolution, 10) || 0, fansub: fs, url: cdn + '/animes/' + slug + '/' + se + '/' + fn });
          });
        });
        files.sort(function (x, y) { return y.res - x.res; });
        if (!files.length) continue;
        var subs = [];
        var imdb = (req.details || {}).imdbId;
        if (imdb) {
          try {
            var path = isTv ? 'series/' + imdb + ':' + se + ':' + ep : 'movie/' + imdb;
            var os = await ctx.http.get('https://opensubtitles-v3.strem.io/subtitles/' + path + '.json', { headers: { Accept: 'application/json' }, timeoutMs: 8000 });
            ((JSON.parse(os.text) || {}).subtitles || []).forEach(function (s, i) {
              var lang = String((s && s.lang) || '').toLowerCase();
              if ((lang === 'tur' || lang === 'tr') && /^https?:/i.test(String(s.url || '')) && subs.length < 4) subs.push({ id: 'os' + i, url: s.url, language: 'tr', name: 'Türkçe (OpenSubtitles)' });
            });
          } catch (e) { /* altyazısız */ }
        }
        return dedupeStreams(files.map(function (f) {
          return fileStream(f.url, { 'User-Agent': DEFAULT_UA }, { site: 'OpenAnime', audio: f.fansub, quality: f.res ? f.res + 'p' : undefined, kind: 'mp4', subtitles: subs });
        }));
      } catch (e) {
        console.log('[turkce] openanime: ' + (e && e.message ? e.message : e));
      }
    }
    return [];
  }
};

ADAPTERS.push(openanime);

// ---- ÇizgiMax ----
// /api/search/suggest/?q= → dizi sayfası "-S-sezon-E-bolum-izle" → servers = JSON.parse(atob(...)) →
// resolveUrl (tau) / streamUrl (+qualitiesUrl) / src (yönlendirme: dzen, ok.ru, vidmoly, doğrudan).

var cizgimax = {
  id: 'cizgimax',
  name: 'ÇizgiMax',
  types: ['tv'],

  async run(ctx, req) {
    if (!animeTv(req) || !animeAllowed(req, 'cizgi')) return [];
    var info = await animeInfo(ctx, req);
    var want = parseInt(req.season, 10) || 1;
    var wantEp = parseInt(req.episode, 10) || 1;
    var bases = animeBase(ctx, 'cizgimax');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      var qs = info.queries.slice();
      info.queries.forEach(function (x) { var c = x.replace(/[:\-–—]/g, ' ').replace(/\s+/g, ' ').trim(); if (c && qs.indexOf(c) === -1) qs.push(c); });
      for (var q = 0; q < qs.length && !hit; q += 1) {
        try {
          var s = await ctx.http.get(base + '/api/search/suggest/?q=' + encodeURIComponent(qs[q]), { headers: { Referer: base + '/' } });
          hit = pickNamed(((JSON.parse(s.text) || {}).animes || []).map(function (x) {
            return x && x.url ? { url: absUrl(String(x.url).replace(/\\\//g, '/'), base), title: x.name } : null;
          }), function (x) { return [x.title]; }, info.queries, 0.75);
        } catch (e) { /* sıradaki başlık */ }
      }
      if (!hit) continue;
      var detail = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      if (!detail || detail.status >= 400) continue;
      var epUrl = null;
      var fallback = null;
      var er = /href="([^"]*-(\d+)-sezon-(\d+)-bolum-izle\/?)"/g;
      var em;
      while ((em = er.exec(detail.text)) && !epUrl) {
        if (parseInt(em[2], 10) === want && parseInt(em[3], 10) === wantEp) epUrl = absUrl(em[1], base);
        else if (parseInt(em[3], 10) === wantEp && !fallback) fallback = absUrl(em[1], base);
      }
      epUrl = epUrl || fallback;
      if (!epUrl) continue;
      var page = await ctx.http.get(epUrl, { headers: hfcHeaders(hit.url) });
      var blob = page && (/var servers\s*=\s*JSON\.parse\(atob\("([^"]+)"\)\)/.exec(page.text) || [])[1];
      if (!blob) continue;
      var servers;
      try { servers = JSON.parse(utf8Text(base64Bytes(blob))) || []; } catch (e) { continue; }
      var jobs = [];
      servers.slice(0, 8).forEach(function (srv) {
        if (!srv) return;
        var l = String(srv.lang || '').toLowerCase();
        var tag = (l.indexOf('dub') !== -1 || l === 'tr') ? 'TR Dublaj' : ((l.indexOf('alt') !== -1 || l.indexOf('sub') !== -1) ? 'TR Altyazı' : '');
        var label = [String(srv.label || srv.type || 'Kaynak'), tag].filter(Boolean).join(' · ');
        jobs.push(async function () {
          if (srv.resolveUrl) {
            var rr = await ctx.http.get(absUrl(srv.resolveUrl, base), { headers: { Referer: epUrl } });
            var key = (JSON.parse(rr.text) || {}).id;
            return key ? tauStreams(ctx, String(key), 'ÇizgiMax', label, TAU_BASE + '/') : [];
          }
          if (srv.streamUrl) {
            var isMp4 = srv.type === 'mailru' || String(srv.streamUrl).indexOf('mp4=1') !== -1;
            if (isMp4 && srv.qualitiesUrl) {
              var qr = await ctx.http.get(absUrl(srv.qualitiesUrl, base), { headers: { Referer: epUrl } });
              return ((JSON.parse(qr.text) || {}).qualities || []).filter(function (x) { return x && x.url; }).map(function (x) {
                return fileStream(absUrl(String(x.url).replace(/\\\//g, '/'), base), { 'User-Agent': DEFAULT_UA, 'Referer': epUrl }, { site: 'ÇizgiMax', audio: label, quality: String(x.label || x.q || ''), kind: 'mp4' });
              });
            }
            var su = absUrl(srv.streamUrl, base);
            if (isMp4) return [fileStream(su, { 'User-Agent': DEFAULT_UA, 'Referer': epUrl }, { site: 'ÇizgiMax', audio: label, kind: 'mp4' })];
            return hlsStream(ctx, su, { 'User-Agent': DEFAULT_UA, 'Referer': epUrl }, { site: 'ÇizgiMax', audio: label });
          }
          if (srv.src) {
            var src = String(srv.src);
            var embed = /^(?:https?:)?\/\//i.test(src) ? absUrl(src, base) : null;
            if (!embed) {
              var red = await ctx.http.get(absUrl(src, base), { headers: { Referer: epUrl } });
              embed = red && red.finalUrl && red.finalUrl !== absUrl(src, base) ? red.finalUrl : ((/<iframe[^>]+src="([^"]+)"/i.exec((red && red.text) || '') || [])[1] || null);
            }
            if (!embed) return [];
            if (/\.(?:m3u8|mp4)(?:\?|$)/i.test(embed)) return [fileStream(embed, { 'User-Agent': DEFAULT_UA, 'Referer': epUrl }, { site: 'ÇizgiMax', audio: label })];
            return animeEmbed(ctx, embed, base + '/', 'ÇizgiMax', label);
          }
          return [];
        });
      });
      var out = await animeEmbedAll(ctx, jobs, 8);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(cizgimax);

// ---- Çizgi Site ----
// /tr liste sayfası (div.ikon-dis) → dizi sayfası article.icerik (sezon/bölüm) → bölüm sayfası VK gömmesi ya da doğrudan dosya.

var cizgisite = {
  id: 'cizgisite',
  name: 'Çizgi Site',
  types: ['tv'],

  async run(ctx, req) {
    if (!animeTv(req) || !animeAllowed(req, 'cizgi')) return [];
    var info = await animeInfo(ctx, req);
    var want = parseInt(req.season, 10) || 1;
    var wantEp = parseInt(req.episode, 10) || 1;
    var bases = animeBase(ctx, 'cizgisite');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var list = await ctx.http.get(base + '/tr', { headers: hfcHeaders(base + '/') });
      if (!list || list.status >= 400) continue;
      var shows = [];
      var re = /<div class="ikon-dis"><a href="([^"]+)"[^>]*title="([^"]+)"/gi;
      var m;
      while ((m = re.exec(list.text))) shows.push({ url: absUrl(m[1], base), title: m[2] });
      var hit = pickNamed(shows, function (x) { return [x.title]; }, info.queries, 0.8);
      if (!hit) continue;
      var detail = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/tr') });
      if (!detail || detail.status >= 400) continue;
      var exact = null;
      var byEp = null;
      var all = [];
      detail.text.split(/<article class="icerik">/i).slice(1).forEach(function (blk) {
        var href = (/<a[^>]+href="([^"]+)"/.exec(blk) || [])[1];
        if (!href) return;
        var u = absUrl(href, base);
        all.push(u);
        var se = parseInt(((/class="sezon"[^>]*>([^<]+)/.exec(blk) || [])[1] || '').replace(/\D+/g, ''), 10) || 1;
        var en = parseInt(((/class="bolum"[^>]*>([^<]+)/.exec(blk) || [])[1] || '').replace(/\D+/g, ''), 10) || parseInt((/\/(\d+)-/.exec(u) || [])[1] || '0', 10);
        if (se === want && en === wantEp && !exact) exact = u;
        if (en === wantEp && !byEp) byEp = u;
      });
      var epUrl = exact || byEp || (want === 1 && wantEp <= all.length ? all[wantEp - 1] : null);
      if (!epUrl) continue;
      var page = await ctx.http.get(epUrl, { headers: hfcHeaders(hit.url) });
      if (!page || page.status >= 400) continue;
      var jobs = [];
      var seen = {};
      var fr = /(?:src|data-src)=["']([^"']*(?:vk\.com\/video_ext|video_ext\.php)[^"']*)["']/gi;
      var fm;
      while ((fm = fr.exec(page.text))) {
        var frame = decodeEntities(absUrl(fm[1], base));
        if (!seen[frame]) { seen[frame] = true; jobs.push(vkStreams.bind(null, ctx, frame, epUrl, 'Çizgi Site', 'TR Dublaj')); }
      }
      if (!jobs.length) {
        var dr = /https?:\/\/[^"'\s<>]+?\.(?:mp4|m3u8)(?:\?[^"'\s<>]*)?/gi;
        var dm;
        while ((dm = dr.exec(page.text))) {
          if (seen[dm[0]]) continue;
          seen[dm[0]] = true;
          jobs.push((function (direct) {
            return function () { return [fileStream(direct, { 'User-Agent': DEFAULT_UA, 'Referer': epUrl }, { site: 'Çizgi Site', audio: 'TR Dublaj' })]; };
          })(dm[0]));
        }
      }
      var out = await animeEmbedAll(ctx, jobs, 6);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(cizgisite);

// ---- Türkçe Çizgi Film Arşivi ----
// /api/movies?q=&type=film|dizi → /api/movies/<slug> (IMDb eşleşmesi) → /api/episodes/<id> → kaynaklar
// (pixeldrain / Google Drive / vidmoly / nuvorel).

var turkcecizgi = {
  id: 'turkcecizgi',
  name: 'Türkçe Çizgi Film Arşivi',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    if (!animeAllowed(req, 'cizgi')) return [];
    var info = await animeInfo(ctx, req);
    var isTv = animeTv(req);
    var imdb = (req.details || {}).imdbId || '';
    var bases = animeBase(ctx, 'turkcecizgi');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var detail = null;
      for (var q = 0; q < info.queries.length && !detail; q += 1) {
        var movies;
        try { movies = (JSON.parse((await ctx.http.get(base + '/api/movies?q=' + encodeURIComponent(info.queries[q]) + '&type=' + (isTv ? 'dizi' : 'film'), { headers: { Referer: base + '/' } })).text) || {}).movies || []; } catch (e) { continue; }
        var ranked = [];
        movies.forEach(function (x) {
          if (!x || !x.slug) return;
          var s = 0;
          info.queries.forEach(function (qq) { [x.title, x.title_tr, x.title_en].forEach(function (n) { if (n) s = Math.max(s, titleScore(qq, null, String(n), null)); }); });
          if (s >= 0.75) ranked.push({ m: x, s: s });
        });
        ranked.sort(function (a, c) { return c.s - a.s; });
        var fallback = null;
        for (var i = 0; i < ranked.length && i < 4 && !detail; i += 1) {
          try {
            var d = JSON.parse((await ctx.http.get(base + '/api/movies/' + encodeURIComponent(ranked[i].m.slug), { headers: { Referer: base + '/' } })).text);
            if (!d) continue;
            var siteImdb = (/tt\d+/.exec(String(d.imdb_link || '')) || [])[0];
            if (imdb && siteImdb) { if (siteImdb === imdb) detail = d; } else if (!fallback) fallback = d;
          } catch (e) { /* sıradaki */ }
        }
        detail = detail || fallback;
      }
      if (!detail) continue;
      var langs = Array.isArray(detail.languages) ? detail.languages.join(' ') : '';
      var note = /dublaj/i.test(langs) && !/altyaz/i.test(langs) ? 'TR Dublaj' : '';
      var seasons;
      try { seasons = (JSON.parse((await ctx.http.get(base + '/api/episodes/' + encodeURIComponent(detail.id), { headers: { Referer: base + '/' } })).text) || {}).seasons || []; } catch (e) { continue; }
      var flat = [];
      seasons.forEach(function (sn) {
        ((sn && sn.episodes) || []).forEach(function (e, k) {
          flat.push({ season: Number(e.season_no != null ? e.season_no : sn.season_no) || 1, episode: Number(e.episode_no) || (k + 1), sources: e.sources || [] });
        });
      });
      var hitEp = !isTv ? flat[0] : flat.filter(function (x) { return x.season === (parseInt(req.season, 10) || 1) && x.episode === (parseInt(req.episode, 10) || 1); })[0];
      if (!hitEp) continue;
      var jobs = hitEp.sources.filter(function (s) { return s && s.type === 'embed' && s.url; }).map(function (s) {
        var label = [String(s.name || 'Kaynak'), note].filter(Boolean).join(' · ');
        return function () {
          if (!/pixeldrain\.|drive\.google|vidmoly\.|nuvorel\./i.test(s.url)) return [];
          return animeEmbed(ctx, String(s.url), base + '/', 'Türkçe Çizgi Film Arşivi', label);
        };
      });
      var out = await animeEmbedAll(ctx, jobs, 6);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(turkcecizgi);

// ---- TürkçeAnime (turkceanime.com) ----
// /ara/?q= (article.tile) → sezon bloğu ep-card data-episode (yoksa "daha fazla" sayfaları ?sayfa=) →
// /api/episode/<id>/sources (çevirmenler) → /player/<token>: #stream-url ya da tau-video gömmesi.

var turkceanime = {
  id: 'turkceanime',
  name: 'TürkçeAnime',
  types: ['tv'],

  async run(ctx, req) {
    if (!animeTv(req) || !animeAllowed(req, 'anime')) return [];
    var info = await animeInfo(ctx, req);
    var want = parseInt(req.season, 10) || 1;
    var wantEp = parseInt(req.episode, 10) || 1;
    var bases = animeBase(ctx, 'turkceanime');
    var epIdIn = function (html) {
      var re = /<a[^>]+class="[^"]*ep-card[^"]*"[^>]*>/gi;
      var m;
      while ((m = re.exec(String(html || '')))) {
        var id = (/data-episode="(\d+)"/.exec(m[0]) || [])[1];
        var href = (/href="([^"]+)"/.exec(m[0]) || [])[1] || '';
        if (id && parseInt((/(\d+)-bolum\/?/.exec(href) || [])[1] || '1', 10) === wantEp) return id;
      }
      return null;
    };
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < info.queries.length && !hit; q += 1) {
        var s = await ctx.http.get(base + '/ara/?q=' + encodeURIComponent(info.queries[q]), { headers: hfcHeaders(base + '/') });
        if (!s || s.status >= 400) continue;
        var cards = [];
        var re = /<article class="tile[\s\S]*?<\/article>/gi;
        var m;
        while ((m = re.exec(s.text))) {
          var href = (/<a[^>]+class="[^"]*tile-link[^"]*"[^>]+href="([^"]+)"/.exec(m[0]) || [])[1];
          var label = (/<[^>]*class="[^"]*tile-title[^"]*"[^>]*>([^<]+)<\/[^>]+>/.exec(m[0]) || /alt="([^"]+)"/.exec(m[0]) || [])[1];
          if (href && label) cards.push({ url: absUrl(href, base), title: label });
        }
        hit = pickNamed(cards, function (x) { return [x.title]; }, info.queries, 0.75);
      }
      if (!hit) continue;
      var detail = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      if (!detail || detail.status >= 400) continue;
      var epId = null;
      var more = null;
      var br = /<section[^>]+class="[^"]*season-block[^"]*"[^>]+data-season-block="(\d+)"[^>]*>([\s\S]*?)<\/section>/gi;
      var bm;
      while ((bm = br.exec(detail.text))) {
        if (parseInt(bm[1], 10) !== want) continue;
        epId = epIdIn(bm[2]);
        if (!epId) more = (/<p[^>]+class="[^"]*more[^"]*"[\s\S]*?<a[^>]+href="([^"]+)"/.exec(bm[2]) || [])[1];
        break;
      }
      if (!epId && more) {
        var mb = absUrl(more, base).replace(/\/+$/, '');
        var est = Math.max(1, Math.ceil(wantEp / 48));
        var pages = [est, est - 1, est + 1].filter(function (x, i, a) { return x >= 1 && a.indexOf(x) === i; });
        for (var p = 0; p < pages.length && !epId; p += 1) {
          var ph = await ctx.http.get(mb + '/?sayfa=' + pages[p], { headers: hfcHeaders(hit.url) });
          if (ph && ph.status < 400) epId = epIdIn(ph.text);
        }
      }
      if (!epId) continue;
      var data;
      try { data = JSON.parse((await ctx.http.get(base + '/api/episode/' + epId + '/sources', { headers: { Referer: hit.url } })).text) || {}; } catch (e) { continue; }
      var jobs = [];
      (data.translators || []).forEach(function (tr) {
        var picked = 0;
        ((tr && tr.sources) || []).forEach(function (src) {
          if (!src || src.locked || !src.token || picked >= 2 || jobs.length >= 4) return;
          picked += 1;
          var label = String(tr.name || 'Çevirmen').trim() + (tr.dub ? ' · TR Dublaj' : ' · TR Altyazı');
          var q = (/(\d{3,4})p/i.exec(String(src.quality || '')) || [])[1];
          jobs.push(async function () {
            var pl = await ctx.http.get(base + '/player/' + encodeURIComponent(src.token), { headers: { Referer: base + '/' } });
            if (!pl || pl.status >= 400) return [];
            var target = (/id="stream-url"[^>]*>([\s\S]*?)<\/script>/.exec(pl.text) || [])[1];
            if (target) {
              var stream = absUrl(target.trim().replace(/^"+|"+$/g, ''), base);
              if (stream.indexOf('/hls?') !== -1) {
                var um = /[?&]u=([^&#]+)/.exec(stream);
                if (um) { try { var dec = decodeURIComponent(um[1].replace(/\+/g, ' ')); if (/^https?:\/\//i.test(dec)) stream = dec; } catch (e) { /* vekil adresi kalsın */ } }
              }
              var mp4 = stream.indexOf('.mp4') !== -1 || stream.indexOf('/mp4/') !== -1;
              return [fileStream(stream, { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, { site: 'TürkçeAnime', audio: label, quality: q ? q + 'p' : undefined, kind: mp4 ? 'mp4' : 'hls' })];
            }
            var frame = (/<iframe[^>]+src="([^"]+)"/.exec(pl.text) || [])[1];
            if (frame && frame.indexOf('tau-video') !== -1) return tauStreams(ctx, absUrl(frame, base), 'TürkçeAnime', label, TAU_BASE + '/');
            return [];
          });
        });
      });
      var out = await animeEmbedAll(ctx, jobs, 4);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(turkceanime);

// ---- TurkAnime TV (turkanime.live) ----
// /api/search.php?q= → /dizi|film/<slug> → "-S-sezon-E-bolum" → encodedContent (base64 iframe) →
// oynatıcı: hlsStorageDomain + src (+ tracksData altyazıları).

var turkanimetv = {
  id: 'turkanimetv',
  name: 'TurkAnime TV',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    if (!animeAllowed(req, 'anime')) return [];
    var info = await animeInfo(ctx, req);
    var isTv = animeTv(req);
    var want = parseInt(req.season, 10) || 1;
    var wantEp = parseInt(req.episode, 10) || 1;
    var bases = animeBase(ctx, 'turkanimetv');
    var jsVal = function (html, key) {
      var m = new RegExp('\\b' + key + '\\s*:\\s*"([^"]*)"').exec(String(html || ''));
      return m ? jsUnescape(m[1]) : null;
    };
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < info.queries.length && !hit; q += 1) {
        try {
          var s = await ctx.http.get(base + '/api/search.php?q=' + encodeURIComponent(info.queries[q]), { headers: { Referer: base + '/' } });
          hit = pickNamed(((JSON.parse(s.text) || {}).results || []).filter(function (x) { return x && String(x.slug || '').replace(/^\/+|\/+$/g, ''); }),
            function (x) { return [x.title]; }, info.queries, 0.75,
            function (x) { return (String(x.type || '') === 'movie') === !isTv ? 0.1 : -0.3; });
        } catch (e) { /* sıradaki başlık */ }
      }
      if (!hit) continue;
      var pageUrl = base + '/' + (String(hit.type) === 'movie' ? 'film' : 'dizi') + '/' + String(hit.slug).replace(/^\/+|\/+$/g, '');
      if (isTv) {
        var detail = await ctx.http.get(pageUrl, { headers: hfcHeaders(base + '/') });
        if (!detail || detail.status >= 400) continue;
        var exact = null;
        var fallback = null;
        var er = /href="([^"]*\/bolum\/[^"]+)"/g;
        var em;
        while ((em = er.exec(detail.text)) && !exact) {
          var u = absUrl(em[1], base);
          var slot = /-(\d+)-sezon-(\d+)-bolum\/?$/.exec(u);
          if (!slot) continue;
          if (parseInt(slot[1], 10) === want && parseInt(slot[2], 10) === wantEp) exact = u;
          else if (parseInt(slot[2], 10) === wantEp && !fallback) fallback = u;
        }
        pageUrl = exact || fallback;
        if (!pageUrl) continue;
      }
      var page = await ctx.http.get(pageUrl, { headers: hfcHeaders(base + '/') });
      var blob = page && (/encodedContent\s*=\s*'([A-Za-z0-9+/=]+)'/.exec(page.text) || [])[1];
      if (!blob) continue;
      var src = (/<iframe[^>]+src="([^"]+)"/.exec(base64Latin1(blob)) || [])[1];
      if (!src) continue;
      var iframeUrl = urlJoin(pageUrl, src);
      var player = await ctx.http.get(iframeUrl, { headers: hfcHeaders(pageUrl) });
      if (!player || player.status >= 400) continue;
      var storage = jsVal(player.text, 'hlsStorageDomain');
      var path = jsVal(player.text, 'src');
      if (!storage || !path) continue;
      var root = storage.replace(/\/+$/, '');
      var master = root + '/' + path.replace(/^\/+/, '');
      var basePath = (jsVal(player.text, 'hlsBasePath') || '').replace(/^\/+|\/+$/g, '');
      var subs = [];
      var tracksRaw = (/tracksData\s*:\s*(\{[\s\S]*?\})\s*,\s*hlsBasePath/.exec(player.text) || [])[1];
      if (tracksRaw) {
        try {
          (JSON.parse(tracksRaw).subtitles || []).forEach(function (t, i) {
            var p = String((t && t.url) || '').trim();
            if (p && subs.length < 4) subs.push({ id: 'tat' + i, url: root + '/' + (basePath ? basePath + '/' : '') + p.replace(/^\/+/, ''), language: subLangCode(t.lang || t.name), name: String(t.name || t.lang || 'Türkçe') });
          });
        } catch (e) { /* altyazısız */ }
      }
      return hlsStream(ctx, master, { 'User-Agent': DEFAULT_UA, 'Referer': iframeUrl }, { site: 'TurkAnime TV', audio: 'TR Altyazı', subtitles: subs });
    }
    return [];
  }
};

ADAPTERS.push(turkanimetv);

// ===== Parti 7: kalan Türkçe diziler / Kore-Asya dizileri =====

function siteTv(req) {
  return req.mediaType === 'tv' || req.mediaType === 'series';
}

function siteBases(ctx, id) {
  return candidates(ctx.config, id).map(function (b) { return b.replace(/\/+$/, ''); });
}

function jsonOr(text, fallback) {
  try { return JSON.parse(text); } catch (e) { return fallback; }
}

// Bayt aralığı isteğiyle adresin gerçekten dosya döndürdüğünü (HTML hata sayfası değil) denetler.
async function probeMedia(ctx, url, referer) {
  try {
    var h = { 'User-Agent': DEFAULT_UA, Range: 'bytes=0-1023' };
    if (referer) h.Referer = referer;
    var r = await ctx.http.get(url, { headers: h, timeoutMs: 8000 });
    return !!r && r.status < 400 && !/^\s*<(?:!doctype|html|head|body)/i.test(String(r.text || ''));
  } catch (e) { return false; }
}

function subLabelLang(lang, label) {
  var s = (String(lang || '') + ' ' + String(label || '')).toLowerCase();
  if (/türk|turk|\btr\b/.test(s)) return 'tr';
  if (/ingiliz|english|\ben\b|\beng\b/.test(s)) return 'en';
  return String(lang || '').toLowerCase().split('-')[0].replace(/[^a-z]/g, '') || 'tr';
}

// ---- Sinemetrik ----
// /api/search?q= (tür + TMDB kimlikli slug) → film sayfası _s1… değişkenleri ya da /api/dizi/<id>/sezon/<S>/bolumler →
// s1.php / s2.php / s3.php / s1dual-resolve.php uç noktaları ({success, stream, subtitles}).

var SINEMETRIK_BOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

function sinemetrikHints(base, ep) {
  var out = [];
  var get = function (re, s) { return (re.exec(String(s || '')) || [])[1] || ''; };
  var s1d = get(/[?&]e=([^&"]+)/, ep.server1_dual_player_url);
  if (s1d) out.push([base + '/s1dual-resolve.php?e=' + encodeURIComponent(s1d), 'DUAL']);
  var vip2 = get(/[?&]vip=([^&"]+)/, ep.server1_vip2_player_url);
  if (vip2) out.push([base + '/s1.php?t=vip2&embed=' + encodeURIComponent(vip2), 'VIP2']);
  var vip3 = get(/[?&]vip=([^&"]+)/, ep.server1_vip3_player_url);
  if (vip3) out.push([base + '/s1.php?t=vip3&embed=' + encodeURIComponent(vip3), 'VIP3']);
  var vip1 = String(ep.server1_vip1_embed_url || '').trim();
  if (/^https?:\/\//i.test(vip1)) out.push([base + '/s1.php?t=vip&embed=' + encodeURIComponent(base64Encode(utf8Bytes(vip1))), 'VIP']);
  if (/^\d+$/.test(String(ep.id || ''))) out.push([base + '/s3.php?t=main&ep=' + ep.id, 'Ana']);
  if (/^\d+$/.test(String(ep.server1_dp_id || ''))) out.push([base + '/s1.php?t=ultra&id=' + ep.server1_dp_id + '&k=jw', 'ULTRA']);
  var rv = get(/[?&]rv=([^&"]+)/, ep.server1_liderfilm_embed_url || ep.server1_alt4_embed_url);
  if (rv) out.push([base + '/s3.php?t=main&url=' + rv, 'Ana']);
  var pv = get(/pv=([A-Za-z0-9_-]+)/, ep.server1_player_url);
  if (pv) out.push([base + '/s1.php?t=main&id=' + pv, 'Ana']);
  var s2 = String(ep.server2_ultra_hash || '');
  if (s2 && s2 !== 'None') out.push([base + '/s2.php?t=ultra&id=' + encodeURIComponent(s2) + '&cdp=' + (String(ep.server2_ultra_provider || '') === 'hlszone' ? 'hlszone' : 'canliplayer'), 'ULTRA']);
  return out;
}

async function sinemetrikResolve(ctx, base, endpoints) {
  var jobs = endpoints.map(function (ep) {
    return async function () {
      var r = await ctx.http.get(ep[0], { headers: { 'User-Agent': SINEMETRIK_BOT, Referer: base + '/test-player.php?embed=1' } });
      var d = jsonOr(r && r.text, null);
      if (!d || !d.success || !/^https?:/i.test(String(d.stream || ''))) return [];
      var subs = (d.subtitles || []).filter(function (s) { return s && /^https?:/i.test(String(s.url || '')); }).map(function (s, i) {
        var lang = String(s.lang || 'tr').toLowerCase();
        return { id: 'sm' + i, url: s.url, language: lang, name: String(s.label || lang).trim() };
      });
      var stream = String(d.stream);
      var cands = [stream];
      var rm = /media-relay\.php\?(.+)$/i.exec(stream);
      if (rm && base + '/media-relay.php?' + rm[1] !== stream) cands.push(base + '/media-relay.php?' + rm[1]);
      for (var i = 0; i < cands.length; i += 1) {
        if (!(await probeMedia(ctx, cands[i]))) continue;
        var hls = /\.m3u8(\?|$)/i.test(cands[i]) || cands[i].indexOf('media-relay.php') !== -1 || /\/(?:mb|m[a-z0-9]|hls)\//i.test(cands[i]);
        return [fileStream(cands[i], { 'User-Agent': DEFAULT_UA }, { site: 'Sinemetrik', audio: ep[1], kind: hls ? 'hls' : 'mp4', subtitles: subs })];
      }
      return [];
    };
  });
  return animeEmbedAll(ctx, jobs, 8);
}

var sinemetrik = {
  id: 'sinemetrik',
  name: 'Sinemetrik',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var isTv = siteTv(req);
    var d = req.details || {};
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'sinemetrik');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(base + '/api/search?q=' + encodeURIComponent(queries[q]), { headers: { 'User-Agent': SINEMETRIK_BOT } });
        var rows = ((jsonOr(s && s.text, {}) || {}).results || []).filter(function (r) { return r && r.type === (isTv ? 'tv' : 'movie'); });
        var byId = req.tmdbId ? rows.filter(function (r) { return new RegExp('-' + req.tmdbId + '$').test(String(r.slug || '')); })[0] : null;
        hit = byId || pickNamed(rows.filter(function (r) { return !d.year || !r.date || String(r.date).slice(0, 4) === String(d.year); }),
          function (r) { return [r.name]; }, queries, 0.85);
      }
      if (!hit) continue;
      var endpoints = [];
      if (!isTv) {
        var page = await ctx.http.get(base + '/film/' + hit.slug, { headers: { 'User-Agent': SINEMETRIK_BOT } });
        var html = (page && page.text) || '';
        var g = function (re) { return (re.exec(html) || [])[1]; };
        var s1d = g(/_s1dualUrl\s*=\s*"[^"]*[?&]e=([^&"]+)/);
        if (s1d) endpoints.push([base + '/s1dual-resolve.php?e=' + encodeURIComponent(s1d), 'DUAL']);
        if (hit.id) {
          endpoints.push([base + '/s3.php?t=main&id=' + encodeURIComponent(String(hit.id)) + '&server=4', 'DUAL']);
          endpoints.push([base + '/s3.php?t=main&id=' + encodeURIComponent(String(hit.id)), 'Ana']);
        }
        var vip = g(/_s1vipUrl\s*=\s*"[^"]*[?&]vip=([A-Za-z0-9_=-]+)/);
        if (vip) endpoints.push([base + '/s1.php?t=vip&embed=' + encodeURIComponent(vip), 'VIP']);
        var vip3 = g(/_s1vip3Url\s*=\s*"[^"]*[?&]vip=([A-Za-z0-9_=-]+)/);
        if (vip3) endpoints.push([base + '/s1.php?t=vip3&embed=' + encodeURIComponent(vip3), 'VIP3']);
        var dp = g(/_s1dpUrl\s*=\s*"[^"]*dp=(\d+)/);
        if (dp) endpoints.push([base + '/s1.php?t=ultra&id=' + dp + '&k=jw', 'ULTRA']);
        var pv = g(/_s1url\s*=\s*"[^"]*pv=([A-Za-z0-9_-]+)/);
        if (pv) endpoints.push([base + '/s1.php?t=main&id=' + pv, 'Ana']);
      } else {
        var er = await ctx.http.get(base + '/api/dizi/' + hit.id + '/sezon/' + (parseInt(req.season, 10) || 1) + '/bolumler', { headers: { 'User-Agent': SINEMETRIK_BOT } });
        var ep = ((jsonOr(er && er.text, {}) || {}).episodes || []).filter(function (x) { return x && parseInt(x.episode_number, 10) === (parseInt(req.episode, 10) || 1); })[0];
        if (ep) endpoints = sinemetrikHints(base, ep);
      }
      if (!endpoints.length) continue;
      var out = await sinemetrikResolve(ctx, base, endpoints);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(sinemetrik);

// ---- FilmizleCH ----
// /api/search.php?q= (yedek: /arama?q= kartları) → film ya da /sezon-S/bolum-E → data-pid/ts/sig →
// /api/player-token.php → oynatıcı sayfası src (stream.php?url= sarmalı açılır) + subs.

var filmizlech = {
  id: 'filmizlech',
  name: 'FilmizleCH',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var isTv = siteTv(req);
    var d = req.details || {};
    var queries = queryVariants(d);
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var typeOk = function (t, u) {
      t = String(t || '').toLowerCase();
      u = String(u || '').toLowerCase();
      return isTv ? (t === 'dizi' || t === 'anime' || u.indexOf('/dizi/') !== -1 || u.indexOf('/anime/') !== -1) : (t === 'film' || u.indexOf('/film/') !== -1);
    };
    var bases = siteBases(ctx, 'filmizlech');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var pageUrl = null;
      for (var q = 0; q < queries.length && !pageUrl; q += 1) {
        var cards = [];
        var s = await ctx.http.get(base + '/api/search.php?q=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        ((jsonOr(s && s.text, {}) || {}).items || []).forEach(function (it) {
          if (it && it.url) cards.push({ url: absUrl(it.url, base), type: it.type, names: [it.title, it.original], year: parseInt(it.year, 10) || null });
        });
        if (!cards.length) {
          var h = await ctx.http.get(base + '/arama?q=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
          var re = /<a[^>]+href="([^"]+)"[^>]*class="[^"]*\bmc\b[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
          var m;
          while (h && (m = re.exec(h.text))) {
            var t = (/<strong[^>]*class="[^"]*mc-title[^"]*"[^>]*>([^<]+)<\/strong>/i.exec(m[2]) || /alt="([^"]+)"/i.exec(m[2]) || [])[1];
            if (t) cards.push({ url: absUrl(m[1], base), type: '', names: [decodeEntities(t)], year: parseInt((/<span>((?:19|20)\d{2})<\/span>/.exec(m[2]) || [])[1], 10) || null });
          }
        }
        var hit = pickNamed(cards.filter(function (c) { return typeOk(c.type, c.url) && (!d.year || !c.year || Math.abs(c.year - d.year) <= 1); }),
          function (c) { return c.names; }, queries, 0.85);
        if (hit) pageUrl = hit.url;
      }
      if (!pageUrl) continue;
      var page = await ctx.http.get(pageUrl, { headers: hfcHeaders(base + '/') });
      if (!page || page.status >= 400) continue;
      var html = page.text;
      if (isTv) {
        var eh = (new RegExp('href="([^"]*/sezon-' + se + '/bolum-' + ep + '(?:/|\\?|")?[^"]*)"', 'i').exec(html) || [])[1];
        if (!eh) continue;
        pageUrl = absUrl(eh.replace(/"$/, ''), base);
        var epPage = await ctx.http.get(pageUrl, { headers: hfcHeaders(base + '/') });
        if (!epPage || epPage.status >= 400) continue;
        html = epPage.text;
      }
      var tokens = [];
      var tr = /data-pid="([^"]+)"[^>]*data-ts="([^"]+)"[^>]*data-sig="([^"]+)"/gi;
      var tm;
      while ((tm = tr.exec(html)) && tokens.length < 4) {
        if (!tokens.some(function (x) { return x.pid === tm[1]; })) tokens.push({ pid: tm[1], ts: tm[2], sig: tm[3] });
      }
      var ref = pageUrl;
      var jobs = tokens.map(function (tok, idx) {
        return async function () {
          var tk = await ctx.http.get(base + '/api/player-token.php?pid=' + encodeURIComponent(tok.pid) + '&_t=' + encodeURIComponent(tok.ts) + '&_s=' + encodeURIComponent(tok.sig), { headers: hfcHeaders(ref) });
          var td = jsonOr(tk && tk.text, {}) || {};
          var playerUrl = String(td.url || '').trim();
          if (!/^https?:\/\//i.test(playerUrl) || /vidsrc\.mov/i.test(playerUrl)) return [];
          var tab = String(td.name || ('Oynatıcı ' + (idx + 1))).trim();
          var ph = await ctx.http.get(playerUrl, { headers: hfcHeaders(ref) });
          var raw = ph && (/\bsrc\s*:\s*["']([^"']+)["']/.exec(ph.text) || [])[1];
          if (!raw) return [];
          raw = raw.replace(/\\u0026/g, '&').replace(/\\\//g, '/').trim();
          var inner = '';
          var um = /\/player\/stream\.php\?(?:[^#]*&)?url=([^&#]+)/i.exec(raw);
          if (um) { try { inner = decodeURIComponent(um[1].replace(/\+/g, ' ')); } catch (e) { inner = ''; } }
          var url = /^https?:\/\//i.test(inner) ? inner : urlJoin(playerUrl, raw);
          var subs = [];
          var subRaw = (/\bsubs\s*:\s*(\[[\s\S]*?\])/.exec(ph.text) || [])[1];
          (jsonOr(subRaw, []) || []).forEach(function (it, i) {
            if (!it || !it.url || subs.length >= 6) return;
            var su = String(it.url).replace(/\\u0026/g, '&').replace(/\\\//g, '/');
            var sm = /\/player\/stream\.php\?(?:[^#]*&)?url=([^&#]+)/i.exec(su);
            var direct = sm ? decodeURIComponent(sm[1]) : urlJoin(playerUrl, su);
            subs.push({ id: 'fch' + i, url: direct, language: subLabelLang(it.lang, it.label), name: String(it.label || 'Türkçe') + (it.forced ? ' (Forced)' : '') });
          });
          var headers = { 'User-Agent': DEFAULT_UA };
          if (!inner) headers.Referer = playerUrl;
          return hlsStream(ctx, url, headers, { site: 'FilmizleCH', audio: tab, subtitles: subs });
        };
      });
      var out = await animeEmbedAll(ctx, jobs, 4);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(filmizlech);

// ---- HDKore ----
// /api/v3/search-preview?q= → dizi sayfası "-N-bolum" → bölüm sayfası: /api/api-player/episode-url (+altyazı)
// ve iframe'ler (Playmata/Dood pass_md5).

async function doodStream(ctx, embed, referer, site, label) {
  try {
    var origin = urlOrigin(embed) || 'https://playmata.com';
    var page = await ctx.http.get(embed, { headers: hfcHeaders(referer) });
    var md5Path = (/(\/pass_md5\/[^'"\s)]+)/.exec((page && page.text) || '') || [])[1];
    if (!md5Path) return [];
    var tok = md5Path.replace(/\/+$/, '').split('/').pop();
    var body = await ctx.http.get(origin + md5Path, { headers: hfcHeaders(embed) });
    var clean = String((body && body.text) || '').trim();
    if (!/^https?:/i.test(clean)) return [];
    var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    var rnd = '';
    for (var i = 0; i < 10; i += 1) rnd += chars.charAt(Math.floor(Math.random() * chars.length));
    var url = clean + rnd + (tok ? '?token=' + tok + '&expiry=' + Date.now() : '');
    return [fileStream(url, { 'User-Agent': DEFAULT_UA, 'Referer': origin + '/' }, { site: site, audio: label, kind: 'mp4' })];
  } catch (e) { return []; }
}

var hdkore = {
  id: 'hdkore',
  name: 'HDKore',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req)) return [];
    var queries = queryVariants(req.details || {});
    var n = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'hdkore');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var seriesUrl = null;
      for (var q = 0; q < queries.length && !seriesUrl; q += 1) {
        var s = await ctx.http.get(base + '/api/v3/search-preview?q=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var hit = pickNamed(((jsonOr(s && s.text, {}) || {}).items || []).filter(function (r) { return r && r.source !== 'catalog' && (r.url || r.slug); }),
          function (r) { return [r.name]; }, queries, 0.85);
        if (hit) seriesUrl = hit.url ? absUrl(hit.url, base) : base + '/dizi/' + hit.slug;
      }
      if (!seriesUrl) continue;
      var sp = await ctx.http.get(seriesUrl, { headers: hfcHeaders(base + '/') });
      if (!sp || sp.status >= 400) continue;
      var epUrl = null;
      var firstEp = null;
      var re = /href="([^"]*\/bolum\/[^"]+)"/gi;
      var m;
      while ((m = re.exec(sp.text)) && !epUrl) {
        var u = absUrl(m[1], base);
        if (!firstEp) firstEp = u;
        var em = /-(\d+)-bolum\/?$/i.exec(u);
        if (em && parseInt(em[1], 10) === n) epUrl = u;
      }
      epUrl = epUrl || (n === 1 ? firstEp : null);
      if (!epUrl) continue;
      var page = await ctx.http.get(epUrl, { headers: hfcHeaders(seriesUrl) });
      if (!page || page.status >= 400) continue;
      var html = page.text;
      var jobs = [];
      var entId = (/data-entertainment-id="([^"]+)"/.exec(html) || [])[1];
      var pt = (/data-api-pt="([^"]+)"/.exec(html) || /return\s+"(eyJ[^"]+)"/.exec(html) || [])[1];
      if (entId && pt) {
        jobs.push(async function () {
          var r = await ctx.http.get(base + '/api/api-player/episode-url/' + encodeURIComponent(entId) + '/' + n + '?pt=' + encodeURIComponent(pt), {
            headers: { Referer: epUrl, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
          });
          var j = jsonOr(r && r.text, {}) || {};
          var v = String(j.video_url || '').replace(/\\\//g, '/').trim();
          if (!/^https?:/i.test(v)) return [];
          var sub = String(j.subtitle_url || '').replace(/\\\//g, '/').trim();
          var subs = /^https?:/i.test(sub) && (await probeMedia(ctx, sub, base + '/')) ? [{ id: 'hk0', url: sub, language: 'tr', name: 'Türkçe' }] : [];
          var hls = String(j.video_type || '').toLowerCase() === 'hls' || /\.m3u8/i.test(v);
          return [fileStream(v, { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, { site: 'HDKore', audio: String(j.platform || 'TR Altyazı').trim(), kind: hls ? 'hls' : 'mp4', subtitles: subs })];
        });
      }
      var seen = {};
      var fr = /<iframe[^>]+(?:src|data-src)="([^"]+)"/gi;
      var fm;
      while ((fm = fr.exec(html))) {
        var raw = fm[1];
        if (/\$\{|youtube|youtu\.be|dramaizle\.site/i.test(raw)) continue;
        var full = absUrl(raw, base);
        if (seen[full]) continue;
        seen[full] = true;
        jobs.push(doodStream.bind(null, ctx, full, epUrl, 'HDKore', 'Playmata'));
      }
      var out = await animeEmbedAll(ctx, jobs, 6);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(hdkore);

// ---- DramaDizilerim ----
// /diziler?q= (card-link) → /izle/<slug>?s=&e= → data-episode-id → /api/playback (url / compatibilityUrl / fallbackUrls + captions).

var dramadizilerim = {
  id: 'dramadizilerim',
  name: 'DramaDizilerim',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req)) return [];
    var queries = queryVariants(req.details || {});
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'dramadizilerim');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var seriesUrl = null;
      for (var q = 0; q < queries.length && !seriesUrl; q += 1) {
        var s = await ctx.http.get(base + '/diziler?q=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var re = /<a class="card-link"[\s\S]*?<\/a>/gi;
        var m;
        while (s && (m = re.exec(s.text))) {
          var u = (/href="([^"]+)"/.exec(m[0]) || [])[1];
          var t = (/aria-label="([^"]+)"/.exec(m[0]) || /<h3[^>]*>([^<]+)<\/h3>/.exec(m[0]) || /alt="([^"]+)"/.exec(m[0]) || [])[1];
          if (u && t && u.indexOf('/dizi/') !== -1) cards.push({ url: absUrl(u, base), title: decodeEntities(t).replace(/\s*—.*$/, '').trim() });
        }
        var hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
        if (hit) seriesUrl = hit.url;
      }
      if (!seriesUrl) continue;
      var detail = await ctx.http.get(seriesUrl, { headers: hfcHeaders(base + '/') });
      if (!detail || detail.status >= 400) continue;
      var slug = seriesUrl.replace(/^.*\/dizi\//, '').split('?')[0].replace(/\/$/, '');
      var watchUrl = null;
      var wr = /href="([^"]*\/izle\/[^"]+)"/gi;
      var wm;
      while ((wm = wr.exec(detail.text)) && !watchUrl) {
        var wu = absUrl(decodeEntities(wm[1]), base);
        var ws = parseInt((/[?&]s=(\d+)/.exec(wu) || [])[1] || '1', 10);
        var we = parseInt((/[?&]e=(\d+)/.exec(wu) || [])[1] || '1', 10);
        if (ws === se && we === ep) watchUrl = wu;
      }
      watchUrl = watchUrl || (se === 1 && ep === 1 ? base + '/izle/' + slug : base + '/izle/' + slug + '?s=' + se + '&e=' + ep);
      var page = await ctx.http.get(watchUrl, { headers: hfcHeaders(seriesUrl) });
      var epId = page && (/data-episode-id="([^"]+)"/.exec(page.text) || [])[1];
      if (!epId) continue;
      var pr = await ctx.http.get(base + '/api/playback?episodeId=' + encodeURIComponent(epId), { headers: { Referer: watchUrl, Origin: base } });
      var pb = jsonOr(pr && pr.text, null);
      if (!pb) continue;
      var cands = [pb.url, pb.compatibilityUrl].concat(pb.fallbackUrls || []).filter(Boolean).map(function (x) { return absUrl(String(x), base); });
      var stream = null;
      for (var c = 0; c < cands.length && !stream; c += 1) if (await probeMedia(ctx, cands[c], watchUrl)) stream = cands[c];
      if (!stream) continue;
      var subs = (Array.isArray(pb.captions) ? pb.captions : []).filter(function (x) { return x && x.url; }).slice(0, 6).map(function (x, i) {
        return { id: 'dd' + i, url: absUrl(x.url, base), language: subLabelLang(x.language, x.label), name: String(x.label || x.language || 'Türkçe') };
      });
      var hls = String(pb.kind || '').toLowerCase().indexOf('hls') !== -1 || stream.indexOf('.m3u8') !== -1;
      return [fileStream(stream, { 'User-Agent': DEFAULT_UA, 'Referer': watchUrl }, { site: 'DramaDizilerim', audio: 'TR Altyazı', kind: hls ? 'hls' : 'mp4', subtitles: subs })];
    }
    return [];
  }
};

ADAPTERS.push(dramadizilerim);

// ---- DramaDünyam ----
// /?s= (article kartları) → yazı kimliği (asdi-data / postid-N) → /wp-json/asdi/v1/stream?post=&ep= (sources / url).

var dramadunyam = {
  id: 'dramadunyam',
  name: 'DramaDünyam',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req)) return [];
    var queries = queryVariants(req.details || {});
    var n = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'dramadunyam');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var host = base.replace(/^https?:\/\/(?:www\.)?/i, '');
      var postUrl = null;
      for (var q = 0; q < queries.length && !postUrl; q += 1) {
        var s = await ctx.http.get(base + '/?s=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var re = /<article[^>]*class="[^"]*(?:loop-entry|entry)[^"]*"[^>]*>([\s\S]*?)<\/article>/gi;
        var m;
        while (s && (m = re.exec(s.text))) {
          var hm = /href="(https?:\/\/[^"]+\/[^"]+)"/i.exec(m[1]);
          if (!hm || /\/category\/|\/tag\//i.test(hm[1])) continue;
          var tm = /<(?:h2|h3)[^>]*>([\s\S]*?)<\/(?:h2|h3)>/i.exec(m[1]) || /alt="([^"]+)"/i.exec(m[1]);
          if (tm) cards.push({ url: hm[1], title: stripTags(decodeEntities(tm[1])).trim() });
        }
        var hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
        if (hit) postUrl = hit.url;
      }
      if (!postUrl) continue;
      var det = await ctx.http.get(postUrl, { headers: hfcHeaders(base + '/') });
      if (!det || det.status >= 400) continue;
      var postId = ((jsonOr((/<script[^>]*class="[^"]*asdi-data[^"]*"[^>]*>([\s\S]*?)<\/script>/i.exec(det.text) || [])[1], {}) || {}).post) || (/postid-(\d+)/.exec(det.text) || [])[1];
      if (!postId) continue;
      var r = await ctx.http.get(base + '/wp-json/asdi/v1/stream?post=' + postId + '&ep=' + n, { headers: { Referer: postUrl, Origin: base } });
      var json = jsonOr(r && r.text, {}) || {};
      var out = [];
      var seen = {};
      var add = function (u, q, type) {
        u = String(u || '').trim();
        if (!/^https?:/i.test(u) || /apishop\.cloud\/api\//i.test(u) || seen[u]) return;
        seen[u] = true;
        var mp4 = type === 'mp4' || /\.mp4(\?|$)/i.test(u);
        var headers = u.indexOf(host) !== -1 ? { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' } : { 'User-Agent': DEFAULT_UA };
        q = String(q || '').trim();
        out.push(fileStream(u, headers, { site: 'DramaDünyam', audio: 'TR Altyazı', quality: q ? (/^\d+$/.test(q) ? q + 'p' : q) : undefined, kind: mp4 ? 'mp4' : 'hls' }));
      };
      (json.sources || []).forEach(function (x) { if (x) add(x.url, x.quality, x.type); });
      if (!out.length) add(json.url, '', json.type);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(dramadunyam);

// ---- DramaVakti ----
// /diziler?q= → dizi sayfası "bolum-N" → bölüm sayfası data-csrf + data-refresh-path (platform_session çerezi) →
// POST csrf → {url, kind, subtitle}; yedek: <video|source> adresleri.

var dramavakti = {
  id: 'dramavakti',
  name: 'DramaVakti',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req)) return [];
    var queries = queryVariants(req.details || {});
    var n = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'dramavakti');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var seriesUrl = null;
      for (var q = 0; q < queries.length && !seriesUrl; q += 1) {
        var s = await ctx.http.get(base + '/diziler?q=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var seen = {};
        var re = /<a[^>]+href="([^"]*\/dizi\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        var m;
        while (s && (m = re.exec(s.text))) {
          var href = m[1].split('?')[0].split('#')[0];
          if (/\/bolum-|\/tur\//i.test(href)) continue;
          var full = absUrl(href, base);
          if (seen[full]) continue;
          seen[full] = true;
          var t = (/alt="([^"]+)"/i.exec(m[2]) || /<h[234][^>]*>([^<]+)/i.exec(m[2]) || [])[1] || stripTags(m[2]);
          cards.push({ url: full, title: decodeEntities(t).trim() });
        }
        var hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
        if (hit) seriesUrl = hit.url;
      }
      if (!seriesUrl) continue;
      var sp = await ctx.http.get(seriesUrl, { headers: hfcHeaders(base + '/') });
      if (!sp || sp.status >= 400) continue;
      var epUrl = null;
      var firstEp = null;
      var er = /href="([^"]*\/bolum-(\d+)[^"]*)"/gi;
      var em;
      while ((em = er.exec(sp.text)) && !epUrl) {
        var eu = absUrl(em[1], base);
        if (!firstEp) firstEp = eu;
        if (parseInt(em[2], 10) === n) epUrl = eu;
      }
      epUrl = epUrl || (n === 1 ? firstEp : null);
      if (!epUrl) continue;
      var page = await ctx.http.get(epUrl, { headers: hfcHeaders(seriesUrl) });
      if (!page || page.status >= 400) continue;
      var html = page.text;
      var csrf = (/data-csrf=["']([^"']+)["']/i.exec(html) || [])[1];
      var refresh = (/data-refresh-path=["']([^"']+)["']/i.exec(html) || [])[1];
      if (csrf && refresh) {
        var cookie = (/platform_session=([^;\s]+)/i.exec(String(page.setCookie || '')) || [])[1];
        var headers = { Referer: epUrl, Origin: base, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
        if (cookie) headers.Cookie = 'platform_session=' + cookie;
        var pr = await ctx.http.postForm(urlJoin(epUrl, refresh), { csrf: csrf }, { headers: headers });
        var j = jsonOr(pr && pr.text, {}) || {};
        var u = j.url ? urlJoin(epUrl, String(j.url)) : '';
        if (/^https?:/i.test(u)) {
          var subs = j.subtitle ? [{ id: 'dv0', url: urlJoin(epUrl, String(j.subtitle)), language: 'tr', name: 'Türkçe' }] : [];
          var hls = j.kind === 'hls' || /\.m3u8(\?|$)/i.test(u);
          return [fileStream(u, { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, { site: 'DramaVakti', audio: 'TR Altyazı', kind: hls ? 'hls' : 'mp4', subtitles: subs })];
        }
      }
      var out = [];
      var vr = /<(?:video|source)[^>]+(?:data-hls-src|src)="([^"]+)"/gi;
      var vm;
      while ((vm = vr.exec(html))) {
        var vu = urlJoin(epUrl, vm[1].replace(/&amp;/g, '&').trim());
        if (!/^https?:/i.test(vu) || /\.(?:jpe?g|png|webp|gif|svg)(?:\?|$)/i.test(vu)) continue;
        out = out.concat(await hlsStream(ctx, vu, { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, { site: 'DramaVakti', audio: 'TR Altyazı' }));
      }
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(dramavakti);

// ---- MiniDiziİzle ----
// /wp-json/minidizizle/v1/arama?q= → dizi sayfası "/bolum/…-N-bolum" → data-bolum + data-jeton →
// /wp-json/minidizizle/v1/playback/<id>?token= → video_url (+ altyazılar).

var minidiziizle = {
  id: 'minidiziizle',
  name: 'MiniDiziİzle',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req)) return [];
    var queries = queryVariants(req.details || {});
    var n = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'minidiziizle');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var seriesUrl = null;
      for (var q = 0; q < queries.length && !seriesUrl; q += 1) {
        var s = await ctx.http.get(base + '/wp-json/minidizizle/v1/arama?q=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var hit = pickNamed(((jsonOr(s && s.text, {}) || {}).sonuclar || []).filter(function (r) { return r && r.link; }),
          function (r) { return [decodeEntities(String(r.baslik || ''))]; }, queries, 0.85);
        if (hit) seriesUrl = String(hit.link).trim();
      }
      if (!seriesUrl) continue;
      var sp = await ctx.http.get(seriesUrl, { headers: hfcHeaders(base + '/') });
      if (!sp || sp.status >= 400) continue;
      var em = new RegExp('href="(https?://[^"]+/bolum/[^"]*-' + n + '-bolum/?)"', 'i').exec(sp.text) || (n === 1 ? /href="(https?:\/\/[^"]+\/bolum\/[^"]+)"/i.exec(sp.text) : null);
      if (!em) continue;
      var epUrl = em[1];
      var page = await ctx.http.get(epUrl, { headers: hfcHeaders(seriesUrl) });
      var bolumId = page && (/data-bolum="(\d+)"/.exec(page.text) || [])[1];
      var jeton = page && (/data-jeton="([^"]+)"/.exec(page.text) || [])[1];
      if (!bolumId || !jeton) continue;
      var r = await ctx.http.get(base + '/wp-json/minidizizle/v1/playback/' + bolumId + '?token=' + encodeURIComponent(jeton), { headers: { Referer: epUrl, Origin: base, Accept: 'application/json' } });
      var pb = jsonOr(r && r.text, {}) || {};
      var stream = String(pb.video_url || '').trim();
      if (!/^https?:/i.test(stream)) continue;
      var subs = (Array.isArray(pb.subtitles) ? pb.subtitles : []).slice(0, 6).map(function (it, i) {
        var u = typeof it === 'string' ? it : String(it.url || it.src || it.file || '');
        var lang = typeof it === 'string' ? '' : String(it.lang || it.language || '');
        var label = typeof it === 'string' ? 'Türkçe' : String(it.label || it.dil || lang || 'Türkçe');
        return u ? { id: 'mdi' + i, url: absUrl(u, base), language: subLabelLang(lang, label), name: label } : null;
      }).filter(Boolean);
      return hlsStream(ctx, stream, { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, { site: 'MiniDiziİzle', audio: 'TR Altyazı', subtitles: subs });
    }
    return [];
  }
};

ADAPTERS.push(minidiziizle);

// ---- YerliDiziler ----
// WordPress: kategori araması (dizi adı) → kategori yazıları ("N. Bölüm" / "-N-bolum", mutlak bölüm) → vidmoly gömmesi.

var yerlidiziler = {
  id: 'yerlidiziler',
  name: 'YerliDiziler',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req)) return [];
    var queries = queryVariants(req.details || {});
    var wantEp = parseInt(req.episode, 10) || 1;
    var abs = absEpisode(req) || (parseInt(req.season, 10) === 1 ? wantEp : 0);
    var targets = [abs, wantEp].filter(function (x, i, a) { return x > 0 && a.indexOf(x) === i; });
    var bases = siteBases(ctx, 'yerlidiziler');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var cat = null;
      for (var q = 0; q < queries.length && !cat; q += 1) {
        var c = await ctx.http.get(base + '/wp-json/wp/v2/categories?search=' + encodeURIComponent(queries[q]) + '&per_page=20&_fields=id,count,name,slug', { headers: hfcHeaders(base + '/') });
        var cats = (jsonOr(c && c.text, []) || []).filter(function (x) { return x && x.count && x.slug !== 'uncategorized'; });
        cat = pickNamed(cats, function (x) { return [decodeEntities(x.name), String(x.slug || '').replace(/-/g, ' ')]; }, queries, 0.9);
      }
      if (!cat) continue;
      var pick = function (posts) {
        for (var t = 0; t < targets.length; t += 1) {
          for (var i = 0; i < (posts || []).length; i += 1) {
            var p = posts[i] || {};
            var title = String((p.title && p.title.rendered) || '');
            var mm = /(\d+)\.\s*B[oö]l[uü]m/i.exec(title) || /-(\d+)-bolum/i.exec(String(p.link || ''));
            if (mm && parseInt(mm[1], 10) === targets[t]) return p.link;
          }
        }
        return null;
      };
      var pr = await ctx.http.get(base + '/wp-json/wp/v2/posts?categories=' + cat.id + '&per_page=50&_fields=link,title', { headers: hfcHeaders(base + '/') });
      var epUrl = pick(jsonOr(pr && pr.text, []));
      if (!epUrl) {
        var pr2 = await ctx.http.get(base + '/wp-json/wp/v2/posts?categories=' + cat.id + '&search=' + encodeURIComponent(String(targets[0])) + '&per_page=20&_fields=link,title', { headers: hfcHeaders(base + '/') });
        epUrl = pick(jsonOr(pr2 && pr2.text, []));
      }
      if (!epUrl) continue;
      var page = await ctx.http.get(epUrl, { headers: hfcHeaders(base + '/') });
      if (!page || page.status >= 400) continue;
      var jobs = [];
      var seen = {};
      var fr = /<iframe[^>]+(?:src|data-src)="([^"]+)"/gi;
      var fm;
      while ((fm = fr.exec(page.text))) {
        var u = fm[1].indexOf('//') === 0 ? 'https:' + fm[1] : fm[1];
        if (!/vidmoly\./i.test(u) || seen[u]) continue;
        seen[u] = true;
        jobs.push(resolveEmbed.bind(null, ctx, u, { referer: epUrl, site: 'YerliDiziler', audio: 'Türkçe' }));
      }
      var out = await animeEmbedAll(ctx, jobs, 4);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(yerlidiziler);

// ---- Weboo ----
// /?q= (yedek: /ingilizce-diziler.php) → dizi bağlantısı (+ &b=N bölüm) → videoFile + videoCdnHost → proxy.php; yedek <source>.

var weboo = {
  id: 'weboo',
  name: 'Weboo',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req)) return [];
    var queries = queryVariants(req.details || {});
    var n = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'weboo');
    var cardsOf = function (html, base) {
      var out = [];
      var re = /<a\b[^>]*href="([^"]*\/dizi\/[^"]+)"[^>]*>([\s\S]{0,4000}?)<\/a>/gi;
      var m;
      while ((m = re.exec(String(html || '')))) {
        var t = (/class="title"[^>]*title="([^"]+)"/i.exec(m[2]) || /aria-label="([^"]+)"/i.exec(m[0]) || /alt="([^"]+)"/i.exec(m[2]) || /class="[^"]*-card-name">([^<]+)</i.exec(m[2]) || [])[1];
        if (t) out.push({ url: absUrl(decodeEntities(m[1]), base), title: decodeEntities(t).replace(/\s+dizisini izle$/i, '').trim() });
      }
      return out;
    };
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(base + '/?q=' + encodeURIComponent(queries[q].replace(/’/g, "'")), { headers: hfcHeaders(base + '/') });
        hit = pickNamed(cardsOf(s && s.text, base), function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) {
        var all = await ctx.http.get(base + '/ingilizce-diziler.php', { headers: hfcHeaders(base + '/') });
        hit = pickNamed(cardsOf(all && all.text, base), function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      var epUrl = n > 1 ? hit.url + (hit.url.indexOf('?') === -1 ? '?' : '&') + 'b=' + n : hit.url;
      var page = await ctx.http.get(epUrl, { headers: hfcHeaders(base + '/') });
      if (!page || page.status >= 400) continue;
      var vf = (/videoFile\s*=\s*"([^"]+)"/.exec(page.text) || [])[1];
      var vc = (/videoCdnHost\s*=\s*"([^"]+)"/.exec(page.text) || [])[1];
      var url = vf && vc ? base + '/proxy.php?cdn=' + encodeURIComponent(vc) + '&file=' + encodeURIComponent(vf) : null;
      var hls = vf ? /\.m3u8/i.test(vf) : false;
      if (!url) {
        var src = (/<source[^>]+src="([^"]+)"/i.exec(page.text) || [])[1];
        if (src) { url = urlJoin(epUrl, src); hls = url.indexOf('.m3u8') !== -1; }
      }
      if (url) return [fileStream(url, { 'User-Agent': DEFAULT_UA, 'Referer': epUrl }, { site: 'Weboo', audio: 'TR Altyazı', kind: hls ? 'hls' : 'mp4' })];
    }
    return [];
  }
};

ADAPTERS.push(weboo);

// ---- OnlineDizi ----
// POST /ajax_submit.php (ajaxy_sf) → /diziler/<ad>/ → "-S-sezon-E-bolum" → bölüm ve sekme sayfaları (/N/) →
// players iframe → ara sayfa (ifsrc) → gömme: vidmoly sources / ok.ru JSON / doğrudan dosya.

async function onlinediziEmbed(ctx, html, tabUrl, base) {
  var clean = String(html || '').replace(/&quot;/g, '"').replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/&amp;/g, '&');
  var m3 = (/sources:\s*\[\s*\{\s*file:\s*['"]([^'"]+\.m3u8[^'"]*)['"]/i.exec(clean) || [])[1];
  if (m3 && /^https?:/i.test(m3)) return hlsStream(ctx, m3, { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, { site: 'OnlineDizi', audio: 'Vidmoly' });
  var q = { lowest: '240p', low: '360p', sd: '480p', hd: '720p', full: '1080p', quad: '1440p', ultra: '2160p' };
  var out = [];
  var re = /"(lowest|low|sd|hd|full|quad|ultra)":"(https?:[^"]+)"/g;
  var m;
  while ((m = re.exec(clean))) out.push(fileStream(m[2], { 'User-Agent': DEFAULT_UA, 'Referer': 'https://ok.ru/' }, { site: 'OnlineDizi', audio: 'Ok.ru', quality: q[m[1]], kind: 'mp4' }));
  if (out.length) return out.reverse();
  var okHls = (/"(?:hlsManifestUrl|ondemandHls)":"(https?:[^"]+)"/.exec(clean) || [])[1];
  if (okHls) return hlsStream(ctx, okHls, { 'User-Agent': DEFAULT_UA, 'Referer': 'https://ok.ru/' }, { site: 'OnlineDizi', audio: 'Ok.ru' });
  var direct = (/(https?:\/\/[^"'\s<>]+?\.(?:m3u8|mp4)(?:\?[^"'\s<>]*)?)/i.exec(clean) || [])[1];
  if (direct) return [fileStream(direct, { 'User-Agent': DEFAULT_UA, 'Referer': tabUrl }, { site: 'OnlineDizi', audio: 'Türkçe' })];
  return [];
}

var onlinedizi = {
  id: 'onlinedizi',
  name: 'OnlineDizi',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req)) return [];
    var queries = queryVariants(req.details || {});
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'onlinedizi');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var seriesUrl = null;
      for (var q = 0; q < queries.length && !seriesUrl; q += 1) {
        var s = await ctx.http.postForm(base + '/ajax_submit.php', { action: 'ajaxy_sf', sf_value: queries[q], search: '' }, { headers: { Referer: base + '/', Origin: base, 'X-Requested-With': 'XMLHttpRequest' } });
        var rows = [];
        ((jsonOr(s && s.text, {}) || {}).diziler || []).forEach(function (g) { ((g && g.all) || []).forEach(function (it) { if (it && it.post_link) rows.push({ url: absUrl(it.post_link, base), title: decodeEntities(String(it.post_title || '')) }); }); });
        var hit = pickNamed(rows.filter(function (r) { return /\/diziler\/[^/]+\/?$/.test(r.url); }), function (r) { return [r.title]; }, queries, 0.85);
        if (hit) seriesUrl = hit.url;
      }
      if (!seriesUrl) continue;
      var detail = await ctx.http.get(seriesUrl, { headers: hfcHeaders(base + '/') });
      if (!detail || detail.status >= 400) continue;
      var epUrl = null;
      var fallback = null;
      var re = /href="([^"]+)"/gi;
      var m;
      while ((m = re.exec(detail.text)) && !epUrl) {
        var u = absUrl(m[1], base);
        var sm = /-(\d+)-sezon-(\d+)-bolum\/?$/.exec(u);
        if (sm && parseInt(sm[1], 10) === se && parseInt(sm[2], 10) === ep) epUrl = u;
        else if (se === 1 && !fallback && new RegExp('-' + ep + '-bolum/?$').test(u)) fallback = u;
      }
      epUrl = epUrl || fallback;
      if (!epUrl) continue;
      var firstDoc = await ctx.http.get(epUrl, { headers: hfcHeaders(seriesUrl) });
      if (!firstDoc || firstDoc.status >= 400) continue;
      var tabs = [epUrl];
      var prefix = epUrl.replace(/\/$/, '') + '/';
      var tr = /href="(https?:\/\/[^"]+\/\d+\/)"/gi;
      var tm;
      while ((tm = tr.exec(firstDoc.text)) && tabs.length < 5) if (tm[1].indexOf(prefix) === 0 && tabs.indexOf(tm[1]) === -1) tabs.push(tm[1]);
      for (var t = 0; t < tabs.length; t += 1) {
        var doc = t === 0 ? firstDoc : await ctx.http.get(tabs[t], { headers: hfcHeaders(epUrl) });
        var iframe = doc && (/<iframe[^>]+(?:src|data-src)=["']([^"']*players[^"']+)["']/i.exec(doc.text) || [])[1];
        if (!iframe) continue;
        var gateUrl = urlJoin(tabs[t], iframe);
        var gate = await ctx.http.get(gateUrl, { headers: hfcHeaders(tabs[t]) });
        var inner = (gate && (/var\s+ifsrc\s*=\s*["']([^"']+)["']/.exec(gate.text) || [])[1]) || iframe;
        var embed = await ctx.http.get(urlJoin(tabs[t], inner), { headers: hfcHeaders(tabs[t]) });
        var found = await onlinediziEmbed(ctx, embed && embed.text, tabs[t], base);
        if (found.length) return found;
      }
    }
    return [];
  }
};

ADAPTERS.push(onlinedizi);

// ===== Parti 8: kalan siteler (Asya, kısa dizi, Yeşilçam, belgesel, YouTube) =====

// ---- DiziAsia ----
// /ajax/search?q= (yedek: /arama/<ad>) → film ya da sezon akordeonundaki bölüm → btn-stream data-id →
// POST /ajax/embed → iframe (ok.ru / VK / vidmoly).

var diziasia = {
  id: 'diziasia',
  name: 'DiziAsia',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var isTv = siteTv(req);
    var queries = queryVariants(req.details || {});
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'diziasia');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var rows = [];
        var s = await ctx.http.get(base + '/ajax/search?q=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var re = /<a[^>]+class="[^"]*ss-item[^"]*"[^>]+href="([^"]+)"[\s\S]*?<(?:div|span)[^>]*class="[^"]*ss-title[^"]*"[^>]*>([^<]+)<\/(?:div|span)>/gi;
        var m;
        while (s && (m = re.exec(s.text))) rows.push({ url: absUrl(m[1], base), title: decodeEntities(m[2]).trim() });
        if (!rows.length) {
          var a = await ctx.http.get(base + '/arama/' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
          var re2 = /<a[^>]+href="([^"]+)"[^>]*class="card[^"]*"[^>]*>([\s\S]{0,900}?)<\/a>/gi;
          while (a && (m = re2.exec(a.text))) {
            var t = (/<h3[^>]*class="[^"]*title[^"]*"[^>]*>([^<]+)<\/h3>/.exec(m[2]) || /alt="([^"]+)"/.exec(m[2]) || [])[1];
            if (t) rows.push({ url: absUrl(m[1], base), title: decodeEntities(t).trim() });
          }
        }
        hit = pickNamed(rows.filter(function (r) { return (r.url.indexOf('/film/') !== -1) === !isTv; }), function (r) { return [r.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      var epUrl = hit.url;
      var html;
      if (!isTv) {
        var fp = await ctx.http.get(epUrl, { headers: hfcHeaders(base + '/') });
        html = fp && fp.status < 400 ? fp.text : '';
      } else {
        var dp = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
        if (!dp || dp.status >= 400) continue;
        epUrl = null;
        var blocks = dp.text.split(/<div[^>]+class="[^"]*accordion-item[^"]*"/i);
        for (var i = 1; i < blocks.length && !epUrl; i += 1) {
          var head = stripTags((/class="[^"]*accordion-header[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(blocks[i]) || [])[1] || '');
          if (parseInt((/(\d+)/.exec(head) || [])[1] || '1', 10) !== se) continue;
          var er = /<a[^>]+class="[^"]*episode[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
          var em;
          while ((em = er.exec(blocks[i])) && !epUrl) if (parseInt((/(\d+)/.exec(stripTags(em[2])) || [])[1] || '0', 10) === ep) epUrl = urlJoin(hit.url, em[1]);
        }
        if (!epUrl) {
          var fb = new RegExp('href="([^"]*sezon-' + se + '[^"]*bolum-' + ep + '[^"]*)"', 'i').exec(dp.text) || new RegExp('href="([^"]*-' + se + '-sezon-' + ep + '-bolum[^"]*)"', 'i').exec(dp.text);
          if (fb) epUrl = urlJoin(hit.url, fb[1]);
        }
        if (!epUrl) continue;
        var ep2 = await ctx.http.get(epUrl, { headers: hfcHeaders(hit.url) });
        html = ep2 && ep2.status < 400 ? ep2.text : '';
      }
      var ids = [];
      var ir = /btn-stream[^>]+data-id="([^"]+)"/gi;
      var im;
      while ((im = ir.exec(html || ''))) if (ids.indexOf(im[1].trim()) === -1) ids.push(im[1].trim());
      var ref = epUrl;
      var jobs = ids.slice(0, 6).map(function (id) {
        return async function () {
          var r = await ctx.http.postForm(base + '/ajax/embed', { id: id }, { headers: { Referer: ref, Origin: base, 'X-Requested-With': 'XMLHttpRequest' } });
          var src = r && (/<iframe[^>]+(?:data-src|src)="([^"]+)"/i.exec(r.text) || [])[1];
          if (!src) return [];
          var embed = absUrl(decodeEntities(src), base);
          if (!/ok\.ru|odnoklassniki|vk\.com\/video_ext|vkvideo\.ru|vidmoly\./i.test(embed)) return [];
          return animeEmbed(ctx, embed, ref, 'DiziAsia', 'TR Altyazı');
        };
      });
      var out = await animeEmbedAll(ctx, jobs, 6);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(diziasia);

// ---- Shortizle ----
// /search?q= (Inertia data-page: titles.data) → /watch/<slug>/<S>/<E> (çerezler) → externalSources
// (doğrudan url ya da resolve_url JSON; altyazı). Fragmanlar atlanır.

function inertiaProps(html) {
  var raw = (/<script[^>]*data-page[^>]*>([\s\S]*?)<\/script>/i.exec(String(html || '')) || [])[1];
  if (!raw) {
    var attr = (/data-page="([^"]+)"/.exec(String(html || '')) || [])[1];
    if (attr) raw = decodeEntities(attr);
  }
  return ((jsonOr(raw, {}) || {}).props) || null;
}

var shortizle = {
  id: 'shortizle',
  name: 'Shortizle',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req)) return [];
    var queries = queryVariants(req.details || {});
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'shortizle');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var slug = null;
      for (var q = 0; q < queries.length && !slug; q += 1) {
        var s = await ctx.http.get(base + '/search?q=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var props = inertiaProps(s && s.text);
        var hit = pickNamed(((props && props.titles && props.titles.data) || []).filter(function (r) { return r && r.slug; }), function (r) { return [r.name]; }, queries, 0.85);
        if (hit) slug = String(hit.slug).trim();
      }
      if (!slug) continue;
      var epUrl = base + '/watch/' + slug + '/' + se + '/' + ep;
      var page = await ctx.http.get(epUrl, { headers: hfcHeaders(base + '/watch/' + slug) });
      if (!page || page.status >= 400) continue;
      var cookie = cookieHeader(page.setCookie);
      var ext = (inertiaProps(page.text) || {}).externalSources || {};
      var jobs = [];
      Object.keys(ext).forEach(function (key) {
        if (/fragman/i.test(key)) return;
        var label = key === 'dublaj' ? 'TR Dublaj' : (key === 'altyazi' ? 'TR Altyazı' : key);
        (ext[key] || []).forEach(function (src) {
          if (!src) return;
          jobs.push(async function () {
            var url = String(src.url || '').trim();
            if (!url && src.resolve_url) {
              var h = { Accept: 'application/json', Referer: epUrl };
              if (cookie) h.Cookie = cookie;
              var rr = await ctx.http.get(absUrl(String(src.resolve_url), base), { headers: h });
              url = String((jsonOr(rr && rr.text, {}) || {}).url || '').trim();
            }
            if (!/^https?:/i.test(url)) return [];
            var subRaw = String(src.subtitle_url || '').trim();
            var subs = subRaw && subRaw !== 'null' ? [{ id: 'sz', url: absUrl(subRaw, base), language: 'tr', name: 'Türkçe' }] : [];
            var hls = (src.type === 'hls' || /\.m3u8/i.test(url)) && !/\.(?:mp4|mkv|webm)(\?|$)/i.test(url);
            var mq = (/(\d{3,4})/.exec(String(src.quality || src.label || '')) || [])[1];
            return [fileStream(url, { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, { site: 'Shortizle', audio: label, quality: mq ? mq + 'p' : undefined, kind: hls ? 'hls' : 'mp4', subtitles: subs })];
          });
        });
      });
      var out = await animeEmbedAll(ctx, jobs, 8);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(shortizle);

// ---- YeşilçamTV ----
// /?s= (poster kartları; başlık, en uzun kelime) → film sayfası → Rumble gömmesi (ya da oEmbed) → HLS/MP4; doğrudan dosyalar.

async function rumbleStreams(ctx, page, site) {
  var id = (/rumble\.com\/embed\/([^\/"'?#]+)/.exec(page) || [])[1];
  if (!id) {
    var watch = /https?:\/\/(?:www\.)?rumble\.com\/v[0-9a-zA-Z]+-[^\/"'?#\s<>]+/.exec(page);
    if (watch) {
      var oe = await ctx.http.get('https://rumble.com/api/Media/oembed.json?url=' + encodeURIComponent(watch[0]), { headers: hfcHeaders('https://rumble.com/') });
      id = (/rumble\.com\\?\/embed\\?\/([^\\\/"'?#]+)/.exec((oe && oe.text) || '') || [])[1];
    }
  }
  if (!id) return [];
  var embed = await ctx.http.get('https://rumble.com/embed/' + id + '/', { headers: hfcHeaders('https://rumble.com/') });
  var section = String((embed && embed.text) || '').split('"timeline"')[0];
  var re = /"(\d+|tar|mp4)":\{"url":"(https:[^"]+?)","meta":\{"bitrate":\d+,"size":\d+,"w":\d+,"h":(\d+)/g;
  var hls = [];
  var mp4 = [];
  var m;
  while ((m = re.exec(section))) {
    var u = m[2].replace(/\\\//g, '/');
    var h = parseInt(m[3], 10) || 0;
    if (u.indexOf('r_file=chunklist.m3u8') !== -1) hls.push([u, h]);
    else if (/\.mp4(\?|$)/i.test(u) && h >= 240) mp4.push([u, h]);
  }
  var list = hls.length ? hls : mp4;
  var seenQ = {};
  return list.sort(function (a, c) { return c[1] - a[1]; }).filter(function (x) { if (seenQ[x[1]]) return false; seenQ[x[1]] = true; return true; }).map(function (x) {
    return fileStream(x[0], { 'User-Agent': DEFAULT_UA, 'Referer': 'https://rumble.com/' }, { site: site, audio: 'Türkçe', quality: x[1] ? x[1] + 'p' : undefined, kind: hls.length ? 'hls' : 'mp4' });
  });
}

var yesilcamtv = {
  id: 'yesilcamtv',
  name: 'YeşilçamTV',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var d = req.details || {};
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'yesilcamtv');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var esc = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      var hit = null;
      var tries = queries.slice();
      var longest = String(queries[0] || '').split(/\s+/).sort(function (x, y) { return y.length - x.length; })[0];
      if (longest && tries.indexOf(longest) === -1) tries.push(longest);
      for (var q = 0; q < tries.length && !hit; q += 1) {
        var s = await ctx.http.get(base + '/?s=' + encodeURIComponent(tries[q]), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var re = new RegExp('<div class="poster">\\s*<a href="(' + esc + '/[^"]+)"[^>]*>[\\s\\S]{0,700}?alt="([^"]*)"', 'g');
        var m;
        while (s && (m = re.exec(s.text))) {
          if (/\/(?:category|tag|oyuncu|yil|page|wp-|login|uye-ol|giris)\b/i.test(m[1])) continue;
          cards.push({ url: m[1], title: decodeEntities(m[2]), year: yearIn(m[1] + ' ' + m[2]) });
        }
        hit = pickBest(cards, queries, d.year, 0.85);
      }
      if (!hit) continue;
      var page = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      if (!page || page.status >= 400) continue;
      var out = await rumbleStreams(ctx, page.text, 'YeşilçamTV');
      var dr = /https?:\/\/[^"'\s<>]+?\.(?:m3u8|mp4)(?:\?[^"'\s<>]*)?/g;
      var dm;
      while ((dm = dr.exec(page.text))) out.push(fileStream(dm[0], { 'User-Agent': DEFAULT_UA, 'Referer': hit.url }, { site: 'YeşilçamTV', audio: 'Türkçe' }));
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(yesilcamtv);

// ---- Film Mirasım (Kültür ve Turizm Bakanlığı arşivi) ----
// /tr/search?q= (yedek: kategori sayfaları) → /tr/film/… → sayfadaki .m3u8 adresleri.

var filmmirasim = {
  id: 'filmmirasim',
  name: 'Film Mirasım',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var queries = queryVariants(req.details || {});
    var bases = siteBases(ctx, 'filmmirasim');
    var cardsOf = function (html, base) {
      var out = [];
      var re = /<a([^>]*href="([^"]*\/tr\/film\/[^"]+)"[^>]*)>([\s\S]*?)<\/a>/gi;
      var m;
      while ((m = re.exec(String(html || '')))) {
        var inner = stripTags(m[3]).replace(/\s+/g, ' ').trim();
        var attr = (/title="([^"]+)"/i.exec(m[1]) || /alt="([^"]+)"/i.exec(m[3]) || [])[1] || '';
        var label = inner && !/^oynat$/i.test(inner) ? inner : attr;
        if (label) out.push({ url: absUrl(m[2], base), title: decodeEntities(label) });
      }
      return out;
    };
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(base + '/tr/search?q=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        hit = pickNamed(cardsOf(s && s.text, base), function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) {
        var cats = ['/tr/categories/6', '/tr/categories/5', '/tr/categories/18', '/tr/categories/19', '/tr/categories/20', '/tr/categories/23'];
        for (var c = 0; c < cats.length && !hit; c += 1) {
          var cp = await ctx.http.get(base + cats[c], { headers: hfcHeaders(base + '/') });
          hit = pickNamed(cardsOf(cp && cp.text, base), function (x) { return [x.title]; }, queries, 0.85);
        }
      }
      if (!hit) continue;
      var page = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      if (!page || page.status >= 400) continue;
      var out = [];
      var seen = {};
      var re = /https?:\/\/[^"'\s<>]+\.m3u8(?:\?[^"'\s<>]*)?/gi;
      var m;
      while ((m = re.exec(page.text))) {
        if (seen[m[0]]) continue;
        seen[m[0]] = true;
        out = out.concat(await hlsStream(ctx, m[0], { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' }, { site: 'Film Mirasım', audio: 'Türkçe' }));
      }
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(filmmirasim);

// ---- FilmizleHell ----
// /arama?q= (/film/ kartları) → playturka.space/#<kimlik> → /api/video-url (atbash + rakam kaydırma + base64 JSON) →
// files.masterUrl (+ altyazılar).

function playturkaDecode(enc) {
  var raw = String(enc || '').trim();
  var out = '';
  for (var i = 0; i < raw.length; i += 1) {
    var c = raw.charCodeAt(i);
    if (c >= 65 && c <= 90) out += String.fromCharCode(90 - (c - 65));
    else if (c >= 97 && c <= 122) out += String.fromCharCode(122 - (c - 97));
    else if (c >= 48 && c <= 52) out += String.fromCharCode(c + 5);
    else if (c >= 53 && c <= 57) out += String.fromCharCode(c - 5);
    else if (c === 45) out += '+';
    else if (c === 95) out += '/';
    else out += raw.charAt(i);
  }
  return jsonOr(utf8Text(base64Bytes(out)), null);
}

var filmizlehell = {
  id: 'filmizlehell',
  name: 'FilmizleHell',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var queries = queryVariants(req.details || {});
    var bases = siteBases(ctx, 'filmizlehell');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(base + '/arama?q=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var re = /<a[^>]+href="(https?:\/\/[^"]+\/film\/[^"]+|\/film\/[^"]+)"[^>]*>/gi;
        var m;
        while (s && (m = re.exec(s.text))) {
          var tm = /title="([^"]+)"/i.exec(m[0]) || /aria-label="([^"]+)"/i.exec(m[0]);
          if (tm) cards.push({ url: absUrl(m[1], base), title: decodeEntities(tm[1]) });
        }
        hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      var page = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      if (!page || page.status >= 400) continue;
      var ids = [];
      var ir = /https?:\/\/[a-z0-9.-]*playturka\.space\/#([A-Za-z0-9_-]+)/g;
      var im;
      while ((im = ir.exec(page.text))) if (ids.indexOf(im[1]) === -1) ids.push(im[1]);
      var origin = 'https://p.playturka.space';
      var jobs = ids.map(function (vid) {
        return async function () {
          var r = await ctx.http.get(origin + '/api/video-url?id=' + encodeURIComponent(vid), { headers: hfcHeaders(origin + '/') });
          var j = playturkaDecode(r && r.text);
          var master = j && j.files && j.files.masterUrl;
          if (!master) return [];
          var subsObj = j.files.subtitles || {};
          var subs = Object.keys(subsObj).filter(function (k) { return subsObj[k]; }).map(function (k, i) { return { id: 'pt' + i, url: subsObj[k], language: k, name: k.toUpperCase() }; });
          return hlsStream(ctx, master, { 'User-Agent': DEFAULT_UA, 'Referer': origin + '/' }, { site: 'FilmizleHell', audio: 'PlayTurka', subtitles: subs });
        };
      });
      var out = await animeEmbedAll(ctx, jobs, 4);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(filmizlehell);

// ---- SeiCode (anime) ----
// /api/anime/search?q= (english / romaji / alternativeTitles) → /api/anime/<slug> → sezon/bölüm video_links →
// tau-video / LPlayGo (packer) / ok.ru / vidmoly.

var seicode = {
  id: 'seicode',
  name: 'SeiCode',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req) || !animeAllowed(req, 'anime')) return [];
    var info = await animeInfo(ctx, req);
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'seicode');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var h = { 'User-Agent': DEFAULT_UA, Origin: base, Referer: base + '/' };
      var slug = null;
      for (var q = 0; q < info.queries.length && !slug; q += 1) {
        var s = await ctx.http.get(base + '/api/anime/search?q=' + encodeURIComponent(info.queries[q]), { headers: h });
        var items = jsonOr(s && s.text, []);
        var hit = pickNamed(Array.isArray(items) ? items.filter(function (x) { return x && x.slug; }) : [],
          function (x) { return [x.english, x.romaji].concat(x.alternativeTitles || []); }, info.queries, 0.85);
        if (hit) slug = hit.slug;
      }
      if (!slug) continue;
      var dr = await ctx.http.get(base + '/api/anime/' + slug, { headers: h });
      var det = jsonOr(dr && dr.text, {}) || {};
      var links = null;
      (det.seasons || []).forEach(function (sn) {
        if (!sn || sn.season_number !== se) return;
        (sn.episodes || []).forEach(function (e) { if (e && e.episode_number === ep) links = e.video_links; });
      });
      if (!links) continue;
      var jobs = [];
      Object.keys(links).forEach(function (k) {
        var url = String(links[k] || '').trim();
        if (!url) return;
        jobs.push(async function () {
          if (/lplaygo\.com/i.test(url)) {
            var p = await ctx.http.get(url, { headers: hfcHeaders(base + '/') });
            var sr = /<script[^>]*>([\s\S]*?)<\/script>/gi;
            var sm;
            while (p && (sm = sr.exec(p.text))) {
              var body = /eval\(function\(p,a,c,k,e,d\)/.test(sm[1]) ? (unpackAny(sm[1]) || sm[1]) : sm[1];
              var fm = /file\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)/.exec(body);
              if (fm) return hlsStream(ctx, fm[1], { 'User-Agent': DEFAULT_UA, 'Referer': url }, { site: 'SeiCode', audio: 'LPlayGo' });
            }
            return [];
          }
          if (!/tau-video\.|ok\.ru|vidmoly\./i.test(url)) return [];
          return animeEmbed(ctx, url, base + '/', 'SeiCode', k);
        });
      });
      var out = await animeEmbedAll(ctx, jobs, 6);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(seicode);

// ---- BelgeselX ----
// sitemap.xml'deki belgesel slug'ları (ad eşleşmesi, sondaki Roma rakamı / sayı) → px-ep-row (sezon/bölüm) →
// /video/data/new*.php?id=&sira= → ok.ru / doğrudan dosya / Google kaynaklı yönlendirme.

var belgeselxSlugs = null;
var BELGESELX_SRC = { '0': 'new5', '2': 'new1', '5': 'new4', '3': 'new2', '4': 'new3' };
var BELGESELX_ROMAN = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' };

function belgeselxRows(html) {
  var out = [];
  var re = /<a[^>]*px-ep-row[^>]*>/g;
  var m;
  while ((m = re.exec(String(html || '')))) {
    var on = decodeEntities((/onclick="([^"]*)"/.exec(m[0]) || [])[1] || '');
    var args = [];
    var r2 = /'([^']*)'/g;
    var a;
    while ((a = r2.exec(on))) args.push(a[1]);
    if (args.length >= 9) out.push(args);
  }
  return out;
}

var belgeselx = {
  id: 'belgeselx',
  name: 'BelgeselX',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req)) return [];
    var queries = queryVariants(req.details || {});
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'belgeselx');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      if (!belgeselxSlugs) {
        var sm = await ctx.http.get(base + '/sitemap.xml', { headers: hfcHeaders(base + '/') });
        var list = [];
        var re = /<loc>https?:\/\/[^<\/]+\/belgesel(?:dizi)?\/([^<]+)<\/loc>/g;
        var m;
        while (sm && (m = re.exec(sm.text))) if (list.indexOf(m[1]) === -1) list.push(m[1]);
        if (list.length) belgeselxSlugs = list;
      }
      var slugs = [];
      (belgeselxSlugs || []).forEach(function (slug) {
        queries.forEach(function (qq) {
          var fq = normalizeTitle(qq);
          var toks = fq.split(/[^a-z0-9]+/).filter(function (t) { return t.length > 1; });
          if (!toks.length) return;
          var tail = toks[toks.length - 1];
          var want = BELGESELX_ROMAN[tail] || (/^\d+$/.test(tail) ? tail : '');
          var stem = (want ? toks.slice(0, -1) : toks).join('-');
          var rank = normalizeTitle(slug.replace(/-/g, ' ')) === fq ? 0 : (want && new RegExp('^' + stem + '[-_/ ]' + want + '$').test(slug) ? 1 : -1);
          if (rank >= 0 && !slugs.some(function (x) { return x.slug === slug; })) slugs.push({ slug: slug, rank: rank });
        });
      });
      slugs.sort(function (x, y) { return x.rank - y.rank; });
      var hit = null;
      for (var i = 0; i < slugs.length && i < 4 && !hit; i += 1) {
        var paths = ['/belgeseldizi/' + slugs[i].slug, '/belgesel/' + slugs[i].slug];
        for (var p = 0; p < paths.length && !hit; p += 1) {
          var pg = await ctx.http.get(base + paths[p], { headers: hfcHeaders(base + '/') });
          if (!pg || pg.status >= 400) continue;
          var rows = belgeselxRows(pg.text);
          var pageUrl = base + paths[p];
          if (!rows.length) {
            var next = (/href="(https?:\/\/[^"]+\/belgesel\/[^"]+)"/.exec(pg.text) || /href="(\/belgesel\/[^"]+)"/.exec(pg.text) || [])[1];
            if (next) {
              pageUrl = absUrl(next, base);
              var pg2 = await ctx.http.get(pageUrl, { headers: hfcHeaders(base + paths[p]) });
              rows = belgeselxRows(pg2 && pg2.text);
            }
          }
          var same = rows.filter(function (r) { return (parseInt(r[7], 10) || 0) === se; });
          var row = same.filter(function (r) { return (parseInt(r[8], 10) || 0) === ep; })[0] || (rows.length === 1 && se === 1 && ep === 1 ? rows[0] : null);
          if (row) hit = { page: pageUrl, row: row };
        }
      }
      if (!hit) continue;
      var out = [];
      for (var slot = 1; slot <= 3; slot += 1) {
        var file = BELGESELX_SRC[hit.row[slot]];
        if (!file) continue;
        var body = await ctx.http.get(base + '/video/data/' + file + '.php?id=' + encodeURIComponent(hit.row[0]) + '&sira=' + slot, { headers: hfcHeaders(hit.page) });
        var html = (body && body.text) || '';
        var fr = /<iframe[^>]+src="([^"]*)"/g;
        var fm;
        while ((fm = fr.exec(html))) {
          var src = fm[1].trim();
          if (/^\d+$/.test(src)) out = out.concat(await resolveEmbed(ctx, 'https://ok.ru/videoembed/' + src, { referer: hit.page, site: 'BelgeselX', audio: 'Türkçe' }));
          else if (/ok\.ru|odnoklassniki/.test(src)) out = out.concat(await resolveEmbed(ctx, absUrl(src, base), { referer: hit.page, site: 'BelgeselX', audio: 'Türkçe' }));
          else if (/\.(m3u8|mp4)/.test(src)) out.push(fileStream(absUrl(src, base), { 'User-Agent': DEFAULT_UA, 'Referer': hit.page }, { site: 'BelgeselX', audio: 'Türkçe' }));
        }
        var ff = /file\s*:\s*"([^"]*)"/g;
        while ((fm = ff.exec(html))) {
          var f = fm[1].trim();
          if (!f) continue;
          if (f.indexOf('/video/belgeselx') !== -1) {
            var r = await ctx.http.get(absUrl(f, base), { headers: hfcHeaders(hit.page), redirect: 'manual' });
            var loc = (r && r.location) || '';
            if (/^https?:/.test(loc) && loc.indexOf('/pw/') !== -1 && loc.indexOf('/ogw/') === -1) {
              var itag = (/=m(\d+)$/.exec(loc) || /[?&]itag=(\d+)/.exec(loc) || [])[1];
              var qmap = { 18: '360p', 22: '720p', 37: '1080p' };
              out.push(fileStream(loc, { 'User-Agent': DEFAULT_UA }, { site: 'BelgeselX', audio: 'Türkçe', quality: qmap[itag], kind: 'mp4' }));
            }
          } else if (/\.(m3u8|mp4)/.test(f)) {
            out.push(fileStream(absUrl(f, base), { 'User-Agent': DEFAULT_UA, 'Referer': hit.page }, { site: 'BelgeselX', audio: 'Türkçe' }));
          }
        }
      }
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(belgeselx);

// ---- TürkçeDizi ----
// /api/search?q= (type, title, href) → sayfa (?sezon=&bolum=) → iframeUrl'ler → oynatıcı:
// window.__PLAYER__ {stream, subs} ya da ters base64 + CryptoJS "Salted__" AES ile gizlenmiş file:.

function saltedAesDecrypt(blob, pass) {
  if (blob.length < 24 || utf8Text(blob.slice(0, 8)) !== 'Salted__') return '';
  var salt = blob.slice(8, 16);
  var derived = [];
  var prev = [];
  while (derived.length < 48) { prev = md5(prev.concat(pass).concat(salt)); derived = derived.concat(prev); }
  try { return utf8Text(aesCbcDecrypt(derived.slice(0, 32), derived.slice(32, 48), blob.slice(16))); } catch (e) { return ''; }
}

function turkcediziPlain(html) {
  var dec = /var\s+(_\w+)\s*=\s*function\s*\(\s*s\s*\)\s*\{\s*return\s+atob\(\s*s\.split\(\s*''\s*\)\.reverse\(\)\.join\(\s*''\s*\)\s*\)\s*\}/.exec(html);
  if (!dec) return '';
  var re = new RegExp(dec[1].replace(/\$/g, '\\$') + '\\("([^"]*)"\\)', 'g');
  var parts = [];
  var m;
  while ((m = re.exec(html))) parts.push(m[1]);
  if (parts.length < 2) return '';
  var payload = utf8Text(base64Bytes(parts[0].split('').reverse().join('')));
  var plain = saltedAesDecrypt(base64Bytes(payload), base64Bytes(parts[1].split('').reverse().join('')));
  var jb = /\[\s*((?:"[^"]*"\s*,?\s*)+)\]\s*\.join\(\s*''\s*\)/.exec(html);
  if (plain && jb) {
    var junk = '';
    var jr = /"([^"]*)"/g;
    var jm;
    while ((jm = jr.exec(jb[1]))) junk += jm[1];
    if (junk) plain = plain.split(junk).join('');
  }
  return plain;
}

var turkcedizi = {
  id: 'turkcedizi',
  name: 'TürkçeDizi',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var isTv = siteTv(req);
    var queries = queryVariants(req.details || {});
    var bases = siteBases(ctx, 'turkcedizi');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(base + '/api/search?q=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var arr = jsonOr(s && s.text, []);
        hit = pickNamed(Array.isArray(arr) ? arr.filter(function (x) { return x && x.href && (x.type === 'series') === isTv; }) : [],
          function (x) { return [x.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      var target = absUrl(hit.href, base) + (isTv ? '?sezon=' + (parseInt(req.season, 10) || 1) + '&bolum=' + (parseInt(req.episode, 10) || 1) : '');
      var page = await ctx.http.get(target, { headers: hfcHeaders(base + '/') });
      if (!page || page.status >= 400) continue;
      var clean = page.text.replace(/\\\//g, '/').replace(/\\"/g, '"');
      var frames = [];
      var fr = /iframeUrl"\s*:\s*"([^"]+)/g;
      var fm;
      while ((fm = fr.exec(clean))) if (frames.indexOf(fm[1]) === -1) frames.push(fm[1]);
      var jobs = frames.map(function (f) {
        return async function () {
          var u = absUrl(f, base);
          var origin = urlOrigin(u) || base;
          var ph = await ctx.http.get(u, { headers: hfcHeaders(target) });
          if (!ph || ph.status >= 400) return [];
          var headers = { 'User-Agent': DEFAULT_UA, 'Referer': origin + '/' };
          var cfg = jsonOr((/window\.__PLAYER__\s*=\s*(\{[\s\S]*?\});/.exec(ph.text) || [])[1], null);
          if (cfg && cfg.stream) {
            var subs = (cfg.subs || []).filter(function (x) { return x && x.src; }).slice(0, 4).map(function (x, i) { return { id: 'td' + i, url: x.src, language: String(x.lang || 'tr'), name: String(x.label || 'Altyazı') }; });
            if (/\.(?:mp4|mkv|webm)(\?|$)/i.test(String(cfg.stream))) return [fileStream(cfg.stream, headers, { site: 'TürkçeDizi', audio: 'Türkçe', kind: 'mp4', subtitles: subs })];
            return hlsStream(ctx, cfg.stream, headers, { site: 'TürkçeDizi', audio: 'Türkçe', subtitles: subs });
          }
          var file = (/file\s*:\s*"([^"]+)/.exec(turkcediziPlain(ph.text)) || [])[1];
          if (!/^https?:/i.test(file || '')) return [];
          if (!/\.m3u8/i.test(file)) return [fileStream(file, headers, { site: 'TürkçeDizi', audio: 'Türkçe', kind: 'mp4' })];
          return hlsStream(ctx, file, headers, { site: 'TürkçeDizi', audio: 'Türkçe' });
        };
      });
      var out = await animeEmbedAll(ctx, jobs, 6);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(turkcedizi);

// ---- YouTube (tam bölüm / tek parça film) ----
// youtubei/v1/search (WEB) → süre, ad ve bölüm/sezon numarası tutan videolar (doğrulanmış kanal önce) →
// youtubei/v1/player (ANDROID) → en yüksek çözünürlüklü birleşik MP4.

var YT_ANDROID_UA = 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip';
var YT_REJECT = /\b(?:fragman|teaser|tanitim|ozet|inceleme|analiz|hikaye|hikayesi|finalin anlami|detay|detaylar|yorum|elestiri|sahne|sahneler|sahneleri|klip|kesit|en komik|unutulmaz|replik|kamera arkasi|behind the scenes|review|react|reaction|explained|ending|recap|facts|soundtrack|ost|canli|live|shorts|part \d+|kisim \d+|parca \d+|ekstra uzun|set arkasi|ozel klip|film gecesi|roportaj)\b/;

function ytText(o) {
  if (!o) return '';
  if (o.simpleText) return String(o.simpleText);
  return (o.runs || []).map(function (r) { return String((r && r.text) || ''); }).join('');
}

function ytCollect(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach(function (n) { ytCollect(n, out); }); return; }
  var vr = node.videoRenderer;
  if (vr && vr.videoId) {
    var dur = String(ytText(vr.lengthText)).trim();
    var sec = /^\d+(?::\d{1,2}){1,2}$/.test(dur) ? dur.split(':').reduce(function (a, x) { return a * 60 + (parseInt(x, 10) || 0); }, 0) : 0;
    var verified = (vr.ownerBadges || []).some(function (bd) { return String((bd && bd.metadataBadgeRenderer && bd.metadataBadgeRenderer.style) || '').indexOf('VERIFIED') !== -1; });
    out.push({ id: String(vr.videoId), title: ytText(vr.title).trim(), sec: sec, owner: ytText(vr.ownerText).trim(), verified: verified });
    return;
  }
  Object.keys(node).forEach(function (k) { ytCollect(node[k], out); });
}

function ytMatches(c, want, isMovie, se, ep) {
  var w = normalizeTitle(want);
  var full = normalizeTitle(c.title);
  if (!w || !full || c.sec <= 0) return false;
  if (isMovie ? c.sec < 2700 : c.sec < 900) return false;
  if (YT_REJECT.test(full)) return false;
  if (!c.verified && !(/[çğıİöşüÇĞÖŞÜ]/.test(c.title + ' ' + c.owner) || /\b(?:turkce|yerli|tek parca|bolum|sezon|dublaj|altyaz|filmi|yesilcam|sinema)\b/.test(full))) return false;
  var h = normalizeTitle(c.verified ? c.title.split('|')[0] : c.title);
  if (isMovie) {
    if (/\b(?:\d+\s*\.?\s*bolum|bolum\s*\d+|\d+\s*\.?\s*sezon|sezon\s*\d+)\b/.test(full)) return false;
  } else {
    var sawEp = false;
    var er = /\b(?:(\d+)\s*\.?\s*bolum|bolum\s*(\d+))\b/g;
    var m;
    while ((m = er.exec(full))) { if (parseInt(m[1] || m[2], 10) === ep) sawEp = true; else return false; }
    if (!sawEp) return false;
    var sawSe = se === 1;
    var sr = /\b(?:(\d+)\s*\.?\s*sezon|sezon\s*(\d+))\b/g;
    while ((m = sr.exec(full))) { if (parseInt(m[1] || m[2], 10) === se) sawSe = true; else return false; }
    if (!sawSe) return false;
  }
  if (h.indexOf(w) !== 0) return false;
  var rest = h.slice(w.length)
    .replace(/\b(?:\d+\s*\.?\s*bolum|bolum\s*\d+|\d+\s*\.?\s*sezon|sezon\s*\d+)\b/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\b(?:simdi|kalitesiyle|tek|parca|full|hd|4k|uhd|izle|yeni|turkce|dublaj|altyazili|altyazi|yerli|sinema|film|filmi|dram|komedi|aksiyon|korku|macera|romantik|gerilim|aile|sansursuz|orijinal|bolum|bolumler)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return rest === '';
}

var youtubedizifilm = {
  id: 'youtubedizifilm',
  name: 'YouTube',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var isMovie = !siteTv(req);
    var d = req.details || {};
    var title = d.title || d.originalTitle;
    if (!title) return [];
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'youtubedizifilm');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var query = isMovie ? title + ' tek parça full film' : title + (se > 1 ? ' ' + se + '. Sezon' : '') + ' ' + ep + '. Bölüm';
      var s = await ctx.http.post(base + '/youtubei/v1/search?prettyPrint=false', JSON.stringify({
        query: query, context: { client: { clientName: 'WEB', clientVersion: '2.20250312.01.00', hl: 'tr', gl: 'TR' } }
      }), { headers: { 'Content-Type': 'application/json', 'User-Agent': DEFAULT_UA, 'Accept-Language': 'tr-TR,tr;q=0.9' } });
      var all = [];
      ytCollect(jsonOr(s && s.text, {}), all);
      var hits = all.filter(function (c) { return ytMatches(c, title, isMovie, se, ep); });
      hits.sort(function (x, y) { return (x.verified !== y.verified) ? (x.verified ? -1 : 1) : y.sec - x.sec; });
      var out = [];
      for (var i = 0; i < hits.length && i < 2; i += 1) {
        var p = await ctx.http.post(base + '/youtubei/v1/player?prettyPrint=false', JSON.stringify({
          videoId: hits[i].id, context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 34, hl: 'tr', gl: 'TR' } }
        }), { headers: { 'Content-Type': 'application/json', 'User-Agent': YT_ANDROID_UA } });
        var j = jsonOr(p && p.text, {}) || {};
        if (!j.playabilityStatus || j.playabilityStatus.status !== 'OK') continue;
        var best = null;
        var bestH = -1;
        ((j.streamingData && j.streamingData.formats) || []).forEach(function (f) {
          if (!f || !/^https?:/i.test(String(f.url || ''))) return;
          var hh = Number(f.height) || parseInt(String(f.qualityLabel || ''), 10) || 360;
          if (hh > bestH) { bestH = hh; best = f; }
        });
        if (best) out.push(fileStream(String(best.url), { 'User-Agent': YT_ANDROID_UA }, { site: 'YouTube', audio: hits[i].owner || 'YouTube', quality: bestH + 'p', kind: 'mp4' }));
      }
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(youtubedizifilm);

// ===== Parti 9: DiziGecesi (Filemoon oynatıcısı), RecTV ve İnat TV uygulama arayüzleri =====

// ---- AES şifreleme bloğu ve AES-GCM çözme (Filemoon oynatma verisi için) ----

function aesEncryptBlock(ks, block) {
  var s = block.slice();
  var w = ks.w;
  var nr = ks.nr;
  var addRound = function (r) {
    for (var c = 0; c < 4; c += 1) for (var b = 0; b < 4; b += 1) s[c * 4 + b] ^= w[r * 4 + c][b];
  };
  addRound(0);
  for (var round = 1; round <= nr; round += 1) {
    for (var i = 0; i < 16; i += 1) s[i] = AES_SBOX[s[i]];
    var t = s.slice();
    for (var c = 0; c < 4; c += 1) for (var r = 0; r < 4; r += 1) s[c * 4 + r] = t[((c + r) % 4) * 4 + r];
    if (round !== nr) {
      for (c = 0; c < 4; c += 1) {
        var a0 = s[c * 4], a1 = s[c * 4 + 1], a2 = s[c * 4 + 2], a3 = s[c * 4 + 3];
        s[c * 4] = gfMul(a0, 2) ^ gfMul(a1, 3) ^ a2 ^ a3;
        s[c * 4 + 1] = a0 ^ gfMul(a1, 2) ^ gfMul(a2, 3) ^ a3;
        s[c * 4 + 2] = a0 ^ a1 ^ gfMul(a2, 2) ^ gfMul(a3, 3);
        s[c * 4 + 3] = gfMul(a0, 3) ^ a1 ^ a2 ^ gfMul(a3, 2);
      }
    }
    addRound(round);
  }
  return s;
}

function gcmMul(x, y) {
  var z = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  var v = x.slice();
  for (var i = 0; i < 128; i += 1) {
    if ((y[i >> 3] >> (7 - (i & 7))) & 1) for (var j = 0; j < 16; j += 1) z[j] ^= v[j];
    var lsb = v[15] & 1;
    for (var k = 15; k > 0; k -= 1) v[k] = ((v[k] >>> 1) | ((v[k - 1] & 1) << 7)) & 255;
    v[0] = (v[0] >>> 1) & 255;
    if (lsb) v[0] ^= 0xe1;
  }
  return z;
}

// 12 baytlık IV, ek veri yok; etiket doğrulanmazsa null.
function aesGcmDecrypt(key, iv, data) {
  var ks = aesExpandKey(key);
  var zero = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  var h = aesEncryptBlock(ks, zero);
  var j0 = iv.slice(0, 12);
  while (j0.length < 12) j0.push(0);
  j0 = j0.concat([0, 0, 0, 1]);
  if (data.length < 16) return null;
  var payload = data.slice(0, data.length - 16);
  var tag = data.slice(data.length - 16);
  var inc = function (ctr) { for (var p = 15; p >= 12; p -= 1) { ctr[p] = (ctr[p] + 1) & 255; if (ctr[p] !== 0) break; } };
  var counter = j0.slice();
  inc(counter);
  var out = [];
  for (var off = 0; off < payload.length; off += 16) {
    var ksb = aesEncryptBlock(ks, counter);
    for (var b = 0; b < 16 && off + b < payload.length; b += 1) out.push(payload[off + b] ^ ksb[b]);
    inc(counter);
  }
  var y = zero.slice();
  for (var p2 = 0; p2 < payload.length; p2 += 16) {
    for (var q = 0; q < 16; q += 1) y[q] ^= p2 + q < payload.length ? payload[p2 + q] : 0;
    y = gcmMul(y, h);
  }
  var bits = payload.length * 8;
  var lens = zero.slice();
  lens[12] = (bits >>> 24) & 255; lens[13] = (bits >>> 16) & 255; lens[14] = (bits >>> 8) & 255; lens[15] = bits & 255;
  for (var m = 0; m < 16; m += 1) y[m] ^= lens[m];
  y = gcmMul(y, h);
  var mask = aesEncryptBlock(ks, j0);
  for (var v = 0; v < 16; v += 1) if ((y[v] ^ mask[v]) !== tag[v]) return null;
  return out;
}

function base64UrlEncode(bytes) {
  return base64Encode(bytes).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function randomByteList(n) {
  var out = [];
  for (var i = 0; i < n; i += 1) out.push(Math.floor(Math.random() * 256));
  return out;
}

// ---- P-256 ECDSA imzası (BigInt; sözdiziminde BigInt değişmezi kullanılmaz) ----

var P256 = null;

function p256() {
  if (P256 || typeof BigInt !== 'function') return P256;
  var B = BigInt;
  P256 = {
    p: B('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'),
    n: B('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
    gx: B('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
    gy: B('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'),
    zero: B(0), one: B(1), two: B(2), three: B(3)
  };
  P256.a = P256.p - P256.three;
  return P256;
}

function bigMod(a, m) { var r = a % m; return r < P256.zero ? r + m : r; }

function bigInv(a, m) {
  var oldR = m, r = bigMod(a, m), oldS = P256.zero, s = P256.one;
  while (r !== P256.zero) {
    var q = oldR / r;
    var tr = oldR - q * r; oldR = r; r = tr;
    var ts = oldS - q * s; oldS = s; s = ts;
  }
  return bigMod(oldS, m);
}

function ecAdd(a, b) {
  var C = P256;
  if (a === null) return b;
  if (b === null) return a;
  var l;
  if (a[0] === b[0]) {
    if (bigMod(a[1] + b[1], C.p) === C.zero) return null;
    l = bigMod((C.three * a[0] * a[0] + C.a) * bigInv(C.two * a[1], C.p), C.p);
  } else {
    l = bigMod((b[1] - a[1]) * bigInv(b[0] - a[0], C.p), C.p);
  }
  var x = bigMod(l * l - a[0] - b[0], C.p);
  return [x, bigMod(l * (a[0] - x) - a[1], C.p)];
}

function ecMul(k, point) {
  var result = null;
  var addend = point;
  while (k > P256.zero) {
    if (k % P256.two === P256.one) result = ecAdd(result, addend);
    addend = ecAdd(addend, addend);
    k = k / P256.two;
  }
  return result;
}

function bytesToBigInt(bytes) {
  return BigInt('0x' + (bytesHex(bytes) || '0'));
}

function bigIntToBytes(v, size) {
  var hex = v.toString(16);
  while (hex.length < size * 2) hex = '0' + hex;
  return hexBytes(hex.slice(hex.length - size * 2));
}

function ecdsaP256(messageBytes) {
  var C = p256();
  if (!C) return null;
  var d = bigMod(bytesToBigInt(randomByteList(32)), C.n);
  if (d === C.zero) d = C.one;
  var pub = ecMul(d, [C.gx, C.gy]);
  var z = bytesToBigInt(sha256Bytes(messageBytes));
  for (var attempt = 0; attempt < 64; attempt += 1) {
    var k = bigMod(bytesToBigInt(randomByteList(32)), C.n);
    if (k === C.zero) continue;
    var r = bigMod(ecMul(k, [C.gx, C.gy])[0], C.n);
    if (r === C.zero) continue;
    var s = bigMod(bigInv(k, C.n) * (z + r * d), C.n);
    if (s === C.zero) continue;
    return { sig: bigIntToBytes(r, 32).concat(bigIntToBytes(s, 32)), x: bigIntToBytes(pub[0], 32), y: bigIntToBytes(pub[1], 32) };
  }
  return null;
}

// ---- Filemoon iş kanıtı (proof-of-work) ----

function powRotl(v, n) { return (v << n) | (v >>> (32 - n)); }

function powMix(s) {
  s[0] = (s[0] + s[1]) | 0; s[3] = powRotl(s[3] ^ s[0], 16);
  s[2] = (s[2] + s[3]) | 0; s[1] = powRotl(s[1] ^ s[2], 12);
  s[0] = (s[0] + s[1]) | 0; s[3] = powRotl(s[3] ^ s[0], 8);
  s[2] = (s[2] + s[3]) | 0; s[1] = powRotl(s[1] ^ s[2], 7);
}

function powDigest(input) {
  var s = new Int32Array(4);
  s[0] = 1779033703; s[1] = 3144134277; s[2] = 1013904242; s[3] = 2773480762;
  var lanes = new Int32Array(512);
  var out = new Int32Array(8);
  var i;
  for (i = 0; i < input.length; i += 1) { s[0] = s[0] + input[i]; s[0] = powRotl(s[0], 7); powMix(s); }
  for (i = 0; i < 8; i += 1) powMix(s);
  for (i = 0; i < 512; i += 1) { powMix(s); lanes[i] = s[0] ^ s[2]; }
  for (var round = 0; round < 2; round += 1) {
    for (var slot = 0; slot < 512; slot += 1) {
      var value = lanes[slot] + lanes[lanes[slot] & 511];
      value = powRotl(value, 13);
      value = value ^ Math.imul(lanes[(slot + 1) & 511], 2654435761);
      lanes[slot] = value;
      s[0] = s[0] ^ value;
      powMix(s);
    }
  }
  for (var index = 0; index < 8; index += 1) {
    powMix(s);
    var acc = s[0];
    for (var off = 0; off < 64; off += 1) {
      var lane = lanes[index * 64 + off];
      acc = acc + lane;
      acc = powRotl(acc, 5);
      acc = acc ^ Math.imul(lane, 2246822519);
    }
    out[index] = acc ^ s[2];
  }
  return out;
}

function powZeroBits(d) {
  var total = 0;
  for (var i = 0; i < d.length; i += 1) {
    if (d[i] === 0) { total += 32; continue; }
    return total + Math.clz32(d[i]);
  }
  return total;
}

// Süre sınırlı çözüm (ms); bulunamazsa null.
function solvePow(nonce, difficulty, budgetMs) {
  if (!nonce) return null;
  if (difficulty <= 0) return '0';
  var prefix = [];
  for (var i = 0; i < nonce.length; i += 1) prefix.push(nonce.charCodeAt(i) & 255);
  prefix.push(58);
  var until = Date.now() + (budgetMs || 15000);
  for (var attempt = 0; attempt < 4000000; attempt += 1) {
    if ((attempt & 255) === 0 && Date.now() > until) return null;
    var digits = String(attempt);
    var input = new Uint8Array(prefix.length + digits.length);
    input.set(prefix, 0);
    for (var d = 0; d < digits.length; d += 1) input[prefix.length + d] = digits.charCodeAt(d);
    if (powZeroBits(powDigest(input)) >= difficulty) return digits;
  }
  return null;
}

// ---- Filemoon (DiziGecesi oynatıcısı) ----
// /api/videos/<kod>/embed/details → settings (gerekirse P-256 imzalı cihaz doğrulaması) → captcha (iş kanıtı) →
// verify → playback (AES-GCM; anahtar key_parts'tan) → sources + tracks.

async function filemoonStreams(ctx, embedPage, pageUrl, site, siteBase) {
  var code = (/\/e\/([A-Za-z0-9]+)/.exec(embedPage) || [])[1];
  var embedOrigin = urlOrigin(embedPage);
  if (!code || !embedOrigin) return [];
  var host = siteBase.replace(/^https?:\/\//, '');
  var headers = { 'User-Agent': DEFAULT_UA, Accept: '*/*', Referer: siteBase + '/', 'x-embed-origin': host, 'x-embed-parent': embedPage, 'x-embed-referer': pageUrl || siteBase + '/' };
  var post = async function (url, body, extra) {
    var r = await ctx.http.post(url, JSON.stringify(body || {}), { headers: Object.assign({ 'Content-Type': 'application/json' }, headers, extra || {}) });
    return jsonOr(r && r.text, null);
  };
  try {
    var det = jsonOr((await ctx.http.get(embedOrigin + '/api/videos/' + code + '/embed/details', { headers: headers })).text, {}) || {};
    var apiOrigin = urlOrigin(det.embed_frame_url || '') || embedOrigin;
    var api = apiOrigin + '/api/videos/' + code + '/embed';
    var settings = jsonOr((await ctx.http.get(api + '/settings', { headers: Object.assign({}, headers, { Referer: det.embed_frame_url || embedPage }) })).text, {}) || {};
    var fingerprint = null;
    if (settings.captcha_required) {
      var ch = await post(apiOrigin + '/api/videos/access/challenge', {});
      var signed = ch && ch.nonce ? ecdsaP256(strBytes(ch.nonce)) : null;
      if (signed) {
        var att = await post(apiOrigin + '/api/videos/access/attest', {
          viewer_id: base64UrlEncode(randomByteList(16)), device_id: base64UrlEncode(randomByteList(16)),
          challenge_id: ch.challenge_id, nonce: ch.nonce, signature: base64UrlEncode(signed.sig),
          public_key: { crv: 'P-256', ext: true, key_ops: ['verify'], kty: 'EC', x: base64UrlEncode(signed.x), y: base64UrlEncode(signed.y) },
          client: { user_agent: DEFAULT_UA }, storage: {}, attributes: { entropy: 'high' }
        });
        if (att && att.token) fingerprint = { token: att.token, viewer_id: att.viewer_id || '', device_id: att.device_id || '', confidence: att.confidence || 0 };
      }
    }
    var captcha = await post(api + '/captcha', fingerprint ? { fingerprint: fingerprint } : {});
    if (!captcha || !captcha.pow_token) return [];
    var solution = solvePow(captcha.pow_nonce, parseInt(captcha.pow_difficulty, 10) || 0, 15000);
    if (solution === null) return [];
    var vb = { pow_token: captcha.pow_token, solution: solution };
    if (fingerprint) vb.fingerprint = fingerprint;
    var verified = await post(api + '/captcha/verify', vb);
    if (!verified || verified.status !== 'ok') return [];
    var resp = await post(api + '/playback', fingerprint ? { fingerprint: fingerprint } : {}, { 'X-Captcha-Token': verified.token });
    var pb = resp && resp.playback;
    var parts = pb && pb.key_parts;
    if (!parts || !parts.length) return [];
    var version = parseInt(pb.version, 10) || 1;
    var i1 = Math.max(0, Math.min(parts.length - 1, version - 1));
    var i2 = Math.max(0, Math.min(parts.length - 1, 30 - version));
    var key = base64Bytes(parts[i1]).concat(base64Bytes(parts[i2]));
    if (key.length !== 32) return [];
    var plain = aesGcmDecrypt(key, base64Bytes(pb.iv), base64Bytes(pb.payload));
    var payload = plain ? jsonOr(utf8Text(plain), null) : null;
    if (!payload) return [];
    var subs = (payload.tracks || []).filter(function (t) { return t && t.url; }).slice(0, 6).map(function (t, i) {
      return { id: 'fm' + i, url: t.url, language: /eng|ing/i.test(t.language || t.title || '') ? 'en' : 'tr', name: String(t.title || 'Altyazı') };
    });
    return (payload.sources || []).filter(function (s) { return s && /^https?:/i.test(s.url || ''); }).map(function (s) {
      var hls = s.url.indexOf('.m3u8') !== -1 || /mpegurl/i.test(s.mime_type || '');
      return fileStream(s.url, { 'User-Agent': DEFAULT_UA, 'Referer': apiOrigin + '/', 'Origin': apiOrigin }, {
        site: site, audio: 'Filemoon', quality: (/(\d{3,4}p)/.exec(s.label || '') || [])[1], kind: hls ? 'hls' : 'mp4', subtitles: subs
      });
    });
  } catch (e) { return []; }
}

// ---- DiziGecesi (filmler) ----
// /arama/<ad> (card-series) → film sayfası data-embed → POST /ajax/embed → ara iframe → Filemoon ya da vidmoly.

var dizigecesi = {
  id: 'dizigecesi',
  name: 'DiziGecesi',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var queries = queryVariants(req.details || {});
    var bases = siteBases(ctx, 'dizigecesi');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var s = await ctx.http.get(base + '/arama/' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var re = /<a[^>]*href="([^"]*\/film\/[^"]+)"[^>]*class="[^"]*card-series[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
        var m;
        while (s && (m = re.exec(s.text))) {
          var t = (/card-series__content-title[^>]*>([^<]+)</.exec(m[2]) || /alt="([^"]+)"/.exec(m[2]) || [])[1];
          if (t) cards.push({ url: absUrl(m[1], base), title: decodeEntities(t).trim() });
        }
        hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      var page = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      if (!page || page.status >= 400) continue;
      var ids = [];
      var ir = /data-embed="([^"]+)"/g;
      var im;
      while ((im = ir.exec(page.text))) if (ids.indexOf(im[1].trim()) === -1) ids.push(im[1].trim());
      for (var i = 0; i < ids.length && i < 5; i += 1) {
        var emb = await ctx.http.postForm(base + '/ajax/embed', { id: ids[i] }, { headers: { Referer: hit.url } });
        var w = emb && (/<iframe[^>]+src=["']([^"']+)["']/.exec(emb.text) || [])[1];
        if (!w) continue;
        var wu = absUrl(w, base);
        var wp = await ctx.http.get(wu, { headers: hfcHeaders(hit.url) });
        var inner = urlJoin(wu, (((wp && /<iframe[^>]+src=["']([^"']+)["']/.exec(wp.text)) || [])[1] || wu).replace(/#\d+\.\d+\.\d+\.\d+$/, ''));
        var out = [];
        if (inner.indexOf('filemoon') !== -1) out = await filemoonStreams(ctx, inner, hit.url, 'DiziGecesi', base);
        else if (/vidmoly\./i.test(inner)) out = await resolveEmbed(ctx, inner, { referer: hit.url, site: 'DiziGecesi', audio: 'Vidmoly' });
        if (out.length) return out;
      }
    }
    return [];
  }
};

ADAPTERS.push(dizigecesi);

// ---- RecTV (uygulama arayüzü) ----
// HMAC-SHA256 imzalı istekler (nonce + zaman damgası) → /api/search/<ad> (posters) ya da son eklenenler taraması →
// film kaynakları / /api/season/by/serie/<id> sezon-bölüm kaynakları.

var RECTV = {
  ua: 'app okhttp/4.12.0', clientId: 'rectv-android', appVersion: '22.0.6',
  hmacKey: '3508611138826751fdf77beaa6f93eb93fd27e6a5acb910e7aad22665513dd6e',
  k1: '4F5A9C3D9A86FA54EACEDDD635185', k2: 'c3c5bd17-e37b-4b94-a944-8a3688a30452',
  bodyHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
};

async function rectvSigned(ctx, base, path) {
  for (var attempt = 0; attempt < 2; attempt += 1) {
    var n = await ctx.http.get(base + '/api/attest/nonce', { headers: { 'user-agent': RECTV.ua } });
    var nonce = (jsonOr(n && n.text, {}) || {}).nonce;
    if (!nonce) return null;
    var ts = String(Math.floor(Date.now() / 1000));
    var sig = bytesHex(hmacSha256(utf8Bytes(RECTV.hmacKey), utf8Bytes('GET\n' + path + '\n' + ts + '\n' + nonce + '\n' + RECTV.bodyHash)));
    var r = await ctx.http.get(base + path, { headers: {
      'user-agent': RECTV.ua, 'X-Signature': sig, 'X-Timestamp': ts, 'X-Nonce': nonce, 'X-Client-Id': RECTV.clientId, 'X-App-Version': RECTV.appVersion
    } });
    if (r && String(r.text || '').indexOf('nonce_replay') !== -1) continue;
    return r && r.status === 200 ? jsonOr(r.text, null) : null;
  }
  return null;
}

function rectvQuality(raw) {
  var q = String(raw || '').toUpperCase();
  if (/4K|UHD|2160/.test(q)) return '2160p';
  if (/1440|2K|QHD/.test(q)) return '1440p';
  if (/FHD|1080/.test(q)) return '1080p';
  if (/720/.test(q)) return '720p';
  if (/480|\bSD\b/.test(q)) return '480p';
  if (/360/.test(q)) return '360p';
  return undefined;
}

function rectvRows(srcs, context, base) {
  return (srcs || []).filter(function (s) { return s && /^https?:\/\//.test(s.url || ''); }).map(function (s) {
    var st = String(s.title || '').toLowerCase();
    var hay = st.indexOf('dublaj') !== -1 || st.indexOf('altyaz') !== -1 ? st : st + ' ' + String(context || '').toLowerCase();
    var tags = [];
    if (hay.indexOf('dublaj') !== -1) tags.push('TR Dublaj');
    if (hay.indexOf('altyaz') !== -1) tags.push('TR Altyazı');
    return fileStream(s.url, { 'user-agent': RECTV.ua, 'referer': base + '/' }, { site: 'RecTV', audio: tags.join(' · ') || String(s.title || ''), quality: rectvQuality(s.quality) });
  });
}

var rectv = {
  id: 'rectv',
  name: 'RecTV',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var isTv = siteTv(req);
    var kind = isTv ? 'serie' : 'movie';
    var d = req.details || {};
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'rectv');
    var yearOk = function (item) {
      if (!d.year) return true;
      var y = parseInt((item && (item.year || item.release_date || item.releaseDate)) || 0, 10) || yearIn(item && item.title) || 0;
      return y < 1900 || Math.abs(y - d.year) <= 1;
    };
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && !hit; q += 1) {
        var res = await rectvSigned(ctx, base, '/api/search/' + encodeURIComponent(queries[q]) + '/' + RECTV.k1 + '/' + RECTV.k2 + '/');
        hit = pickNamed(((res && res.posters) || []).filter(function (p) { return p && p.type === kind && yearOk(p); }),
          function (p) { return [p.title].concat(String(p.title || '').split(/\s+-\s+/)); }, queries, 0.9);
      }
      for (var page = 1; page <= 4 && !hit; page += 1) {
        var rows = await rectvSigned(ctx, base, '/api/' + kind + '/by/filtres/0/created/' + page + '/' + RECTV.k1 + '/' + RECTV.k2 + '/');
        if (!rows || !rows.length) break;
        hit = pickNamed(rows.filter(yearOk), function (p) { return [p.title].concat(String(p.title || '').split(/\s+-\s+/)); }, queries, 0.9);
      }
      if (!hit) continue;
      if (!isTv) {
        var mv = rectvRows(hit.sources, hit.label, base);
        if (mv.length) return dedupeStreams(mv);
        continue;
      }
      var se = parseInt(req.season, 10) || 1;
      var ep = parseInt(req.episode, 10) || 1;
      var seasons = await rectvSigned(ctx, base, '/api/season/by/serie/' + hit.id + '/' + RECTV.k1 + '/' + RECTV.k2 + '/');
      var out = [];
      (seasons || []).forEach(function (sObj, i) {
        sObj = sObj || {};
        var sn = parseInt((/(\d+)/.exec(String(sObj.title || '')) || [])[1], 10) || i + 1;
        if (sn !== se) return;
        (sObj.episodes || []).forEach(function (e, j) {
          var en = parseInt((/(\d+)/.exec(String((e && e.title) || '')) || [])[1], 10) || j + 1;
          if (e && en === ep) out = out.concat(rectvRows(e.sources, sObj.title, base));
        });
      });
      if (out.length) return dedupeStreams(out);
    }
    return [];
  }
};

ADAPTERS.push(rectv);

// ---- İnat TV (uygulama arayüzü; diziler ve yerli filmler) ----
// HMAC imzalı POST (x-ts / x-nc / x-sg) → iki kat AES-128-CBC ("şifre:iv", isteğe bağlı HMAC eki) çözülen JSON listeler →
// ad eşleşmesi → sezon/bölüm alt listeleri → çözücüler (tekli_regex, regex_lb, doğrudan dosya).

var INAT = {
  certSha: '7cc771973665660f0653fce2e9490e48b92be8432a88d74f91703a716f6b4692',
  encodedKey: '4c50054a43216168797045480a046734372e298080c489a2f8a4b8b5819a9f93efb3bbf0f2525a4ca6',
  rawKey: 'a4osa8x1yl4w3vrk',
  headers: { 'user-agent': 'speedrestapi', 'referer': 'https://speedrestapi.com/', 'x-requested-with': 'com.bp.box', 'cache-control': 'no-cache' },
  alternates: { 'diziboxen.help': 'diziboxen.top', 'sprboxs.bar': 'sprbox.top', 'dizilabmedia.click': 'dizilabmedia.top', '4k.filmizleeeee.cfd': 'str.filmizleeeee.cfd' },
  forbidden: { host: 1, connection: 1, 'content-length': 1, 'transfer-encoding': 1, 'proxy-authorization': 1, 'proxy-connection': 1, 'x-ts': 1, 'x-nc': 1, 'x-sg': 1, 'x-st': 1 },
  key: null,
  cache: {}
};

function inatKey() {
  if (INAT.key) return INAT.key;
  var enc = hexBytes(INAT.encodedKey);
  var key = [];
  for (var i = 0; i < 40; i += 1) key.push((enc[i] ^ enc[40] ^ ((i * 7) & 255) ^ 0xa5 ^ INAT.certSha.charCodeAt(i)) & 255);
  INAT.key = key;
  return key;
}

function inatOptional(value) {
  value = String(value || '');
  if (value.length < 64) return value;
  var trailer = value.slice(-64);
  if (!/^[a-fA-F0-9]{64}$/.test(trailer)) return value;
  var payload = value.slice(0, -64);
  return bytesHex(hmacSha256(inatKey(), utf8Bytes(payload))) === trailer.toLowerCase() ? payload : value;
}

function inatLayer(value, keyText) {
  var raw = String(value || '').replace(/^﻿/, '').trim();
  var trailer = raw.length > 64 && raw.indexOf(':') > 0 && /^[a-fA-F0-9]{64}$/.test(raw.slice(-64));
  var parts = (trailer ? raw.slice(0, -64) : raw).split(':');
  if (parts.length !== 2) throw new Error('inat katman');
  var cipher = base64Bytes(parts[0]);
  var iv = base64Bytes(parts[1]);
  if (iv.length !== 16 || !cipher.length || cipher.length % 16) throw new Error('inat katman boyu');
  return utf8Text(aesCbcDecrypt(utf8Bytes((keyText + '0000000000000000').slice(0, 16)), iv, cipher));
}

function inatParse(value) {
  var raw = String(value == null ? '' : value).trim();
  if (!raw) return null;
  var direct = jsonOr(raw, undefined);
  if (direct !== undefined && (typeof direct === 'object' || raw.charAt(0) === '"')) return direct;
  var once = jsonOr('"' + raw.replace(/[\\"]/g, '\\$&') + '"', undefined);
  if (typeof once === 'string') {
    var flat = once.trim();
    if (flat.charAt(0) === '{' || flat.charAt(0) === '[') { var inner = jsonOr(flat, undefined); if (inner !== undefined) return inner; }
  }
  if (/^-?\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
  if (raw === 'true' || raw === 'false') return raw === 'true';
  return once !== undefined ? once : raw;
}

function inatText(v) {
  var out = String(v == null ? '' : v).trim();
  return out === 'null' ? '' : out;
}

function inatObject(value) {
  var cur = value;
  for (var depth = 0; typeof cur === 'string' && depth < 2; depth += 1) {
    if (!inatText(cur)) return {};
    cur = inatParse(cur);
    if (!cur) return {};
  }
  if (!cur || typeof cur !== 'object') return {};
  var rows = Array.isArray(cur) ? cur : [cur];
  var merged = {};
  rows.forEach(function (r) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return;
    Object.keys(r).forEach(function (k) { if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') merged[k] = r[k]; });
  });
  return merged;
}

function inatHeaders(value) {
  var src = inatObject(value);
  var out = {};
  Object.keys(src).forEach(function (name) {
    var lower = name.toLowerCase();
    var flat = lower.replace(/-/g, '');
    var n = flat === 'useragent' ? 'user-agent' : flat === 'xrequestedwith' ? 'x-requested-with' : flat === 'referrer' ? 'referer' : lower;
    if (INAT.forbidden[n]) return;
    var v = inatText(src[name]);
    if (v) out[n] = v;
  });
  return out;
}

function inatFirst(row, keys) {
  for (var i = 0; i < keys.length; i += 1) if (row[keys[i]] !== undefined && row[keys[i]] !== null && row[keys[i]] !== 'null') return row[keys[i]];
  return null;
}

function inatEntry(row, dataType) {
  var label = inatText(inatFirst(row, ['sezonName', 'diziName', 'bolumName', 'title', 'name', 'chName', 'filmName']));
  var rowType = inatText(row.diziType) || inatText(row.chType) || inatText(row.catType);
  var episode = row.bolumName !== undefined || row.bolumUrl !== undefined || rowType === 'bolum_mode' || /bölüm|bolum|episode/i.test(label);
  var season = !episode && (row.sezonName !== undefined || row.sezonUrl !== undefined || rowType === 'sezon_mode' || /sezon|season/i.test(label));
  var params = {};
  var reg = inatObject(inatFirst(row, ['chReg', 'bolumReg', 'filmReg', 'diziReg', 'reg']));
  Object.keys(reg).forEach(function (k) { var v = inatText(reg[k]); if (v) params[k] = v; });
  return {
    name: inatText(inatFirst(row, ['chName', 'bolumName', 'filmName', 'diziName', 'title', 'name'])) || label,
    url: inatText(inatFirst(row, ['chUrl', 'bolumUrl', 'filmUrl', 'diziUrl', 'url'])),
    type: inatText(inatFirst(row, ['chType', 'bolumType', 'filmType', 'diziType', 'type'])),
    headers: inatHeaders(inatFirst(row, ['chHeaders', 'bolumHeaders', 'filmHeaders', 'diziHeaders', 'headers'])),
    params: params,
    dataType: inatText(inatFirst(row, ['filmDataType', 'diziDataType', 'chDataType'])) || dataType,
    season: season,
    episode: episode
  };
}

function inatPath(url) {
  var m = /^[a-zA-Z]+:\/\/[^/?#]*([^?#]*)/.exec(url);
  return m && m[1] ? m[1] : '/';
}

function inatSign(url, method, headers, body) {
  var out = Object.assign({}, headers);
  var ts = String(Math.floor(Date.now() / 1000));
  var nonce = bytesHex(sha256Bytes(utf8Bytes(ts + url + Math.random() + Math.random())).slice(0, 16));
  out['x-ts'] = ts;
  out['x-nc'] = nonce;
  out['x-sg'] = bytesHex(hmacSha256(inatKey(), utf8Bytes(method + '\n' + inatPath(url) + '\n' + ts + '\n' + nonce + '\n' + bytesHex(sha256Bytes(utf8Bytes(body || ''))))));
  return out;
}

function inatCfBan(t) {
  var l = String(t || '').toLowerCase();
  return l.indexOf('error code: 1006') >= 0 || l.indexOf('error code: 1106') >= 0 || l.indexOf('banned your ip') >= 0;
}

async function inatRequest(ctx, url, method, headers, form, signed) {
  var targets = [url];
  var am = /^(https?:\/\/)([^/?#]+)(.*)$/i.exec(url);
  if (am && INAT.alternates[am[2].toLowerCase()]) targets.push(am[1] + INAT.alternates[am[2].toLowerCase()] + am[3]);
  for (var t = 0; t < targets.length; t += 1) {
    for (var tries = 0; tries < 2; tries += 1) {
      var h = signed ? inatSign(targets[t], method, headers, form || '') : headers;
      var r = method === 'POST' ? await ctx.http.post(targets[t], form || '', { headers: h }) : await ctx.http.get(targets[t], { headers: h });
      if (r && r.status < 400) return r.text;
      if (!r || !(r.status === 403 || r.status === 520) || inatCfBan(r.text)) break;
      if (!signed) break;
    }
  }
  throw new Error('inat istek');
}

async function inatEntries(ctx, url, dataType) {
  var key = url + '|' + dataType;
  if (INAT.cache[key]) return INAT.cache[key];
  var payload;
  if (dataType === 'raw_mode') {
    var rb = await inatRequest(ctx, url, 'GET', INAT.headers, null, true);
    payload = inatOptional(inatLayer(inatLayer(inatOptional(rb), INAT.rawKey), INAT.rawKey));
  } else {
    var abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    var nonce = '';
    for (var i = 0; i < 16; i += 1) nonce += abc.charAt(Math.floor(Math.random() * abc.length));
    var pb = await inatRequest(ctx, url, 'POST', Object.assign({}, INAT.headers, { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' }), '1=' + nonce + '&0=' + nonce, true);
    payload = inatOptional(inatLayer(inatLayer(inatOptional(pb), nonce), nonce));
  }
  var parsed = inatParse(payload);
  if (!Array.isArray(parsed)) throw new Error('inat liste');
  var rows = parsed.filter(function (r) { return r && typeof r === 'object' && !Array.isArray(r); }).map(function (r) { return inatEntry(r, dataType); });
  var keys = Object.keys(INAT.cache);
  if (keys.length > 16) delete INAT.cache[keys[0]];
  INAT.cache[key] = rows;
  return rows;
}

var INAT_MEDIA = /\.(?:m3u8|mp4|webm|ts|mkv)(?:[?#].*)?$/i;
var INAT_TEKLI = { tekli_regex_mode: 1, tekli_regex_no_sh_mode: 1, tekli_regex_replace_mode: 1 };

function inatHandler(type) { return type ? type.replace(/_(u|s)_mode$/, '_mode') : ''; }

function inatResolvable(e) {
  var h = inatHandler(e.type);
  if (h === 'web_mode' || h === 'link_mode') return false;
  if (h === 'SSprDrm_event') return true;
  if (h.indexOf('SSprDrm') === 0) return false;
  if (INAT_TEKLI[h] || h.indexOf('regex_lb') >= 0 || e.params.Regex1) return true;
  return INAT_MEDIA.test(e.url);
}

function inatLiteral(v) {
  var out = '';
  for (var i = 0; i < v.length; i += 1) {
    var ch = v.charAt(i);
    if (ch === '\\') { i += 1; if (i >= v.length || /[a-zA-Z0-9]/.test(v.charAt(i))) throw new Error('kalıp'); out += v.charAt(i); }
    else { if ('.*+?^${}()|[]\\'.indexOf(ch) >= 0) throw new Error('kalıp'); out += ch; }
  }
  return out;
}

function inatCapture(body, pattern) {
  if (!pattern || pattern.length > 512) throw new Error('kalıp');
  var marker = pattern.indexOf('(.*?)') >= 0 ? '(.*?)' : '(.*)';
  var idx = pattern.indexOf(marker);
  if (idx < 0) throw new Error('kalıp');
  var prefix = inatLiteral(pattern.slice(0, idx));
  var suffix = inatLiteral(pattern.slice(idx + marker.length));
  var greedy = marker === '(.*)';
  var lines = String(body).split(new RegExp('[\\r\\n\\u2028\\u2029]'));
  for (var i = 0; i < lines.length; i += 1) {
    var line = lines[i];
    var ms = prefix ? line.indexOf(prefix) : 0;
    if (ms < 0) continue;
    var start = ms + prefix.length;
    var end = suffix ? (greedy ? line.lastIndexOf(suffix) : line.indexOf(suffix, start)) : (greedy ? line.length : start);
    if (end >= start) return line.slice(start, end);
  }
  throw new Error('yakalama yok');
}

var INAT_FALLBACK = [/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/i, /https?:\/\/[^\s"'<>]+\.(?:mp4|webm|ts|mkv)[^\s"'<>]*/i, /file:\s*["']([^"']+\.(?:m3u8|mp4)[^"']*)["']/i, /source:\s*["']([^"']+)["']/i, /src:\s*["']([^"']+)["']/i];
var INAT_RESOLVER = [/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/i, /https?:\/\/[^\s"'<>]+\.(?:mp4|webm|ts|mkv)[^\s"'<>]*/i, /["'](https?:\\\/\\\/[^\s"'<>]+\.m3u8[^\s"'<>]*)["']/i];

function inatMatchUrl(v, pats) {
  for (var i = 0; i < pats.length; i += 1) {
    var m = pats[i].exec(v);
    if (m) return (m[1] || m[0]).replace(/\\\//g, '/').replace(/^['"]|['"]$/g, '');
  }
  return null;
}

function inatJson(v) {
  var t = String(v).trim();
  if (t.charAt(0) !== '{' && t.charAt(0) !== '[') return null;
  var c = [inatOptional(t), t];
  for (var i = 0; i < c.length; i += 1) { var p = inatParse(c[i]); if (p && typeof p === 'object') return p; }
  return null;
}

function inatTarget(r) {
  var keys = ['chUrl', 'url', 'stream', 'file', 'src', 'link', 'video', 'hls'];
  for (var i = 0; i < keys.length; i += 1) if (inatText(r[keys[i]])) return inatText(r[keys[i]]);
  if (r.data && typeof r.data === 'object') return inatText(r.data.url) || inatText(r.data.stream) || null;
  return null;
}

function inatDecodeResolver(value, conf) {
  var t = String(value).trim();
  var p = inatJson(t);
  if (p) return p;
  if (/^https?:\/\//.test(t)) return { chUrl: t };
  var direct = inatMatchUrl(t, INAT_RESOLVER);
  if (direct) return { chUrl: direct };
  var keys = [];
  [conf.Regex1, conf.Regex2, conf.Regex2p, INAT.rawKey].forEach(function (k) { k = inatText(k); if (k && keys.indexOf(k) < 0) keys.push(k); });
  for (var a = 0; a < keys.length; a += 1) {
    var inner = null;
    try { inner = inatLayer(t, keys[a]).trim(); } catch (e) { inner = null; }
    if (!inner) continue;
    p = inatJson(inner);
    if (p) return p;
    if (/^https?:\/\//.test(inner)) return { chUrl: inner };
    for (var b = 0; b < keys.length; b += 1) {
      var second = null;
      try { second = inatLayer(inner, keys[b]).trim(); } catch (e) { second = null; }
      if (!second) continue;
      p = inatJson(second);
      if (p) return p;
    }
  }
  throw new Error('çözücü');
}

async function inatResolve(ctx, e) {
  if (!/^https?:\/\//i.test(e.url || '')) return null;
  var h = inatHandler(e.type);
  var headers = Object.assign({}, e.headers, { 'cache-control': 'no-cache' });
  if (h === 'web_mode' || h === 'link_mode' || h.indexOf('SSprDrm') === 0) return null;
  if (INAT_TEKLI[h]) {
    var body = await inatRequest(ctx, e.url, 'GET', headers, null, false);
    var target = null;
    if (e.params.Regex1) { try { target = inatCapture(body, e.params.Regex1).trim(); } catch (err) { target = null; } }
    if (target && target.indexOf('\\') >= 0) target = inatParse('"' + target + '"') || target;
    if (target && h === 'tekli_regex_replace_mode' && e.params.Regex2) target = target.split(e.params.Regex2).join(e.params.Regex3 || '');
    target = target || inatMatchUrl(body, INAT_FALLBACK);
    return target && /^https?:\/\//i.test(target) ? { url: target, headers: e.headers } : null;
  }
  if (h.indexOf('regex_lb') >= 0 || e.params.Regex1) {
    var rb = await inatRequest(ctx, e.url, 'GET', headers, null, true);
    var resolved = inatDecodeResolver(rb, e.params);
    var tg = inatTarget(resolved);
    if (!tg || !/^https?:\/\//i.test(tg)) return null;
    var mode = inatText(resolved.chType) || inatText(resolved.type) || inatText(resolved.mode);
    if (mode === 'web_mode' || tg.indexOf('/embed/') >= 0 || tg.indexOf('player.php') >= 0) return null;
    return { url: tg, headers: Object.assign({}, e.headers, inatHeaders(resolved.chHeaders || resolved.headers || resolved.playHeaders)) };
  }
  return INAT_MEDIA.test(e.url) ? { url: e.url, headers: e.headers } : null;
}

function inatNumber(name, re) {
  var m = re.exec(name || '');
  return m ? parseInt(m[1], 10) : 0;
}

async function inatCollect(ctx, entry, se, ep, isMovie, depth) {
  if (depth > 4) return [];
  if (inatResolvable(entry)) return [entry];
  var children = await inatEntries(ctx, entry.url, entry.dataType);
  if (!children.length) return [];
  var seasons = children.filter(function (r) { return r.season && r.url && !inatResolvable(r); });
  var pickEp = function (rows) {
    var usable = rows.filter(function (r) { return r.url && /^https?:/i.test(r.url) && inatResolvable(r); });
    if (!usable.length) usable = rows.filter(function (r) { return r.url && /^https?:/i.test(r.url); });
    return usable.filter(function (r) { return inatNumber(r.name, /(\d+)\s*[.\-]?\s*(?:bölüm|bolum|episode)/i) === ep; });
  };
  if (seasons.length) {
    var season = seasons.filter(function (r) { return (inatNumber(r.name, /(\d+)\s*[.\-]?\s*(?:sezon|season)/i) || (seasons.length === 1 ? 1 : 0)) === se; })[0];
    if (!season) return [];
    var eps = await inatEntries(ctx, season.url, season.dataType);
    return pickEp(eps);
  }
  var resolvable = children.filter(inatResolvable);
  if (resolvable.length) return isMovie ? resolvable.slice(0, 3) : pickEp(children);
  return [];
}

function inatMediaHeaders(h) {
  var out = {};
  Object.keys(h || {}).forEach(function (k) { if (k !== 'authorization' && k !== 'cookie' && k !== 'accept-encoding') out[k] = h[k]; });
  if (!out['user-agent'] || out['user-agent'] === 'speedrestapi') out['user-agent'] = DEFAULT_UA;
  if (out.referer === 'https://speedrestapi.com/') delete out.referer;
  return out;
}

var inattv = {
  id: 'inattv',
  name: 'İnat TV',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    if (!candidates(ctx.config, 'inattv').length) return [];
    var isMovie = !siteTv(req);
    var queries = queryVariants(req.details || {});
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var hosts = (ctx.config.sources.inattv && ctx.config.sources.inattv.hosts) || ['diziboxen.top', 'sprbox.top', 'dizilabmedia.top'];
    var groups = [];
    if (isMovie) {
      groups.push(hosts.map(function (h) { return 'https://' + h + '/CDN/001/002/dizibox/v2/film/yerli-filmler.php'; }));
      groups.push(['https://' + hosts[0] + '/CDN/001/002/dizibox/v2/film/mubi.php']);
    } else {
      ['yabanci-dizi', 'yerli-dizi', 'nf', 'dsny', 'hb', 'ex', 'amz', 'ga', 'tbi'].forEach(function (cat) {
        groups.push(hosts.map(function (h) { return 'https://' + h + '/CDN/001/002/dizibox/v2/' + cat + '/index.php'; }));
      });
      groups.push(['https://sprbox.top/CDN/001/SPR/v2/ccc/a/index.php']);
    }
    var banned = {};
    var started = Date.now();
    for (var g = 0; g < groups.length; g += 1) {
      if (Date.now() - started > 25000) break;
      var rows = null;
      for (var h = 0; h < groups[g].length && !rows; h += 1) {
        var host = groups[g][h].split('/')[2];
        if (banned[host]) continue;
        try { rows = await inatEntries(ctx, groups[g][h], 'tv_mode'); } catch (e) { banned[host] = true; }
      }
      if (!rows) continue;
      var cands = rows.filter(function (r) { return r.url && /^https?:/i.test(r.url) && !r.season && !r.episode && r.type !== 'link_mode'; });
      var clean = function (n) { return String(n || '').replace(/\s*-\s*\(yeni\)\s*$/i, '').replace(/\s*\((?:19|20)\d\d\)\s*$/g, '').trim(); };
      var hits = [];
      cands.forEach(function (r) {
        var best = 0;
        queries.forEach(function (q) { best = Math.max(best, titleScore(q, null, clean(r.name), null)); });
        if (best >= 0.9) hits.push({ r: r, s: best });
      });
      hits.sort(function (a, b) { return b.s - a.s; });
      var out = [];
      for (var i = 0; i < hits.length && i < 3 && !out.length; i += 1) {
        var leaves = [];
        try { leaves = await inatCollect(ctx, hits[i].r, se, ep, isMovie, 0); } catch (e) { leaves = []; }
        for (var l = 0; l < leaves.length && l < 3; l += 1) {
          var stream = null;
          try { stream = await inatResolve(ctx, leaves[l]); } catch (e) { stream = null; }
          if (stream && stream.url) out.push(fileStream(stream.url, inatMediaHeaders(stream.headers || leaves[l].headers), { site: 'İnat TV', audio: leaves[l].name || hits[i].r.name }));
        }
      }
      if (out.length) return dedupeStreams(out);
    }
    return [];
  }
};

ADAPTERS.push(inattv);

// ===== Parti 10: SiyahFilmizle, Dizi75, FilmizleHub, StreamCore, JPVid (DS oynatıcısı), Arc018, AniMOM =====

function p10Sleep(ms) {
  return new Promise(function (resolve) { if (typeof setTimeout === 'function') setTimeout(resolve, ms); else resolve(); });
}

// JWPlayer tracks/baseTracks dizisindeki altyazılar (önizleme küçük resimleri hariç).
function p10Tracks(html, pageUrl) {
  var out = [];
  var m = /(?:tracks|baseTracks)\s*[:=]\s*\[([\s\S]*?)\]/.exec(String(html || ''));
  if (!m) return out;
  var origin = urlOrigin(pageUrl);
  (m[1].match(/\{[\s\S]*?\}/g) || []).forEach(function (blk) {
    if (/thumbnail|slides/i.test(blk)) return;
    var f = /file\s*:\s*["']([^"']+)["']/.exec(blk);
    if (!f) return;
    var url = f[1].replace(/\\\//g, '/');
    if (url.charAt(0) === '/' && url.charAt(1) !== '/') url = origin + url;
    if (url.indexOf('//') === 0) url = 'https:' + url;
    var lab = (/label\s*:\s*["']([^"']+)["']/.exec(blk) || [])[1] || 'Türkçe';
    lab = jsUnescape(lab).trim();
    out.push({ id: 'p10-' + out.length, url: url, language: subLangCode(lab + ' ' + url), name: lab });
  });
  return out;
}

function p10Titles(req) {
  var d = req.details || {};
  var out = [];
  [d.title, d.originalTitle].concat(queryVariants(d)).forEach(function (t) {
    t = String(t || '').trim();
    if (t.length >= 2 && !/[぀-ヿ㐀-鿿가-힯Ѐ-ӿ]/.test(t) && !out.some(function (x) { return x.toLowerCase() === t.toLowerCase(); })) out.push(t);
  });
  return out.slice(0, 3);
}

// ---- SiyahFilmizle (yalnız film): IMDb ile canlı arama → film sayfası → (bemoly) oynatıcı → m3u8 ----

var siyahfilmizle = {
  id: 'siyahfilmizle',
  name: 'SiyahFilmizle',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var imdb = req.details && req.details.imdbId;
    if (!imdb || !/^tt\d+$/.test(imdb)) return [];
    var bases = siteBases(ctx, 'siyahfilmizle');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var sr = await ctx.http.post(base + '/wp-admin/admin-ajax.php', 'action=live_search&keyword=' + encodeURIComponent(imdb), {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'User-Agent': DEFAULT_UA, Referer: base + '/', Origin: base, 'X-Requested-With': 'XMLHttpRequest' }
      });
      var sh = String(sr && sr.text || '');
      var lm = /<a\b[^>]*href=["']([^"']+)["']/i.exec(sh) || /href=["'](https?:\/\/[^"']+)["']/i.exec(sh);
      if (!lm) continue;
      var filmUrl = urlJoin(base + '/', decodeEntities(lm[1]));
      var langBox = ((/<div[^>]*class=["'][^"']*poster-lang[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(sh) || [])[1] || sh).replace(/<[^>]+>/g, ' ').toLowerCase();
      var fp = await ctx.http.get(filmUrl, { headers: hfcHeaders(base + '/') });
      var page = String(fp && fp.text || '');
      var im = /<iframe[^>]+(?:data-litespeed-src|data-src|src)="([^"]+)"/i.exec(page) || /(?:data-litespeed-src|data-src|src)="(\/bemoly\/[^"]+)"/i.exec(page);
      if (!im) continue;
      var player = urlJoin(filmUrl, decodeEntities(im[1]));
      if (/bemoly\.php/i.test(player)) {
        var um = /[?&]url=([^&"']+)/i.exec(player);
        if (um) {
          try { player = decodeURIComponent(um[1]); } catch (e) { player = um[1]; }
        } else {
          var bp = await ctx.http.get(player, { headers: hfcHeaders(filmUrl) });
          var bi = /<iframe[^>]+src="([^"]+)"/i.exec(bp && bp.text || '');
          if (bi) player = urlJoin(player, decodeEntities(bi[1]));
        }
      }
      if (player.indexOf('//') === 0) player = 'https:' + player;
      var pp = await ctx.http.get(player, { headers: hfcHeaders(filmUrl) });
      var ph = String(pp && pp.text || '');
      var fm = /file\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/.exec(ph);
      if (!fm) continue;
      var po = urlOrigin(player);
      var title = ((/<title>([\s\S]*?)<\/title>/i.exec(ph) || [])[1] || '').toLowerCase();
      var subs = p10Tracks(ph, player);
      var audio = /dublaj|dual/.test(langBox) || /dublaj|dual/.test(title) ? 'Türkçe Dublaj' : (/yerli/.test(langBox) || /\/tur\/yerli-film/i.test(page) ? 'Yerli' : (subs.length || /altyaz/.test(langBox + title) ? 'Altyazılı' : ''));
      var q = /4k|2160p/.test(langBox) ? '2160p' : (/1080p/.test(langBox) ? '1080p' : (/720p/.test(langBox) ? '720p' : ''));
      return hlsStream(ctx, fm[1], { Referer: po + '/', Origin: po, 'User-Agent': 'okhttp/4.9.2' }, { site: 'SiyahFilmizle', audio: audio, subtitles: subs, quality: q });
    }
    return [];
  }
};

ADAPTERS.push(siyahfilmizle);

// ---- Dizi75: TMDB afiş/arka plan adreslerinin MD5'i sitedeki görsel adıyla eşleşir → /player/ (ters base64 + Salted AES) ----

async function dizi75Hashes(ctx, req) {
  var key = tmdbKey(ctx);
  if (!key) return [];
  var kind = siteTv(req) ? 'tv' : 'movie';
  var base = 'https://api.themoviedb.org/3/' + kind + '/' + encodeURIComponent(req.tmdbId) + '?append_to_response=images&include_image_language=en,tr,ja,null';
  var tries = [{ url: base + '&api_key=' + encodeURIComponent(key) }, { url: base, headers: { Authorization: 'Bearer ' + key } }];
  var data = null;
  for (var i = 0; i < tries.length && !data; i += 1) {
    try {
      var r = await ctx.http.get(tries[i].url, { headers: Object.assign({ Accept: 'application/json' }, tries[i].headers || {}), timeoutMs: 8000 });
      var j = jsonOr(r && r.text, null);
      if (j && (j.id || j.title || j.name)) data = j;
    } catch (e) { /* sonraki */ }
  }
  if (!data) return [];
  var paths = [data.poster_path, data.backdrop_path];
  var imgs = data.images || {};
  (imgs.posters || []).concat(imgs.backdrops || []).forEach(function (p) { if (p && p.file_path) paths.push(p.file_path); });
  var seen = {};
  var out = [];
  paths.forEach(function (p) {
    if (!p) return;
    var h = bytesHex(md5(utf8Bytes('https://image.tmdb.org/t/p/original/' + String(p).replace(/^\//, ''))));
    if (!seen[h]) { seen[h] = 1; out.push(h); }
  });
  return out;
}

// fn("…") çağrılarındaki en uzun iki base64 (ters çevrilmiş) parça: veri + parola.
function reversedSaltedPlain(html) {
  var re = /\b[a-zA-Z0-9_$]+\s*\(\s*["']([a-zA-Z0-9+\/=]{15,})["']\s*\)/g;
  var parts = [];
  var m;
  while ((m = re.exec(String(html || '')))) parts.push(m[1]);
  if (parts.length < 2) return '';
  parts.sort(function (a, b) { return b.length - a.length; });
  try {
    var payload = utf8Text(base64Bytes(parts[0].split('').reverse().join('').replace(/-/g, '+').replace(/_/g, '/')));
    var pass = base64Bytes(parts[1].split('').reverse().join('').replace(/-/g, '+').replace(/_/g, '/'));
    return saltedAesDecrypt(base64Bytes(payload.trim()), pass);
  } catch (e) { return ''; }
}

var dizi75 = {
  id: 'dizi75',
  name: 'Dizi75',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var isTv = siteTv(req);
    var bases = siteBases(ctx, 'dizi75');
    if (!bases.length) return [];
    var hashes = await dizi75Hashes(ctx, req);
    if (!hashes.length) return [];
    var titles = p10Titles(req);
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var t = 0; t < titles.length && !hit; t += 1) {
        var sr = await ctx.http.get(base + '/ara?q=' + encodeURIComponent(titles[t]), { headers: hfcHeaders(base + '/') });
        var re = /<a\b[^>]*href=["']((?:https?:\/\/[^\/]+)?\/(dizi|film)\/([^"']+))["'][^>]*>([\s\S]*?)<\/a>/gi;
        var m;
        while ((m = re.exec(String(sr && sr.text || '')))) {
          if ((m[2] === 'dizi') !== isTv) continue;
          var hm = /([a-f0-9]{32})\.jpg/i.exec(m[4]);
          if (hm && hashes.indexOf(hm[1].toLowerCase()) !== -1) { hit = { url: urlJoin(base + '/', m[1]), slug: m[3].replace(/\/+$/, '') }; break; }
        }
      }
      if (!hit) continue;
      var pageUrl = isTv ? base + '/dizi/' + hit.slug + '/sezon/' + se + '/bolum/' + ep : hit.url;
      var pr = await ctx.http.get(pageUrl, { headers: hfcHeaders(base + '/') });
      if (isTv && (!pr || pr.status === 404)) {
        var sp = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
        var lr = /href=["']((?:https?:\/\/[^\/]+)?\/dizi\/[^"']*(?:sezon|bolum)[^"']*)["']/gi;
        var lm;
        var alt = null;
        while (!alt && (lm = lr.exec(String(sp && sp.text || '')))) {
          var em = /sezon\/(\d+)\/bolum\/(\d+)/i.exec(lm[1]) || /sezon-(\d+)-bolum-(\d+)/i.exec(lm[1]);
          if (em && parseInt(em[1], 10) === se && parseInt(em[2], 10) === ep) alt = urlJoin(base + '/', lm[1]);
        }
        if (!alt) continue;
        pageUrl = alt;
        pr = await ctx.http.get(pageUrl, { headers: hfcHeaders(base + '/') });
      }
      if (!pr || pr.status >= 400) continue;
      var im = /<iframe[^>]+src=["'](https:\/\/[^"']+\/player\/[^"']+)["']/i.exec(pr.text || '');
      if (!im) continue;
      var player = decodeEntities(im[1]);
      var pp = await ctx.http.get(player, { headers: hfcHeaders(pageUrl) });
      var plain = reversedSaltedPlain(pp && pp.text);
      var fm = /file:\s*["']([^"']+\.m3u8[^"']*)["']/i.exec(plain);
      if (!fm) continue;
      var po = urlOrigin(player);
      var yerli = (req.details && req.details.originalLanguage === 'tr') || /yerli/i.test(hit.url);
      return hlsStream(ctx, fm[1], { 'User-Agent': DEFAULT_UA, Referer: po + '/', Origin: po }, { site: 'Dizi75', audio: yerli ? 'Yerli' : '' });
    }
    return [];
  }
};

ADAPTERS.push(dizi75);

// ---- FilmizleHub (yalnız film): IMDb ile ajax araması → sekmeler (data-frame) → TRPlayer / Vidmoxy / diğer gömmeler ----

var filmizlehub = {
  id: 'filmizlehub',
  name: 'FilmizleHub',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var imdb = req.details && req.details.imdbId;
    if (!imdb || !/^tt\d+$/.test(imdb)) return [];
    var bases = siteBases(ctx, 'filmizlehub');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var sr = await ctx.http.get(base + '/ajaxservice/index.php?qr=' + encodeURIComponent(imdb), {
        headers: { 'User-Agent': DEFAULT_UA, Accept: 'application/json, text/javascript, */*; q=0.01', 'X-Requested-With': 'XMLHttpRequest', Referer: base + '/' }
      });
      var sj = jsonOr(sr && sr.text, null);
      var res = (sj && sj.data && sj.data.result) || [];
      if (!Array.isArray(res) || !res[0] || !res[0].s_link) continue;
      var link = String(res[0].s_link).trim();
      var yerli = /yerli/i.test(String(res[0].s_tur || ''));
      var fr = await ctx.http.get(link, { headers: hfcHeaders(base + '/') });
      if (!fr || fr.status >= 400) continue;
      var html = String(fr.text || '');
      yerli = yerli || /rel=["']category tag["'][^>]*>[^<]*yerli/i.test(html);
      var frames = function (h, pageUrl, fallback) {
        var act = /<a[^>]+class=["'][^"']*pointing\s+item\s+active[^"']*["'][^>]*>([\s\S]*?)<\/a>/i.exec(h);
        var tab = act ? act[1].replace(/<[^>]+>/g, '').trim() : fallback;
        var out = [];
        var re = /<a[^>]+data-frame=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
        var m;
        while ((m = re.exec(h))) {
          var u = decodeEntities(m[1].trim());
          if (u) out.push({ url: urlJoin(pageUrl, u), label: (m[2].replace(/<[^>]+>/g, '').trim() + ' ' + tab).trim(), page: pageUrl });
        }
        return out;
      };
      var list = frames(html, link, '');
      var root = link.replace(/\/+$/, '');
      var tabRe = new RegExp('<a[^>]+href=["\'](' + root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/\\d+/?)["\'][^>]*>([\\s\\S]*?)</a>', 'gi');
      var tabs = [];
      var tm;
      while ((tm = tabRe.exec(html))) {
        if (tm[1] !== link && tm[1] !== root + '/' && !tabs.some(function (x) { return x.url === tm[1]; })) tabs.push({ url: tm[1], label: tm[2].replace(/<[^>]+>/g, '').trim() });
      }
      var more = await Promise.allSettled(tabs.slice(0, 6).map(async function (t) {
        var r = await ctx.http.get(t.url, { headers: hfcHeaders(link) });
        return r && r.status < 400 ? frames(String(r.text || ''), t.url, t.label) : [];
      }));
      more.forEach(function (x) { if (x.status === 'fulfilled') list = list.concat(x.value); });
      var seen = {};
      list = list.filter(function (x) { if (seen[x.url]) return false; seen[x.url] = 1; return true; });
      if (!list.length) continue;
      var audioOf = function (label) {
        var l = String(label || '').toLowerCase();
        if (/dublaj/.test(l)) return 'Türkçe Dublaj';
        if (/altyaz/.test(l)) return 'Altyazılı';
        return yerli ? 'Yerli' : String(label || '').trim();
      };
      var settled = await Promise.allSettled(list.slice(0, 8).map(async function (x) {
        if (!/vidmoxy|imgphotos/i.test(x.url)) {
          var r = await ctx.http.get(x.url, { headers: hfcHeaders(x.page) });
          var vm = /var\s+video\s*=\s*(\{[\s\S]*?\});/.exec(r && r.text || '');
          var v = vm ? jsonOr(vm[1], null) : null;
          if (v && v.uid && v.md5 && v.id) {
            var o = urlOrigin(x.url);
            return hlsStream(ctx, o + '/m3u8/' + v.uid + '/' + v.md5 + '/master.txt?s=1&id=' + v.id + '&cache=' + (v.status || '1'),
              { 'User-Agent': DEFAULT_UA, Referer: o + '/', Origin: o }, { site: 'FilmizleHub', audio: audioOf(x.label) });
          }
        }
        return resolveEmbed(ctx, x.url, { site: 'FilmizleHub', referer: x.page, audio: audioOf(x.label) });
      }));
      var out = [];
      settled.forEach(function (s) { if (s.status === 'fulfilled' && Array.isArray(s.value)) out = out.concat(s.value); });
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(filmizlehub);

// ---- StreamCore: /film/<tmdb>/ ya da /dizi/<tmdb>/<s>/<b> → PLAYER_BOOT {src, videoId, tokenParams, tracksData} ----

function streamcoreBoot(html) {
  var t = String(html || '');
  var at = t.search(/(?:window\.)?PLAYER_BOOT\s*=\s*\{/);
  var boot = at === -1 ? '' : (sliceBalancedAt(t, t.indexOf('{', at)) || '');
  var pick = function (src, re) { var m = re.exec(src); return m ? jsUnescape(m[2] !== undefined ? m[2] : m[1]).trim() : ''; };
  var src = pick(boot, /["']?src["']?\s*:\s*(["'])([^"']+)\1/) || pick(t, /(?:^|[\s;])(?:const|let|var)\s+src\s*=\s*(["'])([^"']+)\1/);
  var vid = pick(boot, /["']?videoId["']?\s*:\s*["']?(\d+)/) || pick(t, /(?:^|[\s;])(?:const|let|var)\s+videoId\s*=\s*(\d+)/) || ((/[?&]id=(\d+)/.exec(src) || [])[1] || '');
  var tok = pick(boot, /["']?tokenParams["']?\s*:\s*(["'])([^"']*)\1/) || pick(t, /(?:^|[\s;])(?:const|let|var)\s+tokenParams\s*=\s*(["'])([^"']+)\1/) || (src.indexOf('&token=') !== -1 ? src.slice(src.indexOf('&token=')) : '');
  var tracks = null;
  var tAt = boot.search(/["']?tracksData["']?\s*:\s*\{/);
  if (tAt !== -1) tracks = jsonOr(sliceBalancedAt(boot, boot.indexOf('{', tAt)), null);
  if (!tracks) tracks = jsonAfter(t, 'tracksData', '{');
  return { src: src, videoId: vid, token: tok, tracks: tracks };
}

function streamcoreNorm(s) {
  var t = decodeEntities(String(s || '')).replace(/\(\s*(?:19|20)\d{2}\s*\)|\[\s*(?:19|20)\d{2}\s*\]/g, ' ');
  return normalizeTitle(t).replace(/\b(?:s\d+\s*e\d+|\d+\s*sezon\s*\d+\s*bolum)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}

var streamcore = {
  id: 'streamcore',
  name: 'StreamCore',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var id = String(req.tmdbId || '');
    if (!/^\d+$/.test(id)) return [];
    var isTv = siteTv(req);
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var names = [req.details && req.details.title, req.details && req.details.originalTitle].concat(queryVariants(req.details || {})).map(streamcoreNorm).filter(Boolean);
    var bases = siteBases(ctx, 'streamcore');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var pageUrl = isTv ? base + '/dizi/' + id + '/' + se + '/' + ep : base + '/film/' + id + '/';
      var pr = await ctx.http.get(pageUrl, { headers: Object.assign(hfcHeaders(base + '/'), { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' }) });
      if (!pr || pr.status >= 400) continue;
      var boot = streamcoreBoot(pr.text);
      if (!boot.src) continue;
      var title = streamcoreNorm(((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(pr.text || '') || [])[1] || ''));
      if (!title || /^(hata error|hata|error)$/.test(title) || names.indexOf(title) === -1) continue;
      var src = /^https?:/.test(boot.src) ? boot.src : base + (boot.src.charAt(0) === '/' ? '' : '/') + boot.src;
      var tr = boot.tracks || {};
      var subs = [];
      (Array.isArray(tr.subtitles) ? tr.subtitles : []).forEach(function (s) {
        if (!s || !s.url) return;
        var u = jsUnescape(String(s.url));
        if (!/^https?:/.test(u)) u = base + '/play.m3u8?id=' + boot.videoId + '&p=' + encodeURIComponent(u) + boot.token;
        if (subs.some(function (x) { return x.url === u; })) return;
        var lab = jsUnescape(String(s.name || s.lang || '')).trim();
        subs.push({ id: 'sc' + subs.length, url: u, language: subLangCode((s.lang || '') + ' ' + lab), name: lab || 'Türkçe', format: 'vtt' });
      });
      var audios = [];
      (Array.isArray(tr.audio) ? tr.audio : []).forEach(function (a) {
        var l = String(a && (a.lang || a.name) || '').toLowerCase();
        var lab = /^(tr|tur)$|türk|turk/.test(l) ? 'Türkçe' : (/^(en|eng)$|ingiliz|english/.test(l) ? 'İngilizce' : '');
        if (lab && audios.indexOf(lab) === -1) audios.push(lab);
      });
      var hdr = { 'User-Agent': DEFAULT_UA, Referer: base + '/', Origin: base };
      var mr = await ctx.http.get(src, { headers: { 'User-Agent': DEFAULT_UA, Referer: pageUrl, Origin: base } });
      if (!mr || mr.status >= 400 || !/#EXTM3U/.test(mr.text || '')) continue;
      return hlsStream(ctx, src, hdr, { site: 'StreamCore', audio: audios.length > 1 ? 'Dublaj + Orijinal' : (audios[0] === 'Türkçe' ? 'Türkçe Dublaj' : ''), subtitles: subs });
    }
    return [];
  }
};

ADAPTERS.push(streamcore);

// ---- JPVid (DS oynatıcısı): /embed/{movie|tv}?tmdb=&ds_lang=tr → gizli anahtar + _ept/_ws → POST …/stream → AES-256-CBC ----

function jpvidKey(html) {
  var t = String(html || '');
  var m = /var\s+_\w+a\s*=\s*'([^']+)';\s*var\s+_\w+b\s*=\s*'([^']+)';\s*var\s+_\w+f\s*=\s*function/.exec(t);
  if (m) return m[1].split('').reverse().join('') + m[2].split('').reverse().join('');
  m = /var\s+_\w+a\s*=\s*atob\('([^']+)'\);\s*var\s+_\w+b\s*=\s*atob\('([^']+)'\);/.exec(t);
  if (m) return utf8Text(base64Bytes(m[1])) + utf8Text(base64Bytes(m[2]));
  m = /var\s+_\w+a\s*=\s*\[([0-9,]+)\];\s*var\s+_\w+b\s*=\s*\[([0-9,]+)\];\s*var\s+_\w+r\s*=\s*'';\s*for/.exec(t);
  if (m) {
    var a = m[1].split(',').map(Number);
    var k = m[2].split(',').map(Number);
    var s = '';
    for (var i = 0; i < a.length; i += 1) s += String.fromCharCode(a[i] ^ k[i % k.length]);
    return s;
  }
  m = /var\s+_\w+a\s*=\s*\[([0-9,]+)\];\s*var\s+_\w+r\s*=\s*'';\s*for[^;]+;[^;]+;[^)]+\)\s*\{?.*String\.fromCharCode\([^\]]+\]\s*([+-])\s*(\d+)\)/.exec(t);
  if (m) {
    var n = parseInt(m[3], 10);
    return m[1].split(',').map(Number).map(function (c) { return String.fromCharCode(m[2] === '-' ? c - n : c + n); }).join('');
  }
  return '';
}

function jpvidHex(n) {
  var s = '';
  for (var i = 0; i < n; i += 1) s += '0123456789abcdef'.charAt(Math.floor(Math.random() * 16));
  return s;
}

function jpvidAes(data, keyBytes, ivHex) {
  var bytes = base64Bytes(String(data || ''));
  if (bytes.length > 16 && utf8Text(bytes.slice(0, 8)) === 'Salted__') bytes = bytes.slice(16);
  return utf8Text(aesCbcDecrypt(keyBytes, hexBytes(ivHex), bytes));
}

var jpvid = {
  id: 'jpvid',
  name: 'JPVid',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var id = String(req.tmdbId || '');
    if (!/^\d+$/.test(id)) return [];
    var isTv = siteTv(req);
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'jpvid');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var embed = isTv ? base + '/embed/tv?tmdb=' + id + '&season=' + se + '&episode=' + ep + '&ds_lang=tr' : base + '/embed/movie?tmdb=' + id + '&ds_lang=tr';
      var er = await ctx.http.get(embed, { headers: Object.assign(hfcHeaders(base + '/'), { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' }) });
      if (!er || er.status >= 400) continue;
      var html = String(er.text || '');
      var cr = jpvidKey(html);
      var ept = (/var\s+_ept\s*=\s*'([^']+)'/.exec(html) || [])[1];
      var ws = (/var\s+_ws\s*=\s*'([^']+)'/.exec(html) || [])[1];
      if (!cr || !ept || !ws) continue;
      var pt = '';
      for (var i = 0; i < ept.length; i += 1) pt += (parseInt(ept.charAt(i), 16) ^ parseInt(cr.charAt(i % cr.length), 16)).toString(16);
      var wc = bytesHex(sha256Bytes(utf8Bytes(ws + cr))).slice(0, 16);
      var rnd = function (a, z) { return Math.floor(Math.random() * (z - a + 1)) + a; };
      var sig = jpvidHex(64);
      var body = {
        _sig: sig, _nonce: jpvidHex(32), _ts2: Date.now() - rnd(150, 450), _v: '2.' + rnd(1, 9) + '.' + rnd(0, 99), _sid: jpvidHex(24),
        _ref: base64Encode(utf8Bytes(base + '/')), _enc: 'secp384r1', _mode: 'xts', _iter: rnd(1000, 4000), _salt: jpvidHex(16),
        _hmac: jpvidHex(40), _pad: 'ansix923', _cmp: 'none', _fmt: rnd(1, 3), _fl: rnd(0, 7),
        pt: pt, cr: cr, wc: wc,
        bs: { ts: Date.now(), sw: 1920, sh: 1080, plt: 420, tz: -180, lang: 'tr-TR', pl: 'Win32', ct: 8, dm: 24, td: 0, cv: 1, wg: 1 },
        _x: sig.slice(0, 8)
      };
      var finalUrl = er.finalUrl || embed;
      var fu = /^(https?:\/\/[^\/?#]+)([^?#]*)/i.exec(finalUrl);
      var streamUrl = (fu ? fu[1] : base) + ((fu && fu[2]) ? fu[2].replace(/\/+$/, '') : (isTv ? '/embed/tv' : '/embed/movie')) + '/stream';
      var cookie = cookieHeader(er.setCookie);
      var sess = /(?:^|;\s*)PHPSESSID=([^;]+)/.exec(cookie);
      await p10Sleep(1250);
      var sr = await ctx.http.post(streamUrl, JSON.stringify(body), {
        headers: Object.assign({ 'User-Agent': DEFAULT_UA, Referer: finalUrl, 'Content-Type': 'application/json', Accept: 'application/json, text/plain, */*' }, cookie ? { Cookie: sess ? 'PHPSESSID=' + sess[1] : cookie } : {})
      });
      var sj = jsonOr(sr && sr.text, null);
      if (!sj || !sj.s || !sj.d || !sj.x) continue;
      var plain = '';
      try { plain = jpvidAes(sj.d, sha256Bytes(utf8Bytes((sj.p1 || '') + (sj.p2 || '') + (sj.p3 || '') + (sj.p4 || '') + cr + sj.x)), sj.v); } catch (e) { plain = ''; }
      var data = jsonOr(plain, null);
      if (!data) continue;
      var hls = data.hls_url || '';
      var tpl = '';
      if (typeof data.processed_template === 'string' && data.processed_template) tpl = data.processed_template;
      else if (data.encrypted_player_data && data.encrypted_player_data.ct) {
        var e = data.encrypted_player_data;
        try { tpl = jpvidAes(e.ct, hexBytes((e.k1 || '') + (e.k2 || '') + (e.k3 || '') + (e.k4 || '')), e.iv); } catch (x) { tpl = ''; }
      }
      var subs = [];
      if (tpl) {
        if (!hls) {
          var hm = /videoHls\s*:\s*['"]([^'"]+)['"]/i.exec(tpl) || /videoSrc\s*:\s*['"]([^'"]+)['"]/i.exec(tpl) || /file\s*:\s*['"]([^'"]+\.m3u8[^'"]*)['"]/i.exec(tpl);
          if (hm) hls = hm[1];
        }
        var sm = /subtitles\s*:\s*(\[[\s\S]+?\])\s*,/.exec(tpl);
        (jsonOr(sm && sm[1], []) || []).forEach(function (s) {
          var u = s && (s.src || s.file);
          if (!u || !/^http/.test(u) || subs.some(function (x) { return x.url === u; })) return;
          var lab = String(s.label || s.lang || '').trim();
          subs.push({ id: 'jp' + subs.length, url: u, language: subLangCode((s.lang || '') + ' ' + lab), name: lab || 'Türkçe' });
        });
      }
      if (!/^https?:/.test(hls)) continue;
      return hlsStream(ctx, hls, { 'User-Agent': DEFAULT_UA, Referer: base + '/', Origin: base }, { site: 'JPVid', subtitles: subs });
    }
    return [];
  }
};

ADAPTERS.push(jpvid);

// ---- Arc018: IMDb ile arama → watch-movie / watch-series (sNN-eNN) → data-token → ajax.php oynatıcıları → m3u8 ----

var arc018 = {
  id: 'arc018',
  name: 'Arc018',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var imdb = req.details && req.details.imdbId;
    if (!imdb || !/^tt\d+$/.test(imdb)) return [];
    var isTv = siteTv(req);
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'arc018');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var searchUrl = base + '/search?keyword=' + encodeURIComponent(imdb);
      var sr = await ctx.http.get(searchUrl, { headers: Object.assign(hfcHeaders(base + '/'), { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' }) });
      var sh = String(sr && sr.text || '');
      var page = '';
      if (isTv) {
        var sm = /href=["']((?:https?:\/\/[^\/]+)?\/watch-series\/[^"']+)["']/i.exec(sh);
        var slug = sm && (/watch-series\/([^/"']+)/.exec(sm[1]) || [])[1];
        if (!slug) continue;
        page = base + '/episode/' + slug + '/s' + (se < 10 ? '0' : '') + se + '-e' + (ep < 10 ? '0' : '') + ep + '/';
      } else {
        var mm = /href=["']((?:https?:\/\/[^\/]+)?\/watch-movie\/[^"']+)["']/i.exec(sh);
        if (!mm) continue;
        page = urlJoin(base + '/', decodeEntities(mm[1]));
      }
      var pr = await ctx.http.get(page, { headers: hfcHeaders(searchUrl) });
      var tk = /data-token=["']([^"']+)["']/i.exec(pr && pr.text || '');
      if (!tk) continue;
      var ar = await ctx.http.post(base + '/ajax/ajax.php', (isTv ? 'players_show' : 'players') + '=' + encodeURIComponent(decodeEntities(tk[1])), {
        headers: { 'User-Agent': DEFAULT_UA, Referer: page, Origin: base, 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }
      });
      var players = jsonOr(ar && ar.text, []);
      if (!Array.isArray(players) || !players.length) continue;
      var pref = function (p) { return /vidmoly/i.test(String(p && p.name || '')) || /kaembed|vidmoly/i.test(String(p && p.link || '')) ? 1 : 0; };
      players = players.slice().sort(function (x, y) { return pref(y) - pref(x); });
      var subUrl = '';
      players.some(function (p) {
        var m = /sub(?:get|\.info)=([^&]+)/i.exec(String(p && p.link || ''));
        if (m) { try { subUrl = decodeURIComponent(m[1]); } catch (e) { subUrl = ''; } }
        return !!subUrl;
      });
      var found = null;
      for (var i = 0; i < players.length && !found; i += 1) {
        var link = String(players[i] && players[i].link || '');
        if (!/^https?:/.test(link)) continue;
        var lr = await ctx.http.get(link, { headers: hfcHeaders(page) });
        var lt = String(lr && lr.status < 400 ? lr.text : '');
        var fm = /file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/i.exec(lt) || /sources\s*:\s*\[\s*\{\s*file\s*:\s*["']([^"']+)["']/i.exec(lt) || /https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/i.exec(lt);
        if (fm) found = { url: fm[1] || fm[0], link: link, html: lt };
      }
      if (!found) continue;
      var subs = [];
      if (subUrl) {
        var sj = jsonOr((await ctx.http.get(subUrl, { headers: { 'User-Agent': DEFAULT_UA } }) || {}).text, []);
        (Array.isArray(sj) ? sj : []).forEach(function (s) {
          if (s && s.file && !subs.some(function (x) { return x.url === s.file; })) subs.push({ id: 'arc' + subs.length, url: s.file, language: subLangCode(s.label || ''), name: s.label || 'Türkçe' });
        });
      }
      p10Tracks(found.html, found.link).forEach(function (s) { if (!subs.some(function (x) { return x.url === s.url; })) subs.push(s); });
      var po = urlOrigin(found.link) || 'https://kaembed.net';
      var hasTr = subs.some(function (s) { return s.language === 'tr'; });
      return hlsStream(ctx, found.url, { 'User-Agent': DEFAULT_UA, Referer: po + '/', Origin: po }, { site: 'Arc018', audio: hasTr ? 'Altyazılı' : 'Orijinal', subtitles: subs });
    }
    return [];
  }
};

ADAPTERS.push(arc018);

// ---- AniMOM (anime): arama (JSON içinde HTML) → seri sayfası (ad + yıl + JSON-LD) → bölüm → YourUpload MP4 ----

var animom = {
  id: 'animom',
  name: 'AniMOM',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req) || !animeAllowed(req, 'anime')) return [];
    var info = await animeInfo(ctx, req);
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var year = req.details && parseInt(req.details.year, 10);
    var bases = siteBases(ctx, 'animom');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var match = null;
      for (var q = 0; q < info.queries.length && q < 2 && !match; q += 1) {
        var sr = await ctx.http.post(base + '/search', 'query=' + encodeURIComponent(info.queries[q]), {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest', Referer: base + '/', 'User-Agent': DEFAULT_UA }
        });
        var sj = jsonOr(sr && sr.text, null);
        if (!sj || !sj.success || typeof sj.theme !== 'string') continue;
        var rows = [];
        var lr = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
        var lm;
        while ((lm = lr.exec(sj.theme)) && rows.length < 3) {
          var blk = lm[1];
          var a = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i.exec(blk);
          var url = a ? urlJoin(base + '/', decodeEntities(a[1])) : '';
          if (!url || url.indexOf(base + '/anime/') !== 0 || !/^\/anime\/[a-z0-9-]+\/?$/i.test(url.slice(base.length))) continue;
          var img = /<img\b[^>]*\balt=["']([^"']+)["']/i.exec(blk);
          var name = decodeEntities(String(a[2]).replace(/<[^>]+>/g, '')).trim() || (img ? decodeEntities(img[1]) : '');
          var yp = /^(\d{4})\s*[-–]\s*(.*)$/.exec(decodeEntities(((/<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(blk) || [])[1] || '').replace(/<[^>]+>/g, '')).trim());
          if (!name || !yp || (year && Number(yp[1]) !== year)) continue;
          if (!pickNamed([{ n: [name, yp[2]] }], function (x) { return x.n; }, info.queries, 0.85)) continue;
          rows.push({ url: url.replace(/\/+$/, ''), name: name, year: Number(yp[1]) });
        }
        for (var r = 0; r < rows.length && !match; r += 1) {
          var pg = await ctx.http.get(rows[r].url, { headers: hfcHeaders(base + '/') });
          var h1 = (/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(pg && pg.text || '') || [])[1] || '';
          var h1y = (/\((\d{4})\)/.exec(h1) || [])[1];
          if (normalizeTitle(decodeEntities(h1.replace(/\(\d{4}\)/, '').replace(/<[^>]+>/g, ''))) === normalizeTitle(rows[r].name) && Number(h1y) === rows[r].year) match = { row: rows[r], html: pg.text };
        }
      }
      if (!match) continue;
      var root = match.row.url.slice(base.length);
      var epUrl = null;
      var ar = /<a\b[^>]*href=["']([^"']+)["']/gi;
      var am;
      while (!epUrl && (am = ar.exec(match.html))) {
        var u = urlJoin(base + '/', decodeEntities(am[1])).replace(/\/+$/, '');
        if (u.indexOf(base + '/') !== 0) continue;
        var p = u.slice(base.length);
        if (p === root + '/sezon-' + se + '/bolum-' + ep || (se === 1 && p === root + '-' + ep + '-bolum')) epUrl = u;
      }
      if (!epUrl) continue;
      var er = await ctx.http.get(epUrl, { headers: hfcHeaders(match.row.url) });
      var eh = String(er && er.text || '');
      var head = decodeEntities(((/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(eh) || [])[1] || '').replace(/<[^>]+>/g, ' '));
      var hs = Number((/\b(\d+)\.\s*Sezon/i.exec(head) || [])[1]);
      if (Number((/\b(\d+)\.\s*Bölüm/i.exec(head) || [])[1]) !== ep || (hs && hs !== se) || (se > 1 && !hs)) continue;
      var embeds = [];
      var br = /<button\b[^>]*\bdata-frame=["']([^"']+)["']/gi;
      var bm;
      while ((bm = br.exec(eh))) {
        var f = decodeEntities(bm[1]);
        if (/^https:\/\/www\.yourupload\.com\/embed\/[a-z0-9]+$/i.test(f) && embeds.indexOf(f) === -1) embeds.push(f);
      }
      var out = [];
      for (var k = 0; k < embeds.length && k < 2; k += 1) {
        var yr = await ctx.http.get(embeds[k], { headers: hfcHeaders(epUrl) });
        var yh = String(yr && yr.text || '');
        var og = /<meta\b[^>]*property=["']og:video["'][^>]*content=["']([^"']+)["']/i.exec(yh) || /<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']og:video["']/i.exec(yh);
        var file = /\bfile\s*:\s*['"]([^'"]+\.mp4(?:\?[^'"]*)?)['"]/.exec(yh);
        if (!og || !file || decodeEntities(og[1]) !== file[1] || !/^https:\/\/(?:[a-z0-9-]+\.)?vidcache\.net\/.*\/video\.mp4$/i.test(file[1])) continue;
        out.push(fileStream(file[1], { 'User-Agent': DEFAULT_UA, Referer: 'https://www.yourupload.com/' }, { site: 'AniMOM', audio: 'Türkçe Altyazılı', kind: 'mp4' }));
      }
      if (out.length) return dedupeStreams(out);
    }
    return [];
  }
};

ADAPTERS.push(animom);

// ===== Parti 11: HDFilm (hdfilm.us), Dizi78, AnimeIzle =====

function p11Slug(s) {
  var map = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i' };
  return String(s || '').toLocaleLowerCase('tr').replace(/[çğıöşüâî]/g, function (c) { return map[c]; })
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function p11Slugs(req) {
  var d = req.details || {};
  var out = [];
  [d.title, d.originalTitle].concat(queryVariants(d)).forEach(function (t) { var s = p11Slug(t); if (s.length >= 3 && out.indexOf(s) === -1) out.push(s); });
  return out;
}

function p11Tokens(slug) {
  var out = {};
  String(slug || '').split('-').forEach(function (w) { if (w.length >= 4) out[w] = 1; });
  return out;
}

// ---- HDFilm (yalnız film): ?s= → film sayfası (+ /2/, /3/) → base64 <script> "<!--baslik:… Türkçe Dublaj -->" iframe → FirePlayer ----

var hdfilmus = {
  id: 'hdfilmus',
  name: 'HDFilm',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var d = req.details || {};
    var slugs = p11Slugs(req);
    var year = parseInt(d.year, 10);
    if (!slugs.length || !year) return [];
    var bases = siteBases(ctx, 'hdfilmus');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var host = base.replace(/^https?:\/\//, '').replace(/\./g, '\\.');
      var page = null;
      var qs = [d.title, d.originalTitle].filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 2);
      for (var q = 0; q < qs.length && !page; q += 1) {
        var sr = await ctx.http.get(base + '/?s=' + encodeURIComponent(qs[q]), { headers: hfcHeaders(base + '/') });
        var re = new RegExp('href="(https://' + host + '/([a-z0-9-]+)/)"', 'g');
        var m;
        var cands = [];
        while ((m = re.exec(String(sr && sr.text || '')))) {
          var slug = m[2];
          if (slugs.some(function (s) { return slug.indexOf(s) !== -1; }) && cands.indexOf(m[1]) === -1) cands.push(m[1]);
        }
        for (var c = 0; c < cands.length && c < 3 && !page; c += 1) {
          var pr = await ctx.http.get(cands[c], { headers: hfcHeaders(base + '/') });
          if (pr && pr.status < 400 && String(pr.text || '').indexOf(String(year)) !== -1) page = { url: cands[c], html: pr.text };
        }
      }
      if (!page) continue;
      var parts = [page.html];
      var extra = await Promise.allSettled([2, 3].map(function (n) { return ctx.http.get(page.url + n + '/', { headers: hfcHeaders(page.url) }); }));
      extra.forEach(function (x) { if (x.status === 'fulfilled' && x.value && x.value.status < 400) parts.push(String(x.value.text || '')); });
      var frames = [];
      parts.forEach(function (h) {
        var sr2 = /<script[^>]*>\s*(PCEtLWJhc2xpazp[A-Za-z0-9+\/=]+)\s*<\/script>/g;
        var sm;
        while ((sm = sr2.exec(h))) {
          var t = '';
          try { t = utf8Text(base64Bytes(sm[1])); } catch (e) { t = ''; }
          if (!/dublaj|,\s*tr\s*-->/i.test(t)) continue;
          var fm = /<iframe[^>]+src="(https:\/\/[^"]+)"/.exec(t);
          if (fm && frames.indexOf(fm[1]) === -1) frames.push(fm[1]);
        }
      });
      var settled = await Promise.allSettled(frames.slice(0, 2).map(function (f) { return fireVideo(ctx, f, base + '/', 'HDFilm', 'Türkçe Dublaj'); }));
      var out = [];
      settled.forEach(function (s) { if (s.status === 'fulfilled' && Array.isArray(s.value)) out = out.concat(s.value); });
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(hdfilmus);

// ---- Dizi78 (dizi88.life): /ara?q= → ad + yıl eşleşmesi → film ya da /dizi/<slug>/sezon/<s>/bolum/<b> → /player/ ----

var dizi78 = {
  id: 'dizi78',
  name: 'Dizi78',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var isTv = siteTv(req);
    var d = req.details || {};
    var slugs = p11Slugs(req);
    var year = parseInt(d.year, 10) || 0;
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    if (!slugs.length) return [];
    var type = isTv ? 'dizi' : 'film';
    var bases = siteBases(ctx, 'dizi78');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      var qs = [d.title, d.originalTitle].filter(function (x, i, a) { return x && String(x).trim().length >= 3 && a.indexOf(x) === i; }).slice(0, 2);
      for (var q = 0; q < qs.length && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/ara?q=' + encodeURIComponent(qs[q]), { headers: hfcHeaders(base + '/') });
        var re = new RegExp('href="(?:https://dizi\\d+\\.life)?/' + type + '/([a-z0-9-]+)"([\\s\\S]*?)</a>', 'g');
        var m;
        var best = null;
        var score = 0;
        var n = 0;
        while ((m = re.exec(String(sr && sr.text || ''))) && n < 24) {
          n += 1;
          var hs = m[1];
          var hy = Number((/<span>(\d{4})<\/span>/.exec(m[2]) || [])[1]) || 0;
          var ht = p11Tokens(hs);
          var s = slugs.indexOf(hs) !== -1 ? 100 : 0;
          if (!s) {
            slugs.forEach(function (want) {
              var share = Object.keys(p11Tokens(want)).filter(function (w) { return ht[w]; }).length;
              if (share >= 2) s = Math.max(s, 40 + share * 10);
              else if (want.length >= 8 && (hs.indexOf(want) !== -1 || want.indexOf(hs) !== -1)) s = Math.max(s, 60);
            });
          }
          if (!s) continue;
          if (year && hy && Math.abs(hy - year) > 1) continue;
          if (year && hy) s += 10;
          if (s > score) { score = s; best = hs; }
        }
        hit = best;
      }
      if (!hit) continue;
      var pageUrl = isTv ? base + '/dizi/' + hit + '/sezon/' + se + '/bolum/' + ep : base + '/film/' + hit;
      var pr = await ctx.http.get(pageUrl, { headers: hfcHeaders(base + '/') });
      if (!pr || pr.status >= 400) continue;
      var frames = [];
      var fr = /<iframe[^>]+src="(https:\/\/[a-z0-9.-]+\/player\/[A-Za-z0-9_-]{8,})"/gi;
      var fm;
      while ((fm = fr.exec(String(pr.text || '')))) if (frames.indexOf(fm[1]) === -1) frames.push(fm[1]);
      var settled = await Promise.allSettled(frames.slice(0, 2).map(async function (f) {
        var pp = await ctx.http.get(f, { headers: hfcHeaders(pageUrl) });
        var plain = reversedSaltedPlain(pp && pp.text);
        var mm = /file:\s*["']([^"']+\.m3u8[^"']*)["']/i.exec(plain);
        if (mm) {
          var po = urlOrigin(f);
          return hlsStream(ctx, mm[1], { 'User-Agent': DEFAULT_UA, Referer: po + '/', Origin: po }, { site: 'Dizi78', audio: 'Türkçe Dublaj' });
        }
        return pp && pp.status < 400 ? parseEmbedPage(ctx, f, pp.text, { site: 'Dizi78', referer: pageUrl, audio: 'Türkçe Dublaj' }) : [];
      }));
      var out = [];
      settled.forEach(function (s) { if (s.status === 'fulfilled' && Array.isArray(s.value)) out = out.concat(s.value); });
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(dizi78);

// ---- AniList eşlemesi (Cinemeta bölüm tarihi + AniList arama tarihi penceresi) ----

function trAnilist(ctx, req) {
  if (req._trAl !== undefined) return req._trAl;
  req._trAl = (async function () {
    var d = req.details || {};
    var tv = siteTv(req);
    var s = parseInt(req.season, 10) || 1;
    var e = parseInt(req.episode, 10) || 1;
    var date = '';
    if (d.imdbId) {
      try {
        var r = await ctx.http.get('https://v3-cinemeta.strem.io/meta/' + (tv ? 'series' : 'movie') + '/' + d.imdbId + '.json', { timeoutMs: 8000 });
        var meta = (jsonOr(r && r.text, {}) || {}).meta || {};
        if (!tv) date = String(meta.released || '').slice(0, 10);
        else {
          var v = (meta.videos || []).filter(function (x) { return x && Number(x.season) === s && Number(x.episode || x.number) === e; })[0];
          if (v && v.released) date = String(v.released).slice(0, 10);
        }
      } catch (x) { date = ''; }
    }
    if (!date && !tv && d.year) date = d.year + '-01-01';
    if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
    var q = 'query($search:String){Page(perPage:20){media(search:$search,type:ANIME){id format episodes title{romaji english native}synonyms startDate{year month day}endDate{year month day}}}}';
    var titles = [d.originalTitle, d.title].filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    var target = Date.parse(date);
    var day = 86400000;
    for (var t = 0; t < titles.length; t += 1) {
      var ar = await ctx.http.post('https://graphql.anilist.co', JSON.stringify({ query: q, variables: { search: titles[t] } }), { headers: { 'Content-Type': 'application/json', Accept: 'application/json' } });
      var list = ((jsonOr(ar && ar.text, {}) || {}).data || {}).Page;
      list = (list && list.media) || [];
      for (var i = 0; i < list.length; i += 1) {
        var a = list[i];
        var st = a.startDate || {};
        if (!st.year || !st.month || !st.day) continue;
        var start = Date.UTC(st.year, st.month - 1, st.day);
        var single = a.format === 'MOVIE' || a.format === 'SPECIAL' || a.episodes === 1;
        var ok = false;
        if (single) ok = Math.abs(target - start) <= 2 * day;
        else if (target >= start - 2 * day) {
          var en = a.endDate || {};
          ok = en.year ? target <= Date.UTC(en.year, (en.month || 12) - 1, en.day || 31) + 2 * day : true;
        }
        if (!ok) continue;
        var names = [a.title && a.title.english, a.title && a.title.romaji].concat(a.synonyms || []).filter(Boolean);
        return { id: a.id, episode: !single && tv ? e : 1, names: names };
      }
    }
    return null;
  })();
  return req._trAl;
}

// ---- AnimeIzle (Next.js): AniList adlarından slug → /anime/<slug> (og:image anilist/<id>-banner doğrulaması) → /izle/<slug>/<bölüm> ----

function animeizleEpisode(html) {
  var h = String(html || '').split('\\"').join('"');
  var p = /"epId":(\d+),"src":"([^"]+)","format":"(hls|mp4)"/.exec(h);
  if (!p) return null;
  var facts = {};
  var fr = /"dt",null,\{"children":"([^"]{2,20})"\}\][^\]]{0,40}"dd",null,\{"children":(\[[^\]]*\]|"[^"]*")/g;
  var fm;
  while ((fm = fr.exec(h))) facts[fm[1]] = fm[2].replace(/[\[\]"]/g, ' ').replace(/\s+/g, ' ').trim();
  var sm = /"subs":(\[[^\]]*\])/.exec(h.slice(p.index));
  var subs = (jsonOr(sm && sm[1], []) || []).filter(function (s) { return s && s.turkish === true && typeof s.src === 'string'; }).map(function (s) { return s.src; });
  return { src: p[2], format: p[3], dub: /türkçe dublaj/i.test(facts['Ses'] || ''), sub: /^türkçe/i.test(facts['Altyazı'] || ''), subs: subs };
}

var animeizle = {
  id: 'animeizle',
  name: 'AnimeIzle',
  types: ['tv', 'movie'],

  async run(ctx, req) {
    if (!animeAllowed(req, 'anime')) return [];
    var al = await trAnilist(ctx, req);
    if (!al) return [];
    var bases = siteBases(ctx, 'animeizle');
    var slugs = [];
    al.names.concat(p11Slugs(req)).forEach(function (n) { var s = p11Slug(n); if (s.length >= 2 && slugs.indexOf(s) === -1) slugs.push(s); });
    slugs = slugs.slice(0, 4);
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var slug = null;
      for (var i = 0; i < slugs.length && !slug; i += 1) {
        var r = await ctx.http.get(base + '/anime/' + slugs[i], { headers: Object.assign(hfcHeaders(base + '/'), { Accept: 'text/html' }) });
        if (!r || r.status >= 400) continue;
        if (Number((/property="og:image" content="[^"]*\/anilist\/(\d+)-banner/.exec(r.text || '') || [])[1]) !== Number(al.id)) continue;
        var fu = String(r.finalUrl || base + '/anime/' + slugs[i]);
        slug = (/\/anime\/([a-z0-9-]+)$/.exec(fu.split('?')[0]) || [])[1] || null;
      }
      if (!slug) continue;
      var er = await ctx.http.get(base + '/izle/' + slug + '/' + al.episode, { headers: hfcHeaders(base + '/anime/' + slug) });
      var info = animeizleEpisode(er && er.text);
      if (!info || !(info.dub || info.sub)) continue;
      var media = new RegExp('^' + base.replace(/[.]/g, '\\.') + '/[vs]/\\d{9,11}\\.\\d{1,9}\\.[\\w-]{16,64}/[\\w.-]{3,40}(\\?v=\\d+)?$');
      var url = urlJoin(base + '/', info.src);
      if (!media.test(url)) continue;
      var subs = info.subs.map(function (s) { return urlJoin(base + '/', s); }).filter(function (u) { return media.test(u); }).slice(0, 2)
        .map(function (u, k) { return { id: 'ai' + k, url: u, language: 'tr', name: 'Türkçe' }; });
      var hdr = { 'User-Agent': DEFAULT_UA, Referer: base + '/' };
      var audio = info.dub ? 'Türkçe Dublaj' : 'Türkçe Altyazılı';
      if (info.format === 'hls') return hlsStream(ctx, url, hdr, { site: 'AnimeIzle', audio: audio, subtitles: subs });
      return [fileStream(url, hdr, { site: 'AnimeIzle', audio: audio, subtitles: subs, kind: 'mp4' })];
    }
    return [];
  }
};

ADAPTERS.push(animeizle);

// ===== Parti 12: SineWix (uygulama arayüzü), 666Film, SuperFilmizle, TavsiyeFilmizle, SinemaTV, DiziWatch, ÇizgiVeDizi =====

// ---- SineWix (EasyPlex uygulama arayüzü): arama → ayrıntı (IMDb ya da ad + yıl) → videolar ----

var SINEWIX_HEADERS = {
  hash256: '711bff4afeb47f07ab08a0b07e85d3835e739295e8a6361db77eebd93d96306b',
  signature: '3082058830820370a00302010202145bbfbba9791db758ad12295636e094ab4b07dc24300d06092a864886f70d01010b05003074310b3009060355040613025553311330110603550408130a43616c69666f726e6961311630140603550407130d4d6f756e7461696e205669657731143012060355040a130b476f6f676c6520496e632e3110300e060355040b1307416e64726f69643110300e06035504031307416e64726f69643020170d3231313231353232303433335a180f32303531313231353232303433335a3074310b3009060355040613025553311330110603550408130a43616c69666f726e6961311630140603550407130d4d6f756e7461696e205669657731143012060355040a130b476f6f676c6520496e632e3110300e060355040b1307416e64726f69643110300e06035504031307416e64726f696430820222300d06092a864886f70d01010105000382020f003082020a0282020100a5106a24bb3f9c0aaf3a2b228f794b5eaf1757ba758b19736a39d1bdc73fc983a7237b8d5ca5156cfa999c1dab3418bbc2be0920e0ee001c8aa4812d1dae75d080f09e91e0abda83ff9a76e8384a4429f4849248069a59505b12ac2c14ba2e4d1a13afcdaf54e508697ff928a9f738e6f4a6fc27409c55329eb149b5ff89c5a2d7c06bf9e62086f955cad17d7be2623ee9d5ec56068eadc23cb0965a13ff97d49fe10ef41afc6eeca36b4ace9582097faff89f590bc831cdb3a69eec5d15b67c3f2cad49e37ed053733e3d2d400c47755b932bdbe15d749fd6ad1dce30ba5e66094dfb6ee6f64cafb807e11b19a990c5d078c6d6701cda0bdeb21e99404ff166074f4c89b04c418f4e7940db5c78647c475bcfb85d4c4e836ee7d7c1d53e9e736b5d96d4b4d8b98209064b729ac6a682d55a6a930e518d849898bb28329ca0aaa133b5e5270a9d5940cac6af4802a57fd971efda91abb602882dd6aa6ce2b236b57b52ee2481498f0cacbcc2c36c238bc84becad7eaaf1125b9a1ca9ded6c79f3f283a52050377809b2a9995d66e1636b0ed426fdd8685c47cb18e82077f4aefcc07887e1dc58b4d64be1632f0e7b4625da6f40c65a8512a6454a4b96963e7f876136e6c0069a519a79ad632078ed965aa12482458060c030ed50db706d854f88cb004630b49285d8af8b471ff8f6070687826412287b50049bcb7d1b6b62ef90203010001a310300e300c0603551d13040530030101ff300d06092a864886f70d01010b0500038202010051c0b7bd793181dc29ca777d3773f928a366c8469ecf2fa3cfb076e8831970d19bb2b96e44e8ccc647cf0696bb824ac61c23d958525d283cab26037b04d58aa79bf92192db843adf5c26a980f081d2f0e14f759fc5ff4c5bb3dce0860299bfe7b349a8155a2efaf731ba25ce796a80c1442c7bf80f8c1a7912ff0b6f6592264315337251a846460194fa594f81f38f9e5233a63201e931ad9cab5bf119f24025613f307194eaa6eb39a83f3c05a49ba34455b1aff7c6839bbb657d9392ffdf397432af6e56ba9534a8b07d7060fe09691c6cf07cb5324f67b3cc0871a8c621d81fe71d71085c55206a4f57e25f774fd4b979b299e8bb076b50fca42fa57da2d519fd35a4a7c0137babaed4345f8031b63b6a71f5e8268f709d658ccd7c2a58849379d25bfa598c3f4a2c3d9b7d89285fefeb7f0ec65137d38b08ce432a15688b624a179e6a4a505ebc3bcdfbc4d4330508ee2d8d0f016924dcec21a6838ef7d834c6f43bde4a5201ed0b3bb4e9bd377b470e36bcf5bc3d56169dbd8e39567aa7dce4d1a8a8a54a5e1aa6fb1a8aab0062669a966f96e15ccce6fe12ea5e6a8b8c8823bdc94988ca39759fd1cc8fd8ae5c3d74db50b174cf7d77655016c075c91d439ed01cc0a9f695c99fad3b5495fb6cb1e01a5fa020cc6022a85c07ec55f9eba89719f86e49d34ab5bd208c5f70cced2b7b7963c014f8404432979b506de29e',
  'User-Agent': 'EasyPlex (Android 14; SM-A546B; Samsung Galaxy A54 5G; tr)',
  Accept: 'application/json'
};

var sinewix = {
  id: 'sinewix',
  name: 'SineWix',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var isTv = siteTv(req);
    var d = req.details || {};
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var src = ctx.config.sources.sinewix || {};
    var token = src.token || '9iQNC5HQwPlaFuJDkhncJ5XTJ8feGXOJatAA';
    var bases = siteBases(ctx, 'sinewix');
    for (var b = 0; b < bases.length; b += 1) {
      var api = bases[b] + '/public/api';
      var origin = bases[b];
      var qs = [d.originalTitle, d.title].filter(function (x, i, a) { return x && a.indexOf(x) === i; });
      var match = null;
      for (var q = 0; q < qs.length && !match; q += 1) {
        var sr = await ctx.http.get(api + '/search/' + encodeURIComponent(qs[q]) + '/' + token, { headers: SINEWIX_HEADERS });
        var items = ((jsonOr(sr && sr.text, {}) || {}).search || []).slice(0, 8);
        var details = await Promise.allSettled(items.map(function (it) {
          return ctx.http.get(api + '/' + (isTv ? 'series/show' : 'media/detail') + '/' + it.id + '/' + token, { headers: SINEWIX_HEADERS });
        }));
        details.forEach(function (x) {
          if (match || x.status !== 'fulfilled') return;
          var it = jsonOr(x.value && x.value.text, null);
          if (!it) return;
          if (it.imdb_external_id && d.imdbId) { if (it.imdb_external_id === d.imdbId) match = it; return; }
          var y = String(it.release_date || it.first_air_date || '').slice(0, 4);
          if (normalizeTitle(it.name || it.title || '') === normalizeTitle(qs[q]) && y === String(d.year)) match = it;
        });
      }
      if (!match) continue;
      var vids = [];
      if (!isTv) vids = match.videos || [];
      else {
        var sn = (match.seasons || []).filter(function (s) { return parseInt(s.season_number, 10) === se; })[0];
        var en = sn && (sn.episodes || []).filter(function (e) { return parseInt(e.episode_number, 10) === ep; })[0];
        vids = (en && en.videos) || [];
      }
      var hdr = { 'User-Agent': DEFAULT_UA, Referer: origin + '/', Origin: origin };
      var settled = await Promise.allSettled(vids.slice(0, 8).map(async function (v) {
        var link = String(v && (v.link || v.embed) || '').trim();
        if (!/^https?:/.test(link)) return [];
        var label = String(v.server || v.lang || '').trim();
        if (/mediafire\.com/i.test(link)) {
          var mr = await ctx.http.get(link, { headers: hfcHeaders() });
          var dm = /href="(https:\/\/download\d+\.mediafire\.com[^"]+)"/.exec(mr && mr.text || '');
          return dm ? [fileStream(decodeEntities(dm[1]), { 'User-Agent': DEFAULT_UA }, { site: 'SineWix', audio: label || 'MediaFire' })] : [];
        }
        if (/\.m3u8|\/master/i.test(link)) return hlsStream(ctx, link, hdr, { site: 'SineWix', audio: label });
        if (/\.(mp4|mkv)(\?|$)/i.test(link)) return [fileStream(link, hdr, { site: 'SineWix', audio: label })];
        return resolveEmbed(ctx, link, { site: 'SineWix', referer: origin + '/', audio: label });
      }));
      var out = [];
      settled.forEach(function (s) { if (s.status === 'fulfilled' && Array.isArray(s.value)) out = out.concat(s.value); });
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(sinewix);

// ---- 666Film (yalnız film): /arama/?q= → film kartı → oynatıcı düğmeleri (RapidPlay #kimlik, VidMoly, doğrudan) ----

var film666 = {
  id: 'film666',
  name: '666Film',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var d = req.details || {};
    var rapid = (sourceList(ctx.config, 'film666', 'player')[0] || 'https://p.rapidplay.website').replace(/\/+$/, '');
    var bases = siteBases(ctx, 'film666');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var filmUrl = null;
      var qs = [d.title, d.originalTitle].filter(function (x, i, a) { return x && a.indexOf(x) === i; });
      for (var q = 0; q < qs.length && !filmUrl; q += 1) {
        var sr = await ctx.http.get(base + '/arama/?q=' + encodeURIComponent(qs[q]), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var cr = /<a\b[^>]*class="[^"]*film-card__link[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>|<a\b[^>]*href="([^"]+)"[^>]*class="[^"]*film-card__link[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
        var cm;
        while ((cm = cr.exec(String(sr && sr.text || '')))) {
          var href = cm[1] || cm[3];
          var inner = cm[2] || cm[4] || '';
          var t = decodeEntities(((/<h3[^>]*>([\s\S]*?)<\/h3>/i.exec(inner) || [])[1] || '').replace(/<[^>]+>/g, '')).trim();
          cards.push({ url: urlJoin(base + '/', decodeEntities(href)), title: t, names: [t] });
        }
        var hit = pickNamed(cards, function (x) { return x.names; }, [qs[q]], 0.85);
        if (hit) filmUrl = hit.url;
      }
      if (!filmUrl) continue;
      var pr = await ctx.http.get(filmUrl, { headers: hfcHeaders(base + '/') });
      var html = String(pr && pr.text || '');
      var links = [];
      var br = /<button\b[^>]*class="[^"]*player-sources__btn[^"]*"[^>]*>([\s\S]*?)<\/button>/gi;
      var bm;
      while ((bm = br.exec(html))) {
        var f = (/data-frame="([^"]+)"/.exec(bm[0]) || [])[1];
        if (f) links.push({ url: urlJoin(filmUrl, decodeEntities(f.trim())), label: decodeEntities(bm[1].replace(/<[^>]+>/g, '')).trim() });
      }
      pageEmbeds(html, filmUrl).forEach(function (u) { links.push({ url: u, label: '' }); });
      var seen = {};
      links = links.filter(function (l) { if (seen[l.url]) return false; seen[l.url] = 1; return true; });
      var out = [];
      for (var i = 0; i < links.length && i < 6; i += 1) {
        var u = links[i].url;
        var label = links[i].label;
        if (/rapidplay\.website/i.test(u)) {
          var idm = /#([^&]+)/.exec(u);
          if (!idm) continue;
          out = out.concat(await hlsStream(ctx, rapid + '/videos/' + idm[1].replace('=', '') + '/master.m3u8', { 'User-Agent': DEFAULT_UA, Referer: rapid + '/', Origin: rapid }, { site: '666Film', audio: label }));
        } else if (/strp2p\.com|strp\.watch/i.test(u)) {
          continue;
        } else {
          out = out.concat(await resolveEmbed(ctx, u, { site: '666Film', referer: filmUrl, audio: label }));
        }
      }
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(film666);

// ---- SuperFilmizle: /ara?q= kartları (ad + yıl) → film (/izle/) ya da bölüm (sezon-S/bolum-E) → pilavyer __PLAYER__ ----

async function superfilmPlayer(ctx, pageUrl, base) {
  var out = await pilavyerResolve(ctx, pageUrl, { siteBase: base, name: 'SuperFilmizle' });
  if (out.length) return out;
  var pr = await ctx.http.get(pageUrl, { headers: hfcHeaders(base + '/') });
  var html = String(pr && pr.text || '');
  var ir = /<iframe[^>]*src="(https?:\/\/[^"]+\/embed\/[^"]+)"/g;
  var m;
  while ((m = ir.exec(html))) {
    var host = urlOrigin(m[1]);
    var slug = m[1].split('/').pop().split('?')[0];
    var er = await ctx.http.get(host + '/assets/js/s.php?s=' + encodeURIComponent(slug), { headers: hfcHeaders(base + '/') });
    var cfg = jsonOr(extractBalancedObject(String(er && er.text || ''), '__PLAYER__'), null);
    if (cfg && cfg.stream) {
      var subs = (cfg.subs || []).filter(function (s) { return s && s.src; }).map(function (s, k) { return { id: 'sf' + k, url: s.src, language: subLangCode(s.lang || s.label || ''), name: s.label || s.lang || 'Türkçe' }; });
      return hlsStream(ctx, cfg.stream, { 'User-Agent': DEFAULT_UA, Referer: host + '/' }, { site: 'SuperFilmizle', subtitles: subs });
    }
  }
  return [];
}

var superfilmizle = {
  id: 'superfilmizle',
  name: 'SuperFilmizle',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var isTv = siteTv(req);
    var d = req.details || {};
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'superfilmizle');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && q < 3 && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/ara?q=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var cr = /<a href="(https?:\/\/[^"]+)" class="group block">([\s\S]*?)<\/a>/g;
        var cm;
        while ((cm = cr.exec(String(sr && sr.text || '')))) {
          var t = decodeEntities(((/<h3[^>]*>([^<]+)<\/h3>/.exec(cm[2]) || [])[1] || '').trim());
          var y = parseInt(((/text-xs text-content-muted">([^<]+)</.exec(cm[2]) || [])[1] || ''), 10);
          var series = /\/dizi(?:ler)?\//.test(cm[1]) || /badge-(?:dizi|series)/i.test(cm[2]);
          if (t && cm[1].indexOf(base) === 0 && !/canli-diziler\//.test(cm[1])) cards.push({ url: cm[1], title: t, year: y || null, series: series });
        }
        cards = cards.filter(function (c) { return (c.series === isTv) && (!c.year || !d.year || Math.abs(c.year - d.year) <= 1); });
        hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      if (!isTv) {
        var mv = await superfilmPlayer(ctx, hit.url, base);
        if (!mv.length) mv = await superfilmPlayer(ctx, hit.url.replace(/\/+$/, '') + '/izle/', base);
        if (mv.length) return mv;
        continue;
      }
      var epUrl = null;
      var pages = [hit.url, hit.url + (hit.url.indexOf('?') === -1 ? '?' : '&') + 'sezon=' + se];
      for (var p = 0; p < pages.length && !epUrl; p += 1) {
        var sp = await ctx.http.get(pages[p], { headers: hfcHeaders(base + '/') });
        var er = /<a href="(https?:\/\/[^"]*bolum[^"]*)"/g;
        var em;
        while (!epUrl && (em = er.exec(String(sp && sp.text || '')))) {
          if (em[1].indexOf(base) !== 0) continue;
          var a = /\/sezon-(\d+)\/bolum-(\d+)/.exec(em[1]);
          var bb = /\/bolum\/[a-z0-9-]*?-(\d+)-sezon-(\d+)-bolum/.exec(em[1]);
          var s0 = a ? +a[1] : (bb ? +bb[1] : 0);
          var e0 = a ? +a[2] : (bb ? +bb[2] : 0);
          if (s0 === se && e0 === ep) epUrl = em[1];
        }
      }
      if (!epUrl) continue;
      var tv = await superfilmPlayer(ctx, epUrl, base);
      if (tv.length) return tv;
    }
    return [];
  }
};

ADAPTERS.push(superfilmizle);

// ---- TavsiyeFilmizle (yalnız film): ?s= aramasında ad benzerliği → sayfadaki gömmeler ----

var tavsiyefilmizle = {
  id: 'tavsiyefilmizle',
  name: 'TavsiyeFilmizle',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var d = req.details || {};
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'tavsiyefilmizle');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && q < 3 && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/?s=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var cands = [];
        var ar = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        var am;
        while ((am = ar.exec(String(sr && sr.text || '')))) {
          var href = urlJoin(base + '/', decodeEntities(am[1]));
          if (href.indexOf(base + '/') !== 0 || href === base + '/' || /\/(category|kategori|tag|etiket|page|sayfa)\//.test(href)) continue;
          var name = decodeEntities(((/\btitle="([^"]+)"/.exec(am[0]) || [])[1] || am[2].replace(/<[^>]+>/g, ' ')).trim()).replace(/\s*(?:İzle|izle|HD)$/gi, '').trim();
          if (name && !cands.some(function (c) { return c.url === href; })) cands.push({ url: href, name: name, year: yearIn(name + ' ' + href) });
        }
        cands = cands.filter(function (c) { return !c.year || !d.year || Math.abs(c.year - d.year) <= 1; });
        hit = pickNamed(cands, function (c) { return [c.name.replace(/\(?\b(19|20)\d{2}\b\)?/g, '').trim()]; }, queries, 0.85);
      }
      if (!hit) continue;
      var pr = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      if (!pr || pr.status >= 400) continue;
      var out = await resolveEmbeds(ctx, pageEmbeds(pr.text, hit.url), { site: 'TavsiyeFilmizle', referer: hit.url }, 5);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(tavsiyefilmizle);

// ---- SinemaTV (yalnız film): DLE araması → sayfa iframe'leri → VidMoly / vv-player kataloğu / doğrudan m3u8 ----

var sinematv = {
  id: 'sinematv',
  name: 'SinemaTV',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var d = req.details || {};
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'sinematv');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && q < 3 && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/?do=search&subaction=search&story=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var cands = [];
        var html = String(sr && sr.text || '');
        var starts = [];
        var ir = /<(?:a|div)\b[^>]*class="(?:[^"]*\s)?poster-item(?:\s[^"]*)?"[^>]*>/gi;
        var im;
        while ((im = ir.exec(html))) starts.push(im.index);
        for (var si = 0; si < starts.length; si += 1) {
          var blk = html.slice(starts[si], si + 1 < starts.length ? starts[si + 1] : starts[si] + 4000);
          var href = (/href="([^"]+)"/.exec(blk) || [])[1];
          var t = decodeEntities(((/class="[^"]*(?:poster-item__title|poster-title|title)[^"]*"[^>]*>([\s\S]*?)</.exec(blk) || [])[1] || (/\btitle="([^"]+)"/.exec(blk) || [])[1] || '').trim());
          if (!href || !t) continue;
          var url = urlJoin(base + '/', decodeEntities(href));
          if (/\/(serial|dorama)\//.test(url)) continue;
          cands.push({ url: url, title: t });
        }
        hit = pickNamed(cands, function (c) { return [c.title]; }, queries, 0.8);
      }
      if (!hit) continue;
      var pr = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      var page = String(pr && pr.text || '');
      var frames = [];
      var fr = /<iframe\b[^>]*>/gi;
      var fm;
      while ((fm = fr.exec(page))) {
        var src = (/(?:data-src|src)="([^"]+)"/.exec(fm[0]) || [])[1];
        var title = ((/\btitle="([^"]*)"/.exec(fm[0]) || [])[1] || '').toLowerCase();
        if (!src || /trailer|трейлер/.test(title)) continue;
        src = urlJoin(hit.url, decodeEntities(src));
        if (frames.indexOf(src) === -1) frames.push(src);
      }
      var out = [];
      for (var i = 0; i < frames.length && i < 4; i += 1) {
        var f = frames[i];
        if (/vv-player\.php/.test(f)) {
          var mid = (/movie_id=([^&]+)/.exec(f) || [])[1];
          if (!mid) continue;
          var ar = await ctx.http.get(base + '/vv-api.php?path=/balancer-api/proxy/playlists/catalog-api/episodes&content-id=' + mid, { headers: { 'User-Agent': DEFAULT_UA, Referer: f, 'X-Has-Token': '1' } });
          var mr = /https?:\/\/[^\s"'<>\\]+?\.m3u8[^\s"'<>\\]*/g;
          var mm;
          var seen = {};
          while ((mm = mr.exec(String(ar && ar.text || '')))) {
            if (seen[mm[0]]) continue;
            seen[mm[0]] = 1;
            out = out.concat(await hlsStream(ctx, mm[0], { 'User-Agent': DEFAULT_UA, Referer: f }, { site: 'SinemaTV', audio: 'VV' }));
          }
          continue;
        }
        out = out.concat(await resolveEmbed(ctx, f, { site: 'SinemaTV', referer: hit.url }));
      }
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(sinematv);

// ---- DiziWatch (yalnız dizi): /api/mj araması → bölüm RSC player.enc (PBKDF2-SHA512 + AES-256-CBC) → pichive NP_CONFIG (iş kanıtı) ----

function rscText(html) {
  var re = /self\.__next_f\.push\(\[1,([\s\S]*?)\]\)/g;
  var m;
  var out = '';
  while ((m = re.exec(String(html || '')))) {
    var body = m[1].trim();
    if (body.charAt(0) === '"') body = body.slice(1);
    if (body.charAt(body.length - 1) === '"') body = body.slice(0, -1);
    out += body;
  }
  try { return JSON.parse('"' + out.replace(/\n/g, '\\n') + '"'); } catch (e) { return jsUnescape(out).replace(/\\n/g, '\n'); }
}

function rscObject(text, key) {
  var needle = '"' + key + '":';
  var from = 0;
  while (from < text.length) {
    var at = text.indexOf(needle, from);
    if (at === -1) return null;
    var i = at + needle.length;
    while (/\s/.test(text.charAt(i))) i += 1;
    if (text.charAt(i) === '{') {
      var raw = sliceBalancedAt(text, i);
      var v = raw ? jsonOr(raw, null) : null;
      if (v) return v;
    }
    from = at + needle.length;
  }
  return null;
}

function diziwatchGate(n, salt) {
  var prefix = utf8Bytes(String(n) + ':' + salt + ':');
  for (var i = 0; i < 200000; i += 1) {
    var nonce = i.toString(36);
    var h = sha256Bytes(prefix.concat(utf8Bytes(nonce)));
    if (((((h[12] << 24) | (h[13] << 16) | (h[14] << 8) | h[15]) >>> 0) & 0xfff) === 0) return nonce;
  }
  return '';
}

var diziwatch = {
  id: 'diziwatch',
  name: 'DiziWatch',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req)) return [];
    var d = req.details || {};
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var queries = queryVariants(d);
    var salt = (ctx.config.sources.diziwatch || {}).gateSalt || 'MOT_u8HCc5';
    var bases = siteBases(ctx, 'diziwatch');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && q < 3 && !hit; q += 1) {
        var ar = await ctx.http.post(base + '/api/mj', JSON.stringify({ action: 'searchContent', params: [queries[q]] }), { headers: { 'Content-Type': 'application/json', Accept: 'application/json', Referer: base + '/', 'User-Agent': DEFAULT_UA } });
        var res = jsonOr(ar && ar.text, null);
        if (res && typeof res === 'object' && 'result' in res) res = res.result;
        var list = Array.isArray(res) ? res : ((res && Array.isArray(res.items)) ? res.items : []);
        var items = [];
        list.forEach(function (it) {
          if (!it) return;
          var ty = String(it.used_type || it.type || '');
          var slug = String(it.used_slug || '').trim().replace(/^\/+/, '');
          if (!/^series$/i.test(ty) || !slug) return;
          items.push({ slug: slug.replace(/^dizi\//, ''), names: [it.object_name || it.title, it.object_alternative_name || it.object_name_alternative].filter(Boolean), year: parseInt(it.object_release_year, 10) || null });
        });
        if (!items.length) {
          var sp = await ctx.http.get(base + '/arama-yap?s=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
          var st = rscText(sp && sp.text);
          var ia = st.indexOf('"items":');
          var arr = ia === -1 ? [] : (jsonOr(sliceBalancedAt(st, st.indexOf('[', ia)), []) || []);
          (Array.isArray(arr) ? arr : []).forEach(function (x) {
            var m = /\/dizi\/([^/?#]+)/.exec(String(x && x.href || ''));
            if (m && (x.kind || 'dizi') === 'dizi') items.push({ slug: m[1], names: [x.t || x.title, x.alt].filter(Boolean), year: parseInt(x.year, 10) || null });
          });
        }
        items = items.filter(function (it) { return !it.year || !d.year || Math.abs(it.year - d.year) <= 1; });
        hit = pickNamed(items, function (it) { return it.names; }, queries, 0.85);
      }
      if (!hit) continue;
      var epUrl = base + '/dizi/' + hit.slug + '/sezon-' + se + '/bolum-' + ep;
      var er = await ctx.http.get(epUrl, { headers: hfcHeaders(base + '/dizi/' + hit.slug) });
      if (!er || er.status >= 400) continue;
      var player = rscObject(rscText(er.text), 'player') || {};
      var enc = player.enc;
      if (!enc || !enc.ciphertext || !enc.iv || !enc.salt || !player.k || player.error) continue;
      var embed = '';
      try {
        var key = pbkdf2Sha512(utf8Bytes(String(player.k)), hexBytes(enc.salt), 999, 32);
        embed = utf8Text(aesCbcDecrypt(key, hexBytes(enc.iv), base64Bytes(enc.ciphertext))).replace(/\u0000+$/, '').trim();
      } catch (e) { embed = ''; }
      if (embed.indexOf('//') === 0) embed = 'https:' + embed;
      if (!/^https?:/.test(embed)) continue;
      var origin = urlOrigin(embed);
      var pr = await ctx.http.get(embed, { headers: hfcHeaders(origin + '/') });
      var html = String(pr && pr.text || '');
      var cfg = null;
      var at = html.indexOf('window.NP_CONFIG');
      if (at !== -1) {
        var raw = sliceBalancedAt(html, html.indexOf('{', at));
        cfg = jsonOr(raw, null) || jsonOr(String(raw || '').replace(/,\s*([}\]])/g, '$1'), null);
      }
      var hdr = { 'User-Agent': DEFAULT_UA, Referer: origin + '/' };
      if (!cfg) {
        var dm = /https?:\/\/[^"'\s\\]+\.m3u8[^"'\s\\]*/i.exec(html);
        if (dm) return hlsStream(ctx, dm[0], hdr, { site: 'DiziWatch' });
        continue;
      }
      var gate = cfg.gate && typeof cfg.gate.n === 'string' ? cfg.gate.n.trim() : '';
      var nonce = gate ? diziwatchGate(gate, salt) : '';
      var sfx = function (u) { return nonce ? u + (u.indexOf('?') >= 0 ? '&' : '?') + 'p=' + nonce : u; };
      var subs = (Array.isArray(cfg.subtitles) ? cfg.subtitles : []).filter(function (s) { return s && s.url; }).map(function (s, k) { return { id: 'dw' + k, url: sfx(String(s.url)), language: subLangCode((s.lang || '') + ' ' + (s.label || '')), name: s.label || 'Türkçe' }; });
      var out = [];
      var srcs = (Array.isArray(cfg.sources) ? cfg.sources : []).filter(function (s) { return s && (s.master || s.url); });
      for (var i = 0; i < srcs.length && i < 4; i += 1) {
        var s = srcs[i];
        out = out.concat(await hlsStream(ctx, sfx(String(s.master || s.url)), hdr, { site: 'DiziWatch', audio: s.title || s.label || '', subtitles: subs }));
      }
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(diziwatch);

// ---- ÇizgiVeDizi (çizgi film/dizi): ajax araması → (dizi) mutlak bölüm → ?ajax=page __embeds_b64 → Sibnet / VidMoly / Mail.ru ----

var cizgivedizi = {
  id: 'cizgivedizi',
  name: 'ÇizgiVeDizi',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    if (!animeAllowed(req, 'cartoon')) return [];
    var isTv = siteTv(req);
    var d = req.details || {};
    var queries = queryVariants(d);
    var abs = isTv ? (absEpisode(req) || (parseInt(req.season, 10) === 1 ? parseInt(req.episode, 10) : 0)) : 0;
    if (isTv && !abs) return [];
    var enc = function (s) { return String(s || '').split('').map(function (c) { return c.charCodeAt(0) > 127 ? encodeURIComponent(c) : c; }).join(''); };
    var bases = siteBases(ctx, 'cizgivedizi');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var anchor = isTv ? base + '/dizi/gmb/gumball' : base + '/film/_/_';
      var hit = null;
      for (var q = 0; q < queries.length && q < 4 && !hit; q += 1) {
        var sr = await ctx.http.get(anchor + '?ajax=search&q=' + encodeURIComponent(queries[q]), { headers: Object.assign(hfcHeaders(base + '/'), { Accept: 'application/json, */*', 'X-Requested-With': 'XMLHttpRequest' }) });
        var items = jsonOr(sr && sr.text, []);
        items = (Array.isArray(items) ? items : []).filter(function (it) { return it && it.id && it.slug && it.name; });
        items = items.filter(function (it) { var y = (/\b(19[89]\d|20[0-3]\d)\b/.exec(it.name) || [])[1]; return !y || !d.year || Number(y) === Number(d.year); });
        hit = pickNamed(items, function (it) { return [String(it.name).replace(/\(?\b(19|20)\d{2}\b\)?/g, '').trim()]; }, queries, 0.85);
      }
      if (!hit) continue;
      var root = base + '/' + (isTv ? 'dizi' : 'film') + '/' + enc(hit.id) + '/' + enc(hit.slug);
      var pageUrl = root;
      if (isTv) {
        var jr = await ctx.http.get(root + '?ajax=episodes&diziid=' + enc(hit.id), { headers: hfcHeaders(root) });
        var all = ((jsonOr(jr && jr.text, {}) || {}).all) || [];
        var e = all[abs - 1] && all[abs - 1].link ? all[abs - 1] : all.filter(function (x) { return x && Number(x.display_id) === abs; })[0];
        pageUrl = e && e.link ? base + e.link : root + '/' + abs + '/-';
      }
      var pr = await ctx.http.get(pageUrl + (pageUrl.indexOf('?') === -1 ? '?' : '&') + 'ajax=page', { headers: hfcHeaders(base + '/') });
      var html = String(pr && pr.text || '');
      var list = [];
      var bm = /window\.__embeds_b64\s*=\s*['"]([^'"]+)['"]/.exec(html);
      if (bm) list = jsonOr(utf8Text(base64Bytes(bm[1])), []) || [];
      if (!list.length) {
        var dm = /window\.__embeds\s*=\s*(\[[^\]]{10,}\])/.exec(html);
        if (dm) list = jsonOr(dm[1], []) || [];
      }
      if (!list.length) {
        var ur = /["']((?:https?:)?\/\/(?:video\.sibnet\.ru\/shell\.php[^"'\s<>]+|my\.mail\.ru\/video\/embed\/[^"'\s<>]+|vidmoly\.[a-z]+\/embed-[^"'\s<>]+))["']/g;
        var um;
        while ((um = ur.exec(html))) list.push(um[1]);
      }
      list = list.filter(function (u) { return typeof u === 'string' && !/mp4upload/i.test(u); }).map(function (u) { return u.indexOf('//') === 0 ? 'https:' + u : u; });
      var out = await resolveEmbeds(ctx, list, { site: 'ÇizgiVeDizi', referer: base + '/' }, 5);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(cizgivedizi);

// ===== Parti 13: SuperFilmGeldi, UğurFilm (Cloudstream eklentilerinden) =====

function p13Clean(t) {
  var s = String(t || '').trim();
  [' izle', ' full film', ' filmini full', ' full türkçe', ' alt yazılı', ' altyazılı', ' tr dublaj', ' hd türkçe', ' türkçe dublaj', ' yeşilçam ', ' erotik fil', ' türkçe', ' yerli'].forEach(function (suf) {
    var i = s.toLocaleLowerCase('tr').indexOf(suf);
    if (i !== -1) s = s.slice(0, i).trim();
  });
  return s;
}

// ---- SuperFilmGeldi (yalnız film): ?s= → film sayfası → div#vast iframe → Mix oynatıcısı (videoUrl) ya da gömme ----

var superfilmgeldi = {
  id: 'superfilmgeldi',
  name: 'SuperFilmGeldi',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var d = req.details || {};
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'superfilmgeldi');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && q < 3 && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/?s=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var parts = String(sr && sr.text || '').split(/<div[^>]*class="[^"]*movie-preview-content[^"]*"/i).slice(1);
        parts.forEach(function (blk) {
          var a = /<span[^>]*class="[^"]*movie-title[^"]*"[^>]*>\s*<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(blk);
          if (!a) return;
          cards.push({ url: urlJoin(base + '/', decodeEntities(a[1])), title: p13Clean(decodeEntities(a[2].replace(/<[^>]+>/g, '')).split(' izle')[0]), year: yearIn(blk.slice(0, 2000)) });
        });
        cards = cards.filter(function (c) { return !c.year || !d.year || Math.abs(c.year - d.year) <= 1; });
        hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      var pr = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      var page = String(pr && pr.text || '');
      var yr = parseInt(((/<div[^>]*class="[^"]*release[^"]*"[^>]*>[\s\S]*?<a[^>]*>(\d{4})<\/a>/i.exec(page) || [])[1] || ''), 10);
      if (yr && d.year && Math.abs(yr - d.year) > 1) continue;
      var im = /<div[^>]*id="vast"[^>]*>[\s\S]*?<iframe[^>]+src="([^"]+)"/i.exec(page);
      if (!im) continue;
      var iframe = urlJoin(hit.url, decodeEntities(im[1]));
      if (/mix/i.test(iframe) && /index\.php\?data=/.test(iframe)) {
        var ir = await ctx.http.get(iframe, { headers: hfcHeaders(base + '/') });
        var mp = /videoUrl":"(.*?)","videoServer/.exec(ir && ir.text || '');
        if (!mp) continue;
        var end = /mixlion/i.test(iframe) ? '?s=3&d=' : (/mixeagle/i.test(iframe) ? '?s=1&d=' : '?s=0&d=');
        var m3u = iframe.split('/player')[0] + mp[1].replace(/\\/g, '') + end;
        var out = await hlsStream(ctx, m3u, { 'User-Agent': DEFAULT_UA, Referer: iframe }, { site: 'SuperFilmGeldi' });
        if (out.length) return out;
        continue;
      }
      var res = await resolveEmbed(ctx, iframe, { site: 'SuperFilmGeldi', referer: base + '/' });
      if (res.length) return res;
    }
    return [];
  }
};

ADAPTERS.push(superfilmgeldi);

// ---- UğurFilm (yalnız film): ?s= → film sayfası → parça sekmeleri → div#vast iframe → play.php?vid= kaynakları (ajax_sources) ----

var ugurfilm = {
  id: 'ugurfilm',
  name: 'UğurFilm',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var d = req.details || {};
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'ugurfilm');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && q < 3 && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/?s=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var html = String(sr && sr.text || '');
        var at = html.search(/<div[^>]*class="[^"]*\bicerik\b[^"]*"/i);
        var cards = [];
        if (at !== -1) {
          html.slice(at).split(/<div\b/i).slice(1, 80).forEach(function (blk) {
            var a = /<a\b[^>]*href="([^"]+)"/i.exec(blk);
            var sp = /<span[^>]*>([\s\S]*?)<\/span>/i.exec(blk);
            if (!a || !sp) return;
            var t = decodeEntities(sp[1].replace(/<[^>]+>/g, '')).trim();
            var u = urlJoin(base + '/', decodeEntities(a[1]));
            if (t && u.indexOf(base) === 0 && !cards.some(function (c) { return c.url === u; })) cards.push({ url: u, title: t });
          });
        }
        hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      var pr = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      var page = String(pr && pr.text || '');
      var yr = parseInt((/<a[^>]*href="[^"]*\/yil\/[^"]*"[^>]*>\s*(\d{4})\s*<\/a>/i.exec(page) || [])[1] || '', 10);
      if (yr && d.year && Math.abs(yr - d.year) > 1) continue;
      var tabs = [];
      var tr = /<li[^>]*class="[^"]*parttab[^"]*"[^>]*>\s*<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      var tm;
      while ((tm = tr.exec(page))) tabs.push({ url: urlJoin(hit.url, decodeEntities(tm[1])), label: decodeEntities(tm[2].replace(/<[^>]+>/g, '')).trim() });
      if (!tabs.length) tabs.push({ url: hit.url, label: '' });
      var out = [];
      var done = {};
      for (var t = 0; t < tabs.length && t < 4; t += 1) {
        var sub = tabs[t].url === hit.url ? pr : await ctx.http.get(tabs[t].url, { headers: hfcHeaders(hit.url) });
        var im = /<div[^>]*id="vast"[^>]*>[\s\S]*?<iframe[^>]+src="([^"]+)"/i.exec(sub && sub.text || '');
        if (!im) continue;
        var iframe = urlJoin(tabs[t].url, decodeEntities(im[1]));
        var audio = /dublaj/i.test(tabs[t].label) ? 'Türkçe Dublaj' : (/altyaz/i.test(tabs[t].label) ? 'Altyazılı' : tabs[t].label);
        if (iframe.indexOf(base) === 0 && /\/play\.php\?vid=/.test(iframe)) {
          var vid = iframe.split('/play.php?vid=')[1].trim();
          var ip = await ctx.http.get(iframe, { headers: hfcHeaders(hit.url) });
          var opts = [];
          var lr = /<li\b[^>]*class="[^"]*c-dropdown__item[^"]*"[^>]*>/gi;
          var lm;
          while ((lm = lr.exec(ip && ip.text || ''))) opts.push({ alt: (/data-dropdown-value="([^"]*)"/.exec(lm[0]) || [])[1] || '', ord: (/data-order-value="([^"]*)"/.exec(lm[0]) || [])[1] || '' });
          for (var o = 0; o < opts.length && o < 4; o += 1) {
            var ar = await ctx.http.postForm(base + '/player/ajax_sources.php', { vid: vid, alternative: opts[o].alt, ord: opts[o].ord }, { headers: { Referer: iframe, 'X-Requested-With': 'XMLHttpRequest' } });
            var aj = jsonOr(ar && ar.text, null);
            if (!aj || !aj.iframe || done[aj.iframe]) continue;
            done[aj.iframe] = 1;
            out = out.concat(await resolveEmbed(ctx, urlJoin(base + '/', aj.iframe), { site: 'UğurFilm', referer: base + '/', audio: audio }));
          }
        } else if (!done[iframe]) {
          done[iframe] = 1;
          out = out.concat(await resolveEmbed(ctx, iframe, { site: 'UğurFilm', referer: base + '/', audio: audio }));
        }
      }
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(ugurfilm);

// ===== Parti 14: Anizium (API), AnimePrax =====

// ---- Anizium: Cf-Control başlığı (İstanbul gününe göre XOR anahtar) → arama → sezon/bölüm eşlemesi → /anime/source grupları ----

function aniziumControl(tokenKey) {
  var days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  var now = new Date();
  var ist = new Date(now.getTime() + now.getTimezoneOffset() * 60000 + 3 * 3600000);
  var key = tokenKey + '_' + days[ist.getDay()];
  var payload = {};
  payload[Math.random().toString(36).substring(2, 8)] = Date.now();
  var text = JSON.stringify(payload);
  var out = '';
  for (var i = 0; i < text.length; i += 1) {
    var h = (text.charCodeAt(i) ^ key.charCodeAt(i % key.length)).toString(16);
    out += h.length < 2 ? '0' + h : h;
  }
  return out;
}

async function aniziumGet(ctx, api, site, tokenKey, path, params) {
  var parts = [];
  Object.keys(params || {}).forEach(function (k) { if (params[k] !== undefined && params[k] !== null) parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k])); });
  var url = api + path + (parts.length ? '?' + parts.join('&') : '');
  for (var a = 0; a < 2; a += 1) {
    var r = await ctx.http.get(url, { headers: { 'User-Agent': DEFAULT_UA, Origin: site, Referer: site + '/', Accept: 'application/json, text/plain, */*', 'Cf-Control': aniziumControl(tokenKey), device: 'browser', language: 'tr', site: 'main' }, timeoutMs: 9000 });
    if (r && r.status === 429 && a === 0) { await p10Sleep(650); continue; }
    return r && r.status < 400 ? jsonOr(r.text, null) : null;
  }
  return null;
}

var anizium = {
  id: 'anizium',
  name: 'Anizium',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    if (!animeAllowed(req, 'anime')) return [];
    var isTv = siteTv(req);
    var info = await animeInfo(ctx, req);
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var src = ctx.config.sources.anizium || {};
    var site = (sourceList(ctx.config, 'anizium', 'player')[0] || 'https://anizium.co').replace(/\/+$/, '');
    var tokenKey = src.token || 'hlxjl1c2w281ax473rt1ofgrvhyjvi';
    var bases = siteBases(ctx, 'anizium');
    for (var b = 0; b < bases.length; b += 1) {
      var api = bases[b];
      var best = null;
      var bestScore = -1;
      for (var q = 0; q < info.queries.length && q < 4 && bestScore < 1500; q += 1) {
        var sj = await aniziumGet(ctx, api, site, tokenKey, '/page/search', { value: info.queries[q], page: 1 });
        var items = (sj && sj.page && sj.page.data) || [];
        var qn = normalizeTitle(info.queries[q]);
        items.forEach(function (it, i) {
          var n = normalizeTitle(String(it && it.name || ''));
          if (!n || !qn) return;
          var ts = n === qn ? 500 : (n.indexOf(qn) === 0 ? 260 - Math.min(200, (n.length - qn.length) * 3) : ((n.indexOf(qn) !== -1 || qn.indexOf(n) !== -1) ? 140 - Math.min(120, Math.abs(n.length - qn.length) * 3) : -1));
          if (ts < 0) return;
          var sc = ((it.type === 'movie') === !isTv ? 1000 : -500) + ts - i * 0.1;
          if (sc > bestScore) { bestScore = sc; best = it; }
        });
      }
      if (!best || bestScore < 600) continue;
      var params = { id: best.ID, site: 'main', server: '1' };
      if (isTv && best.type !== 'movie') {
        var dj = await aniziumGet(ctx, api, site, tokenKey, '/anime/get', { id: best.ID });
        var seasons = ((dj && dj.success && dj.data && dj.data.seasons) || []).slice().sort(function (x, y) { return (parseInt(x.number, 10) || 1) - (parseInt(y.number, 10) || 1); });
        var flat = [];
        var direct = false;
        seasons.forEach(function (s) {
          var sn = parseInt(s.number, 10) || 1;
          (s.episodes || []).slice().sort(function (x, y) { return (parseInt(x.number, 10) || 0) - (parseInt(y.number, 10) || 0); }).forEach(function (e, i) {
            var en = parseInt(e.number, 10) || i + 1;
            flat.push({ s: sn, e: en });
            if (sn === se && en === ep) direct = true;
          });
        });
        var pos = { s: se, e: ep };
        if (!direct && flat.length) {
          var abs = info.absEp || (se === 1 ? ep : 0);
          if (abs && seasons.length === 1 && flat.some(function (f) { return f.e === abs; })) pos = { s: flat[0].s, e: abs };
          else if (abs && abs <= flat.length) pos = flat[abs - 1];
        }
        params.season = pos.s;
        params.episode = pos.e;
      }
      var data = await aniziumGet(ctx, api, site, tokenKey, '/anime/source', params);
      if (!data || !data.success || !Array.isArray(data.groups)) continue;
      var subs = (data.subtitles || []).filter(function (s) { return s && s.link; }).map(function (s, i) {
        var g = String(s.group || '').toLowerCase();
        return { id: 'az' + i, url: s.link, language: g || 'tr', name: s.name || (g === 'tr' ? 'Türkçe' : g.toUpperCase()), format: 'vtt' };
      });
      var hdr = { 'User-Agent': DEFAULT_UA, Referer: site + '/' };
      var out = [];
      data.groups.forEach(function (g) {
        var tag = g.group === 'trdub' ? 'Türkçe Dublaj' : (g.group === 'original' ? 'Japonca · Türkçe Altyazılı' : (g.group === 'endub' ? 'İngilizce Dublaj' : (g.name || 'Japonca')));
        (g.items || []).slice().sort(function (x, y) { return (parseInt(y.quality, 10) || 0) - (parseInt(x.quality, 10) || 0); }).forEach(function (it) {
          if (!it || !/^https?:/.test(it.link || '')) return;
          out.push(buildStream({ site: 'Anizium', url: it.link, quality: (parseInt(it.quality, 10) || 1080) + 'p', audio: tag, headers: hdr, subtitles: g.group === 'trdub' ? [] : subs, kind: it.type === 'hls' || /\.m3u8/.test(it.link) ? 'hls' : 'mp4' }));
        });
      });
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(anizium);

// ---- AnimePrax: /api/search → bölüm sayfası (çeviri grupları) → /sources?team= → Sibnet / OK.ru / Dailymotion ----

var animeprax = {
  id: 'animeprax',
  name: 'AnimePrax',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req) || !animeAllowed(req, 'anime')) return [];
    var info = await animeInfo(ctx, req);
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var bases = siteBases(ctx, 'animeprax');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < info.queries.length && q < 3 && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/api/search?q=' + encodeURIComponent(info.queries[q]), { headers: { 'User-Agent': DEFAULT_UA, Accept: 'application/json' } });
        var list = jsonOr(sr && sr.text, []);
        hit = pickNamed((Array.isArray(list) ? list : []).filter(function (x) { return x && x.slug; }), function (x) { return [decodeEntities(String(x.title || ''))]; }, info.queries, 0.85);
      }
      if (!hit) continue;
      var epUrl = base + '/anime/' + hit.slug + '/season/' + se + '/episode/' + ep;
      var pr = await ctx.http.get(epUrl, { headers: hfcHeaders(base + '/') });
      if (!pr || pr.status >= 400) continue;
      var teams = [];
      var tr = /data-team-id="(\d+)"\s*data-team-name="([^"]*)"/g;
      var tm;
      while ((tm = tr.exec(pr.text || ''))) if (!teams.some(function (t) { return t.id === tm[1]; })) teams.push({ id: tm[1], name: decodeEntities(tm[2]) });
      var out = [];
      for (var t = 0; t < teams.length && t < 4 && out.length < 8; t += 1) {
        var jr = await ctx.http.get(epUrl + '/sources?team=' + encodeURIComponent(teams[t].id) + '&t=' + Date.now(), { headers: { 'User-Agent': DEFAULT_UA, Referer: epUrl, 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/plain, */*' } });
        var sources = ((jsonOr(jr && jr.text, {}) || {}).sources) || [];
        for (var s = 0; s < sources.length && s < 4; s += 1) {
          var emb = String(sources[s] && sources[s].embed_url || '');
          if (!emb) continue;
          var url = emb.indexOf('//') === 0 ? 'https:' + emb : urlJoin(base + '/', emb);
          var label = teams[t].name;
          var dm = /dailymotion\.com\/(?:embed\/)?video\/([a-zA-Z0-9]+)/i.exec(url);
          if (dm) {
            var dj = jsonOr((await ctx.http.get('https://api.dailymotion.com/video/' + dm[1] + '?fields=stream_hls_url', { headers: { 'User-Agent': DEFAULT_UA } }) || {}).text, null);
            if (dj && dj.stream_hls_url) out = out.concat(await hlsStream(ctx, dj.stream_hls_url, { 'User-Agent': DEFAULT_UA, Referer: 'https://www.dailymotion.com/' }, { site: 'AnimePrax', audio: label }));
            continue;
          }
          if (/sibnet\.ru|ok\.ru|odnoklassniki/i.test(url)) out = out.concat(await resolveEmbed(ctx, url, { site: 'AnimePrax', referer: base + '/', audio: label }));
        }
      }
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(animeprax);

// ---- DiziPalHub (pilavyer CMS): /ara?q= kartları (ad + yıl) → /dizi/<slug>/sezon-S/bolum-E → pilavyer __PLAYER__ ----

var dizipalhub = {
  id: 'dizipalhub',
  name: 'DiziPalHub',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req)) return [];
    var d = req.details || {};
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'dizipalhub');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && q < 3 && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/ara?q=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var ar = /<a\b[^>]*class="[^"]*\bgroup\b[^"]*"[^>]*>[\s\S]*?<\/a>|<a\b[^>]*href="[^"]*\/dizi\/[^"]*"[^>]*class="[^"]*\bgroup\b[^"]*"[^>]*>[\s\S]*?<\/a>/gi;
        var am;
        while ((am = ar.exec(String(sr && sr.text || '')))) {
          var href = (/href="([^"]+)"/.exec(am[0]) || [])[1];
          var u = href ? urlJoin(base + '/', decodeEntities(href)) : '';
          var sm = u.indexOf(base + '/') === 0 ? /^\/dizi\/([a-z0-9][a-z0-9-]*)\/?$/i.exec(u.slice(base.length)) : null;
          var alt = decodeEntities((/<img\b[^>]*\balt="([^"]*)"/i.exec(am[0]) || [])[1] || '').replace(/\s+dizi\s+izle$/i, '').trim();
          if (!sm || !alt) continue;
          var y = parseInt((/((?:19|20)\d{2})\s*$/.exec(am[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) || [])[1] || '', 10);
          cards.push({ slug: sm[1], title: alt, year: y || null });
        }
        cards = cards.filter(function (c) { return !c.year || !d.year || Math.abs(c.year - d.year) <= 1; });
        hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      var out = await pilavyerResolve(ctx, base + '/dizi/' + hit.slug + '/sezon-' + se + '/bolum-' + ep, { siteBase: base, name: 'DiziPalHub' });
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(dizipalhub);

// ===== Parti 15: AsyaLog, ÇizgiDizi (cizgidizi.net), Wfilmizle (derlenmiş Cloudstream eklentilerinden) =====

// TRPlayer gömmesi: sayfadaki `var video = {uid, md5, id}` → /m3u8/<uid>/<md5>/master.txt
async function trPlayerStream(ctx, url, referer, site, audio) {
  var r = await ctx.http.get(url, { headers: hfcHeaders(referer) });
  var vm = /var\s+video\s*=\s*(\{[\s\S]*?\});/.exec(r && r.text || '');
  if (!vm) return null;
  var t = vm[1];
  var uid = (/"uid"\s*:\s*"?(\w+)"?/.exec(t) || [])[1];
  var md = (/"md5"\s*:\s*"([a-f0-9]+)"/.exec(t) || [])[1];
  var id = (/"id"\s*:\s*"?(\d+)"?/.exec(t) || [])[1];
  if (!uid || !md || !id) return null;
  var o = urlOrigin(url);
  return hlsStream(ctx, o + '/m3u8/' + uid + '/' + md + '/master.txt?s=1&id=' + id + '&cache=' + ((/"status"\s*:\s*"?(\w+)"?/.exec(t) || [])[1] || '1'), { 'User-Agent': DEFAULT_UA, Referer: o + '/', Origin: o }, { site: site, audio: audio });
}

// ---- AsyaLog (Asya dizileri): ?s= → dizi sayfası bölüm bağlantıları (S-E-bolum / E-bolum) → bölüm iframe'leri (OK.ru) ----

var asyalog = {
  id: 'asyalog',
  name: 'AsyaLog',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req)) return [];
    var d = req.details || {};
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'asyalog');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && q < 3 && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/?s=' + String(queries[q]).trim().split(/\s+/).map(encodeURIComponent).join('+'), { headers: hfcHeaders(base + '/') });
        var html = String(sr && sr.text || '');
        var cards = [];
        var ar = /<a\b[^>]*class="[^"]*\b(?:resim|baslik)\b[^"]*"[^>]*>[\s\S]*?<\/a>/gi;
        var am;
        while ((am = ar.exec(html))) {
          var href = (/href="([^"]+)"/.exec(am[0]) || [])[1];
          var title = decodeEntities(((/\btitle="([^"]+)"/.exec(am[0]) || [])[1] || am[0].replace(/<[^>]+>/g, ' ')).trim()).replace(/\s+/g, ' ');
          if (!href || !title) continue;
          var u = urlJoin(base + '/', decodeEntities(href));
          if (!cards.some(function (c) { return c.url === u && c.title === title; })) cards.push({ url: u, title: title });
        }
        hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      var sp = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      var epUrl = null;
      var lr = /<a\b[^>]*href="([^"]*\/bolum\/[^"]*|[^"]*-bolum[^"]*)"/gi;
      var lm;
      while (!epUrl && (lm = lr.exec(String(sp && sp.text || '')))) {
        var link = urlJoin(base + '/', decodeEntities(lm[1]));
        if (/fragman/i.test(link)) continue;
        var tail = link.replace(/\/+$/, '').split('/').pop();
        var two = /(\d+)-(\d+)-bolum/.exec(tail);
        var one = /(\d+)-bolum/.exec(tail);
        if ((two && +two[1] === se && +two[2] === ep) || (!two && one && se === 1 && +one[1] === ep)) epUrl = link;
      }
      if (!epUrl) continue;
      var er = await ctx.http.get(epUrl, { headers: hfcHeaders(hit.url) });
      if (!er || er.status >= 400) continue;
      var frames = [];
      var ir = /<iframe\b[^>]*>/gi;
      var im;
      while ((im = ir.exec(er.text || ''))) {
        var src = (/\b(?:src|data-url|data-src)="([^"]+)"/.exec(im[0]) || [])[1];
        if (!src || /^javascript/i.test(src)) continue;
        src = urlJoin(epUrl, decodeEntities(src)).replace('odnoklassniki.ru', 'ok.ru');
        if (frames.indexOf(src) === -1) frames.push(src);
      }
      var out = await resolveEmbeds(ctx, frames, { site: 'AsyaLog', referer: epUrl, audio: 'Türkçe Altyazılı' }, 4);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(asyalog);

// ---- ÇizgiDizi (cizgidizi.net): /ara?s= → sezon sekmeleri → bölüm sayfası → CSRF + data-stream → POST /episode/embed → iframe ----

var cizgidizinet = {
  id: 'cizgidizinet',
  name: 'ÇizgiDizi',
  types: ['tv'],

  async run(ctx, req) {
    if (!siteTv(req) || !animeAllowed(req, 'cartoon')) return [];
    var d = req.details || {};
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'cizgidizinet');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && q < 3 && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/ara?s=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var ar = /<a\b[^>]*class="[^"]*archive-list-item__title[^"]*"[^>]*>[\s\S]*?<\/a>/gi;
        var am;
        while ((am = ar.exec(String(sr && sr.text || '')))) {
          var href = (/href="([^"]+)"/.exec(am[0]) || [])[1];
          var title = decodeEntities(am[0].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
          if (href && title) cards.push({ url: urlJoin(base + '/', decodeEntities(href)), title: title });
        }
        hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      var sp = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      var html = String(sp && sp.text || '');
      var epUrl = null;
      var tabs = html.split(/<div\b(?=[^>]*class="[^"]*series-episodes-tab__content)/i).slice(1);
      tabs.forEach(function (blk) {
        if (epUrl) return;
        var sn = parseInt((/data-season="\s*(\d+)\s*"/.exec(blk) || [])[1] || '1', 10);
        if (sn !== se) return;
        var lr = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        var lm;
        while (!epUrl && (lm = lr.exec(blk))) {
          var link = urlJoin(base + '/', decodeEntities(lm[1]));
          var n = parseInt((/(\d+)(?!.*\d)/.exec(link.replace(/\/+$/, '').split('/').pop()) || [])[1] || (/(\d+)/.exec(lm[2].replace(/<[^>]+>/g, '')) || [])[1] || '0', 10);
          if (n === ep && /bolum|sezon|episode/i.test(link)) epUrl = link;
        }
      });
      if (!epUrl) continue;
      var er = await ctx.http.get(epUrl, { headers: hfcHeaders(hit.url) });
      var eh = String(er && er.text || '');
      var cookie = cookieHeader([sp && sp.setCookie, er && er.setCookie].filter(Boolean).join(', '));
      var token = (/<meta\s+name="csrf-token"\s+content="([^"]+)"/i.exec(eh) || [])[1] || (/<input[^>]+name="_token"[^>]+value="([^"]+)"/i.exec(eh) || [])[1] || (/_token["']?\s*[:=]\s*["']([^"']+)/.exec(eh) || [])[1] || '';
      var ids = [];
      var sr2 = /<(?:a|button)\b[^>]*(?:class="[^"]*stream[^"]*"|data-stream=)[^>]*>/gi;
      var sm;
      while ((sm = sr2.exec(eh))) {
        var sid = (/data-stream="\s*([^"]+?)\s*"/.exec(sm[0]) || [])[1] || (/data-id="\s*([^"]+?)\s*"/.exec(sm[0]) || [])[1];
        if (sid && ids.indexOf(sid) === -1) ids.push(sid);
      }
      var frames = pageEmbeds(eh, epUrl);
      for (var i = 0; i < ids.length && i < 4 && token; i += 1) {
        var pr = await ctx.http.postForm(base + '/episode/embed', { _token: token, id: ids[i] }, { headers: Object.assign({ Referer: epUrl, 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-TOKEN': token }, cookie ? { Cookie: cookie } : {}) });
        var pj = jsonOr(pr && pr.text, null);
        var emb = pj && pj.status && pj.data && pj.data.embed;
        var src = (/<iframe[^>]+src="([^"]+)"/i.exec(String(emb || '')) || [])[1];
        if (src) frames.push(src.indexOf('//') === 0 ? 'https:' + src : urlJoin(epUrl, decodeEntities(src)));
      }
      var out = await resolveEmbeds(ctx, frames, { site: 'ÇizgiDizi', referer: epUrl, audio: 'Türkçe Dublaj' }, 5);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(cizgidizinet);

// ---- Wfilmizle (yalnız film): ?s= → film sayfası (+ kaynak sekmeleri) → VidMoxy / TRPlayer gömmeleri ----

var wfilmizle = {
  id: 'wfilmizle',
  name: 'Wfilmizle',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var d = req.details || {};
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'wfilmizle');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && q < 3 && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/?s=' + String(queries[q]).trim().split(/\s+/).map(encodeURIComponent).join('+'), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var ar = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        var am;
        while ((am = ar.exec(String(sr && sr.text || '')))) {
          var alt = decodeEntities((/<img\b[^>]*\balt="([^"]+)"/i.exec(am[2]) || [])[1] || '').trim();
          var u = urlJoin(base + '/', decodeEntities(am[1]));
          if (alt && u.indexOf(base + '/') === 0 && !cards.some(function (c) { return c.url === u; })) cards.push({ url: u, title: alt.replace(/\s*(?:izle|İzle).*$/, '').trim(), year: yearIn(alt) });
        }
        cards = cards.filter(function (c) { return !c.year || !d.year || Math.abs(c.year - d.year) <= 1; });
        hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      var pr = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      var page = String(pr && pr.text || '');
      var pages = [{ url: hit.url, html: page, label: '' }];
      var sr2 = /<a\b[^>]*class="[^"]*(?:post-page-numbers)[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="[^"]*sources[^"]*"[^>]*>[\s\S]*?<\/div>/gi;
      var links = [];
      var m;
      while ((m = sr2.exec(page))) {
        if (m[1]) links.push({ url: urlJoin(hit.url, decodeEntities(m[1])), label: decodeEntities(m[2].replace(/<[^>]+>/g, '')).trim() });
        else {
          var lr = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
          var lm;
          while ((lm = lr.exec(m[0]))) links.push({ url: urlJoin(hit.url, decodeEntities(lm[1])), label: decodeEntities(lm[2].replace(/<[^>]+>/g, '')).trim() });
        }
      }
      var seen = {};
      seen[hit.url] = 1;
      for (var i = 0; i < links.length && pages.length < 5; i += 1) {
        if (seen[links[i].url]) continue;
        seen[links[i].url] = 1;
        var sp = await ctx.http.get(links[i].url, { headers: hfcHeaders(hit.url) });
        if (sp && sp.status < 400) pages.push({ url: links[i].url, html: String(sp.text || ''), label: links[i].label });
      }
      var out = [];
      var done = {};
      for (var p = 0; p < pages.length; p += 1) {
        var audio = /dublaj/i.test(pages[p].label) ? 'Türkçe Dublaj' : (/altyaz/i.test(pages[p].label) ? 'Altyazılı' : pages[p].label);
        var frames = pageEmbeds(pages[p].html, pages[p].url);
        for (var f = 0; f < frames.length && f < 3; f += 1) {
          if (done[frames[f]]) continue;
          done[frames[f]] = 1;
          var tp = /vidmoxy|imgphotos/i.test(frames[f]) ? null : await trPlayerStream(ctx, frames[f], pages[p].url, 'Wfilmizle', audio);
          out = out.concat(tp || await resolveEmbed(ctx, frames[f], { site: 'Wfilmizle', referer: pages[p].url, audio: audio }));
        }
      }
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(wfilmizle);

// ===== Parti 16: TRanimaci (derlenmiş Cloudstream eklentisinden) =====

// ---- TRanimaci: /arama?q= → anime sayfası → bölüm (/video/) → RSC'deki animeId/numara/sourcesNonce → /api/video/episode-data → kaynaklar + aynalar ----

var tranimaci = {
  id: 'tranimaci',
  name: 'TRanimaci',
  types: ['tv', 'movie'],

  async run(ctx, req) {
    if (!animeAllowed(req, 'anime')) return [];
    var isTv = siteTv(req);
    var info = await animeInfo(ctx, req);
    var ep = isTv ? (parseInt(req.episode, 10) || 1) : 1;
    var se = parseInt(req.season, 10) || 1;
    var api = (sourceList(ctx.config, 'tranimaci', 'player')[0] || 'https://api.animeuzayi.com').replace(/\/+$/, '');
    var bases = siteBases(ctx, 'tranimaci');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < info.queries.length && q < 3 && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/arama?q=' + encodeURIComponent(info.queries[q]), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var ar = /<a\b[^>]*href="([^"]*\/anime\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        var am;
        while ((am = ar.exec(String(sr && sr.text || '')))) {
          var t = decodeEntities(((/<h[23][^>]*>([\s\S]*?)<\/h[23]>/i.exec(am[2]) || [])[1] || (/\btitle="([^"]+)"/.exec(am[0]) || [])[1] || (/<img\b[^>]*\balt="([^"]+)"/i.exec(am[2]) || [])[1] || '').replace(/<[^>]+>/g, '')).trim();
          var u = urlJoin(base + '/', decodeEntities(am[1]));
          if (t && !cards.some(function (c) { return c.url === u; })) cards.push({ url: u, title: t });
        }
        hit = pickNamed(cards, function (c) { return [c.title]; }, info.queries, 0.85);
      }
      if (!hit) continue;
      var ap = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      var epUrl = null;
      var want = isTv && se > 1 && info.absEp ? [ep, info.absEp] : [ep];
      var lr = /<a\b[^>]*href="([^"]*\/video\/[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
      var lm;
      var cands = [];
      while ((lm = lr.exec(String(ap && ap.text || '')))) {
        var link = urlJoin(base + '/', decodeEntities(lm[1]));
        var label = decodeEntities(((/\btitle="([^"]+)"/.exec(lm[0]) || [])[1] || '') + ' ' + lm[2].replace(/<[^>]+>/g, ' '));
        var n = parseInt((/(\d+)\s*\.?\s*[Bb]ölüm/.exec(label) || /-(\d+)-bolum/.exec(link) || [])[1] || '0', 10);
        if (n) cands.push({ n: n, url: link });
      }
      for (var w = 0; w < want.length && !epUrl; w += 1) {
        var c = cands.filter(function (x) { return x.n === want[w]; })[0];
        if (c) epUrl = c.url;
      }
      if (!epUrl) continue;
      var er = await ctx.http.get(epUrl, { headers: hfcHeaders(hit.url) });
      var eh = String(er && er.text || '');
      var nonce = (/sourcesNonce\\?":\\?"([^"\\]+)/.exec(eh) || [])[1];
      var animeId = (/\\?"animeId\\?":\s*(\d+)/.exec(eh) || [])[1];
      var number = (/\\?"number\\?":\s*(\d+)/.exec(eh) || [])[1] || (/-(\d+)-bolum/.exec(epUrl) || [])[1];
      var out = [];
      var hdr = { 'User-Agent': DEFAULT_UA, Referer: base + '/' };
      var mirrors = [];
      if (nonce && animeId && number) {
        var dj = jsonOr((await ctx.http.get(base + '/api/video/episode-data/' + animeId + '?episode=' + number + '&n=' + encodeURIComponent(nonce), { headers: { 'User-Agent': DEFAULT_UA, Referer: epUrl, Accept: 'application/json' } }) || {}).text, null);
        var act = dj && dj.activeEpisode;
        (act && act.videoSources || []).forEach(function (v) {
          var u = typeof v === 'string' ? v : (v && (v.url || v.src || v.file));
          if (u) mirrors.push({ url: urlJoin(base + '/', u), name: (v && v.name) || 'Kaynak' });
        });
        (act && act.mirrors || []).forEach(function (m) { if (m && m.embedUrl) mirrors.push({ url: urlJoin(base + '/', m.embedUrl), name: m.name || m.label || 'Ayna' }); });
      }
      pageEmbeds(eh, epUrl).forEach(function (u) { mirrors.push({ url: u, name: '' }); });
      var seen = {};
      mirrors = mirrors.filter(function (m) { if (seen[m.url]) return false; seen[m.url] = 1; return true; });
      for (var i = 0; i < mirrors.length && i < 6; i += 1) {
        var mu = mirrors[i].url;
        if (/\.m3u8(\?|$)/i.test(mu)) { out = out.concat(await hlsStream(ctx, mu, hdr, { site: 'TRanimaci', audio: 'Türkçe Altyazılı' })); continue; }
        if (/\.mp4(\?|$)/i.test(mu)) { out.push(fileStream(mu, hdr, { site: 'TRanimaci', audio: 'Türkçe Altyazılı' })); continue; }
        if (mu.indexOf(api) === 0) {
          var pr = await ctx.http.get(mu, { headers: hfcHeaders(base + '/') });
          var ph = String(pr && pr.text || '');
          var arr = jsonOr((/video_source\s*=\s*`(\[[\s\S]*?\])`/.exec(ph) || [])[1], null) || jsonOr(String((/const\s+sources\s*=\s*(\[[\s\S]*?\])\s*;/.exec(ph) || [])[1] || '').replace(/([{,]\s*)(\w+)\s*:/g, '$1"$2":').replace(/'/g, '"'), null) || [];
          (Array.isArray(arr) ? arr : []).forEach(function (s) {
            if (!s || !s.src) return;
            var su = /^https?:/.test(s.src) ? s.src : api + s.src;
            out.push(buildStream({ site: 'TRanimaci', url: su, quality: (parseInt(s.size, 10) || 720) + 'p', audio: 'Türkçe Altyazılı', headers: { 'User-Agent': DEFAULT_UA, Referer: api + '/' }, kind: /\.m3u8/.test(su) ? 'hls' : 'mp4' }));
          });
          continue;
        }
        out = out.concat(await resolveEmbed(ctx, mu, { site: 'TRanimaci', referer: base + '/', audio: 'Türkçe Altyazılı' }));
      }
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(tranimaci);

// ===== Parti 17: DiziPal Orjinal, DiziAsya, 4KFilmİzlesene + YabanciDizi ajax oynatıcıları (derlenmiş eklentilerden) =====

// ---- vidstack (uns.bio / 4meplayer / p2pplay / rpmplay): #id → /api/v1/video?id= → hex AES-CBC ("kiemtienmua911ca") → source / cfNative ----
async function trVidstack(ctx, url, site, audio) {
  var hash = String(url).split('#').pop().split('/').pop().split('?')[0];
  var origin = urlOrigin(url);
  if (!hash || !origin) return [];
  var res = await ctx.http.get(origin + '/api/v1/video?id=' + encodeURIComponent(hash), { headers: { 'User-Agent': DEFAULT_UA, Referer: url } });
  var enc = String(res && res.text || '').trim();
  if (!/^[0-9a-f]+$/i.test(enc)) return [];
  var ivs = ['1234567890oiuytr', '0123456789abcdef'];
  for (var i = 0; i < ivs.length; i += 1) {
    var plain = '';
    try { plain = utf8Text(aesCbcDecrypt(strBytes('kiemtienmua911ca'), strBytes(ivs[i]), hexBytes(enc))); } catch (e) { plain = ''; }
    var src = /"(?:cfNative|source)"\s*:\s*"([^"]+)"/.exec(plain);
    if (!src) continue;
    var u = src[1].replace(/\\\//g, '/');
    if (u.slice(0, 2) === '//') u = 'https:' + u;
    else if (u.charAt(0) === '/') u = origin + u;
    var subs = [];
    var sec = /"subtitle"\s*:\s*\{([^}]*)\}/.exec(plain);
    if (sec) {
      var sre = /"([^"]+)"\s*:\s*"([^"]+)"/g;
      var sm;
      while ((sm = sre.exec(sec[1]))) {
        var p = sm[2].split('#')[0].replace(/\\\//g, '/');
        if (p) subs.push({ url: /^http/.test(p) ? p : origin + p, lang: subLangCode(sm[1]), label: sm[1] });
      }
    }
    return [buildStream({ site: site, url: u, quality: '1080p', audio: audio, headers: { 'User-Agent': DEFAULT_UA, Referer: url, Origin: origin }, kind: 'hls', subtitles: subs })];
  }
  return [];
}

// ---- dzyedge: sayfadaki var hash / var embedToken → POST /v1/stream/session → /v1/stream/<hash>/master.m3u8?st= ----
async function trDzyedge(ctx, url, referer, site, audio) {
  var page = await ctx.http.get(url, { headers: { 'User-Agent': DEFAULT_UA, Referer: referer } });
  var h = String(page && page.text || '');
  var hash = (/var\s+hash\s*=\s*"([^"]+)"/.exec(h) || [])[1];
  var token = (/var\s+embedToken\s*=\s*"([^"]+)"/.exec(h) || [])[1];
  if (!hash || !token) return [];
  var origin = urlOrigin(url);
  var sres = await ctx.http.post(origin + '/v1/stream/session', JSON.stringify({ videoHash: hash, embedToken: token }), { headers: { 'Content-Type': 'application/json', 'User-Agent': DEFAULT_UA, Referer: url, Origin: origin } });
  var st = (jsonOr(sres && sres.text, {}) || {}).sessionToken;
  if (!st) return [];
  return hlsStream(ctx, origin + '/v1/stream/' + hash + '/master.m3u8?st=' + encodeURIComponent(st), { 'User-Agent': DEFAULT_UA, Referer: url, Origin: origin }, { site: site, audio: audio });
}

// ---- DiziPal Orjinal: /?s= → /filmler/ | /diziler/ → /bolumler/<ad>-sSbE → iframe videoplays (?video=ID) → /api/videos/ID/token → playlist_url | master.m3u8?token= ----
async function dpoVideoPlays(ctx, iframe, pageUrl) {
  var id = (/video=(\d+)/.exec(iframe) || [])[1];
  var origin = urlOrigin(iframe);
  if (!id || !origin) return [];
  var tr = await ctx.http.get(origin + '/api/videos/' + id + '/token?embed_referrer=' + encodeURIComponent(pageUrl), { headers: { 'User-Agent': DEFAULT_UA, Referer: origin, Accept: 'application/json' } });
  var j = jsonOr(tr && tr.text, {}) || {};
  var u = String(j.playlist_url || '');
  if (!u && j.token) u = origin + '/api/videos/' + id + '/master.m3u8?token=' + encodeURIComponent(j.token);
  if (!u) return [];
  if (u.charAt(0) === '/') u = origin + u;
  return hlsStream(ctx, u, { 'User-Agent': DEFAULT_UA, Referer: origin + '/', Origin: origin }, { site: 'DiziPal Orjinal', audio: 'Türkçe' });
}

var dizipalorjinal = {
  id: 'dizipalorjinal',
  name: 'DiziPal Orjinal',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var d = req.details || {};
    var isTv = siteTv(req);
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'dizipalorjinal');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && q < 3 && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/?s=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var cards = [];
        var re = /<a\b[^>]*href="([^"]*\/(filmler|diziler)\/[^"#?]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        var m;
        while ((m = re.exec(String(sr && sr.text || '')))) {
          if ((m[2] === 'diziler') !== isTv) continue;
          var t = decodeEntities(stripTags((/<(?:h3|h4)[^>]*>([\s\S]*?)<\/(?:h3|h4)>/i.exec(m[3]) || [])[1] || (/<img\b[^>]*\balt="([^"]+)"/i.exec(m[3]) || [])[1] || m[3])).replace(/\s+izle$/i, '').trim();
          var u = urlJoin(base + '/', decodeEntities(m[1]));
          if (t && !cards.some(function (c) { return c.url === u; })) cards.push({ url: u, title: t, year: yearIn(m[3]) });
        }
        hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      var target = hit.url;
      if (isTv) {
        var sp = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
        var er = /href="([^"]*\/bolumler\/[^"]+)"/gi;
        var em;
        target = null;
        while ((em = er.exec(String(sp && sp.text || '')))) {
          var path = decodeEntities(em[1]).split('?')[0].replace(/\/+$/, '');
          var s = parseInt((/-s(\d+)b/.exec(path) || [])[1] || '0', 10);
          var e = parseInt((/b(\d+)$/.exec(path) || [])[1] || '0', 10);
          if (s === se && e === ep) { target = urlJoin(base + '/', path); break; }
        }
        if (!target) continue;
      }
      var pg = await ctx.http.get(target, { headers: hfcHeaders(hit.url) });
      var html = String(pg && pg.text || '');
      var frames = [];
      var fr = /<iframe\b[^>]*\bsrc="([^"]+)"/gi;
      var fm;
      while ((fm = fr.exec(html))) {
        var f = decodeEntities(fm[1]);
        if (f.slice(0, 2) === '//') f = 'https:' + f;
        if (/^https?:/.test(f) && frames.indexOf(f) === -1) frames.push(f);
      }
      frames.sort(function (a, c) { return (/videoplays/.test(c) ? 1 : 0) - (/videoplays/.test(a) ? 1 : 0); });
      var out = [];
      for (var i = 0; i < frames.length && i < 4; i += 1) {
        if (/[?&]video=\d+/.test(frames[i])) out = out.concat(await dpoVideoPlays(ctx, frames[i], target));
        else out = out.concat(await resolveEmbed(ctx, frames[i], { site: 'DiziPal Orjinal', referer: target, audio: 'Türkçe' }));
      }
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(dizipalorjinal);

// ---- DiziAsya (Asya dizi + film): api.diziasya.com/v2 instant-search → contents/<slug> → chapters/show (sezon/bölüm) → sources[{name,url}] ----
function dasSources(j) {
  var out = [];
  var push = function (arr) { (Array.isArray(arr) ? arr : []).forEach(function (s) { if (s && s.url) out.push({ name: s.name || 'Kaynak', url: String(s.url) }); }); };
  if (!j || typeof j !== 'object') return out;
  var ch = j.chapter || j.data || j;
  var cc = ch && (ch.chapterContent || ch.chapter_content);
  push(cc && cc.sources);
  var mc = j.movie_content || j.movieContent || (ch && (ch.movie_content || ch.movieContent));
  push(mc && mc.sources);
  push(j.sources);
  push(ch && ch.sources);
  return out;
}

async function dasResolve(ctx, src, site) {
  var u = src.url;
  if (u.slice(0, 2) === '//') u = 'https:' + u;
  var nm = String(src.name || '');
  if (/uns\.bio|4meplayer|p2pplay|rpmplay/i.test(u) || /Diziasya2|4Me|P2P|ABStr/i.test(nm)) return trVidstack(ctx, u, site, 'Türkçe Altyazılı');
  if (/dzyedge\.com/i.test(u)) return trDzyedge(ctx, u, 'https://diziasya.com/', site, 'Türkçe Altyazılı');
  if (/morencius/i.test(u)) {
    var mp = await ctx.http.get(u, { headers: { 'User-Agent': DEFAULT_UA, Referer: 'https://diziasya.com/' } });
    var mm = /https?:\/\/[^\s"']+\.m3u8[^\s"']*/.exec(String(mp && mp.text || ''));
    return mm ? hlsStream(ctx, mm[0], { 'User-Agent': DEFAULT_UA, Referer: u }, { site: site, audio: 'Türkçe Altyazılı' }) : [];
  }
  if (/\.m3u8(\?|$)/i.test(u)) return hlsStream(ctx, u, { 'User-Agent': DEFAULT_UA, Referer: 'https://diziasya.com/' }, { site: site, audio: 'Türkçe Altyazılı' });
  return resolveEmbed(ctx, u, { site: site, referer: 'https://diziasya.com/', audio: 'Türkçe Altyazılı' });
}

var diziasya = {
  id: 'diziasya',
  name: 'DiziAsya',
  types: ['movie', 'tv'],

  async run(ctx, req) {
    var d = req.details || {};
    var isTv = siteTv(req);
    var se = parseInt(req.season, 10) || 1;
    var ep = parseInt(req.episode, 10) || 1;
    var base = siteBases(ctx, 'diziasya')[0];
    var api = (sourceList(ctx.config, 'diziasya', 'api')[0] || 'https://api.diziasya.com/v2').replace(/\/+$/, '');
    if (!base) return [];
    var hdr = { 'User-Agent': DEFAULT_UA, Accept: 'application/json', Referer: base + '/', Origin: base };
    var queries = queryVariants(d);
    var hit = null;
    for (var q = 0; q < queries.length && q < 3 && !hit; q += 1) {
      var sj = jsonOr((await ctx.http.get(api + '/contents/instant-search?q=' + encodeURIComponent(queries[q]), { headers: hdr }) || {}).text, null);
      var list = (sj && (Array.isArray(sj.data) ? sj.data : (sj.data && sj.data.data))) || (Array.isArray(sj) ? sj : []);
      var cards = (list || []).filter(function (c) { return c && c.slug && (String(c.type || '').toUpperCase() === 'MOVIE') === !isTv; }).map(function (c) {
        return { slug: c.slug, title: c.title, year: parseInt(c.publishYear || c.publish_year, 10) || null };
      });
      hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
    }
    if (!hit) return [];
    var sources = [];
    if (isTv) {
      var cj = jsonOr((await ctx.http.get(api + '/chapters/show?contentSlug=' + encodeURIComponent(hit.slug) + '&chapterNo=' + ep + '&seasonNo=' + se + '&contentType=SERIES', { headers: hdr }) || {}).text, null);
      sources = dasSources(cj);
    } else {
      var mj = jsonOr((await ctx.http.get(api + '/contents/' + encodeURIComponent(hit.slug), { headers: hdr }) || {}).text, null);
      sources = dasSources(mj);
      if (!sources.length) sources = dasSources(jsonOr((await ctx.http.get(api + '/chapters/show?contentSlug=' + encodeURIComponent(hit.slug) + '&chapterNo=1&seasonNo=1&contentType=MOVIE', { headers: hdr }) || {}).text, null));
    }
    if (!sources.length) {
      var wp = await ctx.http.get(base + (isTv ? '/dizi/' + hit.slug + '/sezon-' + se + '/bolum-' + ep : '/film/' + hit.slug), { headers: hfcHeaders(base + '/') });
      var wt = String(wp && wp.text || '');
      var sre = /sources\\?"*:\s*(\[.*?\])\s*,\s*\\?"*(?:total|created|updated|position|server|host)/g;
      var sm;
      while ((sm = sre.exec(wt))) sources = sources.concat(dasSources({ sources: jsonOr(sm[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\'), []) }));
      pageEmbeds(wt, base + '/').forEach(function (u) { if (!/google|recaptcha/.test(u)) sources.push({ name: 'Iframe', url: u }); });
    }
    var seen = {};
    sources = sources.filter(function (s) { if (seen[s.url] || /video\.diziasya\.com/.test(s.url)) return false; seen[s.url] = 1; return true; });
    var out = [];
    for (var i = 0; i < sources.length && i < 8; i += 1) {
      try { out = out.concat(await dasResolve(ctx, sources[i], 'DiziAsya')); } catch (e) { /* sonraki kaynak */ }
    }
    return dedupeStreams(out);
  }
};

ADAPTERS.push(diziasya);

// ---- 4KFilmİzlesene (yalnız film): /?s= → div.film-box → film sayfası div.video-content iframe ----
var filmizlesene4k = {
  id: 'filmizlesene4k',
  name: '4KFilmİzlesene',
  types: ['movie'],

  async run(ctx, req) {
    if (siteTv(req)) return [];
    var d = req.details || {};
    var queries = queryVariants(d);
    var bases = siteBases(ctx, 'filmizlesene4k');
    for (var b = 0; b < bases.length; b += 1) {
      var base = bases[b];
      var hit = null;
      for (var q = 0; q < queries.length && q < 3 && !hit; q += 1) {
        var sr = await ctx.http.get(base + '/?s=' + encodeURIComponent(queries[q]), { headers: hfcHeaders(base + '/') });
        var parts = String(sr && sr.text || '').split(/<div[^>]*class="[^"]*\bfilm-box\b[^"]*"/i).slice(1);
        var cards = parts.map(function (p) {
          var href = (/<a\b[^>]*href="([^"]+)"/i.exec(p) || [])[1];
          var t = decodeEntities(stripTags((/<div[^>]*class="[^"]*\bname\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(p) || [])[1] || '')).trim();
          return href && t ? { url: urlJoin(base + '/', decodeEntities(href)), title: t.replace(/\s*\(\d{4}\)\s*$/, ''), year: yearIn(t) } : null;
        }).filter(Boolean);
        hit = pickNamed(cards, function (c) { return [c.title]; }, queries, 0.85);
      }
      if (!hit) continue;
      var pg = await ctx.http.get(hit.url, { headers: hfcHeaders(base + '/') });
      var html = String(pg && pg.text || '');
      var yr = yearIn((/itemprop=['"]dateCreated['"][^>]*>([^<]+)/.exec(html) || [])[1] || '');
      if (d.year && yr && Math.abs(yr - d.year) > 1) continue;
      var area = html.slice(Math.max(0, html.search(/video-content|class="container"/i)));
      var frames = pageEmbeds(area, hit.url).slice(0, 4);
      var out = await resolveEmbeds(ctx, frames, { site: '4KFilmİzlesene', referer: hit.url, audio: 'Türkçe' }, 4);
      out = dedupeStreams(out);
      if (out.length) return out;
    }
    return [];
  }
};

ADAPTERS.push(filmizlesene4k);

// ---- YabanciDizi ek yol: #series-tabs (data-eid/data-type) → POST /ajax/service langTab → div.item data-link → /api/moly|ruplay|drive(s)/ → iframe ----
async function ydAjaxResolve(ctx, pageUrl, html) {
  var base = ctx.base;
  var cookie = 'udys=' + (Date.now() - 50000);
  var tabs = [];
  var tr = /<a\b[^>]*data-eid="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  var tm;
  while ((tm = tr.exec(String(html || '')))) {
    var tag = tm[0];
    tabs.push({ eid: tm[1], lang: (/data-type="([^"]*)"/.exec(tag) || [])[1] || '', label: stripTags(tm[2]).trim() });
  }
  var out = [];
  for (var t = 0; t < tabs.length && t < 3; t += 1) {
    var ar = await ctx.http.postForm(base + '/ajax/service', { lang: tabs[t].lang, episode: tabs[t].eid, type: 'langTab' }, {
      headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/javascript, */*; q=0.01', Referer: pageUrl, Cookie: cookie, 'User-Agent': DEFAULT_UA }
    });
    var data = String((jsonOr(ar && ar.text, {}) || {}).data || '');
    var items = [];
    data.split(/class="[^"]*\bitem\b/).slice(1).forEach(function (chunk) {
      var lk = (/data-link="([^"]+)"/.exec(chunk) || [])[1];
      if (lk) items.push({ link: decodeEntities(lk), name: stripTags('<x ' + chunk).replace(/\s+/g, ' ').trim() });
    });
    for (var i = 0; i < items.length && i < 5; i += 1) {
      var it = items[i];
      var key = it.link.replace(/\//g, '_').replace(/\+/g, '-');
      var kind = /VidMoly/i.test(it.name) ? 'moly' : /Okru/i.test(it.name) ? 'ruplay' : /Mac/.test(it.name) ? 'drive' : '';
      if (!kind) continue;
      var apiUrl = kind === 'drive' ? base + '/api/drives/' + key + '?t=' + Math.floor(Date.now() / 1000) : base + '/api/' + kind + '/' + key;
      var hdr = { 'user-agent': DEFAULT_UA, Referer: base + '/', Cookie: cookie };
      var fr = await ctx.http.get(apiUrl, { headers: hdr });
      var ft = String(fr && fr.text || '');
      var src = (/<iframe\b[^>]*\bsrc="([^"]+)"/i.exec(ft) || [])[1];
      if (!src) continue;
      src = decodeEntities(src);
      if (src.slice(0, 2) === '//') src = 'https:' + src;
      src = urlJoin(base + '/', src);
      var audio = /dublaj/i.test(tabs[t].label + ' ' + tabs[t].lang) ? 'Türkçe Dublaj' : 'Türkçe Altyazılı';
      if (src.indexOf(base) === 0) {
        var sp = await ctx.http.get(src, { headers: hdr });
        var st = String(sp && sp.text || '');
        var ct = (/CryptoJS\.AES\.decrypt\("([^"]+)","([^"]+)"\)/.exec(st));
        if (ct) st = saltedAesDecrypt(base64Bytes(ct[1]), utf8Bytes(ct[2])) || st;
        var fm = /file:\s*['"]([^'"]+)['"]/.exec(st);
        if (fm) {
          var fu = fm[1].replace(/\\\//g, '/');
          if (/\.m3u8/i.test(fu)) out = out.concat(await hlsStream(ctx, fu, { 'User-Agent': DEFAULT_UA, Referer: src }, { site: 'YabanciDizi', audio: audio }));
          else out.push(fileStream(fu, { 'User-Agent': DEFAULT_UA, Referer: src }, { site: 'YabanciDizi', audio: audio }));
        }
        continue;
      }
      out = out.concat(await resolveEmbed(ctx, src, { site: 'YabanciDizi', referer: base + '/', audio: audio }));
    }
    if (out.length) break;
  }
  return dedupeStreams(out);
}

(function () {
  var orig = yabancidizi.resolve;
  yabancidizi.resolve = async function (ctx, pageUrl) {
    var first = await orig(ctx, pageUrl);
    if (first.length) return first;
    var page = await ctx.http.get(pageUrl, { headers: { Referer: ctx.base + '/', 'User-Agent': DEFAULT_UA } });
    if (!page || page.status >= 400) return [];
    return ydAjaxResolve(ctx, pageUrl, page.text);
  };
})();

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
    liderfilmizle: liderfilmizle,
    hdfilmdiziizle: hdfilmdiziizle,
    dizipod: dizipod,
    sinemaizle: sinemaizle,
    dizimanya: dizimanya,
    hdfilmizlelive: hdfilmizlelive,
    roketdizi: roketdizi,
    sinemacx: sinemacx,
    hintfilmizle: hintfilmizle,
    filmizyon: filmizyon,
    webteizle: webteizle,
    filmmakinesi: filmmakinesi,
    filmizletv: filmizletv,
    dizifilmnow: dizifilmnow,
    hdfilmizleyelim: hdfilmizleyelim,
    dizirex: dizirex,
    dizibox: dizibox,
    dizisol: dizisol,
    dizilla: dizilla,
    fullhdfilmizlesene: fullhdfilmizlesene,
    jetfilmizle: jetfilmizle,
    kultfilmler: kultfilmler,
    sezonlukdizi: sezonlukdizi,
    tvdiziler: tvdiziler,
    trt1: trt1,
    tv8: tv8,
    startv: startv,
    nowtv: nowtv,
    dmax: dmax,
    tv2: tv2,
    tlctr: tlctr,
    izle7: izle7,
    aniarsiv: aniarsiv,
    animecix: animecix,
    animeler: animeler,
    animetr: animetr,
    animexe: animexe,
    turkanime: turkanime,
    onepacetr: onepacetr,
    sonanime: sonanime,
    openanime: openanime,
    cizgimax: cizgimax,
    cizgisite: cizgisite,
    turkcecizgi: turkcecizgi,
    turkceanime: turkceanime,
    turkanimetv: turkanimetv,
    sinemetrik: sinemetrik,
    filmizlech: filmizlech,
    hdkore: hdkore,
    dramadizilerim: dramadizilerim,
    dramadunyam: dramadunyam,
    dramavakti: dramavakti,
    minidiziizle: minidiziizle,
    yerlidiziler: yerlidiziler,
    weboo: weboo,
    onlinedizi: onlinedizi,
    diziasia: diziasia,
    shortizle: shortizle,
    yesilcamtv: yesilcamtv,
    filmmirasim: filmmirasim,
    filmizlehell: filmizlehell,
    seicode: seicode,
    belgeselx: belgeselx,
    turkcedizi: turkcedizi,
    youtubedizifilm: youtubedizifilm,
    dizigecesi: dizigecesi,
    rectv: rectv,
    inattv: inattv,
    siyahfilmizle: siyahfilmizle,
    dizi75: dizi75,
    filmizlehub: filmizlehub,
    streamcore: streamcore,
    jpvid: jpvid,
    arc018: arc018,
    animom: animom,
    hdfilmus: hdfilmus,
    dizi78: dizi78,
    animeizle: animeizle,
    sinewix: sinewix,
    film666: film666,
    superfilmizle: superfilmizle,
    tavsiyefilmizle: tavsiyefilmizle,
    sinematv: sinematv,
    diziwatch: diziwatch,
    cizgivedizi: cizgivedizi,
    superfilmgeldi: superfilmgeldi,
    ugurfilm: ugurfilm,
    anizium: anizium,
    animeprax: animeprax,
    dizipalhub: dizipalhub,
    asyalog: asyalog,
    cizgidizinet: cizgidizinet,
    wfilmizle: wfilmizle,
    tranimaci: tranimaci,
    dizipalorjinal: dizipalorjinal,
    diziasya: diziasya,
    filmizlesene4k: filmizlesene4k,
    parseEmbedPage: parseEmbedPage,
    resolveEmbed: resolveEmbed,
    vidrameFind: vidrameFind,
    vidmoxyFind: vidmoxyFind,
    bePlayerFind: bePlayerFind,
    npSign: npSign,
    unpackAny: unpackAny,
    cookieHeader: cookieHeader,
    beStreamUrl: beStreamUrl,
    kripto: { md5: md5, sha256Words: sha256Words, sha512: sha512, hmacSha512: hmacSha512, pbkdf2Sha512: pbkdf2Sha512, aesCbcDecrypt: aesCbcDecrypt, evpDecrypt: evpDecrypt },
    queryVariants: queryVariants
  }
};
