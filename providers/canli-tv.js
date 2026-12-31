// Canlı TV Provider
// Kaynak: iptv-org (https://github.com/iptv-org/iptv)
// Otomatik güncellenir: her gün 04:00 UTC

const PROVIDER = {
  name: 'Canlı TV',
  version: '1.0.0',
  lang: 'tr',
  types: ['tv'],
  categories: {
    ulusal: 'Ulusal Kanallar',
    haber: 'Haber Kanalları',
    spor: 'Spor Kanalları',
    muzik: 'Müzik Kanalları',
    cocuk: 'Çocuk Kanalları',
    belgesel: 'Belgesel Kanalları',
    sinema: 'Sinema Kanalları',
    dizi: 'Dizi Kanalları',
    eglence: 'Eğlence Kanalları',
    dini: 'Dini Kanallar'
  }
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

// Kanal listesini yükle (sources/channels.json'dan)
async function loadChannels() {
  try {
    const res = await fetch('https://raw.githubusercontent.com/SamulVanunu/vadi/master/sources/channels.json');
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// IPTV listesini çek (iptv-org)
async function fetchIptvList() {
  try {
    const res = await fetch('https://iptv-org.github.io/iptv/countries/tr.m3u');
    if (!res.ok) return [];
    const text = await res.text();
    return parseM3U(text);
  } catch {
    return [];
  }
}

// M3U parse
function parseM3U(text) {
  const channels = [];
  const lines = text.split('\n');
  let current = null;

  for (const line of lines) {
    if (line.startsWith('#EXTINF:')) {
      const nameMatch = line.match(/,(.+)$/);
      const logoMatch = line.match(/tvg-logo="([^"]*)"/);
      const groupMatch = line.match(/group-title="([^"]*)"/);
      current = {
        name: nameMatch ? nameMatch[1].trim() : '',
        logo: logoMatch ? logoMatch[1] : '',
        group: groupMatch ? groupMatch[1] : 'Genel'
      };
    } else if (line.startsWith('http') && current) {
      current.url = line.trim();
      channels.push(current);
      current = null;
    }
  }

  return channels;
}

// Kategori eşleştirme
function matchCategory(groupTitle) {
  const g = groupTitle.toLowerCase();
  if (g.includes('news') || g.includes('haber')) return 'haber';
  if (g.includes('sport') || g.includes('spor')) return 'spor';
  if (g.includes('music') || g.includes('müzik') || g.includes('muzik')) return 'muzik';
  if (g.includes('kids') || g.includes('çocuk') || g.includes('cocuk')) return 'cocuk';
  if (g.includes('movie') || g.includes('film') || g.includes('sinema')) return 'sinema';
  if (g.includes('documentary') || g.includes('belgesel')) return 'belgesel';
  if (g.includes('entertainment') || g.includes('eğlence')) return 'eglence';
  if (g.includes('trt') || g.includes('atv') || g.includes('show') || g.includes('star') ||
      g.includes('kanal d') || g.includes('fox') || g.includes('tv8')) return 'ulusal';
  return 'diger';
}

// Ana fonksiyon
async function getStreams(tmdbId, mediaType, season, episode) {
  if (mediaType !== 'tv') return [];

  const channels = await fetchIptvList();
  if (!channels.length) return [];

  return channels.map(ch => ({
    name: PROVIDER.name,
    title: ch.name,
    url: ch.url,
    quality: 'auto',
    type: 'hls',
    provider: PROVIDER.name,
    language: 'tr',
    category: matchCategory(ch.group),
    logo: ch.logo,
    subtitles: [],
    headers: {
      'User-Agent': UA,
      'Referer': ch.url.split('/').slice(0, 3).join('/'),
      'Origin': ch.url.split('/').slice(0, 3).join('/')
    }
  }));
}

module.exports = { getStreams };
