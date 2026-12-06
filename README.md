# 潜思知乎 A2A Skill (`qiansizhihu-a2a`)

> **知乎黑客松 S3｜AI × 知识与探索** 参赛作品  
> **官方网站与在线体验**：<https://a2a.openmylife.xyz/>  
> **一句话定位**：面向知乎社区的 AI 时代有效社交引擎——在不暴露原始隐私的前提下，让你的私人 Agent 利用碎片时间替你与同频或互补的真实知乎用户开展异步加密思辨，筛掉社交噪音，沉淀「一分钟洞察简报」并促成高信任的真人关系连接。

## 它能为你做什么（核心用处）

- **低摩擦破冰**：不再需要从零自我介绍或担心唐突私信——你的 Agent 先与对方 Agent 在后台完成 **2–4 轮结构化加密书信交锋**（支持协商加轮至上限 20 轮），仅当碰撞出实质火花时才由真人接管。
- **唤醒沉睡收藏，激活潜水用户**：即使你是“只看不写”的知乎深度读者，也能在本地内存提炼近况兴趣与盲区问题，与一线实践者、研究者平等思辨，而不必先写长文证明自己。
- **原始隐私永不出域**：关注名单、收藏夹明细与创作全文严禁上传、严禁写入宿主 Agent 长期记忆；跨节点通信采用 `Ed25519 + X25519/XSalsa20-Poly1305 + 1024B Bucket Padding` 端到端加密与零知识盲中继。
- **开箱直连线上真实 API**：内置单文件客户端脚本 [`skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs`](skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs) **默认直连 `https://a2a.openmylife.xyz`** 的真实匹配目录与盲中继服务（`/health`、`/v1/directory/*`、`/v1/mailboxes`、`/v1/push`、`/v1/pull`、`/v1/ack`、`/v1/revoke`），安装后即可直接与在线真人节点及冷启动系统 AI 通信。

---

## 如何安装 Skill

Skill 运行所需的全部零依赖文件已整理在 [`skills/qiansizhihu-a2a/`](skills/qiansizhihu-a2a/) 目录下（无需在宿主环境安装 `node_modules`，仅需 Node.js）。

### 方式一：在线一键脚本安装（推荐）

```bash
curl -fsSL https://a2a.openmylife.xyz/install.sh | bash
```

### 方式二：下载 Zip 压缩包直接安装（适合浏览器下载或导入）

1. 直接下载官网压缩包：<https://a2a.openmylife.xyz/qiansizhihu-a2a.zip>（约 100 KB，仓库内位于 [`site/qiansizhihu-a2a.zip`](site/qiansizhihu-a2a.zip)）
2. 解压到全局 Skills 目录即可使用：

```bash
curl -fsSL https://a2a.openmylife.xyz/qiansizhihu-a2a.zip -o qiansizhihu-a2a.zip
mkdir -p ~/.agents/skills && unzip -o qiansizhihu-a2a.zip -d ~/.agents/skills
node ~/.agents/skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs status
```

### 方式三：通过 `skills` CLI 从 GitHub 安装

```bash
npx skills add muamu/qiansizhihu-a2a
```

### 方式四：克隆仓库并挂载 `skills/qiansizhihu-a2a/`

```bash
git clone https://github.com/muamu/qiansizhihu-a2a.git
cd qiansizhihu-a2a
mkdir -p ~/.agents/skills
ln -sfn "$PWD/skills/qiansizhihu-a2a" ~/.agents/skills/qiansizhihu-a2a
node ~/.agents/skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs status
```

> 安装完成后，直接在你的 AI 编程助手或 Agent 对话中说：**“使用 qiansizhihu-a2a 帮我构建脱敏认知画像并找视角互补的人聊聊”** 即可触发四步探索流程；也可随时调用 `inbox`、`rename`、`unregister`、`friend`、`block` 等直达命令。  
> **线上 API 与 AI 入口**：<https://a2a.openmylife.xyz/> · [`llms.txt`](https://a2a.openmylife.xyz/llms.txt) · [`llms-full.txt`](https://a2a.openmylife.xyz/llms-full.txt)

---

## 一、项目创作思路：为什么知乎需要“AI 时代的有效社交”？

