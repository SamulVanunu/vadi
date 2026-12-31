'use strict';
const { request } = require('./net');

const TMDB_BASE = 'https://api.themoviedb.org/3';
const WIKIDATA_SPARQL = 'https://query.wikidata.org/sparql';

// IMDb ID'den TMDB ID'ye (Wikidata üzerinden)
async function imdbToTmdb(imdbId, type = 'movie') {
  const prop = type === 'movie' ? 'P345' : 'P345';
  const query = `
    SELECT ?tmdb WHERE {
      ?item wdt:${prop} "${imdbId}" .
      OPTIONAL { ?item wdt:P4947 ?tmdb . }
    } LIMIT 1
  `;
  try {
    const r = await request(`${WIKIDATA_SPARQL}?format=json&query=${encodeURIComponent(query)}`, {
      headers: { 'user-agent': 'VadiNuvioMetadata/1.0' }
    });
    const data = JSON.parse(r.body);
    const bindings = data.results?.bindings || [];
    return bindings[0]?.tmdb?.value || null;
  } catch {
    return null;
  }
}

// TMDB ID'den başlık ve yıl al
async function tmdbInfo(tmdbId, type = 'movie', apiKey = null) {
  const endpoint = `${TMDB_BASE}/${type}/${tmdbId}?language=tr-TR`;
  const headers = apiKey ? { 'authorization': `Bearer ${apiKey}` } : {};
  const url = apiKey ? `${endpoint}&api_key=${apiKey}` : endpoint;
  
  try {
    const r = await request(url, { headers });
    if (r.status !== 200) return null;
    const data = JSON.parse(r.body);
    return {
      title: data.title || data.name,
      year: (data.release_date || data.first_air_date || '').slice(0, 4),
      imdb: data.imdb_id,
      overview: data.overview
    };
  } catch {
    return null;
  }
}

// Başlık normalizasyonu (Türkçe karakterler)
function normalizeTitle(title) {
  const trMap = { 'ı': 'i', 'İ': 'i', 'ş': 's', 'Ş': 's', 'ğ': 'g', 'Ğ': 'g', 
                  'ü': 'u', 'Ü': 'u', 'ö': 'o', 'Ö': 'o', 'ç': 'c', 'Ç': 'c' };
  return String(title || '')
    .replace(/[ıİşŞğĞüÜöÖçÇ]/g, c => trMap[c] || c)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Başlık eşleştirme skoru (0-1 arası)
function titleScore(url, title, year) {
  const slug = url.split(/[?#]/)[0].split('/').filter(Boolean).pop() || '';
  const normSlug = normalizeTitle(slug);
  const normTitle = normalizeTitle(title);
  const words = normTitle.split(' ').filter(w => w.length > 1);
  if (!words.length) return 0;
  
  let hits = 0;
  for (const w of words) if (normSlug.includes(w)) hits++;
  let score = hits / words.length;
  if (year && normSlug.includes(year)) score += 0.25;
  return Math.min(score, 1);
}

module.exports = { imdbToTmdb, tmdbInfo, normalizeTitle, titleScore };
