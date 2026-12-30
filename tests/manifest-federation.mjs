import assert from 'node:assert/strict';
import fs from 'node:fs';
import {normalizeEntries,buildIndex,refreshRepository} from '../tools/manifest-federation.mjs';
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url)));
const reg=read('../sources/external-repositories.json'), snap=read('../sources/external-manifests-2026-12-30.json'), inv=read('./provider-inventory.json'), man=read('../manifest.json');
let n=0;const eq=(a,b)=>{assert.equal(a,b);n++};const ok=x=>{assert(x);n++};
const x=buildIndex(reg,snap,inv,man);
assert.throws(()=>buildIndex(reg,{repositories:[...snap.repositories,snap.repositories[0]]},inv,man));n++;
assert.throws(()=>buildIndex(reg,{repositories:snap.repositories.slice(1)},inv,man));n++;
eq(x.sourceCount,6);eq(x.entryCount,279);eq(x.sharedIds.length,36);
eq(new Set(x.providers.map(p=>p.key)).size,279);
eq(x.providers.filter(p=>p.match==='exact-id').length,179);
eq(x.providers.filter(p=>p.match==='opaque').length,57);
for(const p of x.providers){
  ok(p.key.startsWith(p.repository+':'));
  eq(p.playback,'not-integrated');
  ok(!Object.hasOwn(p,'filename'));
  ok(p.formats.every(f=>['hls','mp4','mkv','webm','dash'].includes(f)));
}
const norm=normalizeEntries([{id:'Example',supportedTypes:['series','tv','__proto__'],formats:['m3u8','hls','mpd','constructor'],enabled:true,filename:'evil.js'}])[0];
eq(norm.types.join(','),'tv');eq(norm.formats.join(','),'dash,hls');eq(norm.id,'example');eq(norm.exists,null);eq(Object.hasOwn(norm,'filename'),false);
for(const entries of [[{id:'../evil'}],[{id:'a'},{id:'A'}],null]){assert.throws(()=>normalizeEntries(entries));n++}
const response=(data,status=200)=>new Response(JSON.stringify(data),{status});
for(const c of reg.repositories){
 const prev=snap.repositories.find(r=>r.repo===c.repo);
 const fresh=await refreshRepository(c,prev,async url=>{eq(url,c.url);return response({version:'9.0.0',scrapers:[{id:'safe',supportedTypes:['movie'],filename:'not-loaded.js'}]})});
 eq(fresh.refreshStatus,'fresh');eq(fresh.entries[0].exists,null);eq(fresh.count,1);
 const stale=await refreshRepository(c,prev,async()=>response({},503));eq(stale.refreshStatus,'stale');eq(stale.count,prev.count);
}
const c=reg.repositories.find(r=>r.id==='izlelan'),prev=snap.repositories.find(r=>r.repo===c.repo);
let calls=0;const redirected=await refreshRepository(c,prev,async url=>{calls++;if(url===c.url)return new Response(null,{status:302,headers:{location:c.redirect}});eq(url,c.redirect);return response({version:'x',scrapers:[]})});eq(redirected.refreshStatus,'fresh');eq(calls,2);
const denied=await refreshRepository(c,prev,async()=>new Response(null,{status:302,headers:{location:'https://example.invalid/'}}));eq(denied.refreshStatus,'stale');
const bad=await refreshRepository(c,prev,async()=>response({version:'x',scrapers:[{id:'bad/thing'}]}));eq(bad.refreshStatus,'stale');
const big=await refreshRepository(c,prev,async()=>new Response('x',{headers:{'content-length':'2000001'}}));eq(big.refreshStatus,'stale');
console.log(n+' manifest federation checks passed');
