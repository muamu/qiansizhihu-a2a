/**
 * Zhihu Profile Adapter (`zhihu-cli` | `memory` | `mock`).
 *
 * Respects Zhihu Open Platform boundaries:
 * - `cli` mode: uses local `zhihu-cli` (Access Secret) for question recommend, followees, favorites, contents.
 * - `memory` mode: builds an input-heavy snapshot from external AI memory without uploading raw history.
 * - `mock` mode: deterministic sample dataset for offline/unit testing.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mapTagsToCanonicalDomains } from '../shared/domains.js'
import { auditText, scrubText } from '../shared/scrub.js'
import type { AuthMode, DirectoryCard, EpistemicProfile } from '../shared/types.js'

const execFileAsync = promisify(execFile)

export const DEFAULT_ZHIHU_CLI_PATH =
  '/Users/ay/Library/Application Support/zhihu-cli/current/zhihu-cli'

export interface RawZhihuSnapshot {
  authMode: AuthMode
  displayName: string
  followees: Array<{ name: string; headline?: string }>
  favoriteLists: Array<{ title: string; count?: number }>
  recentFavorites: Array<{ title: string; summary?: string; favlists?: string[] }>
  creations: Array<{ title: string; summary?: string; likeCount?: number; contentType?: string }>
  recommendedQuestions: Array<{ title: string; url?: string }>
  hotTopics?: Array<{ title: string; url?: string }>
  keywordSearchQuestions?: Array<{ title: string; tag?: string }>
  capabilityNotes: string[]
}

async function runZhihuCliJson(cliPath: string, args: string[]): Promise<unknown | null> {
  try {
    const { stdout } = await execFileAsync(cliPath, args, {
      timeout: 12000,
      maxBuffer: 2 * 1024 * 1024,
    })
    return JSON.parse(stdout)
  } catch {
    return null
  }
}

function extractArrayItems(payload: unknown): Array<Record<string, unknown>> {
  if (!payload || typeof payload !== 'object') return []
  const obj = payload as Record<string, unknown>
  const data = (obj.data ?? obj.Data ?? obj) as Record<string, unknown>
  const items = data.items ?? data.Items ?? data.list ?? data.List ?? (Array.isArray(data) ? data : [])
  return Array.isArray(items) ? (items as Array<Record<string, unknown>>) : []
}

export async function fetchZhihuSnapshotFromCli(
  cliPath = DEFAULT_ZHIHU_CLI_PATH,
  focusTopic?: string,
): Promise<RawZhihuSnapshot> {
  const capabilityNotes: string[] = ['数据源：zhihu-cli (Access Secret 全功能模式)']

  const qArgs = ['question', 'recommend', '--count', '6']
  if (focusTopic && focusTopic.trim()) {
    qArgs.push('--query', focusTopic.trim())
  }

  // zhihu-cli 并发请求会被服务端限流并静默返回错误，必须串行执行以保证画像数据完整
  const qRes = await runZhihuCliJson(cliPath, qArgs)
  const fRes = await runZhihuCliJson(cliPath, ['me', 'followees', '--limit', '20'])
  const flRes = await runZhihuCliJson(cliPath, ['me', 'favorites', 'lists', '--limit', '10'])
  const rfRes = await runZhihuCliJson(cliPath, ['me', 'favorites', 'recent', '--limit', '15'])
  const cRes = await runZhihuCliJson(cliPath, ['me', 'contents', '--type', 'all', '--limit', '15'])
  const hotRes = await runZhihuCliJson(cliPath, ['hot', '--limit', '10'])

  const hotTopics = extractArrayItems(hotRes)
    .map((x) => ({
      title: String(x.title ?? x.Title ?? '').trim(),
      url: x.url || x.Url ? String(x.url ?? x.Url) : undefined,
    }))
    .filter((x) => x.title.length > 0)

  // Infer a preliminary keyword from followees/favorites/creations to search targeted Zhihu questions
  const seedHint =
    focusTopic?.trim() ||
    extractArrayItems(flRes)[0]?.title?.toString() ||
    extractArrayItems(cRes)[0]?.title?.toString() ||
    ''
  let keywordSearchQuestions: Array<{ title: string; tag?: string }> = []
  if (seedHint) {
    const searchRes = await runZhihuCliJson(cliPath, ['search', 'zhihu', '--query', seedHint.slice(0, 24), '--count', '4'])
    keywordSearchQuestions = extractArrayItems(searchRes)
      .map((x) => ({
        title: String(x.title ?? x.Title ?? '').trim(),
        tag: seedHint.slice(0, 16),
      }))
      .filter((x) => x.title.length > 0)
  }

  const recommendedQuestions = extractArrayItems(qRes)
    .map((x) => ({
      title: String(x.title ?? x.Title ?? '').trim(),
      url: x.url || x.Url ? String(x.url ?? x.Url) : undefined,
    }))
    .filter((x) => x.title.length > 0)

  const followees = extractArrayItems(fRes)
    .map((x) => ({
      name: String(x.name ?? x.Name ?? x.fullname ?? x.Fullname ?? '').trim(),
      headline: x.headline || x.Headline ? String(x.headline ?? x.Headline) : undefined,
    }))
    .filter((x) => x.name.length > 0)

  const favoriteLists = extractArrayItems(flRes)
    .map((x) => ({
      title: String(x.title ?? x.Title ?? '').trim(),
      count: typeof x.item_count === 'number' ? x.item_count : typeof x.ItemCount === 'number' ? x.ItemCount : undefined,
    }))
    .filter((x) => x.title.length > 0)

  const recentFavorites = extractArrayItems(rfRes)
    .map((x) => ({
      title: String(x.title ?? x.Title ?? '').trim(),
      summary: x.summary || x.Summary ? String(x.summary ?? x.Summary) : undefined,
      favlists: Array.isArray(x.Favlists)
        ? (x.Favlists as Array<Record<string, unknown>>)
            .map((f) => String(f.Title ?? f.title ?? '').trim())
            .filter((t) => t.length > 0)
        : undefined,
    }))
    .filter((x) => x.title.length > 0)

  const creations = extractArrayItems(cRes)
    .map((x) => ({
      title: String(x.title ?? x.Title ?? '').trim(),
      summary: x.summary || x.Summary ? String(x.summary ?? x.Summary) : undefined,
      likeCount: typeof x.like_count === 'number' ? x.like_count : typeof x.LikeCount === 'number' ? x.LikeCount : 0,
      contentType: String(x.content_type ?? x.ContentType ?? 'answer'),
    }))
    .filter((x) => x.title.length > 0)

  if (creations.length === 0) {
    capabilityNotes.push('检测到当前账号暂无公开创作，自动启用「输入型探索者」加权画像（关注 + 收藏 + 问题雷达）')
  }

  return {
    authMode: 'cli',
    displayName: '知乎探索者',
    followees,
    favoriteLists,
    recentFavorites,
    creations,
    recommendedQuestions,
    hotTopics,
    keywordSearchQuestions,
    capabilityNotes,
  }
}

export function buildMemorySnapshot(params: {
  fullname?: string
  headline?: string
  followees?: Array<{ name: string; headline?: string }>
  favoriteLists?: Array<{ title: string; count?: number }>
  recentFavorites?: Array<{ title: string; summary?: string }>
  creations?: Array<{ title: string; summary?: string }>
  recommendedQuestions?: Array<{ title: string; url?: string }>
}): RawZhihuSnapshot {
  return {
    authMode: 'memory',
    displayName: params.fullname?.trim() || '知乎探索者',
    followees: params.followees ?? [],
    favoriteLists: params.favoriteLists ?? [],
    recentFavorites: params.recentFavorites ?? [],
    creations: params.creations ?? [],
    recommendedQuestions: params.recommendedQuestions ?? [],
    capabilityNotes: [
      '数据源：本机记忆脱敏导入模式（仅在本地内存提炼抽象标签与开放问题）',
    ],
  }
}

export function getMockSnapshot(): RawZhihuSnapshot {
  return {
    authMode: 'mock',
    displayName: '知乎探索者 (Demo)',
    followees: [
      { name: '分布式架构观察', headline: '系统架构与一致性协议' },
      { name: 'AI Engineering Daily', headline: 'Agent Skill 与工程落地' },
    ],
    favoriteLists: [
      { title: 'AI Agent 记忆与状态机', count: 14 },
      { title: '密码学与端到端隐私', count: 8 },
    ],
    recentFavorites: [
      { title: '如何设计不会陷入无限空转的多 Agent 通信协议？', summary: '有限状态机与摩擦度熔断实践' },
      { title: '为什么大多数人的收藏夹沦为了静态墓地？', summary: '主动回忆与问题驱动的知识激活' },
    ],
    creations: [
      { title: '异步 A2A 邮局中的反坍缩审计与盲中继实践', summary: '探讨 E2EE 与最小上下文原则', likeCount: 42 },
    ],
    recommendedQuestions: [
      { title: '多智能体系统如何在保护用户隐私的前提下实现跨人脉知识匹配？' },
      { title: 'Agent Skill 与传统桌面插件 UI 相比，交互边界在哪里？' },
    ],
    hotTopics: [
      { title: '如何评价近期开源大模型与本地 Agent 工具链的演进？' },
      { title: '为什么很多人的个人知识库最终都成了“只存不看”的墓地？' },
    ],
    keywordSearchQuestions: [
      { title: '端到端加密（E2EE）在多智能体异步通信中有哪些工程陷阱？', tag: '端到端加密' },
      { title: 'Agent 记忆系统如何避免单点过拟合和历史滞后偏差？', tag: 'AI Agent' },
    ],
    capabilityNotes: ['数据源：本地 Mock 演示快照（离线/无额度消耗模式）'],
  }
}

const TOPIC_KEYWORDS: Array<{ tag: string; patterns: string[] }> = [
  { tag: 'AI Agent', patterns: ['agent', '智能体', '大模型', 'llm', 'skill', 'mcp'] },
  { tag: '系统架构', patterns: ['架构', '分布式', '协议', '状态机', '并发', '一致性', 'sqlite'] },
  { tag: '端到端加密', patterns: ['加密', '隐私', 'e2ee', 'ed25519', '中继', '安全', '脱敏'] },
  { tag: '知识管理', patterns: ['知识', '收藏', '学习', '笔记', '图谱', 'rag', '探索'] },
  { tag: '产品与交互', patterns: ['产品', '交互', '设计', '用户体验', 'ui', '对话'] },
  { tag: '认知科学', patterns: ['认知', '心理', '思维', '偏误', '决策', '逻辑'] },
]

export function buildEpistemicProfile(
  agentId: string,
  snapshot: RawZhihuSnapshot,
  nowSec = Math.floor(Date.now() / 1000),
): EpistemicProfile {
  const safeTexts: string[] = []
  const pushIfSafe = (raw?: string, weight = 1) => {
    if (!raw) return
    const audit = auditText(raw)
    if (audit.severity === 'HARD_BLOCK') return
    for (let i = 0; i < weight; i += 1) {
      safeTexts.push(audit.scrubbed_text)
    }
  }

  // Time half-life weighting: recent favorites & top followees get higher weight (2x/3x)
  // than historical/older items (1x) to prevent "collection archaeology overfitting".
  snapshot.followees.forEach((f, idx) => pushIfSafe(`${f.name} ${f.headline ?? ''}`, idx < 8 ? 2 : 1))
  snapshot.favoriteLists.forEach((fl, idx) => pushIfSafe(fl.title, idx < 3 ? 2 : 1))
  snapshot.recentFavorites.forEach((rf, idx) => pushIfSafe(`${rf.title} ${rf.summary ?? ''}`, idx < 5 ? 3 : 1))
  snapshot.creations.forEach((c, idx) => pushIfSafe(`${c.title} ${c.summary ?? ''}`, idx < 5 ? 3 : 1))
  snapshot.recommendedQuestions.forEach((q) => pushIfSafe(q.title, 2))

  const combined = safeTexts.join(' ').toLowerCase()
  const detectedTags: string[] = []
  for (const rule of TOPIC_KEYWORDS) {
    if (rule.patterns.some((p) => combined.includes(p))) {
      detectedTags.push(rule.tag)
    }
  }
  if (detectedTags.length === 0) {
    detectedTags.push('跨领域探索', '知乎问答')
  }
  const canonicalDomains = mapTagsToCanonicalDomains(detectedTags, combined)

  const inputCount =
    snapshot.followees.length + snapshot.favoriteLists.length * 2 + snapshot.recentFavorites.length
  const outputCount = snapshot.creations.length * 3
  const total = inputCount + outputCount
  const inputRatio = total === 0 ? 0.8 : Number((inputCount / total).toFixed(2))

  // 近期收藏带有 Favlists 归属信息时按收藏夹分组取样，避免所有簇复用同一批样本标题
  const hasFavlistInfo = snapshot.recentFavorites.some((r) => r.favlists && r.favlists.length > 0)
  const dormantClusters = snapshot.favoriteLists.slice(0, 3).map((fl, idx) => {
    const matched = hasFavlistInfo
      ? snapshot.recentFavorites.filter((r) => r.favlists?.includes(fl.title))
      : snapshot.recentFavorites.slice(idx * 2, idx * 2 + 2)
    return {
      theme: scrubText(fl.title).cleanText,
      item_count: fl.count ?? 5,
      sample_titles: matched.slice(0, 2).map((r) => scrubText(r.title).cleanText),
    }
  })

  const openQuestions = snapshot.recommendedQuestions
    .slice(0, 3)
    .map((q) => scrubText(q.title).cleanText)
  if (openQuestions.length === 0) {
    openQuestions.push(`关于「${detectedTags[0]}」，有哪些容易被忽视的实践约束？`)
  }

  const stanceSummary =
    snapshot.creations.length > 0
      ? `关注「${detectedTags.slice(0, 3).join('、')}」，兼具知识输入与观点输出（输入占比 ${Math.round(inputRatio * 100)}%）。`
      : `以深度学习与收藏积累为主的探索者，重点关注「${detectedTags.slice(0, 3).join('、')}」。`

  // Mix 3 probe sources: prioritize keyword search & question recommend over hot list
  const seenProbeTitles = new Set<string>()
  const rawProbes: Array<{ title: string; source: 'search_keyword' | 'question_recommend' | 'hot'; tag?: string }> = []
  const pushProbe = (title: string, source: 'search_keyword' | 'question_recommend' | 'hot', tag?: string) => {
    const clean = scrubText(title).cleanText.trim()
    if (!clean || seenProbeTitles.has(clean)) return
    seenProbeTitles.add(clean)
    rawProbes.push({ title: clean, source, tag })
  }

  const kwList = snapshot.keywordSearchQuestions ?? []
  const recList = snapshot.recommendedQuestions ?? []
  const hotList = snapshot.hotTopics ?? []
  for (let i = 0; i < 3; i += 1) {
    if (kwList[i]) pushProbe(kwList[i].title, 'search_keyword', kwList[i].tag)
    if (recList[i]) pushProbe(recList[i].title, 'question_recommend')
    if (i < 2 && hotList[i]) pushProbe(hotList[i].title, 'hot')
  }

  const probeItems = rawProbes.slice(0, 9).map((p, idx) => ({
    index: idx + 1,
    title: p.title,
    source: p.source,
    tag: p.tag,
  }))

  return {
    agent_id: agentId,
    auth_mode: snapshot.authMode,
    display_name: scrubText(snapshot.displayName).cleanText,
    generated_at: nowSec,
    ttl_seconds: 86400,
    input_ratio: inputRatio,
    velocity: 'sync',
    stats: {
      followee_count: snapshot.followees.length,
      favorite_list_count: snapshot.favoriteLists.length,
      recent_favorite_count: snapshot.recentFavorites.length,
      creation_count: snapshot.creations.length,
      question_radar_count: snapshot.recommendedQuestions.length,
    },
    canonical_domains: canonicalDomains,
    topic_tags: detectedTags.slice(0, 8),
    fading_tags: [],
    excluded_tags: [],
    open_questions: openQuestions,
    probe_items: probeItems,
    dormant_clusters: dormantClusters,
    stance_summary: stanceSummary,
    capability_notes: snapshot.capabilityNotes,
  }
}

/**
 * Decodes numbered probe feedback per `references/user-profiling-playbook.md`:
 * - `seenIndices` ("看过了"): indicates TRUE POSITIVE + high information velocity (`fast`).
 * - `interestedIndices` ("有兴趣/没看过"): upgrades to active open_questions.
 * - `dismissedIndices` ("没兴趣"): records negative signal into `excluded_tags` / filters out.
 */
