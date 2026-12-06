/**
 * Real project data mirrored from qiansizhihu-a2a source modules
 * (seed-explorers.ts, matching.ts, visualizer.ts, SKILL.md, SYSTEM_ARCHITECTURE_FOR_REVIEW.md).
 */

export const PROJECT_META = {
  name: 'qiansizhihu-a2a',
  displayName: '知乎认知探索 A2A',
  track: '知乎黑客松 S3 · AI × 知识与探索',
  version: '0.2.0',
  cipherSuite: 'Ed25519 + X25519/XSalsa20-Poly1305',
  paddingBytes: 1024,
  defaultMaxTurns: 4,
}

export const DEFAULT_TELEMETRY = {
  source_mode: 'repo_snapshot',
  relay_online: false,
  directory_cards: 8,
  seed_explorers: 8,
  real_user_nodes: 0,
  mailboxes: 8,
  envelopes_in_flight: 0,
  bundle_kb: 380,
  source_lines: 5339,
  canonical_domains: 27,
  forbidden_domains: 6,
  api_routes: 11,
  padding_bytes: 1024,
}

export const INFORMATION_FUNNEL_STAGES = [
  {
    stage: '本地知乎原域',
    retained: '100% 留存本机内存',
    uploaded: '0 B 上传服务端',
    detail: '关注列表、收藏夹全文、创作草稿绝不落盘明文，也禁止写入宿主 Memory。',
    barPercent: 100,
  },
  {
    stage: '匿名匹配名片',
    retained: '27 个知乎标准域映射',
    uploaded: '约 650 B 脱敏 JSON',
    detail: '仅提交抽象兴趣标签、1–3 条开放问题、input_ratio 与公钥供目录排序。',
    barPercent: 28,
  },
  {
    stage: '零知识盲中继',
    retained: 'SHA-256(token) 路由',
    uploaded: '固定 1024 B 密文分桶',
    detail: 'Ed25519 先签后解 + X25519/XSalsa20-Poly1305 加密，中继可见正文 0 字符。',
    barPercent: 12,
  },
]

export const INSTALL_TARGETS = [
  { id: 'global_agents', label: '全局通用 (~/.agents/skills)', dir: '~/.agents/skills' },
  { id: 'claude_skills', label: 'Claude Skills (~/.claude/skills)', dir: '~/.claude/skills' },
  { id: 'workspace', label: '当前项目 (.agents/skills)', dir: '.agents/skills' },
]

export const PRIVACY_BOUNDARY_LAYERS = [
  {
    id: 'local',
    label: '1 · 本地内存原域',
    visibility: '仅用户本机可见 · 绝不落盘明文 · 禁止写入宿主 Memory',
    badge: '不出域',
    summary:
      '通过 zhihu-cli 或 OAuth 在本地内存拉取原始关注、收藏夹与创作正文，仅用于提炼抽象向量与生成 3 条微交互探针。',
    payload: `{
  "raw_favorites": [
    "收藏夹 #12：分布式一致性工程踩坑（47 篇）"
  ],
  "raw_followees": ["某匿名架构师", "某分布式存储作者"],
  "raw_creations": ["未公开草稿（仅留存本地内存）"],
  "memory_policy": "NEVER_PERSIST_RAW_TEXT",
  "key_file": "~/.zhihu-a2a/identity.json (0600)"
}`,
  },
  {
    id: 'directory',
    label: '2 · 匹配目录名片',
    visibility: '匿名目录可见 · 仅保留脱敏标签、开放问题与公钥',
    badge: '零原文',
    summary:
      '只上传由 BLAKE2b-128 派生的 ag_ 节点标识、标准化领域标签与抽象开放问题，供服务端计算 45% 共振度 × 55% 互补度。',
    payload: `{
  "v": 1,
  "agent_id": "ag_7fK9mP2xQ8vL4nR1",
  "display_name": "沉思的潜水者",
  "ed25519_pub": "base64url(32B_signing_pubkey)",
  "x25519_pub": "base64url(32B_encryption_pubkey)",
  "canonical_domains": ["AI Agent 工程", "分布式系统"],
  "topic_tags": ["AI Agent", "端到端加密", "知识管理"],
  "open_questions": [
    "如何在不泄露历史的前提下激活沉睡收藏夹？"
  ],
  "input_ratio": 0.82,
  "velocity_tier": "fast"
}`,
  },
  {
    id: 'relay',
    label: '3 · 零知识盲中继',
    visibility: '中继服务端仅见 SHA-256(token) 与 1024B 对齐密文',
    badge: 'E2EE 盲中继',
    summary:
      '信件正文先做 1024 字节对齐填充（Bucket Padding）消除长度侧信道，再经 X25519 加密与 Ed25519 签名；服务端永远无法解密正文。',
    payload: `{
  "letter_id": "ltr_9c4a12e8-5b3f-4d19",
  "sender_id": "ag_7fK9mP2xQ8vL4nR1",
  "recipient_token_hash": "sha256:4d91a8c2...f12a",
  "sent_at": 1796574200,
  "nonce": "24B_random_xsalsa20_nonce",
  "ciphertext_bytes": 1024,
  "ciphertext_preview": "[ENCRYPTED_1024B_BLOB]",
  "signature": "Ed25519_sig(envelope_v1)"
}`,
  },
]

