// Local TLS reverse proxy for mp.kmrijie.com (hosts redirect), logs plaintext
const https = require('https');
const fs = require('fs');
const path = require('path');
const dns = require('dns');

const LOG = path.join(__dirname, '..', 'docs', 'wechat_capture.jsonl');
const KEY = fs.readFileSync(path.join(__dirname, 'tls', 'mp.key'));
const CERT = fs.readFileSync(path.join(__dirname, 'tls', 'mp.crt'));
const HOST = 'mp.kmrijie.com';
const FALLBACK_IP = '139.196.238.204';

function log(obj) {
  fs.appendFileSync(LOG, JSON.stringify(obj) + '\n');
}

dns.resolve4(HOST, (err, addrs) => {
  const upstream = !err && addrs && addrs.length ? addrs[0] : FALLBACK_IP;
  console.log('upstream', HOST, '->', upstream);
  start(upstream);
});

function start(upstream) {
  const server = https.createServer({ key: KEY, cert: CERT }, (req, res) => {
    let reqBody = [];
    req.on('data', c => reqBody.push(c));
    req.on('end', () => {
      const body = Buffer.concat(reqBody);
      log({
        t: new Date().toISOString(),
        kind: 'req',
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: body.toString('utf8').slice(0, 4000),
      });
      const headers = Object.assign({}, req.headers);
      const up = https.request({
        host: upstream,
        port: 443,
        servername: HOST,
        method: req.method,
        path: req.url,
        headers,
      }, upRes => {
        const chunks = [];
        upRes.on('data', c => chunks.push(c));
        upRes.on('end', () => {
          const rb = Buffer.concat(chunks);
          log({
            t: new Date().toISOString(),
            kind: 'resp',
            status: upRes.statusCode,
            headers: upRes.headers,
            body: rb.toString('utf8').slice(0, 4000),
          });
          res.writeHead(upRes.statusCode, upRes.headers);
          res.end(rb);
        });
      });
      up.on('error', e => {
        log({ t: new Date().toISOString(), kind: 'error', error: String(e) });
        res.writeHead(502);
        res.end('upstream error');
      });
      up.end(body);
    });
  });
  server.on('tlsClientError', (e) => log({ t: new Date().toISOString(), kind: 'tls_error', error: String(e) }));
  server.listen(443, '127.0.0.1', () => console.log('listening 127.0.0.1:443'));
}
