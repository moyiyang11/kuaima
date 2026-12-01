#!/usr/bin/env node
// 快马日结 可抢新单监控
// usage:
//   node tools/monitor.js          持续监控：显示当前可抢 + 新增可抢
//   node tools/monitor.js --list   只显示一次当前可抢
//   node tools/monitor.js --once      检查一次（会更新基线/记录）
//   node tools/monitor.js --seed      建立基线（不提醒）
//   node tools/monitor.js --test-push 发送一条测试推送到 PushPlus
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'monitor.config.json'), 'utf8'));

const APPID = 'wx0814a41241a3e6e8';
const SECRET = '421dfe9afd30d6963c11ab81916f9369';
const PUBLIC_KEY = 'MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCM1cyA7ZSrVScn9TqGsP2TEuhY/wytOTS6Cg2wwz7nSwG8e2GrnF1jtBC022/0KhiF9V0d8Vyb5X+Wzj/SAxtvCYcObimYJh8xeeAYnOYn6Q+F4wxl8btx6AAceL2euvDbRlE6VubooNxfsV/O5ixGrvNMMoFvFQo0f8eFCAVtvwIDAQAB';
const BASE = 'https://mp.kmrijie.com';
const IV = 'c558Gq0YQK2QUlMc';
const ENDPOINT = '/gateway/kuaima-recommend/recruit/query/recruit-page';

const TOKEN = fs.readFileSync(path.join(ROOT, CONFIG.tokenFile), 'utf8').trim();
const SEEN_FILE = path.join(ROOT, CONFIG.seenFile);
const AVAILABLE_FILE = path.join(ROOT, CONFIG.availableFile || 'data/available.json');
const NEW_LOG = path.join(ROOT, CONFIG.newLogFile);

function sortKeys(o) {
  const out = {};
  for (const k of Object.keys(o).sort()) out[k] = o[k];
  return out;
}
function makeSign(params) {
  const bizBody = JSON.stringify(sortKeys(params));
  const randomStr = crypto.randomBytes(16).toString('hex');
  const sign = crypto.createHmac('sha256', SECRET)
    .update(`bizBody=${bizBody}&randomStr=${randomStr}&key=${SECRET}`)
    .digest('hex').toUpperCase();
  return { bizBody, randomStr, sign };
}
function rsaEncrypt(text) {
  const pem = '-----BEGIN PUBLIC KEY-----\n' + PUBLIC_KEY.match(/.{1,64}/g).join('\n') + '\n-----END PUBLIC KEY-----';
  return crypto.publicEncrypt({ key: pem, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(text, 'utf8')).toString('base64');
}
function aesEncrypt(text, key) {
  const c = crypto.createCipheriv('aes-256-cbc', Buffer.from(key, 'utf8'), Buffer.from(IV, 'utf8'));
  return Buffer.concat([c.update(Buffer.from(text, 'utf8')), c.final()]).toString('base64');
}
function aesDecrypt(b64, key) {
  const d = crypto.createDecipheriv('aes-256-cbc', Buffer.from(key, 'utf8'), Buffer.from(IV, 'utf8'));
  return Buffer.concat([d.update(Buffer.from(b64, 'base64')), d.final()]).toString('utf8');
}

async function fetchList() {
  if (process.env.MONITOR_FIXTURE) {
    return JSON.parse(fs.readFileSync(process.env.MONITOR_FIXTURE, 'utf8'));
  }
  const E = Array.from({ length: 32 }, () => '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 62)]).join('');
  const params = sortKeys({
    current: 1,
    size: CONFIG.size,
    globalCurrentPosition: CONFIG.location,
    pageSearchVo: {
      currentLngAndLatInfo: CONFIG.location,
      selectLngAndLatInfo: CONFIG.location,
      searchAfterParam: {},
      mixSearchAfterParam: {},
      source: CONFIG.source || 'HOME',
    },
  });
  const body = makeSign(params);
  const headers = {
    'content-type': 'application/json',
    Authorization: 'Bearer ' + TOKEN,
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
    referer: `https://servicewechat.com/${APPID}/170/page-frame.html`,
    'xweb_xhr': '1',
  };
  const res = await fetch(BASE + ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify({ data: aesEncrypt(JSON.stringify(body), E) }),
    signal: AbortSignal.timeout(15000),
  });
  let j = await res.json();
  if (j.encryption === 1 && j.results) j = JSON.parse(aesDecrypt(j.results, E));
  return j;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, file);
}

function keyOf(r) {
  return r.recruitNo || [
    r.recruitTitle,
    r.createTime,
    r.recruitWorkTimeInfoResp?.workStartTime,
    r.recruitPlaceInfoResp?.distanceKm,
    r.recruitWorkWageInfoResp?.totalWorkWagePriceYuan,
  ].join('|');
}