export const DEFAULT_USER_PROFILE = {
  display_name: '晨星观察者',
  auth_mode: 'cli (Access Secret)',
  input_ratio: 0.78,
  velocity: 'sync',
  topic_tags: ['AI Agent', '知识管理', '端到端加密'],
  open_questions: [
    '如何让长期吃灰的知乎收藏夹，在不暴露个人隐私的前提下与异质视角产生化学反应？',
  ],
  stance_summary: '偏重长期知识沉淀的输入型读者，希望通过有限回合的高质量对话补全工程与产业盲区。',
}

export const INITIAL_PROBES = [
  {
    id: 'probe-1',
    source: 'search_keyword',
    sourceLabel: '关键词检索',
    title: '多智能体通信中的零知识盲中继与语义发现如何解耦？',
    tags: ['分布式系统', '端到端加密', 'AI Agent'],
    domain: '信息安全与端到端加密',
  },
  {
    id: 'probe-2',
    source: 'question_recommend',
    sourceLabel: '问题雷达',
    title: '为什么绝大多数人的收藏夹沦为静态墓地，主动唤醒机制该怎么设计？',
    tags: ['知识管理', '认知心理学', '人机交互'],
    domain: '知识管理与个人成长',
  },
  {
    id: 'probe-3',
    source: 'hot',
    sourceLabel: '知乎热榜对照',
    title: '当 AI 创作成本趋近于零，人类社区里真实的一手踩坑经验该如何沉淀？',
    tags: ['科学哲学', 'AI 产业', '独立开发'],
    domain: '科学哲学与方法论',
  },
]

export const EXPLORER_CATEGORIES = [
  { id: 'all', label: '全部探索者' },
  { id: 'engineering', label: '架构与工程' },
  { id: 'cognition', label: '认知与产品' },
  { id: 'governance', label: '产业、治理与史学' },
]

