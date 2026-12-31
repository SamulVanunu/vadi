'use strict';
const fs = require('fs');
const path = require('path');
const { request } = require('./lib/net');
const { tryOrigin, countDeclarations } = require('./lib/origins');
const { identityOk } = require('./lib/fingerprint');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT,'manifest.json'),'utf8'));
const HEALTH = '/robots.txt';
const TLDS = ['com','net','org','xyz','top','cloud','online','site','app','tv','me','io','info','biz','live','vip','pro'];

function originsInProvider(file) {
  const txt = fs.readFileSync(file,'utf8');
  const set = new Set();
  for (const m of txt.matchAll(/https:\/\/[a-z0-9.-]+/gi)) {
    const o = tryOrigin(m[0]); if (o) set.add(o);
  }
  return { txt, origins: [...set] };
}
function brandOf(id, txt) {
  const name = /"name"\s*:\s*"([^"]+)"/.exec(txt);
  const slug = id.replace(/^nuvio-tr-/,'');
  return (name ? name[1] : slug).toLowerCase().replace(/[^a-z0-9]/g,'');
}

async function candidatesFromCrtsh(brand) {
  try {
    const r = await request(`https://crt.sh/?q=%25${brand}%25&output=json`, {timeoutMs:12000});
    const arr = JSON.parse(r.body||'[]'); const set = new Set();
    for (const d of arr) for (const n of (d.name_value||'').split('\n')) {
      const h = n.replace(/^\*\./,'').trim();
      if (h.includes('.') && h.toLowerCase().replace(/[^a-z0-9]/g,'').includes(brand)) set.add('https://'+h);
    }
    return [...set];
  } catch { return []; }
}
function tldSweep(brand) { return TLDS.map(t=>`https://${brand}.${t}`); }

async function classify(fromOrigin, health) {
  const r = await request(fromOrigin + health).catch(e=>({status:0,err:e.message}));
  if (r.status===200) return { kind:'live-200', action:'none' };
  if ([301,302,307,308].includes(r.status) && r.location) {
    const t = tryOrigin(new URL(r.location, fromOrigin).origin);
    if (t) return { kind:'redirect', target:t, action:'migrate' };
  }
  if ([404,410].includes(r.status)) return { kind:'gone', action:'migrate' };
  if (r.status===0 || /timeout|ENOTFOUND|ECONN|EAI_AGAIN/.test(r.err||'')) return { kind:'dead', action:'rewrite' };
  return { kind:'blocked', status:r.status, action:'rewrite' };
}

async function verifyCandidate(candidate, brand, health) {
  const o = tryOrigin(candidate); if (!o) return null;
  const h = await request(o + health).catch(()=>null);
  if (!h || h.status !== 200) return null;
  const id = await identityOk(o, brand, health);
  if (!id.ok) return null;
  return { to:o, evidence:id.evidence };
}

(async () => {
  const only = process.argv.includes('--provider') ?
    process.argv[process.argv.indexOf('--provider')+1] : null;
  const out = [];

  for (const p of MANIFEST.scrapers.filter(s=>s.id.startsWith('nuvio-tr-') && s.enabled===false)) {
    if (only && p.id!==only) continue;
    const file = path.join(ROOT, p.filename);
    if (!fs.existsSync(file)) continue;
    const { txt, origins } = originsInProvider(file);
    const brand = brandOf(p.id, txt);
    const from = origins[0]; if (!from) continue;

    const cls = await classify(from, HEALTH);
    let pool = [...tldSweep(brand), ...await candidatesFromCrtsh(brand)];
    if (cls.kind==='redirect') pool.unshift(cls.target);
    pool = [...new Set(pool)].filter(c=>tryOrigin(c) && tryOrigin(c)!==from);

    const good = [];
    for (const c of pool.slice(0,40)) {
      const v = await verifyCandidate(c, brand, HEALTH);
      if (v) { good.push(v); if (good.length>=3) break; }
    }
    const count = countDeclarations(txt, from);
    out.push({ id:p.id, file:p.filename, from, brand, action:cls.action,
               oldStatus:cls.kind, candidates: good, declarations: count });
    console.log(`${p.id.padEnd(28)} old=${cls.kind.padEnd(9)} act=${cls.action.padEnd(7)} count=${count}  aday=${good.map(g=>g.to).join(', ')||'—'}`);
  }

  const mig = [], rw = [];
  for (const e of out) {
    if (!e.candidates.length) continue;
    const to = e.candidates[0].to;
    if (e.action === 'migrate') {
      mig.push({ id:`${e.id}-${new URL(to).hostname.replace(/\W+/g,'-')}`,
        from:e.from, to, healthPath:HEALTH,
        files:[{ path:e.file, count:e.declarations }],
        approved:false, identityVerified:true, evidence:e.candidates[0].evidence });
    } else if (e.action === 'rewrite') {
      rw.push({ id:e.id, file:e.file, from:e.from, to });
    }
  }
  fs.writeFileSync(path.join(ROOT,'sources/domain-migrations.candidates.json'),
    JSON.stringify({schema:1, migrations:mig, _rewriteNeeded:rw}, null, 2));
  console.log(`\n[migrate] ${mig.length}  [rewrite] ${rw.length}`);
})();
