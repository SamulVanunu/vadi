const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const t=require('../providers/turkce'),g=require('../providers/global');
const all=require('../manifest.json'), root=path.join(__dirname,'..');
let checks=0;
const add=(x)=>{assert(x);checks++};
function load(file,fetch,key){
  const sandbox={module:{exports:{}},fetch,console:{log:()=>{}}};
  if(key)sandbox.TMDB_API_KEY=key;
  vm.runInNewContext(fs.readFileSync(path.join(root,file),'utf8'),sandbox,{filename:file});
  return sandbox.module.exports;
}
const response=(url,text,status=200)=>({url,status,text:async()=>text});
(async()=>{
 const inv=require('./provider-inventory.json'),cfg=require('../config.json').sources,glob=g._t.DEFAULT_CONFIG.sources;
 add(inv.ids.every(id=>all.scrapers.some(s=>s.id===id)));
 add(inv.mainAdapterIds.turkce.every(id=>t.adapters.some(a=>a.id===id)));
 add(inv.mainAdapterIds.global.every(id=>g._t.ADAPTERS.some(a=>a.id===id)));
 const report=require('./http-audit-all-2026-12-30.json');
 for(const r of report.results){
  const [kind,id]=r.source.split(':');
  const domains=kind==='turkce'?cfg[id]?.domains:kind==='global'?glob[id]?.domains:[require('../nuvio-tr/src/sites/'+id+'.js').base];
  add(domains.includes(r.url));
 }
 for(const [name,provider] of [['turkce',t],['global',g]]){
  const items=[{id:'slow',run:()=>new Promise(()=>{})},{id:'fast',run:()=>[{url:'https://example.test/fast'}]},{id:'sync',run:()=>{throw Error('mock')}}];
  const out=await provider._t.collect(items,Date.now()+70);
  add(out.length===1&&out[0].url.endsWith('/fast'));
  const empty=await provider._t.collect([{id:'never',run:()=>{throw Error('deadline')}}],Date.now()-5);add(empty.length===0);
  const dup=await provider._t.collect([{run:async()=>[{url:'https://example.test/same'}]},{run:async()=>[{url:'https://example.test/same'}]}],Date.now()+100);add(dup.length===1);
 }
 // Run every registered scraper with only host-provided fetch, no browser globals.
 for(const p of all.scrapers){
  const mod=load(p.filename,async url=>response(url,'',403));
  add(typeof mod.getStreams==='function');
  if(p.id.startsWith('nuvio-tr-'))add((await mod.getStreams('99999',p.supportedTypes[0],1,1)).length===0);
 }
 const file='providers/nuvio-tr/diziyou.js',site=require('../nuvio-tr/src/sites/diziyou.js');
 const searches=[];
 const original=site.base,backup=require('../config.json').sources.diziyou.domains.find(x=>x!==original);
 const m=load(file,async(url,opts)=>{
  if(url.startsWith('https://api.themoviedb.org/')){
   if(opts.headers.Authorization==='Bearer dummy')return response(url,JSON.stringify({name:'Example',first_air_date:'2020-01-01'}));
   return response(url,'{}',401);
  }
  if(url.startsWith(original)){searches.push('primary');return response(url,'',503)}
  if(url.startsWith(backup)){
   searches.push('backup');
   if(url.includes('?s='))return response(url,'<a href="'+backup+'.invalid/example-2020">wrong</a><a href="'+backup+'/example-2020">correct</a>');
   if(url.endsWith('/example-2020'))return response(url,'<a href="'+backup+'/example-1-sezon-1-bolum">episode</a>');
   return response(url,'<video src="https://example.test/fake.mp4"></video>');
  }
  throw Error('unexpected');
 },'dummy');
 const out=await m.getStreams('123','series',1,1);
 add(out.length===1);add(searches.includes('primary')&&searches.includes('backup'));
 // Alternate title recovery with no key and no browser URL/AbortController/setTimeout.
 const f='providers/nuvio-tr/setfilmizle.js',s=require('../nuvio-tr/src/sites/setfilmizle.js');
 const w=load(f,async url=>{
  if(url.startsWith('https://query.wikidata.org/'))return response(url,JSON.stringify({results:{bindings:[{tr:{value:'Ornek Film'},year:{value:'2020-01-01'}}]}}));
  if(url.startsWith(s.search))return response(url,'<a href="/ornek-film-2020">valid</a>');
  if(url===s.base+'/ornek-film-2020')return response(url,'<video src="https://example.test/fake.mp4"></video>');
  throw Error('unexpected');
 });
 add((await w.getStreams('123','movie')).length===1);
 console.log(checks+' reliability checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
