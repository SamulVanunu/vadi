import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),core=fs.readFileSync(path.join(root,'sources/metadata-fallback.js'),'utf8');
for(const name of ['turkce','global']){
 const p=path.join(root,'providers',name+'.js'),s=fs.readFileSync(p,'utf8');
 const start=s.indexOf('// BEGIN VADI METADATA'),end=s.indexOf('// END VADI METADATA');
 const block='// BEGIN VADI METADATA — generated\n'+core+'// END VADI METADATA';
 if(start>=0&&end>start)fs.writeFileSync(p,s.slice(0,start)+block+s.slice(end+'// END VADI METADATA'.length));
 else if(s.includes('async function tmdbDetails('))fs.writeFileSync(p,s.replace('async function tmdbDetails(',block+'\n\nasync function tmdbDetails('));
 else throw Error('Metadata boundary not found');
}