// 可抢 = 上架中（客户端“抢活”按钮对应的状态；FULL 显示“招满”）
function isGrabbable(r) {
  return r.recruitStatus === 'ON_SHELF';
}

function matchFilters(rec) {
  const f = CONFIG.filters || {};
  const text = [rec.recruitTitle, (rec.recruitTagList || []).join(' '), rec.requirementDesc].join(' ');
  for (const kw of f.includeKeywords || []) if (!text.includes(kw)) return false;
  for (const kw of f.excludeKeywords || []) if (text.includes(kw)) return false;
  const wage = Number(rec.recruitWorkWageInfoResp?.totalWorkWagePriceYuan || rec.recruitWorkWageInfoResp?.workWagePriceYuan || 0);
  if (f.minWageYuan && wage > 0 && wage < f.minWageYuan) return false;
  const dist = Number(rec.recruitPlaceInfoResp?.distanceKm);
  if (f.maxDistanceKm && !Number.isNaN(dist) && dist > f.maxDistanceKm) return false;
  return true;
}

function describe(rec) {
  const w = rec.recruitWorkWageInfoResp || {};
  const p = rec.recruitPlaceInfoResp || {};
  const t = rec.recruitWorkTimeInfoResp || {};
  return [
    rec.recruitTitle,
    w.totalWorkWagePriceYuan ? `${w.totalWorkWagePriceYuan}元` : (w.workWageDesc || ''),
    p.selectDistance || p.distance || '',
    p.cityName || '',
    t.workTimeDesc || '',
    rec.recruitTagList && rec.recruitTagList.length ? rec.recruitTagList.join('/') : '',
    rec.recruitNo || '',
  ].filter(Boolean).join(' | ');
}

function alert(rec) {
  const line = `[新增可抢] ${new Date().toLocaleTimeString('zh-CN', { hour12: false })} ${describe(rec)}`;
  console.log(line);
  if (CONFIG.notify?.beep !== false) {
    process.stdout.write('\x07');
    try {
      spawn('powershell', ['-NoProfile', '-Command', '[System.Media.SystemSounds]::Exclamation.Play()'], {
        stdio: 'ignore', windowsHide: true,
      });
    } catch {}
  }
  fs.mkdirSync(path.dirname(NEW_LOG), { recursive: true });
  fs.appendFileSync(NEW_LOG, JSON.stringify({ t: new Date().toISOString(), line, recruitNo: rec.recruitNo, title: rec.recruitTitle }) + '\n');
}

