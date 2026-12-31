'use strict';
const net = require('net');

function origin(value) {
  if (typeof value !== 'string' || value.length > 300) throw new Error('Invalid origin');
  const u = new URL(value);
  if (u.protocol !== 'https:' || u.username || u.password || u.port ||
      u.pathname !== '/' || u.search || u.hash || net.isIP(u.hostname) ||
      !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(u.hostname) ||
      /\.(?:local|localhost|internal|test|invalid|example|onion)$/i.test(u.hostname))
    throw new Error('Invalid public HTTPS origin');
  return u.origin;
}
const tryOrigin = v => { try { return origin(v); } catch { return null; } };

function countDeclarations(text, fromOrigin) {
  let n = 0;
  const esc = fromOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // "base": "https://..." (JSON) VEYA base = "https://..." (JS) VEYA BASE_URL = "..."
  const re = new RegExp(`['"]?base['"]?\\s*:\\s*['"]${esc}\\/?['"]|BASE_URL\\s*[=:]\\s*['"]${esc}\\/?['"]`, 'gi');
  for (const m of text.matchAll(re)) n++;
  // domains[] array
  for (const a of text.matchAll(/(?:\bdomains\b|["']domains["'])\s*:\s*\[([^\[\]]*)\]/gi)) {
    for (const q of a[1].matchAll(/['"]https:\/\/[a-z0-9.-]+\/?['"]/gi)) {
      if (q[0].replace(/['"]/g,'').replace(/\/$/,'') === fromOrigin) n++;
    }
  }
  return n;
}
module.exports = { origin, tryOrigin, countDeclarations };
