const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.join(__dirname,'..'), manifest=require('../manifest.json'), tr=require('../providers/turkce.js'), gl=require('../providers/global.js');
const cfg=require('../config.json');
const stats={manifest:0,providers:0,adapterChecks:0,altChecks:0,failures:[]};
const run=async(name,group,fn)=>{try{await fn();stats[group]++}catch(e){stats.failures.push({name,message:String(e.message||e)})}};
const check=async()=>{
 await run('manifest structure','manifest',()=>{assert.equal(new Set(manifest.scrapers.map(s=>s.id)).size,manifest.scrapers.length);for(const s of manifest.scrapers){assert(fs.existsSync(path.join(root,s.filename)),s.filename);assert(s.supportedTypes.every(t=>['movie','tv'].includes(t)));}});
 const details={title:'Ornek Film',originalTitle:'Example Film',year:2020,imdbId:'tt0000000',genreIds:[],originalLanguage:'tr',seasons:[{season_number:1,episode_count:4}]};
 const no=async()=>({status:404,text:'',headers:{},url:'https://example.test/'}), nope=async()=>null;
 const http={get:no,postForm:no,post:no,getJson:nope};
 global.TMDB_API_KEY="test-only";
 const metadata=async url=>url.includes("api.themoviedb.org")?{title:"Example Film",name:"Example Film",original_title:"Example Film",original_name:"Example Film",release_date:"2020-01-01",first_air_date:"2020-01-01",genres:[],original_language:"tr"}:null;
 for(const [name,mod] of [["turkce",tr],["global",gl]])for(const type of ["movie","series"])await run(name+":entrypoint:"+type,"providers",async()=>{const out=await mod.getStreams(999999,type,1,1,{http:{...http,getJson:metadata},fetchText:async()=>JSON.stringify(cfg),deadline:Date.now()+5000});assert(Array.isArray(out));assert.equal(out.length,0)});
 delete global.TMDB_API_KEY;
 const sources=[['turkce',tr.adapters,cfg],['global',gl._t.ADAPTERS,gl._t.DEFAULT_CONFIG]];
 for(const [name,adapters,config] of sources){
  for(const a of adapters){
   for(const type of a.types||['movie','tv']){
    await run(name+':'+a.id+':'+type,'adapterChecks',async()=>{
     assert(config.sources[a.id], 'missing source definition'); const result=await a.run({http,config,deadline:Date.now()+5000,fetchText:async()=>''},{tmdbId:999999,mediaType:type,season:1,episode:1,details});
     assert(Array.isArray(result)); assert.equal(result.length,0);
    });
   }
  }
 }
 // Test individual scraper modules, with no actual network.
 for(const s of manifest.scrapers){
  await run(s.id+':load','providers',()=>{assert.equal(typeof require(path.join(root,s.filename)).getStreams,'function')});
  if(!s.id.startsWith('nuvio-tr-'))continue;
  const site=require(path.join(root,'nuvio-tr/src/sites',s.id.slice(9)+'.js'));
  const mod=require(path.join(root,s.filename));
  for(const type of s.supportedTypes){
   for(const mode of ['positive','missing','blocked','reject','noembed']){
    await run(s.id+':'+type+':'+mode,'altChecks',async()=>{
     const d=site.base+'/ornek-film-2020',ep=site.base+'/ornek-film-1-sezon-1-bolum';
     global.fetch=async url=>{
      if(mode==='reject') throw new Error('offline');
      let body='',status=200;
      if(mode==='blocked'){status=403;}
      else if(url.startsWith('https://www.themoviedb.org/'))body='<meta property="og:title" content="Ornek Film (2020)">';
      else if(url.startsWith(site.search) && mode!=='missing')body='<a href="'+d+'">Film</a>';
      else if(url===d && type==='tv')body='<a href="'+ep+'">Bölüm</a>';
      else if((url===d||url===ep)&&mode!=='noembed')body='<video src="https://example.test/mock.mp4"></video>';
      return {status,url,text:async()=>body};
     };
     const out=await mod.getStreams(123,type==='tv'?'series':type,1,1);
     assert(Array.isArray(out));assert.equal(out.length,mode==='positive'?1:0);if(out.length)assert.equal(out[0].url,'https://example.test/mock.mp4');
    });
   }
  }
 }
 console.log(JSON.stringify(stats,null,2));if(stats.failures.length)process.exitCode=1;
};
check().catch(e=>{console.error(e);process.exitCode=1});