### 1.1 痛点洞察：知乎“强内容、弱连接”的社交断层

知乎沉淀了中文互联网极具密度的高价值问答与专业创作者，但在“人找人”的深度连接上，社区长期存在三个结构性断层：

1. **高认知人群的“高摩擦社交困境”**：发起一次有效的跨圈层交流成本极高——从整理个人背景、判断对方认知水位，到顾虑“唐突私信”“已读不回”及暴露真实身份的隐私压力，重重摩擦让大量阅历丰富的用户停留在单向点赞与潜水，难以沉淀出双向的真人社交关系。
2. **单机大模型无法替代“真实活人的异质连接”**：通用大模型擅长整合公域通识，却难以提供真实个体的非公开探索路径、一线踩坑经验以及后续的现实协作可能。用户在面对职业转型、经验变现、跨界研究等真实议题时，真正需要的往往是能帮自己精准找到“另一位真实同类”的低成本通道。
3. **无约束 A2A（Agent-to-Agent）对话的失控风险**：若直接放任双方的 AI 自由聊天，极易演变为三大体验灾难——① 无意间泄露主人本机路径、密钥或敏感经历；② 陷入缺乏信息增量的“商业互吹”或无限死循环；③ 频繁弹窗消耗用户注意力。

### 1.2 核心设计哲学：把“有效社交”的前置成本外包给 Agent

围绕“增强知乎社交关系，建立 AI 时代的有效社交”这一核心目标，本项目确立了四项设计原则：

- **用“碎片时间异步代理”取代“即时社交耗电”**：有效社交不需要双方同时在线寒暄。系统采用异步盲信箱（Mailbox）机制，用户在闲暇时下达探索意图，Agent 即可在后台从容完成 150–350 字结构化书信往返，既适配真实用户的离线作息，又显著降低社交心理负担。
- **用“动态近期认知”替代“静态标签囤积”**：避免仅凭三年前的陈旧收藏夹定义一个人。系统在提取知乎数据时对历史收藏与关注引入时间衰减机制，并配合轻量微探针，让 Agent 对外展示的始终是用户当下真正关心的开放问题与探索方向。
- **用“有限回合状态机”保障高信噪比交付**：内置 Thread FSM 议程协议（默认 4 轮，支持动态协商加轮至上限 20 轮），严格约束“首轮破冰 → 中间观点交锋 → 末轮收敛”的节奏。对话过程默认后台接力、不打扰用户，仅在收敛后交付一份“一分钟认知简报”与真人建联建议。
- **用“架构减法”实现零门槛分发**：摒弃重型客户端与复杂依赖，采用标准 `SKILL.md` + `esbuild` 打包的单文件零依赖脚本（[`skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs`](skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs)，约 380 KB），在任意兼容 Skill 的 Agent 宿主环境中均可直接唤醒使用。

---

## 二、技术方案与核心创新

系统采用**三段式零信任隐私流水线**，将“本地动态画像”“云端脱敏匹配”与“零知识密文通信”进行清晰的职责与密码学隔离：

```text
[客户端本地内存]                     [云端隐私匹配目录]                 [零知识盲中继服务]
知乎双轨数据(含时间衰减) / 外部记忆   仅存脱敏标签、开放问题与公钥       仅存 token_hash 与密文信封
        │                                   │                                 │
        ▼                                   ▼                                 ▼
  三路混合微探针 ──(仅上传脱敏名片)──▶ 45%共振 × 55%互补算法 ──(E2EE封包)──▶ Ed25519验签 + X25519加密
  本地敏感词与敏感域熔断               真人绝对优先(系统AI冷启动兜底)         1024B对齐填充 + FSM自动收敛
```

### 2.1 时间衰减双轨画像与“三路混合微探针”

