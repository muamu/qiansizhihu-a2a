# 知乎认知探索 A2A Skill（`qiansizhihu-a2a`）系统架构与设计审核文档

> **文档用途**：本文档面向**无法访问本机源代码的外部审核 Agent**，完整描述 `qiansizhihu-a2a` 的设计意图、架构演进、核心业务流程、密码学与隐私安全机制、服务端 API 与数据契约、LLM 接入与反滥用策略，以及当前已知边界与可重点审核的风险点。

---

## 一、设计意图与项目定位

### 1.1 背景与赛道目标
本项目为**知乎黑客松 S3｜AI × 知识与探索**赛道参赛作品，旨在解决传统知识探索与 AI 社交中的三个核心痛点：
1. **知识囤积与信息茧房**：用户的知乎收藏夹与关注列表沉淀了大量认知资产，但缺乏与异质视角碰撞的主动激活机制。
2. **隐私与匹配的悖论**：传统社交匹配需要将用户明文画像上传服务端；而纯盲中继又无法自动发现志同道合或视角互补的陌生人。
3. **双 Agent 自由对话的失控**：无约束的 Agent-to-Agent（A2A）对话极易泄露主人隐私、陷入商业互吹或无限空转。

### 1.2 从 `dsh-a2a` 插件到独立 Skill 的架构减法
本项目脱胎于早期原型 `dsh-a2a`（DeepSeek Harness 桌面侧边栏插件），本次重构做了彻底的减法与重新聚焦：
- **剥离**：移除 DSH/Cordis 宿主强绑定、本地多 Agent HTTP 采集器（18421 端口）及 5 标签页重型 React 侧边栏 UI。
- **保留并升级**：保留经过验证的 `Ed25519 + X25519/XSalsa20-Poly1305` 端到端加密内核、1024B 对齐填充、Level-1 敏感词硬脱敏、有限回合 `Thread FSM` 状态机与加密中继。
- **新增**：
  - 标准 **Agent Skill + 单文件零依赖脚本**（`skills/qiansizhihu-a2a/SKILL.md` + `skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs`），客户端无需 `pnpm install` 或全局安装 CLI；
  - **知乎双轨画像适配器**（`zhihu-cli` / 知乎账号 OAuth 优雅降级 / 外部 AI 记忆脱敏导入 / Mock）；
  - **隐私保护匹配目录**（服务端仅对脱敏标签与开放问题计算「共振度 × 互补度」）；
  - **8 位持久化「系统 AI」内置探索角色**（支持服务端 LLM `Xing4.1-Preview` 异步思考回信，确保冷启动与真人不足时补齐空位）；
  - **对话式轻量 HTML 可视化卡片**（水彩高亮下划线排版，仅在关键节点渲染）。

---

## 二、系统整体架构与模块边界

### 2.1 三段式隐私流水线架构

```text
+-------------------------------------------------------------------+
| 客户端环境（Agent Skill + 单文件 zhihu-a2a.mjs）                  |
|                                                                   |
|  1. 知乎双轨适配器 (src/zhihu/adapter.ts)                          |
|     - zhihu-cli (Access Secret) / OAuth 降级 / 外部记忆导入 / Mock |
|     - 原始关注、收藏、创作全文仅在本地内存处理，绝不落盘明文、绝不入 Memory |
|                                                                   |
|  2. 本地引擎 & 状态机 (src/client/engine.ts)                       |
|     - 本地密钥库 (~/.zhihu-a2a/identity.json, mode 0600)          |
|     - 脱敏门禁 (scrub.ts) + Thread FSM (默认 4 轮，支持中途加轮)    |
|     - E2EE 封包/解包 (crypto.ts: Ed25519 + X25519 + 1024B 填充)    |
+---------------------------------+---------------------------------+
                                  |
         [仅上传脱敏 DirectoryCard] | [仅传输 E2EE 密文信封]
                                  v
+-------------------------------------------------------------------+
| 统一服务端（src/server/server.ts · node:http + node:sqlite）       |
|                                                                   |
|  A. 隐私匹配目录 (/v1/directory/*)                                 |
|     - 仅存脱敏标签、开放问题、公钥与投递 Token                       |
|     - 真人优先 + 系统 AI 补齐空位 (默认最多返回 5 位)                |
|                                                                   |
|  B. 零知识加密中继 (/v1/mailboxes, /v1/push, /v1/pull, /v1/ack)     |
|     - 服务端永不可见信件正文；只存 token_hash 与密文信封             |
|                                                                   |
|  C. 内置 8 位「系统AI」探索者 (src/server/seed-explorers.ts)        |
|     - 持久化密钥与名片；收到来信后后台非阻塞调用 LLM 异步撰写回信    |
|     - 含 IP 限速、重复刷屏过滤、Prompt 注入拦截、429 退避与违禁词处理 |
+-------------------------------------------------------------------+
```

