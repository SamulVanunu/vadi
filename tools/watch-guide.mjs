// TMDB/JustWatch availability metadata only, not playable stream URLs.
import { pathToFileURL } from 'node:url';
const categories={flatrate:'subscription',free:'free',ads:'ad_supported',rent:'rent',buy:'buy'};
export function parseAvailability(data,region='TR'){
  region=String(region).toUpperCase();
  if(!/^[A-Z]{2}$/.test(region))throw Error('Invalid region');
  const entry=data?.results?.[region];
  const rows=new Map();
  if(entry){
    for(const [key,mode] of Object.entries(categories)){
      for(const item of Array.isArray(entry[key])?entry[key]:[]){
        if(!item||!Number.isInteger(item.provider_id)||typeof item.provider_name!=='string')continue;
        const row=rows.get(item.provider_id)||{id:item.provider_id,name:item.provider_name,modes:[]};
        if(!row.modes.includes(mode))row.modes.push(mode);
        rows.set(item.provider_id,row);
      }
    }
  }
  return {region,attribution:'JustWatch via TMDB',status:entry?'available_metadata':'no_region_data',watchPage:typeof entry?.link==='string'&&/^https:\/\/www\.themoviedb\.org\//.test(entry.link)?entry.link:null,providers:[...rows.values()],directPlayback:false,languageAndQuality:'not_provided_by_this_api'};
}
export async function watchGuide(type,id,{token,region='TR',fetcher=fetch}={}){
  if(type==='series')type='tv';
  if(!['movie','tv'].includes(type)||!/^\d{1,10}$/.test(String(id)))throw Error('Usage: movie|tv TMDB_ID');
  if(!token)throw Error('Set TMDB_API_KEY in the environment (not in the repository).');
  if(!/^[a-zA-Z0-9._-]+$/.test(token))throw Error('Invalid TMDB credential');
  const base='https://api.themoviedb.org/3/'+type+'/'+id+'/watch/providers';
  const useV3=/^[a-f0-9]{32}$/i.test(token);
  const res=await fetcher(useV3?base+'?api_key='+encodeURIComponent(token):base,{headers:{Accept:'application/json',...(useV3?{}:{Authorization:'Bearer '+token})},redirect:'error'});
  if(!res.ok)throw Error('TMDB HTTP '+res.status+' (no availability claim)');
  return parseAvailability(await res.json(),region);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [, ,type,id,region='TR']=process.argv;
  watchGuide(type,id,{token:process.env.TMDB_API_KEY,region}).then(result=>console.log(JSON.stringify(result,null,2))).catch(e=>{console.error(e.message);process.exitCode=1});
}