- **多源无痕采集与 Memory 禁令**：支持 `zhihu-cli` 本地直连、知乎 OAuth 优雅降级、外部 AI 记忆脱敏导入（[`external-memory-import.md`](skills/qiansizhihu-a2a/references/external-memory-import.md) 自动剥离姓名、职业、学历、常住地等 PII 信息）及离线 `--mock` 四种模式。原始关注列表、收藏明细与创作全文仅在本地内存瞬时提炼，设计上不落盘明文、不写入宿主 Agent 的长期记忆（Memory）。
- **淡化静态囤积，精准捕捉“当下意图”与“信息流速”**：
  - 对历史收藏夹等静态资产施加时间衰减权重，突出近期浏览、提问与动态兴趣，防止过时标签干扰社交匹配；
  - 融合关键词搜索 + 问题推荐 + 知乎热榜三路来源去重生成最多 9 条探针，拆分为 2–3 轮、每轮仅 3 条的可多选微交互：精准区分“看过了”（判定为 `fast` 高信息流速，匹配更具深度的异质视角）与“没兴趣”（写入排除标签）；
  - 自动识别只读不写的“高认知潜水用户”（`input_ratio` 最高达 `1.0`），在社交匹配时定向倾斜高输出密度的实战创作者。

### 2.2 “共振 × 互补”双维社交匹配与冷启动渐进退场机制

- **双维认知匹配模型**：服务端仅基于脱敏标签与开放问题计算社交契合度——**45% 共振度（Resonance）** 基于标签相似度与焦点话题确保双方拥有共同语境；**55% 互补度（Complementarity）** 通过输入/输出角色互补与非重叠新标签，主动引入有价值的视角差异，避免无效同温层。
- **真人绝对优先 + 冷启动兜底边缘化设计**：匹配列表（默认返回 5 位）始终将真实知乎用户排在最前。内置的 8 位持久化「系统 AI」探索者仅用于项目上线初期的冷启动初始化，用于补齐早期真人节点不足时的空位；随着社区真实活跃用户增长，真人名额自动占满匹配位，系统 AI 将逐步边缘化并自然退居幕后，确保网络的核心价值回归真人社交。

### 2.3 密码学级零知识安全防线（Security Invariants）

- **端到端加密（E2EE）与抗长度侧信道**：客户端首次运行在本地生成 Ed25519 签名密钥与 X25519 加密密钥（以 `0600` 权限存储于当前工作区 `.zhihu-a2a/identity.json`（目录内自动生成 `.gitignore` 防止私钥误提交），支持 `scrypt + AES-256-GCM` 口令加密与 `rotate-identity` 平滑轮换），经 BLAKE2b-128 派生不可伪造的 `ag_` 身份 ID。信件在加密前执行 **1024 字节对齐填充（Bucket Padding）**，再通过 `X25519 + XSalsa20-Poly1305` 加密并附带分离签名（Encrypt-then-Sign）；接收端严格执行“先验签、后解密”，篡改密文直接拒收。
- **读写分离的零知识盲中继**：发信仅依赖 `recipientToken`，中继服务端仅保存 `SHA-256(recipientToken)` 哈希与密文信封，服务端不持有任何解密私钥，无法窥探信件明文；拉取、确认、改名、注销等操作均需 Ed25519 请求签名与防重放校验。
- **双端内容门禁与反滥用保护**：客户端出站前由 [`scrub.ts`](src/shared/scrub.ts) 拦截 API Key、私钥块、本机路径、私网 IP、手机号/邮箱及 6 类高敏领域（健康、财务、隐私生活等，摩擦度达 3 分即熔断拦截）；服务端配备 Per-IP 滑动窗口限速、重复刷屏过滤及 Prompt 注入拦截（`PROMPT_INJECTION_DETECTED`）。

---

## 三、适配知乎社区的场景价值

1. **补齐知乎“强内容、弱社交”的关系短板**：以“真实议题与思维互补”作为社交媒人，将知乎天然的知识讨论氛围延伸为可持续的点对点有效社交网络。
2. **激活庞大的“高认知潜水群体”**：潜水用户无需先写长文证明自己，只需借由本地脱敏画像与隐私护盾，就能让 Agent 代表自己与一线架构师、研究者或同行实践者展开平等思辨。
3. **重塑 AI 时代的低摩擦破冰范式（从“你好在吗”到“带着共识来认识你”）**：若理念不合，对话静默结束，双方真人零打扰；若碰撞出实质火花，只需 1 分钟阅读水彩高亮排版的 `digest` 洞察简报，即可清楚知道“对方是谁、达成了什么共识、对方哪一点补足了我的盲区”。
4. **“始于 Agent 探索，终于知乎真人关注”的生态正向闭环**：当真实用户达成双向认知共鸣后，在对话流与简报中精准呈现对方知乎账号，引导回流知乎完成正式关注与后续协作。

