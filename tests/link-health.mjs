import assert from 'node:assert/strict';
import {classify,summarizeAudit,refreshSnapshots} from '../tools/link-health.mjs';
const date='2026-12-30T00:00:00Z',now=new Date('2026-12-31T01:00:00Z');
let n=0;
function eq(a,b){assert.deepEqual(a,b);n++}
const C=(http,exit=0)=>classify({http,exit});
for(const [status,expected] of [[200,'reachable'],[204,'reachable'],[301,'redirect'],[403,'restricted'],[451,'restricted'],[404,'missing'],[410,'missing'],[405,'head-unsupported'],[429,'temporary-error'],[503,'temporary-error'],[0,'unknown']])eq(C(status),expected);
eq(C(200,28),'network-error');
const audit={results:[
 {source:'test:a',order:0,url:'https://example.invalid/a',http:404,exit:0},
 {source:'test:a',order:1,url:'https://example.invalid/b',http:200,exit:0},
 {source:'test:b',order:0,url:'https://example.invalid/b',http:403,exit:0},
]};
const report=summarizeAudit(audit,date,now);
eq(report.stale,true);eq(report.records,3);eq(report.uniqueAddresses,2);eq(report.sourceCount,2);eq(report.reviewCount,2);eq(report.reviewWithHistoricalBackup,1);eq(report.sources[0].primary,'missing');eq(JSON.stringify(report).includes('https://'),false);
assert.throws(()=>summarizeAudit({results:[...audit.results,audit.results[0]]},date,now));n++;
assert.throws(()=>summarizeAudit(audit,'invalid',now));n++;
const registry={repositories:[{id:'sample',repo:'sample',url:'https://example.invalid/manifest.json'}]};
const baseline={repositories:[{repo:'sample',version:'1',entries:[{id:'old',types:['movie'],formats:[],enabled:false,exists:null}],count:1}]};
const fresh=await refreshSnapshots(registry,baseline,null,async()=>new Response(JSON.stringify({version:'2',scrapers:[{id:'new',enabled:true}]})),now);
eq(fresh.repositories[0].version,'2');eq(fresh.repositories[0].lastGoodAt,now.toISOString());eq(fresh.repositories[0].refreshStatus,'fresh');
const later=new Date('2027-01-01T01:00:00Z');
const failed=await refreshSnapshots(registry,baseline,fresh,async()=>new Response(null,{status:503}),later);
eq(failed.repositories[0].version,'2');eq(failed.repositories[0].entries[0].id,'new');eq(failed.repositories[0].lastGoodAt,now.toISOString());eq(failed.repositories[0].refreshStatus,'stale');eq(failed.checkedAt,later.toISOString());
console.log(n+' link-health checks passed');
