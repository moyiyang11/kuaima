# 快马日结 Cloudflare 云端监控部署教程

本教程介绍如何在 **Cloudflare 网页控制台** 零服务器、免费部署快马日结可抢单监控，实现每 1 分钟自动检测，并在**出现新增可抢时**通过 **PushPlus** 推送到手机微信。

---

## 一、准备工作

1. **获取 PushPlus Token（用于微信接收推送）**
   - 打开 [PushPlus 官网](https://www.pushplus.plus/)，用微信扫码登录。
   - **重要**：必须在微信中搜索并关注 **「pushplus 推送加」** 公众号，否则推送会报错 `接收用户未关注公众号`。
   - 复制个人 `token` 备用。

2. **准备快马 Token**
   - 从本地 [token.txt](file:///f:/BianChengXiangMu/快马/docs/token.txt) 复制当前有效的快马 `token`（不要包含多余空格或换行）。

3. **准备代码文件**
   - 使用项目中的单文件版本：[worker.single.js](file:///f:/BianChengXiangMu/快马/cloudflare/worker.single.js)

---

## 二、在 Cloudflare 创建 KV 存储

> KV 用于保存上一轮可抢列表基线和在线更新的 Token。程序仅在可抢列表有变化时写入 KV，不会超出免费版每日 1,000 次写入额度。

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/)。
2. 左侧菜单进入 **存储和数据库（Storage & Databases）→ KV**。
3. 点击 **创建命名空间（Create namespace）**。
4. 名称填写 `MONITOR_KV`，点击创建。

---

## 三、创建 Worker 并部署代码

1. 左侧菜单进入 **计算（Workers & Pages）→ Workers 和 Pages**。
2. 点击 **创建（Create）→ 创建 Worker（Create Worker）**。
3. 名称填写 `kuaima-monitor`，点击 **部署（Deploy）**。
4. 进入该 Worker 页面，点击右上角 **编辑代码（Edit code）**。
5. 清空编辑器原有内容，将 [worker.single.js](file:///f:/BianChengXiangMu/快马/cloudflare/worker.single.js) 的全部代码复制粘贴进去。
6. 点击右上角 **部署（Deploy）**。

---

## 四、绑定 KV、环境变量与定时任务

回到 `kuaima-monitor` 详情页，切换到顶部 **设置（Settings）**：

### 1. 绑定 KV 命名空间
在 **绑定（Bindings）→ 添加（Add）→ KV 命名空间**：
- **变量名称（Variable name）**：`MONITOR_KV`
- **KV 命名空间**：选择第二步创建的 `MONITOR_KV`

### 2. 添加环境变量（Variables and Secrets）
选择环境为 **Production**，勾选 **Secret**（加密保存），依次添加以下 3 项：

| Key | 说明 |
|---|---|
| `PUSHPLUS_TOKEN` | 你的 PushPlus 推送 token |
| `ADMIN_KEY` | 自定义管理页访问密码（如 `km123456`） |
| `KM_TOKEN` | [token.txt](file:///f:/BianChengXiangMu/快马/docs/token.txt) 中的快马 token |

> 可选：如需自定义城市经纬度或关键词/工价/距离过滤，可再添加普通变量 `MONITOR_CONFIG`（JSON 字符串，字段同 [monitor.config.json](file:///f:/BianChengXiangMu/快马/monitor.config.json)）。

### 3. 设置每分钟定时触发（Cron Triggers）
在 **触发器事件（Trigger Events）→ Cron 触发器（Cron Triggers）→ 添加（Add）**：
- 切换到 **Cron expression**，输入：
  ```text
  * * * * *
  ```
- 确认下方 **Estimated upcoming events (UTC)** 显示每隔 1 分钟一次后保存。

---

## 五、验证上线

在浏览器打开你的 Worker 管理地址（末尾带 `?key=你的ADMIN_KEY`）：

```text
https://<你的Worker域名>/?key=<你设置的ADMIN_KEY>
```

1. 点击 **「发送测试推送」**：确认手机微信「pushplus 推送加」收到测试消息。
2. 点击 **「立即检测一次」**：
   - 首次运行返回类似 `{"ok":true,"seeded":true,"availableCount":0,"freshCount":0}`，表示接口连通正常且已在 KV 建立基线。
   - 之后 Cloudflare 会每 1 分钟自动执行，**只有监控到新增可抢时**才会推送微信（标题含新增与当前可抢条数，正文包含「新增可抢」和「当前可抢」完整岗位详情）。

---

## 六、日常维护（Token 过期更新）

- 当快马登录态过期时，Worker 会自动向微信发送一次 **「快马日结监控：Token 已失效」** 提醒（只提醒一次，不会每分钟刷屏）。
- **重要说明**：一旦通过管理页保存过 Token，Worker 会**优先读取 KV 中的 `km_token`**，此时仅修改 Cloudflare 后台环境变量 `KM_TOKEN` 不会生效。后续更新 Token 请统一在管理页操作。

### 推荐方式：本地微信取新 Token → 管理页保存（方式 2）
1. 在电脑端打开微信并进入一次「快马日结」小程序，确保本地已登录。
2. 从本地抓包或运行中的 `WeChatAppEx` 进程内存提取最新的 576 位 `token` 写入 [token.txt](file:///f:/BianChengXiangMu/快马/docs/token.txt)，可先用 `node tools/monitor.js --list` 验证是否有效。
3. 打开管理页 `https://<你的Worker域名>/?key=<你的ADMIN_KEY>`。
4. 在 **「方式 2：手动粘贴 KM_TOKEN」** 中粘贴新 `token`，点击 **「保存 Token 并重置失效状态」**。
5. 点击 **「立即检测一次」**，确认返回 `"ok": true` 即可恢复监控。

### 备用方式：短信验证码换 Token（方式 1）
- 管理页内置了 `/gateway/kuaima-login/login/send-login-sms` 与 `verify-sms-code-login` 入口（可选环境变量 `KM_MOBILE` 自动预填手机号）。
- **已知限制**：由于 Cloudflare Worker 为海外机房 IP 且无微信 `wx.login()` 前置会话，快马短信风控可能静默丢弃发信请求（表现为接口返回 `errorCode: 0`，但手机收不到短信）。若收不到短信，请直接使用上方的 **方式 2** 更新。