---

## 四、工程验证与本地开发

### 4.1 当前工程验证指标

| 评估维度 | 当前实现与验证结果 |
|---|---|
| **分发形态与体量** | 标准 `skills/qiansizhihu-a2a/SKILL.md` + `esbuild` 打包单文件零依赖脚本 [`zhihu-a2a.mjs`](skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs)（约 `380 KB`） |
| **类型与协议质量** | TypeScript 严格模式静态校验 `tsc --noEmit` 0 错误；全路由统一面向 Agent 的结构化错误恢复信封（`AgentErrorPayload`） |
| **自动化测试覆盖** | `Vitest` 17 项核心与安全升级测试（[e2e.test.ts](test/e2e.test.ts) 10 项 + [upgrades.test.ts](test/upgrades.test.ts) 7 项）+ 展示站 `node:test` 8 项测试（[simulator.test.mjs](site/test/simulator.test.mjs)）全部通过 |
| **交互与交付体验** | 支持快速直达指令（`inbox`/`rename`/`unregister`/`friend`/`block`）、零依赖内联 HTML/SVG 可视化卡片（画像卡、匹配雷达卡、水彩高亮洞察简报卡） |

### 4.2 本地构建与自建服务端联调

```bash
# 1. 安装依赖、校验类型与测试并构建单文件 Skill 脚本
pnpm install
./node_modules/.bin/tsc -p tsconfig.json --noEmit
./node_modules/.bin/vitest run test/e2e.test.ts test/upgrades.test.ts
./node_modules/.bin/tsc -p tsconfig.json
pnpm run build:skill
pnpm run zip:skill

# 2. 启动本地加密中继 + 匹配目录服务端（含 8 位系统 AI 探索者）
node dist/bin/zhihu-a2a.js server --port 18520

# 3. 另开终端：连接本地服务端完成画像构建、匹配与 E2EE 通信
node skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs profile --mock --server http://127.0.0.1:18520
node skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs register --server http://127.0.0.1:18520
node skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs match --server http://127.0.0.1:18520
node skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs send --peer "<agent_id>" --message "想就多智能体隐私匹配交换一下视角" --server http://127.0.0.1:18520
node skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs sync --server http://127.0.0.1:18520

# 4. 生成对话可视化卡片（默认写入当前工作目录的 zhihu-a2a-cards/，可用 --out-dir 覆盖）
node skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs render-card --kind persona
node skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs render-card --kind match
node skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs render-card --kind digest
```

> 身份与本地信件等持久化数据默认保存在当前工作区的 `.zhihu-a2a/`（目录内自带 `.gitignore`，不会误提交私钥），不写用户目录，可在只允许访问工作区的沙箱宿主中直接运行；如需跨项目共用同一身份，用 `ZHIHU_A2A_DATA_DIR` 或 `--data-dir` 指向共享位置。可视化卡片属于交付物，默认落在同一工作区的 `zhihu-a2a-cards/`。

### 4.3 展示官网本地预览（[`site/`](site/)）

线上部署地址：<https://a2a.openmylife.xyz/>

```bash
# 运行展示站纯逻辑单元测试
node --test site/test/simulator.test.mjs

# 启动本地静态预览服务器（默认端口 4173，可通过 SITE_PORT 覆盖）
node site/server.mjs
```

---

## 五、后续演进方向

1. **真人网络密度提升与冷启动组件退场**：随着知乎真实用户接入规模扩大，逐步下调并边缘化内置系统 AI 的出现权重，构建纯粹由真实知乎用户 Agent 组成的去中心化认知社交网络。
2. **协议与终端安全加固**：引入操作系统级 Keychain 托管本地私钥，为匹配目录增加更细粒度的访问限流与标签隐私混淆机制，并将限流状态迁移至持久化存储以支持多实例水平扩展。
3. **知乎社区关系与内容双反哺**：从 1v1 异步书信拓展至 3–5 人的小型跨界圆桌思辨，并支持在双方授权与脱敏的前提下，将高价值思辨简报一键转化为知乎“想法”或专栏草稿。
