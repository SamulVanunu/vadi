const assert=require('assert/strict');
const commons=require('../providers/open-archives/commons'),loc=require('../providers/open-archives/loc');
const manifest=require('../manifest.json');
assert.equal(manifest.scrapers.length,30);
assert.equal(manifest.scrapers.find(x=>x.id==='open-archive-commons').enabled,true);
assert.equal(manifest.scrapers.find(x=>x.id==='open-archive-loc').enabled,true);
assert.equal(manifest.scrapers.filter(x=>x.id.startsWith('nuvio-tr-')&&x.enabled===false).length,25);
const response=(data,status=200)=>({status,json:async()=>data});
const wd={results:{bindings:[{itemLabel:{value:'Example Film'},date:{value:'1903-01-01T00:00:00Z'},video:{value:'https://commons.wikimedia.org/wiki/Special:FilePath/Example.mp4'}}]}};
const itemId='https://www.loc.gov/item/example/';
const video='https://upload.wikimedia.org/example.mp4',webm='https://upload.wikimedia.org/example.webm',locVideo='https://tile.loc.gov/example.mp4';
const cases=[
 ['commons-valid',commons,'movie','valid',1],
 ['commons-webm',commons,'movie','webm',1],
 ['commons-license-unknown',commons,'movie','badlicense',0],
 ['commons-wrong-host',commons,'movie','badhost',0],
 ['commons-nonvideo',commons,'movie','badmime',0],
 ['commons-empty',commons,'movie','empty',0],
 ['commons-403',commons,'movie','blocked',0],
 ['loc-valid',loc,'movie','valid',1],
 ['loc-rights-missing',loc,'movie','badlicense',0],
 ['loc-wrong-title',loc,'movie','badtitle',0],
 ['loc-wrong-year',loc,'movie','badyear',0],
 ['loc-restricted',loc,'movie','restricted',0],
 ['loc-wrong-host',loc,'movie','badhost',0],
 ['loc-403',loc,'movie','blocked',0],
 ['commons-tv',commons,'tv','valid',0],
 ['loc-tv',loc,'tv','valid',0],
];
(async()=>{
 for(const [name,mod,type,mode,length] of cases){
  global.fetch=async url=>{
   if(mode==='blocked')return response({},403);
   if(url.startsWith('https://query.wikidata.org/'))return response(mode==='empty'?{results:{bindings:[]}}:wd);
   if(url.startsWith('https://commons.wikimedia.org/'))return response({query:{pages:[{imageinfo:[{mime:mode==='badmime'?'audio/mpeg':mode==='webm'?'video/webm':'video/mp4',url:mode==='badhost'?'https://upload.wikimedia.org.evil.test/example.mp4':mode==='webm'?webm:video,extmetadata:{LicenseShortName:{value:mode==='badlicense'?'Unknown':'Public domain'}}}]}]}});
   if(url.startsWith('https://www.loc.gov/film-and-videos/'))return response({results:[{id:itemId,title:mode==='badtitle'?'Another Film':'Example Film',date:mode==='badyear'?'1904':'1903'}]});
   if(url.startsWith(itemId))return response({item:{rights_advisory:mode==='badlicense'?'':'Public domain'},resources:[{download_restricted:mode==='restricted',files:[[{mimetype:'video/mp4',url:mode==='badhost'?'https://example.test/fake.mp4':locVideo}]]}]});
   throw Error('unexpected URL');
  };
  const out=await mod.getStreams('123',type);assert.equal(out.length,length,name);if(length)assert(out[0].url===video||out[0].url===locVideo||out[0].url===webm);
 }
 global.fetch=async()=>{throw Error('network must not be called')};
 assert.deepEqual(await commons.getStreams('x','movie'),[]);assert.deepEqual(await loc.getStreams('x','movie'),[]);
 console.log((cases.length+2)+'/18 open archive mock tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
