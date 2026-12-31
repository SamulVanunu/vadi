'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

// BigBullApp provider'larını kontrol et
const bigbullProviders = MANIFEST.scrapers.filter(s => s.id.startsWith('bigbull-'));

console.log(`[BİLGİ] ${bigbullProviders.length} BigBullApp provider kontrol edilecek\n`);

bigbullProviders.forEach(p => {
  console.log(`[KONTROL] ${p.name}`);
  console.log(`  Kaynak: ${p.filename}`);
  console.log(`  Durum: ${p.enabled ? '✓ Aktif' : '✗ Kapalı'}`);
});

console.log('\n[BİTTİ] BigBullApp provider kontrolü tamamlandı');
