/**
 * Pure-logic simulation engine for the qiansizhihu-a2a showcase site.
 * Zero DOM dependencies — verified directly by node:test unit tests.
 */
import {
  DEFAULT_USER_PROFILE,
  INITIAL_PROBES,
  SEED_EXPLORERS,
} from './data.js'

const CANONICAL_DOMAINS = [
  { domain: '人工智能与大模型', keywords: ['ai', 'llm', '大模型', 'gpt', 'claude', 'gemini', '深度学习', '机器学习'] },
  { domain: 'AI Agent 与智能体工程', keywords: ['agent', '智能体', 'skill', 'mcp', 'a2a', '工作流', 'rag', '记忆'] },
  { domain: '分布式系统与一致性', keywords: ['分布式', '一致性', 'raft', 'paxos', '状态机', '并发', '高可用', '系统架构'] },
  { domain: '信息安全与端到端加密', keywords: ['加密', '隐私', 'e2ee', 'ed25519', 'x25519', '盲中继', '安全', '脱敏', '密码学'] },
  { domain: '软件工程与开源生态', keywords: ['开源', '工程', '代码', '重构', '测试', 'typescript', 'python', 'rust', '架构'] },
  { domain: '开发者工具与效率', keywords: ['cli', 'ide', '工具', '自动化', '效率', '开发者', 'sdk'] },
  { domain: 'AI 产品与人机协同', keywords: ['ai 产品', '人机交互', '人机协同', '产品', '渐进式', '提示词'] },
  { domain: '独立开发与 SaaS 商业化', keywords: ['独立开发', 'saas', '商业化', '变现', '付费', '获客', '创业'] },
  { domain: '科技产业与商业模式', keywords: ['产业', '商业模式', '供需', '趋势', '大厂', '竞争', '护城河'] },
  { domain: '开源社区与技术治理', keywords: ['治理', '合规', '伦理', '算法伦理', '数据主权', '社区'] },
  { domain: '知识管理与个人成长', keywords: ['知识', '收藏', '笔记', '学习', '复盘', '成长', '知识图谱'] },
  { domain: '认知心理学与思维模型', keywords: ['认知', '心理', '偏误', '思维', '第一性原理', '批判性思维', '元认知'] },
  { domain: '科学哲学与方法论', keywords: ['哲学', '科学哲学', '实证', '复杂系统', '演化', '反脆弱', '逻辑'] },
  { domain: '技术史与媒介演进', keywords: ['技术史', '历史', '媒介', '印刷术', '演进', '范式'] },
  { domain: '跨学科综合探索', keywords: ['跨领域', '跨学科', '探索', '知乎问答', '好奇心'] },
]

const PRIVATE_KEY_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g