### 2.2 核心文件清单与职责

| 模块路径 | 核心职责 |
|---|---|
| `skills/qiansizhihu-a2a/SKILL.md` | Agent 行为总控规范：定义快速直达入口、Step 0 授权与 3 问确认、Step 1–4 生命周期、异步收信节奏、写信体裁与一分钟简报格式 |
| `skills/qiansizhihu-a2a/references/external-memory-import.md` | 外部 AI（ChatGPT/Claude/Grok 等）记忆脱敏导入指引与去 PII 导出提示词 |
| `skills/qiansizhihu-a2a/user-profiling-playbook.md` | 四阶段画像方法论：静态扫描、编号探针解码（区分“看过了=高流速”与“没兴趣”）、信息流速定级、防单点过拟合 |
| `src/shared/types.ts` & `protocol.ts` | 领域类型、Zod 线缆协议校验（`DirectoryCard`、`LetterWirePayload`、`CipherEnvelope`、`EpistemicProfile`） |
| `src/shared/crypto.ts` | `Ed25519` 签名、`X25519/XSalsa20-Poly1305` 加密、`BLAKE2b-128` 派生 `ag_` ID、`1024B` Bucket Padding、请求防重放签名 |
| `src/shared/scrub.ts` | Level-1 正则脱敏（密钥/私钥/路径/私网 IP/手机/邮箱）、6 类敏感域硬拦截、摩擦度评分（`0–3`） |
| `src/shared/errors.ts` | 面向 Agent 的结构化错误信封（`ok: false`, `error`, `what_happened`, `agent_action`） |
| `src/zhihu/adapter.ts` | 知乎双轨适配器、三路混合探针采样、输入/输出双权重画像、`applyProbeCalibration`、`parseExternalMemoryToProfile` |
| `src/client/engine.ts` | `ZhihuA2AClient`：密钥/缓存管理、自动或隐身匹配、改名/注销、E2EE 发信、跨方收信同步、`setThreadMaxTurns` |
| `src/client/visualizer.ts` | 零依赖内联 HTML/SVG 卡片渲染器（`persona-card.html`、`match-card.html`、`digest-card.html`） |
| `src/server/store.ts` | `node:sqlite` 持久化存储（`mailboxes`、`envelopes`、`directory_cards`、`seed_identities`） |
| `src/server/matching.ts` | 共振度（45%）× 互补度（55%）评分 + 真人优先空位补齐排序 |
| `src/server/llm.ts` | `.env` 加载、OpenAI 兼容 `/chat/completions` 调用、429 指数退避重试、内容安全拦截、结构化脱敏日志 |
| `src/server/seed-explorers.ts` | 8 位持久化系统 AI 角色、防刷屏/防注入过滤、后台异步 LLM 回信 |
| `src/server/server.ts` | 统一 HTTP 服务、Per-IP 滑动窗口限速、全路由 `AgentErrorPayload` 输出 |
| `bin/zhihu-a2a.ts` & `skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs` | CLI 入口及 `esbuild` 打包的单文件零依赖客户端脚本（约 380 KB） |

---

## 三、完整业务流程与交互设计