export function applyProbeCalibration(
  profile: EpistemicProfile,
  feedback: {
    seenIndices?: number[]
    interestedIndices?: number[]
    dismissedIndices?: number[]
    addTags?: string[]
    excludeTags?: string[]
    fadingTags?: string[]
  },
): EpistemicProfile {
  const seenCount = feedback.seenIndices?.length ?? 0
  // "看过了" = high velocity -> raise entry depth (fast), do not treat as negative signal
  const nextVelocity = seenCount >= 1 ? 'fast' : profile.velocity

  const excluded = new Set([...profile.excluded_tags, ...(feedback.excludeTags ?? [])])
  for (const idx of feedback.dismissedIndices ?? []) {
    const item = profile.probe_items.find((p) => p.index === idx)
    if (item) excluded.add(item.title.slice(0, 24))
  }

  const nextQuestions = [...profile.open_questions]
  for (const idx of feedback.interestedIndices ?? []) {
    const item = profile.probe_items.find((p) => p.index === idx)
    if (item && !nextQuestions.includes(item.title)) {
      nextQuestions.unshift(item.title)
    }
  }

  const nextTags = Array.from(
    new Set([...(feedback.addTags ?? []), ...profile.topic_tags]),
  ).filter((t) => !excluded.has(t))

  const nextCanonicalDomains = mapTagsToCanonicalDomains(nextTags, nextQuestions.join(' '))

  return {
    ...profile,
    velocity: nextVelocity,
    canonical_domains: nextCanonicalDomains,
    topic_tags: nextTags.slice(0, 8),
    fading_tags: Array.from(new Set([...profile.fading_tags, ...(feedback.fadingTags ?? [])])),
    excluded_tags: Array.from(excluded),
    open_questions: nextQuestions.slice(0, 4),
  }
}

