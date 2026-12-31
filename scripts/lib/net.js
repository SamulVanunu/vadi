'use strict';
const https = require('https');
const http = require('http');

function request(url, { method = 'GET', timeoutMs = 8000, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    let u; try { u = new URL(url); } catch (e) { return reject(e); }
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, { method, headers: {
      'user-agent': 'Mozilla/5.0 (vadi-domain-finder)',
      'accept': '*/*', ...headers } });
    const t = setTimeout(() => req.destroy(new Error('timeout')), timeoutMs);
    req.on('error', e => { clearTimeout(t); reject(e); });
    req.on('response', res => {
      const status = res.statusCode;
      const location = res.headers['location'] || null;
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { body += c; if (body.length > 200000) res.destroy(); });
      res.on('end', () => { clearTimeout(t); resolve({ status, location, body }); });
      res.resume();
    });
    req.end();
  });
}
module.exports = { request };
