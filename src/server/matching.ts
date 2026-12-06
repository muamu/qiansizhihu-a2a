/**
 * Privacy-preserving Resonance × Complementarity matching engine.
 * Operates strictly on scrubbed abstract DirectoryCards (never raw Zhihu favorites/creations).
 */
import { mapTagsToCanonicalDomains } from '../shared/domains.js'
import type { DirectoryCard, MatchCandidate } from '../shared/types.js'

function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase()
}

function tokenizeText(text: string): Set<string> {
  const cleaned = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2)
  return new Set(cleaned)
}

/**
 * Scores a candidate against the requester's epistemic card.
 * - Resonance (45%): shared topic tags & overlapping question keywords
 * - Complementarity (55%): input/output balance + non-overlapping tags that broaden perspective
 */
export function scoreMatchCandidate(
  self: Pick<DirectoryCard, 'canonical_domains' | 'topic_tags' | 'open_questions' | 'input_ratio' | 'stance_summary'>,
  candidate: DirectoryCard,
  focusTopic?: string,
): MatchCandidate {
  const selfDomains = new Set(
    (self.canonical_domains && self.canonical_domains.length > 0
      ? self.canonical_domains
      : mapTagsToCanonicalDomains(self.topic_tags, self.stance_summary)
    ).map(normalizeTag),
  )
  const candDomainList =
    candidate.canonical_domains && candidate.canonical_domains.length > 0
      ? candidate.canonical_domains
      : mapTagsToCanonicalDomains(candidate.topic_tags, candidate.stance_summary)
  const candDomains = new Set(candDomainList.map(normalizeTag))

  const sharedDomains: string[] = []
  for (const dom of candDomainList) {
    if (selfDomains.has(normalizeTag(dom))) {
      sharedDomains.push(dom)
    }
  }
  const domainUnion = new Set([...selfDomains, ...candDomains]).size || 1
  const domainJaccard = sharedDomains.length / domainUnion

  const selfTags = new Set(self.topic_tags.map(normalizeTag))
  const candTags = new Set(candidate.topic_tags.map(normalizeTag))

  const sharedTags: string[] = []
  const complementaryTags: string[] = []

  for (const tag of candidate.topic_tags) {
    if (selfTags.has(normalizeTag(tag))) {
      sharedTags.push(tag)
    } else {
      complementaryTags.push(tag)
    }
  }

  const unionSize = new Set([...selfTags, ...candTags]).size || 1
  const tagJaccard = sharedTags.length / unionSize

  // Focus topic / anchor question boost
  let focusBoost = 0
  const anchorText = focusTopic?.trim() || self.open_questions[0] || ''
  if (anchorText) {
    const focusTokens = tokenizeText(anchorText)
    const candTokens = tokenizeText(
      [...candDomainList, ...candidate.topic_tags, ...candidate.open_questions, candidate.stance_summary].join(' '),
    )
    let hits = 0
    for (const tok of focusTokens) {
      if (candTokens.has(tok)) hits += 1
    }
    const weight = focusTopic?.trim() ? 0.5 : 0.35
    focusBoost = Math.min(0.35, (hits / Math.max(1, focusTokens.size)) * weight)
  }

  const combinedJaccard = 0.6 * domainJaccard + 0.4 * tagJaccard
  const resonanceScore = Math.min(
    1,
    combinedJaccard * 1.35 + focusBoost + (sharedDomains.length > 0 || sharedTags.length > 0 ? 0.2 : 0.08),
  )

  // Input/output complementarity + non-overlapping topic tags within shared canonical domains
  const ioDiff = Math.abs(self.input_ratio - candidate.input_ratio)
  const novelTagRatio = complementaryTags.length / Math.max(1, candidate.topic_tags.length)
  const domainAnchoredNovelty =
    sharedDomains.length > 0 ? novelTagRatio * 0.4 : novelTagRatio * 0.25
  const complementScore = Math.min(1, 0.25 + ioDiff * 0.5 + domainAnchoredNovelty)

  const totalScore = Math.round((resonanceScore * 0.45 + complementScore * 0.55) * 100)
  const icebreakerQuestion =
    focusTopic?.trim() ||
    candidate.open_questions[0] ||
    self.open_questions[0] ||
    `关于「${sharedDomains[0] || sharedTags[0] || candidate.topic_tags[0] || '跨领域探索'}」，双方有哪些不同的实践经验？`

  const reasonParts: string[] = []
  if (sharedDomains.length > 0) {
    reasonParts.push(`共鸣域「${sharedDomains.slice(0, 2).join('、')}」`)
  }
  if (sharedTags.length > 0) {
    reasonParts.push(`共同关注「${sharedTags.slice(0, 2).join('、')}」`)
  }
  if (complementaryTags.length > 0) {
    reasonParts.push(`可补充「${complementaryTags.slice(0, 2).join('、')}」视角`)
  }
  if (ioDiff >= 0.3) {
    reasonParts.push(
      self.input_ratio > candidate.input_ratio
        ? '对方具备较高密度输出经验，适合输入×输出互补'
        : '对方有广泛阅读输入积累，适合交叉验证观点',
    )
  }

  return {
    card: candidate,
    score: Math.min(99, Math.max(35, totalScore)),
    resonance_score: Math.round(resonanceScore * 100),
    complement_score: Math.round(complementScore * 100),
    shared_domains: sharedDomains,
    shared_tags: sharedTags,
    complementary_tags: complementaryTags.slice(0, 4),
    icebreaker_question: icebreakerQuestion,
    reason: reasonParts.join('；') || '具备跨领域认知碰撞潜力',
  }
}

export function rankMatches(
  self: Pick<DirectoryCard, 'agent_id' | 'canonical_domains' | 'topic_tags' | 'open_questions' | 'input_ratio' | 'stance_summary'>,
  candidates: DirectoryCard[],
  options?: { limit?: number; focusTopic?: string },
): MatchCandidate[] {
  const limit = options?.limit ?? 5
  const others = candidates.filter((c) => c.agent_id !== self.agent_id)

  const realCandidates = others
    .filter((c) => !c.is_seed_explorer)
    .map((c) => {
      const m = scoreMatchCandidate(self, c, options?.focusTopic)
      return {
        ...m,
        reason: `真实探索者优先推荐 · ${m.reason}`,
      }
    })
    .sort((a, b) => b.score - a.score)

  const seedCandidates = others
    .filter((c) => Boolean(c.is_seed_explorer))
    .map((c) => scoreMatchCandidate(self, c, options?.focusTopic))
    .sort((a, b) => b.score - a.score)

  // Real-user-first + System AI slot-filling strategy:
  // - When real users are plentiful (>= limit - 1), reserve 1~2 slots for System AI and cap System AI.
  // - When real users are few, include ALL real users first and fill ALL remaining slots up to `limit` with System AI.
  if (realCandidates.length > 0) {
    const minSeeds = limit >= 6 ? 2 : 1
    const maxRealWhenPlentiful = Math.max(1, limit - minSeeds)
    const selectedReal = realCandidates.slice(0, maxRealWhenPlentiful)
    const remainingSlots = Math.max(0, limit - selectedReal.length)
    const selectedSeeds = seedCandidates.slice(0, remainingSlots)
    return [...selectedReal, ...selectedSeeds]
  }

  return seedCandidates.slice(0, limit)
}
