// Extract and execute an obfuscated webpack module from a bundled JS file.
// usage: node tools/deobf.js <file> <moduleId>
const fs = require('fs');

const file = process.argv[2];
const id = process.argv[3];
const src = fs.readFileSync(file, 'utf8');
const start = src.indexOf(id + ':function');
if (start < 0) throw new Error('module not found: ' + id);

// naive brace matcher that skips strings and comments
let i = start + id.length + 1;
let depth = 0, started = false;
const strStops = new Set(['"', "'", '`']);
let outEnd = -1;
while (i < src.length) {
  const ch = src[i];
  if (ch === '"' || ch === "'" || ch === '`') {
    const q = ch;
    i++;
    while (i < src.length) {
      if (src[i] === '\\') { i += 2; continue; }
      if (src[i] === q) { i++; break; }
      i++;
    }
    continue;
  }
  if (ch === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
  if (ch === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 2; continue; }
  if (ch === '{') { depth++; started = true; }
  else if (ch === '}') {
    depth--;
    if (started && depth === 0) { outEnd = i; break; }
  }
  i++;
}
if (outEnd < 0) throw new Error('unmatched braces');
const factorySrc = src.slice(start + id.length + 1, outEnd + 1);
console.log('extracted chars:', factorySrc.length);

if (process.argv.includes('--src')) {
  console.log(factorySrc);
  process.exit(0);
}
const factory = eval('(' + factorySrc + ')');
const mod = { exports: {} };
const stub = new Proxy(function () {}, {
  get: (t, k) => (k === 'default' ? stub : k === '__esModule' ? false : stub),
  apply: () => stub,
});
factory(mod, mod.exports, () => stub);
console.log(JSON.stringify(mod.exports.default || mod.exports, null, 2));
