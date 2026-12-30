#!/usr/bin/env python3
"""Explicit HEAD-only source audit. No redirects or media downloads."""
import collections, concurrent.futures, json, pathlib, subprocess, sys
root=pathlib.Path(__file__).resolve().parent.parent
discovery=r"""
const fs=require('fs'), tr=require('./config.json').sources, gl=require('./providers/global.js')._t.DEFAULT_CONFIG.sources;
const rows=[];
for(const [prefix,cfg] of [['turkce',tr],['global',gl]])for(const [id,v] of Object.entries(cfg))if(v.enabled&&v.domains?.length)rows.push({source:prefix+':'+id,url:v.domains[0]});
for(const s of fs.readdirSync('nuvio-tr/src/sites')){const v=require('./nuvio-tr/src/sites/'+s);rows.push({source:'alternate:'+s.slice(0,-3),url:v.base})}
console.log(JSON.stringify(rows));
"""
if len(sys.argv)!=2:
    print('Usage: python3 tests/http-audit.py OUTPUT.json (makes network HEAD requests)');sys.exit(2)
rows=json.loads(subprocess.check_output(['node','-e',discovery],cwd=root,text=True))
urls=sorted(set(r['url'] for r in rows if r['url'].startswith('https://')))
def check(u):
    p=subprocess.run(['curl','-sS','-I','--connect-timeout','3','--max-time','5','-o','/dev/null','-w','%{http_code}',u],capture_output=True,text=True)
    return u,{'http':p.stdout.strip() or '000','exit':p.returncode}
with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
    result=dict(ex.map(check,urls))
report={'method':'HEAD only; no redirects or media playback','uniqueAddresses':len(urls),'results':[dict(r,**result.get(r['url'],{'http':'000','exit':-1})) for r in rows]}
pathlib.Path(sys.argv[1]).write_text(json.dumps(report,indent=2)+'\n')
print('Unique:',len(urls),'HTTP:',dict(collections.Counter(x['http'] for x in result.values())))