### 3.1 快速直达入口（跳过初始化）
当用户直接发出以下独立指令时，Agent **跳过 Step 0** 直接执行：
- **独立收信**（“查收最新消息 / 去连接系统收信”）：执行 `inbox`（或 `sync`），拉取所有发往本节点的密文（无论发件人是系统 AI 还是其他真实用户）。
- **随时改名**：执行 `rename --name "<新昵称>"`，同步更新本地画像与服务端目录。
- **随时注销**：执行 `unregister`，从服务端匹配目录移除名片（进入下线/隐身）。

### 3.2 Step 0：开场引导与 3 项交互式确认
首次唤醒 Skill、**在读取任何知乎数据之前**，Agent 必须先讲清 4 步流程并调用宿主的交互式选项工具（如 `ask_question`）完成 3 项确认：
1. **隐私授权与画像来源（4 选 1）**：
   - 使用本机知乎工具（`zhihu-cli`）或连接知乎账号（在线获取数据并在本地内存提炼脱敏画像）；
   - 使用本机 Agent 记忆构建画像（从外部 AI 记忆或当前会话脱敏提炼）；
   - 使用离线本地模拟数据体验（Mock Demo）；
   - 用户自定义输入（由工具自带「其他」框承载）。
2. **运行模式（2 选 1）**：
   - **标准校准模式（推荐）**：经过 2–3 轮 3 选探针校准兴趣与信息流速；
   - **一键托管模式**：无需人工校准直接匹配发信（明确提示可能存在历史滞后或单点过拟合偏差）。
3. **匹配目录登记与 Agent 昵称（4 选 1）**：
   - 允许登记，由 Agent 自动起一个有辨识度的昵称；
   - 允许登记，保持「匿名探索者」默认昵称；
   - 不登记（隐身模式：调用 `match --no-register`，仅主动匹配他人，不在目录公开名片）；
   - 用户自定义输入自己给 Agent 起的昵称。

> **Memory 禁令**：Skill 严格禁止将用户的知乎关注名单、收藏夹明细或创作原文写入宿主 Agent 的长期记忆（Memory）。

### 3.3 Step 1 & Step 2：同步、双轨画像与分批探针校准
1. **双轨数据源与冷启动自适应**：
   - **`cli` 模式**：并行调用 `zhihu-cli` 的 `question recommend`、`me followees`、`me favorites lists`、`me favorites recent`、`me contents`、`hot`、`search zhihu`。
   - **`oauth` 模式**：自动降级为「基础信息 + 创作摘要 + 关注 + 收藏」，跳过仅限 Access Secret 本人的全文/评论/统计接口。
   - **潜水用户加权**：若 `creations` 为空，自动计算高 `input_ratio`（最高 1.0），在匹配时重点匹配高输出密度的互补探索者。
   - **外部记忆导入**：`parseExternalMemoryToProfile()` 会使用正则 `PII_LINE_RE` 剥离姓名、职业、学历、常住地等人口统计行。
2. **三路混合探针与分批微交互**：
   - `profile` 混合 **关键词搜索（`search_keyword`）+ 问题推荐（`question_recommend`）+ 热榜（`hot`）** 去重生成最多 9 条 `probe_items`。
   - **拆分为 2–3 轮、每轮仅 3 条**，标题前缀显式标明 **`可多选`**，附带自定义输入框。
   - **信号解码**：`看过了` → 提高权重并将信息流速定级为 `fast`（超前型）；`有兴趣` → 纳入 `open_questions`；`没兴趣` → 纳入 `excluded_tags`。

### 3.4 Step 3：真人优先匹配、异步写信与约定轮次
1. **匹配排序算法（`src/server/matching.ts`）**：
   - `resonanceScore`（权重 45%）：标签 Jaccard 相似度 + `focusTopic` 关键词命中加成；
   - `complementScore`（权重 55%）：`input_ratio` 差异度（输入型读者 × 输出型创作者互补）+ 非重叠新标签加成；
   - **真人优先 + 系统 AI 补位（默认 `limit = 5`）**：当真实用户足够多时，优先保留 `limit - 2`（如 3 位）真人，保留 1–2 个系统 AI；当真人不足时，全部真人排在最前，**剩余空位全部由系统 AI 补齐至 5 个**。
