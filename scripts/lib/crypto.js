'use strict';
const crypto = require('crypto');

// AES-256-CBC decrypt (BigBullApp uyumlu)
function aesDecrypt(encrypted, keyHex, ivHex) {
  const key = Buffer.from(keyHex, 'hex');
  const iv = Buffer.from(ivHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final()
  ]);
  return decrypted;
}

// SHA-512 hash
function sha512(data) {
  return crypto.createHash('sha512').update(data).digest('hex');
}

// HMAC-512
function hmac512(key, data) {
  return crypto.createHmac('sha512', key).update(data).digest('hex');
}

// PBKDF2 key derivation (BigBullApp uyumlu)
function pbkdf2(password, salt, iterations, keyLen) {
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(password, salt, iterations, keyLen, 'sha512', (err, key) => {
      if (err) reject(err);
      else resolve(key.toString('hex'));
    });
  });
}

// Base64 decode
function b64Decode(str) {
  return Buffer.from(str, 'base64');
}

// Hex string → bytes
function hexToBytes(hex) {
  return Buffer.from(hex, 'hex');
}

module.exports = { aesDecrypt, sha512, hmac512, pbkdf2, b64Decode, hexToBytes };
