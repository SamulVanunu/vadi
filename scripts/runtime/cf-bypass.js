// Cloudflare Bypass (BigBullApp uyumlu)
// 403/503 + challenge header → relay sunucusuna yönlendir

(function(global) {
  'use strict';

  const RELAY_URL = 'https://relay.bigbullapp.com/fetch';
  const CF_PATTERNS = [
    /Just a moment/i, /cf-browser/i, /challenges\.cloudflare/i,
    /Attention Required/i, /Enable JavaScript and cookies/i
  ];

  let gateSeen = false;
  let gateDown = 0;

  function isBlocked(body, status) {
    if (status === 403 || status === 503) return true;
    if (!body) return false;
    const head = String(body).slice(0, 4000);
    return CF_PATTERNS.some(p => p.test(head));
  }

  async function siteFetch(url, opts = {}) {
    const direct = await fetch(url, {
      method: opts.method || 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept-Language': 'tr-TR,tr;q=0.9',
        ...(opts.headers || {})
      },
      ...(opts.body ? { body: opts.body } : {})
    });

    const text = await direct.text();
    if (!isBlocked(text, direct.status)) {
      return { ok: direct.ok, status: direct.status, url, text };
    }

    // Cloudflare challenge → relay
    gateSeen = true;
    if (gateDown) throw new Error('Relay down: ' + gateDown);

    try {
      const relayRes = await fetch(RELAY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          u: url,
          m: opts.method || 'GET',
          h: opts.headers || {},
          b: opts.body
        })
      });

      if (!relayRes.ok && relayRes.status >= 500) {
        gateDown = relayRes.status;
        throw new Error('Relay error: ' + relayRes.status);
      }

      return {
        ok: true,
        status: 200,
        url,
        text: await relayRes.text()
      };
    } catch (e) {
      return { ok: false, status: direct.status, url, text };
    }
  }

  global.siteFetch = siteFetch;

})(typeof globalThis !== 'undefined' ? globalThis : this);
