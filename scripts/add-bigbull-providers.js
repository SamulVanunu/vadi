'use strict';
const fs = require('fs');

const vadi = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
const bigbull = JSON.parse(fs.readFileSync('sources/bigbull-manifest.json', 'utf8'));

// BigBullApp'den seçilecek provider'lar (en popülerler)
const selected = [
  'dizipal', 'hdfilmcehennemi', 'filmmodu', 'dizilla', 'dizibox',
  'ddizibox', 'dizibal', 'setfilmizle', 'roketdizi', 'diziyou'
];

// Vadi'de zaten var mı kontrol et
const existingIds = vadi.scrapers.map(s => s.id);

let added = 0;
for (const id of selected) {
  const bb = bigbull.scrapers.find(s => s.id.toLowerCase().includes(id));
  if (bb && !existingIds.includes('bigbull-' + bb.id)) {
    // BigBullApp provider'ını vadi formatına çevir
    vadi.scrapers.push({
      id: 'bigbull-' + bb.id,
      name: bb.name + ' (BigBull)',
      description: bb.description + ' [BigBullApp kaynağı]',
      version: bb.version,
      author: 'bigbull (via SamulVanunu)',
      supportedTypes: bb.supportedTypes,
      filename: bb.filename,
      enabled: true,
      hasSettings: false,
      formats: bb.formats,
      logo: bb.logo,
      contentLanguage: bb.contentLanguage
    });
    added++;
    console.log('✓ Eklendi:', bb.name);
  }
}

fs.writeFileSync('manifest.json', JSON.stringify(vadi, null, 2));
console.log(`\nToplam ${added} BigBullApp provider eklendi`);
console.log('Yeni toplam:', vadi.scrapers.length, 'provider');