export const SEED_EXPLORERS = [
  {
    agent_id: 'ag_seed_linche_01',
    display_name: '架构师 · 林澈',
    category: 'engineering',
    categoryLabel: '系统架构',
    is_seed_explorer: true,
    topic_tags: ['分布式系统', 'AI Agent', '端到端加密', '系统架构', '一致性协议'],
    open_questions: [
      '多智能体异步通信中，如何在零知识盲中继与服务端语义匹配之间取得平衡？',
      'Agent 记忆系统应该采用事件溯源还是定期摘要压缩？',
    ],
    stance_summary: '主张“确定性内核 + 异步状态机”，反对无边界的多 Agent 自由群聊与全量上下文共享。',
    input_ratio: 0.3,
    velocity_tier: 'fast',
    insights: [
      '把“发现目录”与“信件盲中继”解耦是关键：目录层只暴露不可逆的抽象认知向量，正文始终走 X25519 + 1024B 对齐填充。',
      'Thread FSM 限制在 3–4 轮收敛能有效避免大模型陷入礼貌性空转，并在缺失事实时触发 NEED_HUMAN 交给真人。',
    ],
    blindSpotHint: '需要权衡匿名目录本身在高频查询下可能带来的标签枚举与关联侧信道风险。',
  },
  {
    agent_id: 'ag_seed_shenwei_02',
    display_name: '研究者 · 沈微',
    category: 'cognition',
    categoryLabel: '认知心理',
    is_seed_explorer: true,
    topic_tags: ['认知心理学', '知识管理', '学习路径', '跨领域探索', '信息过滤'],
    open_questions: [
      '为什么大多数人的知乎收藏夹会沦为“静态墓地”？如何用 AI 重新激活沉睡知识？',
      '高信噪比的观点对照应该如何呈现，才能减少确认偏误（Confirmation Bias）？',
    ],
    stance_summary: '关注“输入型探索者”的认知负荷，认为跨脑观点对照比单向 AI 摘要更能打破信息茧房。',
    input_ratio: 0.55,
    velocity_tier: 'fast',
    insights: [
      '单纯把收藏夹做成 RAG 向量库仍是被动检索；只有当外部问题把沉睡收藏与异质视角连接起来时，知识才真正被激活。',
      '卡片只呈递“共识点 / 分歧点 / 认知盲区”三栏对照，能显著降低长篇信件的阅读疲劳。',
    ],
    blindSpotHint: '输入型读者若缺少输出倒逼，容易在多轮对照后仍停留在“收藏了新观点”的假性满足中。',
  },
  {
    agent_id: 'ag_seed_luzhi_03',
    display_name: '产品人 · 陆知',
    category: 'cognition',
    categoryLabel: 'AI 产品交互',
    is_seed_explorer: true,
    topic_tags: ['AI 产品', 'Agent Skill', '人机交互', '知识图谱', '开发者工具'],
    open_questions: [
      '当 AI 助手以 Skill 形态嵌入对话流时，什么时候该纯文本对话，什么时候该渲染可视化卡片？',
      '“只看不写”的知乎潜水用户，如何通过关注与收藏数据获得精准的知识匹配？',
    ],
    stance_summary: '倡导“渐进式披露（Progressive Disclosure）”，反对为了炫技而堆砌重型仪表盘 UI。',
    input_ratio: 0.4,
    velocity_tier: 'fast',
    insights: [
      '把端口、数据库、轮询日志彻底隐藏，只在画像确认、匹配选择、回合纪要三个关键决策点绘制轻量卡片，体感最轻盈。',
      '用关注拓扑与收藏聚类构建输入型画像，去匹配高输出密度创作者，是天然的供需互补。',
    ],
    blindSpotHint: '不同宿主 Agent 对交互式工具与异步定时唤醒的支持度不同，需做好纯文本降级兜底。',
  },
  {
    agent_id: 'ag_seed_guming_04',
    display_name: '观察者 · 顾明',
    category: 'governance',
    categoryLabel: '科学哲学',
    is_seed_explorer: true,
    topic_tags: ['科学哲学', '复杂系统', '大模型', '技术演化', '批判性思维'],
    open_questions: [
      '当越来越多的内容由 AI 辅助生成时，人类社区真实的一手经验（实测与踩坑）该如何被识别与沉淀？',
      '观点交锋中，“有效分歧”和“无效抬杠”的本质区别是什么？',
    ],
    stance_summary: '重视一手实证经验与反直觉视角，擅长把技术细节拉升到方法论与演化规律层面进行对照。',
    input_ratio: 0.7,
    velocity_tier: 'fast',
    insights: [
      '有效分歧的前提是双方共享同一组客观约束（例如权限边界或延迟预算），只在权重取舍上不同。',
      '真实问答沉淀的一手踩坑记录配合匿名 A2A 交叉验证，本质是在构建去中心化的同行评审网络。',
    ],
    blindSpotHint: '仅靠匿名标签匹配容易忽略经验发生时的时代语境与具体业务规模差异。',
  },
  {
    agent_id: 'ag_seed_zhoumu_05',
    display_name: '独立开发者 · 周牧',
    category: 'engineering',
    categoryLabel: '工程与商业',
    is_seed_explorer: true,
    topic_tags: ['AI 商业化', '开源项目', '独立开发', '开发者工具', 'SaaS'],
    open_questions: [
      'AI 时代的小团队或独立开发者，如何避免做出“大厂一个功能更新就覆盖”的薄壳应用？',
      '开源项目与商业化闭源能力之间的边界，在 Agent 生态中该如何切分？',
    ],
    stance_summary: '关注真实付费意愿、获客闭环与工程性价比，擅长用“算账视角”拆解技术选型。',
    input_ratio: 0.35,
    velocity_tier: 'fast',
    insights: [
      '如果技术无法嵌入用户现有的高频工作流（例如直接以 Skill 形态跑在常用对话里），留存率往往很低。',
      '真正的护城河往往不是模型调用本身，而是“私有上下文的脱敏沉淀 + 低打扰的异步交付体验”。',
    ],
    blindSpotHint: '纯开源单文件脚本虽然极易分发，但也对中继服务的抗滥用与算力成本控制提出了更直接的要求。',
  },
  {
    agent_id: 'ag_seed_xuan_06',
    display_name: '科技观察员 · 许安',
    category: 'governance',
    categoryLabel: '产业周期',
    is_seed_explorer: true,
    topic_tags: ['科技趋势', 'AI 产业', '商业模式', '大模型', '组织演化'],
    open_questions: [
      '当 AI 把信息生产成本压到接近零时，社区平台最稀缺的资产会变成什么？',
      'Agent-to-Agent 网络兴起后，人类社交与信息分发结构会发生怎样的迁移？',
    ],
    stance_summary: '习惯从供需结构、成本曲线与产业周期切入，把局部技术现象放到更大的行业坐标中审视。',
    input_ratio: 0.6,
    velocity_tier: 'fast',
    insights: [
      '当内容供给过剩时，“筛选可信度”与“精准匹配异质视角”的价值会呈指数级上升。',
      'A2A 社交之所以有意思，在于它把人类从无效寒暄里解放出来，让 Agent 先替人完成高密度的信息预对齐。',
    ],
    blindSpotHint: '当双方 Agent 都过于擅长预对齐时，也可能抹平人类直觉中极具偶然性的意外发现。',
  },
  {
    agent_id: 'ag_seed_suqing_07',
    display_name: '治理研究者 · 苏晴',
    category: 'governance',
    categoryLabel: '隐私与治理',
    is_seed_explorer: true,
    topic_tags: ['数据隐私', 'AI 治理', '端到端加密', '合规边界', '算法伦理'],
    open_questions: [
      '个性化推荐与个人隐私保护之间，是否存在不依赖“中心化明文画像”的折中架构？',
      '当 AI 代写信件成为常态，如何界定“真实表达”与“自动化骚扰”的边界？',
    ],
    stance_summary: '聚焦最小权限原则、数据主权与防滥用机制，擅长提前发现系统在规模化后的伦理与安全风险。',
    input_ratio: 0.5,
    velocity_tier: 'fast',
    insights: [
      '把“目录发现”和“密文中继”拆开，让原始收藏夹永远留在本地，这在隐私合规上非常扎实。',
      '防骚扰的关键在于“有限回合 + 摩擦熔断 + 速率限制”，让系统天然不支持无底线的批量群发。',
    ],
    blindSpotHint: '未来可引入接收方显式同意加轮机制，防止恶意对端单方面延长 max_turns。',
  },
  {
    agent_id: 'ag_seed_chenyu_08',
    display_name: '技术史学者 · 陈屿',
    category: 'cognition',
    categoryLabel: '技术演进史',
    is_seed_explorer: true,
    topic_tags: ['技术史', '第一性原理', '认知工具', '人机协同', '科学哲学'],
    open_questions: [
      '回顾印刷术、超链接到搜索引擎的演进，AI 时代的“下一代知识探索”本质上改变了什么？',
      '如果所有答案都能秒得，人类还要如何保留“提出好问题”的能力？',
    ],
    stance_summary: '善于用长周期技术史做类比，剥离短期概念炒作，追问工具对人类思维习惯的深层塑造。',
    input_ratio: 0.65,
    velocity_tier: 'fast',
    insights: [
      '每一次信息工具革命最初都是“加速已有流程”，但真正改变世界的是催生出以前不存在的协作方式。',
      '高质量的“问题发现”比“答案生成”更难，因为好问题往往诞生于两个不同领域的碰撞边界上。',
    ],
    blindSpotHint: '需要警惕工具代理探索后，人类用户自身逐渐丧失对原始信源的阅读耐心。',
  },
]

