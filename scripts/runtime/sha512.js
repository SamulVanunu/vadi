// SHA-512 (BigBullApp uyumlu)

(function(global) {
  'use strict';

  function add(a, b) {
    const lo = a[1] + b[1];
    const carry = Math.floor(lo / 4294967296);
    const loR = lo % 4294967296;
    const hi = (a[0] + b[0] + carry) % 4294967296;
    return [hi, loR];
  }

  function or(a, b) { return [(a[0] | b[0]) >>> 0, (a[1] | b[1]) >>> 0]; }
  function xor(a, b) { return [(a[0] ^ b[0]) >>> 0, (a[1] ^ b[1]) >>> 0]; }
  function rotr(a, n) {
    const hi = a[0], lo = a[1];
    if (n === 32) return [lo, hi];
    if (n < 32) return [((hi >>> n) | (lo << (32 - n))) >>> 0, ((lo >>> n) | (hi << (32 - n))) >>> 0];
    const m = n - 32;
    return [((lo >>> m) | (hi << (32 - m))) >>> 0, ((hi >>> m) | (lo << (32 - m))) >>> 0];
  }
  function shr(a, n) {
    const hi = a[0], lo = a[1];
    if (n >= 64) return [0, 0];
    if (n === 32) return [0, hi];
    if (n < 32) return [hi >>> n, ((lo >>> n) | (hi << (32 - n))) >>> 0];
    return [0, hi >>> (n - 32)];
  }

  const sigma0 = x => xor(xor(rotr(x, 1), rotr(x, 8)), shr(x, 7));
  const sigma1 = x => xor(xor(rotr(x, 19), rotr(x, 61)), shr(x, 6));
  const bigSigma0 = x => xor(xor(rotr(x, 28), rotr(x, 34)), rotr(x, 39));
  const bigSigma1 = x => xor(xor(rotr(x, 14), rotr(x, 18)), rotr(x, 41));

  const K512 = [
    [0x428a2f98,0xd728ae22],[0x71374491,0x23ef65cd],[0xb5c0fbcf,0xec4d3b2f],[0xe9b5dba5,0x8189dbbc],
    [0x3956c25b,0xf348b538],[0x59f111f1,0xb605d019],[0x923f82a4,0xaf194f9b],[0xab1c5ed5,0xda6d8118],
    [0xd807aa98,0xa3030242],[0x12835b01,0x45706fbe],[0x243185be,0x4ee4b28c],[0x550c7dc3,0xd5ffb4e2],
    [0x72be5d74,0xf27b896f],[0x80deb1fe,0x3b1696b1],[0x9bdc06a7,0x25c71235],[0xc19bf174,0xcf692694],
    [0xe49b69c1,0x9ef14ad2],[0xefbe4786,0x384f25e3],[0x0fc19dc6,0x8b8cd5b5],[0x240ca1cc,0x77ac9c65],
    [0x2de92c6f,0x592b0275],[0x4a7484aa,0x6ea6e483],[0x5cb0a9dc,0xbd41fbd4],[0x76f988da,0x831153b5],
    [0x983e5152,0xee66dfab],[0xa831c66d,0x2db43210],[0xb00327c8,0x98fb213f],[0xbf597fc7,0xbeef0ee4],
    [0xc6e00bf3,0x3da88fc2],[0xd5a79147,0x930aa725],[0x06ca6351,0xe003826f],[0x14292967,0x0a0e6e70],
    [0x27b70a85,0x46d22ffc],[0x2e1b2138,0x5c26c926],[0x4d2c6dfc,0x5ac42aed],[0x53380d13,0x9d95b3df],
    [0x650a7354,0x8baf63de],[0x766a0abb,0x3c77b2a8],[0x81c2c92e,0x47edaee6],[0x92722c85,0x1482353b],
    [0xa2bfe8a1,0x4cf10364],[0xa81a664b,0xbc423001],[0xc24b8b70,0xd0f89791],[0xc76c51a3,0x0654be30],
    [0xd192e819,0xd6ef5218],[0xd6990624,0x5565a910],[0xf40e3585,0x5771202a],[0x106aa070,0x32bbd1b8],
    [0x19a4c116,0xb8d2d0c8],[0x1e376c08,0x5141ab53],[0x2748774c,0xdf8eeb99],[0x34b0bcb5,0xe19b48a8],
    [0x391c0cb3,0xc5c95a63],[0x4ed8aa4a,0xe3418acb],[0x5b9cca4f,0x7763e373],[0x682e6ff3,0xd6b2b8a3],
    [0x748f82ee,0x5defb2fc],[0x78a5636f,0x43172f60],[0x84c87814,0xa1f0ab72],[0x8cc70208,0x1a6439ec],
    [0x90befffa,0x23631e28],[0xa4506ceb,0xde82bde9],[0xbef9a3f7,0xb2c67915],[0xc67178f2,0xe372532b],
    [0xca273ece,0xea26619c],[0xd186b8c7,0x21c0c207],[0xeada7dd6,0xcde0eb1e],[0xf57d4f7f,0xee6ed178],
    [0x06f067aa,0x72176fba],[0x0a637dc5,0xa2c898a6],[0x113f9804,0xbef90dae],[0x1b710b35,0x131c471b],
    [0x28db77f5,0x23047d84],[0x32caab7b,0x40c72493],[0x3c9ebe0a,0x15c9bebc],[0x431d67c4,0x9c100d4c],
    [0x4cc5d4be,0xcb3e42b6],[0x597f299c,0xfc657e2a],[0x5fcb6fab,0x3ad6faec],[0x6c44198c,0x4a475817]
  ];

  const IV512 = [
    [0x6a09e667,0xf3bcc908],[0xbb67ae85,0x84caa73b],
    [0x3c6ef372,0xfe94f82b],[0xa54ff53a,0x5f1d36f1],
    [0x510e527f,0xade682d1],[0x9b05688c,0x2b3e6c1f],
    [0x1f83d9ab,0xfb41bd6b],[0x5be0cd19,0x137e2179]
  ];

  function sha512(msg) {
    const bitLenHi = Math.floor((msg.length * 8) / 4294967296);
    const bitLenLo = (msg.length * 8) % 4294967296;
    msg.push(0x80);
    while (msg.length % 128 !== 112) msg.push(0);
    msg.push(0,0,0,0,0,0,0,0,
      (bitLenHi>>>24)&255,(bitLenHi>>>16)&255,(bitLenHi>>>8)&255,bitLenHi&255,
      (bitLenLo>>>24)&255,(bitLenLo>>>16)&255,(bitLenLo>>>8)&255,bitLenLo&255);

    const h = IV512.map(x => x.slice());
    const w = [];

    for (let off = 0; off < msg.length; off += 128) {
      for (let t = 0; t < 16; t++) {
        const p = off + t * 8;
        w[t] = [
          ((msg[p]<<24)|(msg[p+1]<<16)|(msg[p+2]<<8)|msg[p+3]) >>> 0,
          ((msg[p+4]<<24)|(msg[p+5]<<16)|(msg[p+6]<<8)|msg[p+7]) >>> 0
        ];
      }
      for (let t = 16; t < 80; t++) {
        w[t] = add(add(sigma1(w[t-2]), w[t-7]), add(sigma0(w[t-15]), w[t-16]));
      }

      let a=h[0].slice(),b=h[1].slice(),c=h[2].slice(),d=h[3].slice();
      let e=h[4].slice(),f=h[5].slice(),g=h[6].slice(),hh=h[7].slice();

      for (let t = 0; t < 80; t++) {
        const ch = xor([e[0]&f[0],e[1]&f[1]], [~e[0]&g[0],~e[1]&g[1]]);
        const maj = xor(xor([a[0]&b[0],a[1]&b[1]],[a[0]&c[0],a[1]&c[1]]),[b[0]&c[0],b[1]&c[1]]);
        const t1 = add(add(add(hh,bigSigma1(e)),add(ch,K512[t])),w[t]);
        const t2 = add(bigSigma0(a),maj);
        hh=g; g=f; f=e; e=add(d,t1); d=c; c=b; b=a; a=add(t1,t2);
      }

      h[0]=add(h[0],a); h[1]=add(h[1],b); h[2]=add(h[2],c); h[3]=add(h[3],d);
      h[4]=add(h[4],e); h[5]=add(h[5],f); h[6]=add(h[6],g); h[7]=add(h[7],hh);
    }

    const out = [];
    for (let i = 0; i < 8; i++) {
      out.push((h[i][0]>>>24)&255,(h[i][0]>>>16)&255,(h[i][0]>>>8)&255,h[i][0]&255);
      out.push((h[i][1]>>>24)&255,(h[i][1]>>>16)&255,(h[i][1]>>>8)&255,h[i][1]&255);
    }
    return out;
  }

  function stringToBytes(str) {
    const out = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 128) out.push(c);
      else if (c < 2048) { out.push(192|(c>>6), 128|(c&63)); }
      else if (c < 55296 || c >= 57344) { out.push(224|(c>>12), 128|((c>>6)&63), 128|(c&63)); }
      else {
        i++;
        const c2 = str.charCodeAt(i);
        const cp = ((c & 1023) << 10) | (c2 & 1023) | 0x10000;
        out.push(240|(cp>>18), 128|((cp>>12)&63), 128|((cp>>6)&63), 128|(cp&63));
      }
    }
    return out;
  }

  global.SHA512 = {
    hash: function(str) { return sha512(stringToBytes(str)); },
    hashBytes: function(bytes) { return sha512(bytes.slice()); }
  };

})(typeof globalThis !== 'undefined' ? globalThis : this);
