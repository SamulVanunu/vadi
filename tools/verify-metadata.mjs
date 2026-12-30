import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),tr=require('../providers/turkce'),g=require('../providers/global');
const cache=new Map();
const getJson=(url,opts)=>{if(url.includes('query.wikidata.org'))return Promise.resolve(null);if(!cache.has(url))cache.set(url,fetch(url,{...(opts||{}),signal:AbortSignal.timeout(20000)}).then(r=>r.ok?r.json():null).catch(()=>null));return cache.get(url)};
const originalLog=console.log;console.log=console.error;
const results=await Promise.all(['157336','693134','27205'].map(async id=>{let c={config:{tmdbApiKey:''},http:{getJson}};let [t,e]=await Promise.all([tr._t.tmdbDetails(c,id,'movie'),g._t.tmdbDetails(c,id,'movie')]);return {id,turkce:t,global:e};}));
console.log=originalLog;
console.log(JSON.stringify({method:'forced SPARQL failure; official Wikidata API metadata only',results},null,2));
if(results.some(x=>!x.turkce||!x.global))process.exitCode=1;