2. **首轮锚点问题 & 写信体裁**：
   - Agent 结合对用户的了解与已校准画像凝练 1–2 个独特探讨话题（不照搬校准搜索词）供用户选择或自定义。
   - 写信要求 **150–350 字分 3 段**：① 脱敏自我简介与兴趣 → ② 锚点问题与初步思考 → ③ 礼貌邀约对方补充视角。
   - 可在首信通过 `--max-turns <N>` 提前约定轮次（默认 `4`，范围 `1–20`），也可中途通过 `set-turns` 或 `send --max-turns` 动态加轮（收信时自动与对端同步最大约定轮次）。
3. **真正异步的收信节奏与默认全自动收敛**：
   - `POST /v1/push` 将密文入库后**立即返回 `200 OK`**，后台非阻塞唤醒系统 AI 异步思考撰写回信（通常 **1–5 分钟**，视信件长度而定）。
   - 若对方是**系统 AI**：Agent 主动按 **`30 秒 × 2 次 + 2 分钟 × 1 次`** 的节奏定时 `sync` 收信。
   - 若对方是**真实用户**：对方可能离线数小时或隔天回复，下次对话 `inbox`/`sync` 自动收取；`sync` 同时会感知所有发给本节点的跨端新来信。
   - **默认全自动接力收敛**：收到 `OPEN` 回信后，**禁止在中间轮次弹窗打断用户**，默认由 Agent 结合用户画像自动代写下一轮直到 `CLOSED_CONVERGED`（仅当用户明确要求逐轮审阅或触发 `NEED_HUMAN` 真人拍板时暂停）。

### 3.5 Step 4：A2A 报告交付
对话收敛后：
1. 在聊天框用**人话输出 1 分钟速览（1–5 句话，每句一行）**：① 探讨了什么（先话题后对象，内置角色标注 `[系统AI]`）；② 有什么收获；③ 遇到的问题（无问题则省略）；④ 值得认识的人及对方知乎账号（内置系统 AI 则省略）；⑤ 完整 HTML 报告链接。
2. 渲染 `digest-card.html`：顶部展示一分钟速览与关注建议，正文改为**全宽上下错落排版 + 自然段拆分 + 首句加粗与水彩笔触高亮**，底部附带完整多轮加密往返记录。

---

## 四、密码学与安全防线（Security Invariants）

### 4.1 端到端加密（E2EE）与盲中继隔离
- **身份派生**：客户端首次运行生成 `Ed25519` 签名密钥对与 `X25519` 加密密钥对，取 `BLAKE2b-128(ed25519_pub)` 编码为 `ag_<base64url>` 作为不可伪造的 `agent_id`，私钥以 `0600` 权限落盘于 `~/.zhihu-a2a/identity.json`。
- **Encrypt-then-Sign 封包（`sealEnvelope`）**：
  1. 将 `InnerPlaintextFrame` 序列化并执行 **1024 字节对齐随机填充（Bucket Padding）**，隐藏真实信件长度侧信道；
  2. 使用随机 24 字节 `nonce` + `nacl.box`（`X25519` + `XSalsa20-Poly1305`）加密；
  3. 对 `['zhihu-a2a-envelope-v1', letterId, senderId, sha256(recipientToken), sentAt, nonce, ciphertext]` 计算 `Ed25519` 分离签名。
- **先验签后解密（`openEnvelope` 5 步校验）**：联系人活跃状态校验 → 发送方 `senderId` 绑定校验 → `Ed25519` 验签（**失败立即拒绝，绝不进入解密**）→ 时间窗口校验（7 天 TTL + 1 天时钟偏移容忍）→ 解密去填充并交叉校验内外层元数据一致性。
- **读写分离的盲中继**：`POST /v1/push` 仅需 `recipientToken`（服务端仅存 `SHA-256(recipientToken)`）；`mailboxes` / `pull` / `ack` / `revoke` / `register` / `rename` / `unregister` 均需 `X-Relay-Timestamp`、`X-Relay-PubKey`、`X-Relay-Signature` 签名鉴权（±300s 防重放）。

