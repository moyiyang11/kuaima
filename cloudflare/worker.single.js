// Cloudflare Worker 单文件版（可直接复制到 Cloudflare 网页版编辑器部署）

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

function sortKeys(o) {
  const out = {};
  for (const k of Object.keys(o).sort()) out[k] = o[k];
  return out;
}

function randomAlphaNum(len = 32) {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const rand = new Uint8Array(len);
  crypto.getRandomValues(rand);
  let out = '';
  for (let i = 0; i < len; i++) out += chars[rand[i] % chars.length];
  return out;
}

function randomHex(byteLen = 16) {
  const rand = new Uint8Array(byteLen);
  crypto.getRandomValues(rand);
  return Array.from(rand)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function makeSign(params, secret) {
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

async function aesEncrypt(text, keyStr, ivStr) {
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

async function aesDecrypt(b64, keyStr, ivStr) {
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

function parseSpkiRsaKey(spkiB64) {
  const der = base64ToBytes(spkiB64);
  let pos = 0;
  if (der[pos++] !== 0x30) throw new Error('Invalid SPKI');
  pos = readDerLen(der, pos).next;
  if (der[pos++] !== 0x30) throw new Error('Invalid AlgorithmIdentifier');
  const algLen = readDerLen(der, pos);
  pos = algLen.next + algLen.len;
  if (der[pos++] !== 0x03) throw new Error('Invalid BIT STRING');
  pos = readDerLen(der, pos).next;
  pos += 1;
  if (der[pos++] !== 0x30) throw new Error('Invalid RSAPublicKey');
  pos = readDerLen(der, pos).next;
  if (der[pos++] !== 0x02) throw new Error('Invalid modulus');
  const nLen = readDerLen(der, pos);
  const nBytes = der.slice(nLen.next, nLen.next + nLen.len);
  pos = nLen.next + nLen.len;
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

function rsaEncryptPkcs1(text, spkiB64) {
  const { n, e, k } = parseSpkiRsaKey(spkiB64);
  const msg = encoder.encode(text);
  const psLen = k - msg.length - 3;
  if (psLen < 8) throw new Error('Message too long for RSA key');

  const em = new Uint8Array(k);
  em[0] = 0x00;
  em[1] = 0x02;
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
  const hex = c.toString(16).padStart(k * 2, '0');
  const out = new Uint8Array(k);
  for (let i = 0; i < k; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytesToBase64(out);
}

const APPID = 'wx0814a41241a3e6e8';
const SECRET = '421dfe9afd30d6963c11ab81916f9369';
const PUBLIC_KEY =
  'MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCM1cyA7ZSrVScn9TqGsP2TEuhY/wytOTS6Cg2wwz7nSwG8e2GrnF1jtBC022/0KhiF9V0d8Vyb5X+Wzj/SAxtvCYcObimYJh8xeeAYnOYn6Q+F4wxl8btx6AAceL2euvDbRlE6VubooNxfsV/O5ixGrvNMMoFvFQo0f8eFCAVtvwIDAQAB';
const BASE = 'https://mp.kmrijie.com';
const IV = 'c558Gq0YQK2QUlMc';
const ENDPOINT = '/gateway/kuaima-recommend/recruit/query/recruit-page';

const DEFAULT_CONFIG = {
  size: 50,
  source: 'HOME',
  location: {
    lat: 24.87965965270996,
    lng: 102.83322143554688,
    provinceCode: '530000',
    cityCode: '530100',
    districtCode: '530114',
  },
  filters: {
    includeKeywords: [],
    excludeKeywords: [],
    minWageYuan: 0,
    maxDistanceKm: 0,
  },
};

function getConfig(env) {
  if (!env.MONITOR_CONFIG) return DEFAULT_CONFIG;
  try {
    return { ...DEFAULT_CONFIG, ...JSON.parse(env.MONITOR_CONFIG) };
  } catch {
    return DEFAULT_CONFIG;
  }
}

function keyOf(r) {
  return (
    r.recruitNo ||
    [
      r.recruitTitle,
      r.createTime,
      r.recruitWorkTimeInfoResp?.workStartTime,
      r.recruitPlaceInfoResp?.distanceKm,
      r.recruitWorkWageInfoResp?.totalWorkWagePriceYuan,
    ].join('|')
  );
}

function isGrabbable(r) {
  return r.recruitStatus === 'ON_SHELF';
}

function matchFilters(rec, filters) {
  const f = filters || {};
  const text = [
    rec.recruitTitle,
    (rec.recruitTagList || []).join(' '),
    rec.requirementDesc,
  ].join(' ');
  for (const kw of f.includeKeywords || []) if (!text.includes(kw)) return false;
  for (const kw of f.excludeKeywords || []) if (text.includes(kw)) return false;
  const wage = Number(
    rec.recruitWorkWageInfoResp?.totalWorkWagePriceYuan ||
      rec.recruitWorkWageInfoResp?.workWagePriceYuan ||
      0
  );
  if (f.minWageYuan && wage > 0 && wage < f.minWageYuan) return false;
  const dist = Number(rec.recruitPlaceInfoResp?.distanceKm);
  if (f.maxDistanceKm && !Number.isNaN(dist) && dist > f.maxDistanceKm) return false;
  return true;
}

function formatTimeCN(date = new Date()) {
  return date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
}

function formatJobItem(rec, index, prefix = '') {
  const w = rec.recruitWorkWageInfoResp || {};
  const p = rec.recruitPlaceInfoResp || {};
  const t = rec.recruitWorkTimeInfoResp || {};
  const wage = w.totalWorkWagePriceYuan
    ? `${w.totalWorkWagePriceYuan}元`
    : w.workWageDesc || '未知';
  const dist = p.selectDistance || p.distance || '';
  const place = [p.cityName, dist].filter(Boolean).join(' · ');
  const tags =
    rec.recruitTagList && rec.recruitTagList.length ? rec.recruitTagList.join(' / ') : '';
  return [
    `### ${index + 1}. ${prefix}${rec.recruitTitle || '未命名岗位'}`,
    `- **工价**：${wage}`,
    place ? `- **地点/距离**：${place}` : '',
    t.workTimeDesc ? `- **时间**：${t.workTimeDesc}` : '',
    tags ? `- **要求**：${tags}` : '',
    rec.recruitNo ? `- **编号**：\`${rec.recruitNo}\`` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function formatJobsMarkdown(available, freshRecords) {
  const now = formatTimeCN();
  const freshSet = new Set(freshRecords.map(keyOf));
  const freshSection = freshRecords.map((r, i) => formatJobItem(r, i, '[新] ')).join('\n\n');
  const allSection = available
    .map((r, i) => formatJobItem(r, i, freshSet.has(keyOf(r)) ? '[新] ' : ''))
    .join('\n\n');
  return [
    `> 检测时间：${now}｜当前可抢 **${available.length}** 条，新增 **${freshRecords.length}** 条`,
    `## 新增可抢（${freshRecords.length} 条）`,
    freshSection,
    '---',
    `## 当前可抢（${available.length} 条）`,
    allSection,
  ].join('\n\n');
}

async function pushPlus(env, title, content) {
  const token = (env.PUSHPLUS_TOKEN || '').trim();
  if (!token) return { ok: false, error: 'PUSHPLUS_TOKEN not set' };
  const payload = { token, title, content, template: 'markdown' };
  if (env.PUSHPLUS_TOPIC && env.PUSHPLUS_TOPIC.trim()) {
    payload.topic = env.PUSHPLUS_TOPIC.trim();
  }
  const res = await fetch('https://www.pushplus.plus/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json();
  if (data.code !== 200) {
    return {
      ok: false,
      error: [data.data, data.msg].filter(Boolean).join(' - ') || JSON.stringify(data),
    };
  }
  return { ok: true };
}

async function getKmToken(env) {
  const kvToken = await env.MONITOR_KV.get('km_token');
  return (kvToken || env.KM_TOKEN || '').trim();
}

async function postKmApi(endpoint, rawParams, token = '') {
  const E = randomAlphaNum(32);
  const params = sortKeys(rawParams);
  const body = await makeSign(params, SECRET);
  const encryptedBody = await aesEncrypt(JSON.stringify(body), E, IV);
  const headers = {
    'content-type': 'application/json',
    Authorization: token ? 'Bearer ' + token : '',
    operateSystem: 'WINDOWS',
    platformType: 'WXMINI',
    platformVersion: 'Windows 10 x64',
    miniVersion: '4.1.15.13',
    miniAppVersion: '7.0.5',
    miniAppId: APPID,
    brand: 'microsoft',
    model: 'microsoft',
    kmk: rsaEncryptPkcs1(E, PUBLIC_KEY),
    appSource: 'KMRJ',
    ssid: '',
    bssid: '',
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36 MicroMessenger/7.0.20.1781(0x6700143B) NetType/WIFI MiniProgramEnv/Windows WindowsWechat/WMPF WindowsWechat(0x63090a13) UnifiedPCWindowsWechat(0xf2541f0d) XWEB/25715',
    referer: `https://servicewechat.com/${APPID}/170/page-frame.html`,
    xweb_xhr: '1',
  };

  const res = await fetch(BASE + endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ data: encryptedBody }),
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status} 非 JSON 响应: ${text.slice(0, 200)}`);
  }
  if (j.encryption === 1 && j.results && typeof j.results === 'string') {
    j = JSON.parse(await aesDecrypt(j.results, E, IV));
  }
  return j;
}

async function fetchList(token, cfg) {
  return postKmApi(
    ENDPOINT,
    {
      current: 1,
      size: cfg.size,
      globalCurrentPosition: cfg.location,
      pageSearchVo: {
        currentLngAndLatInfo: cfg.location,
        selectLngAndLatInfo: cfg.location,
        searchAfterParam: {},
        mixSearchAfterParam: {},
        source: cfg.source || 'HOME',
      },
    },
    token
  );
}

function sameKeyList(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

async function checkOnce(env) {
  const token = await getKmToken(env);
  if (!token) {
    return { ok: false, error: '未配置 KM_TOKEN（请在控制台或管理页设置）' };
  }

  const cfg = getConfig(env);
  const j = await fetchList(token, cfg);

  if (j.errorCode === 1401 || j.errorCode === 2781003) {
    const alreadyNotified = await env.MONITOR_KV.get('token_expired_notified');
    const msg = `token 已失效（${j.errorCode}）：${j.errorStr || ''}，请更新 token`;
    if (!alreadyNotified) {
      await pushPlus(env, '快马日结监控：Token 已失效', `${msg}\n\n- 时间：${formatTimeCN()}`);
      await env.MONITOR_KV.put('token_expired_notified', formatTimeCN());
    }
    return { ok: false, expired: true, error: msg };
  }

  if (j.errorCode !== 0) {
    return { ok: false, error: `errorCode=${j.errorCode} ${j.errorStr || ''}` };
  }

  const records = j.results?.recruitListRespPagination?.records || [];
  const available = records.filter(isGrabbable).filter((r) => matchFilters(r, cfg.filters));
  const currentKeys = available.map(keyOf);

  const prevRaw = await env.MONITOR_KV.get('available_keys');
  if (!prevRaw) {
    await env.MONITOR_KV.put('available_keys', JSON.stringify(currentKeys));
    return { ok: true, seeded: true, availableCount: available.length, freshCount: 0 };
  }

  const prevKeys = JSON.parse(prevRaw);
  const prevSet = new Set(prevKeys);
  const freshRecords = available.filter((r) => !prevSet.has(keyOf(r)));

  if (freshRecords.length > 0) {
    const title =
      freshRecords.length === 1
        ? `新增可抢：${freshRecords[0].recruitTitle || '1 条'}（当前可抢 ${available.length} 条）`
        : `新增 ${freshRecords.length} 条可抢（当前可抢 ${available.length} 条）`;
    await pushPlus(env, title, formatJobsMarkdown(available, freshRecords));
  }

  if (!sameKeyList(prevKeys, currentKeys)) {
    await env.MONITOR_KV.put('available_keys', JSON.stringify(currentKeys));
  }

  return {
    ok: true,
    availableCount: available.length,
    freshCount: freshRecords.length,
    titles: available.map((r) => r.recruitTitle),
  };
}

function isAuthorized(request, env) {
  const adminKey = (env.ADMIN_KEY || '').trim();
  if (!adminKey) return false;
  const url = new URL(request.url);
  const auth = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  const queryKey = url.searchParams.get('key');
  return auth === adminKey || queryKey === adminKey;
}

async function readBody(request) {
  const ct = request.headers.get('content-type') || '';
  if (ct.includes('application/json')) return await request.json();
  const form = await request.formData();
  return Object.fromEntries(form.entries());
}

function htmlPage(key, statusInfo, defaultMobile = '') {
  const q = encodeURIComponent(key);
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>快马日结云监控</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 560px; margin: 20px auto; padding: 0 16px; line-height: 1.5; color: #18181b; }
  .card { border: 1px solid #e4e4e7; border-radius: 8px; padding: 14px; margin-bottom: 14px; }
  input, textarea { width: 100%; padding: 8px; box-sizing: border-box; margin-top: 6px; border: 1px solid #d4d4d8; border-radius: 6px; font-size: 14px; }
  textarea { height: 84px; font-family: monospace; }
  .row { display: flex; gap: 8px; align-items: center; margin-top: 8px; }
  button { padding: 8px 14px; cursor: pointer; border: 1px solid #d4d4d8; border-radius: 6px; background: #fff; font-size: 14px; }
  button.primary { background: #18181b; color: #fff; border-color: #18181b; }
  button:disabled { opacity: 0.5; cursor: not-allowed; }
  pre { background: #f4f4f5; padding: 10px; border-radius: 6px; overflow: auto; font-size: 13px; }
</style>
</head>
<body>
  <h2>快马日结 Cloudflare 监控</h2>
  <div class="card">
    <strong>当前状态</strong>
    <pre id="status">${JSON.stringify(statusInfo, null, 2)}</pre>
    <div class="row">
      <button class="primary" onclick="callApi('/run?key=${q}', {})">立即检测一次</button>
      <button onclick="callApi('/test-push?key=${q}', {})">发送测试推送</button>
    </div>
  </div>

  <div class="card">
    <strong>方式 1：短信验证码登录换 Token（免抓包）</strong>
    <input id="mobile" type="tel" maxlength="11" placeholder="输入手机号" value="${defaultMobile}" />
    <div class="row">
      <input id="code" type="text" maxlength="8" placeholder="短信验证码" style="margin-top:0" />
      <button id="sendBtn" onclick="sendSms()" style="white-space:nowrap">发送验证码</button>
    </div>
    <div class="row">
      <button class="primary" onclick="smsLogin()">验证码登录并更新 Token</button>
    </div>
  </div>

  <div class="card">
    <strong>方式 2：手动粘贴 KM_TOKEN</strong>
    <textarea id="manualToken" placeholder="粘贴 Bearer 后的 token..."></textarea>
    <div class="row">
      <button onclick="saveToken()">保存 Token 并重置失效状态</button>
    </div>
  </div>

  <pre id="out" style="display:none"></pre>

<script>
const KEY = ${JSON.stringify(q)};
async function callApi(url, body) {
  const out = document.getElementById('out');
  out.style.display = 'block';
  out.textContent = '请求中...';
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    out.textContent = JSON.stringify(data, null, 2);
  } catch (e) {
    out.textContent = '请求失败: ' + e.message;
  }
}
async function sendSms() {
  const mobile = document.getElementById('mobile').value.trim();
  const btn = document.getElementById('sendBtn');
  await callApi('/sms/send?key=' + KEY, { mobile });
  let left = 60;
  btn.disabled = true;
  const timer = setInterval(() => {
    left--;
    btn.textContent = left > 0 ? left + 's' : '发送验证码';
    if (left <= 0) { clearInterval(timer); btn.disabled = false; }
  }, 1000);
}
async function smsLogin() {
  const mobile = document.getElementById('mobile').value.trim();
  const verifyCode = document.getElementById('code').value.trim();
  await callApi('/sms/login?key=' + KEY, { mobile, verifyCode });
}
async function saveToken() {
  const token = document.getElementById('manualToken').value.trim();
  await callApi('/token?key=' + KEY, { token });
}
</script>
</body>
</html>`;
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      checkOnce(env).then((res) => {
        console.log('cron result:', JSON.stringify(res));
      })
    );
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (!isAuthorized(request, env)) {
      return new Response('Unauthorized (pass ?key=ADMIN_KEY)', { status: 401 });
    }
    const key = url.searchParams.get('key') || '';

    if (request.method === 'GET' && url.pathname === '/') {
      const prevRaw = await env.MONITOR_KV.get('available_keys');
      const expired = await env.MONITOR_KV.get('token_expired_notified');
      const hasToken = Boolean(await getKmToken(env));
      return new Response(
        htmlPage(
          key,
          {
            hasToken,
            tokenExpiredNotifiedAt: expired || null,
            cachedAvailableCount: prevRaw ? JSON.parse(prevRaw).length : 0,
            nowCN: formatTimeCN(),
          },
          (env.KM_MOBILE || '').trim()
        ),
        { headers: { 'content-type': 'text/html; charset=utf-8' } }
      );
    }

    if (request.method === 'POST' && url.pathname === '/token') {
      const body = await readBody(request);
      const token = String(body.token || '').trim();
      if (!token) return Response.json({ ok: false, error: 'token is empty' }, { status: 400 });
      await env.MONITOR_KV.put('km_token', token);
      await env.MONITOR_KV.delete('token_expired_notified');
      return Response.json({ ok: true, message: 'Token updated' });
    }

    if (request.method === 'POST' && url.pathname === '/sms/send') {
      try {
        const body = await readBody(request);
        const mobile = String(body.mobile || env.KM_MOBILE || '').trim();
        if (!/^1\d{10}$/.test(mobile)) {
          return Response.json({ ok: false, error: '请输入正确的 11 位手机号' }, { status: 400 });
        }
        const j = await postKmApi('/gateway/kuaima-login/login/send-login-sms', {
          mobile,
          shareSourceInfo: {},
        });
        return Response.json({
          ok: j.errorCode === 0,
          errorCode: j.errorCode,
          errorStr: j.errorStr || null,
        });
      } catch (e) {
        return Response.json({ ok: false, error: e.message }, { status: 500 });
      }
    }

    if (request.method === 'POST' && url.pathname === '/sms/login') {
      try {
        const body = await readBody(request);
        const mobile = String(body.mobile || env.KM_MOBILE || '').trim();
        const verifyCode = String(body.verifyCode || '').trim();
        if (!/^1\d{10}$/.test(mobile) || !verifyCode) {
          return Response.json({ ok: false, error: '请填写手机号和验证码' }, { status: 400 });
        }
        const cfg = getConfig(env);
        const j = await postKmApi('/gateway/kuaima-login/login/verify-sms-code-login', {
          mobile,
          verifyCode,
          lat: cfg.location.lat,
          lng: cfg.location.lng,
          shareSourceInfo: {},
          userScene: 'SEEKER',
        });
        const newToken = String(j.token || j.results?.token || '').trim();
        if (j.errorCode !== 0 || !newToken) {
          return Response.json({
            ok: false,
            errorCode: j.errorCode,
            errorStr: j.errorStr || '登录未返回 token',
          });
        }
        await env.MONITOR_KV.put('km_token', newToken);
        await env.MONITOR_KV.delete('token_expired_notified');
        return Response.json({
          ok: true,
          message: '短信登录成功，新 Token 已保存到 KV',
          tokenLength: newToken.length,
        });
      } catch (e) {
        return Response.json({ ok: false, error: e.message }, { status: 500 });
      }
    }

    if (request.method === 'POST' && url.pathname === '/run') {
      try {
        const res = await checkOnce(env);
        return Response.json(res);
      } catch (e) {
        return Response.json({ ok: false, error: e.message }, { status: 500 });
      }
    }

    if (request.method === 'POST' && url.pathname === '/test-push') {
      const res = await pushPlus(
        env,
        '快马日结 Cloudflare 监控：测试推送',
        `来自 Cloudflare Worker 的测试消息。\n\n- 时间：${formatTimeCN()}`
      );
      return Response.json(res);
    }

    return new Response('Not Found', { status: 404 });
  },
};
