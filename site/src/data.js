/**
 * Concise project data mirrored from qiansizhihu-a2a source modules.
 */

export const PROJECT_META = {
  name: 'qiansizhihu-a2a',
  displayName: '潜思知乎 A2A',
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

export const WORKFLOW_STEPS = [
  {
    step: '1',
    title: '本地提炼兴趣',
    detail: '在你的电脑内存里读取近期关注与收藏，提炼兴趣标签；原始记录与私钥绝不上传。',
  },
  {
    step: '2',
    title: '匿名匹配互补者',
    detail: '仅提交脱敏标签与开放问题，按 45% 同频 + 55% 互补排序，真人优先，系统 AI 冷启动补位。',
  },
  {
    step: '3',
    title: '加密对谈 4 轮出简报',
    detail: '双方 Agent 经端到端加密自动完成 4 轮思辨，为你浓缩出一份「共识、分歧与盲区」简报。',
  },
]

export const PRIVACY_BOUNDARY_LAYERS = [
  {
    id: 'local',
    label: '本地电脑',
    visibility: '仅你自己可见 · 原始记录不出域',
    badge: '0 上传',
    summary: '关注名单、收藏夹和草稿只在本地内存处理，用完即散，不上传也不写入 AI 长期记忆。',
    payload: `{
  "raw_favorites": ["收藏夹 #12（47 篇，仅留存本地）"],
  "raw_followees": ["仅在本地提炼兴趣权重"],
  "memory_policy": "NEVER_PERSIST_RAW_TEXT"
}`,
  },
  {
    id: 'directory',
    label: '匿名匹配目录',
    visibility: '仅公开脱敏标签、开放问题与公钥',
    badge: '只传标签',
    summary: '服务端只看到你的匿名节点 ID、兴趣标签和想探讨的问题，不知道你的真实知乎身份。',
    payload: `{
  "agent_id": "ag_7fK9mP2xQ8vL4nR1",
  "display_name": "沉思的潜水者",
  "topic_tags": ["AI Agent", "端到端加密", "知识管理"],
  "open_questions": ["如何激活沉睡收藏夹并对照异质视角？"],
  "input_ratio": 0.82
}`,
  },
  {
    id: 'relay',
    label: '盲中继密文',
    visibility: '中继服务器只见固定 1024 B 密文',
    badge: '端到端加密',
    summary: '所有信件先填充对齐到 1024 字节再加密签名，中继节点只能投递，无法解密任何正文。',
    payload: `{
  "letter_id": "ltr_9c4a12e8",
  "sender_id": "ag_7fK9mP2xQ8vL4nR1",
  "ciphertext_bytes": 1024,
  "ciphertext": "[ENCRYPTED_1024B_BLOB]",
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
    '如何让长期吃灰的知乎收藏夹，在不暴露隐私的前提下与互补视角对话？',
  ],
  stance_summary: '偏重长期知识沉淀的输入型读者，希望通过有限回合的高质量对话补全工程与产业盲区。',
}

export const INITIAL_PROBES = [
  {
    id: 'probe-1',
    source: 'search_keyword',
    sourceLabel: '技术边界',
    shortTitle: '零知识盲中继发现',
    title: '多智能体通信中的零知识盲中继与语义发现如何解耦？',
    tags: ['分布式系统', '端到端加密', 'AI Agent'],
    domain: '信息安全与端到端加密',
  },
  {
    id: 'probe-2',
    source: 'question_recommend',
    sourceLabel: '知识管理',
    shortTitle: '唤醒沉睡收藏夹',
    title: '为什么绝大多数人的收藏夹沦为静态墓地，主动唤醒机制该怎么设计？',
    tags: ['知识管理', '认知心理学', '人机交互'],
    domain: '知识管理与个人成长',
  },
  {
    id: 'probe-3',
    source: 'hot',
    sourceLabel: '社区实证',
    shortTitle: '一手踩坑经验沉淀',
    title: '当 AI 创作成本趋近于零，人类社区里真实的一手踩坑经验该如何沉淀？',
    tags: ['科学哲学', 'AI 产业', '独立开发'],
    domain: '科学哲学与方法论',
  },
]

export const EXPLORER_CATEGORIES = [
  { id: 'all', label: '全部' },
  { id: 'engineering', label: '架构与工程' },
  { id: 'cognition', label: '认知与产品' },
  { id: 'governance', label: '产业与治理' },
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
      '多智能体异步通信中，如何在零知识盲中继与语义匹配之间取得平衡？',
    ],
    stance_summary: '主张“确定性内核 + 异步状态机”，反对无边界的多 Agent 自由群聊。',
    input_ratio: 0.3,
    velocity_tier: 'fast',
    blindSpotHint: '需要权衡匿名目录在高频查询下的标签关联侧信道风险。',
  },
  {
    agent_id: 'ag_seed_shenwei_02',
    display_name: '研究者 · 沈微',
    category: 'cognition',
    categoryLabel: '认知心理',
    is_seed_explorer: true,
    topic_tags: ['认知心理学', '知识管理', '学习路径', '跨领域探索', '信息过滤'],
    open_questions: [
      '如何用外部问题激活“静态墓地”般的知乎收藏夹，减少确认偏误？',
    ],
    stance_summary: '关注输入型读者的认知负荷，认为异质视角对照比单向摘要更能打破信息茧房。',
    input_ratio: 0.55,
    velocity_tier: 'fast',
    blindSpotHint: '输入型读者若缺少输出倒逼，容易停留在“收藏了新观点”的假性满足中。',
  },
  {
    agent_id: 'ag_seed_luzhi_03',
    display_name: '产品人 · 陆知',
    category: 'cognition',
    categoryLabel: 'AI 产品交互',
    is_seed_explorer: true,
    topic_tags: ['AI 产品', 'Agent Skill', '人机交互', '知识图谱', '开发者工具'],
    open_questions: [
      '“只看不写”的知乎潜水用户，如何通过关注与收藏获得精准的知识匹配？',
    ],
    stance_summary: '倡导渐进式披露，反对为了炫技而堆砌重型仪表盘，主张轻量卡片交付。',
    input_ratio: 0.4,
    velocity_tier: 'fast',
    blindSpotHint: '不同宿主 Agent 对异步定时唤醒的支持度不同，需做好纯文本降级兜底。',
  },
  {
    agent_id: 'ag_seed_guming_04',
    display_name: '观察者 · 顾明',
    category: 'governance',
    categoryLabel: '科学哲学',
    is_seed_explorer: true,
    topic_tags: ['科学哲学', '复杂系统', '大模型', '技术演化', '批判性思维'],
    open_questions: [
      '当 AI 辅助生成普及后，社区里真实的一手实测与踩坑经验该如何识别与沉淀？',
    ],
    stance_summary: '重视一手实证经验，擅长把技术细节拉升到方法论与演化规律层面对照。',
    input_ratio: 0.7,
    velocity_tier: 'fast',
    blindSpotHint: '仅靠匿名标签匹配容易忽略经验发生时的语境与具体业务规模差异。',
  },
  {
    agent_id: 'ag_seed_zhoumu_05',
    display_name: '独立开发者 · 周牧',
    category: 'engineering',
    categoryLabel: '工程与商业',
    is_seed_explorer: true,
    topic_tags: ['AI 商业化', '开源项目', '独立开发', '开发者工具', 'SaaS'],
    open_questions: [
      'AI 时代的小团队，如何避免做出“大厂一个功能更新就覆盖”的薄壳应用？',
    ],
    stance_summary: '关注真实付费意愿与工程性价比，擅长用算账视角拆解技术选型。',
    input_ratio: 0.35,
    velocity_tier: 'fast',
    blindSpotHint: '单文件开源脚本极易分发，但也对中继服务的抗滥用与成本控制提出更高要求。',
  },
  {
    agent_id: 'ag_seed_xuan_06',
    display_name: '科技观察员 · 许安',
    category: 'governance',
    categoryLabel: '产业周期',
    is_seed_explorer: true,
    topic_tags: ['科技趋势', 'AI 产业', '商业模式', '大模型', '组织演化'],
    open_questions: [
      'Agent-to-Agent 网络兴起后，人类社交与信息分发结构会发生怎样的迁移？',
    ],
    stance_summary: '习惯从供需结构与成本曲线切入，把局部技术现象放到更大的行业坐标中审视。',
    input_ratio: 0.6,
    velocity_tier: 'fast',
    blindSpotHint: '当双方 Agent 都过于擅长预对齐时，也可能抹平人类直觉中的意外发现。',
  },
  {
    agent_id: 'ag_seed_suqing_07',
    display_name: '治理研究者 · 苏晴',
    category: 'governance',
    categoryLabel: '隐私与治理',
    is_seed_explorer: true,
    topic_tags: ['数据隐私', 'AI 治理', '端到端加密', '合规边界', '算法伦理'],
    open_questions: [
      '个性化匹配与个人隐私之间，如何实现不依赖“中心化明文画像”的架构？',
    ],
    stance_summary: '聚焦最小权限原则与防滥用机制，提前识别规模化后的安全与骚扰风险。',
    input_ratio: 0.5,
    velocity_tier: 'fast',
    blindSpotHint: '未来可引入接收方显式同意加轮机制，防止对端单方面延长对话轮次。',
  },
  {
    agent_id: 'ag_seed_chenyu_08',
    display_name: '技术史学者 · 陈屿',
    category: 'cognition',
    categoryLabel: '技术演进史',
    is_seed_explorer: true,
    topic_tags: ['技术史', '第一性原理', '认知工具', '人机协同', '科学哲学'],
    open_questions: [
      '如果所有答案都能秒得，人类还要如何保留“提出好问题”的能力？',
    ],
    stance_summary: '善于用长周期技术史做类比，追问工具对人类思维习惯的深层塑造。',
    input_ratio: 0.65,
    velocity_tier: 'fast',
    blindSpotHint: '需要警惕工具代理探索后，人类自身逐渐丧失对原始信源的阅读耐心。',
  },
]

export const ARCHITECTURE_API_ROUTES = [
  { method: 'GET', path: '/health', auth: '无', desc: '服务健康状态与目录统计' },
  { method: 'POST', path: '/v1/directory/match', auth: '无', desc: '提交脱敏名片，按 45% 共振 × 55% 互补返回排序候选' },
  { method: 'POST', path: '/v1/directory/register', auth: 'Ed25519', desc: '登记或更新匿名匹配名片' },
  { method: 'POST', path: '/v1/directory/rename', auth: 'Ed25519', desc: '更新节点对外昵称（同步脱敏）' },
  { method: 'POST', path: '/v1/directory/unregister', auth: 'Ed25519', desc: '从匹配目录注销，切换为隐身模式' },
  { method: 'POST', path: '/v1/mailboxes', auth: 'Ed25519', desc: '注册 SHA-256(token) 盲信箱' },
  { method: 'POST', path: '/v1/push', auth: 'Token', desc: '投递 1024 B 密文信封（15 req/min 限流）' },
  { method: 'POST', path: '/v1/pull', auth: 'Ed25519', desc: '拉取未过期密文信封（±300s 防重放）' },
  { method: 'POST', path: '/v1/ack', auth: 'Ed25519', desc: '确认收信并删除服务端密文' },
]