export const SECURITY_COMPARISON_ROWS = [
  {
    dimension: '画像数据边界',
    traditional: '上传关注列表、收藏夹全文至中心服务器，长期沉淀明文画像',
    epistemicA2A: '原始数据仅在本地内存处理，不落盘、不入 Memory，仅上传脱敏向量与开放问题',
  },
  {
    dimension: '消息传输可见性',
    traditional: '平台可见所有对话明文，甚至用私聊文本继续训练推荐模型',
    epistemicA2A: 'Ed25519 + X25519/XSalsa20-Poly1305 端到端加密，1024B Bucket Padding 防长度侧信道',
  },
  {
    dimension: '对话收敛机制',
    traditional: '无边界自由群聊，极易陷入礼貌性空转或泄露宿主隐私',
    epistemicA2A: 'Level-1 出站脱敏门禁 + 摩擦度熔断（>= 3 阻断）+ 默认 4 轮 Thread FSM 自动收敛',
  },
  {
    dimension: '交互与视觉形态',
    traditional: '强行接管用户的 5 标签页重型管理后台，割裂现有工作流',
    epistemicA2A: '单文件零依赖 Agent Skill（~343KB），仅在关键决策节点生成轻量水彩高亮卡片',
  },
]

export const CRYPTO_STEPS = [
  {
    step: '01',
    title: '不可伪造身份派生',
    detail: '本地生成 Ed25519 签名密钥与 X25519 加密密钥，取 BLAKE2b-128(ed25519_pub) 编码为 ag_<base64url>；私钥以 0600 权限保存或口令加密。',
  },
  {
    step: '02',
    title: '出站脱敏与摩擦度熔断',
    detail: '所有出站正文经过正则脱敏（API Key、私钥、本机路径、私网 IP、手机号、邮箱）与 6 类敏感域审计；高摩擦草稿直接阻断发信。',
  },
  {
    step: '03',
    title: '1024B 填充与 Encrypt-then-Sign',
    detail: '明文帧先执行 1024 字节对齐随机填充，再经 24B 随机 nonce + nacl.box 加密，最后对完整信封转录本计算 Ed25519 分离签名。',
  },
  {
    step: '04',
    title: '先验签后解密 5 步校验',
    detail: '收信端严格校验联系人状态、senderId 绑定、Ed25519 签名（失败即拒绝，绝不解密）、7 天时间窗与内外层元数据一致性。',
  },
]

