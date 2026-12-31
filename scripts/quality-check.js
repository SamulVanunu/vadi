'use strict';
const fs = require('fs');
const path = require('path');
const { request } = require('./lib/net');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT,'manifest.json'),'utf8'));

async function checkProvider(p) {
  const file = path.join(ROOT, p.filename);
  if (!fs.existsSync(file)) return { id: p.id, status: 'missing' };
  
  const txt = fs.readFileSync(file,'utf8');
  const re = /(?:['"]base['"]\s*:\s*['"]|BASE_URL\s*[=:]\s*['"])(https:\/\/[a-z0-9.-]+)\/?['"]/i;
  const m = re.exec(txt);
  if (!m) return { id: p.id, status: 'no-base' };
  
  const base = m[1];
  try {
    const r = await request(base + '/robots.txt', {timeoutMs: 5000});
    if (r.status === 200) return { id: p.id, status: 'healthy', base };
    if (r.status === 404) return { id: p.id, status: 'no-robots', base };
    return { id: p.id, status: `http-${r.status}`, base };
  } catch (e) {
    return { id: p.id, status: 'error', base, err: e.message };
  }
}

(async () => {
  const providers = MANIFEST.scrapers.filter(s=>s.id.startsWith('nuvio-tr-'));
  const results = await Promise.all(providers.map(checkProvider));
  
  const healthy = results.filter(r=>r.status==='healthy').length;
  const broken = results.filter(r=>!['healthy','no-robots'].includes(r.status));
  
  console.log(`[KALİTE] ${healthy}/${results.length} sağlayıcı sağlıklı\n`);
  if (broken.length) {
    console.log('⚠ Sorunlu sağlayıcılar:');
    broken.forEach(r => console.log(`  - ${r.id}: ${r.status} (${r.base})`));
  }
  
  fs.writeFileSync('sources/quality-report.json', 
    JSON.stringify({
      timestamp: new Date().toISOString(),
      healthy,
      total: results.length,
      broken: broken.map(r=>({id:r.id, status:r.status, base:r.base}))
    }, null, 2));
  console.log(`\n✓ sources/quality-report.json kaydedildi`);
})();
