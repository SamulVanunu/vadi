const vm=require('vm'),fs=require('fs'),assert=require('assert/strict'),path=require('path');
const dir=path.join(__dirname,'..'),ctx=vm.createContext({});
const core=fs.readFileSync(path.join(dir,'sources/stream-ranking.js'),'utf8');
vm.runInContext(core,ctx);
let count=0;function equal(a,b){assert.equal(a,b);count++}
for(const [value,n] of [['4K',2160],['UHD',2160],['2160p HDR10+',2160],['8K',4320],['3840x1608',2160],['1920x1080',1080],['1080p 60fps',1080],['FHD',1080],['HD',720],['SD',480],['auto',0],['Dolby Vision',0],['4K 2160p',2160],['HDR10+',0],['720p x265',720]])equal(ctx.qualityRank(value),n);
for(const [value,n] of [['2160p60',2160],['1080p24',1080],['720p50',720],['HDR 10+',0],['1920×1080',1080]])equal(ctx.qualityRank(value),n);
equal(ctx.vadiLanguageRank({audioTracks:[{language:'en'},{language:'tr-TR'}]}),2);
equal(ctx.vadiLanguageRank({audio:['en','tur']}),2);
equal(ctx.vadiLanguageRank({audioLanguage:'tr-TR'}),2);
equal(ctx.vadiLanguageRank({title:'TÜRKÇE DUBLAJ'}),2);
equal(ctx.vadiLanguageRank({subtitles:[{label:'Türkçe'}]}),1);
equal(ctx.vadiLanguageRank({subtitles:[{language:'en',label:'Türkçe'}]}),0);
equal(ctx.vadiLanguageRank({subtitles:[{label:'French'}]}),0);
equal(ctx.vadiLanguageRank({audioTracks:[{language:'ko'}], language:'tr'}),0);
equal(ctx.vadiDynamicRangeRank({title:'HDR 10+'}),2);
equal(ctx.vadiDynamicRangeRank({dynamicRange:'Dolby-Vision'}),3);
const data=[
 {url:'no',quality:'4K HDR',language:'tr'},
 {url:'sub',quality:'1080p',title:'Türkçe Altyazılı'},
 {url:'tr4',quality:'4K',title:'Türkçe Dublaj'},
 {url:'trhd',quality:'1080p',audio:'tr'},
 {url:'trdv',quality:'2160p',title:'TR DUB · Dolby Vision'},
 {url:'sub4',quality:'4k',subtitles:[{language:'tr'}]},
 {url:'atmos',quality:'4K',title:'Dolby Atmos'},
];
equal(ctx.vadiLanguageRank(data[0]),0);equal(ctx.vadiLanguageRank(data[1]),1);equal(ctx.vadiLanguageRank(data[2]),2);equal(ctx.vadiLanguageRank(data[3]),2);equal(ctx.vadiLanguageRank(data[4]),2);equal(ctx.vadiLanguageRank(data[5]),1);
equal(ctx.vadiDynamicRangeRank(data[6]),0);equal(ctx.vadiDynamicRangeRank(data[4]),3);
equal(ctx.vadiDynamicRangeRank({title:'HDR10+'}),2);equal(ctx.vadiDynamicRangeRank({title:'HDR10'}),1);equal(ctx.vadiLanguageRank({subtitles:'bad'}),0);
equal(ctx.vadiLanguageRank({audio:'Türkçe Altyazılı'}),1);equal(ctx.vadiLanguageRank({title:'Dual Audio'}),0);equal(ctx.vadiLanguageRank({title:'Japanese Dub'}),0);
equal(ctx.vadiSortStreams(data).map(s=>s.url).join(','),'trdv,tr4,trhd,sub4,sub,no,atmos');
(async()=>{
 for(const name of ['turkce','global']){
  const s=fs.readFileSync(path.join(dir,'providers',name+'.js'),'utf8');equal(s.includes(core),true);
  const m=require('../providers/'+name);
  const result=await m._t.collect([{run:()=>data},{run:()=>[{url:'tr4',quality:'720p',title:'Türkçe Dublaj'}]}],Date.now()+1000);
  equal(result.length,data.length);equal(result[0].url,'trdv');equal(result.find(x=>x.url==='tr4').quality,'4K');
  const build=m._t.buildStream({site:'test',url:'https://example.test/stream',audio:'Türkçe Dublaj',quality:'4K'});
  equal(build.audio,'Türkçe Dublaj');
  const metadata=m._t.buildStream({url:'https://example.test/metadata',quality:'2160p60',audioTracks:[{language:'tr'}],dynamicRange:'Dolby Vision'});
  equal(metadata.dynamicRange,'Dolby Vision');equal(metadata.audioTracks[0].language,'tr');equal(ctx.vadiLanguageRank(metadata),2);
  const same='https://example.test/one.m3u8';
  const a={url:same,quality:'4K',headers:{Referer:'a'},subtitles:[{url:'https://example.test/tr.vtt',language:'tr'}]};
  const b={url:same,quality:'720p',headers:{referer:'a'},subtitles:[{url:'https://example.test/en.vtt',language:'en'},{url:'https://example.test/tr.vtt',language:'tr'}]};
  const c={url:same,quality:'1080p',headers:{Referer:'b'}};
  const out=await m._t.collect([{run:()=>[a,b,c,null,{url:3}]}],Date.now()+1000);
  equal(out.length,2);equal(out[0].quality,'4K');equal(out[0].subtitles.length,2);equal(a.subtitles.length,1);equal(out[1].headers.Referer,'b');
 }
 console.log(count+' stream ranking checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
