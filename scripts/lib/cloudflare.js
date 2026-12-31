'use strict';
const https = require('https');
const http = require('http');

// BigBullApp'in kullandığı relay mantığı
// 403/503 + "challenge" header → relay'e yönlendir
const RELAY_URL = 'https://relay.bigbullapp.com/fetch'; // BigBullApp relay
const CF_CHALLENGE_PATTERNS = [
  /Just a moment/i,
  /cf-browser/i,
  /challenges\.cloudflare/i,
  /Attention Required/i,
  /Enable JavaScript and cookies/i,
  /challenge-platform/i
];

let gateSeen = false;
let gateDown = 0;

function isCloudflareBlocked(body, status) {
  if (status === 403 || status === 503) return true;
  if (!body) return false;
  const head = String(body).slice(0, 4000);
  return CF_CHALLENGE_PATTERNS.some(p => p.test(head));
}

function request(url, { method = 'GET', timeoutMs = 10000, headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    let u; try { u = new URL(url); } catch (e) { return reject(e); }
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, {
      method,
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'tr-TR,tr;q=0.9,en;q=0.8',
        ...headers
      }
    });
    const t = setTimeout(() => req.destroy(new Error('timeout')), timeoutMs);
    req.on('error', e => { clearTimeout(t); reject(e); });
    if (body) req.write(body);
    req.on('response', res => {
      const status = res.statusCode;
      const location = res.headers['location'] || null;
      let data = '';
      res.setEncoding('utf8');
      res.on('data', c => { data += c; if (data.length > 500000) res.destroy(); });
      res.on('end', () => {
        clearTimeout(t);
        resolve({ status, location, body: data, headers: res.headers });
      });
      res.resume();
    });
    req.end();
  });
}

// Cloudflare-aware fetch: önce direkt dene, 403/503 ise relay'e git
async function siteFetch(url, opts = {}) {
  // Cloudflare koruması olmayan siteler için direkt git
  const direct = await request(url, opts);
  if (!isCloudflareBlocked(direct.body, direct.status)) {
    return direct;
  }
  
  // Cloudflare challenge tespit edildi → relay'e yönlendir
  gateSeen = true;
  if (gateDown) throw new Error(`Relay down: ${gateDown}`);
  
  try {
    const relayRes = await request(RELAY_URL, {
      method: 'POST',
      timeoutMs: 15000,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        u: url,
        m: opts.method || 'GET',
        h: opts.headers || {},
        b: opts.body
      })
    });
    
    if (relayRes.status >= 500) {
      gateDown = relayRes.status;
      throw new Error(`Relay error: ${relayRes.status}`);
    }
    
    return {
      status: 200,
      url,
      body: relayRes.body,
      headers: relayRes.headers
    };
  } catch (e) {
    // Relay başarısız → orijinal hatayı döndür
    return direct;
  }
}

module.exports = { siteFetch, request, isCloudflareBlocked };
