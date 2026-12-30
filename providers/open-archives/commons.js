// Metadata APIs only. Never download or probe the media itself.
const UA = "VadiOpenArchive/1.0 (Nuvio metadata client)";
function json(url,headers) {
  return Promise.resolve().then(()=>fetch(url,{headers:Object.assign({"User-Agent":UA,Accept:"application/json"},headers||{})})).then(r=>r.status>=200&&r.status<300?r.json():null).catch(()=>null);
}
const query=(obj)=>Object.keys(obj).map(k=>encodeURIComponent(k)+"="+encodeURIComponent(obj[k])).join("&");
const safeMovie=id=>/^\d{1,12}$/.test(String(id));
const norm=s=>String(s||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const videoUrl=(u,host,type="mp4")=>typeof u==="string"&&u.startsWith("https://"+host+"/")&&(type==="webm"?/\.webm(?:[?#]|$)/i:/\.mp4(?:[?#]|$)/i).test(u);
const stream=(name,url,title,type="mp4")=>({name,provider:name,title,url,type,quality:"",headers:{},subtitles:[]});
function wikidata(id,withVideo){
  if(!safeMovie(id))return Promise.resolve([]);
  const sparql="SELECT DISTINCT ?item ?itemLabel ?date "+(withVideo?"?video ":"")+"WHERE { ?item wdt:P4947 "+JSON.stringify(String(id))+" . OPTIONAL { ?item wdt:P577 ?date . } "+(withVideo?"?item wdt:P10 ?video . ":"")+'SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 12';
  return json("https://query.wikidata.org/sparql?"+query({query:sparql,format:"json"})).then(j=>j?.results?.bindings||[]);
}
function commons(id){
  return wikidata(id,true).then(rows=>Promise.all(rows.map(r=>{
    const u=r.video?.value||"";
    const prefix="http://commons.wikimedia.org/wiki/Special:FilePath/";
    const p2=prefix.replace("http:","https:");
    if(!u.startsWith(prefix)&&!u.startsWith(p2))return null;
    let filename;try{filename=decodeURIComponent(u.split("/Special:FilePath/")[1]);}catch{return null;}
    if(!filename||filename.includes("/"))return null;
    return json("https://commons.wikimedia.org/w/api.php?"+query({action:"query",format:"json",formatversion:2,titles:"File:"+filename,prop:"imageinfo",iiprop:"url|mime|extmetadata"})).then(j=>{
      const f=j?.query?.pages?.[0]?.imageinfo?.[0];
      if(!f||!["video/mp4","video/webm"].includes(f.mime))return null;
      const type=f.mime==="video/webm"?"webm":"mp4";
      if(!videoUrl(f.url,"upload.wikimedia.org",type))return null;
      const md=f.extmetadata||{},license=String(md.LicenseShortName?.value||"").trim();
      // Restrict to explicit public domain/CC0; no unknown or attribution-only media.
      if(!/^(public domain|cc0(?: 1\.0)?)$/i.test(license))return null;
      return stream("Wikimedia Commons",f.url,"Kamu malı / CC0",type);
    });
  }))).then(rows=>unique(rows.filter(Boolean))).catch(()=>[]);
}
function loc(id){
  return wikidata(id,false).then(rows=>{
    const titles=rows.map(r=>({title:r.itemLabel?.value,year:String(r.date?.value||"").slice(0,4)})).filter(r=>r.title&&/^\d{4}$/.test(r.year));
    if(!titles.length)return [];
    const target=titles[0];
    return json("https://www.loc.gov/film-and-videos/?"+query({fo:"json",q:target.title,c:10})).then(j=>Promise.all((j?.results||[]).filter(r=>norm(r.title)===norm(target.title)&&String(r.date||"").slice(0,4)===target.year&&typeof r.id==="string"&&/^https:\/\/www\.loc\.gov\/item\/[a-z0-9-]+\/?$/i.test(r.id)).slice(0,4).map(r=>json(r.id.replace(/\/?$/,"/")+"?fo=json").then(item=>{
      const rights=[item?.item?.rights_advisory,item?.item?.rights].flat().filter(Boolean).map(String).join(" ").trim();
      // Fail closed if mixed/ambiguous rights or if downloadable status is restricted.
      if(!/^(public domain|no known copyright restrictions|no known restrictions on publication)\.?$/i.test(rights))return [];
      if(!item||!Array.isArray(item.resources))return [];
      return item.resources.flatMap(res=>res.download_restricted||res.rights_restricted?[]:(res.files||[]).flat().filter(f=>f&&f.mimetype==="video/mp4"&&!f.rights_restricted&&f.canDownload!==false&&videoUrl(f.url,"tile.loc.gov")).map(f=>stream("Library of Congress",f.url,"Kamu malı / açık erişim")));
    })))).then(rows=>unique(rows.flat()));
  }).catch(()=>[]);
}
function unique(rows){const seen=new Set();return rows.filter(r=>r&&!seen.has(r.url)&&seen.add(r.url));}

function getStreams(id,type){return type==="movie"&&safeMovie(id)?commons(id):Promise.resolve([]);}
module.exports={getStreams};
