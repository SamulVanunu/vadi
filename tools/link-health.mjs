import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {refreshRepository,buildIndex} from './manifest-federation.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=async p=>JSON.parse(await fs.readFile(p,'utf8'));
const idPattern=/^[a-zA-Z0-9._:-]{1,128}$/;
export function classify(row){
  if(!row||row.exit!==0)return 'network-error';
  const status=Number(row.http);
  if(!Number.isInteger(status)||status<100||status>599)return 'unknown';
  if(status>=200&&status<300)return 'reachable';
  if(status>=300&&status<400)return 'redirect';
  if([401,403,451].includes(status))return 'restricted';
  if([404,410].includes(status))return 'missing';
  if(status===405)return 'head-unsupported';
  if([408,425,429].includes(status)||status>=500)return 'temporary-error';
  return 'unknown';
}
export function summarizeAudit(audit,observedAt,now=new Date()){
  const observed=new Date(observedAt);
  if(!Number.isFinite(observed.getTime())||observed>now)throw Error('Invalid observation date');
  if(!Array.isArray(audit?.results)||audit.results.length>10000)throw Error('Invalid audit rows');
  const groups=new Map(), unique=new Set(), statusCounts={};
  for(const row of audit.results){
    if(!idPattern.test(row.source)||!Number.isInteger(row.order)||row.order<0||row.order>100)throw Error('Invalid source record');
    if(typeof row.url!=='string'||!row.url.startsWith('https://'))throw Error('Invalid audit address');
    const key=row.source+':'+row.order;
    const list=groups.get(row.source)||new Map();
    if(list.has(row.order))throw Error('Duplicate source order: '+key);
    const state=classify(row);list.set(row.order,state);groups.set(row.source,list);
    unique.add(row.url);statusCounts[state]=(statusCounts[state]||0)+1;
  }
  const sources=[...groups].map(([id,list])=>{
    const primary=list.get(0)||'not-observed';
    const reachableBackups=[...list].filter(([order,status])=>order>0&&status==='reachable').length;
    return {id,primary,reachableBackups,observations:list.size,review:primary!=='reachable'};
  }).sort((a,b)=>a.id.localeCompare(b.id));
  return {observedAt:observed.toISOString(),stale:now-observed>86400000,records:audit.results.length,uniqueAddresses:unique.size,
    sourceCount:sources.length,statusCounts,reviewCount:sources.filter(x=>x.review).length,
    reviewWithHistoricalBackup:sources.filter(x=>x.review&&x.reachableBackups>0).length,sources,
    note:'Historical HEAD observations dated by report filename (exact time unavailable); HTTP reachability is not playback, independent backup or permission. No URL or source configuration is changed.'};
}
export async function refreshSnapshots(registry,baseline,cache,fetcher=fetch,now=new Date()){
  const base=new Map(baseline.repositories.map(r=>[r.repo,r]));
  const cached=new Map((cache?.repositories||[]).map(r=>[r.repo,r]));
  return {schema:1,checkedAt:now.toISOString(),repositories:await Promise.all(registry.repositories.map(async c=>{
    const old=cached.get(c.repo)||base.get(c.repo);
    if(!old)throw Error('Missing initial snapshot: '+c.id);
    const next=await refreshRepository(c,old,fetcher);
    const {refreshError,...safe}=next;
    return {...safe,lastGoodAt:next.refreshStatus==='fresh'?now.toISOString():(old.lastGoodAt||null)};
  }))};
}
async function atomicWrite(file,value){
  await fs.mkdir(path.dirname(file),{recursive:true});
  const tmp=file+'.'+randomUUID()+'.tmp';
  try{await fs.writeFile(tmp,JSON.stringify(value,null,2)+'\n',{flag:'wx'});await fs.rename(tmp,file)}
  finally{await fs.rm(tmp,{force:true}).catch(()=>{})}
}
export async function main(args=process.argv.slice(2)){
  const arg=(name,def)=>{const i=args.indexOf(name);if(i<0)return def;if(!args[i+1]||args[i+1].startsWith('--'))throw Error('Missing '+name);return path.resolve(args[i+1]);};
  const cachePath=arg('--cache',path.join(root,'.vadi-cache','manifest-health.json'));
  const output=arg('--output',null);
  const registry=await read(path.join(root,'sources/external-repositories.json'));
  const baseline=await read(path.join(root,'sources/external-manifests-2026-12-30.json'));
  const inventory=await read(path.join(root,'tests/provider-inventory.json'));
  const manifest=await read(path.join(root,'manifest.json'));
  const audit=await read(path.join(root,'tests/http-audit-all-2026-12-30.json'));
  let cache=null;
  try{const loaded=await read(cachePath);if(loaded.schema!==1)throw Error('Unsupported cache');buildIndex(registry,loaded,inventory,manifest);cache=loaded}
  catch(e){if(e.code!=='ENOENT')console.warn('Ignoring invalid metadata cache; using baseline');}
  if(args.includes('--refresh')){
    cache=await refreshSnapshots(registry,baseline,cache);
    buildIndex(registry,cache,inventory,manifest);
    await atomicWrite(cachePath,cache);
  }
  const current=cache||baseline;
  const index=buildIndex(registry,current,inventory,manifest);
  const report={schema:1,generatedAt:new Date().toISOString(),linkAudit:summarizeAudit(audit,'2026-12-30T00:00:00Z'),
    metadata:{checkedAt:cache?.checkedAt||null,sourceCount:index.sourceCount,entryCount:index.entryCount,
      repositories:index.repositories.map(r=>({...r,lastGoodAt:current.repositories.find(s=>registry.repositories.find(c=>c.id===r.id)?.repo===s.repo)?.lastGoodAt||null}))},
    note:'Only manifest metadata may be refreshed. No provider code, media, source URL replacement or playback is requested.'};
  if(output)await atomicWrite(output,report);else console.log(JSON.stringify(report,null,2));
  return report;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(e.message);process.exitCode=1});
