'use strict';
const { request } = require('./net');
const norm = s => (s||'').toLowerCase().replace(/[^a-z0-9]/g,'');

async function identityOk(candidateOrigin, brand, healthPath) {
  const root = await request(candidateOrigin + '/').catch(()=>null);
  if (!root || root.status !== 200) return { ok:false, why:'root-not-200' };
  const hay = norm(root.body);
  const inTitle = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(root.body);
  const titleHay = norm(inTitle && inTitle[1]);
  const brandHit = titleHay.includes(brand) || hay.includes(brand);
  const robots = await request(candidateOrigin + (healthPath||'/robots.txt')).catch(()=>null);
  const sig = robots && (robots.status===200 || robots.status===404);
  return { ok: brandHit && sig, brandHit, hasRobots: !!sig, evidence: candidateOrigin + '/' };
}
module.exports = { identityOk };
