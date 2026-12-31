// HMAC-512 + PBKDF2 (BigBullApp uyumlu)

(function(global) {
  'use strict';

  function hmac512(key, message) {
    let block = key.length > 128 ? global.SHA512.hashBytes(key) : key.slice();
    while (block.length < 128) block.push(0);
    const inner = [], outer = [];
    for (let i = 0; i < 128; i++) {
      inner.push(block[i] ^ 0x36);
      outer.push(block[i] ^ 0x5c);
    }
    return global.SHA512.hashBytes(outer.concat(global.SHA512.hashBytes(inner.concat(message))));
  }

  function pbkdf2(password, salt, rounds, size) {
    const seed = salt.slice();
    seed.push(0, 0, 0, 1);
    let u = hmac512(password, seed);
    const out = u.slice();
    for (let i = 1; i < rounds; i++) {
      u = hmac512(password, u);
      for (let j = 0; j < size; j++) out[j] ^= u[j];
    }
    return out.slice(0, size);
  }

  function bytesToHex(bytes) {
    return bytes.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  global.HMAC = { hmac512 };
  global.PBKDF2 = { pbkdf2, bytesToHex };

})(typeof globalThis !== 'undefined' ? globalThis : this);
