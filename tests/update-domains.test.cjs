'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {origin,publicV4,validateRules,checkMigration,declarations,plan,run}=require('../scripts/update-domains.js');
const raw={id:'fixture',from:'https://old.example.com',to:'https://new.example.com',approved:true,identityVerified:true,evidence:'https://example.com/announcement',healthPath:'/',files:[{path:'providers/example.js',count:1}]};
const registry=(r=raw)=>({schema:1,migrations:[r]});
const rule=validateRules(registry())[0];
const result=async (responses)=>{const calls=[];const out=await checkMigration(rule,async (base,p)=>{calls.push([base,p]);const value=responses.shift();if(value instanceof Error)throw value;return value;});return {out,calls};};
test('only canonical public TLS origins',()=>{assert.equal(origin('https://www.old.example.com/'),'https://www.old.example.com');for(const o of ['http://old.example.com','https://127.0.0.1','https://user@old.example.com','https://host.local','https://old.example.com/video.mp4','https://old.example.com?x=1'])assert.throws(()=>origin(o));});
test('private and special-use IPv4 rejected',()=>{for(const ip of ['127.0.0.1','10.0.0.1','169.254.169.254','192.168.1.1','100.64.0.1','224.0.0.1','192.0.2.1','203.0.113.1','::1'])assert.equal(publicV4(ip),false);assert.equal(publicV4('8.8.8.8'),true);});
test('registry requires explicit approval and exact files',()=>{for(const r of [{...raw,approved:false},{...raw,identityVerified:false},{...raw,files:[{path:'../x.js',count:1}]},{...raw,healthPath:'/video.mp4'},{...raw,healthPath:'//other.com'},{...raw,files:[{path:'providers/example.js',count:0}]}])assert.throws(()=>validateRules(registry(r)));});
test('reject chained migrations',()=>{assert.throws(()=>validateRules({schema:1,migrations:[raw,{...raw,id:'another',from:raw.to,to:'https://third.example.com'}]}));});
test('healthy existing address unchanged',async()=>{const x=await result([{status:200}]);assert.equal(x.out.ok,false);assert.equal(x.calls.length,1);});
test('approved redirect confirmed',async()=>{const x=await result([{status:301,location:raw.to+'/'},{status:200}]);assert.equal(x.out.ok,true);assert.deepEqual(x.calls,[[raw.from,'/'],[raw.to,'/']]);});
test('unapproved redirect never followed',async()=>{const x=await result([{status:302,location:'https://unrelated.example.com/'}]);assert.equal(x.out.reason,'unapproved-redirect');assert.equal(x.calls.length,1);});
test('corporate path redirect not treated as replacement',async()=>{const x=await result([{status:301,location:raw.to+'/corporate'}]);assert.equal(x.out.ok,false);assert.equal(x.calls.length,1);});
test('404 uses only approved target',async()=>{const x=await result([{status:404},{status:200}]);assert.equal(x.out.ok,true);assert.deepEqual(x.calls.map(c=>c[0]),[raw.from,raw.to]);});
test('403/429/503 never trigger replacement',async()=>{for(const status of [403,429,503]){const x=await result([{status}]);assert.equal(x.out.ok,false);assert.equal(x.calls.length,1);}});
test('network timeout preserves old domain',async()=>{const x=await result([new Error('timeout')]);assert.equal(x.out.reason,'old-unreachable');assert.equal(x.calls.length,1);});
test('target failure or redirect does not change address',async()=>{for(const x of [{status:404},{status:301,location:'https://unknown.example.com/'},new Error('timeout')])assert.equal((await result([{status:410},x])).out.ok,false);});
test('only known domain declarations match',()=>{const s="const BASE_URL = 'https://old.example.com/'; const x={domains:['https://old.example.com'],base:'https://old.example.com'};const logo='https://old.example.com/logo.png';const api='https://old.example.com';";assert.equal(declarations(s).length,3);});
test('comments and embedded strings ignored',()=>{const s="// BASE_URL = 'https://old.example.com'\nconst x=\"BASE_URL = 'https://old.example.com'\";\nconst y={\"domains\":[\"https://old.example.com\"]};";assert.equal(declarations(s).length,1);});
test('exact approved counts avoid unrelated replacements',()=>{const files=new Map([['providers/example.js',"const BASE_URL='https://old.example.com/';const api='https://old.example.com';"]]);const p=plan(files,rule);assert.equal(p.get('providers/example.js'),"const BASE_URL='https://new.example.com/';const api='https://old.example.com';");assert.equal(plan(new Map([...files,['config.json','{"domains":["https://old.example.com"]}']]),rule),null);});
test('newly added undeclared mirror does not silently get rewritten',()=>{const files=new Map([['providers/example.js',"const x={domains:['https://old.example.com','https://old.example.com']};"]]);assert.equal(plan(files,rule),null);});
test('empty registry, dry-run and apply inside fixture',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'domain-test-'));
 try{
  await fs.mkdir(path.join(root,'providers'));const dest=path.join(root,'providers/example.js');const before="const BASE_URL='https://old.example.com';\n";await fs.writeFile(dest,before);
  let calls=0;const request=async base=>{calls++;return base===raw.from?{status:301,location:raw.to+'/'}:{status:200};};
  assert.deepEqual(await run({root,config:{schema:1,migrations:[]},request,log:()=>{}}),{scanned:1,approved:0,changed:0});assert.equal(calls,0);
  const dry=await run({root,config:registry(),request,log:()=>{}});assert.equal(dry.changed,1);assert.equal(await fs.readFile(dest,'utf8'),before);
  const live=await run({root,config:registry(),request,applyChanges:true,log:()=>{}});assert.equal(live.changed,1);assert.equal(await fs.readFile(dest,'utf8'),before.replace(raw.from,raw.to));
  const repeated=await run({root,config:registry(),request,applyChanges:true,log:()=>{}});assert.equal(repeated.changed,0);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
