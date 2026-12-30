const fs = require("fs"), path = require("path");
const root = __dirname;
const config = require("../config.json").sources;
const aliases = {"hdfilmizle-live":"hdfilmizlelive","hdfilmizleyelim3":"hdfilmizleyelim","sinemacc":"sinemacx"};
const core = fs.readFileSync(path.join(root, "src/core.js"), "utf8");
const outDir = path.join(root, "../providers/nuvio-tr");
fs.mkdirSync(outDir, { recursive: true });
const index = [];
for (const f of fs.readdirSync(path.join(root, "src/sites")).filter(f => f.endsWith(".js")).sort()) {
  const site = require(path.join(root, "src/sites", f));
  const slug = f.replace(/\.js$/, "");
  const existing = config[aliases[slug] || slug];
  site.backups = existing ? [...new Set(existing.domains || [])].filter(u=>u!==site.base) : [];
  const desc = site.name + " — Türkçe film ve dizi kaynağı (alternatif)";
  const body = `${core}\n\nconst SITE = ${JSON.stringify(site, null, 2)};\nasync function getStreams(tmdbId, mediaType, season, episode) {\n  return __core.getStreams(SITE, tmdbId, mediaType, season, episode);\n}\nmodule.exports = { getStreams };\n`;
  fs.writeFileSync(path.join(outDir, slug + ".js"), body);
  index.push({id:"nuvio-tr-"+slug, name:site.name+" (Alternatif)", description:desc, version:"1.1.0", author:"SamulVanunu", supportedTypes:site.types, filename:"providers/nuvio-tr/"+slug+".js", enabled:false, hasSettings:false, formats:["hls","mp4"], logo:"", contentLanguage:[site.lang]});
}
fs.writeFileSync(path.join(root, "scrapers.json"), JSON.stringify(index, null, 2)+"\n");
console.log(index.length+" providers built");
