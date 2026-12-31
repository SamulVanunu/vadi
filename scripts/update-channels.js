'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');

const ROOT = path.resolve(__dirname, '..');
const CHANNELS_FILE = path.join(ROOT, 'sources', 'channels.json');
const IPTV_URL = 'https://iptv-org.github.io/iptv/countries/tr.m3u';

function fetch(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'user-agent': 'Vadi/1.0' } }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    }).on('error', reject);
  });
}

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

(async () => {
  console.log('[GÜNCELLEME] IPTV listesi çekiliyor...');
  const res = await fetch(IPTV_URL);
  if (res.status !== 200) {
    console.error(`✗ Hata: HTTP ${res.status}`);
    process.exit(1);
  }

  const channels = parseM3U(res.body);
  console.log(`✓ ${channels.length} kanal bulundu`);

  // Kategorilere ayır
  const categories = {};
  for (const ch of channels) {
    const g = ch.group.toLowerCase();
    let cat = 'diger';
    if (g.includes('news') || g.includes('haber')) cat = 'haber';
    else if (g.includes('sport') || g.includes('spor')) cat = 'spor';
    else if (g.includes('music') || g.includes('müzik')) cat = 'muzik';
    else if (g.includes('kids') || g.includes('çocuk')) cat = 'cocuk';
    else if (g.includes('movie') || g.includes('film')) cat = 'sinema';
    else if (g.includes('documentary') || g.includes('belgesel')) cat = 'belgesel';
    else if (g.includes('entertainment') || g.includes('eğlence')) cat = 'eglence';
    else if (/trt|atv|show|star|kanal d|fox|tv8|beyaz/i.test(g)) cat = 'ulusal';
    else if (g.includes('dini') || g.includes('religious')) cat = 'dini';

    if (!categories[cat]) categories[cat] = [];
    categories[cat].push({ name: ch.name, url: ch.url, logo: ch.logo, group: ch.group });
  }

  // Kaydet
  const data = {
    lastUpdated: new Date().toISOString(),
    source: IPTV_URL,
    totalChannels: channels.length,
    categories
  };

  fs.writeFileSync(CHANNELS_FILE, JSON.stringify(data, null, 2));
  console.log(`✓ ${CHANNELS_FILE} güncellendi`);
  console.log(`  Kategoriler: ${Object.keys(categories).join(', ')}`);
})();
