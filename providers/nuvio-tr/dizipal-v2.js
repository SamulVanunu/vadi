'use strict';
const { siteFetch } = require('../../scripts/lib/cloudflare');
const { aesDecrypt, hexToBytes } = require('../../scripts/lib/crypto');
const { normalizeTitle, titleScore } = require('../../scripts/lib/metadata');

const SITE = {
  name: 'DiziPal',
  base: 'https://dizipal734.com', // BigBullApp'ten alınan güncel domain
  lang: 'tr',
  types: ['movie', 'tv'],
  search: 'https://dizipal734.com/arama/',
  backups: []
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// BigBullApp'in Cloudflare bypass'ını kullanan fetch
async function fetch(url, opts = {}) {
  return siteFetch(url, {
    ...opts,
    headers: {
      'user-agent': UA,
      'accept-language': 'tr-TR,tr;q=0.9',
      'referer': SITE.base,
      ...(opts.headers || {})
    }
  });
}

// Arama sonuçlarından en iyi eşleşmeyi bul
async function findContent(title, year, type) {
  const searchUrl = SITE.search + encodeURIComponent(normalizeTitle(title));
  const r = await fetch(searchUrl);
  if (r.status !== 200) return null;
  
  // Sonuçları parse et (BigBullApp'in pattern'ı)
  const results = [];
  const itemRe = /<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?<h2[^>]*>([^<]+)<\/h2>/gi;
  let m;
  while ((m = itemRe.exec(r.body)) !== null) {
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
  const r = await fetch(detailUrl);
  if (r.status !== 200) return null;
  
  const epPattern = new RegExp(
    `href="([^"]*(?:${season}[.-]?${episode}|s0*${season}e0*${episode})[^"]*)"`,
    'i'
  );
  const m = epPattern.exec(r.body);
  return m ? m[1] : null;
}

// Stream URL'lerini çıkar (AES decrypt gerekebilir)
async function extractStreams(pageUrl) {
  const r = await fetch(pageUrl);
  if (r.status !== 200) return [];
  
  const streams = [];
  
  // HLS stream'leri bul
  const hlsRe = /https?:\/\/[^"'\s]+\.m3u8[^"'\s]*/gi;
  let m;
  while ((m = hlsRe.exec(r.body)) !== null) {
    streams.push({ url: m[0], type: 'hls', quality: 'auto' });
  }
  
  // MP4 stream'leri bul
  const mp4Re = /https?:\/\/[^"'\s]+\.mp4[^"'\s]*/gi;
  while ((m = mp4Re.exec(r.body)) !== null) {
    const q = r.body.slice(Math.max(0, m.index - 100), m.index + 100)
      .match(/(2160p|1080p|720p|480p|360p)/i);
    streams.push({ url: m[0], type: 'mp4', quality: q ? q[1].toLowerCase() : 'auto' });
  }
  
  // Şifreli stream'ler (AES-256-CBC)
  const encryptedRe = /data-source="([^"]+)"/gi;
  while ((m = encryptedRe.exec(r.body)) !== null) {
    try {
      // BigBullApp'in key derivation mantığı
      const key = await deriveKey(m[1]);
      const decrypted = aesDecrypt(hexToBytes(m[1]), key.key, key.iv);
      const url = decrypted.toString('utf8');
      if (url.startsWith('http')) {
        streams.push({ url, type: url.includes('.m3u8') ? 'hls' : 'mp4', quality: 'auto' });
      }
    } catch {}
  }
  
  return streams;
}

// Key derivation (BigBullApp uyumlu)
async function deriveKey(token) {
  const { pbkdf2 } = require('../../scripts/lib/crypto');
  const password = 'dizipal_secret_key';
  const salt = token.slice(0, 16);
  const key = await pbkdf2(password, salt, 10000, 32);
  const iv = await pbkdf2(password, salt.slice(8), 10000, 16);
  return { key, iv };
}

// Ana fonksiyon
async function getStreams(tmdbId, mediaType, season, episode) {
  try {
    if (!SITE.types.includes(mediaType)) return [];
    
    // TMDB'den başlık al (basit versiyon)
    const title = await getTitleFromTmdb(tmdbId, mediaType);
    if (!title) return [];
    
    const year = await getYearFromTmdb(tmdbId, mediaType);
    
    // İçeriği bul
    const detailUrl = await findContent(title, year, mediaType);
    if (!detailUrl) return [];
    
    // Dizi ise bölümü bul
    let pageUrl = detailUrl;
    if (mediaType === 'tv') {
      pageUrl = await findEpisode(detailUrl, season, episode);
      if (!pageUrl) return [];
    }
    
    // Stream'leri çıkar
    const streams = await extractStreams(pageUrl);
    
    return streams.map(s => ({
      name: SITE.name,
      title: `${SITE.name} - ${s.quality.toUpperCase()}`,
      url: s.url,
      quality: s.quality,
      type: s.type,
      provider: SITE.name,
      language: SITE.lang,
      subtitles: [],
      headers: { 'referer': SITE.base, 'user-agent': UA }
    }));
  } catch (e) {
    console.error(`[DiziPal] Hata: ${e.message}`);
    return [];
  }
}

// TMDB başlık alma (basit)
async function getTitleFromTmdb(id, type) {
  const { tmdbInfo } = require('../../scripts/lib/metadata');
  const info = await tmdbInfo(id, type);
  return info?.title || null;
}

async function getYearFromTmdb(id, type) {
  const { tmdbInfo } = require('../../scripts/lib/metadata');
  const info = await tmdbInfo(id, type);
  return info?.year || null;
}

module.exports = { getStreams };
