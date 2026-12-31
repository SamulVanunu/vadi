'use strict';
const fs=require('fs'), path=require('path');
const { origin } = require('./lib/origins');
const cand = JSON.parse(fs.readFileSync(path.resolve(__dirname,'../sources/domain-migrations.candidates.json'),'utf8'));
const apply = process.argv.includes('--apply');
for (const r of (cand._rewriteNeeded||[])) {
  const file = path.resolve(__dirname,'..', r.file);
  let txt = fs.readFileSync(file,'utf8'); const before = txt;
  const from = r.from, to = origin(r.to);
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  txt = txt.replace(new RegExp(`((?:\\bBASE_URL\\b\\s*[=:]|\\bbase\\b\\s*:)\\s*['"])${esc(from)}(['"])`,'gi'), `$1${to}$2`);
  txt = txt.replace(new RegExp(`(["']search["']\\s*:\\s*['"])${esc(from)}`, 'gi'), `$1${to}`);
  txt = txt.replace(new RegExp(`(['"])${esc(from)}(\\/?)\\1`,'gi'), (m,q,slash)=>`${q}${to}${slash}${q}`);
  const changed = txt !== before;
  console.log(`${r.id.padEnd(28)} ${changed?'DEĞİŞTİ':'aynı'}  ${from} → ${to}`);
  if (changed && apply) { fs.writeFileSync(file+'.bak', before); fs.writeFileSync(file, txt); }
}
