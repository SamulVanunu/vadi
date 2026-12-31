#!/bin/bash

echo "=== BigBullApp Domain Testi ==="
echo ""

# Geçici klasör oluştur
mkdir -p /tmp/bigbull-test
cd /tmp/bigbull-test

# Her provider'ın JS dosyasını indir ve base URL'sini test et
node -e "
const fs = require('fs');
const https = require('https');
const m = JSON.parse(fs.readFileSync('/home/samuel/Belgeler/vadi/vadi/sources/bigbull-manifest.json', 'utf8'));

async function testProvider(provider) {
  return new Promise((resolve) => {
    const url = provider.filename;
    https.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        const baseMatch = data.match(/\"base\":\s*\"([^\"]+)\"/);
        if (baseMatch) {
          const base = baseMatch[1];
          https.get(base + '/robots.txt', (r) => {
            resolve({ id: provider.id, name: provider.name, base, status: r.statusCode });
          }).on('error', () => resolve({ id: provider.id, name: provider.name, base, status: 0 }));
        } else {
          resolve({ id: provider.id, name: provider.name, base: 'N/A', status: -1 });
        }
      });
    }).on('error', () => resolve({ id: provider.id, name: provider.name, base: 'N/A', status: -1 }));
  });
}

(async () => {
  const results = [];
  for (const p of m.scrapers.slice(0, 20)) { // İlk 20 provider (test için)
    const r = await testProvider(p);
    results.push(r);
    console.log(\`\${r.name.padEnd(25)} \${r.base.padEnd(40)} → \${r.status}\`);
  }
  
  fs.writeFileSync('/tmp/bigbull-test/results.json', JSON.stringify(results, null, 2));
  console.log('\n✓ Sonuçlar kaydedildi: /tmp/bigbull-test/results.json');
})();
"
