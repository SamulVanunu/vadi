// Vadi stream ranking: provider-reported data only, never invent missing metadata.
function qualityRank(q) {
  var t = String(q || '').toLowerCase().replace(/(4320|2160|1440|1080|720|480)p(?:120|60|50|30|25|24)\b/g, '$1p');
  if (/\b(?:8k|4320p?)\b/.test(t)) return 4320;
  if (/\b(?:4k|2160p?|uhd|ultra\s*hd)\b/.test(t)) return 2160;
  var dims = /\b(\d{3,4})\s*[x×]\s*(\d{3,4})\b/.exec(t);
  if (dims) {
    var width = Number(dims[1]), height = Number(dims[2]);
    if (width >= 7680) return 4320;
    if (width >= 3840) return 2160;
    return height;
  }
  var m = /\b(1440|1080|900|720|576|540|480|360|240|144)p?\b/.exec(t);
  if (m) return Number(m[1]);
  if (/\b(?:qhd|2k)\b/.test(t)) return 1440;
  if (/\b(?:fhd|full\s*hd)\b/.test(t)) return 1080;
  if (/\bhd\b/.test(t)) return 720;
  if (/\bsd\b/.test(t)) return 480;
  return 0;
}
function vadiText(s) {
  return String(s || '').replace(/İ/g,'i').toLowerCase().replace(/ı/g,'i').replace(/ü/g,'u').replace(/ç/g,'c').replace(/ş/g,'s').replace(/ö/g,'o').replace(/ğ/g,'g');
}
function vadiTrLanguage(x) {
  return /^(tr(?:[-_]tr)?|tur|turkish|turkce)$/.test(vadiText(x).trim());
}
function vadiTrackLanguage(track) {
  if (typeof track === 'string') return vadiTrLanguage(track);
  return !!track && vadiTrLanguage(track.language || track.lang || track.srclang || track.label);
}
function vadiLanguageRank(s) {
  var audio = s.audio || s.audioLanguage || '';
  var a = vadiText(audio);
  var tracks = Array.isArray(audio) ? audio : (Array.isArray(s.audioTracks) ? s.audioTracks : [audio]);
  if (tracks.some(vadiTrackLanguage)) return 2;
  var title = vadiText(s.title || '');
  // The generic language field may be source language, not audio. Don't infer dubbing.
  if (vadiTrLanguage(a) || /\b(?:turkce|turkish|tr|tur)\s*[-: ]*\s*(?:dublaj|dubbed|dub|ses|audio)\b|\b(?:dublaj|dubbed|dub|ses|audio)\s*[-: ]*\s*(?:turkce|turkish|tr|tur)\b/.test(a+' '+title)) return 2;
  if (/\b(?:turkce|turkish|tr|tur)\s*[-: ]*\s*(?:altyazi(?:li)?|sub(?:title(?:d|s)?|bed)?|cc)\b/.test(a+' '+title) ||
      (Array.isArray(s.subtitles)?s.subtitles:[]).some(function(x){return vadiTrackLanguage(x);})) return 1;
  return 0;
}
function vadiDynamicRangeRank(s) {
  var t = String((s.title || '')+' '+(s.dynamicRange || '')+' '+(s.quality || '')).toLowerCase();
  if (/\bdolby[ ._-]*vision\b|\bdv\b|\bdovi\b/.test(t)) return 3;
  if (/\bhdr[ ._-]*10\+|\bhdr[ ._-]*10[ ._-]*plus\b/.test(t)) return 2;
  if (/\bhdr(?:[ ._-]*10)?\b|\bhlg\b/.test(t)) return 1;
  return 0;
}
function vadiCompare(a,b) {
  return vadiLanguageRank(b)-vadiLanguageRank(a) ||
    (qualityRank(b.quality)||qualityRank(b.title))-(qualityRank(a.quality)||qualityRank(a.title)) ||
    vadiDynamicRangeRank(b)-vadiDynamicRangeRank(a);
}
function vadiSortStreams(list) {
  return list.map(function(s,i){return {s:s,i:i};}).sort(function(a,b){return vadiCompare(a.s,b.s)||a.i-b.i;}).map(function(x){return x.s;});
}
function vadiStreamKey(s) {
  var h = s.headers && typeof s.headers === 'object' ? s.headers : {};
  var pairs = Object.keys(h).map(function(k){return [k.toLowerCase(), String(h[k])];});
  pairs.sort(function(a,b){return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0;});
  return JSON.stringify([s.url,pairs]);
}
function vadiMergeSubtitleTracks(a,b) {
  var seen = new Set(), out = [];
  (Array.isArray(a)?a:[]).concat(Array.isArray(b)?b:[]).forEach(function(t){
    if (!t || typeof t !== 'object') return;
    var url=t.url || t.src || t.file;
    if (typeof url !== 'string' || !url) {out.push(t);return;}
    var key=JSON.stringify([url, vadiText(t.language || t.lang || t.srclang || t.label)]);
    if (!seen.has(key)) {seen.add(key);out.push(t);}
  });
  return out;
}
function vadiDeduplicateStreams(list) {
  var map = new Map(), out=[];
  vadiSortStreams(list.filter(function(s){return s && typeof s.url==='string' && s.url.trim();})).forEach(function(s){
    var key=vadiStreamKey(s);
    if (!map.has(key)) {
      var copy=Object.assign({},s);
      map.set(key,copy);out.push(copy);
    } else {
      var existing=map.get(key);
      var merged=vadiMergeSubtitleTracks(existing.subtitles,s.subtitles);
      if (merged.length) existing.subtitles=merged;
    }
  });
  return vadiSortStreams(out);
}
