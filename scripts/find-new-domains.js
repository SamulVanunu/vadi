'use strict';
const fs = require('fs');
const path = require('path');
const { request } = require('./lib/net');
const { tryOrigin, countDeclarations } = require('./lib/origins');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT,'manifest.json'),'utf8'));
const HEALTH = '/robots.txt';
const TLDS = ['com','net','org','xyz','top','cloud','online','site','app','tv','me','io','info','biz','live','vip','pro','cc','co'];

function getBaseOrigin(file) {
  const txt = fs.readFileSync(file,'utf8');
  const re = /(?:['"]base['"]\s*:\s*['"]|BASE_URL\s*[=:]\s*['"])(https:\/\/[a-z0-9.-]+)\/?['"]/i;
  const m = re.exec(txt);
  if (!m) return { txt, from: null };
  const from = tryOrigin(m[1]);
  return { txt, from };
}

function getSearchUrl(file) {
  const txt = fs.readFileSync(file,'utf8');
  const re = /['"]search['"]\s*:\s*['"](https:\/\/[a-z0-9.-]+\/?\?s=)['"]/i;
  const m = re.exec(txt);
  return m ? m[1] : null;
}

function brandOf(id, txt) {
  const name = /"name"\s*:\s*"([^"]+)"/.exec(txt);
  const slug = id.replace(/^nuvio-tr-/,'');
  return (name ? name[1] : slug).toLowerCase().replace(/[^a-z0-9]/g,'');
}

async function candidatesFromCrtsh(brand) {
  try {
    const r = await request(`https://crt.sh/?q=%25${brand}%25&output=json`, {timeoutMs:8000});
    const arr = JSON.parse(r.body||'[]'); const set = new Set();
    for (const d of arr) for (const n of (d.name_value||'').split('\n')) {
      const h = n.replace(/^\*\./,'').trim();
      if (h.includes('.') && h.toLowerCase().replace(/[^a-z0-9]/g,'').includes(brand)) set.add('https://'+h);
    }
    return [...set];
  } catch (e) { return []; }
}
function tldSweep(brand) { return TLDS.map(t=>`https://${brand}.${t}`); }

async function classify(fromOrigin, health) {
  try {
    const r = await request(fromOrigin + health, {timeoutMs: 3000});
    if (r.status===200) return { kind:'live-200', action:'none' };
    if ([301,302,307,308].includes(r.status) && r.location) {
      const t = tryOrigin(new URL(r.location, fromOrigin).origin);
      if (t) return { kind:'redirect', target:t, action:'migrate' };
    }
    if ([404,410].includes(r.status)) return { kind:'gone', action:'migrate' };
    if (r.status===0 || /timeout|ENOTFOUND|ECONN|EAI_AGAIN/.test(r.err||'')) return { kind:'dead', action:'rewrite' };
    return { kind:'blocked', status:r.status, action:'rewrite' };
  } catch (e) {
    return { kind:'error', action:'rewrite', err:e.message };
  }
}

async function quickVerify(candidate, brand) {
  try {
    const o = tryOrigin(candidate); if (!o) return null;
    const h = await request(o + HEALTH, {timeoutMs: 2000});
    if (!h || h.status !== 200) return null;
    const root = await request(o + '/', {timeoutMs: 2000});
    if (!root || root.status !== 200) return null;
    const hay = root.body.slice(0, 5000).toLowerCase();
    if (hay.includes(brand)) {
      return { to:o, evidence:o + '/' };
    }
    return null;
  } catch (e) {
    return null;
  }
}

// Timeout wrapper
function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); })
  ]).finally(() => clearTimeout(timer));
}

(async () => {
  const only = process.argv.includes('--provider') ?
    process.argv[process.argv.indexOf('--provider')+1] : null;
  const out = [];

  const providers = MANIFEST.scrapers.filter(s=>s.id.startsWith('nuvio-tr-') && s.enabled===false);
  console.log(`[BİLGİ] ${providers.length} provider taranacak\n`);

  for (const p of providers) {
    if (only && p.id!==only) continue;
    const file = path.join(ROOT, p.filename);
    if (!fs.existsSync(file)) {
      console.log(`${p.id.padEnd(28)} SKIP (dosya yok)`);
      continue;
    }
    
    try {
      console.log(`[İŞLENİYOR] ${p.id}...`);
      
      // Her provider için 60 saniye timeout
      const result = await withTimeout((async () => {
        const { txt, from } = getBaseOrigin(file);
        const brand = brandOf(p.id, txt);
        const searchUrl = getSearchUrl(file);
        
        if (!from) { 
          console.log(`${p.id.padEnd(28)} SKIP (base origin bulunamadı)`); 
          return null;
        }

        console.log(`  brand=${brand}, base=${from}`);
        const cls = await classify(from, HEALTH);
        console.log(`  classify: ${cls.kind} → ${cls.action}`);
        
        let pool = [...tldSweep(brand), ...await candidatesFromCrtsh(brand)];
        if (cls.kind==='redirect') pool.unshift(cls.target);
        pool = [...new Set(pool)].filter(c=>tryOrigin(c) && tryOrigin(c)!==from);
        console.log(`  ${pool.length} aday`);

        const good = [];
        const batchSize = 10;
        for (let i = 0; i < Math.min(pool.length, 20); i += batchSize) {
          const batch = pool.slice(i, i + batchSize);
          const results = await Promise.all(batch.map(c => quickVerify(c, brand)));
          for (const v of results) {
            if (v) {
              good.push(v);
              console.log(`  ✓ ${v.to}`);
              if (good.length >= 2) break;
            }
          }
          if (good.length >= 2) break;
        }

        const count = countDeclarations(txt, from);
        return { id:p.id, file:p.filename, from, brand, action:cls.action,
                 oldStatus:cls.kind, candidates: good, declarations: count, searchUrl };
      })(), 60000);

      if (result) {
        out.push(result);
        console.log(`${result.id.padEnd(28)} old=${result.oldStatus.padEnd(9)} act=${result.action.padEnd(7)} count=${result.declarations}  aday=${result.candidates.map(g=>g.to).join(', ')||'—'}\n`);
      }
    } catch (e) {
      console.error(`${p.id.padEnd(28)} HATA: ${e.message}\n`);
    }
  }

  const mig = [], rw = [];
  for (const e of out) {
    if (!e.candidates.length) continue;
    const to = e.candidates[0].to;
    if (e.action === 'migrate') {
      mig.push({ id:`${e.id}-${new URL(to).hostname.replace(/\W+/g,'-')}`,
        from:e.from, to, healthPath:HEALTH,
        files:[{ path:e.file, count:Math.max(e.declarations,1) }],
        approved:false, identityVerified:true, evidence:e.candidates[0].evidence });
    } else if (e.action === 'rewrite') {
      rw.push({ id:e.id, file:e.file, from:e.from, to, searchUrl:e.searchUrl });
    }
  }
  fs.writeFileSync(path.join(ROOT,'sources/domain-migrations.candidates.json'),
    JSON.stringify({schema:1, migrations:mig, _rewriteNeeded:rw}, null, 2));
  console.log(`\n[BİTTİ] [migrate] ${mig.length}  [rewrite] ${rw.length}`);
  process.exit(0);
})();