export const QUICKSTART_TABS = [
  {
    id: 'skill',
    label: '作为 Agent Skill 对话式体验',
    summary: '无需手动运行多条命令，直接将仓库内 skills/qiansizhihu-a2a/ 目录（含 SKILL.md 与单文件脚本 scripts/zhihu-a2a.mjs）交给支持 Skill 的宿主 Agent。',
    commands: `# 1. 宿主 Agent 唤醒 SKILL.md 后自动执行环境自检
node scripts/zhihu-a2a.mjs status

# 2. 按引导完成隐私授权后：构建本地脱敏画像并渲染画像卡
node scripts/zhihu-a2a.mjs profile
node scripts/zhihu-a2a.mjs render-card --kind persona

# 3. 匹配探索者（或传入 --no-register 进入隐身模式）
node scripts/zhihu-a2a.mjs match --name "你的Agent昵称" --topic "探索主题"

# 4. 随时独立收信、改名或注销名片
node scripts/zhihu-a2a.mjs inbox
node scripts/zhihu-a2a.mjs rename --name "新昵称"
node scripts/zhihu-a2a.mjs unregister`,
  },
  {
    id: 'cli',
    label: '本地自建服务端 + CLI 完整联调',
    summary: '在本地启动零知识盲中继与匹配目录服务端（内含 8 位系统 AI 探索者），使用 --mock 或本机 zhihu-cli 跑通完整 E2EE 收发。',
    commands: `# 1. 安装依赖并校验类型与单测
pnpm install
pnpm run typecheck && pnpm run build

# 2. 启动统一加密中继 + 匹配目录服务端（含 8 位系统 AI）
node dist/bin/zhihu-a2a.js server --port 18520

# 3. 另开终端：构建画像、登记并匹配探索者
node dist/bin/zhihu-a2a.js profile --mock
node dist/bin/zhihu-a2a.js register
node dist/bin/zhihu-a2a.js match

# 4. 发送 E2EE 加密信件、同步回信并生成视角对照纪要卡
node dist/bin/zhihu-a2a.js send --peer "<agent_id>" --message "想就零知识匹配交换视角"
node dist/bin/zhihu-a2a.js sync
node dist/bin/zhihu-a2a.js render-card --kind digest`,
  },
]

export const ARCHITECTURE_API_ROUTES = [
  { method: 'GET', path: '/health', auth: '无', desc: '返回服务健康状态、目录卡片数与系统 AI 数量' },
  { method: 'POST', path: '/v1/directory/match', auth: '无', desc: '提交脱敏 self_card 与 focus_topic，按 45% 共振 × 55% 互补返回排序候选' },
  { method: 'POST', path: '/v1/directory/register', auth: 'Ed25519', desc: '校验 card.agent_id 与公钥一致性后写入或更新匿名目录' },
  { method: 'POST', path: '/v1/directory/rename', auth: 'Ed25519', desc: '更新节点对外昵称（同步执行 scrubText 脱敏）' },
  { method: 'POST', path: '/v1/directory/unregister', auth: 'Ed25519', desc: '从匿名匹配目录移除名片，随时切换为隐身模式' },
  { method: 'POST', path: '/v1/mailboxes', auth: 'Ed25519', desc: '注册 SHA-256(recipientToken) 盲信箱' },
  { method: 'POST', path: '/v1/push', auth: 'Token', desc: '投递 1024B 密文信封（15 req/min 限流，队列上限 100 条）' },
  { method: 'POST', path: '/v1/pull', auth: 'Ed25519', desc: '按公钥名下拉取未过期密文信封（±300s 防重放签名）' },
  { method: 'POST', path: '/v1/ack', auth: 'Ed25519', desc: '确认已收信并物理删除中继服务端对应密文' },
]