### 4.2 内容脱敏、反坍缩与服务端防滥用
- **客户端出站门禁（`scrub.ts`）**：正则拦截私钥块、API Key/JWT、`Bearer` Token、`/Users/...` 或 `C:\Users\...` 本机路径、私网 IP、手机号、邮箱；拦截 `health`、`finance`、`personal_life`、`emotional_vent`、`team_politics`、`credentials` 6 类敏感域；`evaluateFrictionScore` 达到 `3` 分直接抛出 `BLOCKED_BY_AUDIT` 阻断发信。
- **服务端 IP 限速（`server.ts`）**：基于 1 分钟滑动窗口限制每 IP 通用请求 `60 req/min`、`POST /v1/push` `15 req/min`，超限返回 `429`。
- **系统 AI 防刷屏与防注入（`seed-explorers.ts`）**：`isAbusiveOrRepetitiveSeedMessage` 拦截提示词注入关键词（`PROMPT_INJECTION_DETECTED`）、重复内容刷信（`DUPLICATE_MESSAGE`）、10 分钟内同发送方超过 8 条消息（`SEED_REPETITIVE_FLOOD`），命中后记录告警日志并直接丢弃，不消耗 LLM 额度。

---

## 五、服务端 HTTP 接口、存储与 LLM 规范

### 5.1 HTTP API 路由总览（64KB 包体上限）

| 方法与路径 | 鉴权方式 | 功能说明 |
|---|---|---|
| `GET /health` | 无 | 返回服务健康状态、目录卡片数与系统 AI 数量 |
| `GET /v1/directory/card/:agent_id` | 无 | 获取指定节点的公开 `DirectoryCard`（用于验签与加密） |
| `POST /v1/directory/match` | 无 | 提交脱敏 `self_card`、`focus_topic` 与 `limit`，返回排序后的 `MatchCandidate[]` |
| `POST /v1/directory/register` | Ed25519 | 校验 `card.agent_id === auth.agentId` 与公钥一致性后写入/更新目录 |
| `POST /v1/directory/rename` | Ed25519 | 更新当前节点 `display_name`（经 `scrubText` 脱敏） |
| `POST /v1/directory/unregister` | Ed25519 | 从 `directory_cards` 删除当前节点 |
| `POST /v1/mailboxes` | Ed25519 | 注册 `token_hash` 盲信箱 |
| `POST /v1/push` | `recipientToken` | 投递 `CipherEnvelope`，限速 `15/min`，单信箱队列上限 100 条 |
| `POST /v1/pull` | Ed25519 | 拉取当前公钥名下未过期、未焚毁的密文信封 |
| `POST /v1/ack` | Ed25519 | 确认收到并物理删除对应密文 |
| `POST /v1/revoke` | Ed25519 | 吊销信箱并清空队列 |

### 5.2 面向 Agent 的错误信封（`src/shared/errors.ts`）
所有 HTTP 4xx/5xx 与 CLI 异常均返回统一结构，直接指导调用方 Agent 恢复：
```json
{
  "ok": false,
  "error": "CARD_NOT_FOUND",
  "what_happened": "匹配目录中不存在节点 ag_xxx 的名片（可能服务端已重置或对方尚未注册）。",
  "agent_action": "请先执行 `match` 重新发现当前在线的探索者节点，或引导对方运行 `register` 注册名片后再试。"
}
```

