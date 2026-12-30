const __core = (() => {
  const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
  const TMDB_KEY = typeof TMDB_API_KEY !== "undefined" && TMDB_API_KEY ? String(TMDB_API_KEY) : "";
  const HEADERS = { "User-Agent": UA, "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8", Accept: "text/html,*/*" };
  const EMBED = /(sibnet|vidmoly|dood|ds2play|mp4upload|ok\.ru|mail\.ru|pixeldrain|filemoon|streamtape|rapidvid|vudeo|mixdrop|sendvid|abstream|hls|m3u8|\.mp4)/i;

  const norm = (s) => (s || "").replace(/[ıİşŞğĞüÜöÖçÇ]/g, (c) => ({
    ı: "i", İ: "i", ş: "s", Ş: "s", ğ: "g", Ğ: "g", ü: "u", Ü: "u", ö: "o", Ö: "o", ç: "c", Ç: "c"
  }[c])).toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

  const tokens = (s) => norm(s).split(" ").filter((t) => t.length > 1);

  const unent = (s) => (s || "")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");

  async function req(url, extra = {}, ms = 15000) {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl && typeof setTimeout === "function" ? setTimeout(() => ctrl.abort(), ms) : null;
    try {
      const r = await fetch(url, { headers: { ...HEADERS, ...extra }, redirect: "follow", ...(ctrl ? { signal: ctrl.signal } : {}) });
      return { status: r.status, url: r.url || url, text: r.status < 400 ? await r.text() : "" };
    } catch { return { status: 0, url, text: "" }; }
    finally { if (timer !== null && typeof clearTimeout === "function") clearTimeout(timer); }
  }

  async function tmdbApi(id, kind) {
    const r = await req(`https://api.themoviedb.org/3/${kind}/${id}?api_key=${TMDB_KEY}&language=tr-TR`);
    if (!r.text) return null;
    try {
      const j = JSON.parse(r.text);
      const title = j.title || j.name;
      if (!title) return null;
      return { title, year: (j.release_date || j.first_air_date || "").slice(0, 4) };
    } catch { return null; }
  }

  async function tmdbPage(id, kind) {
    const r = await req(`https://www.themoviedb.org/${kind}/${id}`, { Referer: "https://www.themoviedb.org/" });
    if (!r.text) return null;
    const og = r.text.match(/property=["']og:title["'][^>]*content=["']([^"']+)["']/i)
            || r.text.match(/content=["']([^"']+)["'][^>]*property=["']og:title["']/i);
    const h1 = r.text.match(/<h1[^>]*>([\s\S]{0,300}?)<\/h1>/i);
    const doc = r.text.match(/<title>([^<]{1,300})<\/title>/i);
    let raw = (og && og[1]) || (h1 && h1[1]) || (doc && doc[1]) || "";
    raw = unent(raw.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    raw = raw.replace(/\s*[—|–-]\s*The Movie Database.*$/i, "").trim();
    if (!raw) return null;
    const ym = raw.match(/\((\d{4})\)/);
    const title = raw.replace(/\s*\(\d{4}\)\s*$/, "").trim();
    if (!title) return null;
    return { title, year: ym ? ym[1] : "" };
  }

  async function tmdb(id, type) {
    const kind = type === "movie" ? "movie" : "tv";
    if (TMDB_KEY) {
      const api = await tmdbApi(id, kind);
      if (api) return api;
    }
    return await tmdbPage(id, kind);
  }

  function anchors(html, base) {
    const out = new Set();
    const re = /href\s*=\s*["']([^"'#]+)["']/gi;
    let m;
    while ((m = re.exec(html))) {
      let u = m[1];
      if (u.startsWith("//")) u = "https:" + u;
      else if (u.startsWith("/")) u = base + u;
      if (!u.startsWith(base)) continue;
      if (/\.(css|js|png|jpe?g|webp|svg|ico|xml|json)$/i.test(u)) continue;
      if (/^\/(kategori|etiket|category|tag|page|iletisim|hakkimizda|dmca|gizlilik)/i.test(new URL(u).pathname)) continue;
      out.add(u.split("#")[0]);
    }
    return [...out];
  }

  function score(url, title, year) {
    const slug = norm(decodeURIComponent(url.split("/").filter(Boolean).pop() || ""));
    const want = tokens(title);
    if (!want.length) return 0;
    let hit = 0;
    for (const t of want) if (slug.includes(t)) hit++;
    let s = hit / want.length;
    if (year && slug.includes(year)) s += 0.25;
    return s;
  }

  async function findDetail(site, title, year) {
    const searchUrl = (search) => typeof search === "function" ? search(title) : search + encodeURIComponent(title);
    const seeds = [searchUrl(site.search), ...(site.altSearch ? [].concat(site.altSearch).map(searchUrl) : [])];
    for (const seed of [...new Set(seeds)]) {
      const r = await req(seed, { Referer: site.base });
      let best = null, bestScore = 0.55;
      for (const u of anchors(r.text, site.base)) {
        const s = score(u, title, year);
        if (s > bestScore) { best = u; bestScore = s; }
      }
      if (best) return best;
    }
    return null;
  }

  function episodeLink(html, base, season, episode) {
    const re = /(\d+)-sezon-(\d+)-(?:bolum|bölüm)/i;
    for (const u of anchors(html, base)) {
      const m = u.match(re);
      if (m && +m[1] === +season && +m[2] === +episode) return u;
    }
    return null;
  }

  function embeds(html, base) {
    const out = new Map();
    const re = /(?:src|data-src|data-url|data-video|data-file|file|iframe)\s*[=:]\s*["']([^"']+)["']/gi;
    let m;
    while ((m = re.exec(html))) {
      let u = m[1].replace(/\\\//g, "/");
      if (u.startsWith("//")) u = "https:" + u;
      else if (u.startsWith("/")) u = base + u;
      if (!/^https?:/i.test(u) || !EMBED.test(u)) continue;
      const q = (html.slice(Math.max(0, m.index - 120), m.index + 120).match(/(2160p|1080p|720p|480p|360p)/i) || [])[1];
      out.set(u, q ? q.toLowerCase() : "");
    }
    for (const m2 of html.matchAll(/https?:\/\/[^\s"'<>\\]+\.(?:m3u8|mp4)[^\s"'<>\\]*/gi)) out.set(m2[0], "");
    return [...out.entries()];
  }

  const EXTRACTORS = [
    [/sibnet\.ru\/v\/(\w+)/i, async (u) => {
      const r = await req(`https://video.sibnet.ru/shell.php?videoid=${u.match(/\/v\/(\w+)/)[1]}`);
      const f = r.text.match(/player\.src\s*\(\s*\[\s*\{[^}]*src\s*:\s*"([^"]+)"/);
      return f ? "https:" + f[1].replace(/^https?:/, "") : null;
    }],
    [/vidmoly\.(?:to|me)\/embed-([\w]+)\.html/i, async (u) => {
      const r = await req(u, { Referer: "https://vidmoly.to/" });
      const f = r.text.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/);
      return f ? f[1] : null;
    }],
    [/(?:dood|ds2play|d000d)[^/]*\/(?:e|d)\/([\w]+)/i, async (u) => {
      const id = u.match(/\/(?:e|d)\/([\w]+)/)[1];
      const r = await req(`https://doodstream.com/e/${id}`, { Referer: "https://doodstream.com/" });
      const f = r.text.match(/\/pass_md5\/[^"']+/);
      return f ? "https://doodstream.com" + f[0] : null;
    }],
    [/streamtape\.com\/(?:e|v)\/([\w]+)/i, async (u) => {
      const id = u.match(/\/(?:e|v)\/([\w]+)/)[1];
      const r = await req(`https://streamtape.com/e/${id}`);
      const f = r.text.match(/id=["']botlink["'][^>]*>([^<]+)</);
      return f ? "https:" + f[1].trim() : null;
    }],
    [/filemoon\.[a-z]+\/(?:e|d)\/([\w]+)/i, async (u) => {
      const r = await req(u);
      const f = r.text.match(/sources\s*:\s*\[\s*\{[^}]*file\s*:\s*["']([^"']+)["']/);
      return f ? f[1] : null;
    }],
    [/mp4upload\.com\/embed-([\w]+)/i, async (u) => {
      const r = await req(u, { Referer: "https://www.mp4upload.com/" });
      const f = r.text.match(/(?:src|file)\s*[:=]\s*["']([^"']+\.mp4[^"']*)["']/);
      return f ? f[1] : null;
    }],
    [/pixeldrain\.com\/u\/([\w]+)/i, async (u) => `https://pixeldrain.com/api/file/${u.match(/\/u\/([\w]+)/)[1]}?download`],
    [/(?:ok\.ru|mail\.ru)\/(?:videoembed|video)\/([\w]+)/i, async (u) => {
      const r = await req(u);
      const f = r.text.match(/["'](https?:[^"']+\.m3u8[^"']*)["']/) || r.text.match(/["'](https?:[^"']+\.mp4[^"']*)["']/);
      return f ? f[1] : null;
    }]
  ];

  async function resolve(url) {
    if (/\.(m3u8|mp4)(\?|$)/i.test(url)) return url;
    for (const [re, fn] of EXTRACTORS) {
      if (re.test(url)) {
        try { const out = await fn(url); if (out) return out; } catch {}
      }
    }
    return null;
  }

  async function getStreams(site, tmdbId, mediaType, season, episode) {
    try {
      mediaType = mediaType === "series" ? "tv" : mediaType;
      if (!site.types.includes(mediaType)) return [];
      const meta = await tmdb(tmdbId, mediaType);
      if (!meta) return [];
      const detail = await findDetail(site, meta.title, meta.year);
      if (!detail) return [];

      let page = detail;
      if (mediaType === "tv") {
        const d = await req(detail, { Referer: site.base });
        const ep = episodeLink(d.text, site.base, season, episode);
        if (!ep) return [];
        page = ep;
      }

      const html = page === detail
        ? (await req(page, { Referer: site.base })).text
        : (await req(page, { Referer: detail })).text;
      const found = embeds(html, site.base);
      const out = [];

      await Promise.all(found.map(async ([u, q]) => {
        const direct = await resolve(u);
        if (!direct) return;
        out.push({
          name: site.name,
          title: site.name + (q ? " - " + q : ""),
          url: direct,
          quality: q || "auto",
          type: /\.m3u8(?:[?#]|$)/i.test(direct) ? "hls" : "mp4",
          provider: site.name,
          language: site.lang,
          subtitles: [],
          headers: { Referer: site.base, "User-Agent": UA }
        });
      }));

      const rank = { "2160p": 0, "1080p": 1, "720p": 2, "480p": 3, "360p": 4, auto: 5 };
      return out.sort((a, b) => (rank[a.quality] ?? 5) - (rank[b.quality] ?? 5));
    } catch { return []; }
  }

  return { getStreams, norm };
})();

const SITE = {
  "name": "HDFilmCehennemi",
  "base": "https://www.hdfilmcehennemi2.biz",
  "lang": "tr",
  "types": [
    "movie"
  ],
  "search": "https://www.hdfilmcehennemi2.biz/?s="
};
async function getStreams(tmdbId, mediaType, season, episode) {
  return __core.getStreams(SITE, tmdbId, mediaType, season, episode);
}
module.exports = { getStreams };
