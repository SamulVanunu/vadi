import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=async p=>JSON.parse(await fs.readFile(p,'utf8'));
const idPattern=/^[a-z0-9][a-z0-9._-]{0,127}$/;
const clean=s=>typeof s==='string'?s.trim().toLowerCase():'';
const types={movie:'movie',tv:'tv',series:'tv',anime:'anime'};
const formats={m3u8:'hls',hls:'hls',mp4:'mp4',mkv:'mkv',webm:'webm',dash:'dash',mpd:'dash'};
const unique=arr=>[...new Set(arr)].sort();
function ownMap(values,map){return unique((Array.isArray(values)?values:[]).map(clean).filter(x=>Object.hasOwn(map,x)).map(x=>map[x]));}
export function normalizeEntries(raw){
  if(!Array.isArray(raw)||raw.length>2000)throw Error('Invalid scraper list');
  const seen=new Set();
  return raw.map(e=>{
    const id=clean(e?.id);
    if(!idPattern.test(id)||seen.has(id))throw Error('Invalid or duplicate scraper ID: '+id);
    seen.add(id);
    return {id,name:typeof e.name==='string'?e.name.slice(0,200):id,types:ownMap(e.supportedTypes??e.types,types),formats:ownMap(e.formats,formats),enabled:e.enabled===true,exists:typeof e.exists==='boolean'?e.exists:null};
  });
}
export function buildIndex(registry,snapshot,inventory,manifest){
  if(!Array.isArray(registry.repositories)||!Array.isArray(snapshot.repositories))throw Error('Invalid repository list');
  const repos=new Map(snapshot.repositories.map(r=>[r.repo,r]));
  if(repos.size!==snapshot.repositories.length)throw Error('Duplicate snapshot repository');
  const local=new Set([...Object.values(inventory.mainAdapterIds).flat(),...manifest.scrapers.map(s=>s.id.replace(/^nuvio-tr-/,''))].map(clean));
  const rows=[],providers=[],groups=new Map(),repoIds=new Set();
  for(const config of registry.repositories){
    if(!idPattern.test(config.id)||repoIds.has(config.id))throw Error('Invalid repository ID');
    repoIds.add(config.id);
    const data=repos.get(config.repo);
    if(!data)throw Error('Missing repository snapshot: '+config.repo);
    const entries=normalizeEntries(data.entries);
    if(data.count!==entries.length)throw Error('Snapshot count mismatch: '+config.repo);
    rows.push({id:config.id,version:data.version,license:config.license,count:entries.length,refreshStatus:data.refreshStatus||'snapshot'});
    for(const e of entries){
      const match=local.has(e.id)?'exact-id':(config.id==='izlelan'||config.id==='tr-hd')?'opaque':'unmatched';
      const row={key:config.id+':'+e.id,repository:config.id,...e,match,playback:'not-integrated'};
      providers.push(row);
      const bucket=groups.get(e.id)||[];
      bucket.push(row.key);groups.set(e.id,bucket);
    }
  }
  return {schema:1,sourceCount:rows.length,entryCount:providers.length,repositories:rows,providers,sharedIds:[...groups].filter(([,v])=>v.length>1).map(([id,keys])=>({id,keys})).sort((a,b)=>a.id.localeCompare(b.id)),note:'Metadata only; shared IDs do not prove common infrastructure. No provider code is loaded.'};
}
export async function refreshRepository(config,previous,fetcher=fetch){
  try{
    let url=config.url, response;
    for(let n=0;n<2;n++){
      response=await fetcher(url,{redirect:'manual',headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});
      if(response.status>=300&&response.status<400){
        const destination=new URL(response.headers.get('location')||'',url).href;
        if(!config.redirect||destination!==config.redirect||url===destination)throw Error('Unexpected redirect');
        url=destination;continue;
      }
      break;
    }
    if(!response.ok)throw Error('HTTP '+response.status);
    if(Number(response.headers.get('content-length')||0)>2_000_000)throw Error('Manifest too large');
    const reader=response.body?.getReader();
    if(!reader)throw Error('Missing body');
    let size=0, chunks=[];
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2_000_000){await reader.cancel();throw Error('Manifest too large')}chunks.push(value);}
    const m=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(typeof m.version!=='string'||!m.version.trim()||m.version.length>100)throw Error('Invalid version');
    // A live manifest does not establish existence of its referenced JS files.
    const entries=normalizeEntries(m.scrapers.map(e=>({...e,exists:null})));
    return {repo:config.repo,name:typeof m.name==='string'?m.name.slice(0,200):config.id,version:m.version,license:config.license,count:entries.length,entries,refreshStatus:'fresh'};
  }catch(e){
    if(!previous)throw e;
    return {...previous,refreshStatus:'stale',refreshError:String(e.message||e).slice(0,200)};
  }
}
async function main(){
  const registry=await read(path.join(root,'sources/external-repositories.json'));
  let snapshot=await read(path.join(root,'sources/external-manifests-2026-12-30.json'));
  if(process.argv.includes('--refresh')){
    const old=new Map(snapshot.repositories.map(r=>[r.repo,r]));
    snapshot={repositories:await Promise.all(registry.repositories.map(c=>refreshRepository(c,old.get(c.repo))))};
  }
  const index=buildIndex(registry,snapshot,await read(path.join(root,'tests/provider-inventory.json')),await read(path.join(root,'manifest.json')));
  console.log(JSON.stringify(index,null,2));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(e.message);process.exitCode=1});