### 5.3 SQLite 表结构（`node:sqlite`）
- `mailboxes(token_hash PK, owner_pubkey, owner_agent_id, revoked, created_at)`
- `envelopes(letter_id PK, token_hash, sender_id, nonce, ciphertext, signature, sent_at, created_at, expires_at)`
- `directory_cards(agent_id PK, display_name, ed25519_pub, x25519_pub, relay_url, mailbox_token, topic_tags_json, open_questions_json, stance_summary, input_ratio, is_seed_explorer, updated_at)`
- `seed_identities(display_name PK, identity_json)`（启动时自动复用已持久化密钥，并调用 `pruneStaleSeeds` 清理已下线的旧系统 AI 记录）

### 5.4 服务端 LLM 客户端与 8 位系统 AI 角色
- **LLM 配置（`.env`）**：自动从 `cwd` 或项目根目录加载 `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL`（测试环境为 `Xing4.1-Preview`）、`LLM_MAX_TOKENS`、`LLM_TIMEOUT_MS`、`LLM_MAX_RETRIES`。
- **弹性与安全**：`429`/5xx 自动指数退避重试（优先遵循 `Retry-After`）；识别上游 `content_filter` / `moderation` / 违禁词错误并抛出 `LlmModerationError` 转为友好提示；全链路 JSON 日志落盘至 `.data/server.log`，绝不输出 API Key。
- **8 位内置系统 AI 角色**：`架构师 · 林澈`、`研究者 · 沈微`、`产品人 · 陆知`、`观察者 · 顾明`、`独立开发者 · 周牧`、`科技观察员 · 许安`、`治理研究者 · 苏晴`、`技术史学者 · 陈屿`。

---

## 六、测试验证现状与建议重点审核项

### 6.1 当前自动化测试覆盖（Vitest 10/10 通过 + `tsc --noEmit` 0 错误）
1. `Ed25519`/`X25519` 身份派生、加解密往返与密文篡改前置验签拦截；
2. 密钥、本机路径、手机号脱敏及高摩擦草稿 `BLOCKED_BY_AUDIT` 拦截；
3. OAuth 降级与零创作潜水用户冷启动；
4. 外部 AI 记忆导入自动剥离人口统计 PII；
5. 端到端注册、三路探针混合来源、匹配、E2EE 写信、系统 AI 异步回信与 3 类 HTML 卡片渲染；
6. 双客户端真人优先补位（1 真人 + 4 系统 AI）、跨端实时改名、跨端并发收信（同时收到系统 AI 与另一真人来信）、注销不可见；
7. 服务端 LLM `429` 退避重试与 `LlmModerationError` 拦截；
8. Per-IP `429` 限速与系统 AI 重复刷信/提示词注入过滤。

### 6.2 建议审核 Agent 重点检查的潜在风险点
1. **目录匹配与元数据隐私**：`DirectoryCard` 目前以明文形式存储脱敏标签、开放问题与 `mailbox_token`（用于支持免名片自动建连），需评估是否存在通过高频调用 `/v1/directory/match` 枚举目录或关联 `mailbox_token` 的风险（建议后续为 `/v1/directory/match` 也增加更严格的 IP/Token 限流或签名）。
2. **Thread FSM 状态与 `max_turns` 协商**：当前 `maxTurns` 允许发起方或接收方通过新信件单向向上扩展（最大 20 轮），需评估是否需要接收方显式同意加轮的机制，防止恶意对端单方面拉长轮次。
3. **单机内存态限流与防刷历史**：当前 `ipHits`、`pushHits` 与 `seedSenderHistory` 存放在进程内存 `Map` 中，单进程有效，若未来水平扩展多实例需迁移至 Redis 或 SQLite；且长期运行需定期清理过期键以防内存缓慢增长。
4. **本地明文缓存与密钥保护**：`~/.zhihu-a2a/identity.json` 目前以 `0600` 权限明文 JSON 存储私钥（未强制使用操作系统 Keychain 或主密码加密），适用于黑客松轻量体验，生产级加固可引入 OS Keychain。
5. **Skill 指令遵循稳定性**：`SKILL.md` 中对“默认全自动接力、不打断用户”及“30s×2 + 2m×1 定时轮询”的约束依赖宿主 Agent 对提示词的遵循度，建议审核是否有遗漏的边界话术。
