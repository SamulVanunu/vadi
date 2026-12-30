import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const core=fs.readFileSync(path.join(root,'sources/stream-ranking.js'),'utf8');
for(const name of ['turkce','global']){
 const p=path.join(root,'providers',name+'.js');
 let s=fs.readFileSync(p,'utf8');
 const start=s.indexOf('// BEGIN VADI RANKING'), end=s.indexOf('// END VADI RANKING',start);
 if(start<0||end<0)throw Error('Missing ranking boundaries: '+name);
 s=s.slice(0,start)+'// BEGIN VADI RANKING — generated from sources/stream-ranking.js\n'+core+'// END VADI RANKING'+s.slice(end+'// END VADI RANKING'.length);
 fs.writeFileSync(p,s);
}
