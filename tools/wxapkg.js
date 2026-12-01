#!/usr/bin/env node
// WeChat 4.x (V1MMWX) wxapkg decrypt + unpack
// usage:
//   node tools/wxapkg.js decrypt <appid> <in.wxapkg> <out.wxapkg>
//   node tools/wxapkg.js unpack <file.wxapkg> <outDir>
//   node tools/wxapkg.js auto <appid> <in.wxapkg> <outDir>

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAGIC = 'V1MMWX';

function aesDecrypt(key, data) {
  const d = crypto.createDecipheriv('aes-256-cbc', key, Buffer.from('the iv: 16 bytes'));
  d.setAutoPadding(false);
  return Buffer.concat([d.update(data), d.final()]);
}

function tryParse(buf) {
  if (buf.length < 18 || buf[0] !== 0xbe || buf[13] !== 0xed) return null;
  const fileCount = buf.readUInt32BE(14);
  if (fileCount < 1 || fileCount > 5000) return null;
  let pos = 18;
  const list = [];
  try {
    for (let i = 0; i < fileCount; i++) {
      if (pos + 4 > buf.length) return null;
      const nameLen = buf.readUInt32BE(pos);
      if (nameLen < 1 || nameLen > 1024 || pos + 4 + nameLen + 8 > buf.length) return null;
      const name = buf.subarray(pos + 4, pos + 4 + nameLen).toString('utf8');
      if (!/^[\x20-\x7e一-龥/@._\-]+$/.test(name)) return null;
      pos += 4 + nameLen;
      const off = buf.readUInt32BE(pos);
      const size = buf.readUInt32BE(pos + 4);
      pos += 8;
      list.push({ name, off, size });
    }
  } catch {
    return null;
  }
  const indexEnd = pos;
  for (const base of [indexEnd, 0]) {
    let ok = true;
    for (const f of list) {
      if (base + f.off + f.size > buf.length) { ok = false; break; }
    }
    if (ok) {
      // extra sanity: first file content should be text-ish
      const f0 = list[0];
      const head = buf.subarray(base + f0.off, base + f0.off + Math.min(64, f0.size));
      const printable = head.filter(b => b === 9 || b === 10 || b === 13 || (b >= 32 && b < 127) || b >= 0xc0).length;
      const score = printable / head.length + (nameExtScore(list));
      return { list, base, indexEnd, score };
    }
  }
  return null;
}

function nameExtScore(list) {
  const exts = ['.js', '.json', '.wxml', '.wxss', '.wxs', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.ttf', '.wasm', '.html', '.css'];
  let good = 0;
  for (const f of list) if (exts.some(e => f.name.toLowerCase().endsWith(e))) good++;
  return good / list.length;
}

function decryptFile(appid, input, output) {
  const buf = fs.readFileSync(input);
  if (buf[0] === 0xbe) {
    fs.writeFileSync(output, buf);
    return { ok: true, variant: 'plain' };
  }
  if (buf.subarray(0, 6).toString() !== MAGIC) {
    return { ok: false, error: 'unknown magic: ' + buf.subarray(0, 8).toString('hex') };
  }
  const key = crypto.pbkdf2Sync(appid, 'saltiest', 1000, 32, 'sha1');
  const attempts = [];
  for (const clen of [1024, 1040]) {
    if (buf.length < 6 + clen) continue;
    let plain = aesDecrypt(key, buf.subarray(6, 6 + clen));
    const pad = plain[plain.length - 1];
    const variants = [];
    if (pad >= 1 && pad <= 16) variants.push({ pad, data: plain.subarray(0, plain.length - pad) });
    variants.push({ pad: 0, data: plain });
    for (const v of variants) {
      for (let xorKey = 0; xorKey < 256; xorKey++) {
        const rest = Buffer.from(buf.subarray(6 + clen));
        for (let i = 0; i < rest.length; i++) rest[i] ^= xorKey;
        const out = Buffer.concat([v.data, rest]);
        const parsed = tryParse(out);
        if (parsed) attempts.push({ clen, pad: v.pad, xorKey, out, score: parsed.score });
      }
    }
  }
  attempts.sort((a, b) => b.score - a.score);
  if (!attempts.length) return { ok: false, error: 'no decryption variant produced a valid 0xBE header' };
  const best = attempts[0];
  fs.writeFileSync(output, best.out);
  return { ok: true, variant: `clen=${best.clen} pad=${best.pad} xor=0x${best.xorKey.toString(16)} score=${best.score.toFixed(2)}`, size: best.out.length };
}

function unpack(input, outDir) {
  const buf = fs.readFileSync(input);
  const parsed = tryParse(buf);
  if (!parsed) return { ok: false, error: 'not a plain 0xBE wxapkg' };
  const { list, base } = parsed;
  let n = 0;
  for (const f of list) {
    let rel = f.name.replace(/\\/g, '/').replace(/^\/+/, '');
    const dest = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf.subarray(base + f.off, base + f.off + f.size));
    n++;
  }
  return { ok: true, files: n };
}

const [cmd, a, b, c] = process.argv.slice(2);
if (cmd === 'decrypt') {
  const r = decryptFile(a, b, c);
  console.log(JSON.stringify(r));
  process.exit(r.ok ? 0 : 1);
} else if (cmd === 'unpack') {
  const r = unpack(a, b);
  console.log(JSON.stringify(r));
  process.exit(r.ok ? 0 : 1);
} else if (cmd === 'auto') {
  const tmp = b + '.plain';
  const d = decryptFile(a, b, tmp);
  if (!d.ok) { console.log(JSON.stringify(d)); process.exit(1); }
  const u = unpack(tmp, c);
  fs.unlinkSync(tmp);
  console.log(JSON.stringify({ decrypt: d, unpack: u }));
  process.exit(u.ok ? 0 : 1);
} else {
  console.log('usage: decrypt <appid> <in> <out> | unpack <in> <dir> | auto <appid> <in> <dir>');
  process.exit(1);
}
