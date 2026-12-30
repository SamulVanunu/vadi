const fs=require('fs'),path=require('path');
const core=fs.readFileSync(path.join(__dirname,'core.js'),'utf8');
const out=path.join(__dirname,'../../providers/open-archives');
fs.mkdirSync(out,{recursive:true});
for(const name of ['commons','loc'])fs.writeFileSync(path.join(out,name+'.js'),core+'\nfunction getStreams(id,type){return type==="movie"&&safeMovie(id)?'+name+'(id):Promise.resolve([]);}\nmodule.exports={getStreams};\n');
