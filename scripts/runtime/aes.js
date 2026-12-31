// AES-256-CBC Decrypt (BigBullApp uyumlu)
// Kaynak: BigBullApp dizipal.js

(function(global) {
  'use strict';

  // Rijndael S-Box ve Inverse S-Box
  const SBOX = new Uint8Array(256);
  const ISBOX = new Uint8Array(256);

  function mul(a, b) {
    let p = 0;
    for (let i = 0; i < 8; i++) {
      if (b & 1) p ^= a;
      const hi = a & 0x80;
      a = (a << 1) & 0xff;
      if (hi) a ^= 0x1b;
      b >>= 1;
    }
    return p;
  }

  function rotl(b, n) {
    return ((b << n) | (b >>> (8 - n))) & 0xff;
  }

  // S-Box oluştur
  for (let x = 0; x < 256; x++) {
    let inv = 0;
    if (x !== 0) {
      inv = 1;
      for (let e = 0; e < 254; e++) inv = mul(inv, x);
    }
    const s = inv ^ rotl(inv, 1) ^ rotl(inv, 2) ^ rotl(inv, 3) ^ rotl(inv, 4) ^ 0x63;
    SBOX[x] = s;
    ISBOX[s] = x;
  }

  // Key expansion
  function expandKey(key) {
    const w = [];
    for (let i = 0; i < 8; i++) {
      w[i] = [key[4*i], key[4*i+1], key[4*i+2], key[4*i+3]];
    }
    let rcon = 1;
    for (let i = 8; i < 60; i++) {
      const t = w[i-1].slice();
      if (i % 8 === 0) {
        t[0] = SBOX[t[1]] ^ rcon;
        t[1] = SBOX[t[2]];
        t[2] = SBOX[t[3]];
        t[3] = SBOX[t[0]];
        rcon = mul(rcon, 2);
      } else if (i % 8 === 4) {
        t[0] = SBOX[t[0]];
        t[1] = SBOX[t[1]];
        t[2] = SBOX[t[2]];
        t[3] = SBOX[t[3]];
      }
      w[i] = [
        w[i-8][0] ^ t[0],
        w[i-8][1] ^ t[1],
        w[i-8][2] ^ t[2],
        w[i-8][3] ^ t[3]
      ];
    }
    const rk = [];
    for (let i = 0; i < 60; i++) rk.push(...w[i]);
    return rk;
  }

  // Tek blok decrypt
  function decryptBlock(rk, block) {
    const s = new Uint8Array(16);
    for (let i = 0; i < 16; i++) s[i] = block[i] ^ rk[224 + i];

    for (let round = 13; round >= 0; round--) {
      const t = s.slice();
      // InvShiftRows
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          s[r + 4*c] = t[r + 4*((c - r + 4) % 4)];
        }
      }
      // InvSubBytes
      for (let i = 0; i < 16; i++) s[i] = ISBOX[s[i]];
      // AddRoundKey
      for (let i = 0; i < 16; i++) s[i] ^= rk[round * 16 + i];
      if (round === 0) break;
      // InvMixColumns
      for (let c = 0; c < 4; c++) {
        const a0 = s[4*c], a1 = s[4*c+1], a2 = s[4*c+2], a3 = s[4*c+3];
        s[4*c]   = mul(a0,14) ^ mul(a1,11) ^ mul(a2,13) ^ mul(a3,9);
        s[4*c+1] = mul(a0,9)  ^ mul(a1,14) ^ mul(a2,11) ^ mul(a3,13);
        s[4*c+2] = mul(a0,13) ^ mul(a1,9)  ^ mul(a2,14) ^ mul(a3,11);
        s[4*c+3] = mul(a0,11) ^ mul(a1,13) ^ mul(a2,9)  ^ mul(a3,14);
      }
    }
    return s;
  }

  // CBC mode decrypt
  function decryptCbc(key, iv, data) {
    const rk = expandKey(key);
    const out = [];
    let prev = iv;

    for (let off = 0; off + 16 <= data.length; off += 16) {
      const block = data.slice(off, off + 16);
      const plain = decryptBlock(rk, block);
      for (let i = 0; i < 16; i++) out.push(plain[i] ^ prev[i]);
      prev = block;
    }

    // PKCS7 unpadding
    const pad = out[out.length - 1];
    if (pad > 0 && pad <= 16) {
      return out.slice(0, out.length - pad);
    }
    return out;
  }

  // Hex string → byte array
  function hexToBytes(hex) {
    const out = [];
    for (let i = 0; i + 1 < hex.length; i += 2) {
      out.push(parseInt(hex.substr(i, 2), 16));
    }
    return out;
  }

  // Byte array → UTF-8 string
  function bytesToUtf8(list) {
    let out = '';
    let i = 0;
    while (i < list.length) {
      const c = list[i++];
      if (c < 128) {
        out += String.fromCharCode(c);
      } else if (c > 191 && c < 224) {
        out += String.fromCharCode(((c & 31) << 6) | (list[i++] & 63));
      } else if (c > 223 && c < 240) {
        out += String.fromCharCode(((c & 15) << 12) | ((list[i++] & 63) << 6) | (list[i++] & 63));
      } else {
        const cp = ((c & 7) << 18) | ((list[i++] & 63) << 12) | ((list[i++] & 63) << 6) | (list[i++] & 63);
        const adj = cp - 0x10000;
        out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 1023));
      }
    }
    return out;
  }

  // Public API
  global.AES = {
    decryptCbc: function(keyHex, ivHex, dataHex) {
      const key = hexToBytes(keyHex);
      const iv = hexToBytes(ivHex);
      const data = hexToBytes(dataHex);
      const plain = decryptCbc(key, iv, data);
      return bytesToUtf8(plain);
    },
    hexToBytes,
    bytesToUtf8
  };

})(typeof globalThis !== 'undefined' ? globalThis : this);