async function pushPlus(title, content) {
  const cfg = CONFIG.notify?.pushplus;
  const token = (cfg?.token || process.env.PUSHPLUS_TOKEN || '').trim();
  if (!cfg || cfg.enabled === false || !token) return false;
  const payload = {
    token,
    title,
    content,
    template: 'markdown',
  };
  if (cfg.topic && cfg.topic.trim()) payload.topic = cfg.topic.trim();
  try {
    const res = await fetch('https://www.pushplus.plus/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json();
    if (data.code !== 200) {
      const detail = [data.data, data.msg].filter(Boolean).join(' - ') || JSON.stringify(data);
      console.error(`[PushPlus] 推送失败: ${detail}`);
      return false;
    }
    console.log(`[PushPlus] 已推送: ${title}`);
    return true;
  } catch (e) {
    console.error(`[PushPlus] 请求异常: ${e.message}`);
    return false;
  }
}

function formatJobItem(rec, index, prefix = '') {
  const w = rec.recruitWorkWageInfoResp || {};
  const p = rec.recruitPlaceInfoResp || {};
  const t = rec.recruitWorkTimeInfoResp || {};
  const wage = w.totalWorkWagePriceYuan ? `${w.totalWorkWagePriceYuan}元` : (w.workWageDesc || '未知');
  const dist = p.selectDistance || p.distance || '';
  const place = [p.cityName, dist].filter(Boolean).join(' · ');
  const tags = rec.recruitTagList && rec.recruitTagList.length ? rec.recruitTagList.join(' / ') : '';
  return [
    `### ${index + 1}. ${prefix}${rec.recruitTitle || '未命名岗位'}`,
    `- **工价**：${wage}`,
    place ? `- **地点/距离**：${place}` : '',
    t.workTimeDesc ? `- **时间**：${t.workTimeDesc}` : '',
    tags ? `- **要求**：${tags}` : '',
    rec.recruitNo ? `- **编号**：\`${rec.recruitNo}\`` : '',
  ].filter(Boolean).join('\n');
}

function formatJobsMarkdown(available, freshRecords) {
  const now = new Date().toLocaleString('zh-CN', { hour12: false });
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

function printAvailable(available, freshKeys) {
  const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const freshCount = available.filter(r => freshKeys.has(keyOf(r))).length;
  console.log(`\n===== ${time} 当前可抢 ${available.length} 条${freshCount ? `，新增 ${freshCount} 条` : ''} =====`);
  if (!available.length) {
    console.log('（暂无可抢）');
    return;
  }
  available.forEach((r, i) => {
    const mark = freshKeys.has(keyOf(r)) ? '[新]' : '   ';
    console.log(`${String(i + 1).padStart(2, ' ')}. ${mark} ${describe(r)}`);
  });
}

(async () => {
  const listOnly = process.argv.includes('--list');
  const seedOnly = process.argv.includes('--seed');

  if (process.argv.includes('--test-push')) {
    const ok = await pushPlus('快马日结监控：测试推送', `这是一条来自 \`monitor.js\` 的测试消息。\n\n- 时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`);
    if (!ok) {
      console.error('请检查 monitor.config.json 中的 notify.pushplus.token 是否已填写正确。');
      process.exit(1);
    }
    return;
  }

  if (process.argv.includes('--dump')) {
    const j = await fetchList();
    const records = j.results?.recruitListRespPagination?.records || [];
    console.log('errorCode', j.errorCode, 'records', records.length);
    for (const r of records) {
      console.log(JSON.stringify({
        status: r.recruitStatus,
        need: r.recruitNum,
        got: r.recruitedNum,
        grab: isGrabbable(r),
        filter: matchFilters(r),
        title: r.recruitTitle,
        no: r.recruitNo || '(空)',
      }));
    }
    return;
  }

  const runOnce = async () => {
    let j;
    try {
      j = await fetchList();
    } catch (e) {
      console.error(`[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] 请求失败: ${e.message}`);
      return false;
    }
    if (j.errorCode === 1401 || j.errorCode === 2781003) {
      const msg = `token 已失效（${j.errorCode}）：${j.errorStr || ''}，请重新抓取 token 并更新 ${CONFIG.tokenFile}`;
      console.error(`[错误] ${msg}`);
      await pushPlus('快马日结监控：Token 已失效', msg);
      process.exit(2);
    }
    if (j.errorCode !== 0) {
      console.error(`[错误] errorCode=${j.errorCode} ${j.errorStr || ''}`);
      return false;
    }
    const records = j.results?.recruitListRespPagination?.records || [];
    const available = records.filter(isGrabbable).filter(matchFilters);

    if (listOnly) {
      printAvailable(available, new Set());
      return true;
    }

    const prev = readJson(AVAILABLE_FILE);
    const prevKeys = prev ? new Set(prev.keys) : null;

    if (seedOnly || !prevKeys) {
      printAvailable(available, new Set());
      writeJson(AVAILABLE_FILE, { updatedAt: new Date().toISOString(), keys: available.map(keyOf) });
      writeJson(SEEN_FILE, { updatedAt: new Date().toISOString(), ids: records.map(keyOf) });
      console.log(prevKeys ? '[基线] 已更新' : '[基线] 首次运行，已记录当前可抢列表，之后新增会标记 [新]');
      return true;
    }

    const freshKeys = new Set(available.map(keyOf).filter(k => !prevKeys.has(k)));
    const show = CONFIG.showAvailable !== false;
    const changed = freshKeys.size > 0;
    if (show && (!CONFIG.printOnlyOnChange || changed)) printAvailable(available, freshKeys);

    const freshRecords = available.filter(r => freshKeys.has(keyOf(r)));
    for (const r of freshRecords) alert(r);
    if (freshRecords.length > 0) {
      const title = freshRecords.length === 1
        ? `新增可抢：${freshRecords[0].recruitTitle || '1 条'}（当前可抢 ${available.length} 条）`
        : `新增 ${freshRecords.length} 条可抢（当前可抢 ${available.length} 条）`;
      await pushPlus(title, formatJobsMarkdown(available, freshRecords));
    }

    writeJson(AVAILABLE_FILE, { updatedAt: new Date().toISOString(), keys: available.map(keyOf) });
    writeJson(SEEN_FILE, { updatedAt: new Date().toISOString(), ids: records.map(keyOf) });
    return true;
  };

  await runOnce();
  if (listOnly || seedOnly || process.argv.includes('--once')) return;

  console.log(`\n监控已启动：每 ${Math.round(CONFIG.intervalMs / 1000)} 秒刷新可抢列表，新增会标 [新] 并响铃，Ctrl+C 退出`);
  setInterval(runOnce, CONFIG.intervalMs);
})();
