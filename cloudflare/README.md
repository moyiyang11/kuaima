# 快马日结 Cloudflare Worker 部署指南

## 1. 安装依赖并登录 Cloudflare

```bash
cd cloudflare
npm install
npx wrangler login
```

## 2. 创建 KV 命名空间

```bash
npx wrangler kv namespace create MONITOR_KV
```

将输出的 `id` 填入 `cloudflare/wrangler.toml` 的 `id = "..."` 中。

## 3. 配置 Secrets（敏感信息）

```bash
# 1) PushPlus 推送 token
npx wrangler secret put PUSHPLUS_TOKEN

# 2) 管理页访问密码（自己设一个强密码，用于手机网页更新快马 token）
npx wrangler secret put ADMIN_KEY

# 3) 快马初始 token（docs/token.txt 里的内容；也可部署后在管理页填写）
npx wrangler secret put KM_TOKEN
```

## 4. 部署并测试连通性

```bash
npm run deploy
```

部署后会输出 Worker 地址（如 `https://kuaima-monitor.你的子域.workers.dev`）：
1. 浏览器打开 `https://你的地址/?key=你设置的ADMIN_KEY`。
2. 点击 **「立即检测一次」**：
   - 如果返回 `{"ok": true, "seeded": true, ...}`，说明 Cloudflare 节点可以正常访问快马接口并已建立基线！
   - 之后 Cron 会**每 1 分钟**自动运行，仅在可抢列表变化时写入 KV（省额度），有新增时自动推送到 PushPlus。
3. 以后收到「Token 已失效」推送时，直接用手机打开管理页粘贴新 token 保存即可，无需重新部署。