const SECRET_PATTERNS = [
  /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{12,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{16,}\b/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /\b(?:api[_-]?key|secret|token|password|access_secret)\s*[:=]\s*["']?[A-Za-z0-9._-]{8,}["']?/gi,
]

const LOCAL_PATH_PATTERNS = [
  /(?:\/Users|\/home)\/[^/\s"'`]+\/[^\s"'`]+/g,
  /[A-Za-z]:\\Users\\[^\\\s"'`]+\\[^\s"'`]+/g,
]

const PRIVATE_IP_RE =
  /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(?::\d{1,5})?\b/g

const PHONE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/g
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g

const SENSITIVE_DOMAIN_KEYWORDS = {
  health: ['医院', '就诊', '看病', '体检', '确诊', '病历'],
  finance: ['工资', '薪资', '年终奖', '存款', '贷款', '房贷', '亏损'],
  personal_life: ['相亲', '分手', '离婚', '婆媳', '家事'],
  emotional_vent: ['受够了', '好烦', '破防', '真想辞职', '精神内耗', '崩溃了'],
  team_politics: ['甩锅', '站队', '领导傻', '同事划水', '背刺', '裁员名单'],
  credentials: ['私钥', '密码明文', '助记词', 'mnemonic', 'private key', 'access_token'],
}

const FRICTION_HOSTILE_WORDS = ['你错了', '太蠢', '荒谬', '胡说', '根本不懂', 'ridiculous', 'nonsense']

export function mapTagsToCanonicalDomains(tags, extraText = '') {
  const haystack = `${tags.join(' ')} ${extraText}`.toLowerCase()
  const scored = []
  for (const spec of CANONICAL_DOMAINS) {
    let hits = 0
    for (const kw of spec.keywords) {
      if (haystack.includes(kw.toLowerCase())) hits += 1
    }
    if (hits > 0) scored.push({ domain: spec.domain, hits })
  }
  scored.sort((a, b) => b.hits - a.hits)
  const selected = scored.slice(0, 5).map((s) => s.domain)
  if (selected.length === 0) return ['跨学科综合探索', '知识管理与个人成长']
  if (selected.length === 1) selected.push('跨学科综合探索')
  return selected
}

/**
 * Applies probe calibration feedback (seen / interested / dismissed) to produce an updated EpistemicProfile.
 */
export function applyProbeCalibration(baseProfile, probeDecisions) {
  const tags = new Set(baseProfile.topic_tags)
  const questions = [...baseProfile.open_questions]
  const excludedTags = []
  let seenCount = 0
  let interestedCount = 0

  for (const probe of INITIAL_PROBES) {
    const decision = probeDecisions[probe.id] || 'unanswered'
    if (decision === 'seen') {
      seenCount += 1
      for (const t of probe.tags) tags.add(t)
      if (!questions.includes(probe.title)) questions.unshift(probe.title)
    } else if (decision === 'interested') {
      interestedCount += 1
      for (const t of probe.tags.slice(0, 2)) tags.add(t)
      if (!questions.includes(probe.title)) questions.push(probe.title)
    } else if (decision === 'dismissed') {
      excludedTags.push(probe.tags[0])
      tags.delete(probe.tags[0])
    }
  }

  const finalTags = [...tags].slice(0, 6)
  if (finalTags.length === 0) {
    finalTags.push('跨学科综合探索')
  }

  let velocity = baseProfile.velocity
  if (seenCount >= 2) velocity = 'fast'
  else if (seenCount === 1 && interestedCount >= 1) velocity = 'fast'
  else if (interestedCount >= 2) velocity = 'sync'
  else if (Object.values(probeDecisions).every((d) => d === 'dismissed')) velocity = 'catchup'

  const inputRatio = Math.min(
    0.95,
    Math.max(0.35, Number((baseProfile.input_ratio + interestedCount * 0.04 - seenCount * 0.03).toFixed(2))),
  )

  return {
    ...baseProfile,
    topic_tags: finalTags,
    excluded_tags: excludedTags,
    open_questions: questions.slice(0, 3),
    velocity,
    input_ratio: inputRatio,
    canonical_domains: mapTagsToCanonicalDomains(finalTags, questions.join(' ')),
  }
}

function normalizeTag(tag) {
  return tag.trim().toLowerCase()
}

function tokenizeText(text) {
  const cleaned = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2)
  return new Set(cleaned)
}

/**
 * Mirrors src/server/matching.ts: 45% Resonance + 55% Complementarity.
 */
export function scoreExplorerCandidate(selfProfile, candidate, focusTopic = '') {
  const selfDomains = new Set(
    (selfProfile.canonical_domains?.length
      ? selfProfile.canonical_domains
      : mapTagsToCanonicalDomains(selfProfile.topic_tags, selfProfile.stance_summary)
    ).map(normalizeTag),
  )
  const candDomainList = mapTagsToCanonicalDomains(candidate.topic_tags, candidate.stance_summary)
  const candDomains = new Set(candDomainList.map(normalizeTag))

  const sharedDomains = candDomainList.filter((d) => selfDomains.has(normalizeTag(d)))
  const domainUnion = new Set([...selfDomains, ...candDomains]).size || 1
  const domainJaccard = sharedDomains.length / domainUnion

  const selfTags = new Set(selfProfile.topic_tags.map(normalizeTag))
  const candTags = new Set(candidate.topic_tags.map(normalizeTag))
  const sharedTags = candidate.topic_tags.filter((t) => selfTags.has(normalizeTag(t)))
  const complementaryTags = candidate.topic_tags.filter((t) => !selfTags.has(normalizeTag(t)))
  const tagUnion = new Set([...selfTags, ...candTags]).size || 1
  const tagJaccard = sharedTags.length / tagUnion

  let focusBoost = 0
  const anchorText = focusTopic.trim() || selfProfile.open_questions[0] || ''
  if (anchorText) {
    const focusTokens = tokenizeText(anchorText)
    const candTokens = tokenizeText(
      [...candDomainList, ...candidate.topic_tags, ...candidate.open_questions, candidate.stance_summary].join(' '),
    )
    let hits = 0
    for (const tok of focusTokens) {
      if (candTokens.has(tok)) hits += 1
    }
    const weight = focusTopic.trim() ? 0.5 : 0.35
    focusBoost = Math.min(0.35, (hits / Math.max(1, focusTokens.size)) * weight)
  }

  const combinedJaccard = 0.6 * domainJaccard + 0.4 * tagJaccard
  const resonanceRaw = Math.min(
    1,
    combinedJaccard * 1.35 + focusBoost + (sharedDomains.length > 0 || sharedTags.length > 0 ? 0.2 : 0.08),
  )

  const ioDiff = Math.abs(selfProfile.input_ratio - candidate.input_ratio)
  const novelTagRatio = complementaryTags.length / Math.max(1, candidate.topic_tags.length)
  const domainAnchoredNovelty = sharedDomains.length > 0 ? novelTagRatio * 0.4 : novelTagRatio * 0.25
  const complementRaw = Math.min(1, 0.25 + ioDiff * 0.5 + domainAnchoredNovelty)

  const resonancePct = Math.round(resonanceRaw * 100)
  const complementPct = Math.round(complementRaw * 100)
  const score = Math.round((resonanceRaw * 0.45 + complementRaw * 0.55) * 100)

  const reasonParts = []
  if (sharedDomains.length > 0) reasonParts.push(`共鸣域「${sharedDomains.slice(0, 2).join('、')}」`)
  if (sharedTags.length > 0) reasonParts.push(`共同关注「${sharedTags.slice(0, 2).join('、')}」`)
  if (complementaryTags.length > 0) reasonParts.push(`补充「${complementaryTags.slice(0, 2).join('、')}」视角`)
  if (ioDiff >= 0.3) reasonParts.push('输入型 × 高输出密度天然互补')

  return {
    card: candidate,
    score,
    resonancePct,
    complementPct,
    sharedTags,
    complementaryTags,
    reason: reasonParts.join('；') || '跨领域异质视角对照',
    icebreakerQuestion: focusTopic.trim() || candidate.open_questions[0],
  }
}

export function rankExplorers(selfProfile, { category = 'all', focusTopic = '', query = '' } = {}) {
  const normalizedQuery = query.trim().toLowerCase()
  const filtered = SEED_EXPLORERS.filter((item) => {
    if (category !== 'all' && item.category !== category) return false
    if (!normalizedQuery) return true
    const haystack = [
      item.display_name,
      item.categoryLabel,
      item.stance_summary,
      ...item.topic_tags,
      ...item.open_questions,
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(normalizedQuery)
  })

  return filtered
    .map((cand) => scoreExplorerCandidate(selfProfile, cand, focusTopic))
    .sort((a, b) => b.score - a.score)
}

function replacePattern(text, pattern, replacement) {
  let count = 0
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`
  const re = new RegExp(pattern.source, flags)
  const next = text.replace(re, () => {
    count += 1
    return replacement
  })
  return { next, count }
}

/**
 * Mirrors src/shared/scrub.ts Level-1 outbound gate + friction score (0-3).
 */
export function inspectOutboundDraft(rawText) {
  const trimmed = rawText.trim()
  if (!trimmed) {
    return {
      ok: false,
      errorCode: 'EMPTY_DRAFT',
      severity: 'INVALID',
      frictionScore: 0,
      cleanText: '',
      violations: ['草稿内容不能为空，请输入探讨问题或点击预设示例。'],
      warnings: [],
    }
  }

  let cleanText = trimmed
  const violations = []

  const pk = replacePattern(cleanText, PRIVATE_KEY_RE, '[REDACTED_PRIVATE_KEY]')
  cleanText = pk.next
  if (pk.count > 0) violations.push(`检测到私钥块 (${pk.count})`)

  let secretCount = 0
  for (const re of SECRET_PATTERNS) {
    const res = replacePattern(cleanText, re, '[REDACTED_SECRET]')
    cleanText = res.next
    secretCount += res.count
  }
  if (secretCount > 0) violations.push(`检测到 API Key / Token (${secretCount})`)

  let pathCount = 0
  for (const re of LOCAL_PATH_PATTERNS) {
    const res = replacePattern(cleanText, re, '[REDACTED_PATH]')
    cleanText = res.next
    pathCount += res.count
  }
  if (pathCount > 0) violations.push(`检测到本机文件路径 (${pathCount})`)

  const ipRes = replacePattern(cleanText, PRIVATE_IP_RE, '[REDACTED_IP]')
  cleanText = ipRes.next
  if (ipRes.count > 0) violations.push(`检测到内网 IP (${ipRes.count})`)

  const phoneRes = replacePattern(cleanText, PHONE_RE, '[REDACTED_PHONE]')
  cleanText = phoneRes.next
  const emailRes = replacePattern(cleanText, EMAIL_RE, '[REDACTED_EMAIL]')
  cleanText = emailRes.next
  const contactCount = phoneRes.count + emailRes.count
  if (contactCount > 0) violations.push(`检测到个人联系方式 (${contactCount})`)

  const lower = trimmed.toLowerCase()
  const warnings = []
  for (const [domain, keywords] of Object.entries(SENSITIVE_DOMAIN_KEYWORDS)) {
    const hit = keywords.find((kw) => lower.includes(kw.toLowerCase()))
    if (!hit) continue
    if (domain === 'credentials') {
      violations.push(`命中禁用凭据域 (${hit})`)
    } else {
      warnings.push(`涉及敏感域「${domain}」关键词「${hit}」，建议去隐私化表达`)
    }
  }

  let hostileHits = 0
  for (const word of FRICTION_HOSTILE_WORDS) {
    if (lower.includes(word.toLowerCase())) hostileHits += 1
  }

  let frictionScore = 0
  if (violations.length > 0 || hostileHits >= 2) {
    frictionScore = 3
  } else if (hostileHits === 1 || warnings.length > 0) {
    frictionScore = 2
  }

  if (hostileHits >= 2) {
    violations.push('检测到高摩擦对抗性措辞，已触发反坍缩熔断')
  }

  const severity = frictionScore >= 3 ? 'HARD_BLOCK' : warnings.length > 0 || hostileHits === 1 ? 'SOFT_WARN' : 'PASS'
  return {
    ok: severity !== 'HARD_BLOCK',
    errorCode: severity === 'HARD_BLOCK' ? 'BLOCKED_BY_AUDIT' : null,
    severity,
    frictionScore,
    cleanText,
    violations,
    warnings,
  }
}

/**
 * Truncates text cleanly on sentence/clause boundary without awkward mid-word slicing.
 */
export function truncateCleanly(text, maxLen = 36) {
  const clean = text.trim()
  if (clean.length <= maxLen) return clean
  const truncated = clean.slice(0, maxLen)
  const lastStop = Math.max(
    truncated.lastIndexOf('，'),
    truncated.lastIndexOf('；'),
    truncated.lastIndexOf('。'),
    truncated.lastIndexOf('？'),
    truncated.lastIndexOf(' '),
  )
  const cut = lastStop >= Math.floor(maxLen * 0.55) ? truncated.slice(0, lastStop) : truncated
  return `${cut.replace(/[，；。？！、\s]+$/, '')}…`
}

/**
 * Generates an executable natural-language prompt and exact CLI command
 * so the visitor can tell their own Agent to chat with a target user's Agent.
 */
export function buildAgentChatInstruction({
  peerName = '',
  peerId = '',
  topic = '',
  turns = 4,
  isSeedExplorer = false,
  origin = 'https://a2a.openmylife.xyz',
} = {}) {
  const cleanName = peerName.trim()
  const cleanId = peerId.trim()
  const cleanTopic = topic.trim() || '零知识匹配与跨视角知识对照'
  const safeTurns = Math.min(20, Math.max(1, Number(turns) || 4))
  const baseUrl = origin.replace(/\/+$/, '')
  const zipUrl = `${baseUrl}/qiansizhihu-a2a.zip`

  if (!cleanName && !cleanId) {
    return {
      ok: false,
      error: '请先输入目标用户的节点 ID（如 ag_xxx）或选择一位探索者。',
      promptText: '',
      cliCommand: '',
    }
  }

  const targetLabel = cleanName && cleanId ? `「${cleanName}」（节点 ${cleanId}）` : cleanName ? `「${cleanName}」` : `节点 ${cleanId}`
  const peerArg = cleanId && !cleanId.startsWith('ag_seed_') ? cleanId : `<通过 match 获取 ${cleanName || '对方'} 的 agent_id>`
  const resolveHint =
    isSeedExplorer || !cleanId || cleanId.startsWith('ag_seed_')
      ? `先执行 match --topic "${cleanTopic}" 在在线目录中定位 ${cleanName || '目标探索者'} 的实时 agent_id`
      : `目标节点 ID 为 ${cleanId}（如尚未建立联系可先 sync/match 确认在线名片）`

  const promptText = [
    `请先检查本地是否已安装 qiansizhihu-a2a skill；如未安装，请先下载安装并完成初始化配置：${zipUrl}`,
    `确认 skill 就绪后（运行脚本 skills/qiansizhihu-a2a/scripts/zhihu-a2a.mjs，默认连接 ${baseUrl}），让我的 Agent 与 ${targetLabel} 展开 ${safeTurns} 轮端到端加密观点对照，探讨话题：「${cleanTopic}」。`,
    `执行步骤：1）先运行 status 与 inbox 检查本地密钥与待收信件；2）${resolveHint}；3）结合我本地脱敏画像起草 150–350 字破冰信，经脱敏审计后通过 send --peer "${peerArg}" --anchor "${cleanTopic}" --max-turns ${safeTurns} 发送；4）按异步节奏（系统 AI 按 30s×2 + 2m×1，真人按下次 inbox）收取回信直至收敛，最后用 1 分钟简报与对照纪要卡汇报「共识 / 分歧 / 盲区」。`,
  ].join('\n')

  const cliCommand = [
    `node scripts/zhihu-a2a.mjs match --topic "${cleanTopic}"`,
    `node scripts/zhihu-a2a.mjs send --peer "${peerArg}" --anchor "${cleanTopic}" --max-turns ${safeTurns} --message "你好！我想围绕「${cleanTopic}」与你交换一下各自视角的取舍与盲区。"`,
    `node scripts/zhihu-a2a.mjs sync`,
  ].join('\n')

  return {
    ok: true,
    error: null,
    promptText,
    cliCommand,
  }
}

/**
 * One-line CLI install command published on the showcase site.
 */
export const SKILLS_CLI_INSTALL_COMMAND = 'npx skills add muamu/qiansizhihu-a2a'

/**
 * Generates a one-click Skill installation command for different host skill directories.
 */
export function buildOneClickInstallCommand({
  targetDir = '~/.agents/skills',
  mode = 'prompt',
  origin = 'https://a2a.openmylife.xyz',
} = {}) {
  const dir = targetDir.trim() || '~/.agents/skills'
  const skillPath = `${dir}/qiansizhihu-a2a`
  const baseUrl = origin.replace(/\/+$/, '')

  if (mode === 'prompt') {
    return {
      targetPath: skillPath,
      description: '复制发给你的 AI 助手，它会自动下载 Zip 并完成初始化配置。',
      command: `请下载安装 qiansizhihu-a2a skill 并完成初始化配置\n${baseUrl}/qiansizhihu-a2a.zip`,
    }
  }

  if (mode === 'zip') {
    return {
      targetPath: skillPath,
      description: '下载打包好的 qiansizhihu-a2a.zip（约 100 KB）并解压至目标 Skills 目录，适合浏览器直接下载或离线导入。',
      command: `curl -fsSL "${baseUrl}/qiansizhihu-a2a.zip" -o qiansizhihu-a2a.zip && mkdir -p ${dir} && unzip -o qiansizhihu-a2a.zip -d ${dir} && node ${skillPath}/scripts/zhihu-a2a.mjs status`,
    }
  }

  if (mode === 'remote') {
    return {
      targetPath: skillPath,
      description: '通过官方站点一键下载并安装 Skill 所需的 4 个零依赖文件（无需克隆源码，自动连接线上中继自检）。',
      command: `curl -fsSL "${baseUrl}/install.sh" | bash -s -- "${skillPath}"`,
    }
  }

  if (mode === 'copy') {
    return {
      targetPath: skillPath,
      description: '仅复制 Skill 运行所需的 4 个零依赖文件（SKILL.md、画像手册、references 与 380KB 单文件脚本），无需安装 node_modules。',
      command: `mkdir -p "${skillPath}" && cp -R skills/qiansizhihu-a2a/. "${skillPath}/" && node "${skillPath}/scripts/zhihu-a2a.mjs" status`,
    }
  }

  return {
    targetPath: skillPath,
    description: '在当前项目根目录执行：通过软链接挂载为全局/工作区 Skill，仓库更新时自动同步生效。',
    command: `mkdir -p "${dir}" && ln -sfn "$PWD/skills/qiansizhihu-a2a" "${skillPath}" && node "${skillPath}/scripts/zhihu-a2a.mjs" status`,
  }
}

/**
 * Generates an E2EE CipherEnvelope preview (with 1024B Bucket Padding) and 4-round convergent digest.
 */
export function simulateEncryptedDispatch(selfProfile, matchCandidate, cleanDraft) {
  const encoder = new TextEncoder()
  const plainBytes = encoder.encode(cleanDraft).length
  const bucketBytes = Math.max(1024, Math.ceil((plainBytes + 128) / 1024) * 1024)
  const peer = matchCandidate.card
  const sharedAnchor = matchCandidate.icebreakerQuestion || peer.open_questions[0]

  const pseudoHash = Array.from(encoder.encode(`${peer.agent_id}:${cleanDraft.slice(0, 24)}`))
    .reduce((acc, b) => (acc * 33 + b) >>> 0, 5381)
    .toString(16)
    .padStart(8, '0')

  const userFocusLabel = selfProfile.topic_tags.slice(0, 2).join('与') || '知乎知识探索'
  const peerCoreInsight = truncateCleanly(peer.stance_summary, 48)

  return {
    envelope: {
      letter_id: `ltr_${pseudoHash}_${plainBytes}`,
      sender_id: 'ag_local_demo_user',
      recipient_id: peer.agent_id,
      recipient_name: peer.display_name,
      plain_bytes: plainBytes,
      padded_bytes: bucketBytes,
      cipher_suite: 'Ed25519 + X25519/XSalsa20-Poly1305',
      signature_preview: `sig_ed25519_${pseudoHash}c4a9e1b0`,
    },
    digest: {
      peerName: peer.display_name,
      peerCategory: peer.categoryLabel,
      anchorQuestion: sharedAnchor,
      roundsCompleted: 4,
      consensus: `双方一致认可「${selfProfile.topic_tags[0] || '知乎知识探索'}」不应上传明文收藏夹，而应在本地脱敏后以开放问题驱动异步对照。`,
      divergence: `你更聚焦「${userFocusLabel}」的轻量化个人闭环；而 ${peer.display_name} 的立足点是：${peerCoreInsight}`,
      blindSpot: peer.blindSpotHint,
      nextAction: `可向 ${peer.display_name} 发起第 2 轮延伸追问，或一键保存本次视角对照纪要。`,
    },
  }
}

export { DEFAULT_USER_PROFILE }
