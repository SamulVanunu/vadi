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
    type: opts.kind || 'hls',
    headers: opts.headers || {},
    subtitles: opts.subtitles || [],
    provider: opts.site || 'Global',
    language: opts.language || 'en'
  };
}

function qualityRank(q) {
  var n = parseInt(String(q || '').replace(/[^0-9]/g, ''), 10);
  return isNaN(n) ? 0 : n;
}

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
  }, opts.headers || {});
  return request(url, { method: 'POST', body: formEncode(fields), headers: headers, timeoutMs: opts.timeoutMs });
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
  var denemeler = key ? [
    { url: temel + '&api_key=' + encodeURIComponent(key), headers: null },
    { url: temel, headers: { Authorization: 'Bearer ' + key } }
  ] : [];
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

async function tmdbDetails(ctx, tmdbId, mediaType) {
  var isTv = mediaType === 'tv' || mediaType === 'series';
  var data = await tmdbRequest(ctx, tmdbId, isTv ? 'tv' : 'movie', tmdbKey(ctx));
  if (data) {
    return {
      title: isTv ? data.name : data.title,
      originalTitle: isTv ? data.original_name : data.original_title,
      year: yearOf(isTv ? data.first_air_date : data.release_date),
      imdbId: (data.external_ids && data.external_ids.imdb_id) || data.imdb_id || null
    };
  }
  var wd = await wikidataDetails(ctx, tmdbId, isTv);
  if (wd) return wd;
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

async function collect(adapters, deadline) {
  var list = [];
  if (!deadline || Date.now() < deadline) {
    var settled = await Promise.allSettled(adapters.map(function (a) { return a.run(); }));
    settled.forEach(function (r, i) {
      if (r.status === 'fulfilled' && Array.isArray(r.value)) {
        list = list.concat(r.value);
      } else if (r.status === 'rejected') {
        console.log('[global] ' + (adapters[i].id || 'adaptör') + ' hatası: ' +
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
    getJson: enjekte.getJson || function (url, opts) { return getJson(url, opts); }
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
  var subs = await subsPromise;
  return attachSubtitles(streams, subs);
}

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
    opensubtitles: opensubtitles
  }
};
