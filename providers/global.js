'use strict';

// Nuvio "Global Kaynaklar" sağlayıcısı: Türkçe dışı (İngilizce/çok dilli)
// film ve dizi kaynakları + altyazı zenginleştirme.
//
// Türkçe sağlayıcıdan (providers/turkce.js) bağımsızdır: Nuvio her sağlayıcı
// dosyasını ayrı bir QuickJS kabuğunda çalıştırır, dosyalar birbirini
// `require` edemez. Bu yüzden HTTP/TMDB yardımcıları burada da bulunur.
//
// QuickJS kısıtları (turkce.js ile aynı): URL sınıfı yok, `?.`/`??` yok,
// yalnız fetch + Promise + atob/btoa.

// ---- başlık eşleştirme ----

function normalizeTitle(s) {
  if (!s) return '';
  var TR = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u', 'é': 'e', 'è': 'e', 'á': 'a', 'à': 'a', 'ñ': 'n' };
  var v = String(s)
    .replace(/İ/g, 'i')
    .toLowerCase()
    .replace(/[çğıöşüâîûéèáàñ]/g, function (ch) { return TR[ch] || ch; })
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ');
  return v.trim().replace(/\s+/g, ' ');
}

function tokens(s) {
  var n = normalizeTitle(s);
  return n ? n.split(' ') : [];
}

// 0..1 benzerlik; yıl farkı ≥2 ise ağır ceza (turkce.js ile aynı kural).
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
  var allIn = true;
  setA.forEach(function (t) { if (!setB.has(t)) allIn = false; });
  if (allIn) sim = Math.max(sim, 0.9);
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

// ---- akış nesnesi ----

var ADAPTERS = [];

function buildStream(opts) {
  opts = opts || {};
  var parts = [];
  if (opts.quality) parts.push(opts.quality);
  if (opts.audio) parts.push(opts.audio);
  if (opts.note) parts.push(opts.note);
  return {
    name: opts.site || 'Global',
    title: parts.join(' · ') || 'Stream',
    url: opts.url,
    quality: opts.quality || '',
    audio: opts.audio || '',
    audioLanguage: opts.audioLanguage || '',
    audioTracks: Array.isArray(opts.audioTracks) ? opts.audioTracks : [],
    dynamicRange: opts.dynamicRange || '',
    type: opts.kind || 'hls',
    headers: opts.headers || {},
    subtitles: opts.subtitles || [],
    provider: opts.site || 'Global',
    language: opts.language || 'en'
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

// ---- URL yardımcıları (QuickJS'te URL sınıfı yok) ----

function urlParts(url) {
  var m = /^([a-z][a-z0-9+.-]*:)?\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i.exec(String(url || '').trim());
  if (!m || !m[2]) return null;
  var protokol = (m[1] || 'https:').toLowerCase();
  return {
    protocol: protokol,
    host: m[2],
    hostname: m[2].replace(/:\d+$/, ''),
    pathname: m[3] || '/',
    search: m[4] || '',
    origin: protokol + '//' + m[2]
  };
}

function urlOrigin(url) {
  var p = urlParts(url);
  return p ? p.origin : '';
}

function dirUrl(url) {
  var clean = String(url || '').replace(/[?#].*$/, '');
  var i = clean.lastIndexOf('/');
  return i > -1 ? clean.slice(0, i + 1) : clean + '/';
}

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

function addQuery(url, params) {
  var parts = [];
  Object.keys(params).forEach(function (k) {
    if (params[k] === undefined || params[k] === null || params[k] === '') return;
    parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k]));
  });
  if (!parts.length) return url;
  return url + (url.indexOf('?') === -1 ? '?' : '&') + parts.join('&');
}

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

// ---- HLS yardımcıları ----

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

var LANG_NAMES = {
  en: 'EN', eng: 'EN', it: 'IT', ita: 'IT', tr: 'TR', tur: 'TR', es: 'ES', spa: 'ES',
  fr: 'FR', fre: 'FR', fra: 'FR', de: 'DE', ger: 'DE', deu: 'DE', ja: 'JA', jpn: 'JA',
  hi: 'HI', hin: 'HI', ru: 'RU', rus: 'RU', pt: 'PT', por: 'PT', ko: 'KO', kor: 'KO'
};

function langLabel(code) {
  var c = String(code || '').toLowerCase().split(/[-_]/)[0];
  return LANG_NAMES[c] || c.toUpperCase();
}

// Ses dillerini "EN + IT Audio" biçiminde döndürür.
function hlsAudio(text) {
  var out = [];
  var re = /#EXT-X-MEDIA:[^\r\n]*TYPE=AUDIO[^\r\n]*/g;
  var m;
  while ((m = re.exec(String(text || '')))) {
    var lang = /LANGUAGE="([^"]+)"/.exec(m[0]);
    if (!lang) continue;
    var l = langLabel(lang[1]);
    if (out.indexOf(l) === -1) out.push(l);
  }
  // İngilizce önce.
  out.sort(function (a, b) { return (a === 'EN' ? -1 : 0) - (b === 'EN' ? -1 : 0); });
  return out.length ? out.join(' + ') + ' Audio' : '';
}

// ---- HTTP ----

var DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function looksBlocked(text) {
  if (!text) return false;
  return /Just a moment|cf-browser|challenges\.cloudflare|Attention Required|Enable JavaScript and cookies/i
    .test(String(text).slice(0, 4000));
}

// fetch sarmalayıcı: zaman aşımı, varsayılan başlıklar, düzgün hata.
async function request(url, opts) {
  opts = opts || {};
  var timeoutMs = opts.timeoutMs || 20000;
  var headers = Object.assign({
    'User-Agent': DEFAULT_UA,
    'Accept-Language': 'en-US,en;q=0.9'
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
    var init = { method: opts.method || 'GET', headers: headers, redirect: opts.redirect };
    if (controller) init.signal = controller.signal;
    if (opts.body) init.body = opts.body;
    var res = await fetch(url, init);
    if (timedOut) throw new Error('zaman aşımı');
    var text = await res.text();
    var basliklar = {};
    ['set-cookie', 'location', 'content-type', 'hx-redirect', 'refresh', 'x-user'].forEach(function (ad) {
      try {
        if (res.headers && typeof res.headers.get === 'function') basliklar[ad] = res.headers.get(ad) || '';
      } catch (e) { basliklar[ad] = ''; }
    });
    return {
      status: res.status, text: text, finalUrl: res.url || url,
      setCookie: basliklar['set-cookie'] || '', location: basliklar.location || '',
      headers: basliklar
    };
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
  }, opts.headers || {});
  return request(url, { method: 'POST', body: formEncode(fields), headers: headers, timeoutMs: opts.timeoutMs, redirect: opts.redirect });
}

async function getJson(url, opts) {
  var res = await httpGet(url, opts);
  if (res.status >= 400) throw new Error('HTTP ' + res.status);
  return JSON.parse(res.text);
}

// ---- başlık / IMDb çözümü (TMDB + Wikidata yedeği) ----

var WIKIDATA_UA = 'NuvioGlobalKaynaklar/0.1 (kisisel Nuvio eklentisi; TMDB kimligi ile baslik cozumleme)';

function tmdbKey(ctx) {
  if (typeof TMDB_API_KEY !== 'undefined' && TMDB_API_KEY) return String(TMDB_API_KEY);
  return (ctx && ctx.config && ctx.config.tmdbApiKey) || '';
}

function yearOf(dateStr) {
  var y = parseInt(String(dateStr || '').slice(0, 4), 10);
  return isNaN(y) ? null : y;
}

// v3 (?api_key=) ve v4 (Bearer) anahtar biçimleri denenir.
async function tmdbRequest(ctx, tmdbId, kind, key) {
  var temel = 'https://api.themoviedb.org/3/' + kind + '/' + encodeURIComponent(tmdbId) +
    '?language=en-US&append_to_response=external_ids';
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
    } catch (e) {
      console.log('[global] TMDB isteği başarısız: ' + (e && e.message ? e.message : e));
    }
  }
  return null;
}

// Anahtarsız yedek: Wikidata (İngilizce etiket, yıl, IMDb).
async function wikidataDetails(ctx, tmdbId, isTv) {
  var kimlik = String(tmdbId == null ? '' : tmdbId).replace(/[^0-9]/g, '');
  if (!kimlik) return null;
  var ozellik = isTv ? 'P4983' : 'P4947';
  var doldurulmus = kimlik.length >= 4 ? kimlik : ('0000' + kimlik).slice(-4);
  var sorgu = 'SELECT ?enLabel ?yil ?imdb WHERE {' +
    'VALUES ?id { "' + kimlik + '" "' + doldurulmus + '" } ' +
    '?item wdt:' + ozellik + ' ?id . ' +
    'OPTIONAL { ?item rdfs:label ?enLabel FILTER (LANG(?enLabel) = "en") } ' +
    'OPTIONAL { ?item wdt:P577 ?yil } ' +
    'OPTIONAL { ?item wdt:P345 ?imdb } } LIMIT 20';
  var url = 'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(sorgu);
  for (var deneme = 0; deneme < 2; deneme += 1) {
    try {
      var data = await ctx.http.getJson(url, {
        headers: { 'Accept': 'application/sparql-results+json, application/json', 'User-Agent': WIKIDATA_UA }
      });
      var satirlar = data && data.results && data.results.bindings ? data.results.bindings : [];
      var out = { title: '', year: null, imdbId: null };
      satirlar.forEach(function (s) {
        if (!out.title && s.enLabel) out.title = s.enLabel.value;
        if (!out.year && s.yil) out.year = yearOf(s.yil.value);
        if (!out.imdbId && s.imdb) out.imdbId = s.imdb.value;
      });
      if (out.title) return { title: out.title, originalTitle: out.title, year: out.year, imdbId: out.imdbId };
      return null;
    } catch (e) {
      console.log('[global] Wikidata denemesi başarısız: ' + (e && e.message ? e.message : e));
    }
  }
  return null;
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
  var data = await tmdbRequest(ctx, tmdbId, isTv ? 'tv' : 'movie', tmdbKey(ctx));
  if (data) {
    return {
      title: isTv ? data.name : data.title,
      originalTitle: isTv ? data.original_name : data.original_title,
      year: yearOf(isTv ? data.first_air_date : data.release_date),
      imdbId: (data.external_ids && data.external_ids.imdb_id) || data.imdb_id || null,
      genreIds: Array.isArray(data.genres) ? data.genres.map(function (g) { return g && g.id; }) : undefined,
      originalLanguage: data.original_language || null
    };
  }
  var wd = await wikidataDetails(ctx, tmdbId, isTv);
  if (wd) return wd;
  var fallback = await vadiWikidataEntityDetails(ctx, tmdbId, isTv, false);
  if (fallback) return fallback;
  console.log('[global] başlık çözülemedi (id=' + tmdbId + ')');
  return null;
}

// ---- yapılandırma ----

var CONFIG_URL = '';

var DEFAULT_CONFIG = {
  version: 1,
  tmdbApiKey: '',
  // Altyazı zenginleştirmede istenen diller (ISO 639-2), öncelik sırasıyla.
  subtitleLanguages: ['tur', 'eng'],
  subtitlesPerLanguage: 3,
  sources: {
    vixsrc: { enabled: true, priority: 1, domains: ['https://vixsrc.to'] },
    archive: { enabled: true, priority: 2, domains: ['https://archive.org'] },
    hdhub4u: { enabled: true, priority: 3, search: ['https://search.pingora.fyi'], domains: ['https://new17.hdhub4u.cl'] },
    fourkhdhub: { enabled: true, priority: 4, domains: ['https://4khdhub.one'] },
    moviesdrive: { enabled: true, priority: 5, domains: ['https://new6.moviesdrive.cyou'] },
    vegamovies: { enabled: true, priority: 6, domains: ['https://vegamoviez.cv'] },
    moviesmod: { enabled: true, priority: 7, domains: ['https://moviesmod.meme'] },
    uhdmovies: { enabled: true, priority: 8, domains: ['https://uhdmovies.us.org'] },
    multimovies: { enabled: true, priority: 9, domains: ['https://m1.multimovies.courses'] },
    hdplay4u: { enabled: true, priority: 10, domains: ['https://hdplay4u.tv'] },
    desiflix: { enabled: true, priority: 11, domains: ['https://manifest.desitvhub.eu.org'] },
    einthusan: { enabled: true, priority: 12, cdn: ['https://cdn1.einthusan.io', 'https://cdn2.einthusan.io'], domains: ['https://einthusan.asaddon.com'] },
    kmmovies: { enabled: true, priority: 13, domains: ['https://kmmovies.casa', 'https://kmmovies.com', 'https://zm1.kmmovies.bond'] },
    fourkhdclub: { enabled: true, priority: 14, domains: ['https://4k-hd.club'] },
    toonstream: { enabled: true, priority: 15, player: ['https://tooniboy.xyz'], domains: ['https://toonstream.us'] },
    puretoons: { enabled: true, priority: 16, domains: ['https://puretoons.net'] },
    animesalt: { enabled: true, priority: 17, domains: ['https://animesalt.cx'] },
    ls2allanimes: { enabled: true, priority: 18, domains: ['https://ls2allanimesource-ls2allanimes-api.hf.space'] },
    topcartoons: { enabled: true, priority: 19, domains: ['https://www.topcartoons.tv'] },
    castle: { enabled: true, priority: 20, domains: ['https://api.hlowb.com'] },
    moviebox: { enabled: true, priority: 21, token: ['https://apig.inmoviebox.com'], domains: ['https://api3.aoneroom.com', 'https://api6.aoneroom.com', 'https://api5.aoneroom.com', 'https://api4.aoneroom.com'] },
    dahmermovies: { enabled: true, priority: 22, domains: ['https://st.111477.xyz'] },
    vidfast: { enabled: true, priority: 23, decrypt: ['https://enc-dec.app/api'], domains: ['https://vidfast.vc'] },
    vidcore: { enabled: true, priority: 24, decrypt: ['https://enc-dec.app/api'], domains: ['https://vidcore.io'] },
    vidup: { enabled: true, priority: 25, decrypt: ['https://enc-dec.app/api'], domains: ['https://vidup.to'] },
    hexa: { enabled: true, priority: 26, decrypt: ['https://enc-dec.app/api'], domains: ['https://theemoviedb.hexa.su'] },
    xpass: { enabled: true, priority: 27, domains: ['https://play.xpass.top'] },
    velarium: { enabled: true, priority: 28, domains: ['https://velarium.cc'] },
    bingebang: { enabled: true, priority: 29, domains: ['https://bingebang.cc'] },
    cinecat: { enabled: true, priority: 30, domains: ['https://cinecat.eu'] },
    movies2watch: { enabled: true, priority: 31, domains: ['https://movies2watch.watch'] },
    flixnetwork: { enabled: true, priority: 32, domains: ['https://flixnetwork.is'] },
    vidcloud: { enabled: true, priority: 33, regions: ['miami', 'boise', 'seattle', 'atlanta', 'phoenix', 'portland', 'dallas'], domains: ['https://api.wecollege.net', 'https://api.speedracelight.com'] },
    netmirror: { enabled: true, priority: 34, domains: ['https://tv.imgcdn.kim/newtv/'] },
    vidrock: { enabled: true, priority: 35, domains: ['https://vidrock.net'] },
    vidlink: { enabled: true, priority: 36, decrypt: ['https://enc-dec.app/api'], domains: ['https://vidlink.pro'] },
    w2mtv: { enabled: true, priority: 37, domains: ['https://movies2watch.tv'] },
    goojara: { enabled: true, priority: 38, player: ['https://web.wootly.ch'], domains: ['https://ww1.goojara.to'] },
    hdrezka: { enabled: true, priority: 39, domains: ['https://rezka.ag'] },
    playimdb: { enabled: true, priority: 40, domains: ['https://streamdata.vaplayer.ru'] },
    kurage: { enabled: true, priority: 41, domains: ['https://kurage.live'] },
    reanime: { enabled: true, priority: 42, player: ['https://flixcloud.cc'], domains: ['https://reanime.to', 'https://reanime.cz', 'https://reanime.wtf'] },
    anizone: { enabled: true, priority: 43, player: ['https://seiryuu.vid-cdn.xyz'], domains: ['https://anizone.to'] },
    animeworld: { enabled: true, priority: 44, domains: ['https://watchanimeworld.one'] },
    anikoto: { enabled: true, priority: 45, domains: ['https://anikoto.net'] },
    anikage: { enabled: true, priority: 46, player: ['https://og.bakayaro.live'], domains: ['https://anikage.cc'] },
    vidbolt: { enabled: true, priority: 47, domains: ['https://vidbolt.xyz'] },
    cinezo: { enabled: true, priority: 48, player: ['https://player.cinezo.live'], domains: ['https://punkflix.net'] },
    vidspark: { enabled: true, priority: 49, key: 'f3b72e73c80c9a996574379798703796a1936efa3516a7105cb0e43048b46b5a', domains: ['https://cdn.vidspark.to'] },
    framextv: { enabled: true, priority: 50, player: ['https://framextv.cc'], domains: ['https://api.framextv.cc'] },
    thugtv: { enabled: true, priority: 51, player: ['https://thugtv.online'], domains: ['https://api.thugtv.online/api', 'https://thuktv-1.onrender.com/api', 'https://thuktv-pmce.onrender.com/api', 'https://thuktv-cuqn.onrender.com/api'] },
    vidrift: { enabled: true, priority: 52, player: ['https://vidrift.net'], domains: ['https://embed.vidrift.net'] },
    netmirrors: { enabled: true, priority: 53, player: ['https://videodownloader.site'], domains: ['https://net78.cc', 'https://net79.cc', 'https://netmirrors.vip'] },
    onetwothree: { enabled: true, priority: 54, player: ['https://h5-api.aoneroom.com'], domains: ['https://123moviesfree.club'] },
    movix: { enabled: true, priority: 55, domains: ['https://api.movix.cash'] },
    fzmovies: { enabled: true, priority: 56, domains: ['https://fzmovies.live'] },
    fztvseries: { enabled: true, priority: 57, domains: ['https://tvseries.in'] },
    waploaded: { enabled: true, priority: 58, tvDomains: ['https://shows.waploaded.com'], domains: ['https://films.waploaded.com'] },
    purstream: { enabled: true, priority: 59, player: ['https://purstream.club'], domains: ['https://api.purstream.club/api/v1'] },
    rarefilmm: { enabled: true, priority: 60, player: ['https://ok.ru'], domains: ['https://rarefilmm.com'] },
    lmscript: { enabled: true, priority: 61, domains: ['https://lmscript.xyz'] },
    zenkaii: { enabled: true, priority: 62, player: ['https://flixcloud.cc'], domains: ['https://zenkaii.pages.dev'] },
    documentaryarea: { enabled: true, priority: 63, domains: ['https://www.documentaryarea.com'] },
    animeav1: { enabled: true, priority: 64, domains: ['https://animeav1.com'] },
    animeytx: { enabled: true, priority: 65, domains: ['https://animeyt.cc'] },
    opensubtitles: { enabled: true, priority: 100, domains: ['https://opensubtitles-v3.strem.io'] }
  }
};

function cloneConfig(c) {
  return JSON.parse(JSON.stringify(c));
}

function mergeConfig(base, remote) {
  var out = cloneConfig(base);
  if (!remote) return out;
  ['tmdbApiKey', 'version', 'subtitleLanguages', 'subtitlesPerLanguage'].forEach(function (k) {
    if (remote[k]) out[k] = remote[k];
  });
  var sources = remote.sources || {};
  Object.keys(sources).forEach(function (id) {
    out.sources[id] = Object.assign({}, out.sources[id] || {}, sources[id]);
  });
  return out;
}

async function loadConfig(ctx) {
  if (ctx._config) return ctx._config;
  var cfg = cloneConfig(DEFAULT_CONFIG);
  var url = ctx.configUrl || CONFIG_URL;
  if (url && typeof ctx.fetchText === 'function') {
    try {
      cfg = mergeConfig(DEFAULT_CONFIG, JSON.parse(await ctx.fetchText(url)));
    } catch (e) {
      console.log('[global] config alınamadı, gömülü varsayılan: ' + (e && e.message ? e.message : e));
    }
  }
  ctx._config = cfg;
  return cfg;
}

function candidates(config, sourceId) {
  var src = config && config.sources ? config.sources[sourceId] : null;
  if (!src || !src.enabled) return [];
  return (src.domains || []).slice();
}

// ---- toplama ----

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

// ---- vixsrc (TMDB kimliğiyle, film + dizi) ----

// Zincir: /api/movie/<tmdb> | /api/tv/<tmdb>/<s>/<e> → {src:"/embed/<id>?token…"}
// → gömme sayfası: `window.streams` (sunucular) + `window.masterPlaylist`
// (token, expires) + `window.canPlayFHD` → /playlist/<id>?cf=…&token&expires
// &lang=en (FHD izni varsa &h=1; yoksa h=1 → 403). Master Referer'sız da 200;
// segmentler standart HLS AES-128 (anahtar manifestte, oynatıcı çözer).
function vixParseEmbed(html) {
  var text = String(html || '');
  var at = text.indexOf('window.masterPlaylist');
  if (at === -1) return null;
  // `params: {…}` iç içe olduğu için blok, sonraki `window.` atamasına dek alınır.
  var next = text.indexOf('window.', at + 21);
  var block = text.slice(at, next === -1 ? at + 1500 : next);
  var token = /['"]token['"]\s*:\s*['"]([^'"]+)['"]/.exec(block);
  var expires = /['"]expires['"]\s*:\s*['"]([^'"]+)['"]/.exec(block);
  var url = /\burl\s*:\s*['"]([^'"]+)['"]/.exec(block);
  if (!token || !expires || !url) return null;
  var servers = [];
  var sm = /window\.streams\s*=\s*(\[[\s\S]*?\]);/.exec(text);
  if (sm) {
    try {
      servers = JSON.parse(sm[1]).map(function (s) {
        return { name: s.name, url: String(s.url).replace(/\\\//g, '/') };
      });
    } catch (e) { servers = []; }
  }
  if (!servers.length) servers = [{ name: 'Server', url: url[1].replace(/\\\//g, '/') }];
  var fhd = /window\.canPlayFHD\s*=\s*true/.test(text);
  return { token: token[1], expires: expires[1], servers: servers, fhd: fhd };
}

function vixPlaylistUrl(serverUrl, info) {
  return addQuery(serverUrl, {
    token: info.token,
    expires: info.expires,
    h: info.fhd ? '1' : '',
    lang: 'en'
  });
}

async function vixResolve(ctx, base, apiPath) {
  var headers = { 'User-Agent': DEFAULT_UA, 'Referer': base + '/' };
  var api = await ctx.http.get(base + apiPath, { headers: headers });
  if (!api || api.status >= 400) return [];
  var data;
  try { data = JSON.parse(api.text); } catch (e) { return []; }
  if (!data || !data.src) return [];
  var embed = await ctx.http.get(urlJoin(base + '/', String(data.src).replace(/\\\//g, '/')), { headers: headers });
  if (!embed || embed.status >= 400 || looksBlocked(embed.text)) return [];
  var info = vixParseEmbed(embed.text);
  if (!info) return [];

  for (var i = 0; i < info.servers.length; i += 1) {
    var url = vixPlaylistUrl(info.servers[i].url, info);
    try {
      var master = await ctx.http.get(url, { headers: headers });
      if (!master || master.status >= 400 || !/#EXTM3U/.test(master.text)) continue;
      return [buildStream({
        site: 'VixSrc',
        url: url,
        quality: hlsQuality(master.text) || '720p',
        audio: hlsAudio(master.text),
        note: info.servers[i].name,
        headers: headers,
        kind: 'hls'
      })];
    } catch (e) {
      console.log('[global] vixsrc ' + info.servers[i].name + ': ' + (e && e.message ? e.message : e));
    }
  }
  return [];
}

var vixsrc = {
  id: 'vixsrc',
  name: 'VixSrc',
  types: ['movie', 'tv'],
  parseEmbed: vixParseEmbed,
  playlistUrl: vixPlaylistUrl,
  resolve: vixResolve,

  async run(ctx, req) {
    var bases = candidates(ctx.config, 'vixsrc');
    var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
    var path = isTv
      ? '/api/tv/' + req.tmdbId + '/' + req.season + '/' + req.episode
      : '/api/movie/' + req.tmdbId;
    for (var b = 0; b < bases.length; b += 1) {
      var streams = await vixResolve(ctx, bases[b], path);
      if (streams.length) return streams;
    }
    return [];
  }
};

ADAPTERS.push(vixsrc);

// ---- Internet Archive (kamu malı uzun metrajlar, yasal) ----

// Arama: advancedsearch.php (JSON) — yalnız `feature_films` koleksiyonu (IA'nın
// küratörlü uzun metraj koleksiyonu; kullanıcıların rastgele yüklediği
// telifli içerik dışarıda kalır), `mediatype:movies`, yıl ±1.
// Dosyalar: /metadata/<kimlik> → files[] (height alanıyla) →
// /download/<kimlik>/<dosya> (archive.org dnXXX sunucusuna yönlendirir).
var IA_BASE = 'https://archive.org';

function iaQuote(s) {
  return String(s || '').replace(/["\\():[\]{}^~*?!+\-]/g, ' ').replace(/\s+/g, ' ').trim();
}

async function iaSearch(ctx, title, year) {
  var base = (candidates(ctx.config, 'archive')[0]) || IA_BASE;
  var q = 'title:("' + iaQuote(title) + '") AND mediatype:movies AND collection:(feature_films)';
  // Birçok kamu malı kayıtta `year` boş; onlar da kabul edilir, puanlama eler.
  if (year) q += ' AND (year:[' + (Number(year) - 1) + ' TO ' + (Number(year) + 1) + '] OR (*:* -year:[* TO *]))';
  var url = base + '/advancedsearch.php?q=' + encodeURIComponent(q) +
    '&fl[]=identifier&fl[]=title&fl[]=year&fl[]=downloads&sort[]=downloads+desc&rows=10&output=json';
  var data;
  try { data = await ctx.http.getJson(url); } catch (e) { return []; }
  var docs = (data && data.response && data.response.docs) || [];
  return docs.map(function (d) {
    var name = String(d.title || '');
    var y = parseInt(String(d.year || '').slice(0, 4), 10);
    // Yıl alanı boşsa başlıktaki yıl ("Nosferatu (1922)") kullanılır.
    if (isNaN(y)) {
      var ty = /\b(18|19|20)\d\d\b/.exec(name);
      y = ty ? parseInt(ty[0], 10) : NaN;
    }
    var score = titleScore(title, year, name, isNaN(y) ? null : y);
    // Yıl hiç bilinmiyorsa "Double Feature … Charade & …" gibi derlemeler
    // içerme kuralıyla geçmesin: yalnız birebir başlık kabul edilir.
    if (isNaN(y) && year && normalizeTitle(name) !== normalizeTitle(title)) score = 0;
    return {
      identifier: d.identifier,
      title: name,
      year: isNaN(y) ? null : y,
      downloads: d.downloads || 0,
      score: score
    };
  }).filter(function (d) { return d.identifier && d.score >= 0.5; })
    .sort(function (a, b) { return (b.score - a.score) || (b.downloads - a.downloads); });
}

function iaFileUrl(identifier, name) {
  return IA_BASE + '/download/' + encodeURIComponent(identifier) + '/' +
    String(name).split('/').map(encodeURIComponent).join('/');
}

// Uzantı başına en yüksek çözünürlüklü dosya: MKV (çoğunlukla özgün) ve MP4.
// Ogg atlanır; 512Kb türevi yalnız başka oynatılabilir dosya yoksa kullanılır.
// Çok parçalı kayıtlar (`-1of5`) tek akış olarak sunulamaz → boş.
function iaPickFiles(meta, identifier) {
  var files = (meta && meta.files) || [];
  if (files.some(function (f) { return /\d+of\d+/i.test(String(f.name || '')); })) return [];
  var best = {};
  var low = null;
  files.forEach(function (f) {
    var name = String(f.name || '');
    var ext = (/\.(mp4|m4v|mkv)$/i.exec(name) || [])[1];
    if (!ext || /ogg/i.test(f.format || '')) return;
    var h = parseInt(f.height, 10) || 0;
    if (/512kb/i.test(name + ' ' + (f.format || ''))) {
      if (!low || h > low.h) low = { name: name, h: h };
      return;
    }
    ext = ext.toLowerCase() === 'mkv' ? 'mkv' : 'mp4';
    if (!best[ext] || h > best[ext].h) best[ext] = { name: name, h: h };
  });
  if (!Object.keys(best).length && low) best.mp4 = low;
  return Object.keys(best).map(function (ext) {
    return buildStream({
      site: 'Internet Archive',
      url: iaFileUrl(identifier, best[ext].name),
      quality: best[ext].h ? best[ext].h + 'p' : 'SD',
      note: 'Public Domain · ' + ext.toUpperCase(),
      kind: ext,
      headers: {}
    });
  }).sort(function (a, b) { return qualityRank(b.quality) - qualityRank(a.quality); });
}

var archive = {
  id: 'archive',
  name: 'Internet Archive',
  types: ['movie'],
  needsDetails: true,
  search: iaSearch,
  pickFiles: iaPickFiles,

  async run(ctx, req) {
    var d = req.details;
    if (!d) return [];
    var titles = [d.title];
    if (d.originalTitle && d.originalTitle !== d.title) titles.push(d.originalTitle);
    for (var t = 0; t < titles.length; t += 1) {
      var hits = await iaSearch(ctx, titles[t], d.year);
      for (var i = 0; i < hits.length && i < 3; i += 1) {
        var meta;
        try { meta = await ctx.http.getJson(IA_BASE + '/metadata/' + encodeURIComponent(hits[i].identifier)); } catch (e) { continue; }
        var streams = iaPickFiles(meta, hits[i].identifier);
        if (streams.length) return streams;
      }
    }
    return [];
  }
};

ADAPTERS.push(archive);

// ---- OpenSubtitles (Stremio eklentisi; anahtarsız, altyazı zenginleştirme) ----

// GET /subtitles/movie/<imdb>.json | /subtitles/series/<imdb>:<s>:<e>.json →
// {subtitles:[{id, url, lang (ISO 639-2), ...}]}. Dosyalar sunucu tarafında
// UTF-8 SRT'ye çevrilmiş geliyor. Akış üretmez; diğer kaynakların akışlarına
// `subtitles` olarak eklenir.
// Eklenti ISO 639-2'nin iki biçimini de kullanıyor (ger/deu, fre/fra).
var OS_ISO1 = { tur: 'tr', eng: 'en', spa: 'es', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', ita: 'it', por: 'pt', pob: 'pt', rus: 'ru', ara: 'ar' };

async function osFetch(ctx, req) {
  var bases = candidates(ctx.config, 'opensubtitles');
  var imdb = req.details && req.details.imdbId;
  if (!bases.length || !/^tt\d+$/.test(String(imdb || ''))) return [];
  var isTv = req.mediaType === 'tv' || req.mediaType === 'series';
  var path = isTv
    ? '/subtitles/series/' + imdb + ':' + req.season + ':' + req.episode + '.json'
    : '/subtitles/movie/' + imdb + '.json';
  var langs = (ctx.config && ctx.config.subtitleLanguages) || ['tur', 'eng'];
  var perLang = (ctx.config && ctx.config.subtitlesPerLanguage) || 3;
  for (var b = 0; b < bases.length; b += 1) {
    try {
      var data = await ctx.http.getJson(bases[b] + path);
      var all = (data && data.subtitles) || [];
      var out = [];
      langs.forEach(function (lang) {
        all.filter(function (s) { return s && s.url && s.lang === lang; })
          .slice(0, perLang)
          .forEach(function (s, i) {
            out.push({
              id: 'os-' + (s.id || (lang + i)),
              url: s.url,
              language: OS_ISO1[lang] || lang,
              name: 'OpenSubtitles ' + langLabel(lang) + (i ? ' ' + (i + 1) : ''),
              format: 'srt'
            });
          });
      });
      return out;
    } catch (e) {
      console.log('[global] opensubtitles: ' + (e && e.message ? e.message : e));
    }
  }
  return [];
}

// Altyazıları her akışın listesine (aynı URL'yi iki kez eklemeden) ekler.
function attachSubtitles(streams, subs) {
  if (!subs || !subs.length) return streams;
  streams.forEach(function (s) {
    var have = {};
    (s.subtitles || []).forEach(function (x) { have[x.url] = true; });
    s.subtitles = (s.subtitles || []).concat(subs.filter(function (x) { return !have[x.url]; }));
  });
  return streams;
}

var opensubtitles = {
  id: 'opensubtitles',
  name: 'OpenSubtitles',
  fetch: osFetch,
  attach: attachSubtitles
};

// ---- Nuvio giriş noktası ----

async function getStreams(tmdbId, mediaType, season, episode, deps) {
  deps = deps || {};
  var enjekte = deps.http || {};
  var http = {
    get: enjekte.get || function (url, opts) { return httpGet(url, opts); },
    postForm: enjekte.postForm || function (url, fields, opts) { return httpPostForm(url, fields, opts); },
    getJson: enjekte.getJson || function (url, opts) { return getJson(url, opts); },
    post: enjekte.post || function (url, body, opts) {
      return request(url, Object.assign({}, opts || {}, { method: 'POST', body: body }));
    }
  };
  var ctx = {
    http: http,
    fetchText: deps.fetchText || function (url) { return httpGet(url).then(function (r) { return r.text; }); },
    deadline: deps.deadline || (Date.now() + 55000)
  };
  ctx.config = await loadConfig(ctx);
  var isTv = mediaType === 'tv' || mediaType === 'series';
  var req = { tmdbId: tmdbId, mediaType: isTv ? 'tv' : 'movie', season: season, episode: episode, details: null };

  // Başlık/IMDb yalnız ihtiyaç duyan kaynaklar için çözülür; TMDB kimliğiyle
  // çalışanlar beklemez. Hata olsa da kimlikli kaynaklar çalışır.
  var detailsPromise = tmdbDetails(ctx, tmdbId, mediaType).catch(function () { return null; });
  var needsDetails = function (a) { return a.needsDetails === true; };

  var runnable = ADAPTERS.filter(function (a) {
    if (a.types && a.types.indexOf(req.mediaType) === -1) return false;
    return candidates(ctx.config, a.id).length > 0;
  }).map(function (a) {
    return {
      id: a.id,
      run: async function () {
        if (needsDetails(a)) {
          var d = await detailsPromise;
          if (!d) return [];
          return a.run(ctx, Object.assign({}, req, { details: d }));
        }
        return a.run(ctx, req);
      }
    };
  });

  var subsPromise = detailsPromise.then(function (d) {
    return d ? osFetch(ctx, Object.assign({}, req, { details: d })) : [];
  }).catch(function () { return []; });

  var streams = await collect(runnable, ctx.deadline);
  var subs = await beforeDeadline(subsPromise, ctx.deadline, []);
  return vadiSortStreams(attachSubtitles(streams, subs));
}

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

// ---- global ortak yardımcılar (indirme siteleri, yönlendirme zincirleri) ----

var G_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function gHeaders(referer, extra) {
  var h = { 'User-Agent': G_UA, 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' };
  if (referer) h.Referer = referer;
  Object.keys(extra || {}).forEach(function (k) { h[k] = extra[k]; });
  return h;
}

function gRot13(s) {
  return String(s || '').replace(/[a-zA-Z]/g, function (c) {
    var b = c <= 'Z' ? 65 : 97;
    return String.fromCharCode((c.charCodeAt(0) - b + 13) % 26 + b);
  });
}

function gB64(s) {
  return base64Latin1(String(s || '').trim());
}

function gB64Url(s) {
  return utf8Text(base64Bytes(s));
}

function gAttr(tag, name) {
  var m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(String(tag || ''));
  return m ? decodeEntities(m[1] !== undefined ? m[1] : (m[2] !== undefined ? m[2] : m[3])) : '';
}

// <a …>metin</a> listesi: {href, text, tag, index}
function gAnchors(html) {
  var out = [];
  var re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  var m;
  var text = String(html || '');
  while ((m = re.exec(text))) {
    out.push({ href: gAttr(m[0].slice(0, m[0].indexOf('>') + 1), 'href'), text: stripTags(m[2]), tag: m[1], index: m.index });
  }
  return out;
}

// Başlangıç noktasından sonraki ilk eşleşen etiketin bittiği yere kadar dilim.
function gSliceUntil(html, from, stopRe) {
  var rest = String(html || '').slice(from);
  var m = stopRe.exec(rest);
  return m ? rest.slice(0, m.index) : rest;
}

// class değerinde verilen sözcüğü taşıyan öğelerin başlangıç indeksleri.
function gClassStarts(html, cls) {
  var re = new RegExp('<[a-z0-9]+\\b[^>]*class\\s*=\\s*["\'](?:[^"\']*\\s)?' + cls + '(?:\\s[^"\']*)?["\'][^>]*>', 'gi');
  var out = [];
  var m;
  while ((m = re.exec(String(html || '')))) out.push({ index: m.index, end: re.lastIndex, tag: m[0] });
  return out;
}

// Aynı sınıfla açılan ardışık blokları ayırır (her blok bir sonrakine dek).
function gClassBlocks(html, cls, limit) {
  var starts = gClassStarts(html, cls);
  var out = [];
  for (var i = 0; i < starts.length; i += 1) {
    var end = i + 1 < starts.length ? starts[i + 1].index : Math.min(String(html).length, starts[i].index + (limit || 20000));
    out.push({ tag: starts[i].tag, html: String(html).slice(starts[i].index, end) });
  }
  return out;
}

function gClassText(html, cls) {
  var re = new RegExp('<([a-z0-9]+)\\b[^>]*class\\s*=\\s*["\'](?:[^"\']*\\s)?' + cls + '(?:\\s[^"\']*)?["\'][^>]*>([\\s\\S]*?)<\\/\\1>', 'i');
  var m = re.exec(String(html || ''));
  return m ? stripTags(m[2]) : '';
}

function gIdText(html, id) {
  var re = new RegExp('<([a-z0-9]+)\\b[^>]*id\\s*=\\s*["\']' + id + '["\'][^>]*>([\\s\\S]*?)<\\/\\1>', 'i');
  var m = re.exec(String(html || ''));
  return m ? stripTags(m[2]) : '';
}

function gTitle(html) {
  var m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html || ''));
  return m ? stripTags(m[1]) : '';
}

// <form> alanları: {action, fields}
function gForm(html, attrRe) {
  var re = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    if (attrRe && !attrRe.test(m[1])) continue;
    var fields = {};
    var inp = /<input\b[^>]*>/gi;
    var im;
    var n = 0;
    while ((im = inp.exec(m[2]))) {
      var name = gAttr(im[0], 'name');
      if (!name) continue;
      fields[name] = gAttr(im[0], 'value');
      n += 1;
    }
    return { action: gAttr('<form ' + m[1] + '>', 'action'), fields: fields, count: n };
  }
  return null;
}

function gJsRedirect(html) {
  var t = String(html || '');
  var m = /location\.replace\(\s*["']([^"']+)["']\s*\)/i.exec(t) ||
    /window\.location(?:\.href)?\s*=\s*["']([^"']+)["']/i.exec(t) ||
    /location\.href\s*=\s*["']([^"']+)["']/i.exec(t);
  return m ? decodeEntities(m[1].replace(/\\\//g, '/')) : '';
}

function gMetaRefresh(html) {
  var m = /<meta[^>]+http-equiv=["']?refresh["']?[^>]*content=["'][^"']*?url=([^"']+)["']/i.exec(String(html || ''));
  return m ? decodeEntities(m[1].replace(/\\\//g, '/')).trim() : '';
}

function gOrigin(url) {
  return urlOrigin(url);
}

function gAbs(ref, base) {
  if (!ref) return '';
  return urlJoin(base, decodeEntities(String(ref).replace(/\\\//g, '/')));
}

// Basit çerez kavanozu: yanıtların Set-Cookie başlıkları birikir.
function gJar() {
  var jar = {};
  return {
    set: function (k, v) { if (k) jar[k] = String(v); },
    store: function (res) {
      var raw = res && (res.setCookie || (res.headers && res.headers['set-cookie'])) || '';
      String(raw).split(/,(?=\s*[A-Za-z0-9_.-]+=)/).forEach(function (part) {
        var pair = part.split(';')[0];
        var eq = pair.indexOf('=');
        if (eq <= 0) return;
        var k = pair.slice(0, eq).trim();
        var v = pair.slice(eq + 1).trim();
        if (!v || v.toLowerCase() === 'deleted') delete jar[k];
        else jar[k] = v;
      });
    },
    header: function () {
      return Object.keys(jar).map(function (k) { return k + '=' + jar[k]; }).join('; ');
    }
  };
}

async function gGet(ctx, url, opts) {
  opts = opts || {};
  var headers = gHeaders(opts.referer, opts.headers);
  if (opts.jar) {
    var c = opts.jar.header();
    if (c) headers.Cookie = c;
  }
  var res = await ctx.http.get(url, { headers: headers, redirect: opts.redirect, timeoutMs: opts.timeoutMs || 12000 });
  if (opts.jar && res) opts.jar.store(res);
  return res;
}

async function gPost(ctx, url, body, opts) {
  opts = opts || {};
  var headers = gHeaders(opts.referer, Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, opts.headers || {}));
  if (opts.jar) {
    var c = opts.jar.header();
    if (c) headers.Cookie = c;
  }
  var res = await ctx.http.post(url, typeof body === 'string' ? body : formEncode(body), {
    headers: headers, redirect: opts.redirect, timeoutMs: opts.timeoutMs || 12000
  });
  if (opts.jar && res) opts.jar.store(res);
  return res;
}

function gJson(res) {
  if (!res || res.status >= 400) return null;
  try { return JSON.parse(res.text); } catch (e) { return null; }
}

function gQuality(text, fallback) {
  var t = String(text || '');
  if (/\b(2160p?|4k|uhd)\b/i.test(t)) return '2160p';
  var m = /\b(1440|1080|720|576|480|360)p?\b/i.exec(t);
  if (m) return m[1] + 'p';
  return fallback || '';
}

function gSize(text) {
  var m = /([\d.,]+)\s*(TB|GB|MB)\b/i.exec(String(text || ''));
  return m ? m[1].replace(',', '.') + ' ' + m[2].toUpperCase() : '';
}

// Dosya adından kısa etiket (kaynak/kodek/HDR/ses).
function gTags(text) {
  var t = String(text || '');
  var out = [];
  [[/\bremux\b/i, 'REMUX'], [/\b(blu-?ray|bdrip|brrip)\b/i, 'BluRay'], [/\bweb[-_. ]?dl\b/i, 'WEB-DL'],
    [/\bwebrip\b/i, 'WEBRip'], [/\b(hevc|x265|h\.?265)\b/i, 'HEVC'], [/\b(dolby[ .]?vision|\bdv\b)/i, 'DV'],
    [/\bhdr10\+/i, 'HDR10+'], [/\bhdr(10)?\b/i, 'HDR'], [/\batmos\b/i, 'Atmos'],
    [/\b(hindi|hin)\b/i, 'Hindi'], [/\b(dual[- ]?audio)\b/i, 'Dual'], [/\bmulti[- ]?audio\b/i, 'Multi']]
    .forEach(function (p) { if (p[0].test(t) && out.indexOf(p[1]) === -1) out.push(p[1]); });
  if (out.indexOf('HDR10+') !== -1) out = out.filter(function (x) { return x !== 'HDR'; });
  return out.join(' ');
}

// Doğrudan dosya / HLS akışı.
function gStream(site, url, opts) {
  opts = opts || {};
  var isHls = /\.m3u8|\/m3u8\b|master\.txt/i.test(url) || opts.kind === 'hls';
  var isMkv = /\.mkv(\?|$)/i.test(url) || /\.mkv\b/i.test(opts.file || '');
  var note = [opts.server, opts.tags || gTags(opts.file || ''), opts.size].filter(Boolean).join(' · ');
  return buildStream({
    site: site,
    url: url,
    quality: opts.quality || gQuality(opts.file || url, isHls ? '1080p' : ''),
    audio: opts.audio,
    note: note,
    headers: opts.headers || {},
    subtitles: opts.subtitles || [],
    kind: (opts.kind === 'dash' || /\.mpd(\?|$)/i.test(url)) ? 'dash' : (isHls ? 'hls' : (isMkv ? 'mkv' : 'mp4')),
    language: opts.language || 'en'
  });
}

// Bir dosya bağlantısının HTML/JSON/ZIP değil gerçekten medya döndürdüğünü yoklar.
async function gProbe(ctx, url, headers) {
  if (/\.(zip|rar|7z|tar|gz)(\?|$)/i.test(url)) return false;
  try {
    var res = await ctx.http.get(url, {
      headers: Object.assign({ 'User-Agent': G_UA, 'Range': 'bytes=0-100' }, headers || {}),
      timeoutMs: 6000
    });
    if (!res || res.status >= 400) return false;
    var ct = String((res.headers && res.headers['content-type']) || '').toLowerCase();
    if (/text\/html|application\/json|application\/zip/.test(ct)) return false;
    if (!ct && /^\s*(<|\{)/.test(String(res.text || '').slice(0, 40))) return false;
    return true;
  } catch (e) {
    return false;
  }
}

// Yoklama gereken (workers.dev / googleusercontent) akışları süzer.
async function gVerify(ctx, streams) {
  var checks = await Promise.all((streams || []).map(function (s) {
    if (!s || !s.url) return Promise.resolve(false);
    if (/\.(zip|rar|7z|tar|gz)(\?|$)/i.test(s.url)) return Promise.resolve(false);
    if (/workers\.dev|googleusercontent\.com|video-downloads/i.test(s.url)) return gProbe(ctx, s.url, s.headers);
    return Promise.resolve(true);
  }));
  return streams.filter(function (s, i) { return checks[i]; });
}

// Zaman sınırı: süre dolarsa yedek değer döner.
function gWithin(ms, promise, fallback) {
  return new Promise(function (resolve) {
    var done = false;
    var t = setTimeout(function () { if (!done) { done = true; resolve(fallback); } }, ms);
    Promise.resolve(promise).then(function (v) {
      if (!done) { done = true; clearTimeout(t); resolve(v); }
    }, function () {
      if (!done) { done = true; clearTimeout(t); resolve(fallback); }
    });
  });
}

// Sınırlı eşzamanlılıkla eşleme.
async function gMapLimit(items, limit, worker) {
  var results = new Array(items.length);
  var idx = 0;
  async function next() {
    while (idx < items.length) {
      var i = idx;
      idx += 1;
      try { results[i] = await worker(items[i], i); } catch (e) { results[i] = null; }
    }
  }
  var runners = [];
  for (var k = 0; k < Math.min(limit, items.length); k += 1) runners.push(next());
  await Promise.all(runners);
  return results;
}

function gFlat(list) {
  var out = [];
  (list || []).forEach(function (x) { if (Array.isArray(x)) out = out.concat(x); else if (x) out.push(x); });
  return out;
}

// Başlık + yıl eşleşmesi (global titleScore ile).
function gBest(list, title, year, minScore) {
  var best = null;
  var bestScore = minScore || 0.6;
  (list || []).forEach(function (it) {
    var sc = titleScore(title, year, it.title, it.year === undefined ? null : it.year);
    if (sc > bestScore) { bestScore = sc; best = it; }
  });
  return best;
}

function gYear(text) {
  var m = /\b(19\d{2}|20\d{2})\b/.exec(String(text || ''));
  return m ? parseInt(m[1], 10) : null;
}

// Arama sonuç başlığından yıl/sezon/kalite kırpılmış ad.
function gCleanName(text) {
  return String(text || '')
    .replace(/^\s*(?:download|watch)\s+/i, '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*(?:19\d{2}|20\d{2}|season|\bS\d{1,2}\b|\d{3,4}p|hindi|dual|audio|series|movie)[^)]*\)/gi, ' ')
    .split(/\b(19\d{2}|20\d{2})\b|\bseason\b|\bS\d{1,2}\b|\b(480|720|1080|2160)p\b|\bhindi\b|\bdual audio\b|\bwatch online\b|\bblu-?ray\b|\bweb-?dl\b|\bweb-?rip\b|\bhd-?rip\b|\bhdtv\b|\bcomplete\b/i)[0]
    .replace(/\s+/g, ' ')
    .replace(/[\s\-–|:(]+$/, '')
    .trim();
}

function gPad(n) {
  n = parseInt(n, 10);
  return n < 10 ? '0' + n : String(n);
}

// Altyazı nesnesi (OpenSubtitles eklemesiyle aynı biçim).
var G_LANG = { english: 'en', eng: 'en', hindi: 'hi', hin: 'hi', tamil: 'ta', telugu: 'te', malayalam: 'ml', kannada: 'kn',
  bengali: 'bn', japanese: 'ja', jpn: 'ja', korean: 'ko', spanish: 'es', french: 'fr', german: 'de', arabic: 'ar',
  turkish: 'tr', turkce: 'tr', 'türkçe': 'tr', portuguese: 'pt', italian: 'it', russian: 'ru', indonesian: 'id', chinese: 'zh' };
function gSub(id, url, label) {
  var l = String(label || '').trim();
  var key = l.toLowerCase().split(/[\s_(-]/)[0];
  var code = G_LANG[key] || (key.length <= 3 ? key : 'und');
  var fmt = (/\.(srt|vtt|ass)(\?|$)/i.exec(url) || [])[1] || 'vtt';
  return { id: id, url: url, language: code, name: l || code.toUpperCase(), format: fmt.toLowerCase() };
}

// ---- yönlendirme kısaltıcıları ----

// s('o','…') / ck('_wp_http_N','…') parçaları: atob(rot13(atob(atob(birleşik)))) → JSON
function gHubDecode(html) {
  var re = /s\s*\(\s*['"]o['"]\s*,\s*['"]([A-Za-z0-9+/=]+)['"]|ck\s*\(\s*['"]_wp_http_\d+['"]\s*,\s*['"]([^'"]+)['"]/g;
  var combined = '';
  var m;
  while ((m = re.exec(String(html || '')))) combined += m[1] || m[2] || '';
  if (!combined) return null;
  try {
    return JSON.parse(gB64(gRot13(gB64(gB64(combined)))));
  } catch (e) {
    return null;
  }
}

async function gHubRedirect(ctx, url, depth) {
  depth = depth || 0;
  if (depth > 3) return '';
  var res = await gGet(ctx, url, { referer: url, headers: { Cookie: 'xla=s4t' }, timeoutMs: 8000 });
  if (!res || res.status >= 400) return '';
  var data = gHubDecode(res.text);
  if (!data) {
    var loc = /window\.location\.href\s*=\s*['"]([^'"]+)['"]/.exec(res.text);
    if (loc && loc[1] !== url && loc[1].indexOf(url) === -1) return gHubRedirect(ctx, gAbs(loc[1], url), depth + 1);
    return '';
  }
  var o = gB64(data.o || '').trim();
  if (/^https?:\/\//.test(o)) return o;
  var veri = gB64(data.data || '').trim();
  var blog = String(data.blog_url || '').trim();
  if (blog && veri) {
    var r2 = await gGet(ctx, blog + '?re=' + veri, { referer: url, timeoutMs: 8000 });
    var body = stripTags(r2 && r2.text || '');
    return /^https?:\/\//.test(body) ? body : '';
  }
  return '';
}

// ---- dosya barındırıcı çıkarıcıları ----

function gPixeldrain(link) {
  var id = /(?:\/u\/|\/file\/|\/api\/file\/)([A-Za-z0-9]+)/.exec(String(link || ''));
  if (!id) return '';
  return 'https://pixeldrain.com/api/file/' + id[1] + '?download';
}

async function gStreamtape(ctx, link) {
  var url = String(link).replace(/^https?:\/\/[^/]+/, 'https://streamtape.com');
  var res = await gGet(ctx, url, { referer: url });
  if (!res || res.status >= 400) return '';
  var t = res.text;
  var block = /document\.getElementById\('(?:ideoolink|robotlink|videolink)'\)\.innerHTML\s*=\s*(.*?);/.exec(t);
  var m = block ? /'(\/\/[^']*get_video[^']+)'\s*\+\s*\('([^']+)'\)\.substring\((\d+)\)/.exec(block[1]) : null;
  if (m) return 'https:' + m[1] + m[2].substring(parseInt(m[3], 10));
  var d = /'(\/\/streamtape\.com\/get_video[^']+)'/.exec(t);
  return d ? 'https:' + d[1] : '';
}

// Vidstack/Hubstream: /api/v1/video?id=… → hex AES-CBC ("kiemtienmua911ca")
async function gVidstack(ctx, url) {
  var hash = String(url).split('#').pop().split('/').pop();
  var base = gOrigin(url);
  var res = await gGet(ctx, base + '/api/v1/video?id=' + encodeURIComponent(hash), { referer: url });
  if (!res || res.status >= 400) return null;
  var enc = String(res.text || '').trim();
  var key = strBytes('kiemtienmua911ca');
  var ivs = ['1234567890oiuytr', '0123456789abcdef'];
  for (var i = 0; i < ivs.length; i += 1) {
    var plain = '';
    try { plain = utf8Text(aesCbcDecrypt(key, strBytes(ivs[i]), hexBytes(enc))); } catch (e) { plain = ''; }
    if (plain.indexOf('source') === -1) continue;
    var src = /"source"\s*:\s*"(.*?)"/.exec(plain);
    if (!src) continue;
    var subs = [];
    var sec = /"subtitle"\s*:\s*\{(.*?)\}/.exec(plain);
    if (sec) {
      var sre = /"([^"]+)"\s*:\s*"([^"]+)"/g;
      var sm;
      while ((sm = sre.exec(sec[1]))) {
        var path = sm[2].split('#')[0].replace(/\\/g, '');
        if (path) subs.push(gSub('vs-' + subs.length, /^http/.test(path) ? path : base + path, sm[1]));
      }
    }
    return { url: src[1].replace(/\\/g, ''), headers: { Referer: url, Origin: base }, subtitles: subs };
  }
  return null;
}

// HubCdn: reurl / r= base64 içindeki link= değeri.
async function gHubCdn(ctx, url, referer) {
  var res = await gGet(ctx, url, { referer: referer });
  if (!res || res.status >= 400) return '';
  var t = res.text;
  var m = /reurl\s*=\s*["']([^"']+)["']/.exec(t);
  var pick = function (s) {
    var i = s.lastIndexOf('link=');
    var v = i === -1 ? s : s.slice(i + 5);
    return /^https?:\/\//.test(v) ? v : '';
  };
  if (m) {
    var v = m[1];
    if (v.indexOf('?r=') !== -1) {
      var d = pick(gB64(v.split('?r=').pop()));
      if (d) return d;
    } else if (v.indexOf('link=') !== -1) {
      var d2 = pick(v);
      if (d2) return d2;
    } else if (/^https?:\/\//.test(v)) {
      return v;
    }
  }
  var r = /[?&]r=([A-Za-z0-9+/=]+)/.exec(t);
  return r ? pick(gB64(r[1])) : '';
}

// HubCloud / V-Cloud: kart sayfası → bağlantı sayfası → sunucu düğmeleri.
async function gHubCloud(ctx, url, referer, depth) {
  // Eski HubCloud alan adları kapanınca kaynakların kullandığı güncel adlar denenir.
  var adaylar = [String(url)];
  if (/hubcloud\./i.test(url)) {
    ['hubcloud.mov', 'hubcloud.ist'].forEach(function (d) {
      var alt = String(url).replace(/hubcloud\.[a-z]+/i, d);
      if (adaylar.indexOf(alt) === -1) adaylar.push(alt);
    });
  }
  var current = '';
  var res = null;
  for (var ai = 0; ai < adaylar.length; ai += 1) {
    current = adaylar[ai];
    try { res = await gGet(ctx, current, { referer: referer, timeoutMs: 8000 }); } catch (e) { res = null; }
    if (res && res.status < 400 && !looksBlocked(res.text)) break;
    res = null;
  }
  if (!res) return [];
  var page = res.text;
  var pageUrl = res.finalUrl || current;
  if (!/hubcloud\.php|\/drive\.php|gamerxyt/i.test(pageUrl)) {
    var next = '';
    var btn = /<a\b[^>]*id\s*=\s*["']download["'][^>]*>/i.exec(page);
    if (btn) next = gAttr(btn[0], 'href');
    if (!next) {
      var v = /var\s+url\s*=\s*['"]([^'"]+)['"]/.exec(page);
      if (v) next = v[1];
    }
    if (next) {
      next = gAbs(next, pageUrl);
      var r2 = await gGet(ctx, next, { referer: pageUrl });
      if (!r2 || r2.status >= 400) return [];
      page = r2.text;
      pageUrl = r2.finalUrl || next;
    }
  }
  var size = gIdText(page, 'size') || gSize(gClassText(page, 'card-header'));
  var header = gClassText(page, 'card-header') || gTitle(page);
  var quality = gQuality(header, '1080p');
  var out = [];
  var anchors = gAnchors(page).filter(function (a) { return /\bbtn\b/.test(gAttr('<a ' + a.tag + '>', 'class')); });
  for (var i = 0; i < anchors.length; i += 1) {
    var link = anchors[i].href;
    var text = anchors[i].text.toLowerCase();
    if (!link || link.charAt(0) === '#' || /telegram|gpdl|pixel\.hubcloud|pixeldrain\.dev|gamerxyt\.com|mega\.nz|magnet:/i.test(link)) continue;
    var info = { file: header, size: size, quality: quality };
    if (/r2\.dev|cloudflarestorage/i.test(link)) out.push({ url: link, server: 'Direct R2', info: info });
    else if (/workers\.dev/i.test(link) || /zipdisk/.test(text)) out.push({ url: link, server: 'ZipDisk', info: info });
    else if (/pixeldra/i.test(link)) {
      var px = gPixeldrain(link);
      if (px) out.push({ url: px, server: 'Pixeldrain', info: info });
    } else if (/download file|fsl server/.test(text)) out.push({ url: link, server: 'FSL', info: info });
    else if (/fslv2/.test(text)) out.push({ url: link, server: 'FSLv2', info: info });
    else if (/s3 server/.test(text)) out.push({ url: link, server: 'S3', info: info });
    else if (/mega server/.test(text)) out.push({ url: link, server: 'Mega', info: info });
    else if (/buzzserver/.test(text)) {
      try {
        var b = await gGet(ctx, link.replace(/\/$/, '') + '/download', { referer: link, redirect: 'manual', timeoutMs: 8000 });
        var dl = b && ((b.headers && b.headers['hx-redirect']) || b.location);
        if (dl) out.push({ url: gAbs(dl, link), server: 'BuzzServer', info: info });
      } catch (e) { /* atla */ }
    } else if (/^https?:/.test(link) && (depth || 0) < 2 && /hubcdn|hubdrive|streamtape|vidstack|hubstream/i.test(link)) {
      var nested = await gHubExtract(ctx, link, pageUrl, (depth || 0) + 1);
      nested.forEach(function (n) { out.push(n); });
    }
  }
  return out;
}

// Bilinen barındırıcıya göre çıkarıcı seçimi; {url, server, info, headers?, subtitles?} listesi.
async function gHubExtract(ctx, url, referer, depth) {
  depth = depth || 0;
  if (!url || depth > 3) return [];
  var host = (urlParts(url) || {}).hostname || '';
  try {
    if (/[?&]id=/.test(url) || /techyboy4u|gadgetsweb|cryptoinsights|bloggingvector|ampproject\.org/i.test(host)) {
      var fin = await gHubRedirect(ctx, url);
      if (fin && fin !== url) return gHubExtract(ctx, fin, url, depth + 1);
      return [];
    }
    if (/hubcloud|vcloud|v-cloud/i.test(host)) return await gHubCloud(ctx, url, referer, depth);
    if (/hubcdn/i.test(host)) {
      var c = await gHubCdn(ctx, url, referer);
      return c ? [{ url: c, server: 'HubCdn', info: { quality: '1080p' } }] : [];
    }
    if (/hblinks|hubstream\.dad/i.test(host)) {
      var hb = await gGet(ctx, url, { referer: url });
      if (!hb || hb.status >= 400) return [];
      var links = [];
      var hre = /<h[35]\b[^>]*>[\s\S]*?<\/h[35]>/gi;
      var hm;
      while ((hm = hre.exec(hb.text))) gAnchors(hm[0]).forEach(function (a) { if (a.href) links.push(a.href); });
      var ent = /<div[^>]*class=["'][^"']*entry-content[\s\S]*?<\/div>/i.exec(hb.text);
      if (ent) gAnchors(ent[0]).forEach(function (a) { if (a.href) links.push(a.href); });
      links = links.filter(function (l, i) { return links.indexOf(l) === i && /^https?:/.test(l); }).slice(0, 6);
      return gFlat(await Promise.all(links.map(function (l) { return gHubExtract(ctx, l, url, depth + 1); })));
    }
    if (/hubstream|vidstack/i.test(host)) {
      var vs = await gVidstack(ctx, url);
      return vs ? [{ url: vs.url, server: 'Hubstream', info: { quality: '1080p' }, headers: vs.headers, subtitles: vs.subtitles, kind: 'hls' }] : [];
    }
    if (/pixeldrain/i.test(host)) {
      var p = gPixeldrain(url);
      return p ? [{ url: p, server: 'Pixeldrain', info: {} }] : [];
    }
    if (/streamtape/i.test(host)) {
      var st = await gStreamtape(ctx, url);
      return st ? [{ url: st, server: 'StreamTape', info: { quality: '720p' } }] : [];
    }
    if (/hdstream4u/i.test(host)) return [];
    if (/hubdrive/i.test(host)) {
      var hd = await gGet(ctx, url, { referer: referer });
      if (!hd || hd.status >= 400) return [];
      var a = gAnchors(hd.text).filter(function (x) {
        var cls = gAttr('<a ' + x.tag + '>', 'class');
        return /btn-success1|btn-primary/.test(cls) || /hubcloud/i.test(x.href);
      })[0];
      return a && a.href ? gHubExtract(ctx, gAbs(a.href, url), url, depth + 1) : [];
    }
  } catch (e) {
    console.log('[global] çıkarıcı hatası ' + host + ': ' + (e && e.message ? e.message : e));
  }
  return [];
}

// ---- driveseed / video-seed zinciri (MoviesMod, UHDMovies) ----

// thenaukriadda "linkpilot" form zinciri → hedef sayfa.
async function gThenaukri(ctx, sidUrl, firstFields) {
  var jar = gJar();
  jar.set('lp_ck_test', '1');
  var referer = sidUrl;
  var html;
  var cur = sidUrl;
  if (firstFields) {
    var r0 = await gPost(ctx, sidUrl, firstFields, { jar: jar, referer: sidUrl, headers: { Origin: gOrigin(sidUrl) } });
    html = r0 && r0.text;
    cur = (r0 && r0.finalUrl) || sidUrl;
  } else {
    var r1 = await gGet(ctx, sidUrl, { jar: jar });
    html = r1 && r1.text;
    cur = (r1 && r1.finalUrl) || sidUrl;
  }
  for (var depth = 0; depth < 5 && html; depth += 1) {
    var go = /lp_go=([^"'&\\\s]+)/i.exec(html);
    if (go) {
      var token = go[1];
      var esc = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      var sc = new RegExp('sc\\(\\s*["\'](' + esc + ')["\']\\s*,\\s*["\']([^"\']+)["\']').exec(html) ||
        /sc\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']/.exec(html);
      if (sc) jar.set(sc[1], sc[2].replace(/\\\//g, '/'));
      var goUrl = /['"](https?:\\?\/\\?\/[^'"]+\?lp_go=[^'"]+)['"]/.exec(html);
      var target = goUrl ? goUrl[1].replace(/\\\//g, '/') : gOrigin(sidUrl) + '/?lp_go=' + encodeURIComponent(token);
      var r3 = await gGet(ctx, target, { jar: jar, referer: cur });
      if (!r3) return '';
      var dest = gJsRedirect(r3.text) || gMetaRefresh(r3.text);
      return dest ? gAbs(dest, r3.finalUrl || target) : '';
    }
    var form = gForm(html, /lp-land|lp-s\d-form/i);
    if (!form || !form.count) return '';
    var action = gAbs(form.action || cur, cur);
    var r = await gPost(ctx, action, form.fields, { jar: jar, referer: referer, headers: { Origin: gOrigin(action) } });
    referer = action;
    html = r && r.text;
    cur = (r && r.finalUrl) || action;
  }
  return '';
}

// href.li / unblockedgames iki aşamalı "landing" formu.
async function gHrefli(ctx, url) {
  var host = gOrigin(url);
  var r1 = await gGet(ctx, url);
  var f1 = gForm(r1 && r1.text, /id=["']?landing/i);
  if (!f1 || !f1.action) return '';
  var r2 = await gPost(ctx, gAbs(f1.action, url), f1.fields);
  var f2 = gForm(r2 && r2.text, /id=["']?landing/i);
  if (!f2 || !f2.action) return '';
  var r3 = await gPost(ctx, gAbs(f2.action, url), f2.fields);
  var sk = /\?go=([^"'&\s]+)/.exec(r3 && r3.text || '');
  if (!sk) return '';
  var r4 = await gGet(ctx, host + '/?go=' + sk[1], { headers: { Cookie: sk[1] + '=' + (f2.fields._wp_http2 || '') } });
  var drive = gMetaRefresh(r4 && r4.text);
  if (!drive) return '';
  var r5 = await gGet(ctx, drive);
  var path = /replace\("([^"]+)"\)/.exec(r5 && r5.text || '');
  if (!path || path[1] === '/404') return '';
  return gAbs(path[1], drive);
}

// video-seed / video-leech: POST /api keys=<token>
async function gVideoSeed(ctx, link) {
  var p = urlParts(link);
  if (!p) return '';
  var host = /video-leech/.test(link) ? 'video-leech.xyz' : p.host;
  var token = link.indexOf('?url=') !== -1 ? link.split('?url=')[1] : '';
  if (!token) return '';
  var res = await gPost(ctx, 'https://' + host + '/api', 'keys=' + encodeURIComponent(token), {
    referer: link, headers: { 'x-token': host }
  });
  var d = gJson(res);
  return d && d.url ? String(d.url).replace(/\\\//g, '/') : '';
}

function gUnwrap(url) {
  var m = /[?&]url=([^&]+)/i.exec(String(url || ''));
  if (m) {
    var dec = m[1].replace(/\\\//g, '/');
    try { dec = decodeURIComponent(dec); } catch (e) { /* olduğu gibi */ }
    if (/^https?:\/\//i.test(dec) && !/video-seed|video-gen\.xyz/i.test(dec)) return dec;
  }
  if (/googleusercontent\.com|workers\.dev|\.mkv(\?|$)|\.mp4(\?|$)/i.test(url) && !/video-seed|video-gen\.xyz/i.test(url)) return url;
  return '';
}

// video-gen "anında" bağlantısı: yönlendirmeleri elle izler.
async function gVideoGen(ctx, link, referer, depth) {
  depth = depth || 0;
  if (depth > 6 || !link) return '';
  var direct = gUnwrap(link);
  if (direct) return direct;
  if (/video-seed|video-leech/i.test(link) && link.indexOf('?url=') !== -1) {
    var vs = await gVideoSeed(ctx, link);
    if (vs) return vs;
  }
  var res = await gGet(ctx, link, { referer: referer, redirect: 'manual' });
  if (!res) return '';
  if (res.location) return gVideoGen(ctx, gAbs(res.location, link), link, depth + 1);
  var followed = res.finalUrl || link;
  if (followed !== link) {
    var d2 = gUnwrap(followed);
    if (d2) return d2;
    if (/video-seed|video-leech/i.test(followed) && followed.indexOf('?url=') !== -1) {
      var vs2 = await gVideoSeed(ctx, followed);
      if (vs2) return vs2;
    }
  }
  var href = /href=["']([^"']*(?:workers\.dev|googleusercontent\.com|\.mkv|\.mp4)[^"']*)["']/i.exec(res.text || '');
  if (href) return gVideoGen(ctx, gAbs(href[1], followed), followed, depth + 1);
  var nx = gJsRedirect(res.text) || gMetaRefresh(res.text);
  return nx ? gVideoGen(ctx, gAbs(nx, followed), followed, depth + 1) : '';
}

// Driveseed dosya sayfası → doğrudan bağlantılar.
async function gDriveseed(ctx, url) {
  var out = [];
  var pageUrl = url;
  var res = await gGet(ctx, pageUrl);
  for (var hop = 0; hop < 3 && res && res.status < 400; hop += 1) {
    var nx = /replace\("([^"]+)"\)/.exec(res.text) ? gAbs(/replace\("([^"]+)"\)/.exec(res.text)[1], res.finalUrl || pageUrl) : gMetaRefresh(res.text);
    if (!nx || /<li[^>]*list-group-item/i.test(res.text)) break;
    pageUrl = nx;
    res = await gGet(ctx, pageUrl, { referer: url });
  }
  if (!res || res.status >= 400) return out;
  pageUrl = res.finalUrl || pageUrl;
  var html = res.text;
  var items = [];
  var lre = /<li[^>]*list-group-item[^>]*>([\s\S]*?)<\/li>/gi;
  var lm;
  while ((lm = lre.exec(html))) items.push(stripTags(lm[1]));
  var nameLine = items.filter(function (x) { return /Name\s*:/i.test(x); })[0] || '';
  var sizeLine = items.filter(function (x) { return /Size\s*:/i.test(x); })[0] || '';
  var file = nameLine.replace(/.*Name\s*:\s*/i, '').trim();
  var size = sizeLine.replace(/.*Size\s*:\s*/i, '').trim();
  var info = { file: file, size: size, quality: gQuality(file || items[0] || '') };
  var anchors = gAnchors(html);
  var byClass = function (re) {
    return anchors.filter(function (a) { return re.test(gAttr('<a ' + a.tag + '>', 'class')); })[0];
  };
  var instant = byClass(/btn-danger/) || anchors.filter(function (a) { return /video-gen|video-seed|video-leech/i.test(a.href); })[0];
  if (instant && instant.href) {
    var v = await gVideoGen(ctx, gAbs(instant.href, pageUrl), pageUrl);
    if (v) out.push({ url: v, server: 'Instant', info: info });
  }
  var bot = byClass(/btn-light/);
  if (bot && bot.href) {
    try {
      var bres = await gGet(ctx, gAbs(bot.href, pageUrl));
      var tok = /formData\.append\('token',\s*'([a-f0-9]+)'\)/.exec(bres && bres.text || '');
      var pth = /fetch\('\/download\?id=([a-zA-Z0-9/+]+)'/.exec(bres && bres.text || '');
      var sid = /PHPSESSID=([^;]+)/.exec(bres && bres.setCookie || '');
      if (tok && pth) {
        var botBase = gAbs(bot.href, pageUrl).split('/download')[0];
        var pr = await gPost(ctx, botBase + '/download?id=' + pth[1], 'token=' + encodeURIComponent(tok[1]), {
          headers: Object.assign({ Origin: botBase, Accept: '*/*' }, sid ? { Cookie: 'PHPSESSID=' + sid[1] } : {})
        });
        var pd = gJson(pr);
        if (pd && /^https?:/.test(pd.url || '')) out.push({ url: pd.url, server: 'ResumeBot', info: info });
      }
    } catch (e) { /* atla */ }
  }
  try {
    var wf = await gGet(ctx, pageUrl.replace('/file/', '/wfile/') + (pageUrl.indexOf('?') === -1 ? '?type=1' : '&type=1'));
    if (wf && wf.status < 400) {
      gAnchors(wf.text).forEach(function (a) {
        if (/btn-success/.test(gAttr('<a ' + a.tag + '>', 'class')) && /^https?:/.test(a.href)) out.push({ url: a.href, server: 'CF', info: info });
      });
    }
  } catch (e) { /* atla */ }
  var cloud = byClass(/btn-warning/);
  if (cloud && cloud.href) {
    try {
      var curl = gAbs(cloud.href, pageUrl);
      var cres = await gGet(ctx, curl);
      var key = /formData\.append\(\s*['"]key['"]\s*,\s*['"]([^'"]+)['"]\s*\)/.exec(cres && cres.text || '');
      if (key) {
        var host = (urlParts(curl) || {}).host;
        var cr = await gPost(ctx, curl, 'action=cloud&key=' + encodeURIComponent(key[1]) + '&action_token=', {
          headers: { 'x-token': host, 'X-Requested-With': 'XMLHttpRequest' }
        });
        var cd = gJson(cr);
        if (cd && cd.url) out.push({ url: String(cd.url).replace(/\\\//g, '/'), server: 'ResumeCloud', info: info });
      }
    } catch (e) { /* atla */ }
  }
  var seen = {};
  return out.filter(function (o) {
    if (!o.url || seen[o.url] || /video-seed|video-gen\.xyz|driveseed|driveleech|thenaukriadda/i.test(o.url)) return false;
    seen[o.url] = 1;
    return true;
  });
}

// ---- paketli JS (p,a,c,k,e,d) çözücü ----
function gUnpack(src) {
  var m = /\}\s*\(\s*'([\s\S]*?)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'([\s\S]*?)'\.split\(\s*'\|'\s*\)/.exec(String(src || '')) ||
    /\}\s*\(\s*"([\s\S]*?)"\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*"([\s\S]*?)"\.split\(\s*"\|"\s*\)/.exec(String(src || ''));
  if (!m) return '';
  var code = m[1].replace(/\\'/g, "'").replace(/\\"/g, '"');
  var radix = parseInt(m[2], 10);
  var count = parseInt(m[3], 10);
  var keys = m[4].split('|');
  if (radix < 2 || radix > 62) return '';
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

// ---- AES şifreleme bloğu + CTR kipi (Abyss için) ----
function gAesEncBlock(ks, block) {
  var s = block.slice();
  var w = ks.w;
  var nr = ks.nr;
  var add = function (r) {
    for (var c = 0; c < 4; c += 1) for (var b = 0; b < 4; b += 1) s[c * 4 + b] ^= w[r * 4 + c][b];
  };
  add(0);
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
    add(round);
  }
  return s;
}

// CTR: 128 bit büyük-sonlu sayaç; şifreleme = çözme.
function gAesCtr(key, iv, data) {
  var ks = aesExpandKey(key);
  var ctr = iv.slice();
  var out = [];
  for (var off = 0; off < data.length; off += 16) {
    var stream = gAesEncBlock(ks, ctr);
    for (var i = 0; i < 16 && off + i < data.length; i += 1) out.push(data[off + i] ^ stream[i]);
    for (var k = 15; k >= 0; k -= 1) { ctr[k] = (ctr[k] + 1) & 255; if (ctr[k]) break; }
  }
  return out;
}

function gHex(bytes) {
  return bytes.map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
}

function gBytesB64(bytes) {
  var A = B64_ALFABE;
  var out = '';
  for (var i = 0; i < bytes.length; i += 3) {
    var n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    out += A.charAt((n >> 18) & 63) + A.charAt((n >> 12) & 63);
    out += i + 1 < bytes.length ? A.charAt((n >> 6) & 63) : '';
    out += i + 2 < bytes.length ? A.charAt(n & 63) : '';
  }
  return out;
}

function gBytesLabel(n) {
  if (!n || isNaN(n)) return '';
  if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
  if (n >= 1048576) return Math.round(n / 1048576) + ' MB';
  return '';
}

// Abyss anahtarı: hex(md5(tohum)) ASCII → AES-256, IV ilk 16 bayt.
function gAbyssCrypt(data, seedBytes) {
  var key = strBytes(gHex(md5(seedBytes)));
  return gAesCtr(key, key.slice(0, 16), data);
}

function gAbyssToken(path, seedBytes) {
  var first = gBytesB64(gAbyssCrypt(utf8Bytes(path), seedBytes));
  return gBytesB64(strBytes(first));
}

// Abyss/Hydrax oynatıcı: `datas` (base64 JSON) → media (AES-CTR) → /sora/{boyut}/{belirteç} MP4'leri.
async function gAbyss(ctx, url, referer) {
  var page = String(url).replace(/^https?:\/\/short\.icu/i, 'https://player.abyssplayer.com');
  var res = await gGet(ctx, page, { referer: referer || 'https://playhydrax.com/', headers: { Origin: 'https://playhydrax.com' } });
  if (!res || res.status >= 400) return [];
  var dm = /datas\s*=\s*["']([A-Za-z0-9+/=_-]{40,})["']/.exec(res.text);
  if (!dm) return [];
  var info;
  try { info = JSON.parse(base64Latin1(dm[1])); } catch (e) { return []; }
  var slug = String(info.slug || '');
  var md5Id = String(info.md5_id || '');
  var media = info.media;
  if (typeof media === 'string') {
    try {
      media = JSON.parse(utf8Text(gAbyssCrypt(strBytes(media), utf8Bytes(info.user_id + ':' + slug + ':' + md5Id))));
    } catch (e) { return []; }
  }
  var mp4 = media && media.mp4;
  if (!mp4 || !Array.isArray(mp4.sources)) return [];
  var playerRef = gOrigin(res.finalUrl || page) + '/';
  var subs = [];
  try {
    ((info.config && info.config.subtitles) || []).forEach(function (sb, i) {
      if (sb && sb.slug) subs.push(gSub('abyss-' + i, 'https://cdn.iamcdn.net/subtitle/' + md5Id + '/' + sb.slug + '.' + (sb.type || 'vtt'), decodeURIComponent(sb.lang || '')));
    });
  } catch (e) { /* altyazı yok */ }
  var groups = {};
  var order = [];
  mp4.sources.slice().sort(function (a, b) { return (Number(a.size) || 0) - (Number(b.size) || 0); }).forEach(function (o) {
    if (!o || o.codec === 'av1') return;
    var q = String(o.label || '');
    if (!groups[q]) { groups[q] = o; order.push(q); }
  });
  var out = [];
  var domains = mp4.domains || [];
  for (var i = 0; i < order.length && out.length < 4; i += 1) {
    var o = groups[order[i]];
    var sizeStr = o.size !== undefined && o.size !== null ? String(o.size) : '';
    if (!sizeStr || sizeStr === '0') {
      if (o.file) out.push({ url: o.file, server: 'Abyss', info: { quality: gQuality(order[i]) }, headers: { Referer: playerRef }, subtitles: subs });
      continue;
    }
    var host = domains.filter(function (d) { return d && o.sub && String(d).indexOf(o.sub) !== -1; })[0];
    if (!host) continue;
    var path = '/mp4/' + md5Id + '/' + o.res_id + '/' + sizeStr + '?v=' + slug;
    var digit = sizeStr.split('').map(function (c) { return c >= '0' && c <= '9' ? c.charCodeAt(0) - 48 : 0; });
    var seeds = typeof o.size === 'number' ? [digit, strBytes(sizeStr)] : [strBytes(sizeStr), digit];
    var chosen = '';
    var first = '';
    for (var k = 0; k < seeds.length && !chosen; k += 1) {
      var u = 'https://' + String(host).replace(/^https?:\/\//, '') + '/sora/' + sizeStr + '/' + gAbyssToken(path, seeds[k]);
      if (!first) first = u;
      try {
        var pr = await ctx.http.get(u, { headers: { 'User-Agent': G_UA, Referer: playerRef, Range: 'bytes=0-1' }, timeoutMs: 6000 });
        if (pr && pr.status >= 200 && pr.status < 300) chosen = u;
      } catch (e) { /* sonraki tohum */ }
    }
    out.push({
      url: chosen || first, server: 'Abyss', info: { quality: gQuality(order[i]), size: gBytesLabel(Number(o.size)) },
      headers: { 'User-Agent': G_UA, Referer: playerRef }, subtitles: subs
    });
  }
  return out;
}

// Ravok (FirePlayer benzeri): index.php?data=<hash>&do=getVideo
async function gRavok(ctx, url, referer) {
  var hm = /\/video\/([a-zA-Z0-9]+)/.exec(url);
  if (!hm) return [];
  var origin = gOrigin(url);
  var r = await gPost(ctx, origin + '/player/index.php?data=' + hm[1] + '&do=getVideo',
    'hash=' + hm[1] + '&r=' + encodeURIComponent(referer || ''), { referer: url, headers: { 'X-Requested-With': 'XMLHttpRequest' } });
  var d = gJson(r);
  var v = d && (d.securedLink || d.videoSource);
  return v ? [{ url: v, server: 'Ravok', info: { quality: '1080p' }, headers: { 'User-Agent': G_UA, Referer: origin + '/' }, kind: 'hls' }] : [];
}

// StreamRuby / RubyStm: POST /dl op=embed → paketli JS içindeki m3u8.
async function gRuby(ctx, url, referer) {
  var cm = /(?:embed-|\/e\/)([a-zA-Z0-9]+)/.exec(url);
  if (!cm) return [];
  var origin = gOrigin(url) || 'https://rubystm.com';
  var r = await gPost(ctx, origin + '/dl', { op: 'embed', file_code: cm[1], auto: '1', referer: referer || '' }, { referer: url });
  if (!r || r.status >= 400) return [];
  var code = gUnpack(r.text) || r.text;
  var m = /https?:\/\/[^"'\s]+\.m3u8[^"'\s]*/i.exec(code);
  return m ? [{ url: m[0], server: 'StreamRuby', info: { quality: '1080p' }, headers: { 'User-Agent': G_UA, Referer: origin + '/' }, kind: 'hls' }] : [];
}

// Çıkarıcı sonuçlarını akış nesnelerine çevirir.
function gToStreams(site, items, base) {
  base = base || {};
  return (items || []).filter(function (it) { return it && it.url && /^https?:/.test(it.url); }).map(function (it) {
    var info = it.info || {};
    return gStream(site, it.url, {
      server: it.server,
      file: info.file || base.file || '',
      size: info.size || base.size || '',
      quality: info.quality || base.quality || '',
      headers: it.headers || { 'User-Agent': G_UA },
      subtitles: it.subtitles,
      kind: it.kind
    });
  });
}

var G_TEST = {
  gAttr: gAttr, gAnchors: gAnchors, gClassBlocks: gClassBlocks, gClassText: gClassText, gForm: gForm,
  gJsRedirect: gJsRedirect, gMetaRefresh: gMetaRefresh, gJar: gJar, gQuality: gQuality, gSize: gSize, gTags: gTags,
  gHubDecode: gHubDecode, gRot13: gRot13, gPixeldrain: gPixeldrain, gUnwrap: gUnwrap, gCleanName: gCleanName,
  gHubExtract: gHubExtract, gHubCloud: gHubCloud, gVidstack: gVidstack, gDriveseed: gDriveseed, gThenaukri: gThenaukri,
  gVideoGen: gVideoGen, gWithin: gWithin, gVerify: gVerify, gUnpack: gUnpack, gAesCtr: gAesCtr,
  gAbyss: gAbyss, gAbyssToken: gAbyssToken, gAbyssCrypt: gAbyssCrypt, gRavok: gRavok, gRuby: gRuby
};

// ---- Hint indirme siteleri (HubCloud / Driveseed zincirleri) ----

function gIsTv(req) {
  return req.mediaType === 'tv' || req.mediaType === 'series';
}

function gSE(req) {
  return { s: parseInt(req.season, 10) || 1, e: parseInt(req.episode, 10) || 1 };
}

// Sezon numarası içeren arama sonucu puanı (TV'de yanlış sezonu eler).
function gSeasonOk(text, season) {
  var t = String(text || '');
  var re = /season\s*0?(\d{1,2})\b|\bS(\d{1,2})\b/gi;
  var m;
  var found = [];
  while ((m = re.exec(t))) found.push(parseInt(m[1] || m[2], 10));
  if (!found.length) return null;
  return found.indexOf(season) !== -1;
}

function gPickResult(list, req) {
  var d = req.details || {};
  var tv = gIsTv(req);
  var season = gSE(req).s;
  var best = null;
  var bestScore = 0.55;
  (list || []).forEach(function (it) {
    var name = gCleanName(it.title) || it.title;
    var sc = Math.max(
      titleScore(d.title, d.year, name, it.year === undefined ? gYear(it.title) : it.year),
      d.originalTitle ? titleScore(d.originalTitle, d.year, name, it.year === undefined ? gYear(it.title) : it.year) : 0
    );
    if (tv) {
      var ok = gSeasonOk(it.title, season);
      if (ok === false) sc -= 0.8;
      else if (ok === true) sc += 0.1;
      // dizide yıl ilk sezona aittir; sonraki sezon yılları cezalandırılmaz
      if (ok === true && sc < bestScore) sc = Math.max(sc, titleScore(d.title, null, name, null) - 0.05);
    }
    if (it.imdb && d.imdbId && it.imdb === d.imdbId) sc += 0.5;
    if (sc > bestScore) { bestScore = sc; best = it; }
  });
  return best;
}

// ---- HDHub4u ----

async function hdhubSearch(ctx, base, searchBase, q) {
  var today = new Date().toISOString().split('T')[0];
  var url = searchBase + '/collections/post/documents/search?q=' + encodeURIComponent(q) +
    '&query_by=post_title,category,stars,director,imdb_id&query_by_weights=4,2,2,2,4&sort_by=sort_by_date:desc' +
    '&limit=15&highlight_fields=none&use_cache=true&page=1&analytics_tag=' + today;
  var res = await gGet(ctx, url, { referer: base + '/search.html', headers: { Cookie: 'xla=s4t', Accept: 'application/json' } });
  var d = gJson(res);
  if (!d || !Array.isArray(d.hits)) return [];
  return d.hits.map(function (h) {
    var doc = h.document || {};
    var p = urlParts(doc.permalink || '');
    var link = p ? base + p.pathname + p.search : (doc.permalink ? base + '/' + String(doc.permalink).replace(/^\/+/, '') : '');
    return { title: doc.post_title || '', url: link, imdb: doc.imdb_id || '', year: gYear(doc.post_title) };
  }).filter(function (x) { return x.url && x.title; });
}

function hdhubLinks(html, req) {
  var tv = gIsTv(req);
  var ep = gSE(req).e;
  var h1 = /<h1[^>]*class=["'][^"']*page-title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  var isMovie = h1 ? /movie/i.test(stripTags(h1[1])) : !tv;
  var heads = [];
  var re = /<h([34])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  var m;
  while ((m = re.exec(html))) heads.push({ index: m.index, end: re.lastIndex, inner: m[2] });
  if (isMovie || !tv) {
    var links = [];
    heads.forEach(function (h) {
      gAnchors(h.inner).forEach(function (a) {
        if (/480|720|1080|2160|4K/i.test(a.text) && a.href) links.push({ url: a.href, label: a.text });
      });
    });
    gAnchors(html).forEach(function (a) {
      if (/hdstream4u|hubstream/i.test(a.href)) links.push({ url: a.href, label: a.text });
    });
    return { episodes: links, blocks: [] };
  }
  var epLinks = [];
  var blocks = [];
  var used = {};
  var epRe = /(?:EPiSODE\s*(\d+)|\bE(\d+)\b)/i;
  heads.forEach(function (h, hi) {
    var anchors = gAnchors(h.inner);
    var text = stripTags(h.inner);
    var em = epRe.exec(text);
    if (em) {
      var n = parseInt(em[1] || em[2], 10);
      // bölüm bloğu: başlıktan sonraki <hr>'ye ya da bir sonraki bölüm başlığına dek
      var stop = html.length;
      var hr = html.slice(h.end).search(/<hr\b/i);
      if (hr !== -1) stop = h.end + hr;
      for (var j = hi + 1; j < heads.length; j += 1) {
        if (epRe.test(stripTags(heads[j].inner))) { stop = Math.min(stop, heads[j].index); break; }
      }
      var seg = html.slice(h.index, stop);
      gAnchors(seg).forEach(function (a) {
        used[a.href] = 1;
        if (n === ep && a.href) epLinks.push({ url: a.href, label: a.text });
      });
      return;
    }
    if (anchors.some(function (a) { return /1080|720|4K|2160/i.test(a.text); })) {
      anchors.forEach(function (a) { if (a.href && !used[a.href]) blocks.push({ url: a.href, label: a.text }); });
    }
  });
  return { episodes: epLinks, blocks: blocks };
}

async function hdhubRun(ctx, req) {
  var bases = candidates(ctx.config, 'hdhub4u');
  if (!bases.length || !req.details) return [];
  var src = ctx.config.sources.hdhub4u || {};
  var searchBase = (src.search && src.search[0]) || 'https://search.pingora.fyi';
  var base = bases[0];
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var hits = [];
  if (d.imdbId) {
    hits = (await hdhubSearch(ctx, base, searchBase, d.imdbId)).filter(function (h) { return h.imdb === d.imdbId; });
    if (tv) hits = hits.filter(function (h) { return gSeasonOk(h.title, se.s) !== false; });
  }
  var pick = hits[0] || null;
  if (!pick) {
    var q = tv ? d.title + ' Season ' + se.s : d.title;
    pick = gPickResult(await hdhubSearch(ctx, base, searchBase, q), req);
  }
  if (!pick) return [];
  var page = await gGet(ctx, pick.url, { referer: base + '/', headers: { Cookie: 'xla=s4t' } });
  if (!page || page.status >= 400) return [];
  var found = hdhubLinks(page.text, req);
  var links = found.episodes.slice();
  if (tv && !links.length && found.blocks.length) {
    var pages = await gMapLimit(found.blocks.slice(0, 4), 2, async function (b) {
      var u = /[?&]id=|techyboy|gadgetsweb|cryptoinsights/i.test(b.url) ? await gHubRedirect(ctx, b.url) : b.url;
      if (!u) return [];
      var r = await gGet(ctx, u, { referer: pick.url });
      if (!r || r.status >= 400) return [];
      var out = [];
      var hre = /<h[345]\b[^>]*>([\s\S]*?)<\/h[345]>/gi;
      var hm;
      while ((hm = hre.exec(r.text))) {
        gAnchors(hm[1]).forEach(function (a) {
          var em = /Episode\s*(\d+)/i.exec(a.text);
          if (em && parseInt(em[1], 10) === se.e && a.href) out.push({ url: a.href, label: b.label });
        });
      }
      return out;
    });
    links = gFlat(pages);
  }
  var seen = {};
  links = links.filter(function (l) { if (seen[l.url]) return false; seen[l.url] = 1; return true; }).slice(0, 8);
  var items = await gMapLimit(links, 4, async function (l) {
    var got = await gHubExtract(ctx, l.url, pick.url, 0);
    return got.map(function (g) {
      g.info = g.info || {};
      if (!g.info.quality) g.info.quality = gQuality(l.label);
      return g;
    });
  });
  return gVerify(ctx, gToStreams('HDHub4u', gFlat(items), { file: pick.title }));
}

var hdhub4u = {
  id: 'hdhub4u',
  name: 'HDHub4u',
  types: ['movie', 'tv'],
  needsDetails: true,
  run: function (ctx, req) { return gWithin(40000, hdhubRun(ctx, req), []); }
};

// ---- 4KHDHub ----

async function fourkSearch(ctx, base, req) {
  var d = req.details;
  var tv = gIsTv(req);
  var res = await gGet(ctx, base + '/?s=' + encodeURIComponent(d.title + (d.year ? ' ' + d.year : '')), { referer: base + '/' });
  if (!res || res.status >= 400) return null;
  var best = null;
  var bestScore = 0.7;
  gClassBlocks(res.text, 'movie-card', 4000).forEach(function (b) {
    var fmt = gClassText(b.html, 'movie-card-format');
    if (fmt && !new RegExp(tv ? 'series' : 'movies?', 'i').test(fmt)) return;
    var year = parseInt(gClassText(b.html, 'movie-card-meta'), 10);
    if (d.year && !isNaN(year) && Math.abs(year - d.year) > 1) return;
    var title = gClassText(b.html, 'movie-card-title').replace(/\[.*?\]/g, '').trim();
    var sc = titleScore(d.title, null, title, null);
    var href = gAttr(b.tag, 'href') || (gAnchors(b.html)[0] || {}).href;
    if (href && sc > bestScore) { bestScore = sc; best = gAbs(href, base + '/'); }
  });
  return best;
}

async function fourkRun(ctx, req) {
  var bases = candidates(ctx.config, 'fourkhdhub');
  if (!bases.length || !req.details) return [];
  var base = bases[0];
  var tv = gIsTv(req);
  var se = gSE(req);
  var pageUrl = await fourkSearch(ctx, base, req);
  if (!pageUrl) return [];
  var page = await gGet(ctx, pageUrl, { referer: base + '/' });
  if (!page || page.status >= 400) return [];
  var items = [];
  if (tv) {
    var sTag = 'S' + gPad(se.s);
    var eTag = 'Episode-' + gPad(se.e);
    gClassBlocks(page.text, 'episode-item', 60000).forEach(function (b) {
      if (gClassText(b.html, 'episode-title').indexOf(sTag) === -1) return;
      gClassBlocks(b.html, 'episode-download-item', 6000).forEach(function (it) {
        if (stripTags(it.html).indexOf(eTag) !== -1) items.push(it.html);
      });
    });
  } else {
    gClassBlocks(page.text, 'download-item', 8000).forEach(function (it) { items.push(it.html); });
  }
  var results = await gMapLimit(items.slice(0, 8), 3, async function (html) {
    var title = gClassText(html, 'file-title') || gClassText(html, 'episode-file-title');
    var h = /\b(\d{3,4})p\b/.exec(stripTags(html));
    var info = { file: title, size: gSize(stripTags(html)), quality: h ? h[1] + 'p' : gQuality(title, '1080p') };
    var anchors = gAnchors(html);
    var cloud = anchors.filter(function (a) { return /HubCloud/i.test(a.text) || /hubcloud[./]/i.test(a.href); })[0];
    var drive = anchors.filter(function (a) { return /HubDrive/i.test(a.text) || /hubdrive[./]/i.test(a.href); })[0];
    var link = cloud || drive;
    if (!link || !link.href) return [];
    var url = link.href;
    if (!/hubcloud\.|hubdrive\./i.test(url)) url = (await gHubRedirect(ctx, url)) || url;
    var got = await gHubExtract(ctx, url, pageUrl, 1);
    return got.map(function (g) {
      g.info = Object.assign({}, info, g.info || {});
      if (!g.info.file) g.info.file = title;
      return g;
    });
  });
  return gVerify(ctx, gToStreams('4KHDHub', gFlat(results)));
}

var fourkhdhub = {
  id: 'fourkhdhub',
  name: '4KHDHub',
  types: ['movie', 'tv'],
  needsDetails: true,
  run: function (ctx, req) { return gWithin(40000, fourkRun(ctx, req), []); }
};

// ---- MoviesDrive ----

async function mdriveSearch(ctx, base, q) {
  var res = await gGet(ctx, base + '/search.php?q=' + encodeURIComponent(q), { referer: base + '/', headers: { Accept: 'application/json' }, timeoutMs: 8000 });
  var d = gJson(res);
  if (!d || !Array.isArray(d.hits)) return [];
  return d.hits.map(function (h) { return h.document || {}; });
}

// MDrive ara sayfası: search-recover API'si ya da HubCloud/GDFlix bağlantıları.
async function mdriveExpand(ctx, url) {
  var res = await gGet(ctx, url, { timeoutMs: 8000 });
  if (!res || res.status >= 400) return [];
  if (/search-recover\.php/.test(url)) {
    var q = /const\s+Q_INITIAL\s*=\s*"([^"]+)"/.exec(res.text);
    var tok = /const\s+FROM_AC_TOKEN\s*=\s*"([^"]+)"/.exec(res.text);
    if (q && tok) {
      var api = url.split('?')[0] + '?api=search&q=' + encodeURIComponent(q[1]) + '&page=1&from_ac=' + encodeURIComponent(tok[1]);
      var d = gJson(await gGet(ctx, api, { headers: { Accept: 'application/json' } }));
      if (d && Array.isArray(d.hits)) return d.hits.map(function (h) { return h.url; }).filter(Boolean);
    }
  }
  return gAnchors(res.text).map(function (a) { return a.href; }).filter(function (h) { return /hubcloud|vcloud/i.test(h); });
}

async function mdriveRun(ctx, req) {
  var bases = candidates(ctx.config, 'moviesdrive');
  if (!bases.length || !req.details) return [];
  var base = bases[0];
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var match = null;
  if (d.imdbId) match = (await mdriveSearch(ctx, base, d.imdbId)).filter(function (x) { return x.imdb_id === d.imdbId; })[0];
  if (!match && d.title) {
    var docs = await mdriveSearch(ctx, base, d.title);
    match = docs.filter(function (x) { return d.imdbId && x.imdb_id === d.imdbId; })[0] ||
      gPickResult(docs.map(function (x) { return { title: x.post_title || '', doc: x }; }), req);
    if (match && match.doc) match = match.doc;
  }
  if (!match || !match.permalink) return [];
  var href = gAbs(match.permalink, base + '/');
  var page = await gGet(ctx, href, { referer: base + '/' });
  if (!page || page.status >= 400) return [];
  var items = [];
  if (!tv) {
    var cands = [];
    var hre = /<h5\b[^>]*>([\s\S]*?)<\/h5>/gi;
    var hm;
    while ((hm = hre.exec(page.text))) gAnchors(hm[1]).forEach(function (a) { cands.push({ url: a.href, label: stripTags(hm[1]) }); });
    gAnchors(page.text).forEach(function (a) {
      if (/search-recover|hubcloud/i.test(a.href) || (/\bbtn\b/.test(gAttr('<a ' + a.tag + '>', 'class')) && /mdrive|moviesdrive/i.test(a.href))) cands.push({ url: a.href, label: a.text });
    });
    var seen = {};
    cands = cands.filter(function (c) { if (!c.url || seen[c.url]) return false; seen[c.url] = 1; return true; }).slice(0, 4);
    var lists = await gMapLimit(cands, 2, async function (c) {
      var servers = /hubcloud|vcloud/i.test(c.url) ? [c.url] : await mdriveExpand(ctx, c.url);
      var got = await gMapLimit(servers.slice(0, 3), 3, function (s) { return gHubCloud(ctx, s, href, 1); });
      return gFlat(got).map(function (g) { g.info = g.info || {}; if (!g.info.quality) g.info.quality = gQuality(c.label); return g; });
    });
    items = gFlat(lists);
  } else {
    var stag = new RegExp('Season\\s*0?' + se.s + '\\b', 'i');
    var epTag = new RegExp('\\bEp(?:isode)?\\s*0?' + se.e + '\\b', 'i');
    var h5 = /<h5\b[^>]*>([\s\S]*?)<\/h5>/gi;
    var m;
    var epPages = [];
    while ((m = h5.exec(page.text))) {
      if (!stag.test(stripTags(m[1]))) continue;
      var after = gSliceUntil(page.text, h5.lastIndex, /<h5\b/i);
      var first = gAnchors(after)[0];
      if (first && first.href) epPages.push({ url: first.href, label: stripTags(m[1]) });
    }
    var lists2 = await gMapLimit(epPages.slice(0, 4), 2, async function (p) {
      var r = await gGet(ctx, p.url, { referer: href });
      if (!r || r.status >= 400) return [];
      var out = [];
      var h = /<h5\b[^>]*>([\s\S]*?)<\/h5>/gi;
      var mm;
      while ((mm = h.exec(r.text))) {
        if (!epTag.test(stripTags(mm[1]))) continue;
        var seg = gSliceUntil(r.text, h.lastIndex, /<h5\b/i);
        gAnchors(seg).slice(0, 2).forEach(function (a) { if (a.href) out.push(a.href); });
      }
      var got = await gMapLimit(out.slice(0, 4), 2, function (s) {
        return /hubcloud|vcloud/i.test(s) ? gHubCloud(ctx, s, p.url, 1) : gHubExtract(ctx, s, p.url, 1);
      });
      return gFlat(got).map(function (g) { g.info = g.info || {}; if (!g.info.quality) g.info.quality = gQuality(p.label); return g; });
    });
    items = gFlat(lists2);
  }
  return gVerify(ctx, gToStreams('MoviesDrive', items, { file: match.post_title || '' }));
}

var moviesdrive = {
  id: 'moviesdrive',
  name: 'MoviesDrive',
  types: ['movie', 'tv'],
  needsDetails: true,
  run: function (ctx, req) { return gWithin(40000, mdriveRun(ctx, req), []); }
};

// ---- VegaMovies ----

async function vegaSearch(ctx, base, q) {
  var res = await gGet(ctx, base + '/ts-search.php?q=' + encodeURIComponent(q) + '&page=1', {
    referer: base + '/search.html?q=' + encodeURIComponent(q), headers: { Accept: 'application/json' }
  });
  var d = gJson(res);
  if (d && Array.isArray(d.hits) && d.hits.length) {
    return d.hits.map(function (h) {
      var doc = h.document || {};
      return { title: doc.post_title || '', url: gAbs(doc.permalink || '', base + '/'), imdb: doc.imdb_id || '' };
    }).filter(function (x) { return x.title && x.url; });
  }
  var r2 = await gPost(ctx, base + '/index.php?do=search', 'do=search&subaction=search&story=' + encodeURIComponent(q), { referer: base + '/' });
  if (!r2 || r2.status >= 400) return [];
  var out = [];
  var re = /<a\s+[^>]*href=["']([^"']+\.html)["'][^>]*title=["']([^"']+)["']/gi;
  var m;
  while ((m = re.exec(r2.text))) out.push({ title: decodeEntities(m[2]), url: gAbs(m[1], base + '/') });
  return out;
}

// fast-dl / pixeldrain / v-cloud / hubcloud bağlantısını doğrudan dosyaya çevirir.
async function vegaResolve(ctx, link, referer) {
  if (/fast-?dl/i.test(link)) {
    var fr = await gGet(ctx, link, { referer: referer, timeoutMs: 8000 });
    if (!fr || fr.status >= 400) return [];
    var dl = /href=["'](dl\.php\?code=[^"']+)["']/i.exec(fr.text);
    if (dl) {
      var fin = await gGet(ctx, gOrigin(link) + '/dl/' + decodeEntities(dl[1]), { referer: link, redirect: 'manual' });
      if (fin && /^https?:/.test(fin.location || '')) return [{ url: fin.location, server: 'Fast-DL' }];
    }
    var v = /var\s+(?:reurl|url)\s*=\s*["']([^"']+)["']/i.exec(fr.text);
    if (v) {
      var direct = v[1].indexOf('link=') !== -1 ? v[1].split('link=').pop() : v[1];
      direct = direct.replace(/^\(/, '').replace(/\)$/, '').trim();
      try { direct = decodeURIComponent(direct); } catch (e) { /* olduğu gibi */ }
      if (/^https?:/.test(direct)) return [{ url: direct, server: 'Fast-DL' }];
    }
    return [];
  }
  if (/pixeldrain/i.test(link)) {
    var px = gPixeldrain(link);
    return px ? [{ url: px, server: 'Pixeldrain' }] : [];
  }
  if (/hubcloud|vcloud|v-cloud/i.test(link)) return gHubCloud(ctx, link, referer, 1);
  if (/\.(mkv|mp4)(\?|$)|\.m3u8/i.test(link)) return [{ url: link, server: 'Direct' }];
  return [];
}

function vegaBlocks(html, title) {
  var out = [];
  var re = /href="([^"]*(?:nexdrive|hubcloud|fast-?dl|v-?cloud|pixeldrain)[^"]*)"/gi;
  var m;
  while ((m = re.exec(html))) {
    var pre = html.slice(Math.max(0, m.index - 800), m.index);
    var hs = [];
    var hre = /<(?:h[1-6]|p)[^>]*>([\s\S]*?(?:480p|720p|1080p|2160p|4k)[\s\S]*?)<\/(?:h[1-6]|p)>/gi;
    var hm;
    while ((hm = hre.exec(pre))) hs.push(stripTags(hm[1]));
    out.push({ url: decodeEntities(m[1]), heading: hs.length ? hs[hs.length - 1] : title });
  }
  var seen = {};
  return out.filter(function (b) { if (seen[b.url]) return false; seen[b.url] = 1; return true; });
}

async function vegaRun(ctx, req) {
  var bases = candidates(ctx.config, 'vegamovies');
  if (!bases.length || !req.details) return [];
  var base = bases[0];
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var list = await vegaSearch(ctx, base, d.title);
  var pick = (d.imdbId && list.filter(function (x) { return x.imdb === d.imdbId; })[0]) || gPickResult(list, req);
  if (!pick && d.imdbId) pick = (await vegaSearch(ctx, base, d.imdbId)).filter(function (x) { return !x.imdb || x.imdb === d.imdbId; })[0];
  if (!pick) return [];
  var page = await gGet(ctx, pick.url, { referer: base + '/' });
  if (!page || page.status >= 400) return [];
  var blocks = vegaBlocks(page.text, pick.title);
  if (tv) {
    var seasonOnly = blocks.filter(function (b) { return gSeasonOk(b.heading, se.s) === true; });
    if (seasonOnly.length) blocks = seasonOnly;
    blocks = blocks.filter(function (b) { return /nexdrive/i.test(b.url); });
  }
  var epRe = new RegExp('(?:Episode|Ep)s?\\s*[:\\-]?\\s*0?' + se.e + '\\b', 'i');
  var lists = await gMapLimit(blocks.slice(0, 3), 2, async function (b) {
    var info = { file: b.heading, size: gSize(b.heading), quality: gQuality(b.heading, '1080p') };
    if (!/nexdrive/i.test(b.url)) {
      return (await vegaResolve(ctx, b.url, pick.url)).map(function (x) { x.info = Object.assign({}, info, x.info || {}); return x; });
    }
    var nx = await gGet(ctx, b.url, { referer: pick.url });
    if (!nx || nx.status >= 400) return [];
    var area = nx.text;
    if (tv) {
      var hre = /<(h[1-6]|p)\b[^>]*>([\s\S]*?)<\/\1>/gi;
      var hm;
      var seg = '';
      while ((hm = hre.exec(nx.text))) {
        if (epRe.test(stripTags(hm[2])) && !/<a\b/i.test(hm[2])) {
          seg = gSliceUntil(nx.text, hre.lastIndex, /<h[1-6]\b[^>]*>[^<]*(?:Episode|Ep)/i);
          break;
        }
      }
      if (!seg) return [];
      area = seg;
    }
    var links = gAnchors(area).filter(function (a) { return /fast-?dl|v-?cloud|filebee|dgdrive|hubcloud|pixeldrain/i.test(a.href); }).slice(0, 2);
    var got = await gMapLimit(links, 2, async function (a) {
      return (await vegaResolve(ctx, a.href, b.url)).map(function (x) {
        x.server = x.server || a.text;
        x.info = Object.assign({}, info, x.info || {});
        return x;
      });
    });
    return gFlat(got);
  });
  return gVerify(ctx, gToStreams('VegaMovies', gFlat(lists)));
}

var vegamovies = {
  id: 'vegamovies',
  name: 'VegaMovies',
  types: ['movie', 'tv'],
  needsDetails: true,
  run: function (ctx, req) { return gWithin(40000, vegaRun(ctx, req), []); }
};

// ---- MoviesMod ----

async function modResolveLink(ctx, url, referer, req) {
  var tv = gIsTv(req);
  var ep = gSE(req).e;
  var res = await gGet(ctx, url, { referer: referer });
  if (!res || res.status >= 400) return [];
  var html = res.text;
  var anchors = gAnchors(html);
  var source = '';
  if (tv) {
    var epRe = new RegExp('Episode\\s*0?' + ep + '\\b', 'i');
    var hit = anchors.filter(function (a) { return epRe.test(a.text); })[0];
    source = hit ? hit.href : '';
  } else {
    var mb = anchors.filter(function (a) { return /maxbutton/.test(gAttr('<a ' + a.tag + '>', 'class')) || /Download/i.test(a.text); })[0];
    source = mb ? mb.href : '';
  }
  if (!source) {
    var fb = anchors.filter(function (a) { return /driveseed\.org|unblockedgames|video-seed|thenaukriadda/i.test(a.href); })[0];
    source = fb ? fb.href : '';
  }
  var finalLink = source;
  var lp = gForm(html, /lp-land/i);
  var sid = '';
  var action = '';
  if (lp && lp.fields._lp_http) {
    sid = lp.fields._lp_http;
    action = gAbs(lp.action || url, url);
  } else if (/thenaukriadda/i.test(source)) {
    var sm = /[?&]sid=([^&]+)/.exec(source);
    if (sm) {
      sid = decodeURIComponent(sm[1]);
      action = source.split('?')[0];
    } else {
      var dest0 = await gThenaukri(ctx, source);
      if (dest0) finalLink = dest0;
    }
  }
  if (sid) {
    var dest = await gThenaukri(ctx, action, { _lp_http: sid });
    if (dest) finalLink = dest;
  }
  if (!finalLink) return [];
  if (/unblockedgames|\/\/tech\.|href\.li/i.test(finalLink)) finalLink = await gHrefli(ctx, finalLink);
  if (!finalLink) return [];
  if (/driveseed|driveleech/i.test(finalLink)) return gDriveseed(ctx, finalLink);
  if (/video-seed|video-leech|video-gen/i.test(finalLink)) {
    var v = await gVideoGen(ctx, finalLink, url);
    return v ? [{ url: v, server: 'VideoSeed', info: {} }] : [];
  }
  var direct = gUnwrap(finalLink);
  return direct ? [{ url: direct, server: 'Direct', info: {} }] : [];
}

async function modRun(ctx, req) {
  var bases = candidates(ctx.config, 'moviesmod');
  if (!bases.length || !req.details) return [];
  var base = bases[0].replace(/\/$/, '');
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var findPost = async function (q) {
    var r = await gGet(ctx, base + '/search/' + encodeURIComponent(tv ? q + ' ' + se.s : q), { referer: base + '/', timeoutMs: 8000 });
    if (!r || r.status >= 400) return null;
    var list = [];
    var are = /<article\b[\s\S]*?<\/article>/gi;
    var am;
    while ((am = are.exec(r.text))) {
      var a = gAnchors(am[0]).filter(function (x) { return x.href; })[0];
      if (!a) continue;
      var t = gAttr('<a ' + a.tag + '>', 'title') || a.text || stripTags(am[0]);
      list.push({ title: t, url: a.href });
    }
    return gPickResult(list, req);
  };
  var post = await findPost(d.title);
  if (!post && d.imdbId) post = await findPost(d.imdbId);
  if (!post) return [];
  var page = await gGet(ctx, post.url, { referer: base + '/' });
  if (!page || page.status >= 400) return [];
  var at = page.text.search(/class=["'][^"']*thecontent/i);
  var content = at === -1 ? page.text : page.text.slice(at);
  var hTag = tv ? 'h3' : 'h4';
  var qRe = new RegExp((tv ? '(?:S0?' + se.s + '|Season\\s*' + se.s + ')' : '') + '.*(480p|720p|1080p|2160p)', 'i');
  var aWord = tv ? /Episode/i : /Download/i;
  var hre = new RegExp('<' + hTag + '\\b[^>]*>([\\s\\S]*?)<\\/' + hTag + '>', 'gi');
  var hm;
  var entries = [];
  while ((hm = hre.exec(content))) {
    var txt = stripTags(hm[1]);
    if (!qRe.test(txt) || /MoviesMod/i.test(txt)) continue;
    var after = gSliceUntil(content, hre.lastIndex, new RegExp('<' + hTag + '\\b', 'i'));
    var a = gAnchors(after).filter(function (x) { return aWord.test(x.text); })[0];
    if (!a || !a.href) continue;
    var nh = a.href;
    if (nh.indexOf('=') !== -1) nh = nh.slice(nh.indexOf('=') + 1);
    try { if (/^https?%3A/i.test(nh)) nh = decodeURIComponent(nh); } catch (e) { /* olduğu gibi */ }
    entries.push({ url: nh, quality: gQuality(txt), label: txt });
  }
  var lists = await gMapLimit(entries.slice(0, 2), 2, async function (en) {
    var got = await modResolveLink(ctx, en.url, post.url, req);
    return got.map(function (g) {
      g.info = g.info || {};
      if (!g.info.quality) g.info.quality = en.quality;
      if (!g.info.file) g.info.file = en.label;
      return g;
    });
  });
  var items = gFlat(lists).map(function (it) {
    if (/^https?%3A/i.test(it.url)) { try { it.url = decodeURIComponent(it.url); } catch (e) { /* atla */ } }
    return it;
  });
  return gVerify(ctx, gToStreams('MoviesMod', items));
}

var moviesmod = {
  id: 'moviesmod',
  name: 'MoviesMod',
  types: ['movie', 'tv'],
  needsDetails: true,
  run: function (ctx, req) { return gWithin(40000, modRun(ctx, req), []); }
};

// ---- UHDMovies ----

function uhdParseLinks(html, base, req) {
  var tv = gIsTv(req);
  var se = gSE(req);
  var links = [];
  var re = /<a\b[^>]*class=["'][^"']*(?:maxbutton-download-g-drive|maxbutton-gdrive-episode)[^"']*["'][^>]*>/gi;
  var anchors = [];
  var m;
  while ((m = re.exec(html))) {
    var close = html.indexOf('</a>', re.lastIndex);
    anchors.push({ index: m.index, end: close === -1 ? re.lastIndex : close + 4, tag: m[0], inner: stripTags(html.slice(re.lastIndex, close === -1 ? re.lastIndex + 250 : close)) });
  }
  var curSeason = null;
  var curLabel = '';
  for (var i = 0; i < anchors.length; i += 1) {
    var an = anchors[i];
    var href = gAttr(an.tag, 'href');
    if (!href || /^javascript:/i.test(href) || href === '#') continue;
    var start = i === 0 ? Math.max(0, an.index - 1500) : anchors[i - 1].end;
    var gap = stripTags(html.slice(start, an.index));
    if (!tv) {
      var sizeRe = /\[\s*[\d.,]+\s*(?:TB|GB|MB)\s*\]/gi;
      var last = null;
      var sm;
      while ((sm = sizeRe.exec(gap))) last = sm;
      var label = gap.slice(last ? Math.max(0, last.index - 260) : Math.max(0, gap.length - 320));
      links.push({ url: gAbs(href, base + '/'), label: label });
      continue;
    }
    var sr = /SEASON\s*0?(\d{1,2})\b|\bS(\d{2})(?:E\d{2})?\b/gi;
    var sx;
    var lastS = null;
    while ((sx = sr.exec(gap))) lastS = parseInt(sx[1] || sx[2], 10);
    if (lastS !== null) curSeason = lastS;
    if (gQuality(gap) && /[\d.,]+\s*(?:TB|GB|MB)/i.test(gap)) curLabel = gap.slice(-180);
    var em = /Episode\s*(\d+)/i.exec(an.inner);
    if (!em || /zip|pack/i.test(an.inner)) continue;
    if (parseInt(em[1], 10) !== se.e) continue;
    if (curSeason !== null && curSeason !== se.s) continue;
    links.push({ url: gAbs(href, base + '/'), label: curLabel || gap.slice(-180) });
  }
  var seen = {};
  links = links.filter(function (l) { if (seen[l.url]) return false; seen[l.url] = 1; return true; });
  links.sort(function (a, b) { return qualityRank(gQuality(b.label)) - qualityRank(gQuality(a.label)); });
  return links.slice(0, 6);
}

async function uhdRun(ctx, req) {
  var bases = candidates(ctx.config, 'uhdmovies');
  if (!bases.length || !req.details) return [];
  var base = bases[0].replace(/\/$/, '');
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var search = async function (q) {
    var r = await gGet(ctx, base + '/?s=' + encodeURIComponent(q), { referer: base + '/' });
    if (!r || r.status >= 400) return [];
    var out = [];
    var are = /<article[^>]*class="[^"]*gridlove-post[^"]*"[\s\S]*?<\/article>/gi;
    var am;
    while ((am = are.exec(r.text))) {
      var lm = /<a[^>]+href="([^"]+)"[^>]*title="([^"]*)"/i.exec(am[0]) ||
        /<h1[^>]*class="sanket"[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(am[0]);
      if (lm) out.push({ url: lm[1], title: stripTags(lm[2] || lm[1]) });
    }
    return out;
  };
  var q = tv ? d.title + ' Season ' + se.s : d.title + (d.year ? ' ' + d.year : '');
  var post = gPickResult(await search(q), req);
  if (!post) post = gPickResult(await search(d.title), req);
  if (!post) return [];
  var page = await gGet(ctx, post.url, { referer: base + '/' });
  if (!page || page.status >= 400) return [];
  var links = uhdParseLinks(page.text, base, req);
  var got = await gMapLimit(links, 3, async function (l) {
    var dest = l.url;
    if (/thenaukriadda\./i.test(dest)) dest = await gThenaukri(ctx, dest);
    if (!dest) return [];
    var info = { file: l.label, size: gSize(l.label), quality: gQuality(l.label) };
    if (/driveseed\.|driveleech\./i.test(dest)) {
      return (await gDriveseed(ctx, dest)).map(function (x) { x.info = Object.assign({}, info, x.info || {}); return x; });
    }
    var v = /video-seed|video-gen/i.test(dest) ? await gVideoGen(ctx, dest, l.url) : gUnwrap(dest);
    return v ? [{ url: v, server: 'Drive', info: info }] : [];
  });
  return gVerify(ctx, gToStreams('UHDMovies', gFlat(got)));
}

var uhdmovies = {
  id: 'uhdmovies',
  name: 'UHDMovies',
  types: ['movie', 'tv'],
  needsDetails: true,
  run: function (ctx, req) { return gWithin(40000, uhdRun(ctx, req), []); }
};

// ---- MultiMovies ----

async function multiRun(ctx, req) {
  var bases = candidates(ctx.config, 'multimovies');
  if (!bases.length || !req.details) return [];
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var base = bases[0].replace(/\/$/, '');
  var probe = await gGet(ctx, base + '/', { timeoutMs: 6000 }).catch(function () { return null; });
  if (probe && probe.finalUrl) base = gOrigin(probe.finalUrl) || base;
  var res = await gGet(ctx, base + '/search?q=' + encodeURIComponent(String(d.title).toLowerCase()), { referer: base + '/' });
  if (!res || res.status >= 400) return [];
  var want = tv ? 'tv' : 'movie';
  var list = [];
  var re = /data-save-title="([^"]+)"/gi;
  var m;
  while ((m = re.exec(res.text))) {
    try {
      var it = JSON.parse(decodeEntities(m[1]));
      if (it && it.type === want && it.url) list.push({ title: it.title || it.name || '', year: it.year ? parseInt(it.year, 10) : null, url: it.url });
    } catch (e) { /* atla */ }
  }
  var pick = gPickResult(list, req);
  if (!pick) return [];
  var watch = base + pick.url + (tv ? '/season/' + se.s + '/episode/' + se.e : '');
  var page = await gGet(ctx, watch, { referer: base + '/' });
  if (!page || page.status >= 400) return [];
  var out = [];
  var cre = /<button[^>]+class="server-chip[^"]*"[^>]*data-url="([^"]+)"[^>]*>([\s\S]*?)<\/button>/gi;
  var cm;
  while ((cm = cre.exec(page.text))) {
    var u = decodeEntities(decodeEntities(cm[1]));
    var srcm = /src=["']?([^"'\s>]+)/i.exec(u);
    if (srcm) u = srcm[1];
    u = u.trim();
    if (!/^https?:/.test(u)) continue;
    if (!/\.(m3u8|mp4|mkv)([?#]|$)/i.test(u)) continue;
    var name = /class="server-name">([^<]+)</i.exec(cm[2]);
    var badge = /class="server-badge">([^<]+)</i.exec(cm[2]);
    out.push(gStream('MultiMovies', u, {
      server: name ? name[1].trim() : 'Server',
      quality: gQuality(badge ? badge[1] : '', '1080p'),
      headers: { 'User-Agent': G_UA, Referer: base + '/' },
      language: 'hi'
    }));
  }
  return out;
}

var multimovies = {
  id: 'multimovies',
  name: 'MultiMovies',
  types: ['movie', 'tv'],
  needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, multiRun(ctx, req), []); }
};

// ---- HDPlay4u ----

function hdplayUnseal(raw, key) {
  if (!raw || String(raw).indexOf('pa!~') !== 0) return raw || '';
  var b = base64Bytes(String(raw).slice(4));
  var out = '';
  for (var i = 0; i < b.length; i += 1) out += String.fromCharCode(b[i] ^ key.charCodeAt(i % key.length));
  return out;
}

async function hdplayRun(ctx, req) {
  var bases = candidates(ctx.config, 'hdplay4u');
  if (!bases.length || !req.details) return [];
  var base = bases[0].replace(/\/$/, '');
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var headers = { Origin: base };
  var url = '';
  var html = '';
  if (d.imdbId) {
    url = tv ? base + '/series/' + d.imdbId + '/s-' + gPad(se.s) + '/ep-' + gPad(se.e) : base + '/watch/' + d.imdbId;
    var r = await gGet(ctx, url, { referer: base + '/', headers: headers });
    if (r && r.status < 400) html = r.text;
  }
  if (!html && d.title) {
    var s = await gGet(ctx, base + '/?q=' + encodeURIComponent(d.title), { referer: base + '/', headers: headers });
    var mm = s && new RegExp('href="(/' + (tv ? 'series' : 'watch') + '/tt\\d+)"', 'i').exec(s.text || '');
    if (mm) {
      url = base + mm[1] + (tv ? '/s-' + gPad(se.s) + '/ep-' + gPad(se.e) : '');
      var r2 = await gGet(ctx, url, { referer: base + '/', headers: headers });
      if (r2 && r2.status < 400) html = r2.text;
    }
  }
  if (!html) return [];
  var km = /window\.__PA_SEAL_KEY__\s*=\s*["']([^"']+)["']/.exec(html);
  var key = km ? km[1] : 'pa4u-stream-seal-v1';
  var pm = /window\.__PA_PLAY__\s*=\s*(\{[\s\S]*?\});/.exec(html);
  if (!pm) return [];
  var play;
  try { play = JSON.parse(pm[1]); } catch (e) { return []; }
  if (!play || !Array.isArray(play.streams)) return [];
  var out = [];
  play.streams.forEach(function (s, i) {
    if (!s) return;
    var u = hdplayUnseal(s.m3u8_url || s.m3u8_path || '', key);
    if (!/^https?:/.test(u)) return;
    var quals = (s.qualities || []).map(function (q) { return q && (q.label || q.slug); }).join(' ');
    var langs = (s.languages || []).map(function (l) { return l && (l.code || l.name); }).filter(Boolean)
      .map(function (c) { return langLabel(c); });
    out.push(gStream('HDPlay4u', u, {
      server: s.label || s.print_name || ('Server ' + (i + 1)),
      quality: gQuality(quals, '1080p'),
      audio: langs.length ? langs.join(' + ') + ' Audio' : '',
      headers: { 'User-Agent': G_UA, Referer: base + '/', Origin: base },
      kind: 'hls',
      language: 'hi'
    }));
  });
  return out;
}

var hdplay4u = {
  id: 'hdplay4u',
  name: 'HDPlay4u',
  types: ['movie', 'tv'],
  needsDetails: true,
  run: function (ctx, req) { return gWithin(25000, hdplayRun(ctx, req), []); }
};

ADAPTERS.push(hdhub4u, fourkhdhub, moviesdrive, vegamovies, moviesmod, uhdmovies, multimovies, hdplay4u);

// ---- Hint parti 2: Stremio uç noktaları, KMMovies, 4KHDClub, çizgi/anime (Hintçe dublaj) ----

var G_INDIAN = { hi: 'hindi', ta: 'tamil', te: 'telugu', ml: 'malayalam', kn: 'kannada', bn: 'bengali' };

// Animasyon türü (TMDB 16); tür bilinmiyorsa engellemez.
function gAnim(req) {
  var g = req.details && req.details.genreIds;
  if (!Array.isArray(g)) return true;
  return g.indexOf(16) !== -1;
}

function gStremioPath(req) {
  var se = gSE(req);
  return gIsTv(req) ? 'series/' + req.details.imdbId + ':' + se.s + ':' + se.e : 'movie/' + req.details.imdbId;
}

// ---- DesiFlix (Stremio akış uç noktası) ----

async function desiRun(ctx, req) {
  var bases = candidates(ctx.config, 'desiflix');
  if (!bases.length || !req.details || !req.details.imdbId) return [];
  var base = bases[0].replace(/\/$/, '');
  var d = gJson(await gGet(ctx, base + '/stream/' + gStremioPath(req) + '.json', { headers: { Accept: 'application/json' } }));
  if (!d || !Array.isArray(d.streams)) return [];
  var seen = {};
  var out = [];
  d.streams.forEach(function (s) {
    if (!s || !s.url || seen[s.url] || !/^https?:/.test(s.url)) return;
    seen[s.url] = 1;
    var text = (s.title || '') + ' ' + (s.name || '') + ' ' + s.url;
    out.push(gStream('DesiFlix', s.url, {
      file: text, size: gSize(text), quality: gQuality(text, '1080p'),
      headers: { 'User-Agent': G_UA, Referer: base + '/' }, language: 'hi'
    }));
  });
  return out;
}

var desiflix = {
  id: 'desiflix', name: 'DesiFlix', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(20000, desiRun(ctx, req), []); }
};

// ---- Einthusan (dil başına Stremio uç noktası → CDN MP4) ----

async function einResolveProxy(ctx, url) {
  var r = await gGet(ctx, url, { referer: url, timeoutMs: 8000 });
  if (!r || r.status >= 400) return '';
  var fin = r.finalUrl || url;
  if (/\.(m3u8|mp4|mkv)/i.test(fin) && fin !== url) return fin;
  var ct = String((r.headers && r.headers['content-type']) || '');
  if (/text\/plain/.test(ct)) return String(r.text || '').trim();
  if (/json/.test(ct)) {
    var j = gJson(r);
    return j ? (j.url || j.stream || j.src || '') : '';
  }
  return fin;
}

async function einRun(ctx, req) {
  var bases = candidates(ctx.config, 'einthusan');
  var d = req.details;
  if (!bases.length || !d || !d.imdbId) return [];
  var lang = G_INDIAN[d.originalLanguage];
  if (!lang) return [];
  var base = bases[0].replace(/\/$/, '');
  var src = ctx.config.sources.einthusan || {};
  var cdn = (src.cdn && src.cdn[0]) || 'https://cdn1.einthusan.io';
  var cdnHd = (src.cdn && src.cdn[1]) || 'https://cdn2.einthusan.io';
  var se = gSE(req);
  var langs = lang === 'hindi' ? ['hindi'] : [lang, 'hindi'];
  var lists = await Promise.all(langs.map(async function (l) {
    var path = gIsTv(req) ? 'series/' + d.imdbId + ':' + gPad(se.s) + ':' + gPad(se.e) : 'movie/' + d.imdbId;
    var j = gJson(await gGet(ctx, base + '/' + l + '/stream/' + path + '.json', { headers: { Accept: 'application/json' } }));
    var items = (j && Array.isArray(j.streams)) ? j.streams.filter(function (s) {
      return s && typeof s.url === 'string' && /^https/.test(s.url) && !s.externalUrl && s.url.indexOf('github.com') === -1;
    }) : [];
    var out = [];
    for (var i = 0; i < items.length && i < 3; i += 1) {
      var u = items[i].url;
      if (/workers\.dev|[?&]url=/.test(u)) u = await einResolveProxy(ctx, u);
      var idm = /\/content\/[DB]([^.]+)\.mp4/.exec(u || '');
      if (!idm) continue;
      var q = (u.split('?')[1] || '').replace(/&amp;/g, '&');
      var label = l.charAt(0).toUpperCase() + l.slice(1);
      if (l === 'hindi') {
        var hd = cdnHd + '/etv/content/B' + idm[1] + '.mp4?' + q;
        if (await gProbe(ctx, hd)) out.push(gStream('Einthusan', hd, { quality: '1080p', server: label, headers: { 'User-Agent': G_UA }, language: 'hi', kind: 'mp4' }));
      }
      out.push(gStream('Einthusan', cdn + '/etv/content/D' + idm[1] + '.mp4?' + q, { quality: '480p', server: label, headers: { 'User-Agent': G_UA }, language: 'hi', kind: 'mp4' }));
    }
    return out;
  }));
  return gFlat(lists);
}

var einthusan = {
  id: 'einthusan', name: 'Einthusan', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(25000, einRun(ctx, req), []); }
};

// ---- KMMovies (magiclinks → R2 / Pixeldrain / Skydrop / HubCloud) ----

function gSleep(ms) {
  return new Promise(function (r) { setTimeout(r, ms); });
}

function kmIsFile(u) {
  return !!u && !/skydrop\.|flexplayer\.|magiclinks\.lol|kmmovies\.|kmphotos\.cv\/(online|download99)\.php|hubcloud\.|gdtot\.|gamerxyt\.com|pixeldrain\.com\/u\/|gofile\.io/i.test(u);
}

// Skydrop: download.php (çerez) → POST /resolve/ (JSON ready_url) → hazır sayfa → POST /fetch/ (302 → dosya)
async function kmSkydrop(ctx, skyUrl, referer) {
  var origin = gOrigin(skyUrl);
  if (!origin) return '';
  var pm = /^https?:\/\/[^/]+((?:\/[^/]+)*?)(?:\/download\.php|\/id\/)/i.exec(skyUrl);
  var prefix = pm ? pm[1] : '';
  var jar = gJar();
  var land = await gGet(ctx, skyUrl, { jar: jar, referer: referer });
  var landing = (land && land.finalUrl) || skyUrl;
  var ready = '';
  for (var n = 0; n < 5 && !ready; n += 1) {
    var r = await gPost(ctx, origin + prefix + '/resolve/', '', { jar: jar, referer: landing, headers: { Origin: origin } });
    if (!r) break;
    if (r.status === 429 || r.status === 503) { await gSleep(2500); continue; }
    var j = gJson(r);
    if (j && j.ready_url) { ready = j.ready_url; break; }
    if (j && (j.pending || j.busy)) { await gSleep(Math.min(j.poll_after_ms || j.retry_after_ms || 2500, 5000)); continue; }
    break;
  }
  if (!ready) return '';
  if (/^https?:/.test(ready) && ready.indexOf('skydrop') === -1 && kmIsFile(ready)) return ready;
  var readyAbs = /^https?:/.test(ready) ? ready : (ready.charAt(0) === '/' ? origin + ready : origin + prefix + '/' + ready);
  var pg = await gGet(ctx, readyAbs, { jar: jar, referer: landing });
  var f = await gPost(ctx, origin + prefix + '/fetch/', '', { jar: jar, referer: (pg && pg.finalUrl) || readyAbs, headers: { Origin: origin }, redirect: 'manual' });
  if (!f) return '';
  if (f.location) {
    var loc = gAbs(f.location, origin + '/');
    return kmIsFile(loc) ? loc : '';
  }
  return f.finalUrl && f.finalUrl !== origin + prefix + '/fetch/' && kmIsFile(f.finalUrl) ? f.finalUrl : '';
}

async function kmW3(ctx, w3, referer) {
  var r = await gGet(ctx, w3.url, { referer: referer });
  if (!r || r.status >= 400) return [];
  var html = r.text;
  var info = { quality: w3.quality, size: w3.size, file: w3.label };
  var out = [];
  var watch = /https:\/\/z1\.kmphotos\.cv\/online\.php\?file=[^"'\s<]+/.exec(html);
  if (!watch) {
    var wa = gAnchors(html).filter(function (a) { return /WATCH ONLINE/i.test(a.text); })[0];
    if (wa) watch = [wa.href];
  }
  if (watch) {
    var w = await gGet(ctx, decodeEntities(watch[0]), { referer: w3.url });
    var vm = /window\.VIDEO_URL\s*=\s*"([^"]+)"/.exec(w && w.text || '');
    if (vm) out.push({ url: vm[1].replace(/\\\//g, '/'), server: 'R2', info: info });
  }
  var d99 = /https:\/\/z1\.kmphotos\.cv\/download99\.php\?file=[^"'\s<]+/.exec(html);
  if (d99 && !out.length) {
    var dp = await gGet(ctx, decodeEntities(d99[0]), { referer: w3.url });
    var links = [];
    var re = /href="([^"]+)"/gi;
    var m;
    while ((m = re.exec(dp && dp.text || ''))) {
      var u = decodeEntities(m[1]);
      if (u.indexOf('dl=') === -1) continue;
      if (!/^https?:/.test(u)) u = 'https://z1.kmphotos.cv' + (u.charAt(0) === '/' ? u : '/download99.php' + u);
      if (links.indexOf(u) === -1) links.push(u);
    }
    links.sort(function (a, b) { return (a.indexOf('dl=r2') !== -1 ? 0 : 1) - (b.indexOf('dl=r2') !== -1 ? 0 : 1); });
    for (var i = 0; i < links.length && i < 2 && !out.length; i += 1) {
      var lr = await gGet(ctx, links[i], { referer: d99[0], redirect: 'manual' });
      var loc = lr && (lr.location ? gAbs(lr.location, links[i]) : (lr.finalUrl !== links[i] ? lr.finalUrl : ''));
      if (loc && kmIsFile(loc)) out.push({ url: loc, server: 'R2', info: info });
    }
  }
  var px = /https:\/\/pixeldrain\.com\/u\/([A-Za-z0-9]+)/.exec(html);
  if (px) out.push({ url: 'https://pixeldrain.com/api/file/' + px[1] + '?download', server: 'Pixeldrain', info: info });
  if (!out.length) {
    var sky = /(https:\/\/w\d+\.skydrop\.[a-z]+\/download\.php\?id=[^"'\s<]+)/.exec(html);
    if (sky) {
      var sd = await kmSkydrop(ctx, decodeEntities(sky[1]), w3.url);
      if (sd) out.push({ url: sd, server: 'Drive', info: info });
    }
  }
  if (!out.length) {
    var hc = gAnchors(html).filter(function (a) { return /HUBCLOUD/i.test(a.text) || /hubcloud\./i.test(a.href); })[0];
    if (hc) (await gHubCloud(ctx, hc.href, w3.url, 1)).forEach(function (x) { x.info = Object.assign({}, info, x.info); out.push(x); });
  }
  return out;
}

function kmParseDetail(html, pageUrl) {
  var out = { w3: [], episodes: [], kmcloud: [] };
  var um = /(?:^|[-/])s(\d{1,2})(?:-s\d{1,2})?(?=[-/]|$)/i.exec(String(pageUrl || ''));
  var startS = um ? parseInt(um[1], 10) : null;
  var marks = [];
  var mre = /data-type="(?:episodes|combined|zip)-(\d+)"/gi;
  var mk;
  while ((mk = mre.exec(html))) marks.push({ index: mk.index, num: parseInt(mk[1], 10) });
  var seen = {};
  var re = /<a[^>]+href="(https:\/\/(?:w3|episodes)\.magiclinks\.lol\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(html))) {
    var url = decodeEntities(m[1]);
    if (seen[url]) continue;
    seen[url] = 1;
    var label = stripTags(m[2]).slice(0, 120);
    var last = null;
    marks.forEach(function (x) { if (x.index < m.index) last = x.num; });
    var item = { url: url, label: label, quality: gQuality(label + ' ' + url, 'HD'), size: gSize(label), season: last === null || startS === null ? null : startS + last };
    if (/\/\/w3\./.test(url)) out.w3.push(item); else out.episodes.push(item);
  }
  var kre = /<a[^>]+href="(https:\/\/[a-z0-9.-]*kmcloud\.[a-z]+\/s\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  while ((m = kre.exec(html))) {
    var ku = decodeEntities(m[1]);
    if (seen[ku]) continue;
    seen[ku] = 1;
    var kl = stripTags(m[2]).slice(0, 120);
    out.kmcloud.push({ url: ku, label: kl, quality: gQuality(kl + ' ' + ku, 'HD'), size: gSize(kl) });
  }
  return out;
}

async function kmSearch(ctx, base, req) {
  var d = req.details;
  var list = [];
  var wp = gJson(await gGet(ctx, base + '/wp-json/wp/v2/posts?search=' + encodeURIComponent(d.title) + '&per_page=20&_fields=id,title,link', { headers: { Accept: 'application/json' } }));
  if (Array.isArray(wp)) {
    wp.forEach(function (p) {
      var t = p && p.title && (p.title.rendered || p.title);
      if (t && p.link) list.push({ title: stripTags(String(t)), url: p.link });
    });
  }
  var pick = gPickResult(list, req);
  if (pick) return pick;
  var r = await gGet(ctx, base + '/search/' + encodeURIComponent(d.title) + '/', { referer: base + '/' });
  var re = /<article[^>]*aria-label="([^"]*)"[^>]*>[\s\S]*?<a[^>]+href="([^"]+)"/gi;
  var m;
  list = [];
  while ((m = re.exec(r && r.text || ''))) {
    if (/\/(category|tag|page|author)\//.test(m[2])) continue;
    list.push({ title: decodeEntities(m[1]), url: decodeEntities(m[2]) });
  }
  return gPickResult(list, req);
}

async function kmRun(ctx, req) {
  var bases = candidates(ctx.config, 'kmmovies');
  if (!bases.length || !req.details) return [];
  var tv = gIsTv(req);
  var se = gSE(req);
  var post = null;
  var base = '';
  for (var b = 0; b < bases.length && !post; b += 1) {
    base = bases[b].replace(/\/$/, '');
    post = await kmSearch(ctx, base, req);
  }
  if (!post) return [];
  var page = await gGet(ctx, post.url, { referer: base + '/' });
  if (!page || page.status >= 400) return [];
  var parsed = kmParseDetail(page.text, post.url);
  var items = [];
  if (tv) {
    var selRe = new RegExp('(?:^|[-/])s0?' + se.s + '(?:[-/]|$)', 'i');
    var seenQ = {};
    var pages = parsed.episodes.filter(function (w) { return selRe.test(w.url); })
      .sort(function (a, b) { return qualityRank(b.quality) - qualityRank(a.quality); })
      .filter(function (w) { if (seenQ[w.quality]) return false; seenQ[w.quality] = 1; return true; }).slice(0, 3);
    var got = await gMapLimit(pages, 2, async function (pg) {
      var r = await gGet(ctx, pg.url, { referer: post.url });
      var parts = String(r && r.text || '').split(/<div class="ep-row"/i);
      for (var i = 1; i < parts.length; i += 1) {
        var nm = /<span class="ep-name">\s*Episode\s*0?(\d+)/i.exec(parts[i]);
        if (!nm || parseInt(nm[1], 10) !== se.e) continue;
        var info = { quality: pg.quality, size: pg.size, file: pg.label };
        var sk = /(https:\/\/w\d+\.skydrop\.[a-z]+\/download\.php\?id=[^"'\s<]+)/.exec(parts[i]);
        if (sk) {
          var u = await kmSkydrop(ctx, decodeEntities(sk[1]), pg.url);
          return u ? [{ url: u, server: 'Skydrop', info: info }] : [];
        }
        var fm = /href="(https?:\/\/[^"]+\.(?:mkv|mp4)[^"]*)"/i.exec(parts[i]);
        return fm && kmIsFile(fm[1]) ? [{ url: decodeEntities(fm[1]), server: 'Direct', info: info }] : [];
      }
      return [];
    });
    items = gFlat(got);
  } else {
    var order = { '2160p': 0, '1080p': 1, '1440p': 2, '720p': 3, '480p': 4 };
    var w3 = parsed.w3.slice().sort(function (a, b) {
      return (order[a.quality] === undefined ? 5 : order[a.quality]) - (order[b.quality] === undefined ? 5 : order[b.quality]);
    }).slice(0, 4);
    items = gFlat(await gMapLimit(w3, 2, function (w) { return kmW3(ctx, w, post.url); }));
    if (!items.length) {
      var km = await gMapLimit(parsed.kmcloud.slice(0, 3), 2, async function (k) {
        var r = await gGet(ctx, k.url, { referer: post.url });
        if (!r || r.status >= 400) return [];
        var ct = String((r.headers && r.headers['content-type']) || '');
        var u = '';
        if (/video\/|octet-stream/.test(ct)) u = r.finalUrl !== k.url ? r.finalUrl : '';
        else {
          var vm = /window\.VIDEO_URL\s*=\s*"([^"]+)"/.exec(r.text);
          var hm = /href="(https?:\/\/[^"]+\.(?:mkv|mp4|webm)[^"]*)"/i.exec(r.text);
          u = vm ? vm[1] : (hm ? decodeEntities(hm[1]) : (r.finalUrl !== k.url ? r.finalUrl : ''));
        }
        return u && kmIsFile(u) ? [{ url: u, server: 'KMCloud', info: { quality: k.quality, size: k.size, file: k.label } }] : [];
      });
      items = gFlat(km);
    }
  }
  return gToStreams('KMMovies', items);
}

var kmmovies = {
  id: 'kmmovies', name: 'KMMovies', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(45000, kmRun(ctx, req), []); }
};

// ---- 4K-HD.Club (TakeFile) ----

// Yönlendirmeleri elle izleyen GET (çerez kavanozuyla).
async function gFollow(ctx, url, jar, referer, depth) {
  depth = depth || 0;
  if (depth > 4) return null;
  var r = await gGet(ctx, url, { jar: jar, referer: referer, redirect: 'manual' });
  if (!r) return null;
  if (r.status >= 300 && r.status < 400) {
    if (!r.location) return null;
    var next = gAbs(r.location, url);
    return next && next !== url ? gFollow(ctx, next, jar, referer, depth + 1) : null;
  }
  return r.status >= 400 ? null : r;
}

async function takefileResolve(ctx, pageUrl, referer) {
  for (var attempt = 0; attempt < 2; attempt += 1) {
    var jar = gJar();
    jar.set('lang', 'english');
    jar.set('ref_url', encodeURIComponent(referer || ''));
    var page = await gFollow(ctx, pageUrl, jar, referer);
    if (!page || /msgp-card|captcha (is )?required|download-limit/i.test(page.text)) continue;
    var f = gForm(page.text) || { fields: {} };
    var fields = {
      op: f.fields.op || 'download2',
      id: f.fields.id || (/takefile\.link\/([^/]+)\//i.exec(pageUrl) || [])[1] || '',
      rand: f.fields.rand || '', referer: f.fields.referer || referer || '',
      method_free: f.fields.method_free || '', method_premium: f.fields.method_premium || ''
    };
    if (!fields.id) return '';
    var r = await gPost(ctx, pageUrl, fields, { jar: jar, referer: referer, redirect: 'manual', headers: { Origin: gOrigin(pageUrl), Range: 'bytes=0-1' } });
    if (r && r.location) {
      var abs = gAbs(r.location, pageUrl);
      if (abs && abs !== pageUrl && !/\.html(\?|#|$)|\/folder\//i.test(abs)) return abs;
    }
    if (r && r.finalUrl && r.finalUrl !== pageUrl && /takefile\.link\/d\/|\.(mkv|mp4|m4v|webm)(\?|$)/i.test(r.finalUrl)) return r.finalUrl;
  }
  return '';
}

function takefileEpisode(name) {
  var s = String(name || '');
  var m = /S(\d{1,2})[.\s_-]*E(\d{1,3})/i.exec(s);
  if (m) return { s: parseInt(m[1], 10), e: parseInt(m[2], 10) };
  m = /\bE[Pp]?[.\s_-]*(\d{1,3})\b/.exec(s) || /\bepisode[.\s_-]*(\d{1,3})\b/i.exec(s);
  return m ? { s: null, e: parseInt(m[1], 10) } : null;
}

async function hdclubRun(ctx, req) {
  var bases = candidates(ctx.config, 'fourkhdclub');
  if (!bases.length || !req.details) return [];
  var base = bases[0].replace(/\/$/, '');
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var queries = [tv ? d.title + ' Season ' + se.s : d.title + (d.year ? ' ' + d.year : ''), d.title];
  var post = null;
  for (var qi = 0; qi < queries.length && !post; qi += 1) {
    var r = await gGet(ctx, base + '/index.php?do=search&subaction=search&story=' + encodeURIComponent(queries[qi]), { referer: base + '/' });
    var list = [];
    String(r && r.text || '').split('<div class="main-news">').slice(1).forEach(function (block) {
      var lm = /<a href="([^"]+)" class="main-news-image"/i.exec(block) || /<a class="main-news-image"[^>]*href="([^"]+)"/i.exec(block);
      var tm = /<div class="main-news-title">\s*<a[^>]*>([\s\S]*?)<\/a>/i.exec(block);
      if (lm && tm) list.push({ url: gAbs(lm[1], base + '/'), title: stripTags(tm[1]) });
    });
    post = gPickResult(list, req);
  }
  if (!post) return [];
  var page = await gGet(ctx, post.url, { referer: base + '/' });
  if (!page || page.status >= 400) return [];
  var links = [];
  gAnchors(page.text).forEach(function (a) {
    if (/\bdwlink\b/.test(gAttr('<a ' + a.tag + '>', 'class')) && /^https?:/.test(a.href) && links.indexOf(a.href) === -1) links.push(a.href);
  });
  var cands = [];
  for (var i = 0; i < links.length && cands.length < 4; i += 1) {
    if (!/takefile\.link\//i.test(links[i])) continue;
    if (!/takefile\.link\/folder\//i.test(links[i])) { cands.push({ url: links[i], name: '' }); continue; }
    var fp = await gFollow(ctx, links[i], gJar(), post.url);
    var files = [];
    String(fp && fp.text || '').split(/<TR>/i).forEach(function (row) {
      var m = /<a href="(https:\/\/takefile\.link\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(row);
      if (m && /\.html(\?|#|$)/i.test(m[1])) files.push({ url: decodeEntities(m[1]), name: stripTags(m[2]), size: gSize(row) });
    });
    if (!tv) files.slice(0, 2).forEach(function (f) { cands.push(f); });
    else {
      var pick = files.filter(function (f) {
        var ep = takefileEpisode(f.name);
        return ep && ep.e === se.e && (ep.s === null || ep.s === se.s);
      });
      if (!pick.length && files.length >= se.e && !files.some(function (f) { return takefileEpisode(f.name); })) pick = [files[se.e - 1]];
      pick.slice(0, 2).forEach(function (f) { cands.push(f); });
    }
  }
  var pageTitle = stripTags((/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(page.text) || [])[1] || post.title);
  var sizeM = /File [Ss]ize:\s*(?:<i>)?\s*([0-9.]+\s*[A-Z]+)/i.exec(page.text);
  var got = await gMapLimit(cands.slice(0, 4), 2, async function (c) {
    var u = await takefileResolve(ctx, c.url, post.url);
    var name = c.name || pageTitle;
    return u ? [{ url: u, server: 'TakeFile', info: { file: name, size: c.size || (sizeM ? sizeM[1] : ''), quality: gQuality(name, '2160p') } }] : [];
  });
  return gToStreams('4KHDClub', gFlat(got));
}

var fourkhdclub = {
  id: 'fourkhdclub', name: '4KHDClub', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(40000, hdclubRun(ctx, req), []); }
};

// ---- ToonStream ailesi (ToonStream, PureToons) ----

// Bölüm sayfasındaki iframe'leri bilinen barındırıcılarla çözer.
async function toonFrames(ctx, html, pageUrl) {
  var frames = [];
  var re = /<iframe[^>]+(?:data-src|src)\s*=\s*["']([^"']+)["']/gi;
  var m;
  while ((m = re.exec(html))) {
    var u = decodeEntities(m[1]).trim();
    if (/^https?:/.test(u) && !/youtube\.com/.test(u) && frames.indexOf(u) === -1) frames.push(u);
  }
  var got = await gMapLimit(frames.slice(0, 6), 3, async function (u) {
    if (/ravok\.|\/video\/[a-z0-9]+/i.test(u) && /ravok/i.test(u)) return gRavok(ctx, u, gOrigin(pageUrl) + '/');
    if (/abyssplayer|short\.icu|abysscdn|hydrax/i.test(u)) return gAbyss(ctx, u);
    if (/rubystm|streamruby/i.test(u)) return gRuby(ctx, u, gOrigin(pageUrl) + '/');
    if (/\.(m3u8|mp4|mkv)([?#]|$)/i.test(u)) return [{ url: u, server: (urlParts(u) || {}).hostname || 'Direct', info: {} }];
    return [];
  });
  return gFlat(got);
}

async function toonCookie(ctx, base) {
  var r = await gPost(ctx, base + '/api/access/ads/verify', JSON.stringify({ returnTo: '/home' }), {
    referer: base + '/home', headers: { 'Content-Type': 'application/json' }
  });
  if (!r || r.status >= 400) return '';
  var jar = gJar();
  jar.store(r);
  return jar.header();
}

function toonEpisodeLink(html, host, s, e) {
  var m = new RegExp('href="((?:https?://[^/"]+)?/episode/[^"]+-' + s + 'x' + e + '/?)"', 'i').exec(html || '');
  return m ? gAbs(m[1], host + '/') : '';
}

async function toonOpen(ctx, url, cookie, req, base, host) {
  var tv = gIsTv(req);
  var se = gSE(req);
  var target = url.replace(/^https?:\/\/[^/]+/, host);
  var headers = cookie ? { Cookie: cookie } : {};
  if (tv && /\/series\//.test(target)) {
    var sp = await gGet(ctx, target, { referer: base + '/', headers: headers });
    var ep = toonEpisodeLink(sp && sp.text, host, se.s, se.e);
    if (!ep) return [];
    target = ep;
  }
  var page = await gGet(ctx, target, { referer: base + '/', headers: headers });
  if (!page || page.status >= 400) return [];
  return toonFrames(ctx, page.text, target);
}

async function toonRun(ctx, req) {
  var bases = candidates(ctx.config, 'toonstream');
  if (!bases.length || !req.details || !gAnim(req)) return [];
  var base = bases[0].replace(/\/$/, '');
  var src = ctx.config.sources.toonstream || {};
  var host = ((src.player && src.player[0]) || 'https://tooniboy.xyz').replace(/\/$/, '');
  var d = req.details;
  var tv = gIsTv(req);
  var cookie = await toonCookie(ctx, base);
  var headers = cookie ? { Cookie: cookie, Accept: 'application/json' } : { Accept: 'application/json' };
  var words = String(d.title).replace(/[^a-zA-Z0-9 ]+/g, ' ').trim().split(/\s+/);
  var queries = [String(d.title).toLowerCase()];
  if (words.length > 2) queries.push(words.slice(0, 2).join(' ').toLowerCase());
  var target = '';
  for (var i = 0; i < queries.length && !target; i += 1) {
    var j = gJson(await gGet(ctx, base + '/search/all?q=' + encodeURIComponent(queries[i]), { referer: base + '/', headers: headers }));
    var list = (j && Array.isArray(j.data)) ? j.data.filter(function (x) { return x && x.url && x.type === (tv ? 'series' : 'movie'); })
      .map(function (x) { return { title: x.title || x.name || '', year: x.year ? parseInt(x.year, 10) : undefined, url: gAbs(x.url, base + '/') }; }) : [];
    var pick = gPickResult(list, req);
    if (pick) target = pick.url;
  }
  if (!target) return [];
  var items = await toonOpen(ctx, target, cookie, req, base, host);
  return gToStreams('ToonStream', items.map(function (x) { x.info = Object.assign({ quality: '1080p' }, x.info); return x; }), {})
    .map(function (s) { s.language = 'hi'; return s; });
}

var toonstream = {
  id: 'toonstream', name: 'ToonStream', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, toonRun(ctx, req), []); }
};

async function pureRun(ctx, req) {
  var bases = candidates(ctx.config, 'puretoons');
  if (!bases.length || !req.details || !gAnim(req)) return [];
  var base = bases[0].replace(/\/$/, '');
  var d = req.details;
  var se = gSE(req);
  var clean = String(d.title).replace(/[^a-zA-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  var r = await gGet(ctx, base + '/?s=' + encodeURIComponent(clean.toLowerCase()), { referer: base + '/' });
  var posts = [];
  var re = /<h[23][^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(r && r.text || ''))) posts.push({ url: decodeEntities(m[1]), title: stripTags(m[2]) });
  var post = gPickResult(posts, req);
  if (!post) return [];
  var pr = await gGet(ctx, post.url, { referer: base + '/' });
  if (!pr || pr.status >= 400) return [];
  var cm = /<div[^>]*class="[^"]*(?:entry-content|post-content)[^"]*"[^>]*>([\s\S]*)/i.exec(pr.text);
  var scope = cm ? cm[1] : pr.text;
  var dest = '';
  var anchors = gAnchors(scope);
  for (var i = 0; i < anchors.length && !dest; i += 1) {
    var a = anchors[i];
    var text = a.text.toLowerCase();
    if (!/watch|online|1080p|720p|download/.test(text) && a.href.indexOf('main.php?url=') === -1) continue;
    var href = gAbs(a.href, base + '/');
    if (href.indexOf('main.php?url=') !== -1) href = href.replace('main.php?url=', 'solved/');
    if (href.indexOf('solved/') !== -1) {
      var b64 = href.split('solved/')[1].split('/')[0].split('?')[0];
      var dec = gB64(decodeURIComponent(b64));
      if (/^https?:/.test(dec) && !/\.(jpe?g|png|webp|gif|svg)$/i.test(dec)) { dest = dec; break; }
    }
    var rr = await gGet(ctx, href, { referer: post.url, redirect: 'manual' });
    if (rr && /^https?:/.test(rr.location || '') && !/\.(jpe?g|png|webp|gif|svg)$/i.test(rr.location)) dest = rr.location;
  }
  if (!dest || !/toonstream|tooniboy|watchanimeworld/i.test(dest)) return [];
  var ts = ctx.config.sources.toonstream || {};
  var tsBase = ((ts.domains && ts.domains[0]) || 'https://toonstream.us').replace(/\/$/, '');
  var host = /watchanimeworld/i.test(dest) ? gOrigin(dest) : ((ts.player && ts.player[0]) || 'https://tooniboy.xyz').replace(/\/$/, '');
  var cookie = /watchanimeworld/i.test(dest) ? '' : await toonCookie(ctx, tsBase);
  var items = await toonOpen(ctx, dest, cookie, req, tsBase, host);
  return gToStreams('PureToons', items.map(function (x) { x.info = Object.assign({ quality: '1080p' }, x.info); return x; }))
    .map(function (s) { s.language = 'hi'; return s; });
}

var puretoons = {
  id: 'puretoons', name: 'PureToons', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, pureRun(ctx, req), []); }
};

// ---- AnimeSalt (player.php?data=base64 JSON → Abyss) ----

async function saltRun(ctx, req) {
  var bases = candidates(ctx.config, 'animesalt');
  if (!bases.length || !req.details || !gAnim(req)) return [];
  var base = bases[0].replace(/\/$/, '');
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var r = await gGet(ctx, base + '/?s=' + encodeURIComponent(d.title), { referer: base + '/' });
  var list = [];
  var are = /<article\b[\s\S]*?<\/article>/gi;
  var am;
  while ((am = are.exec(r && r.text || ''))) {
    var t = gClassText(am[0], 'entry-title');
    var a = gAnchors(am[0]).filter(function (x) { return /\/(series|movies)\//.test(x.href); })[0];
    if (a) list.push({ title: t || a.text, url: a.href, series: /\/series\//.test(a.href) });
  }
  list = list.filter(function (x) { return x.series === tv; }).concat(list.filter(function (x) { return x.series !== tv; }));
  var pick = gPickResult(list, req);
  if (!pick) return [];
  var target = pick.url;
  if (tv && pick.series) {
    var sp = await gGet(ctx, pick.url, { referer: base + '/' });
    var epRe = new RegExp('[/-]' + se.s + 'x' + se.e + '[/]', 'i');
    var ep = gAnchors(sp && sp.text || '').filter(function (x) { return /\/episode\//.test(x.href) && epRe.test(x.href + '/'); })[0];
    var slug = /\/series\/([^/]+)/.exec(pick.url);
    target = ep ? ep.href : (slug ? base + '/episode/' + slug[1] + '-' + se.s + 'x' + se.e + '/' : '');
  }
  if (!target) return [];
  var page = await gGet(ctx, target, { referer: base + '/' });
  if (!page || page.status >= 400) return [];
  var players = [];
  var pre = /<iframe[^>]+(?:data-src|src)="([^"]*player\.php[^"]*)"/gi;
  var pm;
  while ((pm = pre.exec(page.text))) players.push(decodeEntities(pm[1]));
  var jobs = [];
  players.forEach(function (p) {
    var dm = /data=([^&"']+)/.exec(p);
    if (!dm) return;
    var list2;
    try { list2 = JSON.parse(utf8Text(base64Bytes(decodeURIComponent(dm[1])))); } catch (e) { list2 = null; }
    (Array.isArray(list2) ? list2 : []).forEach(function (it) { if (it && it.link) jobs.push(it); });
  });
  var got = await gMapLimit(jobs.slice(0, 4), 2, async function (it) {
    var items = await gAbyss(ctx, it.link);
    return items.map(function (x) { x.server = 'Abyss ' + (it.language || ''); return x; });
  });
  return gToStreams('AnimeSalt', gFlat(got)).map(function (s) { s.language = 'hi'; return s; });
}

var animesalt = {
  id: 'animesalt', name: 'AnimeSalt', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, saltRun(ctx, req), []); }
};

// ---- LS2AllAnimes (JSON arayüzü; Telegram yansısı MKV) ----

async function lsRun(ctx, req) {
  var bases = candidates(ctx.config, 'ls2allanimes');
  if (!bases.length || !req.details || !gAnim(req)) return [];
  var api = bases[0].replace(/\/$/, '');
  var tv = gIsTv(req);
  var se = gSE(req);
  var hdr = { Accept: 'application/json, */*' };
  var media = gJson(await gGet(ctx, api + '/api/id/' + encodeURIComponent(req.tmdbId), { headers: hdr }));
  if (!media || !media.tmdb_id) {
    var sr = gJson(await gGet(ctx, api + '/api/search/?query=' + encodeURIComponent(req.details.title) + '&page=1', { headers: hdr }));
    var results = sr && Array.isArray(sr.results) ? sr.results : [];
    var hit = results.filter(function (x) { return String(x.tmdb_id) === String(req.tmdbId); })[0];
    if (!hit) return [];
    media = gJson(await gGet(ctx, api + '/api/id/' + encodeURIComponent(hit.tmdb_id), { headers: hdr }));
  }
  if (!media) return [];
  var raw = [];
  if (Array.isArray(media.seasons) && media.seasons.length) {
    if (!tv) return [];
    var s = media.seasons.filter(function (x) { return Number(x.season_number) === se.s; })[0];
    var e = s && Array.isArray(s.episodes) ? s.episodes.filter(function (x) { return Number(x.episode_number) === se.e; })[0] : null;
    raw = e && Array.isArray(e.telegram) ? e.telegram : [];
  } else if (Array.isArray(media.telegram)) {
    raw = media.telegram;
  }
  return raw.filter(function (it) { return it && it.id; }).map(function (it) {
    var file = it.name || ((media.title || 'video') + '.mkv');
    var langs = (it.languages || []).map(function (l) { return langLabel(String(l).slice(0, 2)); });
    return gStream('LS2AllAnimes', api + '/stream/' + encodeURIComponent(it.id) + '/' + encodeURIComponent(file), {
      file: file, size: it.size || '', quality: gQuality(it.quality || it.label || file, '1080p'),
      audio: langs.length ? langs.join(' + ') + ' Audio' : '', headers: { 'User-Agent': G_UA }, language: 'hi'
    });
  });
}

var ls2allanimes = {
  id: 'ls2allanimes', name: 'LS2AllAnimes', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(20000, lsRun(ctx, req), []); }
};

// ---- TopCartoons ----

async function topcRun(ctx, req) {
  var bases = candidates(ctx.config, 'topcartoons');
  if (!bases.length || !req.details || !gAnim(req)) return [];
  var base = bases[0].replace(/\/$/, '');
  var tv = gIsTv(req);
  var se = gSE(req);
  var r = await gGet(ctx, base + '/?s=' + encodeURIComponent(req.details.title), { referer: base + '/' });
  var list = [];
  var are = /<article\b[\s\S]*?<\/article>/gi;
  var am;
  while ((am = are.exec(r && r.text || ''))) {
    var a = gAnchors(am[0]).filter(function (x) { return x.href; })[0];
    if (a) list.push({ title: gAttr('<a ' + a.tag + '>', 'title') || stripTags(am[0]), url: gAbs(a.href, base + '/') });
  }
  var pick = gPickResult(list, req);
  if (!pick) return [];
  var pr = await gGet(ctx, pick.url, { referer: base + '/' });
  if (!pr || pr.status >= 400) return [];
  var target = pick.url;
  var eps = [];
  var outer = /<article\b[^>]*>([\s\S]*)<\/article>/i.exec(pr.text);
  var inner = /<article\b[\s\S]*?<\/article>/gi;
  var im;
  while ((im = inner.exec(outer ? outer[1] : ''))) {
    var ea = gAnchors(im[0]).filter(function (x) { return x.href; })[0];
    var h3 = /<h3[^>]*>[\s\S]*?<\/h3>/i.exec(im[0]);
    if (ea) eps.push({ url: gAbs(ea.href, base + '/'), name: h3 ? stripTags(h3[0]) : ea.text });
  }
  if (eps.length) {
    if (tv) {
      var reS = new RegExp('(?:S0?' + se.s + '\\s*E0?' + se.e + '\\b|Season\\s*0?' + se.s + '\\D[\\s\\S]*?Episode\\s*0?' + se.e + '\\b)', 'i');
      var reE = new RegExp('Episode\\s*0?' + se.e + '\\b', 'i');
      var hit = eps.filter(function (x) { return reS.test(x.name); })[0] || (se.s === 1 ? eps.filter(function (x) { return reE.test(x.name); })[0] : null);
      if (!hit && se.s === 1 && se.e <= eps.length) hit = eps[se.e - 1];
      if (!hit) return [];
      target = hit.url;
    } else {
      target = eps[0].url;
    }
  }
  var page = target === pick.url ? pr : await gGet(ctx, target, { referer: pick.url });
  if (!page || page.status >= 400) return [];
  var vm = /<video[^>]+src="([^"]+)"/i.exec(page.text) || /<source[^>]+src="([^"]+)"/i.exec(page.text) ||
    /<meta[^>]+property="og:video(?::url)?"[^>]+content="([^"]+)"/i.exec(page.text);
  if (!vm) return [];
  var u = gAbs(vm[1], target);
  return [gStream('TopCartoons', u, { quality: gQuality(u, '720p'), headers: { 'User-Agent': G_UA, Referer: base + '/' } })];
}

var topcartoons = {
  id: 'topcartoons', name: 'TopCartoons', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(20000, topcRun(ctx, req), []); }
};

ADAPTERS.push(desiflix, einthusan, kmmovies, fourkhdclub, toonstream, puretoons, animesalt, ls2allanimes, topcartoons);

// ---- Global parti 3: TMDB tabanlı yayın API'leri (Castle, MovieBox, DahmerMovies, VidFast/VidCore/VidUp/Hexa, Xpass, Velarium, sayfa tarayıcıları) ----

function gTmdbPath(req) {
  var se = gSE(req);
  return gIsTv(req) ? '/tv/' + encodeURIComponent(req.tmdbId) + '/' + se.s + '/' + se.e : '/movie/' + encodeURIComponent(req.tmdbId);
}

function gSha256(bytes) {
  var w = sha256Words(bytes);
  var out = [];
  for (var i = 0; i < w.length; i += 1) out.push((w[i] >>> 24) & 255, (w[i] >>> 16) & 255, (w[i] >>> 8) & 255, w[i] & 255);
  return out;
}

function gHmacMd5(key, msg) {
  if (key.length > 64) key = md5(key);
  var k = key.slice();
  while (k.length < 64) k.push(0);
  var ipad = k.map(function (b) { return b ^ 0x36; });
  var opad = k.map(function (b) { return b ^ 0x5c; });
  return md5(opad.concat(md5(ipad.concat(msg))));
}

function gRandHex(n) {
  var s = '';
  for (var i = 0; i < n; i += 1) s += ('0' + Math.floor(Math.random() * 256).toString(16)).slice(-2);
  return s;
}

// sub.vyper.top TMDB altyazıları (Türkçe dahil).
function gVyperSubs(req) {
  var se = gSE(req);
  var q = gIsTv(req) ? '&s=' + se.s + '&e=' + se.e : '';
  return [['tr', 'Türkçe'], ['en', 'English']].map(function (l) {
    return { id: 'vyper-' + l[0], url: 'https://sub.vyper.top/vtt?tmdb=' + encodeURIComponent(req.tmdbId) + '&lang=' + l[0] + q, language: l[0], name: l[1], format: 'vtt' };
  });
}

// ---- Castle (şifreli uygulama API'si, AES-128-CBC) ----

function castleDecrypt(cipherText, securityKey) {
  var key = base64Bytes(securityKey).concat(strBytes('T!BgJB')).slice(0, 16);
  while (key.length < 16) key.push(0);
  return JSON.parse(utf8Text(aesCbcDecrypt(key, key, base64Bytes(String(cipherText).trim()))));
}

async function castleRun(ctx, req) {
  var bases = candidates(ctx.config, 'castle');
  if (!bases.length || !req.details) return [];
  var base = bases[0].replace(/\/$/, '');
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var Q = 'channel=IndiaA&clientType=1&lang=en-US';
  var PKG = 'com.external.castle';
  var hdr = { 'User-Agent': 'okhttp/4.9.3', Accept: 'application/json', Referer: base };
  var getEnc = async function (url, key, body) {
    var r = body ? await ctx.http.post(url, JSON.stringify(body), { headers: Object.assign({ 'Content-Type': 'application/json' }, hdr), timeoutMs: 10000 })
      : await ctx.http.get(url, { headers: hdr, timeoutMs: 10000 });
    if (!r || r.status >= 400) return null;
    var txt = String(r.text || '').trim();
    try { var j = JSON.parse(txt); if (j && typeof j.data === 'string') txt = j.data.trim(); } catch (e) { /* düz şifreli metin */ }
    try { var dec = castleDecrypt(txt, key); return dec && dec.data && typeof dec.data === 'object' ? dec.data : dec; } catch (e2) { return null; }
  };
  var kj = gJson(await ctx.http.get(base + '/v0.1/system/getSecurityKey/1?' + Q, { headers: hdr }));
  if (!kj || kj.code !== 200 || !kj.data) return [];
  var key = kj.data;
  var found = await getEnc(base + '/film-api/v1.1.0/movie/searchByKeyword?' + Q + '&keyword=' + encodeURIComponent(d.title + (d.year && !tv ? ' ' + d.year : '')) + '&mode=1&packageName=' + PKG + '&page=1&size=30', key);
  var rows = (found && found.rows) || [];
  var pick = gPickResult(rows.map(function (r) { return { title: r.title || r.name || '', id: r.id || r.redirectId || r.redirectIdStr }; }).filter(function (r) { return r.id; }), req);
  if (!pick) return [];
  var movieId = String(pick.id);
  var det = await getEnc(base + '/film-api/v1.9.9/movie?' + Q + '&movieId=' + movieId + '&packageName=' + PKG, key);
  if (!det) return [];
  if (tv) {
    var sea = (det.seasons || []).filter(function (s) { return Number(s.number) === se.s; })[0];
    if (sea && sea.movieId && String(sea.movieId) !== movieId) {
      movieId = String(sea.movieId);
      det = await getEnc(base + '/film-api/v1.9.9/movie?' + Q + '&movieId=' + movieId + '&packageName=' + PKG, key);
      if (!det) return [];
    }
  }
  var eps = det.episodes || [];
  var ep = tv ? eps.filter(function (e) { return Number(e.number) === se.e; })[0] : eps[0];
  if (!ep || !ep.id) return [];
  var bodyBase = {
    mode: '1', appMarket: 'GuanWang', clientType: '1', woolUser: 'false', apkSignKey: 'ED0955EB04E67A1D9F3305B95454FED485261475',
    androidVersion: '13', movieId: movieId, episodeId: String(ep.id), isNewUser: 'true', resolution: '2', packageName: PKG
  };
  var url = base + '/film-api/v2.0.1/movie/getVideo2?clientType=1&packageName=' + PKG + '&channel=IndiaA&lang=en-US';
  var tracks = (ep.tracks || []).filter(function (t) { return t.existIndividualVideo && t.languageId; });
  var vids = gFlat(await gMapLimit(tracks.slice(0, 4), 2, async function (t) {
    var v = await getEnc(url, key, Object.assign({ languageId: String(t.languageId) }, bodyBase));
    return v ? [{ v: v, lang: t.languageName || t.abbreviate || '' }] : [];
  }));
  if (!vids.length) {
    var shared = await getEnc(url, key, bodyBase);
    if (shared) vids.push({ v: shared, lang: '' });
  }
  var out = [];
  var play = { 'User-Agent': G_UA, Accept: '*/*', 'Accept-Encoding': 'identity' };
  vids.forEach(function (x) {
    var subs = (x.v.subtitles || []).filter(function (s) { return s && s.url; }).map(function (s, i) { return gSub('castle-' + i, s.url, s.title || s.abbreviate || ''); });
    var list = Array.isArray(x.v.videos) && x.v.videos.length ? x.v.videos : (x.v.videoUrl ? [{ url: x.v.videoUrl, resolutionDescription: '720p', size: x.v.size }] : []);
    list.forEach(function (v) {
      var u = v.url || x.v.videoUrl;
      if (!u) return;
      out.push(gStream('Castle', u, {
        server: x.lang ? x.lang + ' Audio' : '', quality: gQuality(String(v.resolutionDescription || v.resolution || ''), '720p'),
        size: gBytesLabel(Number(v.size)), headers: play, subtitles: subs
      }));
    });
  });
  return out;
}

var castle = {
  id: 'castle', name: 'Castle', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, castleRun(ctx, req), []); }
};

// ---- MovieBox (aoneroom uygulama API'si: x-tr-signature HMAC-MD5) ----

var MB = { token: '', device: '', model: '' };

function mbB64(bytes) {
  var s = gBytesB64(bytes);
  while (s.length % 4) s += '=';
  return s;
}

async function mbRequest(ctx, method, hosts, path, params, body, extra, noAuth) {
  if (!MB.device) {
    MB.device = gRandHex(16);
    MB.model = ['SM-S918B', 'Pixel 7', 'M2012K11AI', 'CPH2449'][Math.floor(Math.random() * 4)];
  }
  var ts = Date.now();
  var accept = 'application/json';
  var ctype = body ? 'application/json; charset=utf-8' : 'application/json';
  var keys = Object.keys(params || {}).sort();
  var canonQuery = keys.map(function (k) { return k + '=' + params[k]; }).join('&');
  var bodyBytes = body ? utf8Bytes(body) : null;
  var canon = method + '\n' + accept + '\n' + ctype + '\n' + (bodyBytes ? String(bodyBytes.length) : '') + '\n' + ts + '\n' +
    (bodyBytes ? gHex(md5(bodyBytes)) : '') + '\n' + (canonQuery ? path + '?' + canonQuery : path);
  var secret = base64Bytes(base64Latin1('NzZpUmwwN3MweFNOOWpxbUVXQXQ3OUVCSlp1bElRSXNWNjRGWnIyTw=='));
  var sig = ts + '|2|' + mbB64(gHmacMd5(secret, utf8Bytes(canon)));
  var rev = String(ts).split('').reverse().join('');
  var headers = Object.assign({
    Accept: accept, 'Content-Type': ctype,
    'x-client-token': ts + ',' + gHex(md5(strBytes(rev))),
    'x-tr-signature': sig,
    'User-Agent': 'com.community.mbox.in/50020130 (Linux; U; Android 14; en_IN; ' + MB.model + '; Build/UD1A.230803.041; Cronet/145.0.7582.0)',
    'x-client-info': JSON.stringify({
      package_name: 'com.community.mbox.in', version_name: '4.0.03.0920.03', version_code: 50020130, os: 'android', os_version: '14',
      device_id: MB.device, install_store: 'official', gaid: '1b2212c1-dadf-43c3-a0c8-bd6ce48ae22d', brand: 'samsung', model: MB.model,
      system_language: 'en', net: 'NETWORK_WIFI', region: 'IN', timezone: 'Asia/Calcutta', sp_code: ''
    }),
    'x-client-status': '0'
  }, extra || {});
  if (!noAuth && MB.token) headers.Authorization = 'Bearer ' + MB.token;
  var qs = keys.map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
  for (var i = 0; i < hosts.length && i < 3; i += 1) {
    var url = hosts[i].replace(/\/$/, '') + path + (qs ? '?' + qs : '');
    var r;
    try {
      r = method === 'POST' ? await ctx.http.post(url, body || '', { headers: headers, timeoutMs: 10000 }) : await ctx.http.get(url, { headers: headers, timeoutMs: 10000 });
    } catch (e) { r = null; }
    if (!r) continue;
    var xu = r.headers && r.headers['x-user'];
    if (xu) { try { var t = JSON.parse(xu).token; if (t) MB.token = t; } catch (e3) { /* yok */ } }
    if (r.status === 403 || r.status === 429 || r.status >= 500) continue;
    if (r.status >= 400) return null;
    return gJson(r);
  }
  return null;
}

async function mbRun(ctx, req) {
  var hosts = candidates(ctx.config, 'moviebox');
  if (!hosts.length || !req.details) return [];
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  if (!MB.token) {
    var src = ctx.config.sources.moviebox || {};
    await mbRequest(ctx, 'GET', (src.token && src.token.length ? src.token : ['https://apig.inmoviebox.com']), '/wefeed-mobile-bff/tab/ranking-list',
      { tabId: '0', categoryType: '4516404531735022304', page: '1', perPage: '1' }, null, {}, true);
  }
  var search = async function (q) {
    var j = await mbRequest(ctx, 'POST', hosts, '/wefeed-mobile-bff/subject-api/search/v2', {}, JSON.stringify({ page: 1, perPage: 20, keyword: q, restrictKid: 1 }));
    var subs = [];
    ((j && j.data && j.data.results) || []).forEach(function (g) { (g.subjects || []).forEach(function (s) { subs.push(s); }); });
    return subs.filter(function (s) { return s.subjectType === (tv ? 2 : 1); })
      .map(function (s) { return { title: s.title || '', year: parseInt(s.year || String(s.releaseDate || '').slice(0, 4), 10) || null, id: s.subjectId }; });
  };
  var pick = gPickResult(await search(d.title), req);
  if (!pick && d.originalTitle && d.originalTitle !== d.title) pick = gPickResult(await search(d.originalTitle), req);
  if (!pick) return [];
  var det = await mbRequest(ctx, 'GET', hosts, '/wefeed-mobile-bff/subject-api/get', { subjectId: String(pick.id) });
  var sd = det && det.data;
  if (!sd) return [];
  var web = 'https://moviebox.ph';
  var dpath = String(sd.detailPath || sd.detail_path || '').replace(/^\/+/, '').replace(/^movies\//, '');
  var referer = dpath ? web + '/movies/' + dpath + '?id=' + pick.id + '&type=/movie/detail&detailSe=&detailEp=&lang=en' : web + '/';
  var ids = [{ id: String(pick.id), lang: 'Original' }];
  (sd.dubs || []).forEach(function (dub) {
    if (String(dub.subjectId) === String(pick.id)) ids[0].lang = dub.lanName || 'Original';
    else ids.push({ id: String(dub.subjectId), lang: dub.lanName || '' });
  });
  var ph = {
    Origin: web, Referer: referer, 'User-Agent': 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Mobile Safari/537.36',
    'x-request-lang': 'en', 'x-vip-restrict': '0', 'x-no-high-risk-restrict': '0'
  };
  var out = [];
  await gMapLimit(ids.slice(0, 5), 2, async function (it) {
    var params = { subjectId: it.id, se: String(tv ? se.s : 0), ep: String(tv ? se.e : 0), streamSignType: '1', 'supportCodecs[hevc]': '1', 'supportCodecs[h264]': '1' };
    if (dpath) params.detailPath = dpath;
    var pj = await mbRequest(ctx, 'GET', hosts, '/wefeed-mobile-bff/subject-api/play-info', params, null, ph);
    var pd = pj && pj.data;
    if (!pd) return;
    var streams = Array.isArray(pd.streams) ? pd.streams.slice() : [];
    ['netDash', 'netHls'].forEach(function (k) {
      var v = pd[k];
      (Array.isArray(v) ? v : (v ? [v] : [])).forEach(function (x) {
        if (typeof x === 'string') streams.push({ url: x });
        else if (x && (x.url || x.playUrl)) streams.push(x);
      });
    });
    for (var i = 0; i < streams.length && i < 6; i += 1) {
      var s = streams[i];
      var u = s.url || s.playUrl || s.resourceLink || s.streamUrl;
      if (!u) continue;
      var cookie = s.signCookie || '';
      var hdr = Object.assign({}, ph);
      if (cookie) hdr[s.signHeaderKey || 'Cookie'] = cookie;
      var subs = [];
      try {
        var cj = await mbRequest(ctx, 'GET', hosts, '/wefeed-mobile-bff/subject-api/get-stream-captions', { subjectId: it.id, streamId: String(s.id || (it.id + '|' + params.se + '|' + params.ep)) });
        ((cj && cj.data && cj.data.extCaptions) || []).forEach(function (c, ci) {
          if (c.url) subs.push({ id: 'mb-' + ci, url: c.url, language: String(c.lan || c.language || 'en').slice(0, 2), name: c.lanName || c.lan || 'Sub', format: /\.srt/i.test(c.url) ? 'srt' : 'vtt' });
        });
      } catch (e) { /* altyazı yok */ }
      out.push(gStream('MovieBox', u, {
        server: it.lang ? it.lang + ' Audio' : '', quality: gQuality(String(s.resolutions || s.resolution || s.quality || ''), '1080p'),
        size: gBytesLabel(Number(s.size)), headers: hdr, subtitles: subs, kind: /\.m3u8/i.test(u) ? 'hls' : (/\.mpd/i.test(u) ? 'dash' : undefined)
      }));
    }
  });
  return out;
}

var moviebox = {
  id: 'moviebox', name: 'MovieBox', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(35000, mbRun(ctx, req), []); }
};

// ---- DahmerMovies (Stremio akış uç noktası) ----

var DAHMER_TAGS = [
  'aHR0cHM6Ly9hLjExMTQ3Ny54eXovOkExMTo6dG1kYj0xODY1ZjQzYTA1NDljYTUwZDM0MWRkOWFiOGIyOWY0OTo6bGltaXQ9Mw',
  'aHR0cHM6Ly9hLjExMTQ3Ny54eXovOkExMTo6dG1kYj00MzljNDc4YTc3MWYzNWMwNTAyMmY5ZmVhYmNjYTAxYzo6bGltaXQ9Mw'
];

async function dahmerRun(ctx, req) {
  var bases = candidates(ctx.config, 'dahmermovies');
  if (!bases.length || !req.details || !req.details.imdbId) return [];
  var base = bases[0].replace(/\/$/, '');
  var path = gStremioPath(req);
  var out = [];
  for (var i = 0; i < DAHMER_TAGS.length && !out.length; i += 1) {
    var j = gJson(await gGet(ctx, base + '/config/' + DAHMER_TAGS[i] + '/stream/' + path + '.json', { headers: { Accept: 'application/json' }, timeoutMs: 9000 }));
    ((j && j.streams) || []).forEach(function (s) {
      if (!s || !s.url || /\.(zip|rar|7z)(\?|$)/i.test(s.url)) return;
      var file = String(s.title || '').replace(/\s*\[.*?\]\s*$/, '');
      out.push(gStream('DahmerMovies', s.url, { file: file, size: gSize(s.title), quality: gQuality(s.title, '1080p'), headers: { 'User-Agent': G_UA } }));
    });
  }
  return gVerify(ctx, out);
}

var dahmermovies = {
  id: 'dahmermovies', name: 'DahmerMovies', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(25000, dahmerRun(ctx, req), []); }
};

// ---- enc-dec ailesi: VidFast, VidCore, VidUp ----

async function encDecFlow(ctx, kind, base, req, pageSuffix) {
  var dec = ((ctx.config.sources[kind] || {}).decrypt || ['https://enc-dec.app/api'])[0].replace(/\/$/, '');
  var page = base + gTmdbPath(req) + (pageSuffix || '');
  var h = { 'User-Agent': G_UA, Referer: base + '/', 'X-Requested-With': 'XMLHttpRequest', Accept: '*/*' };
  var pr = await ctx.http.get(page, { headers: { 'User-Agent': G_UA, Referer: base + '/', Accept: 'text/html,*/*' }, timeoutMs: 10000 });
  if (!pr || pr.status >= 400) return [];
  var m = /\\"(?:en|token)\\":\\"(.*?)\\"/.exec(pr.text) || /"(?:en|token)"\s*:\s*"([^"]+)"/.exec(pr.text);
  if (!m) return [];
  var e1 = gJson(await ctx.http.get(dec + '/enc-' + kind + '?text=' + encodeURIComponent(m[1]) + '&stage=1', { headers: h }));
  if (!e1 || e1.status !== 200 || !e1.result) return [];
  var res = e1.result;
  if (res.stage1) {
    var p1 = await ctx.http.post(res.stage1, '', { headers: Object.assign({}, h, res.token ? { 'X-CSRF-Token': res.token } : {}) });
    if (!p1 || p1.status >= 400 || !p1.text) return [];
    var e2 = gJson(await ctx.http.get(dec + '/enc-' + kind + '?text=' + encodeURIComponent(p1.text) + '&stage=2', { headers: h }));
    res = e2 && e2.status === 200 ? e2.result : null;
  }
  if (!res || !res.servers || !res.stream) return [];
  var rh = Object.assign({}, h, res.token ? { 'X-Csrf-Token': res.token } : {});
  var decode = async function (txt) {
    if (!txt) return null;
    var r = gJson(await ctx.http.post(dec + '/dec-' + kind, JSON.stringify({ text: txt }), { headers: { 'Content-Type': 'application/json' } }));
    return r && r.status === 200 ? r.result : null;
  };
  var sr = await ctx.http.post(res.servers, '', { headers: rh });
  var servers = await decode(sr && sr.status < 400 ? sr.text : '');
  if (!Array.isArray(servers)) return [];
  var got = await gMapLimit(servers.filter(function (s) { return s && s.data; }).slice(0, 8), 4, async function (s) {
    var er = await ctx.http.post(String(res.stream).replace(/\/$/, '') + '/' + s.data, '', { headers: rh });
    var data = await decode(er && er.status < 400 ? er.text : '');
    return data && data.url ? { server: s.name || 'Server', data: data } : null;
  });
  return got.filter(Boolean);
}

function encDecAdapter(id, name, defaultBase, suffix) {
  return {
    id: id, name: name, types: ['movie', 'tv'], needsDetails: false,
    run: function (ctx, req) {
      var bases = candidates(ctx.config, id);
      var base = (bases[0] || defaultBase).replace(/\/$/, '');
      return gWithin(30000, encDecFlow(ctx, id, base, req, suffix).then(function (list) {
        return list.map(function (x) {
          var tracks = (x.data.tracks || []).filter(function (t) { return t && t.file; }).map(function (t, i) { return gSub(id + '-' + i, t.file, t.label || ''); });
          var is4k = x.data.is4kAvailable || x.data['4kAvailable'] || /vRapid|vBlaze/.test(x.server);
          return gStream(name, x.data.url, {
            server: x.server, quality: is4k ? '2160p' : '1080p', kind: /\.mp4(\?|$)/i.test(x.data.url) ? 'mp4' : 'hls',
            headers: { 'User-Agent': G_UA, Referer: base + '/' }, subtitles: tracks.concat(gVyperSubs(req))
          });
        });
      }), []);
    }
  };
}

var vidfast = encDecAdapter('vidfast', 'VidFast', 'https://vidfast.vc', '/');
var vidcore = encDecAdapter('vidcore', 'VidCore', 'https://vidcore.io', '');
var vidup = encDecAdapter('vidup', 'VidUp', 'https://vidup.to', '');

// ---- Hexa ----

async function hexaRun(ctx, req) {
  var bases = candidates(ctx.config, 'hexa');
  if (!bases.length) return [];
  var api = bases[0].replace(/\/$/, '');
  var dec = ((ctx.config.sources.hexa || {}).decrypt || ['https://enc-dec.app/api'])[0].replace(/\/$/, '');
  var se = gSE(req);
  var path = gIsTv(req) ? '/api/tmdb/tv/' + req.tmdbId + '/season/' + se.s + '/episode/' + se.e + '/images' : '/api/tmdb/movie/' + req.tmdbId + '/images';
  var tok = gJson(await ctx.http.get(dec + '/enc-hexa', { headers: { 'User-Agent': G_UA } }));
  var token = tok && tok.result && tok.result.token;
  if (!token) return [];
  var key = gRandHex(32);
  var r = await ctx.http.get(api + path, {
    headers: { 'User-Agent': G_UA, Accept: 'text/plain', 'X-Api-Key': key, 'X-Fingerprint-Lite': 'e9136c41504646444', Referer: 'https://hexa.su/', 'X-Cap-Token': token }
  });
  if (!r || r.status >= 400 || !r.text) return [];
  var dj = gJson(await ctx.http.post(dec + '/dec-hexa', JSON.stringify({ text: r.text, key: key }), { headers: { 'Content-Type': 'application/json' } }));
  var sources = dj && dj.result && dj.result.sources;
  return (Array.isArray(sources) ? sources : []).filter(function (s) { return s && s.url; }).map(function (s) {
    return gStream('Hexa', s.url, { server: s.server || '', quality: '1080p', headers: { 'User-Agent': G_UA, Referer: 'https://hexa.su/' }, subtitles: gVyperSubs(req) });
  });
}

var hexa = {
  id: 'hexa', name: 'Hexa', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(25000, hexaRun(ctx, req), []); }
};

// ---- Xpass (yedek sunucu listesi → JW playlist) ----

async function xpassRun(ctx, req) {
  var bases = candidates(ctx.config, 'xpass');
  if (!bases.length) return [];
  var base = bases[0].replace(/\/$/, '');
  var embed = base + '/e' + gTmdbPath(req);
  var r = await gGet(ctx, embed, { referer: base + '/' });
  var m = /var\s+backups\s*=\s*(\[[\s\S]*?\]);/.exec(r && r.text || '');
  var arr = [];
  try { arr = m ? JSON.parse(m[1]) : []; } catch (e) { arr = []; }
  var got = await gMapLimit(arr.filter(function (x) { return x && x.url; }).slice(0, 6), 3, async function (sv) {
    var u = /^https?:/i.test(sv.url) ? sv.url : base + '/' + String(sv.url).replace(/^\//, '');
    var j = gJson(await gGet(ctx, u, { referer: embed, headers: { Accept: 'application/json' } }));
    var srcs = j && j.playlist && j.playlist[0] && j.playlist[0].sources;
    var tr = j && j.playlist && j.playlist[0] && j.playlist[0].tracks;
    var subs = (Array.isArray(tr) ? tr : []).filter(function (t) { return t && t.file && /captions|subtitles/i.test(t.kind || 'captions'); })
      .map(function (t, i) { return gSub('xpass-' + i, gAbs(t.file, u), t.label || ''); });
    return (Array.isArray(srcs) ? srcs : []).filter(function (s) { return s && /^https?:/i.test(s.file || ''); }).map(function (s) {
      return gStream('Xpass', s.file, {
        server: sv.name || 'Server', quality: gQuality(s.label || '', '1080p'), kind: /hls/i.test(s.type || '') || /\.m3u8/i.test(s.file) ? 'hls' : undefined,
        headers: { 'User-Agent': G_UA, Referer: base + '/' }, subtitles: subs
      });
    });
  });
  return gFlat(got);
}

var xpass = {
  id: 'xpass', name: 'Xpass', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(25000, xpassRun(ctx, req), []); }
};

// ---- Velarium / Lightflix (iş kanıtı + şifreli uç nokta) ----

function velariumPow(challenge, difficulty, budgetMs) {
  var full = Math.floor(difficulty / 32);
  var rest = difficulty % 32;
  var mask = rest ? (0xffffffff << (32 - rest)) >>> 0 : 0;
  var start = Date.now();
  for (var nonce = 0; nonce < 4000000; nonce += 1) {
    var w = sha256Words(strBytes(challenge + nonce));
    var ok = true;
    for (var i = 0; i < full; i += 1) if (w[i] !== 0) { ok = false; break; }
    if (ok && rest && ((w[full] & mask) >>> 0) !== 0) ok = false;
    if (ok) return String(nonce);
    if ((nonce & 255) === 0 && Date.now() - start > budgetMs) return null;
  }
  return null;
}

async function velRun(ctx, req) {
  var bases = candidates(ctx.config, 'velarium');
  if (!bases.length) return [];
  var base = bases[0].replace(/\/$/, '');
  var tv = gIsTv(req);
  var se = gSE(req);
  var slug = tv ? se.s + '-' + se.e : '';
  var watch = base + (tv ? '/en/watch/tv/' + req.tmdbId + '-' + slug : '/en/watch/movie/' + req.tmdbId);
  var h = { 'User-Agent': G_UA, Referer: base + '/', Accept: '*/*', 'Content-Type': 'application/json' };
  var page = await gGet(ctx, watch, { referer: base + '/' });
  var tm = /window\.__REQUEST_TOKEN__\s*=\s*["']([^"']+)["']/.exec(page && page.text || '');
  if (!tm) return [];
  var rt = tm[1];
  var initBody = { mediaId: Number(req.tmdbId), mediaType: tv ? 'tv' : 'movie', tv_slug: slug, requestToken: rt };
  var init = gJson(await ctx.http.post(base + '/api/playback-init', JSON.stringify(initBody), { headers: h }));
  if (!init) return [];
  var token = init.token;
  if (init.requiresPow && init.pow) {
    var nonce = velariumPow(String(init.pow.challenge), Number(init.pow.difficulty) || 0, 12000);
    if (!nonce) return [];
    var pj = gJson(await ctx.http.post(base + '/api/playback-init', JSON.stringify(Object.assign({}, initBody, { pow: { challengeId: init.pow.challengeId, nonce: nonce } })), { headers: h }));
    token = pj && pj.success && pj.token;
  }
  if (!token) return [];
  var servers = [['s10', 'Lux', '2160p'], ['s25', 'Prism', '2160p'], ['s0', 'Lumen', '1080p'], ['s3', 'Ray', '1080p']];
  var got = await gMapLimit(servers, 4, async function (sv) {
    var ej = gJson(await ctx.http.post(base + '/api/encrypt', JSON.stringify({
      data: { mediaId: Number(req.tmdbId), mediaType: tv ? 'tv' : 'movie', tv_slug: slug, source: sv[0] }, endpoint: 'stream-encrypted', requestToken: rt
    }), { headers: h }));
    if (!ej || !ej.url) return null;
    var api = base + ej.url + (ej.url.indexOf('?') === -1 ? '?' : '&') + 'requestToken=' + encodeURIComponent(rt) + '&token=' + encodeURIComponent(token);
    var sj = gJson(await gGet(ctx, api, { referer: watch, headers: { Accept: 'application/json' } }));
    var u = sj && sj.success && sj.data && sj.data.stream_url;
    if (!u || u.indexOf('playback-unavailable') !== -1) return null;
    return gStream('Velarium', u, { server: sv[1], quality: sv[2], kind: 'hls', headers: { 'User-Agent': G_UA, Referer: base + '/' }, subtitles: gVyperSubs(req) });
  });
  return got.filter(Boolean);
}

var velarium = {
  id: 'velarium', name: 'Velarium', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(30000, velRun(ctx, req), []); }
};

// ---- sayfa tarayıcıları: TMDB yollu sayfada doğrudan m3u8/mp4 adresi ----

function pageScanAdapter(id, name, defaultBase) {
  return {
    id: id, name: name, types: ['movie', 'tv'], needsDetails: false,
    run: function (ctx, req) {
      return gWithin(15000, (async function () {
        var bases = candidates(ctx.config, id);
        var base = (bases[0] || defaultBase).replace(/\/$/, '');
        var r = await gGet(ctx, base + gTmdbPath(req), { referer: base + '/' });
        if (!r || r.status >= 400) return [];
        var out = [];
        var re = /(?:url|file|src)\s*[:=]\s*['"]([^'"]+\.(?:m3u8|mp4)[^'"]*)['"]/gi;
        var m;
        while ((m = re.exec(r.text)) && out.length < 3) {
          var u = gAbs(m[1], base + '/');
          if (/^https?:/.test(u) && !out.some(function (s) { return s.url === u; })) {
            out.push(gStream(name, u, { quality: gQuality(u, '1080p'), headers: { 'User-Agent': G_UA, Referer: base + '/' } }));
          }
        }
        return out;
      })(), []);
    }
  };
}

var bingebang = pageScanAdapter('bingebang', 'BingeBang', 'https://bingebang.cc');
var cinecat = pageScanAdapter('cinecat', 'CineCat', 'https://cinecat.eu');
var movies2watch = pageScanAdapter('movies2watch', 'Watch2Movies', 'https://movies2watch.watch');
var flixnetwork = pageScanAdapter('flixnetwork', 'FlixNetwork', 'https://flixnetwork.is');

ADAPTERS.push(castle, moviebox, dahmermovies, vidfast, vidcore, vidup, hexa, xpass, velarium, bingebang, cinecat, movies2watch, flixnetwork);

// ---- Global parti 4: VidCloud, NetMirror, VidRock, VidLink, Watch2Movies (tv), Goojara, HDRezka, PlayIMDb ----

// ---- VidCloud (wecollege API; özel akış şifresi) ----

function vcRot(x, n) { x >>>= 0; n &= 31; return n === 0 ? x >>> 0 : (((x << n) | (x >>> (32 - n))) >>> 0); }
function vcMix(e) {
  e >>>= 0; e ^= e >>> 16; e = Math.imul(e, 2246822507) >>> 0; e ^= e >>> 13;
  e = Math.imul(e, 3266489909) >>> 0; e ^= e >>> 16; return e >>> 0;
}
function vcFnv(s) {
  var t = 2166136261;
  for (var i = 0; i < s.length; i += 1) t = Math.imul(t ^ s.charCodeAt(i), 16777619) >>> 0;
  return vcMix(t);
}
function vcKdf(seed, id) {
  var s = vcMix((vcFnv(seed) ^ vcMix((id >>> 0) ^ 2654435769)) >>> 0) >>> 0;
  var a = new Array(61);
  for (var e = 0; e < 8; e += 1) {
    var t = s % 61;
    s = vcRot((s + 2654435769) >>> 0, 7 + (7 & e));
    a[t] = (s ^ vcMix(s)) >>> 0;
    s = vcMix((s + t) >>> 0);
  }
  return { S: a, acc: vcMix(2779096485 ^ s) >>> 0 };
}
function vcStep(st, n) {
  var o = st.S, acc = st.acc, d = acc % 61, r = 0 - Number(d in o), i = o[d] >>> 0;
  var s = ((i ^ Math.imul(2654435769, n + 1) >>> 0) >>> 0);
  var l2 = ((((acc ^ s) >>> 0) | ((acc & s & r) >>> 0)) >>> 0);
  var l3 = (vcRot(((l2 + acc) >>> 0), 31 & d) ^ vcRot(acc, 31 & Math.imul(d, 7))) >>> 0;
  var nn = vcMix((l3 + 2654435769) >>> 0);
  o[d] = nn >>> 0; st.acc = nn; return nn >>> 0;
}
function vcDecrypt(ct, seed, mediaId) {
  var cb = base64Bytes(String(ct).replace(/-/g, '+').replace(/_/g, '/'));
  var st = vcKdf(seed, mediaId);
  var out = [];
  var n = 0;
  for (var i = 0; i < cb.length;) {
    var t = vcStep(st, n++);
    for (var b = 0; b < 4 && i < cb.length; b += 1, i += 1) out.push(cb[i] ^ ((t >>> (8 * b)) & 255));
  }
  if (out[0] !== 109 || out[1] !== 118 || out[2] !== 109 || out[3] !== 49) throw new Error('vidcloud anahtar');
  return JSON.parse(utf8Text(out.slice(4)));
}

async function vcRun(ctx, req) {
  var bases = candidates(ctx.config, 'vidcloud');
  if (!bases.length || !req.details) return [];
  for (var bi = 0; bi < bases.length; bi += 1) {
    var got = await vcFrom(ctx, req, bases[bi].replace(/\/$/, ''));
    if (got.length) return got;
  }
  return [];
}

async function vcFrom(ctx, req, api) {
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var mid = parseInt(req.tmdbId, 10);
  var hdr = { 'User-Agent': G_UA, Accept: '*/*', Referer: 'https://www.vidy.st/' };
  var sj = gJson(await ctx.http.get(api + '/seed?mediaId=' + mid, { headers: hdr }));
  if (!sj || !sj.seed) return [];
  var regions = (ctx.config.sources.vidcloud || {}).regions || ['miami', 'boise', 'seattle', 'atlanta', 'phoenix', 'portland', 'dallas'];
  var q = 'title=' + encodeURIComponent(d.title) + '&mediaType=' + (tv ? 'tv' : 'movie') + '&year=' + encodeURIComponent(d.year || '') +
    '&totalSeasons=' + (tv ? Math.max(se.s, d.seasons || 1) : 1) + '&episodeId=' + (tv ? se.e : 1) + '&seasonId=' + (tv ? se.s : 1) +
    '&tmdbId=' + mid + '&imdbId=' + encodeURIComponent(d.imdbId || '') + '&enc=2&seed=' + encodeURIComponent(sj.seed);
  var data = null;
  for (var i = 0; i < regions.length && !data; i += 1) {
    var r = await ctx.http.get(api + '/' + regions[i] + '/sources?' + q, { headers: hdr, timeoutMs: 9000 });
    if (!r || r.status >= 400 || !r.text || r.text.charAt(0) === '{') continue;
    try { data = vcDecrypt(r.text.trim(), sj.seed, mid); } catch (e) { data = null; }
    if (data && !(Array.isArray(data.sources) && data.sources.length)) data = null;
  }
  if (!data) return [];
  var subs = (data.subtitles || []).filter(function (c) { return c && c.url; }).map(function (c, k) { return gSub('vc-' + k, c.url, c.lang || c.language || ''); });
  return data.sources.filter(function (s) { return s && /\.m3u8(?:$|[?#])/i.test(s.url || ''); }).map(function (s) {
    return gStream('VidCloud', s.url, { quality: gQuality(String(s.quality || ''), '1080p'), kind: 'hls', headers: { Referer: 'https://www.vidy.st/', Origin: 'https://www.vidy.st', 'User-Agent': G_UA }, subtitles: subs });
  });
}

var vidcloud = {
  id: 'vidcloud', name: 'VidCloud', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, vcRun(ctx, req), []); }
};

// ---- NetMirror (Netflix / Prime Video / Hotstar yansısı, NewTV API) ----

async function nmRun(ctx, req) {
  var bases = candidates(ctx.config, 'netmirror');
  if (!bases.length || !req.details) return [];
  var api = bases[0].replace(/\/?$/, '/');
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var call = async function (route, ott, params, extra) {
    var h = Object.assign({ 'x-requested-with': 'NetmirrorNewTV v1.0', 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0 /OS.GatuNewTV v1.0', Accept: 'application/json' }, extra || {});
    if (ott) h.ott = ott;
    var qs = params ? '?' + formEncode(params) : '';
    return gJson(await ctx.http.get(api + route + qs, { headers: h, timeoutMs: 9000 }));
  };
  var tj = await call('otp.php', null, null, { otp: '111111' });
  var token = tj && tj.status === 'ok' && tj.usertoken ? String(tj.usertoken) : '';
  if (!token) return [];
  var titles = [d.title].concat(d.originalTitle && d.originalTitle !== d.title ? [d.originalTitle] : []);
  var norm = function (s) { return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim(); };
  var plats = [['nf', 'Netflix'], ['pv', 'Prime Video'], ['hs', 'Disney+ Hotstar']];
  var got = await gMapLimit(plats, 3, async function (pl) {
    var cands = [];
    for (var t = 0; t < titles.length; t += 1) {
      var sr = await call('search.php', pl[0], { s: titles[t] });
      ((sr && sr.searchResult) || []).forEach(function (x) {
        if (!x || !x.id || cands.some(function (c) { return c.id === String(x.id); })) return;
        var a = norm(x.t), b = norm(titles[t]);
        var sc = a === b ? 2 : (a.indexOf(b) === 0 || b.indexOf(a) === 0 ? 1 : 0);
        if (sc) cands.push({ id: String(x.id), sc: sc });
      });
      if (cands.some(function (c) { return c.sc === 2; })) break;
    }
    cands.sort(function (a, b) { return b.sc - a.sc; });
    var post = null;
    var pid = '';
    for (var i = 0; i < cands.length && i < 3 && !post; i += 1) {
      var p = await call('post.php', pl[0], { id: cands[i].id });
      if (!p || p.type !== (tv ? 't' : 'm')) continue;
      var py = parseInt(String(p.year || ''), 10);
      if (d.year && py && Math.abs(py - d.year) > 1) continue;
      post = p;
      pid = String(p.main_id || cands[i].id);
    }
    if (!post) return [];
    var cid = pid;
    if (tv) {
      var sea = (post.season || []).filter(function (s, k) {
        var m = /(\d+)/.exec(String(s.s || '').replace(/\(\s*\d+\s*EP\s*\)/i, ''));
        return (m ? parseInt(m[1], 10) : k + 1) === se.s;
      })[0];
      cid = '';
      for (var page = 1; sea && sea.id && page <= 12 && !cid; page += 1) {
        var ej = await call('episodes.php', pl[0], { id: sea.id, page: String(page) });
        if (!ej) break;
        (ej.episodes || []).forEach(function (e) { if (e && e.id && parseInt(String(e.ep), 10) === se.e) cid = String(e.id); });
        if (!(Number(ej.nextPageShow) === 1 && Number(ej.nextPage) > page)) break;
      }
      if (!cid) return [];
    }
    var pj = await call('player.php', pl[0], { id: cid }, { usertoken: token });
    var link = pj && pj.video_link ? String(pj.video_link) : '';
    var inm = /[?&]in=([^&#]*)/.exec(link);
    if (!link || !inm || /^unknown/i.test(inm[1])) return [];
    return [gStream('NetMirror', link, { server: pl[1], quality: '1080p', kind: 'hls', headers: { Referer: String(pj.referer || 'https://net52.cc'), 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0' } })];
  });
  return gFlat(got);
}

var netmirror = {
  id: 'netmirror', name: 'NetMirror', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, nmRun(ctx, req), []); }
};

// ---- VidRock (AES-256-GCM, sabit anahtar) ----

function vidrockDecrypt(s) {
  var raw = base64Bytes(String(s).replace(/-/g, '+').replace(/_/g, '/'));
  if (raw.length < 28) return '';
  var key = hexBytes('7f3e9c2a8b5d1f4e6a9c3b7d2e5f8a1c4b6d9e2f5a8c1b4d7e9f2a5c8b1d4e7f');
  var iv = raw.slice(0, 12).concat([0, 0, 0, 2]);
  return utf8Text(gAesCtr(key, iv, raw.slice(12, raw.length - 16)));
}

async function vrRun(ctx, req) {
  var bases = candidates(ctx.config, 'vidrock');
  if (!bases.length) return [];
  var base = bases[0].replace(/\/$/, '');
  var j = gJson(await ctx.http.get(base + '/api' + gTmdbPath(req), { headers: { 'User-Agent': G_UA, Accept: 'application/json', Referer: base + '/', Origin: base } }));
  if (!j || typeof j !== 'object') return [];
  var hdr = { Referer: base + '/', Origin: base, 'User-Agent': G_UA, Accept: '*/*' };
  var out = [];
  Object.keys(j).forEach(function (name) {
    var it = j[name] || {};
    if (!it.url) return;
    var dec = '';
    try { dec = vidrockDecrypt(it.url).trim(); } catch (e) { dec = ''; }
    var lang = it.language && it.language !== 'English' ? it.language : '';
    var push = function (u, q) {
      if (!/^https?:/.test(u)) return;
      out.push(gStream('VidRock', u, { server: name + (lang ? ' (' + lang + ')' : ''), quality: gQuality(String(q || ''), '1080p'), kind: /\.mp4(\?|$)/i.test(u) ? 'mp4' : 'hls', headers: hdr, subtitles: gVyperSubs(req) }));
    };
    if (dec.charAt(0) === '[') {
      try { JSON.parse(dec).forEach(function (x) { if (x && x.url) push(x.url, x.resolution); }); } catch (e2) { /* atla */ }
    } else push(dec, '');
  });
  return out.slice(0, 10);
}

var vidrock = {
  id: 'vidrock', name: 'VidRock', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(20000, vrRun(ctx, req), []); }
};

// ---- VidLink (enc-dec ile şifreli kimlik) ----

async function vlRun(ctx, req) {
  var bases = candidates(ctx.config, 'vidlink');
  if (!bases.length) return [];
  var base = bases[0].replace(/\/$/, '');
  var dec = ((ctx.config.sources.vidlink || {}).decrypt || ['https://enc-dec.app/api'])[0].replace(/\/$/, '');
  var ej = gJson(await ctx.http.get(dec + '/enc-vidlink?text=' + encodeURIComponent(req.tmdbId), { headers: { 'User-Agent': G_UA } }));
  if (!ej || !ej.result) return [];
  var se = gSE(req);
  var url = base + '/api/b' + (gIsTv(req) ? '/tv/' + ej.result + '/' + se.s + '/' + se.e : '/movie/' + ej.result);
  var hdr = { 'User-Agent': G_UA, Referer: base + '/', Origin: base };
  var j = gJson(await ctx.http.get(url, { headers: hdr }));
  var st = j && j.stream;
  if (!st) return [];
  var subs = (st.captions || []).filter(function (c) { return c && (c.url || c.id); }).map(function (c, i) { return gSub('vl-' + i, c.url || c.id, c.language || c.lang || ''); });
  var out = [];
  if (st.qualities && typeof st.qualities === 'object') {
    Object.keys(st.qualities).forEach(function (k) {
      var q = st.qualities[k];
      if (q && q.url) out.push(gStream('VidLink', q.url, { quality: gQuality(k, '1080p'), headers: hdr, subtitles: subs }));
    });
  }
  if (st.playlist) out.push(gStream('VidLink', st.playlist, { quality: '1080p', kind: 'hls', headers: hdr, subtitles: subs }));
  return out;
}

var vidlink = {
  id: 'vidlink', name: 'VidLink', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(20000, vlRun(ctx, req), []); }
};

// ---- Watch2Movies (movies2watch.tv: arama → pl_url → sunucu sayfaları) ----

async function w2mRun(ctx, req) {
  var bases = candidates(ctx.config, 'w2mtv');
  if (!bases.length || !req.details) return [];
  var base = bases[0].replace(/\/$/, '');
  var tv = gIsTv(req);
  var r = await gGet(ctx, base + '/search?keyword=' + encodeURIComponent(req.details.title), { referer: base + '/' });
  var list = [];
  gClassBlocks(r && r.text || '', 'flw-item', 3000).forEach(function (b) {
    var h3 = /<h3[^>]*>([\s\S]*?)<\/h3>/i.exec(b.html);
    var a = gAnchors(h3 ? h3[1] : b.html).filter(function (x) { return x.href; })[0];
    if (!a) return;
    var isTv = /\/(tv|series)\//.test(a.href);
    if (isTv === tv) list.push({ title: a.text || gAttr('<a ' + a.tag + '>', 'title'), url: gAbs(a.href, base + '/') });
  });
  var pick = gPickResult(list, req);
  if (!pick) return [];
  var page = await gGet(ctx, pick.url, { referer: base + '/' });
  var pl = /const\s+pl_url\s*=\s*['"]([^'"]+)['"]/.exec(page && page.text || '');
  if (!pl) return [];
  var plr = await gGet(ctx, gAbs(pl[1], pick.url), { referer: pick.url, headers: { 'X-Requested-With': 'XMLHttpRequest' } });
  var srv = [];
  var re = /data-(?:id|linkid)\s*=\s*["'](https?:[^"']+)["']/gi;
  var m;
  while ((m = re.exec(plr && plr.text || ''))) if (srv.indexOf(m[1]) === -1) srv.push(decodeEntities(m[1]));
  var got = await gMapLimit(srv.slice(0, 5), 3, async function (u) {
    var s = await gGet(ctx, u, { referer: pick.url });
    var urls = (String(s && s.text || '').match(/https?:\/\/[^\s"'<>]+\.(?:m3u8|mp4)[^\s"'<>]*/gi) || []).slice(0, 2);
    return urls.map(function (x) { return gStream('Watch2Movies', x, { quality: gQuality(x, '1080p'), headers: { 'User-Agent': G_UA, Referer: u } }); });
  });
  return gFlat(got);
}

var w2mtv = {
  id: 'w2mtv', name: 'Watch2Movies TV', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(20000, w2mRun(ctx, req), []); }
};

// ---- Goojara (xmre.php arama → Wootly) ----

async function gooRun(ctx, req) {
  var bases = candidates(ctx.config, 'goojara');
  if (!bases.length || !req.details) return [];
  var base = bases[0].replace(/\/$/, '');
  var src = ctx.config.sources.goojara || {};
  var woot = ((src.player && src.player[0]) || 'https://web.wootly.ch').replace(/\/$/, '');
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var jar = gJar();
  var get = async function (u, ref, body) {
    var o = { jar: jar, referer: ref || base + '/watch-movies' };
    var r = body ? await gPost(ctx, gAbs(u, base + '/'), body, Object.assign(o, { headers: { 'X-Requested-With': 'XMLHttpRequest' } })) : await gGet(ctx, gAbs(u, base + '/'), o);
    if (r && r.text) {
      var c = /_3chk\('([a-f0-9]{6,32})','([a-f0-9]{8,100})'\)/.exec(r.text);
      if (c) jar.set(c[1], c[2]);
    }
    return r;
  };
  var home = await get('/watch-movies');
  var x = /"x=([a-f0-9]{6,64})&q="/.exec(home && home.text || '');
  if (!x) return [];
  var titleOk = function (text) {
    var m = /^(.+?)\s*\((\d{4})\)\s*$/.exec(stripTags(text));
    return m && Number(m[2]) === d.year && titleScore(d.title, null, m[1], null) >= 0.8;
  };
  var pageHit = null;
  var hitUrl = '';
  var queries = [d.title].concat(d.originalTitle && d.originalTitle !== d.title ? [d.originalTitle] : []);
  for (var qi = 0; qi < queries.length && !pageHit; qi += 1) {
    var sr = await get('/xmre.php', null, 'x=' + encodeURIComponent(x[1]) + '&q=' + encodeURIComponent(queries[qi]));
    var rows = gAnchors(sr && sr.text || '').filter(function (a) { return new RegExp('^/' + (tv ? 't' : 'm') + '[A-Za-z0-9]{4,12}$').test(a.href) && titleOk(a.text); }).slice(0, 2);
    for (var k = 0; k < rows.length && !pageHit; k += 1) {
      var pr = await get(rows[k].href);
      var ubv = /\bdata-ubv=["'](tt\d+)/.exec(pr && pr.text || '');
      if (pr && (tv ? (!ubv || !d.imdbId || ubv[1] === d.imdbId) : (d.imdbId && ubv && ubv[1] === d.imdbId))) { pageHit = pr; hitUrl = rows[k].href; }
    }
  }
  if (!pageHit) return [];
  var cur = pageHit;
  if (tv) {
    var sid = /\bid=["']seon["']\s+data-id=["'](\d{1,12})["']/.exec(pageHit.text);
    if (!sid) return [];
    var eps = await get('/xmre.php', base + hitUrl, 's=' + se.s + '&t=' + sid[1]);
    var epHref = '';
    String(eps && eps.text || '').split('<div class="seho">').slice(1).forEach(function (blk) {
      var n = /class=["']sea["']>\s*(\d+)/.exec(blk);
      if (n && Number(n[1]) === se.e && !epHref) {
        var h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(blk);
        var a = gAnchors(h1 ? h1[1] : '').filter(function (z) { return /^\/e[A-Za-z0-9]{4,12}$/.test(z.href); })[0];
        if (a) epHref = a.href;
      }
    });
    if (!epHref) return [];
    cur = await get(epHref, base + hitUrl);
    if (!cur) return [];
  }
  var go = gAnchors(cur.text).filter(function (a) { return /^Wootly(?:\s|$)/i.test(a.text) && /\/go\.php\?url=/.test(a.href); })[0];
  if (!go) return [];
  var wp = await gGet(ctx, gAbs(go.href, base + '/'), { jar: jar, referer: cur.finalUrl || base + '/' });
  var ifr = /<iframe\b[^>]*>/i.exec(wp && wp.text || '');
  var eu = ifr ? gAbs(gAttr(ifr[0], 'src'), wp.finalUrl || woot + '/') : '';
  if (!/\/e\//.test(eu)) return [];
  var ep = await gGet(ctx, eu, { referer: wp.finalUrl });
  if (!ep || /cf-turnstile|g-recaptcha|h-captcha/.test(ep.text)) return [];
  if (/<form\b[^>]*id=["']jgb["'][^>]*>\s*<input\b[^>]*name=["']qdfx["'][^>]*value=["']1["']/.test(ep.text)) ep = await gPost(ctx, eu, 'qdfx=1', { referer: eu });
  var vd = /\bvar\s+vd=["']([A-Za-z0-9_-]{1,100})["']/.exec(ep && ep.text || '');
  var tk = /\btk=["']([A-Za-z0-9_-]{1,200})["']/.exec(ep && ep.text || '');
  if (!vd || !tk) return [];
  var gr = await gGet(ctx, gOrigin(eu) + '/grabm?t=' + encodeURIComponent(tk[1]) + '&id=' + encodeURIComponent(vd[1]), { referer: eu });
  var u = String(gr && gr.text || '').trim();
  if (!/^https?:\/\/[^/]+\/source/.test(u)) return [];
  var title = stripTags((/<title\b[^>]*>([\s\S]{0,600}?)<\/title>/i.exec(wp.text) || [])[1] || '');
  return [gStream('Goojara', u, { file: title, quality: gQuality(title, '720p'), kind: 'mp4', headers: { Referer: gOrigin(eu) + '/', 'User-Agent': G_UA } })];
}

var goojara = {
  id: 'goojara', name: 'Goojara', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, gooRun(ctx, req), []); }
};

// ---- HDRezka (çeviri seçimi: Türkçe dublaj + özgün; voidboost MP4) ----

var REZKA_TRASH = (function () {
  var ch = ['@', '#', '!', '^', '$'];
  var out = [];
  ch.forEach(function (a) { ch.forEach(function (b) { out.push(a + b); ch.forEach(function (c) { out.push(a + b + c); }); }); });
  return out.map(function (s) { return gBytesB64(strBytes(s)) + '='.repeat((4 - gBytesB64(strBytes(s)).length % 4) % 4); });
})();

function rezkaDecode(s) {
  s = String(s || '');
  if (s.indexOf('#h') !== 0) return s;
  var body = s.slice(2).replace(/\\\//g, '/');
  for (var i = 0; i < 3; i += 1) REZKA_TRASH.forEach(function (t) { body = body.split('//_//' + t).join(''); });
  body = body.split('//_//').join('');
  try { return utf8Text(base64Bytes(body)); } catch (e) { return ''; }
}

function rezkaFiles(urlField) {
  var out = [];
  var re = /\[([^\]]{1,40})\]([^\[]+)/g;
  var m;
  var dec = rezkaDecode(urlField);
  while ((m = re.exec(dec))) {
    if (!/^(?:(?:240|360|480|576|720|1080|1440|2160)p(?: Ultra)?|[24]K)$/i.test(m[1].trim())) continue;
    var q = /^4k$/i.test(m[1]) ? '2160p' : /^2k$/i.test(m[1]) ? '1440p' : m[1].replace(/\s*Ultra/i, '').toLowerCase();
    var mp4 = m[2].split(' or ').map(function (x) { return x.trim().replace(/,$/, ''); }).filter(function (x) { return /^https?:\/\/.+\.mp4(\?|$|:)/.test(x); })[0];
    if (mp4 && !out.some(function (o) { return o.url === mp4; })) out.push({ url: mp4.replace(/:hls:manifest\.m3u8$/, ''), q: q });
  }
  out.sort(function (a, b) { return parseInt(b.q, 10) - parseInt(a.q, 10); });
  return out.slice(0, 3);
}

async function rezkaRun(ctx, req) {
  var bases = candidates(ctx.config, 'hdrezka');
  var d = req.details;
  if (!bases.length || !d || !d.imdbId) return [];
  var base = bases[0].replace(/\/$/, '');
  var tv = gIsTv(req);
  var se = gSE(req);
  var kinds = tv ? '(?:series|cartoons)' : '(?:films|cartoons|animation)';
  var hit = null;
  var hitId = '';
  var queries = [d.originalTitle || d.title, d.title].filter(function (q, i, a) { return q && a.indexOf(q) === i; });
  for (var qi = 0; qi < queries.length && !hit; qi += 1) {
    var sr = await gGet(ctx, base + '/search/?do=search&subaction=search&q=' + encodeURIComponent(queries[qi]), { referer: base + '/' });
    var items = String(sr && sr.text || '').split(/<div\b[^>]*class=["']b-content__inline_item["']/i).slice(1, 20);
    for (var k = 0; k < items.length && k < 4 && !hit; k += 1) {
      var tag = '<div ' + items[k].slice(0, items[k].indexOf('>') + 1);
      var u = gAttr(tag, 'data-url');
      var id = gAttr(tag, 'data-id');
      if (!u || !id || !new RegExp('/' + kinds + '/[a-z-]+/' + id + '-').test(u)) continue;
      var pg = await gGet(ctx, u, { referer: base + '/' });
      if (!pg || pg.status >= 400) continue;
      var imdb = '';
      gAnchors(pg.text).forEach(function (a) {
        if (a.text !== 'IMDb') return;
        var h = a.href;
        var hm = /\/help\/([A-Za-z0-9+/=%]{8,600})\/?$/.exec(h);
        if (hm) { try { h = decodeURIComponent(base64Latin1(decodeURIComponent(hm[1]))); } catch (e) { /* olduğu gibi */ } }
        var tm = /imdb\.com\/title\/(tt\d+)/.exec(h);
        if (tm) imdb = tm[1];
      });
      if (imdb === d.imdbId) { hit = pg; hitId = id; }
    }
  }
  if (!hit) return [];
  var trans = [];
  var tre = /<(li|a)\b([^>]*\bclass=["'][^"']*b-translator__item\b[^>]*)>([\s\S]{0,1000}?)<\/\1>/gi;
  var tm2;
  while ((tm2 = tre.exec(hit.text))) {
    var t = '<' + tm2[1] + tm2[2] + '>';
    var tid = gAttr(t, 'data-translator_id');
    var nm = stripTags(gAttr(t, 'title') || tm2[3]);
    if (!/^\d{1,6}$/.test(tid) || /b-prem|premium/.test(gAttr(t, 'class')) || gAttr(t, 'data-camrip') === '1' || gAttr(t, 'data-ads') === '1') continue;
    var turk = /Türkçe|Turkish|Турецкий/i.test(nm);
    var orig = /^Оригинал(?:\s|$)/.test(nm);
    if ((turk || orig) && !trans.some(function (x) { return x.id === tid; })) trans.push({ id: tid, turk: turk });
  }
  if (!trans.length) {
    var def = /initCDN(?:Movies|Series)Events\(\s*\d+\s*,\s*(\d+)/.exec(hit.text);
    if (def) trans.push({ id: def[1], turk: false });
  }
  trans.sort(function (a, b) { return (a.turk ? 0 : 1) - (b.turk ? 0 : 1); });
  var out = [];
  for (var ti = 0; ti < trans.length && ti < 2; ti += 1) {
    var body = { id: hitId, translator_id: trans[ti].id };
    if (tv) { body.season = se.s; body.episode = se.e; body.action = 'get_stream'; } else { body.is_camrip = 0; body.is_ads = 0; body.is_director = 0; body.action = 'get_movie'; }
    var cr = gJson(await gPost(ctx, base + '/ajax/get_cdn_series/?t=' + Date.now(), body, { referer: base + '/', headers: { 'X-Requested-With': 'XMLHttpRequest' } }));
    if (!cr || cr.success !== true || cr.premium_content) continue;
    var subs = [];
    var sre = /\[([^\]]{1,50})\](https:\/\/[^,\s]+)/g;
    var sm;
    while ((sm = sre.exec(String(cr.subtitle || ''))) && subs.length < 8) if (/\.(srt|vtt)(\?|$)/i.test(sm[2])) subs.push(gSub('rz-' + subs.length, sm[2], sm[1]));
    rezkaFiles(cr.url).forEach(function (f) {
      out.push(gStream('HDRezka', f.url, { server: trans[ti].turk ? 'Türkçe Dublaj' : 'Orijinal', audio: trans[ti].turk ? 'Türkçe' : '', quality: f.q, kind: 'mp4', headers: { Referer: base + '/', 'User-Agent': G_UA }, subtitles: subs, language: trans[ti].turk ? 'tr' : 'en' }));
    });
  }
  return out;
}

var hdrezka = {
  id: 'hdrezka', name: 'HDRezka', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, rezkaRun(ctx, req), []); }
};

// ---- PlayIMDb (vaplayer stream verisi) ----

async function playimdbRun(ctx, req) {
  var bases = candidates(ctx.config, 'playimdb');
  if (!bases.length) return [];
  var api = bases[0].replace(/\/$/, '');
  var se = gSE(req);
  var url = api + '/api.php?tmdb=' + encodeURIComponent(req.tmdbId) + '&type=' + (gIsTv(req) ? 'tv&season=' + se.s + '&episode=' + se.e : 'movie');
  var hdr = { 'User-Agent': G_UA, Origin: 'https://nextgencloudfabric.com', Referer: 'https://nextgencloudfabric.com/' };
  var j = gJson(await ctx.http.get(url, { headers: hdr }));
  if (!j || String(j.status_code) !== '200' || !j.data || !Array.isArray(j.data.stream_urls)) return [];
  var file = String(j.data.file_name || '');
  var subs = (j.default_subs || []).filter(function (s) { return s && s.url; }).map(function (s, i) { return gSub('pi-' + i, s.url, s.lang || s.code || ''); });
  return j.data.stream_urls.filter(function (u) { return /^https?:/.test(u); }).map(function (u, i) {
    return gStream('PlayIMDb', u, { server: 'Server ' + (i + 1), file: file, quality: gQuality(file, '1080p'), headers: hdr, subtitles: subs });
  });
}

var playimdb = {
  id: 'playimdb', name: 'PlayIMDb', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(15000, playimdbRun(ctx, req), []); }
};

ADAPTERS.push(vidcloud, netmirror, vidrock, vidlink, w2mtv, goojara, hdrezka, playimdb);

// ---- Global parti 5: yabancı anime (AniList eşlemeli) ----

// Cinemeta bölüm tarihi + AniList araması → {alId, episode, title}
async function gAnilist(ctx, req) {
  if (req._al !== undefined) return req._al;
  req._al = null;
  var d = req.details || {};
  var tv = gIsTv(req);
  var se = gSE(req);
  var date = '';
  var epTitle = '';
  var dayIndex = 1;
  if (d.imdbId) {
    var cm = gJson(await ctx.http.get('https://v3-cinemeta.strem.io/meta/' + (tv ? 'series' : 'movie') + '/' + d.imdbId + '.json', { headers: { Accept: 'application/json' } }));
    var meta = cm && cm.meta;
    if (meta) {
      if (!tv) date = String(meta.released || '').slice(0, 10);
      else {
        var vids = meta.videos || [];
        var t = vids.filter(function (v) { return Number(v.season) === se.s && Number(v.episode || v.number) === se.e; })[0];
        if (t && t.released) {
          date = String(t.released).slice(0, 10);
          epTitle = t.name || t.title || '';
          dayIndex = vids.filter(function (v) { return Number(v.season) === se.s && String(v.released || '').slice(0, 10) === date && Number(v.episode || v.number) < se.e; }).length + 1;
        }
      }
    }
  }
  if (!date && d.year && !tv) date = d.year + '-01-01';
  if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
  var q = 'query($search:String){Page(perPage:20){media(search:$search,type:ANIME){id format episodes title{romaji english native}startDate{year month day}endDate{year month day}streamingEpisodes{title}}}}';
  var aj = gJson(await ctx.http.post('https://graphql.anilist.co', JSON.stringify({ query: q, variables: { search: d.title } }), { headers: { 'Content-Type': 'application/json', Accept: 'application/json' } }));
  var list = (aj && aj.data && aj.data.Page && aj.data.Page.media) || [];
  var target = Date.parse(date);
  var day = 86400000;
  for (var i = 0; i < list.length; i += 1) {
    var a = list[i];
    var s = a.startDate || {};
    if (!s.year || !s.month || !s.day) continue;
    var start = Date.UTC(s.year, s.month - 1, s.day);
    var single = a.format === 'MOVIE' || a.format === 'SPECIAL' || a.episodes === 1;
    var ok = false;
    if (single) ok = Math.abs(target - start) <= 2 * day;
    else if (target >= start - 2 * day) {
      var e = a.endDate || {};
      ok = e.year ? target <= Date.UTC(e.year, (e.month || 12) - 1, e.day || 31) + 2 * day : true;
    }
    if (!ok) continue;
    var ep = !single && tv ? se.e : dayIndex;
    var sEps = a.streamingEpisodes || [];
    if (sEps.length > 1 && epTitle) {
      var ct = epTitle.toLowerCase().replace(/[^a-z0-9]/g, '');
      for (var j = 0; j < sEps.length; j += 1) {
        var ca = String(sEps[j].title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (ca && ct && (ca.indexOf(ct) !== -1 || ct.indexOf(ca) !== -1)) { ep = j + 1; break; }
      }
    }
    req._al = { alId: a.id, episode: ep, title: (a.title && (a.title.english || a.title.romaji)) || d.title, names: [a.title && a.title.english, a.title && a.title.romaji].filter(Boolean) };
    return req._al;
  }
  return null;
}

// ---- Kurage (tRPC, AniList kimliğiyle; altyazılı + dublaj) ----

async function kurageRun(ctx, req) {
  var bases = candidates(ctx.config, 'kurage');
  if (!bases.length || !req.details || !gAnim(req)) return [];
  var base = bases[0].replace(/\/$/, '');
  var al = await gAnilist(ctx, req);
  if (!al) return [];
  var hdr = { 'User-Agent': G_UA, Accept: 'application/json', Origin: base, Referer: base + '/', 'trpc-accept': 'application/json', 'x-trpc-source': 'nextjs-react' };
  var got = await Promise.all(['sub', 'dub'].map(async function (lang) {
    var input = encodeURIComponent(JSON.stringify({ 0: { json: { animeId: Number(al.alId), episode: Number(al.episode), language: lang } } }));
    var j = gJson(await ctx.http.get(base + '/api/trpc/episodes.source?batch=1&input=' + input, { headers: hdr, timeoutMs: 8000 }));
    var out = [];
    (Array.isArray(j) ? j : []).forEach(function (r) {
      var servers = (r && r.result && r.result.data && r.result.data.json && r.result.data.json.servers) || [];
      servers.forEach(function (s) {
        if (!s || !s.url) return;
        var u = s.url.charAt(0) === '/' ? base + s.url : s.url;
        var extra = {};
        var hm = /[?&]headers=([^&]+)/.exec(u);
        if (hm) { try { extra = JSON.parse(base64Latin1(decodeURIComponent(hm[1]))); } catch (e) { extra = {}; } }
        out.push(gStream('Kurage', u, { server: (s.name || 'Server') + ' · ' + (s.language || lang).toUpperCase(), quality: '1080p', kind: 'hls', headers: Object.assign({ 'User-Agent': G_UA, Referer: base + '/' }, extra), language: 'ja' }));
      });
    });
    return out;
  }));
  return gFlat(got);
}

var kurage = {
  id: 'kurage', name: 'Kurage', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(25000, kurageRun(ctx, req), []); }
};

// FlixCloud gömüsü (/e/<id>) → indirme verisi → hazırsa imzalı dosya adresi.
async function flixcloudDownload(ctx, flix, embedUrl) {
  var m = /\/e\/([a-z0-9]+)/i.exec(String(embedUrl || ''));
  if (!m) return null;
  var dl = { Accept: '*/*', Referer: flix + '/', 'User-Agent': G_UA };
  var r = await ctx.http.get(flix + '/d/' + m[1] + '/__data.json', { headers: dl });
  var t = String(r && r.text || '');
  var fid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(t);
  var tok = /eyJ[\w-]+\.[\w-]+\.[\w-]+/.exec(t);
  var host = /https:\/\/[a-z0-9-]+\.flixcloud\.cc/i.exec(t);
  if (!fid || !tok) return null;
  var h = host ? host[0] : flix;
  var pr = await ctx.http.get(h + '/download/' + fid[0] + '/progress?token=' + tok[0], { headers: dl });
  if (!pr || !/"ready"/.test(pr.text || '')) return null;
  var res = /(\d{3,4}p)/.exec(t);
  var size = /"(\d+(?:\.\d+)?\s*[KMG]B)"/i.exec(t);
  return { url: h + '/download/' + fid[0] + '?token=' + tok[0], quality: res ? res[1] : '1080p', size: size ? size[1] : '', headers: dl };
}

// ---- ReAnime (flix sunucuları → FlixCloud indirme) ----

async function reanimeRun(ctx, req) {
  var bases = candidates(ctx.config, 'reanime');
  if (!bases.length || !req.details || !gAnim(req)) return [];
  var al = await gAnilist(ctx, req);
  if (!al) return [];
  var flix = (((ctx.config.sources.reanime || {}).player || [])[0] || 'https://flixcloud.cc').replace(/\/$/, '');
  var base = '';
  var servers = [];
  for (var b = 0; b < bases.length && !servers.length; b += 1) {
    base = bases[b].replace(/\/$/, '');
    var j = gJson(await gGet(ctx, base + '/api/flix/' + al.alId + '/' + al.episode, { referer: base + '/watch/anime?ep=' + al.episode, headers: { Accept: 'application/json' } }));
    if (j && j.success && Array.isArray(j.servers)) servers = j.servers;
  }
  var got = await gMapLimit(servers.filter(function (s) { return s && s.dataLink; }).slice(0, 6), 3, async function (s) {
    var f = await flixcloudDownload(ctx, flix, s.dataLink);
    if (!f) return null;
    var lang = String(s.dataType || 'sub').toLowerCase();
    return gStream('ReAnime', f.url, {
      server: (s.serverName || 'HD') + ' · ' + (lang === 'dub' ? 'English Dub' : 'Japanese Sub'), quality: f.quality,
      size: f.size, kind: 'mkv', headers: f.headers, language: 'ja'
    });
  });
  return got.filter(Boolean);
}

var reanime = {
  id: 'reanime', name: 'ReAnime', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, reanimeRun(ctx, req), []); }
};

// ---- AniZone (arama öğeleri JSON → vidstack oynatıcı) ----

async function anizoneRun(ctx, req) {
  var bases = candidates(ctx.config, 'anizone');
  if (!bases.length || !req.details || !gAnim(req)) return [];
  var base = bases[0].replace(/\/$/, '');
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var r = await gGet(ctx, base + '/anime?search=' + encodeURIComponent(d.title || d.originalTitle), { referer: base + '/' });
  var im = /items:\s*JSON\.parse\('((?:[^'\\]|\\.)*)'\)/.exec(r && r.text || '');
  if (!im) return [];
  var items;
  try { items = JSON.parse(im[1].replace(/\\u0022/g, '"')); } catch (e) { return []; }
  var norm = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); };
  var nt = norm(d.title), no = norm(d.originalTitle);
  var titlesOf = function (it) { return [it.main_title].concat(it.title_list && typeof it.title_list === 'object' ? Object.keys(it.title_list).map(function (k) { return it.title_list[k]; }) : []).filter(Boolean); };
  var matches = (items || []).filter(function (it) {
    return titlesOf(it).some(function (t) { var n = norm(t); return n && (n === nt || n === no || (nt && (n.indexOf(nt) !== -1 || nt.indexOf(n) !== -1))); });
  });
  if (!matches.length) return [];
  var pick = matches[0];
  if (tv && se.s > 1) {
    var sre = new RegExp('season\\s*' + se.s + '\\b|\\b' + se.s + '(?:nd|rd|th)?\\s*season\\b|\\bs' + se.s + '\\b', 'i');
    pick = matches.filter(function (it) { return titlesOf(it).some(function (t) { return sre.test(t); }); })[0] || matches[0];
  } else if (tv) {
    pick = matches.filter(function (it) { return !titlesOf(it).some(function (t) { return /season\s*[2-9]|\b[2-9](?:nd|rd|th)\s*season/i.test(t); }); })[0] || matches[0];
  }
  var page = await gGet(ctx, base + '/anime/' + pick.slug + '/' + (tv ? se.e : 1), { referer: base + '/' });
  var html = page && page.text || '';
  var cdn = (((ctx.config.sources.anizone || {}).player || [])[0] || 'https://seiryuu.vid-cdn.xyz').replace(/\/$/, '');
  var src = '';
  var subs = [];
  var pm = /vidstackPlayer\(JSON\.parse\('((?:[^'\\]|\\.)*)'\)\)/.exec(html);
  if (pm) {
    try {
      var data = JSON.parse(pm[1].replace(/\\u0022/g, '"').replace(/\\\//g, '/').replace(/\\\\/g, '\\'));
      src = data.src || '';
      (data.subtitles || []).forEach(function (s, i) { if (s && s.url) subs.push(gSub('az-' + i, /^http/.test(s.url) ? s.url : cdn + '/' + s.url, s.language || s.title || 'English')); });
    } catch (e) { src = ''; }
  }
  if (!src) { var mm = /https:[^"'\s]+master\.m3u8/.exec(html); if (mm) src = mm[0].replace(/\\/g, ''); }
  if (!src) return [];
  var fmt = /English/.test(html) && /Japanese/.test(html) ? 'Sub & Dub' : (/English/.test(html) ? 'Dub' : 'Sub');
  return [gStream('AniZone', src, { server: fmt, quality: '1080p', kind: 'hls', headers: { 'User-Agent': G_UA, Referer: base + '/' }, subtitles: subs, language: 'ja' })];
}

var anizone = {
  id: 'anizone', name: 'AniZone', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(20000, anizoneRun(ctx, req), []); }
};

// ---- WordPress anime temaları (AnimeSalt, AnimeWorld): bölüm sayfası → oynatıcı listeleri → Abyss ----

async function wpAnimeRun(ctx, req, id, name) {
  var bases = candidates(ctx.config, id);
  if (!bases.length || !req.details || !gAnim(req)) return [];
  var base = bases[0].replace(/\/$/, '');
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var r = await gGet(ctx, base + '/?s=' + encodeURIComponent(d.title), { referer: base + '/' });
  var list = [];
  var are = /<article\b[\s\S]*?<\/article>/gi;
  var am;
  while ((am = are.exec(r && r.text || ''))) {
    var t = gClassText(am[0], 'entry-title') || gClassText(am[0], 'title');
    var a = gAnchors(am[0]).filter(function (x) { return /\/(series|movies)\//.test(x.href); })[0];
    if (a) list.push({ title: t || a.text || gAttr('<a ' + a.tag + '>', 'title'), url: gAbs(a.href, base + '/'), series: /\/series\//.test(a.href) });
  }
  list = list.filter(function (x) { return x.series === tv; }).concat(list.filter(function (x) { return x.series !== tv; }));
  var pick = gPickResult(list, req);
  if (!pick) return [];
  var target = pick.url;
  if (tv && pick.series) {
    var sp = await gGet(ctx, pick.url, { referer: base + '/' });
    var eps = gAnchors(sp && sp.text || '').filter(function (x) { return /\/episode\//.test(x.href); });
    var res = [new RegExp('[/-]' + se.s + 'x0?' + se.e + '[/]', 'i'), new RegExp('s0?' + se.s + '[-_e]0?' + se.e + '\\b', 'i'), new RegExp('season[-_\\s]*' + se.s + '[-_\\s]*episode[-_\\s]*' + se.e + '\\b', 'i')];
    var ep = null;
    for (var k = 0; k < res.length && !ep; k += 1) ep = eps.filter(function (x) { return res[k].test(x.href + '/') || res[k].test(x.text); })[0] || null;
    var slug = /\/series\/([^/]+)/.exec(pick.url);
    target = ep ? gAbs(ep.href, base + '/') : (slug ? base + '/episode/' + slug[1] + '-' + se.s + 'x' + se.e + '/' : '');
  }
  if (!target) return [];
  var page = await gGet(ctx, target, { referer: base + '/' });
  if (!page || page.status >= 400) return [];
  var jobs = [];
  var addList = function (b64) {
    var arr;
    try { arr = JSON.parse(utf8Text(base64Bytes(decodeURIComponent(b64)))); } catch (e) { arr = null; }
    (Array.isArray(arr) ? arr : []).forEach(function (it) { if (it && it.link) jobs.push({ link: it.link, lang: it.language || '' }); });
  };
  var pre = /player1?\.php\?data=([^&"'\s]+)/gi;
  var pm;
  while ((pm = pre.exec(page.text))) addList(pm[1]);
  var ifr = /<iframe[^>]+(?:data-src|src)=["']([^"']+)["']/gi;
  var im;
  var dubPlayers = [];
  while ((im = ifr.exec(page.text))) {
    var u = gAbs(decodeEntities(im[1]), target);
    if (/short\.icu|abyssplayer/i.test(u)) jobs.push({ link: u, lang: '' });
    else if (/dub-player/i.test(u)) dubPlayers.push(u);
  }
  for (var dp = 0; dp < dubPlayers.length && dp < 2; dp += 1) {
    var dr = await gGet(ctx, dubPlayers[dp], { referer: target });
    var cm = /var\s+CONFIG\s*=\s*(\{[\s\S]*?\});/.exec(dr && dr.text || '');
    if (!cm) continue;
    try {
      var cfg = JSON.parse(cm[1]);
      var prefix = cfg.prefix || 'https://player.abyssplayer.com/';
      var names = { hin: 'Hindi', tam: 'Tamil', tel: 'Telugu', eng: 'English', jpn: 'Japanese' };
      Object.keys(cfg.ready || {}).forEach(function (lk) { if (cfg.ready[lk]) jobs.push({ link: prefix + cfg.ready[lk], lang: names[lk] || lk.toUpperCase() }); });
    } catch (e) { /* atla */ }
  }
  var seen = {};
  jobs = jobs.filter(function (j) { if (seen[j.link]) return false; seen[j.link] = 1; return true; });
  var got = await gMapLimit(jobs.slice(0, 4), 2, async function (it) {
    var items = await gAbyss(ctx, it.link);
    return items.map(function (x) { x.server = 'Abyss ' + (it.lang || ''); return x; });
  });
  return gToStreams(name, gFlat(got)).map(function (s) { s.language = 'hi'; return s; });
}

var animeworld = {
  id: 'animeworld', name: 'AnimeWorld', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, wpAnimeRun(ctx, req, 'animeworld', 'AnimeWorld'), []); }
};
animesalt.run = function (ctx, req) { return gWithin(30000, wpAnimeRun(ctx, req, 'animesalt', 'AnimeSalt'), []); };

// ---- AniKoto (ajax bölüm/sunucu listesi → MegaPlay, AES-256-CBC) ----

function megaplayDecrypt(enc) {
  var key = strBytes('i?LMTAx0Q6,:}50U');
  while (key.length < 32) key.push(0);
  var iv = strBytes("W0;27ToaUpl_P%'c");
  return utf8Text(aesCbcDecrypt(key, iv, base64Bytes(String(enc).replace(/-/g, '+').replace(/_/g, '/'))));
}

async function megaplayResolve(ctx, embed, referer) {
  var r = await gGet(ctx, embed, { referer: referer });
  var idm = /data-id=["'](\d+)["']/.exec(r && r.text || '');
  if (!idm) return null;
  var origin = gOrigin(embed);
  var j = gJson(await gGet(ctx, origin + '/stream/getSources?id=' + idm[1], { referer: embed, headers: { 'X-Requested-With': 'XMLHttpRequest' } }));
  if (!j) return null;
  var url = j.sources && j.sources.file;
  var tracks = j.tracks || [];
  if (!url && j.enc) {
    try {
      var p = JSON.parse(megaplayDecrypt(j.enc));
      url = Array.isArray(p) ? p[0] && p[0].file : p && p.file;
    } catch (e) { url = ''; }
  }
  if (!/^https?:/.test(url || '')) return null;
  return { url: url, origin: origin, subs: (Array.isArray(tracks) ? tracks : []).filter(function (t) { return t && t.file && /captions|subtitles/i.test(t.kind || 'captions'); }).map(function (t, i) { return gSub('mp-' + i, t.file, t.label || ''); }) };
}

async function anikotoRun(ctx, req) {
  var bases = candidates(ctx.config, 'anikoto');
  if (!bases.length || !req.details || !gAnim(req)) return [];
  var base = bases[0].replace(/\/$/, '');
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var q = tv && se.s > 1 ? d.title + ' Season ' + se.s : d.title;
  var r = await gGet(ctx, base + '/filter?keyword=' + encodeURIComponent(q), { referer: base + '/' });
  var norm = function (s) { return String(s || '').toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim(); };
  var nt = norm(d.title);
  var best = null;
  gAnchors(r && r.text || '').forEach(function (a) {
    if (!/\/watch\//.test(a.href)) return;
    var text = gAttr('<a ' + a.tag + '>', 'title') || a.text;
    if (!text) return;
    var n = norm(text);
    var sc = n === nt ? 100 : (n.indexOf(nt) !== -1 ? 60 : 0);
    if (tv && se.s > 1 && new RegExp('season\\s*' + se.s + '|\\bs' + se.s + '\\b', 'i').test(text)) sc += 30;
    if (tv && /\bova\b|\bspecial\b|\bmovie\b/i.test(text)) sc -= 40;
    if (sc > 0 && (!best || sc > best.sc)) best = { url: gAbs(a.href, base + '/'), sc: sc };
  });
  if (!best) return [];
  var xh = { 'X-Requested-With': 'XMLHttpRequest' };
  var wp = await gGet(ctx, best.url, { referer: base + '/' });
  var aid = /data-id=["'](\d+)["']/.exec(wp && wp.text || '');
  if (!aid) return [];
  var el = gJson(await gGet(ctx, base + '/ajax/episode/list/' + aid[1], { referer: best.url, headers: xh }));
  var epHtml = el && el.result || '';
  var epNum = tv ? se.e : 1;
  var ids = '';
  var are = /<a\b[^>]*>/gi;
  var am;
  var all = [];
  while ((am = are.exec(epHtml))) {
    var di = gAttr(am[0], 'data-ids');
    if (!di) continue;
    all.push(di);
    if (gAttr(am[0], 'data-num') === String(epNum)) ids = di;
  }
  if (!ids) ids = all[epNum - 1] || '';
  if (!ids) return [];
  var sl = gJson(await gGet(ctx, base + '/ajax/server/list?servers=' + encodeURIComponent(ids), { referer: best.url, headers: xh }));
  var sh = sl && sl.result || '';
  var entries = [];
  sh.split(/(?=<div[^>]*class=["'][^"']*\btype\b)/i).forEach(function (blk) {
    var tm = /data-type=["']([^"']+)["']/.exec(blk);
    var type = tm ? tm[1].toLowerCase() : 'sub';
    var lre = /<li\b[^>]*data-link-id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/li>/gi;
    var lm;
    while ((lm = lre.exec(blk))) entries.push({ id: lm[1], name: stripTags(lm[2]) || 'Server', type: type });
  });
  var sel = entries.filter(function (e) { return e.type === 'sub'; }).slice(0, 3).concat(entries.filter(function (e) { return e.type === 'dub'; }).slice(0, 3));
  var got = await gMapLimit(sel, 3, async function (s) {
    var sj = gJson(await gGet(ctx, base + '/ajax/server?get=' + encodeURIComponent(s.id), { referer: best.url, headers: xh }));
    var embed = sj && sj.result && sj.result.url;
    if (!embed || !/megaplay/i.test(embed)) return null;
    var mp = await megaplayResolve(ctx, embed, base + '/');
    if (!mp) return null;
    return gStream('AniKoto', mp.url, { server: s.name + ' · ' + s.type.toUpperCase(), quality: '1080p', kind: 'hls', headers: { 'User-Agent': G_UA, Referer: mp.origin + '/', Origin: mp.origin }, subtitles: mp.subs, language: 'ja' });
  });
  return got.filter(Boolean);
}

var anikoto = {
  id: 'anikoto', name: 'AniKoto', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, anikotoRun(ctx, req), []); }
};

// ---- AniKage (JSON API, kendi HLS vekili) ----

async function anikageRun(ctx, req) {
  var bases = candidates(ctx.config, 'anikage');
  if (!bases.length || !req.details || !gAnim(req)) return [];
  var base = bases[0].replace(/\/$/, '');
  var proxy = (((ctx.config.sources.anikage || {}).player || [])[0] || 'https://og.bakayaro.live').replace(/\/$/, '');
  var tv = gIsTv(req);
  var se = gSE(req);
  var query = String(req.details.title).replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
  var sj = gJson(await gGet(ctx, base + '/api/media/anime/browse?q=' + encodeURIComponent(query) + '&limit=10', { referer: base + '/browse', headers: { Accept: 'application/json' } }));
  var results = (sj && (sj.data || sj.results)) || [];
  if (!results.length) return [];
  var cq = query.toLowerCase();
  var anime = results.filter(function (x) {
    var en = String((x.title && x.title.english) || '').toLowerCase();
    var ro = String((x.title && x.title.romaji) || '').toLowerCase();
    return (en && (en.indexOf(cq) !== -1 || cq.indexOf(en) !== -1)) || (ro && (ro.indexOf(cq) !== -1 || cq.indexOf(ro) !== -1));
  })[0] || results[0];
  if (!anime || !anime.slug) return [];
  var ref = base + '/anime/watch/' + anime.slug;
  var epNum = tv ? se.e : 1;
  var ej = gJson(await gGet(ctx, base + '/api/media/anime/' + anime.slug + '/episodes', { referer: ref }));
  var eps = Array.isArray(ej) ? ej : (ej && ej.episodes) || [];
  var m = eps.filter(function (e) { return Number(e.seasonNumber) === se.s && Number(e.episodeInSeason) === epNum; })[0] ||
    eps.filter(function (e) { return Number(e.number) === epNum; })[0];
  if (m && m.number !== undefined) epNum = Number(m.number);
  var sv = gJson(await gGet(ctx, base + '/api/media/anime/' + anime.slug + '/episodes/' + epNum + '/servers', { referer: ref }));
  var servers = (sv && sv.servers) || [];
  var got = await gMapLimit(servers.slice(0, 2), 2, async function (s) {
    var src = gJson(await gGet(ctx, base + '/api/media/anime/' + anime.slug + '/episodes/' + epNum + '/sources?provider=' + encodeURIComponent(s.id), { referer: ref }));
    var main = src && src.sources && src.sources[0];
    if (!main || !main.url) return null;
    var subs = (src.subtitles || []).filter(function (x) { return x && (x.file || x.url); }).map(function (x, i) {
      var f = x.file || x.url;
      return gSub('ak-' + i, /^http/.test(f) ? f : proxy + '/stream/' + f, x.label || x.language || '');
    });
    return gStream('AniKage', proxy + '/m3u8/' + main.url, { server: String(s.label || s.id).toUpperCase(), quality: '1080p', kind: 'hls', headers: { 'User-Agent': G_UA, Referer: base + '/' }, subtitles: subs, language: 'ja' });
  });
  return got.filter(Boolean);
}

var anikage = {
  id: 'anikage', name: 'AniKage', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(25000, anikageRun(ctx, req), []); }
};

ADAPTERS.push(kurage, reanime, anizone, animeworld, anikoto, anikage);

// ---- Global parti 6: TMDB kimliğiyle çalışan yayın API'leri ----

// HLS master listesinden en yüksek çözünürlük, ses ve altyazı adları.
function gMasterInfo(text) {
  var t = String(text || '');
  var out = { ok: t.indexOf('#EXTM3U') === 0, h: 0, audios: [], subs: [] };
  var re = /#EXT-X-STREAM-INF:[^\n]*RESOLUTION=\d+x(\d+)/g;
  var m;
  while ((m = re.exec(t))) { var h = Number(m[1]) || 0; if (h > out.h) out.h = h; }
  var mr = /#EXT-X-MEDIA:TYPE=(AUDIO|SUBTITLES)[^\n]*?NAME="([^"]+)"/g;
  while ((m = mr.exec(t))) {
    var arr = m[1] === 'AUDIO' ? out.audios : out.subs;
    if (arr.indexOf(m[2]) === -1) arr.push(m[2]);
  }
  return out;
}

function gHeightQ(h) {
  h = Number(h) || 0;
  if (h >= 2000) return '2160p';
  if (h >= 1400) return '1440p';
  if (h >= 1000) return '1080p';
  if (h >= 700) return '720p';
  if (h >= 400) return '480p';
  return h > 0 ? '360p' : '';
}

function gQRank(q) {
  var t = String(q || '').toLowerCase();
  if (/2160|4k/.test(t)) return 5;
  if (/1440/.test(t)) return 4;
  if (/1080/.test(t)) return 3;
  if (/720/.test(t)) return 2;
  if (/480|360|240/.test(t)) return 1;
  return 2.5;
}

function gTvPath(req) {
  var se = gSE(req);
  return gIsTv(req) ? '/tv/' + req.tmdbId + '/' + se.s + '/' + se.e : '/movie/' + req.tmdbId;
}

function gFirstBase(ctx, id) {
  var b = candidates(ctx.config, id);
  return b.length ? b[0].replace(/\/$/, '') : '';
}

// ---- VidBolt (oturum belirteci + /api/resolve, 7 sunucu) ----

async function vidboltRun(ctx, req) {
  var base = gFirstBase(ctx, 'vidbolt');
  if (!base) return [];
  var tv = gIsTv(req);
  var se = gSE(req);
  var ref = base + '/';
  var page = await ctx.http.get(base + gTvPath(req), { headers: { 'User-Agent': G_UA, Referer: ref, 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'same-origin' }, timeoutMs: 10000 });
  var tm = /__vbTok="([^"]+)"/.exec(page && page.text || '');
  var hdr = { 'User-Agent': G_UA, Accept: 'application/json', Referer: ref, 'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Site': 'same-origin' };
  if (tm) hdr['x-vb-token'] = tm[1];
  var qs = 'type=' + (tv ? 'tv' : 'movie') + '&id=' + req.tmdbId + (tv ? '&season=' + se.s + '&episode=' + se.e : '');
  var servers = ['', 'quantum', 'vega', 'callisto', 'orion', 'luna', 'dracula', 'stray'];
  var got = await Promise.all(servers.map(async function (p) {
    var j = gJson(await ctx.http.get(base + '/api/resolve?' + qs + (p ? '&prefer=' + p : ''), { headers: hdr, timeoutMs: 12000 }));
    var st = j && j.stream;
    return ((st && st.sources) || []).map(function (x) { return { x: x, server: (st && st.server) || p || 'orion' }; });
  }));
  var seen = {};
  var items = gFlat(got).filter(function (it) { if (!it.x || !it.x.url || seen[it.x.url]) return false; seen[it.x.url] = 1; return true; }).map(function (it) {
    var x = it.x;
    var mi = gMasterInfo(x.master || '');
    var lang = String(x.language || '').trim() || (mi.audios.length === 1 ? mi.audios[0] : (mi.audios.length > 1 ? 'Multi' : ''));
    var q = gQuality(String(x.quality || x.name || ''), 'Auto');
    return { url: x.url, q: q, kind: String(x.kind || 'hls').toLowerCase() === 'mp4' ? 'mp4' : 'hls', lang: lang, server: it.server, audios: mi.audios };
  });
  var high = items.filter(function (it) { return gQRank(it.q) >= 2.5; });
  if (high.length) items = high;
  items.sort(function (a, b) {
    var ea = /english|original/i.test(a.lang) || (a.lang === 'Multi' && a.audios.some(function (x) { return /english|original/i.test(x); })) ? 0 : 1;
    var eb = /english|original/i.test(b.lang) || (b.lang === 'Multi' && b.audios.some(function (x) { return /english|original/i.test(x); })) ? 0 : 1;
    return ea - eb || gQRank(b.q) - gQRank(a.q);
  });
  return items.slice(0, 12).map(function (it) {
    var srv = it.server.charAt(0).toUpperCase() + it.server.slice(1);
    return gStream('VidBolt', it.url, { server: [srv, it.lang, it.audios.length > 1 ? 'Ses: ' + it.audios.join(', ') : ''].filter(Boolean).join(' · '), quality: it.q === 'Auto' ? '1080p' : it.q, kind: it.kind, headers: { Referer: ref, 'User-Agent': G_UA } });
  });
}

var vidbolt = {
  id: 'vidbolt', name: 'VidBolt', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(20000, vidboltRun(ctx, req), []); }
};

// ---- Cinezo (PunkFlix JSON) ----

async function cinezoRun(ctx, req) {
  var base = gFirstBase(ctx, 'cinezo');
  if (!base) return [];
  var player = ((ctx.config.sources.cinezo || {}).player || ['https://player.cinezo.live'])[0].replace(/\/$/, '');
  var tv = gIsTv(req);
  var se = gSE(req);
  var embed = player + '/embed/' + (tv ? 'tv/' + req.tmdbId + '/' + se.s + '/' + se.e : 'movie/' + req.tmdbId);
  var j = gJson(await ctx.http.get(base + gTvPath(req) + '.json', { headers: { 'User-Agent': G_UA, Accept: 'application/json', Referer: embed }, timeoutMs: 12000 }));
  if (!j) return [];
  var st = j.stream || {};
  var url = (j.direct_playable ? st.original : '') || st.hls || st.remux || st.original || j.url || (j.source && j.source.url) || '';
  if (!/^https?:/.test(url)) return [];
  var qual = j.quality || {};
  var rm = /(\d+)x(\d+)/.exec(String(qual.resolution || ''));
  var q = rm ? gHeightQ(Math.max(Number(rm[2]), Math.round(Number(rm[1]) * 9 / 16))) : '1080p';
  var codec = String(qual.video_codec || '').toLowerCase();
  var vtag = /h264|avc/.test(codec) ? 'H.264' : (/h265|hevc/.test(codec) ? 'HEVC' : (/av1/.test(codec) ? 'AV1' : ''));
  var hdr = String(qual.hdr || '').trim();
  var audios = [];
  (j.audio || []).forEach(function (a) { var l = a && a.language && String(a.language).toUpperCase(); if (l && audios.indexOf(l) === -1) audios.push(l); });
  var seen = {};
  var subs = (j.subtitles || []).filter(function (x) { if (!x || !/^https?:/.test(x.url || '') || seen[x.url]) return false; seen[x.url] = 1; return true; }).slice(0, 20).map(function (x, i) { return gSub('cz-' + i, x.url, x.language || x.lang || ''); });
  return [gStream('Cinezo', url, {
    server: [vtag, hdr && !/^sdr$/i.test(hdr) ? hdr : '', audios.length ? 'Ses: ' + audios.join(', ') : ''].filter(Boolean).join(' · '),
    quality: q, kind: /\.m3u8(\?|$)/.test(url) ? 'hls' : 'mp4', headers: { Referer: embed, 'User-Agent': G_UA }, subtitles: subs
  })];
}

var cinezo = {
  id: 'cinezo', name: 'Cinezo', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(15000, cinezoRun(ctx, req), []); }
};

// ---- VidSpark / MoviesAPI (6 arka uç, x-player-key) ----

var VIDSPARK_BACKENDS = [['k2mq', 'Alpha'], ['b4tz', 'Beta'], ['w7dn', 'Nebula'], ['nzv4', 'Zephyr'], ['fq1k', 'Cobalt'], ['vjej', 'Vega']];

async function vidsparkRun(ctx, req) {
  var base = gFirstBase(ctx, 'vidspark');
  if (!base) return [];
  var key = (ctx.config.sources.vidspark || {}).key || 'f3b72e73c80c9a996574379798703796a1936efa3516a7105cb0e43048b46b5a';
  var hdr = { 'User-Agent': G_UA, Accept: 'application/json', Referer: base + '/', Origin: base, 'x-player-key': key };
  var abs = function (u) { u = String(u || ''); return u.charAt(0) === '/' ? base + u : u; };
  var got = await gMapLimit(VIDSPARK_BACKENDS, 3, async function (b) {
    var d = gJson(await ctx.http.get(base + '/api/vidora/v1' + gTvPath(req) + '?source=' + b[0], { headers: hdr, timeoutMs: 8000 }));
    if (!d || !d.result || !Array.isArray(d.sources)) return [];
    var out = [];
    d.sources.forEach(function (s) {
      if (!s || !s.url) return;
      var seenL = {};
      var subs = (s.tracks || []).filter(function (t) { var k = String(t && (t.language || t.label) || '').toLowerCase(); if (!t || !t.file || seenL[k]) return false; seenL[k] = 1; return true; }).map(function (t, i) { return gSub('vs-' + b[0] + '-' + i, abs(t.file), t.language || t.label || ''); });
      var vars = (s.qualities || []).filter(function (v) { return v && v.url; });
      if (!vars.length) vars = [{ url: s.url, quality: s.quality || s.label }];
      vars.forEach(function (v) {
        out.push(gStream('VidSpark', abs(v.url), { server: b[1], quality: v.height ? gHeightQ(v.height) : gQuality(v.quality || v.label || '', '1080p'), kind: 'hls', headers: { 'User-Agent': G_UA, Referer: base + '/', Origin: base }, subtitles: subs }));
      });
    });
    return out;
  });
  var seen = {};
  return gFlat(got).filter(function (s) { if (seen[s.url]) return false; seen[s.url] = 1; return true; }).slice(0, 12);
}

var vidspark = {
  id: 'vidspark', name: 'VidSpark', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(20000, vidsparkRun(ctx, req), []); }
};

// ---- FrameX TV (sağlayıcı listesi → /api/stream) ----

var FRAMEX_FALLBACK = ['sparky', 'bowler', 'titan', 'giant', 'super_barbarian', 'executioner', 'root_rider', 'super_dragon', 'battle_copter', 'archer_queen', 'little_prince'];

async function framexRun(ctx, req) {
  var api = gFirstBase(ctx, 'framextv');
  if (!api) return [];
  var site = ((ctx.config.sources.framextv || {}).player || ['https://framextv.cc'])[0].replace(/\/$/, '');
  var tv = gIsTv(req);
  var se = gSE(req);
  var hdr = { 'User-Agent': G_UA, Accept: 'application/json', Referer: site + '/', Origin: site };
  var pj = gJson(await ctx.http.get(api + '/api/providers', { headers: hdr, timeoutMs: 8000 }));
  var ids = ((pj && pj.providers) || []).filter(function (p) { return p && p.id && p.status === 'available'; }).map(function (p) { return p.id; });
  if (!ids.length) ids = FRAMEX_FALLBACK.slice();
  var got = await gMapLimit(ids, 4, async function (pid) {
    var u = api + '/api/stream?type=' + (tv ? 'tv' : 'movie') + '&id=' + encodeURIComponent(req.tmdbId) + '&provider=' + encodeURIComponent(pid) + (tv ? '&season=' + se.s + '&episode=' + se.e : '');
    var j = gJson(await ctx.http.get(u, { headers: hdr, timeoutMs: 12000 }));
    if (!j || j.success !== true || !Array.isArray(j.sources)) return [];
    var seenS = {};
    var subs = (j.subtitles || []).filter(function (s) { if (!s || !s.url || seenS[s.url]) return false; seenS[s.url] = 1; return true; }).slice(0, 30).map(function (s, i) { return gSub('fx-' + pid + '-' + i, s.url, s.language || s.lang || s.label || ''); });
    return j.sources.filter(function (s) { return s && s.url; }).map(function (s) {
      var q = gQuality(String(s.quality || ''), '') || (Number(s.quality) ? gHeightQ(Number(s.quality)) : '1080p');
      if (gQRank(q) < 2) return null;
      var isHls = String(s.type || '').toLowerCase() === 'hls' || /\.m3u8(\?|$)/i.test(s.url);
      return gStream('FrameX', s.url, { server: (s.server || j.provider || pid) + (s.skipProxy === true ? ' · Direct' : ''), quality: q, kind: isHls ? 'hls' : 'mp4', headers: { 'User-Agent': G_UA, Referer: site + '/', Origin: site }, subtitles: subs });
    }).filter(Boolean);
  });
  var seen = {};
  return gFlat(got).filter(function (s) { if (seen[s.url]) return false; seen[s.url] = 1; return true; }).slice(0, 40);
}

var framextv = {
  id: 'framextv', name: 'FrameX TV', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(25000, framexRun(ctx, req), []); }
};

// ---- ThugTV (Castle HLS + Knight/Bishop doğrudan bağlantıları) ----

async function thugApi(ctx, bases, path, hdr, ms) {
  for (var i = 0; i < bases.length; i += 1) {
    var r = await ctx.http.get(bases[i].replace(/\/$/, '') + path, { headers: hdr, timeoutMs: i === 0 ? ms : Math.min(ms, 6000) });
    var j = r && r.status < 400 ? gJson(r) : null;
    if (j) return j;
  }
  return null;
}

async function thugtvRun(ctx, req) {
  var bases = candidates(ctx.config, 'thugtv');
  if (!bases.length) return [];
  var site = ((ctx.config.sources.thugtv || {}).player || ['https://thugtv.online'])[0].replace(/\/$/, '') + '/';
  var tv = gIsTv(req);
  var se = gSE(req);
  var tail = tv ? 'tv/' + req.tmdbId + '/' + se.s + '/' + se.e : 'movie/' + req.tmdbId;
  var hdr = { 'User-Agent': G_UA, Accept: 'application/json', Referer: site, 'Cache-Control': 'no-cache' };
  var j = await thugApi(ctx, bases, '/stream/' + tail, hdr, 12000);
  var subsOf = function (arr, p) {
    var seenL = {};
    return (arr || []).filter(function (s) { var k = String(s && (s.lang || s.label) || 'und').toLowerCase(); if (!s || !s.url || seenL[k]) return false; seenL[k] = 1; return true; }).slice(0, 30).map(function (s, i) { return gSub(p + i, s.url, s.label || s.lang || ''); });
  };
  var direct = [];
  var resolves = [];
  var seen = {};
  ((j && j.sources) || []).forEach(function (src) {
    if (!src) return;
    var u = String(src.url || '');
    if (/^http/.test(u) && src.type !== 'embed') {
      var vars = (src.qualityVariants && src.qualityVariants.length) ? src.qualityVariants : [{ label: src.quality, url: u }];
      vars.forEach(function (v) {
        if (!v || !v.url || seen[v.url]) return;
        seen[v.url] = 1;
        direct.push({ url: v.url, name: src.name || 'Castle', q: gQuality(String(v.label || src.quality || ''), 'Auto'), subs: subsOf(src.subtitles, 'tt-'), audio: (src.audioStreams || []).length });
      });
    } else if (!u && src.resolvePath && /\/direct\//.test(String(src.resolvePath)) && resolves.length < 4) {
      resolves.push({ name: src.name || 'Direct', path: String(src.resolvePath) });
    }
  });
  [['Knight', 'vaplayer'], ['Bishop', 'moviebox']].forEach(function (f) {
    var p = '/stream/direct/' + f[1] + '/' + tail;
    if (resolves.length < 4 && !resolves.some(function (r) { return r.path === p; })) resolves.push({ name: f[0], path: p });
  });
  var resolved = await Promise.all(resolves.map(async function (r) {
    for (var t = 0; t < 2; t += 1) {
      var rj = await thugApi(ctx, bases, r.path, hdr, 15000);
      if (rj && rj.status === 'ready' && rj.source && rj.source.url) {
        var s = rj.source;
        return { url: s.url, name: s.name || r.name, q: gQuality(String(s.quality || ''), 'Auto'), subs: subsOf(s.subtitles, 'tr-' + r.name + '-'), audio: (s.audioStreams || []).length };
      }
      if (!rj || rj.status === 'upstream_error' || /HTTP 406/.test(String(rj.error || ''))) return null;
    }
    return null;
  }));
  var all = direct.concat(resolved.filter(function (x) { if (!x || seen[x.url]) return false; seen[x.url] = 1; return true; }));
  all = all.filter(function (f) { return gQRank(f.q) >= 2.5; });
  var ok = await Promise.all(all.map(async function (f) {
    var r = await ctx.http.get(f.url, { headers: { 'User-Agent': G_UA, Referer: site, Range: 'bytes=0-200' }, timeoutMs: 9000 });
    if (!r || r.status >= 400) return false;
    if (/\.m3u8/.test(f.url) && f.q === 'Auto') { var mi = gMasterInfo(r.text); if (mi.h) f.q = gHeightQ(mi.h); }
    return true;
  }));
  var kept = all.filter(function (f, i) { return ok[i]; });
  if (!kept.length) kept = all;
  return kept.slice(0, 12).map(function (f) {
    return gStream('ThugTV', f.url, { server: f.name + (f.audio > 1 ? ' · Çoklu ses' : ''), quality: f.q === 'Auto' ? '1080p' : f.q, kind: /\.m3u8/.test(f.url) ? 'hls' : 'mp4', headers: { 'User-Agent': G_UA, Referer: site }, subtitles: f.subs });
  });
}

var thugtv = {
  id: 'thugtv', name: 'ThugTV', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(30000, thugtvRun(ctx, req), []); }
};

// ---- VidRift (boot + kaynak sunucuları, mobil başlıklar) ----

var VIDRIFT_UA = 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.7977.167 Mobile Safari/537.36';

async function vidriftRun(ctx, req) {
  var embed = gFirstBase(ctx, 'vidrift');
  if (!embed) return [];
  var parent = ((ctx.config.sources.vidrift || {}).player || ['https://vidrift.net'])[0].replace(/\/$/, '');
  var path = gTvPath(req);
  var api = {
    'User-Agent': VIDRIFT_UA, Accept: 'application/json, text/plain, */*', 'Accept-Language': 'tr', Referer: embed + '/embed' + path, Origin: embed,
    'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Site': 'same-origin',
    'sec-ch-ua': '"Chromium";v="152", "Google Chrome";v="152", "Not?A_Brand";v="99"', 'sec-ch-ua-mobile': '?1', 'sec-ch-ua-platform': '"Android"', 'x-embed-parent': parent
  };
  var media = { Referer: embed + '/', 'User-Agent': VIDRIFT_UA };
  var abs = function (u) { u = String(u || ''); if (!u) return ''; if (/^https?:/.test(u)) return u; if (u.indexOf('//') === 0) return 'https:' + u; return embed + (u.charAt(0) === '/' ? '' : '/') + u; };
  var subsOf = function (list, p) {
    var seen = {};
    return (Array.isArray(list) ? list : []).filter(function (t) { var u = t && abs(t.url); if (!u || seen[u]) return false; seen[u] = 1; return true; }).slice(0, 30).map(function (t, i) { return gSub(p + i, abs(t.url), t.label || t.lang || t.code || ''); });
  };
  var boot = gJson(await ctx.http.get(embed + '/api/boot' + path, { headers: api, timeoutMs: 12000 }));
  var meta = boot && boot.meta;
  if (!meta) return [];
  var off = {};
  (meta.off || []).forEach(function (o) { off[String(o).toLowerCase()] = 1; });
  var cands = [];
  var seenU = {};
  var bigbang = false;
  var add = function (c) {
    var u = abs(c.url);
    if (!u || seenU[u]) return;
    if (c.pid === 'bigbang') { if (bigbang) return; bigbang = true; }
    seenU[u] = 1;
    c.url = u;
    cands.push(c);
  };
  (meta.orionStreams || []).forEach(function (st) { if (st) add({ url: st.url, pid: 'orion', label: 'Orion', name: st.name || '', type: st.type, subList: st.subtitleListUrl || '', subs: [] }); });
  if (meta.bigbangUrl) add({ url: meta.bigbangUrl, pid: 'bigbang', label: 'BigBang', type: 'hls', subs: subsOf(meta.bigbangSubtitles, 'vr-bb-') });
  if (meta.evionUrl) add({ url: meta.evionUrl, pid: 'evion', label: 'Evion', type: 'hls', subs: [] });
  if (meta.vexonUrl) add({ url: meta.vexonUrl, pid: 'vexon', label: 'Vexon', type: 'hls', subs: [] });
  if (meta.selfhostUrl) add({ url: meta.selfhostUrl, pid: 'selfhost', label: 'Selfhost', type: meta.selfhostKind === 'mp4' ? 'mp4' : 'hls', subs: [] });
  if (meta.playbackToken) {
    var pids = ['orion', 'bigbang', 'titan', 'evion', 'vexon'];
    if (meta.anime) pids.push('megaplay');
    await Promise.all(pids.filter(function (p) { return !off[p]; }).map(async function (pid) {
      var j = gJson(await ctx.http.get(embed + '/api/source' + path + '?token=' + encodeURIComponent(meta.playbackToken) + '&provider=' + pid + '&parent=' + encodeURIComponent(parent.replace(/^https?:\/\//, '')), { headers: api, timeoutMs: 7000 }));
      if (!j || !j.streams) return;
      var ps = subsOf(j.subtitles, 'vr-' + pid + '-');
      j.streams.forEach(function (st) { if (st) add({ url: st.url || st.proxyUrl || '', pid: pid, label: st.provider || (pid.charAt(0).toUpperCase() + pid.slice(1)), name: st.name || st.label || '', type: st.type || '', subList: st.subtitleListUrl || '', subs: ps }); });
    }));
  }
  if (!cands.length) return [];
  await gMapLimit(cands, 4, async function (c) {
    c.mp4 = c.type === 'mp4' || /\.mp4($|[?#])/i.test(c.url);
    if (c.mp4) return;
    var r = await ctx.http.get(c.url, { headers: media, timeoutMs: 8000 });
    var mi = gMasterInfo(r && r.status < 400 ? r.text : '');
    if (!mi.ok) { c.dead = true; return; }
    c.h = mi.h;
    c.audios = mi.audios;
  });
  var alive = cands.filter(function (c) { return !c.dead; });
  if (!alive.length) return [];
  var has1080 = alive.some(function (c) { return (c.h || 0) >= 1000; });
  if (has1080) alive = alive.filter(function (c) { return !c.h || c.h >= 1000; });
  await Promise.all(alive.map(async function (c) {
    if (!c.subList || c.subs.length) return;
    var j = gJson(await ctx.http.get(abs(c.subList), { headers: Object.assign({ Accept: 'application/json' }, media), timeoutMs: 6000 }));
    if (j) c.subs = subsOf(j.tracks || j.subtitles || j, 'vr-sl-');
  }));
  var order = ['orion', 'bigbang', 'evion', 'vexon', 'titan', 'megaplay', 'selfhost'];
  alive.sort(function (a, b) { return ((b.h || 0) - (a.h || 0)) || (order.indexOf(a.pid) - order.indexOf(b.pid)); });
  return alive.slice(0, 12).map(function (c) {
    return gStream('VidRift', c.url, { server: [c.label, c.name, (c.audios || []).length > 1 ? 'Ses: ' + c.audios.join(', ') : ''].filter(Boolean).join(' · '), quality: gHeightQ(c.h) || '1080p', kind: c.mp4 ? 'mp4' : 'hls', headers: media, subtitles: c.subs });
  });
}

var vidrift = {
  id: 'vidrift', name: 'VidRift', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(30000, vidriftRun(ctx, req), []); }
};

// ---- NetMirrors (net78/net79: embed-tmdb + dublaj çeşitleri) ----

var NETMIRRORS_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Mobile Safari/537.36';
var NETMIRRORS_LANGS = ['arabic', 'bangla', 'bengali', 'chinese', 'english', 'french', 'german', 'gujarati', 'hindi', 'indonesian', 'italian', 'japanese', 'kannada', 'korean', 'malayalam', 'marathi', 'portuguese', 'punjabi', 'russian', 'spanish', 'tamil', 'telugu', 'thai', 'turkish', 'urdu', 'vietnamese'];

async function netmirrorsRun(ctx, req) {
  var bases = candidates(ctx.config, 'netmirrors');
  if (!bases.length) return [];
  var tv = gIsTv(req);
  var se = gSE(req);
  var id = String(req.tmdbId);
  var mediaRef = ((ctx.config.sources.netmirrors || {}).player || ['https://videodownloader.site'])[0].replace(/\/$/, '') + '/';
  var base = '';
  var token = async function () {
    for (var i = 0; i < bases.length; i += 1) {
      var b = bases[i].replace(/\/$/, '');
      var r = await ctx.http.get(b + '/watch-tmdb/' + id, { headers: { 'User-Agent': NETMIRRORS_UA, Accept: 'text/html, */*' }, timeoutMs: 8000 });
      var m = /data-et="([^"]+)"/.exec(r && r.status < 400 ? r.text : '');
      if (m) { base = b; return m[1]; }
    }
    return '';
  };
  var et = await token();
  if (!base) base = bases[0].replace(/\/$/, '');
  var type = tv ? 'tv' : 'movie';
  var q = tv ? 'se=' + se.s + '&ep=' + se.e : '';
  var api = { 'User-Agent': NETMIRRORS_UA, Referer: base + '/', Accept: 'application/json, text/plain, */*' };
  var getJ = async function (u) { var r = await ctx.http.get(u, { headers: api, timeoutMs: 12000 }); var t = String(r && r.status < 400 ? r.text : '').trim(); return t && t.charAt(0) !== '<' ? gJson(r) : null; };
  var embedFor = function (t) { return base + '/api/embed-tmdb/' + id + '?type=' + type + (q ? '&' + q : '') + (t ? '&et=' + encodeURIComponent(t) : ''); };
  var embed = null;
  var variants = null;
  for (var a = 0; a < 3 && !embed; a += 1) {
    var pr = await Promise.all([getJ(embedFor(et)), getJ(base + '/api/variants-tmdb/' + type + '/' + id + (q ? '?' + q : ''))]);
    embed = pr[0];
    variants = pr[1];
    if (embed && embed.needToken) {
      var fresh = await token();
      if (!fresh || fresh === et) { embed = null; break; }
      et = fresh;
      embed = null;
    }
  }
  if (!embed) return [];
  var tier = function (h) { h = Number(h) || 0; return h >= 2160 ? 2160 : (h >= 1080 && h < 1440 ? 1080 : (h >= 720 && h < 1080 ? 720 : 0)); };
  var size = function (b) { b = Number(b); if (!isFinite(b) || b <= 0) return ''; var g = b / 1073741824; return g >= 1 ? g.toFixed(2).replace(/\.?0+$/, '') + ' GB' : Math.round(b / 1048576) + ' MB'; };
  var extract = function (p, lang) {
    if (!p || p.ok !== true) return [];
    var list = (Array.isArray(p.streams) ? p.streams : []).filter(Boolean).map(function (x) { return { url: x.url, h: x.resolution, size: x.size }; });
    if (!list.length) list.push({ url: p.mp4, h: p.resolution, size: 0 });
    return list.map(function (x) { return { url: String(x.url || ''), tier: tier(x.h), lang: lang || 'Original', size: size(x.size) }; }).filter(function (x) { return /^http/.test(x.url) && x.tier; });
  };
  var pref = ['Hindi', 'Bengali', 'Tamil', 'Telugu', 'Malayalam', 'Kannada', 'Urdu', 'Punjabi', 'Gujarati', 'Marathi'];
  var rank = function (l) { var i = pref.indexOf(l); return i < 0 ? pref.length : i; };
  var dubs = ((variants && variants.variants) || []).filter(function (v) { return v && v.isOriginal !== true; }).map(function (v) {
    var lm = /^(.*)\s+dub$/i.exec(String(v.language || '').trim());
    var lang = '';
    (lm ? lm[1] : '').split(/[\s+,&\/|.:;_()\[\]{}-]+/).some(function (t) { var k = t.toLowerCase(); if (NETMIRRORS_LANGS.indexOf(k) !== -1) { lang = k === 'bangla' ? 'Bengali' : k.charAt(0).toUpperCase() + k.slice(1); return true; } return false; });
    return { sid: String(v.dubSubjectId || ''), dp: String(v.detailPath || ''), lang: lang };
  }).filter(function (v) { return v.sid && v.dp && v.lang; }).sort(function (x, y) { return rank(x.lang) - rank(y.lang); });
  var seenSid = {};
  dubs = dubs.filter(function (v) { if (seenSid[v.sid]) return false; seenSid[v.sid] = 1; return true; }).slice(0, 4);
  var groups = await Promise.all(dubs.map(async function (v) {
    var suffix = '&dub=' + encodeURIComponent(v.sid) + '&dubdp=' + encodeURIComponent(v.dp);
    var p = await getJ(embedFor(et) + suffix);
    if (p && p.needToken) p = await getJ(embedFor(await token()) + suffix);
    return extract(p, v.lang);
  }));
  var subs = ((embed && embed.captions) || []).filter(function (c) { return c && c.url; }).slice(0, 40).map(function (c, i) {
    var u = String(c.url);
    return gSub('nm2-' + i, /^http/.test(u) ? u : base + (u.charAt(0) === '/' ? '' : '/') + u, c.lang || c.name || '');
  });
  var byKey = {};
  var order = [];
  [extract(embed, '')].concat(groups).forEach(function (g) {
    g.forEach(function (s) {
      var k = s.url.split('?')[0];
      if (!byKey[k]) order.push(k);
      if (!byKey[k] || (byKey[k].lang === 'Original' && s.lang !== 'Original')) byKey[k] = s;
    });
  });
  return order.map(function (k) {
    var s = byKey[k];
    return gStream('NetMirrors', s.url, { server: s.lang, size: s.size, quality: s.tier + 'p', kind: /\.m3u8/.test(s.url) ? 'hls' : 'mp4', headers: { 'User-Agent': NETMIRRORS_UA, Referer: mediaRef }, subtitles: subs, language: s.lang === 'Original' ? 'en' : s.lang.slice(0, 2).toLowerCase() });
  });
}

var netmirrors = {
  id: 'netmirrors', name: 'NetMirrors', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(30000, netmirrorsRun(ctx, req), []); }
};

// ---- 123Movies (aoneroom h5 API: ara → play → altyazılar) ----

async function onetwothreeRun(ctx, req) {
  var site = gFirstBase(ctx, 'onetwothree');
  if (!site || !req.details) return [];
  var cap = ((ctx.config.sources.onetwothree || {}).player || ['https://h5-api.aoneroom.com'])[0].replace(/\/$/, '');
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var slugify = function (t) { return String(t || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); };
  var grab = async function (q) {
    var r = await gGet(ctx, site + '/search-result?keyword=' + encodeURIComponent(q), { referer: site + '/' });
    var out = [];
    var seen = {};
    var re = /href="\/detail\/([^"?]+)\?id=(\d+)/g;
    var m;
    while ((m = re.exec(r && r.text || '')) && out.length < 28) { if (!seen[m[1]]) { seen[m[1]] = 1; out.push({ slug: m[1], id: m[2] }); } }
    return out;
  };
  var list = await grab(d.title);
  if (!list.length && d.year) list = await grab(d.title + ' ' + d.year);
  var want = slugify(d.title);
  list.sort(function (a, b) {
    return ((a.slug.indexOf(want) === 0 ? 0 : 1) - (b.slug.indexOf(want) === 0 ? 0 : 1)) ||
      ((a.slug.indexOf(String(d.year)) >= 0 ? 0 : 1) - (b.slug.indexOf(String(d.year)) >= 0 ? 0 : 1)) ||
      (a.slug.length - b.slug.length);
  });
  var qOf = function (r) { var m = /\d{3,4}/.exec(String(r || '')); return m ? m[0] + 'p' : (/4k|2160/i.test(String(r || '')) ? '2160p' : 'Auto'); };
  for (var i = 0; i < list.length && i < 4; i += 1) {
    var c = list[i];
    var hdr = { Referer: site + '/movies/' + c.slug, Accept: 'application/json' };
    var pj = gJson(await gGet(ctx, site + '/wefeed-h5api-bff/subject/play?subjectId=' + c.id + '&detailPath=' + c.slug + (tv ? '&se=' + se.s + '&ep=' + se.e : ''), { headers: hdr }));
    var data = pj && pj.data;
    if (!data) continue;
    var seen = {};
    var usable = [];
    (data.streams || []).concat((data.hls || []).map(function (x) { return Object.assign({ _hls: 1 }, x); })).forEach(function (x) {
      if (x && x.url && !seen[x.url] && gQRank(qOf(x.resolutions)) >= 3) { seen[x.url] = 1; usable.push(x); }
    });
    if (!usable.length) continue;
    var subs = [];
    if (usable[0].id) {
      var cj = gJson(await gGet(ctx, cap + '/wefeed-h5api-bff/subject/caption?format=MP4&id=' + usable[0].id + '&subjectId=' + c.id + '&detailPath=' + c.slug, { headers: hdr }));
      subs = ((cj && cj.data && cj.data.captions) || []).filter(function (x) { return x && x.url; }).slice(0, 30).map(function (x, k) { return gSub('123-' + k, x.url, x.lanName || x.lan || ''); });
    }
    return usable.map(function (x) {
      var cn = String(x.codecName || '').toLowerCase();
      return gStream('123Movies', x.url, {
        server: [cn === 'h264' ? 'H.264' : (cn === 'hevc' || cn === 'h265' ? 'HEVC' : String(x.codecName || '').toUpperCase())].filter(Boolean).join(' · '),
        size: x.size ? (Number(x.size) / 1073741824).toFixed(1) + ' GB' : '', quality: qOf(x.resolutions),
        kind: x._hls || /\.m3u8/.test(String(x.url)) ? 'hls' : 'mp4', headers: { Referer: site + '/', 'User-Agent': G_UA }, subtitles: subs
      });
    });
  }
  return [];
}

var onetwothree = {
  id: 'onetwothree', name: '123Movies', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(25000, onetwothreeRun(ctx, req), []); }
};

// ---- Movix (Fransızca: PurStream, yoksa Cpasmal gömüleri) ----

async function movixRun(ctx, req) {
  var api = gFirstBase(ctx, 'movix');
  if (!api) return [];
  var ref = api.replace('://api.', '://') + '/';
  var tv = gIsTv(req);
  var se = gSE(req);
  var id = req.tmdbId;
  var pu = tv ? api + '/api/purstream/tv/' + id + '/stream?season=' + se.s + '&episode=' + se.e : api + '/api/purstream/movie/' + id + '/stream';
  var pj = gJson(await ctx.http.get(pu, { headers: { Referer: ref, 'User-Agent': G_UA }, timeoutMs: 12000 }));
  var srcs = ((pj && pj.sources) || []).filter(function (s) { return s && s.url; });
  var langOf = function (n) { n = String(n || '').toUpperCase(); return /MULTI|DUAL/.test(n) ? 'Dual-Audio' : (/VOST/.test(n) ? 'VOSTFR' : (/VF/.test(n) ? 'VF' : 'Dual-Audio')); };
  if (srcs.length) {
    var got = await Promise.all(srcs.map(async function (s) {
      var r = await ctx.http.get(s.url, { headers: { 'User-Agent': G_UA, Referer: ref }, timeoutMs: 10000 });
      var u = (r && r.finalUrl) || s.url;
      return gStream('Movix', u, { server: langOf(s.name), quality: String(s.name || '').indexOf('1080') !== -1 ? '1080p' : '720p', kind: String(s.format || 'm3u8').toLowerCase() === 'mp4' ? 'mp4' : 'hls', headers: { 'User-Agent': G_UA }, language: 'fr' });
    }));
    return got;
  }
  var cu = tv ? api + '/api/cpasmal/tv/' + id + '/' + se.s + '/' + se.e : api + '/api/cpasmal/movie/' + id;
  var cj = gJson(await ctx.http.get(cu, { headers: { Referer: ref, 'User-Agent': G_UA }, timeoutMs: 12000 }));
  var links = [];
  ['vf', 'vostfr'].forEach(function (l) { ((cj && cj.links && cj.links[l]) || []).forEach(function (x) { if (x && x.url) links.push({ url: x.url, server: x.server || '', lang: l.toUpperCase() }); }); });
  var res = await gMapLimit(links.slice(0, 5), 3, async function (l) {
    var r = await ctx.http.get(l.url, { headers: { 'User-Agent': G_UA, Referer: ref }, timeoutMs: 10000 });
    var t = r && r.text || '';
    var m = /file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/i.exec(t) || /source\s+src=["']([^"']+\.m3u8[^"']*)["']/i.exec(t) || /["']([^"']*\.m3u8(?:\?[^"']*)?)["']/i.exec(t);
    if (!m) return null;
    var u = m[1].indexOf('//') === 0 ? 'https:' + m[1] : m[1];
    if (!/^https?:/.test(u)) return null;
    return gStream('Movix', u, { server: [l.lang, l.server].filter(Boolean).join(' · '), quality: '1080p', kind: 'hls', headers: { Referer: ref, 'User-Agent': G_UA }, language: 'fr' });
  });
  return res.filter(Boolean);
}

var movix = {
  id: 'movix', name: 'Movix', types: ['movie', 'tv'], needsDetails: false,
  run: function (ctx, req) { return gWithin(25000, movixRun(ctx, req), []); }
};

ADAPTERS.push(vidbolt, cinezo, vidspark, framextv, thugtv, vidrift, netmirrors, onetwothree, movix);

// ---- Global parti 7: indirme arşivleri ve doğrulanmış katalog kaynakları ----

function gNorm(v) {
  return String(v || '').toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, '').replace(/&amp;/g, '&').replace(/[^a-z0-9\u0400-\u1fff\u3040-\u9fff]+/g, ' ').trim();
}

function gNames(req) {
  var d = req.details || {};
  var out = [];
  [d.originalTitle, d.title].forEach(function (t) { var n = gNorm(decodeEntities(String(t || ''))); if (n && out.indexOf(n) === -1) out.push(n); });
  return out;
}

function gImdbIds(html) {
  var out = [];
  var re = /imdb\.com\/title\/(tt\d{5,10})/g;
  var m;
  while ((m = re.exec(String(html || '')))) if (out.indexOf(m[1]) === -1) out.push(m[1]);
  return out;
}

function gSessionCookie(res) {
  var raw = String(res && (res.setCookie || (res.headers && res.headers['set-cookie'])) || '');
  var m = /(?:^|[,;]\s*)(PHPSESSID=[A-Za-z0-9,-]{8,128})(?:[;,]|$)/.exec(raw);
  return m ? m[1] : '';
}

function gEpisodeIn(text, s, e) {
  var t = String(text || '').replace(/[._]/g, ' ');
  var re = /\bs(\d{1,3})[ -]*e(\d{1,3})\b|\b(\d{1,2})x(\d{1,3})\b/gi;
  var m;
  var any = false;
  while ((m = re.exec(t))) {
    any = true;
    if (Number(m[1] || m[3]) !== s || Number(m[2] || m[4]) !== e) return false;
  }
  return any && !/\bs\d+[ -]*e\d+\s*[-+]\s*(?:e)?\d+\b/i.test(t);
}

function gSameParentMirrors(urls) {
  if (!urls.length) return [];
  var parent = function (h) { return h.split('.').slice(1).join('.'); };
  var host = function (u) { return (/^https?:\/\/([^/]+)/.exec(u) || [])[1] || ''; };
  var path = function (u) { return u.replace(/^https?:\/\/[^/]+/, ''); };
  return urls.filter(function (u) { return path(u) === path(urls[0]) && parent(host(u)) === parent(host(urls[0])); });
}

// ---- FzMovies (IMDb doğrulamalı, oturum anahtarlı MP4 indirme) ----

async function fzmoviesRun(ctx, req) {
  var base = gFirstBase(ctx, 'fzmovies');
  if (!base || gIsTv(req) || !req.details || !req.details.imdbId) return [];
  var d = req.details;
  var names = gNames(req);
  var year = Number(d.year) || 0;
  var found = null;
  var queries = [];
  [d.originalTitle, d.title].forEach(function (t) { var q = decodeEntities(String(t || '')).replace(/['’`:]/g, '').replace(/\s+/g, ' ').trim(); if (q && queries.indexOf(q) === -1) queries.push(q); });
  for (var qi = 0; qi < queries.length && !found; qi += 1) {
    var sr = await gGet(ctx, base + '/csearch.php?searchname=' + encodeURIComponent(queries[qi]) + '&searchby=Name&category=All&vsearch=', { referer: base + '/' });
    var rows = [];
    var re = /<a\b[^>]*\bhref='(movie-[^'<>]{1,200}--hmp4\.htm)'[^>]*>\s*<small>\s*<b>([^<]{1,200})<\/b>\s*<\/small>\s*<\/a>\s*<small>\((\d{4})\)<\/small>/gi;
    var m;
    while ((m = re.exec(sr && sr.text || ''))) {
      var n = gNorm(decodeEntities(m[2]));
      if (!names.some(function (w) { return n === w || n === w + ' ' + year; })) continue;
      var href = base + '/' + encodeURIComponent(decodeEntities(m[1]).replace(/%20/g, ' '));
      if (!rows.some(function (r) { return r.href === href; })) rows.push({ href: href, name: decodeEntities(m[2]).trim(), ym: Number(m[3]) === year });
    }
    rows = rows.filter(function (r) { return r.ym; }).concat(rows.filter(function (r) { return !r.ym; })).slice(0, 3);
    for (var ri = 0; ri < rows.length && !found; ri += 1) {
      var dp = await gGet(ctx, rows[ri].href, { referer: base + '/' });
      var ids = gImdbIds(dp && dp.text);
      if (ids.length === 1 && ids[0] === d.imdbId) found = { row: rows[ri], page: dp };
    }
  }
  if (!found) return [];
  var session = gSessionCookie(found.page);
  var opts = [];
  var ore = /\bdownload1\.php\?downloadoptionskey=(\d{1,3}-\d{1,10}-[a-f0-9]{32})(?![A-Za-z0-9])/g;
  var om;
  while ((om = ore.exec(found.page.text))) if (opts.indexOf(om[1]) === -1) opts.push(om[1]);
  if (!session || !opts.length) return [];
  var got = await Promise.all(opts.slice(0, 2).map(async function (opt) {
    var optUrl = base + '/download1.php?downloadoptionskey=' + opt;
    var ch = await gGet(ctx, optUrl, { referer: found.row.href, headers: { Cookie: session } });
    var prefix = opt.split('-').slice(0, 2).join('-') + '-';
    var keys = [];
    var kre = /\bdownload\.php\?downloadkey=(\d{1,3}-\d{1,10}-[a-f0-9]{32})(?![A-Za-z0-9])/g;
    var km;
    while ((km = kre.exec(ch && ch.text || ''))) if (keys.indexOf(km[1]) === -1) keys.push(km[1]);
    if (keys.length !== 1 || keys[0].indexOf(prefix) !== 0) return null;
    var dl = await gGet(ctx, base + '/download.php?downloadkey=' + keys[0], { referer: optUrl, headers: { Cookie: session } });
    var urls = [];
    var ire = /<input\b[^>]*\bvalue='(https:\/\/[^'<>\t\r\n]{1,800})'/g;
    var im;
    while ((im = ire.exec(dl && dl.text || ''))) {
      var u = decodeEntities(im[1]).replace(/ /g, '%20');
      var hm = /^https:\/\/([^/]+)(\/res\/[a-f0-9]{32}\/[a-f0-9]{32}\/[A-Za-z0-9_.()%-]{1,300}\.(?:mp4|mkv))(\?fromwebsite)?$/i.exec(u);
      if (!hm || /(^|\.)fzmovies\./.test(hm[1])) continue;
      if (urls.indexOf(u) === -1) urls.push(u);
    }
    urls = gSameParentMirrors(urls).slice(0, 3);
    if (!urls.length) return null;
    var file;
    try { file = decodeURIComponent(urls[0].split('?')[0].split('/').pop()); } catch (e) { return null; }
    var fk = gNorm(file.replace(/\.(mp4|mkv)$/i, ''));
    if (/\b(sample|trailer|hindi|tamil|telugu|dubbed|dual audio|hdcam|camrip|hdts|telesync)\b/.test(fk)) return null;
    var prefixes = [gNorm(found.row.name)].concat(names);
    if (!prefixes.some(function (p) { return (fk + ' ').indexOf(p + ' ' + year + ' ') === 0; })) return null;
    return gStream('FzMovies', urls[0], { file: file, quality: gQuality(file.replace(/_/g, ' '), ''), kind: /\.mkv$/i.test(file) ? 'mkv' : 'mp4', headers: { 'User-Agent': G_UA } });
  }));
  var seen = {};
  return got.filter(function (s) { if (!s) return false; var p = s.url.replace(/^https?:\/\/[^/]+/, ''); if (seen[p]) return false; seen[p] = 1; return true; });
}

var fzmovies = {
  id: 'fzmovies', name: 'FzMovies', types: ['movie'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, fzmoviesRun(ctx, req), []); }
};

// ---- TvSeries.in / FzTvSeries (IMDb doğrulamalı bölüm MP4) ----

async function fztvRun(ctx, req) {
  var base = gFirstBase(ctx, 'fztvseries');
  if (!base || !gIsTv(req) || !req.details || !req.details.imdbId || gAnim(req) && req.details.originalLanguage === 'ja') return [];
  var d = req.details;
  var se = gSE(req);
  var names = gNames(req);
  var host = base.replace(/^https?:\/\//, '').replace(/\./g, '\\.');
  var show = null;
  var queries = [];
  [d.originalTitle, d.title].forEach(function (t) { var q = decodeEntities(String(t || '')).replace(/['’`]/g, '').trim(); if (q && queries.indexOf(q) === -1) queries.push(q); });
  for (var qi = 0; qi < queries.length && !show; qi += 1) {
    var sr = await gGet(ctx, base + '/search.php?search=' + encodeURIComponent(queries[qi]) + '&beginsearch=Search&vsearch=&by=series', { referer: base + '/' });
    var text = String(sr && sr.text || '');
    var start = text.indexOf("<main class='site-content'>");
    if (start < 0) continue;
    var rows = [];
    text.slice(start).split("<article class='series-card'").slice(1, 60).forEach(function (card) {
      var m = new RegExp("class=['\"]series-card-title['\"]>\\s*<a\\b[^>]*\\bhref=['\"](https://" + host + "/subfolder-[^'\"?#<>]{1,200}\\.htm)['\"][^>]*>([^<]{1,200})</a>", 'i').exec(card);
      if (!m) return;
      var n = gNorm(decodeEntities(m[2]));
      var exact = names.indexOf(n) !== -1;
      if (exact || names.some(function (w) { return n.indexOf(w + ' ') === 0; })) rows.push({ href: m[1], name: decodeEntities(m[2]).trim(), exact: exact });
    });
    rows = rows.filter(function (r) { return r.exact; }).concat(rows.filter(function (r) { return !r.exact; })).slice(0, 3);
    for (var ri = 0; ri < rows.length && !show; ri += 1) {
      var dp = await gGet(ctx, rows[ri].href, { referer: base + '/' });
      var ids = gImdbIds(dp && dp.text);
      if (ids.length === 1 && ids[0] === d.imdbId) show = { row: rows[ri], page: dp };
    }
  }
  if (!show) return [];
  var slugOf = function (h, re) { var m = re.exec(String(h)); try { return m ? decodeURIComponent(m[1]).toLowerCase() : null; } catch (e) { return null; } };
  var showSlug = slugOf(show.row.href, /\/subfolder-([^/?#]+)\.htm$/);
  var seasonUrls = [];
  var pre = /<a\b[^>]*class=['"]season-pill['"][^>]*>/gi;
  var pm;
  while ((pm = pre.exec(show.page.text))) {
    var href = (new RegExp("\\bhref=['\"](https://" + host + "/files-[^'\"?#<>]{1,200}--\\d{1,9}\\.htm)['\"]", 'i').exec(pm[0]) || [])[1];
    var sn = Number((/\btitle=['"]Season\s+(\d{1,3})['"]/i.exec(pm[0]) || [])[1]);
    if (href && sn === se.s && slugOf(href, /\/files-([^/?#]+)--\d{1,9}\.htm$/) === showSlug && seasonUrls.indexOf(href) === -1) seasonUrls.push(href);
  }
  if (seasonUrls.length !== 1) return [];
  var season = await gGet(ctx, seasonUrls[0], { referer: show.row.href });
  var sids = gImdbIds(season && season.text);
  if (sids.length > 1 || (sids.length === 1 && sids[0] !== d.imdbId)) return [];
  var badge = 'S' + gPad(se.s) + 'E' + gPad(se.e);
  var cards = String(season && season.text || '').split("<div class='ep-card'>").slice(1, 400).filter(function (c) { return c.indexOf("class='ep-card-badge'>" + badge + '<') !== -1; });
  if (cards.length !== 1) return [];
  var fids = [];
  var fre = new RegExp("href=['\"]https://" + host + "/episode\\.php\\?fileid=(\\d{1,10})&(?:amp;)?ftype=2['\"]", 'g');
  var fm;
  while ((fm = fre.exec(cards[0]))) if (fids.indexOf(fm[1]) === -1) fids.push(fm[1]);
  if (fids.length !== 1) return [];
  var fileid = fids[0];
  var epUrl = base + '/episode.php?fileid=' + fileid + '&ftype=2';
  var ep = await gGet(ctx, epUrl, { referer: seasonUrls[0] });
  var dm = new RegExp('https://' + host + '/downloadmp4\\.php\\?fileid=(\\d{1,10})&(?:amp;)?dkey=([a-f0-9]{32})\\b').exec(ep && ep.text || '');
  var session = gSessionCookie(ep);
  if (!dm || dm[1] !== fileid || !session) return [];
  var dl = await gGet(ctx, base + '/downloadmp4.php?fileid=' + fileid + '&dkey=' + dm[2], { referer: epUrl, headers: { Cookie: session } });
  var urls = [];
  var lre = /href=['"](filelink\.php\?[^'"<>]{1,700})['"]/g;
  var lm;
  while ((lm = lre.exec(dl && dl.text || ''))) {
    var params = {};
    decodeEntities(lm[1]).slice('filelink.php?'.length).split('&').forEach(function (part) {
      var i = part.indexOf('=');
      if (i < 1) return;
      try { params[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1).replace(/\+/g, ' ')); } catch (e) { /* atla */ }
    });
    var h = String(params.sn || '').toLowerCase();
    var p = String(params.id || '');
    if (params.ep !== fileid || !/^(?:[a-z0-9-]{1,63}\.){2,4}[a-z]{2,24}$/.test(h) || h.slice(-11) === 'tvseries.in') continue;
    if (!/^\/[A-Za-z0-9_./%-]{1,600}\.mp4$/i.test(p) || /(^|\/)\.\.?(\/|$)/.test(p)) continue;
    var u = 'https://' + h + p;
    if (urls.indexOf(u) === -1) urls.push(u);
  }
  urls = gSameParentMirrors(urls).slice(0, 2);
  if (!urls.length) return [];
  var file;
  try { file = decodeURIComponent(urls[0].split('/').pop()); } catch (e) { return []; }
  var fk = gNorm(file);
  var prefixes = [gNorm(show.row.name)].concat(names);
  if (!prefixes.some(function (x) { return fk.indexOf(x + ' ') === 0; }) || !gEpisodeIn(file, se.s, se.e) || /\b(sample|trailer)\b/i.test(file)) return [];
  return urls.slice(0, 1).map(function (u) { return gStream('TvSeries', u, { file: file, quality: gQuality(file.replace(/_/g, ' '), ''), kind: 'mp4', headers: { 'User-Agent': G_UA } }); });
}

var fztvseries = {
  id: 'fztvseries', name: 'TvSeries (Fz)', types: ['tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, fztvRun(ctx, req), []); }
};

// ---- Waploaded (site haritası → yazı → indirme bileti, XOR çözülür) ----

function waploadedDecode(key, value) {
  if (typeof key !== 'string' || !key.length || key.length > 200 || !value) return '';
  var data;
  try { data = base64Bytes(String(value)); } catch (e) { return ''; }
  var out = '';
  for (var i = 0; i < data.length; i += 1) out += String.fromCharCode(data[i] ^ key.charCodeAt(i % key.length));
  return /^https?:\/\//.test(out) ? out : '';
}

async function waploadedRun(ctx, req) {
  var src = ctx.config.sources.waploaded || {};
  if (!src.enabled || !req.details || (gAnim(req) && req.details.originalLanguage === 'ja')) return [];
  var tv = gIsTv(req);
  var origin = ((tv ? src.tvDomains : src.domains) || [])[0];
  if (!origin) return [];
  origin = origin.replace(/\/$/, '');
  var d = req.details;
  var se = gSE(req);
  var names = gNames(req);
  var year = Number(d.year) || 0;
  var kind = tv ? 'series' : 'movie';
  var idx = await gGet(ctx, origin + '/sitemap/' + kind, { referer: origin + '/' });
  var xml = String(idx && idx.text || '');
  if (!/<urlset\b/.test(xml)) return [];
  var pages = [];
  var lre = /<loc>\s*([^<]{1,500})\s*<\/loc>/gi;
  var lm;
  var slugRe = new RegExp('^' + origin.replace(/[.]/g, '\\.') + '/' + kind + '/[1-9]\\d{0,9}/([a-z0-9-]{1,180})$');
  while ((lm = lre.exec(xml)) && pages.length < 2) {
    var u = decodeEntities(lm[1]).trim();
    var sm = slugRe.exec(u);
    if (!sm) continue;
    var t = gNorm(sm[1]);
    if (!names.some(function (n) { return t.indexOf(n + ' ') === 0 || t === n || (t.length >= 12 && n.indexOf(t) === 0); })) continue;
    var ym = /\b(?:19|20)\d{2}\b/.exec(t);
    if (ym && Number(ym[0]) !== year) continue;
    if (pages.indexOf(u) === -1) pages.push(u);
  }
  var heading = function (html) { return decodeEntities(stripTags((/<h1\b[^>]*>([\s\S]{0,500}?)<\/h1>/i.exec(String(html)) || [])[1] || '')).trim(); };
  var primary = function (html) { var h = String(html); var i = h.search(/<h1\b/i); return h.slice(i < 0 ? 0 : i).split(/<a\b[^>]*href=["']\/dl\//i)[0].slice(0, 80000); };
  var out = [];
  for (var pi = 0; pi < pages.length; pi += 1) {
    var page = await gGet(ctx, pages[pi], { referer: origin + '/' });
    if (!page || page.status >= 400) continue;
    var hm = /^(.+?)\s*\((\d{4})(?:\s+TV series)?\)(?:\s*\[[^\]]{1,50}\])?$/i.exec(heading(page.text));
    if (!hm || names.indexOf(gNorm(hm[1])) === -1) continue;
    var ids = [];
    gAnchors(primary(page.text)).forEach(function (a) { var im = /^https?:\/\/(?:www\.)?imdb\.com\/title\/(tt\d+)(?:$|[/?#])/i.exec(a.href); if (im) ids.push(im[1]); });
    if (d.imdbId && ids.some(function (x) { return x !== d.imdbId; })) continue;
    if (!(Number(hm[2]) === year || (!tv && d.imdbId && ids.indexOf(d.imdbId) !== -1))) continue;
    var pageUrl = pages[pi];
    if (tv) {
      var child = function (html, baseUrl, episode) {
        var found = null;
        gAnchors(html).some(function (a) {
          var au = gAbs(decodeEntities(a.href), baseUrl);
          if (au.indexOf(origin + '/') !== 0 || !/^\/(?:series|season)\/[1-9]\d{0,9}\/[a-z0-9-]+$/.test(au.slice(origin.length))) return false;
          var at = gNorm(decodeEntities(a.text));
          var pre = names.filter(function (n) { return at.indexOf(n + ' ') === 0; })[0];
          if (!pre) return false;
          if (episode) { if (gEpisodeIn(decodeEntities(a.text), se.s, se.e)) { found = au; return true; } return false; }
          var ss = at.slice(pre.length).match(/\bseason\s+(\d{1,3})\b/g) || [];
          if (ss.length === 1 && Number(ss[0].replace(/\D/g, '')) === se.s) { found = au; return true; }
          return false;
        });
        return found;
      };
      var sUrl = child(page.text, pageUrl, false);
      var sp = sUrl && await gGet(ctx, sUrl, { referer: pageUrl });
      var st = sp && gNorm(heading(sp.text));
      if (!st || !names.some(function (n) { return st === n + ' season ' + se.s; })) continue;
      var eUrl = child(sp.text, sUrl, true);
      page = eUrl && await gGet(ctx, eUrl, { referer: sUrl });
      if (!page) continue;
      var eh = heading(page.text);
      var en = gNorm(eh);
      var nm = names.filter(function (n) { return en.indexOf(n + ' s') === 0; })[0];
      if (!nm || !gEpisodeIn(eh, se.s, se.e) || !/^s\d{1,3}\s*e\d{1,3}$/.test(en.slice(nm.length).trim())) continue;
      pageUrl = eUrl;
    }
    var link = gAnchors(page.text).filter(function (a) { return decodeEntities(a.text).trim() === 'Download Video'; })[0];
    var dlUrl = link ? gAbs(decodeEntities(link.href), pageUrl) : '';
    var dm = dlUrl.indexOf(origin + '/') === 0 ? /^\/dl\/([a-f0-9]{32})\/([a-z0-9-]{1,220})$/.exec(dlUrl.slice(origin.length)) : null;
    if (!dm) continue;
    var slug = dm[2];
    var ns = gNorm(slug);
    var display = slug.replace(/-\d{4,10}-(mkv|mp4)$/i, '');
    if (!names.some(function (n) { return ns.indexOf(n + ' ') === 0; }) || (tv ? !gEpisodeIn(display, se.s, se.e) : ns.indexOf(' ' + year + ' ') === -1)) continue;
    var fp = await gGet(ctx, dlUrl, { referer: pageUrl });
    if (!fp || fp.status >= 400) continue;
    var fpUrl = fp.finalUrl || dlUrl;
    var fOrigin = gOrigin(fpUrl);
    if (fOrigin !== 'https://meetdownload.com' && fOrigin !== origin) continue;
    if (gNorm(heading(fp.text).replace(/^Download\s+/i, '')) !== gNorm(display)) continue;
    var apiRel = (/\bdata-md-dl=["']([^"']+)["']/.exec(fp.text) || [])[1];
    var ticket = (/\bdata-md-t=["']([^"']{1,200})["']/.exec(fp.text) || [])[1];
    var api = apiRel ? gAbs(decodeEntities(apiRel), fpUrl) : '';
    if (!api || gOrigin(api) !== fOrigin || api.slice(fOrigin.length) !== '/api/v1/dl-link/' + dm[1] || !ticket) continue;
    var rj = gJson(await ctx.http.post(api, 't=' + encodeURIComponent(ticket), { headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest', Referer: fpUrl, 'User-Agent': G_UA } }));
    if (!rj || rj.ok !== true) continue;
    var video = waploadedDecode(rj.k, rj.d);
    var vh = (/^https:\/\/([^/]+)(\/[^?#]*)/.exec(video) || []);
    if (!vh[1] || !/^[a-z0-9-]+\.kissorgrab\.com$/i.test(vh[1]) || vh[2].slice(-(slug.length + 1)) !== '/' + slug || !/-(mkv|mp4)$/i.test(slug)) continue;
    video = video.replace(/-(mkv|mp4)(?=$|[?#])/i, '.$1');
    var subs = [];
    var sub = waploadedDecode(rj.k, rj.s);
    var subSlug = sub ? sub.split('?')[0].split('/').pop() : '';
    var sl = (/(eng|tur)\d?-\d+-(?:srt|vtt)$/i.exec(subSlug) || [])[1];
    if (sub && sl && /^https:\/\/[a-z0-9-]+\.kissorgrab\.com\//i.test(sub)) subs.push(gSub('wl-0', sub.replace(/-(srt|vtt)(?=$|[?#])/i, '.$1'), sl.toLowerCase() === 'tur' ? 'Turkish' : 'English'));
    var text = decodeEntities(primary(page.text).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>/g, ' '));
    var aud = (/\bAudio:\s*(English|Turkish|Hindi|French|Spanish|Japanese)\b/i.exec(text) || [])[1];
    var file = slug.replace(/-\d{4,10}-(mkv|mp4)$/i, '.$1');
    out.push(gStream('Waploaded', video, { file: file, server: aud || '', kind: /\.mkv/i.test(video) ? 'mkv' : 'mp4', headers: { Referer: fpUrl, 'User-Agent': G_UA }, subtitles: subs }));
  }
  return out;
}

var waploaded = {
  id: 'waploaded', name: 'Waploaded', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(30000, waploadedRun(ctx, req), []); }
};

// ---- PurStream (Fransızca katalog API; TMDB kimliği doğrulanır) ----

async function purstreamRun(ctx, req) {
  var api = gFirstBase(ctx, 'purstream');
  if (!api || !req.details) return [];
  var ref = ((ctx.config.sources.purstream || {}).player || ['https://purstream.club'])[0].replace(/\/$/, '') + '/';
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var type = tv ? 'tv' : 'movie';
  var year = Number(d.year) || 0;
  var yearOf = function (v, series) {
    var t = String(v || '');
    var r = series && /^(\d{4})\s+-\s+(\d{4})$/.exec(t);
    if (r) return Number(r[1]);
    return /^\d{4}/.test(t) ? Number(t.slice(0, 4)) : 0;
  };
  var queries = [];
  [d.originalTitle, /^the\s+/i.test(d.originalTitle || '') ? d.originalTitle.replace(/^the\s+/i, '') : '', d.title].forEach(function (q) { if (q && queries.indexOf(q) === -1) queries.push(q); });
  var hdr = { Accept: 'application/json', Referer: ref };
  var visited = {};
  for (var qi = 0; qi < queries.length && qi < 2; qi += 1) {
    var sj = gJson(await gGet(ctx, api + '/search-bar/search/' + encodeURIComponent(queries[qi]), { headers: hdr }));
    var rows = (sj && sj.type === 'success' && sj.data && sj.data.items && sj.data.items.movies && sj.data.items.movies.items) || [];
    rows = rows.filter(function (r) { return r && r.id > 0 && r.type === type && yearOf(r.release_date) === year; }).slice(0, 3);
    for (var ri = 0; ri < rows.length; ri += 1) {
      var id = rows[ri].id;
      if (visited[id]) continue;
      visited[id] = 1;
      var sh = gJson(await gGet(ctx, api + '/media/' + id + '/sheet', { headers: hdr }));
      var row = sh && sh.type === 'success' && sh.data && sh.data.items;
      if (!row || row.id !== id || String(row.tmdbId) !== String(req.tmdbId) || row.type !== type || row.published !== true || yearOf(row.releaseDate, tv) !== year) continue;
      var links = row.urls;
      if (tv) {
        var ej = gJson(await gGet(ctx, api + '/stream/' + id + '/episode?season=' + se.s + '&episode=' + se.e, { headers: hdr }));
        var it = ej && ej.data && ej.data.items;
        if (!ej || ej.type !== 'success' || Number(it && it.season) !== se.s || Number(it && it.episode) !== se.e || !Array.isArray(it.sources)) return [];
        links = it.sources.filter(function (s) { return s && s.format === 'm3u8'; }).map(function (s) { return { url: s.stream_url }; });
      }
      if (!Array.isArray(links)) return [];
      var pathRe = tv ? new RegExp('^/tv/' + req.tmdbId + '-[a-z0-9]{1,30}/S' + gPad(se.s) + '/E' + gPad(se.e) + '/master\\.m3u8$') : new RegExp('^/movies/' + req.tmdbId + '-[a-z0-9]{1,30}/master\\.m3u8$');
      var urls = [];
      links.slice(0, 12).forEach(function (l) {
        var u = String(l && l.url || '');
        var m = /^https:\/\/[^/?#]+(\/[^?#]*)$/.exec(u);
        if (m && pathRe.test(m[1]) && urls.indexOf(u) === -1) urls.push(u);
      });
      return urls.slice(0, 3).map(function (u) { return gStream('PurStream', u, { quality: '1080p', kind: 'hls', headers: { Referer: ref, 'User-Agent': G_UA }, language: 'fr' }); });
    }
  }
  return [];
}

var purstream = {
  id: 'purstream', name: 'PurStream', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(25000, purstreamRun(ctx, req), []); }
};

// ---- RareFilmm (nadir filmler; ok.ru oynatıcısı) ----

var OKRU_LEVELS = { mobile: '144p', lowest: '240p', low: '360p', sd: '480p', hd: '720p', full: '1080p', quad: '1440p', ultra: '2160p' };
var OKRU_ORDER = ['mobile', 'lowest', 'low', 'sd', 'hd', 'full', 'quad', 'ultra'];

function okruMedia(u) {
  var url = /^\/\//.test(u || '') ? 'https:' + u : String(u || '');
  return /^https:\/\/(?:[a-z0-9-]+\.)+(?:vkuser\.net|okcdn\.ru|mycdn\.me)\//i.test(url) ? url : '';
}

async function rarefilmmRun(ctx, req) {
  var base = gFirstBase(ctx, 'rarefilmm');
  if (!base || gIsTv(req) || !req.details || gAnim(req) && req.details.originalLanguage === 'ja') return [];
  var player = ((ctx.config.sources.rarefilmm || {}).player || ['https://ok.ru'])[0].replace(/\/$/, '');
  var d = req.details;
  var names = gNames(req);
  var year = Number(d.year) || 0;
  var titleOk = function (v) {
    var m = /^(.+?)\s*\((\d{4})\)(?:\s+(?:AKA\s+.+|ENG\s+SUBS?))?$/i.exec(decodeEntities(stripTags(String(v || ''))).trim());
    return !!m && Number(m[2]) === year && names.indexOf(gNorm(m[1])) !== -1;
  };
  var found = null;
  var qs = [];
  [d.originalTitle, d.title].forEach(function (q) { if (q && qs.indexOf(q) === -1) qs.push(q); });
  for (var qi = 0; qi < qs.length && !found; qi += 1) {
    var sr = await gGet(ctx, base + '/?s=' + encodeURIComponent(qs[qi]), { referer: base + '/' });
    var pages = [];
    var hre = /<h2\b[^>]*>([\s\S]{0,3000}?)<\/h2>/gi;
    var hm;
    while ((hm = hre.exec(sr && sr.text || '')) && pages.length < 2) {
      gAnchors(hm[1]).forEach(function (a) {
        var u = gAbs(decodeEntities(a.href), base + '/');
        if (u.indexOf(base + '/') !== 0 || !/^\/\d{4}\/\d{2}\/[a-z0-9-]+\/$/.test(u.slice(base.length)) || !titleOk(a.text)) return;
        if (pages.indexOf(u) === -1) pages.push(u);
      });
    }
    for (var pi = 0; pi < pages.length && !found; pi += 1) {
      var pg = await gGet(ctx, pages[pi], { referer: base + '/' });
      var html = String(pg && pg.text || '');
      var h1 = (/<h1\b[^>]*>([\s\S]{0,3000}?)<\/h1>/i.exec(html) || [])[1];
      if (!h1 || !titleOk(h1)) continue;
      var body = (/<article\b[^>]*>([\s\S]{0,70000}?)<\/article>/i.exec(html) || [])[1];
      if (!body) continue;
      var ids = [];
      gAnchors(body).forEach(function (a) { var im = /^https?:\/\/(?:www\.)?imdb\.com\/title\/(tt\d+)(?:$|[/?#])/i.exec(a.href); if (im) ids.push(im[1]); });
      if (d.imdbId && ids.some(function (x) { return x !== d.imdbId; })) continue;
      var em = /<iframe\b[^>]*\bsrc=["'](?:https?:)?\/\/(?:www\.)?ok\.ru\/videoembed\/(\d{5,20})/i.exec(body);
      if (!em) continue;
      var txt = decodeEntities(body);
      var langs = ((/\bLanguages?:\s*([^|\r\n]{1,140})\|/i.exec(txt) || [])[1] || '').trim();
      found = { id: em[1], langs: stripTags(langs) };
    }
  }
  if (!found) return [];
  var embed = player + '/videoembed/' + found.id;
  var pr = await gGet(ctx, embed, { referer: base + '/' });
  var dre = /<div\b[^>]*>/gi;
  var dm;
  while ((dm = dre.exec(pr && pr.text || ''))) {
    if (gAttr(dm[0], 'data-movie-id') !== found.id) continue;
    var optsRaw = gAttr(dm[0], 'data-options');
    if (!optsRaw) continue;
    var meta;
    try {
      var o = JSON.parse(optsRaw);
      var raw = o.flashvars && o.flashvars.metadata;
      meta = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (e) { return []; }
    var mv = meta && meta.movie;
    if (!mv || String(mv.id) !== found.id || mv.status !== 'OK' || mv.isLive) return [];
    var subs = (Array.isArray(mv.subtitleTracks) ? mv.subtitleTracks : []).filter(function (t) { return t && t.autogenerated !== true && okruMedia(t.url); }).slice(0, 12).map(function (t, i) { return gSub('rf-' + i, okruMedia(t.url), t.language || ''); });
    var files = (Array.isArray(meta.videos) ? meta.videos : []).filter(function (v) { return v && OKRU_LEVELS[v.name] && v.disallowed !== true && okruMedia(v.url); });
    files.sort(function (a, b) { return OKRU_ORDER.indexOf(b.name) - OKRU_ORDER.indexOf(a.name); });
    var usable = files.filter(function (v) { return v.name !== 'mobile'; });
    return (usable.length ? usable : files).slice(0, 3).map(function (v) {
      return gStream('RareFilmm', okruMedia(v.url), { server: 'ok.ru' + (found.langs ? ' · ' + found.langs : ''), quality: OKRU_LEVELS[v.name], kind: 'mp4', headers: { Referer: player + '/', 'User-Agent': G_UA }, subtitles: subs });
    });
  }
  return [];
}

var rarefilmm = {
  id: 'rarefilmm', name: 'RareFilmm', types: ['movie'], needsDetails: true,
  run: function (ctx, req) { return gWithin(25000, rarefilmmRun(ctx, req), []); }
};

ADAPTERS.push(fzmovies, fztvseries, waploaded, purstream, rarefilmm);

// ---- Global parti 8: LMScript (film/dizi API; IMDb/TMDB kimliği doğrulanır) ----

async function lmscriptRun(ctx, req) {
  var base = gFirstBase(ctx, 'lmscript');
  if (!base || !req.details) return [];
  var d = req.details;
  var tv = gIsTv(req);
  var se = gSE(req);
  var imdbNum = String(d.imdbId || '').replace(/^(?:tt)?0*/i, '');
  var tmdb = /^\d+$/.test(String(req.tmdbId)) ? Number(req.tmdbId) : 0;
  if (!imdbNum && !tmdb) return [];
  var queries = [];
  [d.originalTitle, d.title].sort(function (a, b) { return (/[çğıöşüÇĞİÖŞÜ]/.test(a || '') ? 1 : 0) - (/[çğıöşüÇĞİÖŞÜ]/.test(b || '') ? 1 : 0); }).forEach(function (t) {
    t = String(t || '').trim();
    if (t && queries.indexOf(t) === -1) queries.push(t);
  });
  if (d.imdbId && queries.indexOf(d.imdbId) === -1) queries.push(d.imdbId);
  var hdr = { 'User-Agent': G_UA, Accept: 'application/json, text/plain, */*' };
  var same = function (item, tmdbField) {
    var im = !!imdbNum && !!item.imdb_id && String(item.imdb_id).replace(/^(?:tt)?0*/i, '') === imdbNum;
    var tm = !!tmdb && !!item[tmdbField] && Number(item[tmdbField]) === tmdb;
    if ((imdbNum && item.imdb_id && !im) || (tmdb && item[tmdbField] && !tm)) return false;
    return im || tm;
  };
  var streams = null;
  var rel = '';
  var size = 0;
  for (var q = 0; q < queries.length && !streams; q += 1) {
    var url = tv
      ? base + '/v1/shows?filters[q]=' + encodeURIComponent(queries[q]) + '&fields=id_show,title,imdb_id,tmdb_id,episodes.season,episodes.episode,episodes.streams&expand=episodes.streams'
      : base + '/v1/movies?filters[q]=' + encodeURIComponent(queries[q]) + '&fields=id_movie,title,imdb_id,tmdb_prefix,rel_title,rel_size_bytes&expand=streams';
    var j = gJson(await ctx.http.get(url, { headers: hdr, timeoutMs: 10000 }));
    var item = ((j && Array.isArray(j.items)) ? j.items : []).filter(function (x) { return x && same(x, tv ? 'tmdb_id' : 'tmdb_prefix'); })[0];
    if (!item) continue;
    if (tv) {
      var e = (item.episodes || []).filter(function (x) { return Number(x.season) === se.s && Number(x.episode) === se.e; })[0];
      if (!e || !e.streams || typeof e.streams !== 'object') return [];
      streams = e.streams;
    } else {
      if (!item.streams || typeof item.streams !== 'object') return [];
      streams = item.streams;
      rel = String(item.rel_title || '');
      size = Number(item.rel_size_bytes) || 0;
    }
  }
  if (!streams) return [];
  var order = ['1080p', '720p', '480p'];
  var keys = Object.keys(streams).sort(function (a, b) {
    var ia = order.indexOf(a.toLowerCase());
    var ib = order.indexOf(b.toLowerCase());
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return b.localeCompare(a);
  });
  var sizeLabel = size > 0 ? (size >= 1073741824 ? (size / 1073741824).toFixed(2) + ' GB' : Math.round(size / 1048576) + ' MB') : '';
  return keys.map(function (k) {
    var u = String(streams[k] || '').trim();
    if (!/^https?:/.test(u)) return null;
    return gStream('LMScript', u, { file: rel, size: sizeLabel, quality: gQuality(/p$/i.test(k) ? k : k + 'p', '1080p'), kind: 'hls', headers: { 'User-Agent': G_UA } });
  }).filter(Boolean);
}

var lmscript = {
  id: 'lmscript', name: 'LMScript', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(20000, lmscriptRun(ctx, req), []); }
};

ADAPTERS.push(lmscript);

// ---- Zenkaii (ReAnime gömüsü: AniList kimliği → FlixCloud) ----

async function zenkaiiRun(ctx, req) {
  var base = gFirstBase(ctx, 'zenkaii');
  if (!base || !req.details || !gAnim(req)) return [];
  var al = await gAnilist(ctx, req);
  if (!al) return [];
  var flix = (((ctx.config.sources.zenkaii || {}).player || [])[0] || 'https://flixcloud.cc').replace(/\/$/, '');
  var got = await Promise.all(['sub', 'dub'].map(async function (lang) {
    var r = await ctx.http.get(base + '/api/embed/reanime?id=' + al.alId + '&ep=' + al.episode + '&audio=' + lang, { headers: { Accept: 'text/html', 'User-Agent': G_UA }, redirect: 'manual', timeoutMs: 8000 });
    var href = String(r && (r.location || (r.headers && r.headers.location)) || '');
    if (!href) href = (/https?:\/\/flixcloud\.cc\/e\/[A-Za-z0-9_-]+[^"'<\s]*/.exec(r && r.text || '') || [])[0] || '';
    if (!href) return null;
    href = gAbs(href, base + '/');
    var f = await flixcloudDownload(ctx, flix, href);
    if (!f) return null;
    return gStream('Zenkaii', f.url, { server: 'ReAnime · ' + (lang === 'dub' ? 'English Dub' : 'Japanese Sub'), quality: f.quality, size: f.size, kind: 'mkv', headers: f.headers, language: 'ja' });
  }));
  var seen = {};
  return got.filter(function (s) { if (!s || seen[s.url]) return false; seen[s.url] = 1; return true; });
}

var zenkaii = {
  id: 'zenkaii', name: 'Zenkaii', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(25000, zenkaiiRun(ctx, req), []); }
};

ADAPTERS.push(zenkaii);

// ---- DocumentaryArea (belgeseller, yalnız film): /results/search= → yazı → videoHD.php / video.php MP4 + SRT altyazılar ----

async function documentaryareaRun(ctx, req) {
  var base = gFirstBase(ctx, 'documentaryarea');
  if (!base || gIsTv(req) || !req.details) return [];
  var d = req.details;
  var names = gNames(req);
  var year = Number(d.year) || 0;
  var queries = [d.originalTitle, d.title].filter(function (x, i, a) { return x && a.indexOf(x) === i; });
  for (var q = 0; q < queries.length; q += 1) {
    var sr = await gGet(ctx, base + '/results/search=' + encodeURIComponent(queries[q]), { referer: base + '/' });
    var html = String(sr && sr.text || '');
    var at = html.indexOf('col-md-8');
    var rows = [];
    var re = /<article\b[\s\S]*?<\/article>/gi;
    var m;
    while ((m = re.exec(at === -1 ? html : html.slice(at)))) {
      var a = /<h2[^>]*>\s*<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(m[0]);
      if (!a) continue;
      var t = gNorm(decodeEntities(stripTags(a[2])));
      if (names.indexOf(t) !== -1) rows.push(gAbs(decodeEntities(a[1]), base + '/'));
    }
    for (var r = 0; r < rows.length && r < 3; r += 1) {
      var pg = await gGet(ctx, rows[r], { referer: base + '/' });
      var ph = String(pg && pg.text || '');
      var py = Number((/<div[^>]*class="[^"]*s-author[^"]*"[^>]*>[\s\S]*?<p[^>]*>[\s\S]*?(\d{4})/i.exec(ph) || [])[1]) || 0;
      if (year && py && Math.abs(py - year) > 1) continue;
      var fm = /file:\s*"(https?:\/\/[^"]*?video(?:HD)?\.php[^"]*)"/.exec(ph);
      if (!fm) continue;
      var subs = [];
      var sre = /file:\s*"([^"]*?\.srt)",[\s\S]*?label:\s*"([^"]*)"/g;
      var sm;
      while ((sm = sre.exec(ph))) subs.push(gSub('da-' + subs.length, gAbs(sm[1], rows[r]), sm[2]));
      var hdr = { Referer: base + '/', 'User-Agent': G_UA };
      var hd = fm[1];
      var out = [gStream('DocumentaryArea', hd, { server: /videoHD\.php/.test(hd) ? 'HD' : 'SD', quality: /videoHD\.php/.test(hd) ? '1080p' : '480p', kind: 'mp4', headers: hdr, subtitles: subs })];
      if (/videoHD\.php/.test(hd)) out.push(gStream('DocumentaryArea', hd.replace('videoHD.php', 'video.php'), { server: 'SD', quality: '480p', kind: 'mp4', headers: hdr, subtitles: subs }));
      return out;
    }
  }
  return [];
}

var documentaryarea = {
  id: 'documentaryarea', name: 'DocumentaryArea', types: ['movie'], needsDetails: true,
  run: function (ctx, req) { return gWithin(20000, documentaryareaRun(ctx, req), []); }
};

ADAPTERS.push(documentaryarea);

// ---- AnimeAV1 (İspanyolca anime): AniList başlığıyla /catalogo?search= → /media/<slug>/<bölüm> → embeds{SUB,DUB} → Zilla HLS / UPNS (vidstack) / Mp4Upload ----

async function animeav1Run(ctx, req) {
  var base = gFirstBase(ctx, 'animeav1');
  if (!base || !req.details || !gAnim(req)) return [];
  var al = await gAnilist(ctx, req);
  if (!al) return [];
  var d = req.details;
  var wanted = (al.names || []).concat([al.title, d.originalTitle, d.title]).filter(Boolean).map(gNorm).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
  var slug = null;
  var qs = (al.names || []).concat([al.title, d.originalTitle]).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 3);
  for (var q = 0; q < qs.length && !slug; q += 1) {
    var sr = await gGet(ctx, base + '/catalogo?search=' + encodeURIComponent(qs[q]), { referer: base + '/' });
    var re = /<article\b[\s\S]*?<\/article>/gi;
    var m;
    while (!slug && (m = re.exec(String(sr && sr.text || '')))) {
      var t = gNorm(decodeEntities(stripTags((/<h3[^>]*>([\s\S]*?)<\/h3>/i.exec(m[0]) || [])[1] || '')));
      var h = (/href="(?:https?:\/\/[^/"]+)?\/media\/([a-z0-9-]+)"/i.exec(m[0]) || [])[1];
      if (h && wanted.indexOf(t) !== -1) slug = h;
    }
  }
  if (!slug) return [];
  var pr = await gGet(ctx, base + '/media/' + slug + '/' + al.episode, { referer: base + '/media/' + slug });
  var html = String(pr && pr.text || '');
  if (html.indexOf('embeds:') === -1) return [];
  var block = html.slice(html.indexOf('embeds:{') + 8);
  block = block.slice(0, block.indexOf('},downloads') === -1 ? 4000 : block.indexOf('},downloads'));
  var jobs = [];
  ['SUB', 'DUB'].forEach(function (lang) {
    var at = block.indexOf(lang + ':[');
    if (at === -1) return;
    var seg = block.slice(at + lang.length + 2);
    seg = seg.slice(0, seg.indexOf(']'));
    var sre = /server:"([^"]+)",url:"([^"]+)"/g;
    var sm;
    while ((sm = sre.exec(seg))) jobs.push({ server: sm[1], url: sm[2].replace(/\\u002F/gi, '/'), lang: lang });
  });
  var got = await gMapLimit(jobs.slice(0, 8), 3, async function (j) {
    var label = j.server + ' · ' + (j.lang === 'DUB' ? 'Español (Doblaje)' : 'Japonés · Sub Español');
    if (/zilla-networks/i.test(j.url)) {
      var zp = await gGet(ctx, j.url, { referer: base + '/' });
      var fm = /file:\s*["']([^"']+\.m3u8[^"']*)["']/.exec(zp && zp.text || '');
      var u = fm ? fm[1] : j.url.replace('/play/', '/m3u8/');
      return gStream('AnimeAV1', u, { server: label, quality: '1080p', kind: 'hls', headers: { Referer: gOrigin(j.url) + '/', 'User-Agent': G_UA }, language: 'es' });
    }
    if (/uns\.bio|\/#/i.test(j.url)) {
      var vs = await gVidstack(ctx, j.url);
      return vs ? gStream('AnimeAV1', vs.url, { server: label, quality: '1080p', kind: 'hls', headers: vs.headers, subtitles: vs.subtitles, language: 'es' }) : null;
    }
    if (/mp4upload\.com/i.test(j.url)) {
      var mp = await gGet(ctx, j.url, { referer: base + '/' });
      var sm2 = /src:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/.exec(mp && mp.text || '');
      return sm2 ? gStream('AnimeAV1', sm2[1], { server: label, quality: '720p', kind: 'mp4', headers: { Referer: 'https://www.mp4upload.com/', 'User-Agent': G_UA }, language: 'es' }) : null;
    }
    return null;
  });
  return got.filter(Boolean);
}

var animeav1 = {
  id: 'animeav1', name: 'AnimeAV1', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(25000, animeav1Run(ctx, req), []); }
};

ADAPTERS.push(animeav1);

// ===== Global parti 9: AnimeYTX (İspanyolca anime) + Byse / BurstCloud / FireLoad / Mytsumi çözücüleri =====

function gParseJ(t) {
  try { return JSON.parse(String(t || '')); } catch (e) { return null; }
}

// Byse: /e/<kod> → /api/videos/<kod>/ ya da /api/playback/<kod>/ → playback {key_parts, iv, payload, version} → AES-GCM (etiket doğrulanmadan CTR ile) → sources[].url
function gByseDecode(pb) {
  if (!pb || !Array.isArray(pb.key_parts) || !pb.iv || !pb.payload) return null;
  var parts = pb.key_parts.map(function (p) { return base64Bytes(p); });
  var iv = base64Bytes(pb.iv);
  var data = base64Bytes(pb.payload);
  if (iv.length !== 12 || data.length <= 16) return null;
  var pairs = [];
  var v = parseInt(String(pb.version || '').trim(), 10);
  if (v >= 1 && v < 21 && v <= parts.length && 31 - v >= 1 && 31 - v <= parts.length) pairs.push([v - 1, 30 - v]);
  pairs.push([0, 1]);
  var ct = data.slice(0, data.length - 16);
  for (var i = 0; i < pairs.length; i += 1) {
    var a = parts[pairs[i][0]];
    var b = parts[pairs[i][1]];
    if (!a || !b) continue;
    var key = a.concat(b);
    if ([16, 24, 32].indexOf(key.length) === -1) continue;
    try {
      var plain = utf8Text(gAesCtr(key, iv.concat([0, 0, 0, 2]), ct));
      var j = JSON.parse(plain);
      if (j && Array.isArray(j.sources)) return j;
    } catch (e) { /* sonraki anahtar */ }
  }
  return null;
}

async function gByse(ctx, url) {
  var m = /^(https?:\/\/[^/]+)\/(?:e|d|v)\/([A-Za-z0-9_-]+)/.exec(String(url));
  if (!m) return [];
  var paths = [m[1] + '/api/videos/' + m[2] + '/', m[1] + '/api/playback/' + m[2] + '/'];
  for (var i = 0; i < paths.length; i += 1) {
    var r = await gGet(ctx, paths[i], { referer: url, headers: { Origin: m[1], Accept: 'application/json' } });
    var j = gParseJ(r && r.text);
    var dec = gByseDecode(j && (j.playback || j));
    if (!dec) continue;
    return dec.sources.filter(function (s) { return s && /^https?:/.test(String(s.url || '')); }).map(function (s) {
      return { url: s.url, quality: gQuality(String(s.label || s.quality || s.height || '')) || '1080p', headers: { Referer: m[1] + '/', Origin: m[1], 'User-Agent': G_UA } };
    });
  }
  return [];
}

// BurstCloud: div#player data-file-id → POST /file/play-request/ (fileId) → purchase.cdnUrl
async function gBurst(ctx, url) {
  var r = await gGet(ctx, url, { referer: 'https://www.burstcloud.co/' });
  var id = (/id="player"[^>]*data-file-id="([^"]+)"/.exec(r && r.text || '') || /data-file-id="([^"]+)"[^>]*id="player"/.exec(r && r.text || '') || [])[1];
  if (!id) return null;
  var base = gOrigin(url);
  var p = await ctx.http.postForm(base + '/file/play-request/', { fileId: id }, { headers: { 'X-Requested-With': 'XMLHttpRequest', Referer: url, 'User-Agent': G_UA } });
  var j = gParseJ(p && p.text);
  var cdn = j && j.purchase && j.purchase.cdnUrl;
  return cdn ? { url: cdn, headers: { Referer: 'https://www.burstcloud.co/', 'User-Agent': G_UA } } : null;
}

// FireLoad: window.Fl = {...dlink} → yönlendirme (Location) → MP4
async function gFireload(ctx, url) {
  var r = await gGet(ctx, url, { referer: 'https://www.fireload.com/' });
  var fl = gParseJ((/window\.Fl\s*=\s*(\{.*?\})\s*;?\s*(?:<\/script>|\n)/.exec(r && r.text || '') || [])[1]);
  var dl = fl && fl.dlink;
  if (!dl) return null;
  dl = gAbs(dl, url);
  var h = await ctx.http.get(dl, { headers: { Referer: url, 'User-Agent': G_UA }, redirect: 'manual' });
  var loc = h && (h.location || (h.headers && (h.headers.location || h.headers.Location)));
  return { url: loc ? gAbs(loc, dl) : dl, headers: { Referer: 'https://www.fireload.com/', 'User-Agent': G_UA } };
}

// Mytsumi: const qualities = {"1080p":"url",...}
async function gMytsumiQ(ctx, url, referer) {
  var r = await gGet(ctx, url, { referer: referer || 'https://mytsumi.com/' });
  var q = gParseJ(String((/const\s+qualities\s*=\s*(\{.*?\});/.exec(r && r.text || '') || [])[1] || ''));
  if (!q) return [];
  return Object.keys(q).filter(function (k) { return typeof q[k] === 'string' && q[k]; }).map(function (k) {
    return { url: gAbs(q[k].replace(/\\\//g, '/'), url), quality: gQuality(k) || k, headers: { Referer: 'https://mytsumi.com/', 'User-Agent': G_UA } };
  });
}

async function aytPlayer(ctx, u, label, isMp4) {
  var name = 'AnimeYTX';
  var opt = function (extra) { return Object.assign({ server: label, language: 'es' }, extra); };
  if (isMp4 || /\.mp4(\?|$)/i.test(u)) return [gStream(name, u, opt({ kind: 'mp4', quality: gQuality(label) || '720p', headers: { Referer: 'https://mytsumi.com/', 'User-Agent': G_UA } }))];
  if (/\.m3u8(\?|$)/i.test(u)) return [gStream(name, u, opt({ kind: 'hls', quality: '1080p', headers: { Referer: 'https://mytsumi.com/', 'User-Agent': G_UA } }))];
  if (/abyss|hydrax|short\.icu/i.test(u)) {
    var ab = await gAbyss(ctx, u, 'https://animeyt.cc/');
    return gToStreams(name, (ab || []).map(function (x) { x.server = label; return x; })).map(function (st) { st.language = 'es'; return st; });
  }
  if (/byse|bysesukior/i.test(u) || /\/e\/[A-Za-z0-9_-]+$/.test(u) && /byse/i.test(label)) {
    return (await gByse(ctx, u)).map(function (s) { return gStream(name, s.url, opt({ kind: /\.mp4/.test(s.url) ? 'mp4' : 'hls', quality: s.quality, headers: s.headers })); });
  }
  if (/burstcloud/i.test(u)) { var b = await gBurst(ctx, u); return b ? [gStream(name, b.url, opt({ kind: /\.m3u8/.test(b.url) ? 'hls' : 'mp4', quality: '720p', headers: b.headers }))] : []; }
  if (/fireload/i.test(u)) { var f = await gFireload(ctx, u); return f ? [gStream(name, f.url, opt({ kind: 'mp4', quality: '720p', headers: f.headers }))] : []; }
  if (/mytsumi\.com/i.test(u)) return (await gMytsumiQ(ctx, u)).map(function (s) { return gStream(name, s.url, opt({ kind: /\.m3u8/.test(s.url) ? 'hls' : 'mp4', quality: s.quality, headers: s.headers })); });
  if (/#/.test(u) || /upns|rpmvid|rpmplay|upn\.one|embedseek|uns\.bio|p2pplay/i.test(u)) {
    var vs = await gVidstack(ctx, u);
    return vs ? [gStream(name, vs.url, opt({ kind: 'hls', quality: '1080p', headers: vs.headers, subtitles: vs.subtitles }))] : [];
  }
  return [];
}

// mytsumi kapsayıcısı: data-player-url (+kind/label) ya da const videoTabs = [{url,is_mp4,tab_name}]
async function aytContainer(ctx, url, referer) {
  var r = await gGet(ctx, url, { referer: referer });
  var t = String(r && r.text || '');
  var out = [];
  var re = /data-player-url=["']([^"']+)["']([^>]*)/g;
  var m;
  while ((m = re.exec(t))) {
    var rest = m[0];
    out.push({ url: gAbs(gAttrDecode(m[1]), url), label: gAttrDecode((/data-player-label=["']([^"']+)["']/.exec(rest) || [])[1] || 'Player'), mp4: /data-player-kind=["']mp4["']/i.test(rest) });
  }
  var vt = gParseJ(String((/const\s+videoTabs\s*=\s*(\[.*?\]);/.exec(t) || [])[1] || ''));
  (Array.isArray(vt) ? vt : []).forEach(function (x) {
    if (x && x.url) out.push({ url: gAbs(String(x.url).replace(/\\\//g, '/').trim(), url), label: x.tab_name || 'Player', mp4: !!x.is_mp4 });
  });
  return out;
}

function gAttrDecode(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");
}

async function animeytxRun(ctx, req) {
  var base = gFirstBase(ctx, 'animeytx');
  if (!base || !req.details || !gAnim(req)) return [];
  var al = await gAnilist(ctx, req);
  if (!al) return [];
  var d = req.details;
  var wanted = (al.names || []).concat([al.title, d.originalTitle, d.title]).filter(Boolean).map(gNorm).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
  var qs = (al.names || []).concat([al.title, d.originalTitle]).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 3);
  var page = null;
  for (var q = 0; q < qs.length && !page; q += 1) {
    var sr = await gGet(ctx, base + '/?s=' + encodeURIComponent(qs[q]), { referer: base + '/' });
    var cre = /<article\b[^>]*aniyt-anime-card[\s\S]*?<\/article>/gi;
    var cm;
    while (!page && (cm = cre.exec(String(sr && sr.text || '')))) {
      var a = /<h3[^>]*>\s*<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(cm[0]);
      if (!a) continue;
      var t = gNorm(gAttrDecode(a[2].replace(/<[^>]+>/g, '')).replace(/\s*Sub Español.*$/i, ''));
      if (wanted.indexOf(t) !== -1) page = gAbs(gAttrDecode(a[1]), base + '/');
    }
  }
  if (!page) return [];
  var ap = await gGet(ctx, page, { referer: base + '/' });
  var at = String(ap && ap.text || '');
  var epUrl = null;
  var ere = /<(?:article|li)\b[^>]*(?:aniyt-episode-card|class="[^"]*")[^>]*>([\s\S]*?)<\/(?:article|li)>/gi;
  var em;
  while (!epUrl && (em = ere.exec(at))) {
    var href = (/<a\b[^>]*href="([^"]+)"/i.exec(em[1]) || [])[1];
    var num = parseInt((/class="[^"]*(?:aniyt-card-code|epl-num)[^"]*"[^>]*>[^<\d]*(\d+)/.exec(em[1]) || [])[1] || '0', 10);
    if (href && num === al.episode) epUrl = gAbs(gAttrDecode(href), page);
  }
  if (!epUrl) {
    var slug = page.replace(/\/+$/, '').split('/').pop();
    var guess = new RegExp('href="([^"]*' + slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^"]*?-(?:episodio-)?' + al.episode + '/?)"', 'i').exec(at);
    if (guess) epUrl = gAbs(gAttrDecode(guess[1]), page);
  }
  if (!epUrl) return [];
  var er = await gGet(ctx, epUrl, { referer: page });
  var eh = String(er && er.text || '');
  var frames = [];
  var add = function (u) { u = gAttrDecode(u); if (u.slice(0, 2) === '//') u = 'https:' + u; if (/^https?:/.test(u) && frames.indexOf(u) === -1) frames.push(u); };
  var tre = /<(template|noscript)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  var tm;
  while ((tm = tre.exec(eh))) { var sre = /(?:data-src|src)=["']([^"']+)["']/g; var sm; while ((sm = sre.exec(tm[2]))) add(sm[1]); }
  var mre = /https:\/\/mytsumi\.com\/[^"'\s<>]+/g;
  var mm;
  while ((mm = mre.exec(eh))) add(mm[0]);
  var ire = /<iframe\b[^>]*(?:data-src|src)=["']([^"']+)["']/gi;
  var im;
  while ((im = ire.exec(eh))) add(im[1]);
  var players = [];
  for (var i = 0; i < frames.length && i < 6; i += 1) {
    var f = frames[i];
    if (/mytsumi\.com/i.test(f) && !/qualities/.test(f)) {
      var cont = f;
      if (!/options\.php|container\.php/i.test(f)) {
        var id = (/[?&](?:id|value)=([^&]+)/.exec(f) || [])[1];
        var lang = (/[?&]lang=([^&]+)/.exec(f) || [])[1];
        if (id) cont = 'https://mytsumi.com/container.php?id=' + id + '&open=1' + (lang ? '&lang=' + lang : '');
      }
      var list = await aytContainer(ctx, cont, epUrl);
      if (list.length) { players = players.concat(list); continue; }
    }
    players.push({ url: f, label: gOrigin(f).replace(/^https?:\/\/(www\.)?/, ''), mp4: false });
  }
  var seen = {};
  players = players.filter(function (p) { if (seen[p.url]) return false; seen[p.url] = 1; return true; }).slice(0, 10);
  var got = await gMapLimit(players, 3, function (p) { return aytPlayer(ctx, p.url, p.label, p.mp4).catch(function () { return []; }); });
  return gFlat(got).filter(Boolean);
}

var animeytx = {
  id: 'animeytx', name: 'AnimeYTX', types: ['movie', 'tv'], needsDetails: true,
  run: function (ctx, req) { return gWithin(25000, animeytxRun(ctx, req), []); }
};

ADAPTERS.push(animeytx);

module.exports = {
  getStreams,
  // test kancaları
  _t: {
    ADAPTERS: ADAPTERS,
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    titleScore: titleScore,
    normalizeTitle: normalizeTitle,
    buildStream: buildStream,
    collect: collect,
    hlsQuality: hlsQuality,
    hlsAudio: hlsAudio,
    urlJoin: urlJoin,
    addQuery: addQuery,
    tmdbDetails: tmdbDetails,
    vixsrc: vixsrc,
    archive: archive,
    opensubtitles: opensubtitles,
    hdhub4u: hdhub4u,
    fourkhdhub: fourkhdhub,
    moviesdrive: moviesdrive,
    vegamovies: vegamovies,
    moviesmod: moviesmod,
    uhdmovies: uhdmovies,
    multimovies: multimovies,
    hdplay4u: hdplay4u,
    desiflix: desiflix,
    einthusan: einthusan,
    kmmovies: kmmovies,
    fourkhdclub: fourkhdclub,
    toonstream: toonstream,
    puretoons: puretoons,
    animesalt: animesalt,
    ls2allanimes: ls2allanimes,
    topcartoons: topcartoons,
    castle: castle,
    moviebox: moviebox,
    dahmermovies: dahmermovies,
    vidfast: vidfast,
    vidcore: vidcore,
    vidup: vidup,
    hexa: hexa,
    xpass: xpass,
    velarium: velarium,
    bingebang: bingebang,
    cinecat: cinecat,
    movies2watch: movies2watch,
    flixnetwork: flixnetwork,
    vidcloud: vidcloud,
    netmirror: netmirror,
    vidrock: vidrock,
    vidlink: vidlink,
    w2mtv: w2mtv,
    goojara: goojara,
    hdrezka: hdrezka,
    playimdb: playimdb,
    kurage: kurage,
    reanime: reanime,
    anizone: anizone,
    animeworld: animeworld,
    anikoto: anikoto,
    anikage: anikage,
    vidbolt: vidbolt,
    cinezo: cinezo,
    vidspark: vidspark,
    framextv: framextv,
    thugtv: thugtv,
    vidrift: vidrift,
    netmirrors: netmirrors,
    onetwothree: onetwothree,
    movix: movix,
    fzmovies: fzmovies,
    fztvseries: fztvseries,
    waploaded: waploaded,
    purstream: purstream,
    rarefilmm: rarefilmm,
    lmscript: lmscript,
    zenkaii: zenkaii,
    documentaryarea: documentaryarea,
    animeav1: animeav1,
    animeytx: animeytx,
    g: G_TEST
  }
};
