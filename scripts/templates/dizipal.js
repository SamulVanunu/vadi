// DiziPal Provider (BigBullApp mantığı ile)
// Site: https://dizipal734.com (güncel domain)

const DIZIPAL = {
  name: 'DiziPal',
  base: 'https://dizipal734.com',
  search: '/arama/',
  lang: 'tr',
  types: ['movie', 'tv']
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// Türkçe karakter normalizasyonu
function norm(s) {
  return String(s || '')
    .replace(/[ıİ]/g, 'i').replace(/[şŞ]/g, 's').replace(/[ğĞ]/g, 'g')
    .replace(/[üÜ]/g, 'u').replace(/[öÖ]/g, 'o').replace(/[çÇ]/g, 'c')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Başlık eşleştirme skoru (0-1)
function titleScore(url, title, year) {
  const slug = url.split(/[?#]/)[0].split('/').filter(Boolean).pop() || '';
  const normSlug = norm(slug);
  const words = norm(title).split(' ').filter(w => w.length > 1);
  if (!words.length) return 0;
  let hits = 0;
  for (const w of words) if (normSlug.includes(w)) hits++;
  let score = hits / words.length;
  if (year && normSlug.includes(year)) score += 0.25;
  return Math.min(score, 1);
}

// TMDB'den başlık al (Nuvio'nun TMDB entegrasyonu)
async function getTmdbInfo(tmdbId, type) {
  const kind = type === 'movie' ? 'movie' : 'tv';
  const url = `https://api.themoviedb.org/3/${kind}/${tmdbId}?language=tr-TR&api_key=${typeof TMDB_API_KEY !== 'undefined' ? TMDB_API_KEY : ''}`;
  try {
    const r = await fetch(url);
    const data = await r.json();
    return {
      title: data.title || data.name,
      year: (data.release_date || data.first_air_date || '').slice(0, 4)
    };
  } catch {
    return null;
  }
}

// Arama yap ve en iyi eşleşmeyi bul
async function findContent(title, year) {
  const searchUrl = DIZIPAL.base + DIZIPAL.search + encodeURIComponent(norm(title));
  const r = await siteFetch(searchUrl, { headers: { 'User-Agent': UA, 'Referer': DIZIPAL.base } });
  if (r.status !== 200) return null;

  const results = [];
  const itemRe = /<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?<h2[^>]*>([^<]+)<\/h2>/gi;
  let m;
  while ((m = itemRe.exec(r.text)) !== null) {
    const url = m[1];
    const itemTitle = m[2].trim();
    const score = titleScore(url, itemTitle, year);
    if (score > 0.5) results.push({ url, title: itemTitle, score });
  }

  results.sort((a, b) => b.score - a.score);
  return results[0]?.url || null;
}

// Dizi bölüm sayfasını bul
async function findEpisode(detailUrl, season, episode) {
  const r = await siteFetch(detailUrl, { headers: { 'User-Agent': UA, 'Referer': DIZIPAL.base } });
  if (r.status !== 200) return null;

  const epPattern = new RegExp(`href="([^"]*(?:${season}[.-]?${episode}|s0*${season}e0*${episode})[^"]*)"`, 'i');
  const m = epPattern.exec(r.text);
  return m ? m[1] : null;
}

// Stream URL'lerini çıkar
async function extractStreams(pageUrl) {
  const r = await siteFetch(pageUrl, { headers: { 'User-Agent': UA, 'Referer': DIZIPAL.base } });
  if (r.status !== 200) return [];

  const streams = [];

  // HLS stream'leri bul
  const hlsRe = /https?:\/\/[^"'\s]+\.m3u8[^"'\s]*/gi;
  let m;
  while ((m = hlsRe.exec(r.text)) !== null) {
    streams.push({ url: m[0], type: 'hls', quality: 'auto' });
  }

  // MP4 stream'leri bul
  const mp4Re = /https?:\/\/[^"'\s]+\.mp4[^"'\s]*/gi;
  while ((m = mp4Re.exec(r.text)) !== null) {
    const q = r.text.slice(Math.max(0, m.index - 100), m.index + 100).match(/(2160p|1080p|720p|480p|360p)/i);
    streams.push({ url: m[0], type: 'mp4', quality: q ? q[1].toLowerCase() : 'auto' });
  }

  // Şifreli stream'ler (data-source attribute)
  const encryptedRe = /data-source="([^"]+)"/gi;
  while ((m = encryptedRe.exec(r.text)) !== null) {
    try {
      const token = m[1];
      const password = 'dizipal_secret_key';
      const salt = Array.from(token.slice(0, 16)).map(c => c.charCodeAt(0));
      const key = PBKDF2.pbkdf2(Array.from(password).map(c => c.charCodeAt(0)), salt, 10000, 32);
      const iv = PBKDF2.pbkdf2(Array.from(password).map(c => c.charCodeAt(0)), salt.slice(8), 10000, 16);
      const keyHex = PBKDF2.bytesToHex(key);
      const ivHex = PBKDF2.bytesToHex(iv);
      const decrypted = AES.decryptCbc(keyHex, ivHex, token);
      if (decrypted.startsWith('http')) {
        streams.push({ url: decrypted, type: decrypted.includes('.m3u8') ? 'hls' : 'mp4', quality: 'auto' });
      }
    } catch {}
  }

  return streams;
}

// Ana fonksiyon (Nuvio tarafından çağrılır)
async function getStreams(tmdbId, mediaType, season, episode) {
  try {
    if (!DIZIPAL.types.includes(mediaType)) return [];

    const info = await getTmdbInfo(tmdbId, mediaType);
    if (!info) return [];

    const detailUrl = await findContent(info.title, info.year);
    if (!detailUrl) return [];

    let pageUrl = detailUrl;
    if (mediaType === 'tv') {
      pageUrl = await findEpisode(detailUrl, season, episode);
      if (!pageUrl) return [];
    }

    const streams = await extractStreams(pageUrl);

    return streams.map(s => ({
      name: DIZIPAL.name,
      title: `${DIZIPAL.name} - ${s.quality.toUpperCase()}`,
      url: s.url,
      quality: s.quality,
      type: s.type,
      provider: DIZIPAL.name,
      language: DIZIPAL.lang,
      subtitles: [],
      headers: { 'Referer': DIZIPAL.base, 'User-Agent': UA }
    }));
  } catch (e) {
    console.error(`[DiziPal] Hata: ${e.message}`);
    return [];
  }
}

module.exports = { getStreams };
