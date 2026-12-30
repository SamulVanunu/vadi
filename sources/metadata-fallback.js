// Independent official metadata fallback: verified external ID, never HTML snippets.
function vadiClaimValues(entity, property) {
  var list = entity && entity.claims && entity.claims[property];
  return (Array.isArray(list)?list:[]).filter(function(c){return c && c.rank!=='deprecated' && c.mainsnak && c.mainsnak.datavalue;}).map(function(c){return c.mainsnak.datavalue.value;});
}
async function vadiWikidataEntityDetails(ctx,id,isTv,preferTr) {
  var number=String(id==null?'':id);
  if(!/^\d{1,12}$/.test(number))return null;
  var canonical=number.replace(/^0+(?=\d)/,'');
  var property=isTv?'P4983':'P4947';
  var variants=[number,canonical,('0000'+canonical).slice(-Math.max(4,canonical.length))].filter(function(v,i,a){return a.indexOf(v)===i;});
  var q=variants.map(function(v){return 'haswbstatement:'+property+'='+v;}).join(' OR ');
  var base='https://www.wikidata.org/w/api.php?';
  var opts={headers:{Accept:'application/json','User-Agent':'VadiMetadata/1.0 (TMDB ID title resolution)'}};
  try {
    var s=await ctx.http.getJson(base+'action=query&list=search&format=json&formatversion=2&srlimit=5&srsearch='+encodeURIComponent(q),opts);
    var hits=s&&s.query&&s.query.search;
    var ids=(Array.isArray(hits)?hits:[]).map(function(r){return r.title;}).filter(function(v){return /^Q\d+$/.test(v||'');}).slice(0,5);
    if(!ids.length)return null;
    var d=await ctx.http.getJson(base+'action=wbgetentities&format=json&props=labels%7Cclaims&languages=tr%7Cen&ids='+encodeURIComponent(ids.join('|')),opts);
    var entities=d&&d.entities||{};
    var matching=ids.map(function(v){return entities[v];}).filter(function(e){
      return vadiClaimValues(e,property).some(function(v){return typeof v==='string'&&/^\d+$/.test(v)&&v.replace(/^0+(?=\d)/,'')===canonical;});
    });
    if(matching.length!==1)return null; // refuse ambiguous IDs
    var e=matching[0],l=e.labels||{},tr=l.tr&&l.tr.value,en=l.en&&l.en.value;
    var titles=vadiClaimValues(e,'P1476').filter(function(v){return v&&typeof v.text==='string'&&v.text.trim();});
    if(!tr) {var t= titles.filter(function(v){return v.language==='tr';})[0];tr=t&&t.text;}
    if(!en) {var t2=titles.filter(function(v){return /^en(?:-|$)/.test(v.language||'');})[0];en=t2&&t2.text;}
    var title=preferTr?(tr||en):(en||tr);
    if(!title&&titles.length===1)title=titles[0].text;
    if(!title)return null;
    var years=vadiClaimValues(e,'P577').map(function(v){return v&&typeof v.time==='string'?/^\+(\d{4})-/.exec(v.time):null;}).filter(Boolean).map(function(m){return Number(m[1]);});
    var imdb=vadiClaimValues(e,'P345').filter(function(v){return typeof v==='string'&&/^tt\d+$/.test(v);})[0]||null;
    return {title:title,originalTitle:en||tr||title,year:years.length?Math.min.apply(null,years):null,imdbId:imdb};
  }catch(e){return null;}
}
