const assert=require('assert/strict'),p=require('../providers/open-archives/verified-classics'),manifest=require('../manifest.json');
(async()=>{
 let n=0;const eq=(a,b)=>{assert.equal(a,b);n++};
 const s=(await p.getStreams(160,'movie'))[0];eq(s.type,'webm');eq(s.quality,'360p');eq(s.url.startsWith('https://upload.wikimedia.org/'),true);
 eq(s.url.includes('Complete.webm'),true);eq(s.subtitles.length,0);
 eq((await p.getStreams('160','movie')).length,1);
 for(const id of ['775','invalid','__proto__',null,{},'160/evil'])eq((await p.getStreams(id,'movie')).length,0);
 for(const type of ['tv','series','anime',undefined])eq((await p.getStreams('160',type)).length,0);
 const entry=manifest.scrapers.find(x=>x.id==='open-archive-verified-classics');eq(entry.enabled,true);eq(entry.formats[0],'webm');
 console.log(n+' verified classics checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
