// 按小程序协议构造一次真实请求，验证签名/加密/响应封装
// usage: node tools/probe.js [path] [jsonData]
const crypto = require('crypto');

const APPID = 'wx0814a41241a3e6e8';
const SECRET = '421dfe9afd30d6963c11ab81916f9369';
const PUBLIC_KEY = 'MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCM1cyA7ZSrVScn9TqGsP2TEuhY/wytOTS6Cg2wwz7nSwG8e2GrnF1jtBC022/0KhiF9V0d8Vyb5X+Wzj/SAxtvCYcObimYJh8xeeAYnOYn6Q+F4wxl8btx6AAceL2euvDbRlE6VubooNxfsV/O5ixGrvNMMoFvFQo0f8eFCAVtvwIDAQAB';
const BASE = 'https://mp.kmrijie.com';
const IV = 'c558Gq0YQK2QUlMc';

const PATH = process.argv[2] || '/gateway/kuaima-login/common/login-config';
const DATA = JSON.parse(process.argv[3] || '{}');

function sortKeys(o) {
  const out = {};
  for (const k of Object.keys(o).sort()) out[k] = o[k];
  return out;
}
function randomStr() {
  return crypto.randomBytes(16).toString('hex');
}
function makeSign(params) {
  const sorted = sortKeys(params);
  const bizBody = JSON.stringify(sorted);
  const rand = randomStr();
  const base = `bizBody=${bizBody}&randomStr=${rand}`;
  const sign = crypto.createHmac('sha256', SECRET).update(base + '&key=' + SECRET).digest('hex').toUpperCase();
  return { bizBody, randomStr: rand, sign };
}
function rsaEncrypt(text) {
  const pem = '-----BEGIN PUBLIC KEY-----\n' + PUBLIC_KEY.match(/.{1,64}/g).join('\n') + '\n-----END PUBLIC KEY-----';
  return crypto.publicEncrypt({ key: pem, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(text, 'utf8')).toString('base64');
}
function aesDecrypt(b64, key) {
  const d = crypto.createDecipheriv('aes-256-cbc', Buffer.from(key, 'utf8'), Buffer.from(IV, 'utf8'));
  return Buffer.concat([d.update(Buffer.from(b64, 'base64')), d.final()]).toString('utf8');
}
function aesEncrypt(text, key) {
  const c = crypto.createCipheriv('aes-256-cbc', Buffer.from(key, 'utf8'), Buffer.from(IV, 'utf8'));
  return Buffer.concat([c.update(Buffer.from(text, 'utf8')), c.final()]).toString('base64');
}

(async () => {
  const E = Array.from({ length: 32 }, () => '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 62)]).join('');
  const payload = sortKeys(Object.assign({ globalCurrentPosition: {} }, DATA));
  const body = makeSign(payload);
  const headers = {
    'content-type': 'application/json',
    Authorization: process.env.TOKEN ? 'Bearer ' + process.env.TOKEN : '',
    operateSystem: 'WINDOWS',
    platformType: 'WXMINI',
    platformVersion: 'Windows 10 x64',
    miniVersion: '4.1.15.13',
    miniAppVersion: '7.0.5',
    miniAppId: APPID,
    brand: 'microsoft',
    model: 'microsoft',
    kmk: rsaEncrypt(E),
    appSource: 'KMRJ',
    ssid: '',
    bssid: '',
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36 MicroMessenger/7.0.20.1781(0x6700143B) NetType/WIFI MiniProgramEnv/Windows WindowsWechat/WMPF WindowsWechat(0x63090a13) UnifiedPCWindowsWechat(0xf2541f0d) XWEB/25715',
    referer: 'https://servicewechat.com/wx0814a41241a3e6e8/170/page-frame.html',
    'xweb_xhr': '1',
  };
  const wireBody = process.env.SECURE === '1'
    ? JSON.stringify({ data: aesEncrypt(JSON.stringify(body), E) })
    : JSON.stringify(body);
  console.log('POST', BASE + PATH, process.env.SECURE === '1' ? '(AES)' : '');
  console.log('body:', wireBody.slice(0, 200));
  const res = await fetch(BASE + PATH, { method: 'POST', headers, body: wireBody });
  const text = await res.text();
  console.log('status:', res.status, res.headers.get('content-type'));
  console.log('raw:', text.slice(0, 1200));
  try {
    let j = JSON.parse(text);
    if (j.encryption === 1 && j.results) {
      j = JSON.parse(aesDecrypt(j.results, E));
      console.log('decrypted:', JSON.stringify(j).slice(0, 4000));
    }
  } catch (e) {
    console.log('parse error:', e.message);
  }
})();
