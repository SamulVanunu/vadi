// Base64 Decode (BigBullApp uyumlu)

(function(global) {
  'use strict';

  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  function b64Decode(str) {
    const s = String(str || '').replace(/[^A-Za-z0-9+/=]/g, '');
    const out = [];
    for (let i = 0; i < s.length; i += 4) {
      const a = B64.indexOf(s.charAt(i));
      const b = B64.indexOf(s.charAt(i+1));
      const c = B64.indexOf(s.charAt(i+2));
      const d = B64.indexOf(s.charAt(i+3));
      if (a < 0 || b < 0) break;
      out.push((a << 2) | (b >> 4));
      if (c > -1 && c !== 64) out.push(((b & 15) << 4) | (c >> 2));
      if (d > -1 && d !== 64) out.push(((c & 3) << 6) | d);
    }
    return out;
  }

  function bytesToUtf8(list) {
    let out = '';
    let i = 0;
    while (i < list.length) {
      const c = list[i++];
      if (c < 128) out += String.fromCharCode(c);
      else if (c > 191 && c < 224) out += String.fromCharCode(((c & 31) << 6) | (list[i++] & 63));
      else if (c > 223 && c < 240) out += String.fromCharCode(((c & 15) << 12) | ((list[i++] & 63) << 6) | (list[i++] & 63));
      else {
        const cp = ((c & 7) << 18) | ((list[i++] & 63) << 12) | ((list[i++] & 63) << 6) | (list[i++] & 63);
        const adj = cp - 0x10000;
        out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 1023));
      }
    }
    return out;
  }

  global.B64 = { decode: b64Decode, bytesToUtf8 };

})(typeof globalThis !== 'undefined' ? globalThis : this);
