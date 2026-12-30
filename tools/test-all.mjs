import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const suites=['audit.js','open-archives.js','reliability.js','stream-ranking.js','watch-guide.mjs','compare-manifests.mjs','manifest-federation.mjs','verified-classics.js','metadata-fallback.mjs','link-health.mjs'];
for(const suite of suites){
  const result=spawnSync(process.execPath,[path.join(root,'tests',suite)],{cwd:root,stdio:'inherit',timeout:120000});
  if(result.status!==0){console.error('FAILED: '+suite,result.error||result.status);process.exit(1);}
}
console.log(suites.length+' local suites passed');
