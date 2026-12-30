// Verified public-domain, video-only edition. No external JavaScript or metadata query.
var FILMS = {
  '160': {title: 'L’Arrivée d’un train en gare de La Ciotat (1896)', quality: '360p', url: "https://upload.wikimedia.org/wikipedia/commons/6/67/L%27Arriv%C3%A9e_d%27un_train_en_gare_de_La_Ciotat%2C_Complete.webm?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=original"}
};
function getStreams(tmdbId, mediaType) {
  var id=String(tmdbId);
  if(mediaType!=='movie'||!/^\d{1,12}$/.test(id)||!Object.prototype.hasOwnProperty.call(FILMS,id))return Promise.resolve([]);
  var f=FILMS[id];
  return Promise.resolve([{name:'Doğrulanmış Klasikler',provider:'Doğrulanmış Klasikler',title:f.title+' · Kamu malı · Sessiz',url:f.url,quality:f.quality,type:'webm',headers:{},subtitles:[]}]);
}
module.exports={getStreams};