const PII_LINE_RE = /(?:名字是|姓名|职业|学历|教育程度|常住地|居住在|毕业于|已确认的长期关系|人口统计)/

/**
 * Parses an exported external AI memory summary into a scrubbed EpistemicProfile,
 * automatically stripping demographic/PII lines if the user used a generic prompt.
 */
export function parseExternalMemoryToProfile(
  agentId: string,
  rawMemoryText: string,
  nowSec = Math.floor(Date.now() / 1000),
): EpistemicProfile {
  const safeLines = rawMemoryText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => {
      if (!l || PII_LINE_RE.test(l)) return false
      return auditText(l).severity !== 'HARD_BLOCK'
    })
    .map((l) => scrubText(l).cleanText)

  const combined = safeLines.join(' ').toLowerCase()
  const detectedTags: string[] = []
  for (const rule of TOPIC_KEYWORDS) {
    if (rule.patterns.some((p) => combined.includes(p))) {
      detectedTags.push(rule.tag)
    }
  }
  if (detectedTags.length === 0) {
    detectedTags.push('跨领域探索')
  }

  const isFast = /(?:看过了|超前|一手|源码|架构拆解|跳过入门)/.test(combined)
  const sourceMatch = rawMemoryText.match(/导入来源[：:]\s*([^\s\n]+)/)
  const sourceName = sourceMatch ? sourceMatch[1] : '外部 AI'

  const excludedTags: string[] = []
  const negMatch = safeLines.find((l) => /(?:无感|排斥|没兴趣|不喜欢)/.test(l))
  if (negMatch) {
    excludedTags.push(negMatch.slice(0, 32))
  }

  return {
    agent_id: agentId,
    auth_mode: 'mock',
    display_name: '跨平台探索者',
    generated_at: nowSec,
    ttl_seconds: 86400,
    input_ratio: 0.75,
    velocity: isFast ? 'fast' : 'sync',
    stats: {
      followee_count: 0,
      favorite_list_count: 0,
      recent_favorite_count: 0,
      creation_count: 0,
      question_radar_count: 0,
    },
    canonical_domains: mapTagsToCanonicalDomains(detectedTags, combined),
    topic_tags: detectedTags.slice(0, 8),
    fading_tags: [],
    excluded_tags: excludedTags,
    open_questions: [`围绕「${detectedTags[0]}」，有哪些一线实践中的反直觉约束？`],
    probe_items: [],
    dormant_clusters: [],
    stance_summary: `已通过 ${sourceName} 脱敏导入核心探索兴趣（已过滤个人身份与人口统计字段）。`,
    capability_notes: [`外部记忆导入来源：${sourceName}（已执行本地 PII 剥离）`],
  }
}

export function profileToDirectoryCard(
  profile: EpistemicProfile,
  keys: {
    ed25519Pub: string
    x25519Pub: string
    mailboxToken: string
    relayUrl: string
  },
  nowSec = Math.floor(Date.now() / 1000),
): DirectoryCard {
  const topicTags = profile.topic_tags
  const canonicalDomains =
    profile.canonical_domains && profile.canonical_domains.length >= 2
      ? profile.canonical_domains
      : mapTagsToCanonicalDomains(topicTags, profile.stance_summary)

  return {
    v: 1,
    agent_id: profile.agent_id,
    display_name: profile.display_name,
    ed25519_pub: keys.ed25519Pub,
    x25519_pub: keys.x25519Pub,
    relay_url: keys.relayUrl,
    mailbox_token: keys.mailboxToken,
    canonical_domains: canonicalDomains,
    topic_tags: topicTags,
    open_questions: profile.open_questions,
    stance_summary: profile.stance_summary,
    input_ratio: profile.input_ratio,
    velocity_tier: profile.velocity === 'fast' ? 'fast' : 'steady',
    updated_at: nowSec,
  }
}
