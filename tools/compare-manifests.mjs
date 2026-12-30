import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const clean=s=>typeof s==='string'?s.trim().toLowerCase():'';
export function compare(snapshot, inventory, manifest){
  if(!Array.isArray(snapshot?.repositories)||!Array.isArray(manifest?.scrapers))throw Error('Invalid inventory');
  const known=new Set([...Object.values(inventory.mainAdapterIds).flat(),...manifest.scrapers.map(s=>s.id.replace(/^nuvio-tr-/,''))].map(clean));
  const seenRepos=new Set(), rows=[], unmatched=new Map();
  for(const repo of snapshot.repositories){
    if(!repo.repo||seenRepos.has(repo.repo)||!Array.isArray(repo.entries)||repo.count!==repo.entries.length)throw Error('Invalid repository: '+repo.repo);
    seenRepos.add(repo.repo);
    const seen=new Set(), stats={repo:repo.repo,version:repo.version,license:repo.license,total:0,matched:0,unmatched:0,opaque:0,filesPresent:0,filesMissing:0,filesUnchecked:0,duplicateIds:0};
    for(const e of repo.entries){
      const id=clean(e.id);
      if(!/^[a-z0-9][a-z0-9._-]{0,127}$/.test(id))throw Error('Invalid id');
      if(seen.has(id)){stats.duplicateIds++;continue;}
      seen.add(id);stats.total++;
      if(e.exists===true)stats.filesPresent++;else if(e.exists===false)stats.filesMissing++;else stats.filesUnchecked++;
      if(known.has(id))stats.matched++;
      else if(repo.repo==='izlelan.com'||id.startsWith('nuvio-tr-hd'))stats.opaque++;
      else{
        stats.unmatched++;
        if(!unmatched.has(id))unmatched.set(id,[]);
        unmatched.get(id).push(repo.repo);
      }
    }
    rows.push(stats);
  }
  const total=rows.reduce((acc,r)=>acc+r.total,0);
  return {total,knownIds:known.size,repositories:rows,unmatchedIds:[...unmatched].map(([id,repositories])=>({id,repositories})).sort((a,b)=>a.id.localeCompare(b.id)),note:'Exact ID comparison only; unmatched IDs are not evidence of independent sources or permission. No external code is executed or downloaded.'};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const snapshot=read(process.argv[2]||path.join(root,'sources/external-manifests-2026-12-30.json'));
  console.log(JSON.stringify(compare(snapshot,read(path.join(root,'tests/provider-inventory.json')),read(path.join(root,'manifest.json'))),null,2));
}
