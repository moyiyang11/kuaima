// Web Crypto + BigInt RSA-PKCS1-v1_5 helpers for Cloudflare Workers (zero Node.js polyfills)

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toHexUpper(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function sortKeys(o) {
  const out = {};
  for (const k of Object.keys(o).sort()) out[k] = o[k];
  return out;
}

export function randomAlphaNum(len = 32) {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const rand = new Uint8Array(len);
  crypto.getRandomValues(rand);
  let out = '';
  for (let i = 0; i < len; i++) out += chars[rand[i] % chars.length];
  return out;
}

export function randomHex(byteLen = 16) {
  const rand = new Uint8Array(byteLen);
  crypto.getRandomValues(rand);
  return Array.from(rand)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function makeSign(params, secret) {
  const bizBody = JSON.stringify(sortKeys(params));
  const randomStr = randomHex(16);
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(`bizBody=${bizBody}&randomStr=${randomStr}&key=${secret}`)
  );
  return { bizBody, randomStr, sign: toHexUpper(sig) };
}

export async function aesEncrypt(text, keyStr, ivStr) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(keyStr),
    { name: 'AES-CBC' },
    false,
    ['encrypt']
  );
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-CBC', iv: encoder.encode(ivStr) },
    key,
    encoder.encode(text)
  );
  return bytesToBase64(new Uint8Array(encrypted));
}

export async function aesDecrypt(b64, keyStr, ivStr) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(keyStr),
    { name: 'AES-CBC' },
    false,
    ['decrypt']
  );
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-CBC', iv: encoder.encode(ivStr) },
    key,
    base64ToBytes(b64)
  );
  return decoder.decode(decrypted);
}

// Parse DER length at offset, returning { len, next }
function readDerLen(bytes, offset) {
  const first = bytes[offset];
  if ((first & 0x80) === 0) return { len: first, next: offset + 1 };
  const numBytes = first & 0x7f;
  let len = 0;
  for (let i = 0; i < numBytes; i++) len = (len << 8) | bytes[offset + 1 + i];
  return { len, next: offset + 1 + numBytes };
}

function bytesToBigInt(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return BigInt('0x' + (hex || '0'));
}

function modPow(base, exp, mod) {
  let res = 1n;
  let b = base % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) res = (res * b) % mod;
    e >>= 1n;
    b = (b * b) % mod;
  }
  return res;
}

// Extract RSA modulus n and exponent e from X.509 SPKI base64
function parseSpkiRsaKey(spkiB64) {
  const der = base64ToBytes(spkiB64);
  let pos = 0;
  // Outer SEQUENCE
  if (der[pos++] !== 0x30) throw new Error('Invalid SPKI');
  pos = readDerLen(der, pos).next;
  // AlgorithmIdentifier SEQUENCE (skip)
  if (der[pos++] !== 0x30) throw new Error('Invalid AlgorithmIdentifier');
  const algLen = readDerLen(der, pos);
  pos = algLen.next + algLen.len;
  // BIT STRING
  if (der[pos++] !== 0x03) throw new Error('Invalid BIT STRING');
  pos = readDerLen(der, pos).next;
  pos += 1; // unused bits byte (0x00)
  // Inner RSAPublicKey SEQUENCE
  if (der[pos++] !== 0x30) throw new Error('Invalid RSAPublicKey');
  pos = readDerLen(der, pos).next;
  // Modulus INTEGER
  if (der[pos++] !== 0x02) throw new Error('Invalid modulus');
  const nLen = readDerLen(der, pos);
  const nBytes = der.slice(nLen.next, nLen.next + nLen.len);
  pos = nLen.next + nLen.len;
  // Exponent INTEGER
  if (der[pos++] !== 0x02) throw new Error('Invalid exponent');
  const eLen = readDerLen(der, pos);
  const eBytes = der.slice(eLen.next, eLen.next + eLen.len);

  const trimmedN = nBytes[0] === 0 ? nBytes.slice(1) : nBytes;
  return {
    n: bytesToBigInt(trimmedN),
    e: bytesToBigInt(eBytes),
    k: trimmedN.length,
  };
}

// RSAES-PKCS1-v1_5 encryption matching crypto.constants.RSA_PKCS1_PADDING
export function rsaEncryptPkcs1(text, spkiB64) {
  const { n, e, k } = parseSpkiRsaKey(spkiB64);
  const msg = encoder.encode(text);
  const psLen = k - msg.length - 3;
  if (psLen < 8) throw new Error('Message too long for RSA key');

  const em = new Uint8Array(k);
  em[0] = 0x00;
  em[1] = 0x02;
  // Non-zero random padding bytes
  let filled = 0;
  while (filled < psLen) {
    const buf = new Uint8Array(psLen - filled);
    crypto.getRandomValues(buf);
    for (const b of buf) {
      if (b !== 0 && filled < psLen) {
        em[2 + filled] = b;
        filled++;
      }
    }
  }
  em[2 + psLen] = 0x00;
  em.set(msg, 3 + psLen);

  const m = bytesToBigInt(em);
  const c = modPow(m, e, n);
  let hex = c.toString(16).padStart(k * 2, '0');
  const out = new Uint8Array(k);
  for (let i = 0; i < k; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytesToBase64(out);
}
