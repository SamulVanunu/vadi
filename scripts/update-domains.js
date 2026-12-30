'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const https=require('node:https');
const dns=require('node:dns/promises');
const net=require('node:net');
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const ROOT=path.resolve(__dirname,'..');
const TIMEOUT_MS=8000;
function origin(value){
  if(typeof value!=='string'||value.length>300)throw Error('Invalid origin');
  const u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.pathname!=='/'||u.search||u.hash||
    net.isIP(u.hostname)||!/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(u.hostname)||
    /\.(?:local|localhost|internal|test|invalid|example|onion)$/i.test(u.hostname))throw Error('Invalid public HTTPS origin');
  return u.origin;
}
function publicV4(ip){
  if(net.isIP(ip)!==4)return false;
  const [a,b,c]=ip.split('.').map(Number);
  return !(a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<=127)||
    (a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&(b===0||b===168||(b===88&&c===99)))||
    (a===198&&(b===18||b===19||(b===51&&c===100)))||(a===203&&b===0&&c===113));
}
function allowedFile(p){
  return typeof p==='string'&&!p.split('/').some(part=>part==='..'||part==='.'||part==='')&&
    (p==='config.json'||/^providers\/(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+\.js$/.test(p)||
      /^nuvio-tr\/src\/sites\/[a-zA-Z0-9_.-]+\.js$/.test(p));
}
function validateRules(config){
  if(config?.schema!==1||!Array.isArray(config.migrations)||config.migrations.length>50)throw Error('Invalid migration registry');
  const old=new Set(),ids=new Set();
  const result=config.migrations.map(r=>{
    if(!r||r.approved!==true||r.identityVerified!==true||typeof r.id!=='string'||!/^[a-z0-9._-]{1,80}$/i.test(r.id)||ids.has(r.id))throw Error('Unapproved or invalid migration');
    const from=origin(r.from),to=origin(r.to);
    if(from===to||old.has(from))throw Error('Duplicate migration');
    if(typeof r.evidence!=='string'||!r.evidence.startsWith('https://')||r.evidence.length>1000)throw Error('Missing provider identity evidence');
    const healthPath=r.healthPath;
    if(typeof healthPath!=='string'||!/^\/[a-zA-Z0-9_./-]*$/.test(healthPath)||healthPath.startsWith('//')||healthPath.split('/').some(x=>x==='.'||x==='..')||/\.(?:m3u8?|mpd|mp4|m4a|mp3|webm|mkv|aac|ts|flac|ogg)$/i.test(healthPath))throw Error('Invalid non-media health path');
    if(!Array.isArray(r.files)||!r.files.length||r.files.length>100)throw Error('Missing explicit file list');
    const files=new Map();
    for(const f of r.files){if(!allowedFile(f?.path)||!Number.isInteger(f.count)||f.count<1||f.count>100||files.has(f.path))throw Error('Invalid file/count');files.set(f.path,f.count);}
    old.add(from);ids.add(r.id);
    return {id:r.id,from,to,healthPath,files};
  });
  if(result.some(r=>old.has(r.to)))throw Error('Chained or cyclic migrations must be separate runs');
  return result;
}
function timeout(p,ms){
  let timer;
  return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timeout')),ms)})]).finally(()=>clearTimeout(timer));
}
async function head(base,healthPath){
  const u=new URL(healthPath,origin(base));
  if(u.origin!==base||u.search||u.hash)throw Error('Invalid health path');
  const addrs=await timeout(dns.lookup(u.hostname,{family:4,all:true}),TIMEOUT_MS);
  if(!addrs.length||addrs.some(a=>!publicV4(a.address)))throw Error('No public IPv4 address');
  const pinned=addrs[0].address;
  return new Promise((resolve,reject)=>{
    const req=https.request(u,{method:'HEAD',family:4,autoSelectFamily:false,lookup:(_host,_opts,cb)=>cb(null,pinned,4),
      headers:{'User-Agent':'VadiDomainUpdater/1.0','Connection':'close'}},res=>{
      res.resume();resolve({status:res.statusCode,location:res.headers.location});
    });
    const timer=setTimeout(()=>req.destroy(Error('Timeout')),TIMEOUT_MS);
    req.on('response',()=>clearTimeout(timer));req.on('error',e=>{clearTimeout(timer);reject(e)});req.end();
  });
}
async function checkMigration(rule,request=head){
  let old;
  try{old=await request(rule.from,rule.healthPath)}catch{return {ok:false,reason:'old-unreachable'};}
  if(old.status===200)return {ok:false,reason:'old-reachable'};
  if([301,302,307,308].includes(old.status)){
    let target;try{target=new URL(old.location,rule.from)}catch{return {ok:false,reason:'invalid-redirect'};}
    if(target.origin!==rule.to||target.username||target.password||target.search||target.hash||
      target.pathname!==rule.healthPath)return {ok:false,reason:'unapproved-redirect'};
  }else if(![404,410].includes(old.status)){return {ok:false,reason:'old-http-'+old.status};}
  try{
    const next=await request(rule.to,rule.healthPath);
    return next.status===200?{ok:true,reason:'verified-metadata-head'}:{ok:false,reason:'target-http-'+next.status};
  }catch{return {ok:false,reason:'target-unreachable'};}
}
// Conservative lexical guard: skip comments and quoted/template text. Ambiguous
// declarations fail the explicit file/count gate rather than changing source text.
function nonCodeRanges(text){
  const ranges=[];
  let i=0;
  while(i<text.length){
    const c=text[i],n=text[i+1];let j=i;
    if(c==='/'&&n==='/'){
      j=text.indexOf('\n',i+2);if(j<0)j=text.length;ranges.push([i,j,'comment']);i=j;continue;
    }
    if(c==='/'&&n==='*'){
      j=text.indexOf('*/',i+2);j=j<0?text.length:j+2;ranges.push([i,j,'comment']);i=j;continue;
    }
    if(c==="'"||c==='"'||c.charCodeAt(0)===96){
      j=i+1;while(j<text.length){if(text[j]==='\\'){j+=2;continue;}if(text[j++]===c)break;}
      ranges.push([i,j,'quote']);i=j;continue;
    }
    i++;
  }
  return ranges;
}
// Only straightforward named domain/base literals; never replace all matching URL text.
function declarations(text){
  const out=[],ranges=nonCodeRanges(text);
  const isCode=i=>!ranges.some(([start,end,type])=>i>=start&&i<end&&(type==='comment'||i>start));
  function push(value,start,end){try{const normalized=origin(value);out.push({origin:normalized,start,end,slash:value.endsWith('/')});}catch{}}
  const named=/(?:\bBASE_URL\b\s*[=:]|(?:\bbase\b|["']base["'])\s*:)\s*(['"])(https:\/\/[a-z0-9.-]+\/?)\1/dgi;
  for(const m of text.matchAll(named)){if(!isCode(m.index))continue;push(m[2],m.indices[2][0],m.indices[2][1]);}
  const array=/(?:\bdomains\b|["']domains["'])\s*:\s*\[([^\[\]]*)\]/dgi;
  for(const m of text.matchAll(array)){
    if(!isCode(m.index))continue;
    const body=m[1];
    if(!/^\s*(?:['"]https:\/\/[a-z0-9.-]+\/?['"]\s*(?:,\s*|$))*$/i.test(body))continue;
    for(const q of body.matchAll(/(['"])(https:\/\/[a-z0-9.-]+\/?)\1/dgi)){
      const offset=m.indices[1][0];push(q[2],offset+q.indices[2][0],offset+q.indices[2][1]);
    }
  }
  return out.filter((x,i,a)=>a.findIndex(y=>y.start===x.start&&y.end===x.end)===i).sort((a,b)=>a.start-b.start);
}
async function scan(root){
  const files=new Map();
  async function walk(rel){
    const dir=path.join(root,rel);
    let entries;try{if(!(await fs.lstat(dir)).isDirectory())return;entries=await fs.readdir(dir,{withFileTypes:true});}catch(e){if(e.code==='ENOENT')return;throw e;}
    for(const ent of entries){
      if(ent.isSymbolicLink())continue;
      const p=rel+'/'+ent.name;
      if(ent.isDirectory())await walk(p);
      else if(ent.isFile()&&allowedFile(p))files.set(p,await fs.readFile(path.join(root,p),'utf8'));
    }
  }
  await walk('providers');await walk('nuvio-tr/src/sites');
  try{if((await fs.lstat(path.join(root,'config.json'))).isFile())files.set('config.json',await fs.readFile(path.join(root,'config.json'),'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
  return files;
}
function matchingFiles(files,from){
  const hits=new Map();
  for(const [name,body] of files){const rows=declarations(body).filter(x=>x.origin===from);if(rows.length)hits.set(name,rows);}
  return hits;
}
function plan(files,rule){
  const hits=matchingFiles(files,rule.from);
  if(hits.size!==rule.files.size||[...hits].some(([p,rows])=>rule.files.get(p)!==rows.length))return null;
  const out=new Map();
  for(const [p,rows] of hits){
    let body=files.get(p);
    for(const x of [...rows].reverse())body=body.slice(0,x.start)+rule.to+(x.slash?'/':'')+body.slice(x.end);
    if(body!==files.get(p))out.set(p,body);
  }
  return out;
}
async function apply(root,changes){
  const staged=[];
  try{
    for(const [name,body] of changes){
      const dest=path.join(root,name),stat=await fs.lstat(dest);
      if(!stat.isFile())throw Error('Nonregular target');
      const ext=path.extname(dest);
      const tmp=dest+'.'+crypto.randomUUID()+ext;
      staged.push({dest,tmp,original:await fs.readFile(dest,'utf8'),mode:stat.mode&0o777});
      await fs.writeFile(tmp,body,{flag:'wx',mode:stat.mode&0o777});
      if(ext==='.json')JSON.parse(body);
      else if(spawnSync(process.execPath,['--check',tmp],{stdio:'ignore',timeout:15000}).status!==0)throw Error('Invalid JavaScript after migration');
    }
    for(const entry of staged){await fs.rename(entry.tmp,entry.dest);entry.replaced=true;}
  }catch(e){
    for(const entry of staged.filter(x=>x.replaced))await fs.writeFile(entry.dest,entry.original,{mode:entry.mode});
    throw e;
  }finally{for(const entry of staged)await fs.rm(entry.tmp,{force:true});}
}
async function run({root=ROOT,config,applyChanges=false,request=head,log=console.log}={}){
  const rules=validateRules(config??JSON.parse(await fs.readFile(path.join(root,'sources/domain-migrations.json'),'utf8')));
  const files=await scan(root),changed=new Map();
  for(const rule of rules){
    const updates=plan(files,rule);
    if(!updates){log('[SKIP] '+rule.id+': approved declaration counts do not match');continue;}
    const res=await checkMigration(rule,request);
    if(!res.ok){log('[KEEP] '+rule.id+': '+res.reason);continue;}
    for(const [name,body] of updates){files.set(name,body);changed.set(name,body);}
    log('[READY] '+rule.id+': '+updates.size+' files');
  }
  if(applyChanges&&changed.size)await apply(root,changed);
  log('[DONE] '+files.size+' files scanned; '+rules.length+' approved migrations; '+changed.size+' '+(applyChanges?'updated':'planned')+' files.');
  return {scanned:files.size,approved:rules.length,changed:changed.size};
}
if(require.main===module)run({applyChanges:process.argv.includes('--apply')}).catch(e=>{console.error('[ERROR] '+e.message);process.exitCode=1;});
module.exports={origin,publicV4,validateRules,checkMigration,declarations,plan,scan,run};
