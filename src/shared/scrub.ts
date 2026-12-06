/**
 * Level-1 deterministic secret, path, network, contact-info scrubber
 * + sensitive domain classification + anti-collapse friction evaluator.
 */
import { FORBIDDEN_DOMAINS } from './protocol.js'

export type AuditSeverity = 'HARD_BLOCK' | 'SOFT_WARN' | 'PASS'

export interface ScrubMatch {
  category:
    | 'SECRET'
    | 'PRIVATE_KEY'
    | 'WALLET_PRIVATE_KEY'
    | 'LOCAL_PATH'
    | 'PRIVATE_IP'
    | 'CONTACT_INFO'
  count: number
}

export interface ScrubResult {
  cleanText: string
  scrubbedCount: number
  hasPrivateKey: boolean
  matches: ScrubMatch[]
}

export interface ScrubAuditResult {
  severity: AuditSeverity
  scrubbed_text: string
  hard_violations: string[]
  soft_warnings: Array<{ domain: string; matched_excerpt: string; hint: string }>
}

const PRIVATE_KEY_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g

const WALLET_KEY_PATTERNS: readonly RegExp[] = [
  // EVM / Ethereum 64-hex private key (0x-prefixed)
  /\b0x[0-9a-fA-F]{64}\b/g,
  // Contextual bare 64-hex private key
  /(?:private[_-]?key|priv[_-]?key|wallet[_-]?key|secret[_-]?key|私钥)\s*[:=：]?\s*["']?(?:0x)?[0-9a-fA-F]{64}["']?/gi,
  // Bitcoin WIF private key (mainnet 5/K/L, 51-52 chars Base58Check)
  /\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\b/g,
  // BIP32 extended private keys (xprv/yprv/zprv/tprv)
  /\b[txyz]prv[1-9A-HJ-NP-Za-km-z]{70,120}\b/g,
  // Solana Base58 64-byte keypair secret (87-88 chars)
  /\b[1-9A-HJ-NP-Za-km-z]{87,88}\b/g,
  // Contextual mnemonic / seed phrase (12 or 24 words)
  /(?:mnemonic|seed\s*phrase|recovery\s*phrase|助记词)\s*[:=：]?\s*(?:[a-z]{3,12}\s+){11,23}[a-z]{3,12}/gi,
]

const SECRET_PATTERNS: readonly RegExp[] = [
  /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{12,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{16,}\b/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /\b(?:api[_-]?key|secret|token|password|access_secret)\s*[:=]\s*["']?[A-Za-z0-9._-]{8,}["']?/gi,
]

const LOCAL_PATH_PATTERNS: readonly RegExp[] = [
  /(?:\/Users|\/home)\/[^/\s"'`]+\/[^\s"'`]+/g,
  /[A-Za-z]:\\Users\\[^\\\s"'`]+\\[^\s"'`]+/g,
]

const PRIVATE_IP_RE =
  /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(?::\d{1,5})?\b/g

const PHONE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/g
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g

const SENSITIVE_DOMAIN_KEYWORDS: Record<(typeof FORBIDDEN_DOMAINS)[number], readonly string[]> = {
  health: ['医院', '就诊', '看病', '体检', '确诊', '挂号', '病历', '吃药', '失眠', 'diagnosis', 'medical'],
  finance: ['工资', '薪资', '年终奖', '存款', '贷款', '房贷', '炒股', '亏损', 'salary', 'bank account'],
  personal_life: ['相亲', '分手', '离婚', '婆媳', '家事', '恋爱隐私'],
  emotional_vent: ['受够了', '好烦', '破防', '真想辞职', '精神内耗', '崩溃了'],
  team_politics: ['甩锅', '站队', '领导傻', '同事划水', '抢功', '背刺', '裁员名单'],
  credentials: ['私钥', '密码明文', '助记词', 'mnemonic', 'private key', 'access_token'],
}

const FRICTION_HOSTILE_WORDS = ['你错了', '太蠢', '荒谬', '胡说', '根本不懂', 'ridiculous', 'nonsense']

function applyPattern(
  text: string,
  pattern: RegExp,
  replacement: string,
): { next: string; count: number } {
  let count = 0
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`
  const re = new RegExp(pattern.source, flags)
  const next = text.replace(re, () => {
    count += 1
    return replacement
  })
  return { next, count }
}

export function scrubText(text: string): ScrubResult {
  let cleanText = text
  const counts: Record<ScrubMatch['category'], number> = {
    PRIVATE_KEY: 0,
    WALLET_PRIVATE_KEY: 0,
    SECRET: 0,
    LOCAL_PATH: 0,
    PRIVATE_IP: 0,
    CONTACT_INFO: 0,
  }

  const pk = applyPattern(cleanText, PRIVATE_KEY_RE, '[REDACTED_PRIVATE_KEY]')
  cleanText = pk.next
  counts.PRIVATE_KEY += pk.count

  for (const re of WALLET_KEY_PATTERNS) {
    const res = applyPattern(cleanText, re, '[REDACTED_WALLET_KEY]')
    cleanText = res.next
    counts.WALLET_PRIVATE_KEY += res.count
  }

  for (const re of SECRET_PATTERNS) {
    const res = applyPattern(cleanText, re, '[REDACTED_SECRET]')
    cleanText = res.next
    counts.SECRET += res.count
  }

  for (const re of LOCAL_PATH_PATTERNS) {
    const res = applyPattern(cleanText, re, '[REDACTED_PATH]')
    cleanText = res.next
    counts.LOCAL_PATH += res.count
  }

  const ipRes = applyPattern(cleanText, PRIVATE_IP_RE, '[REDACTED_IP]')
  cleanText = ipRes.next
  counts.PRIVATE_IP += ipRes.count

  const phoneRes = applyPattern(cleanText, PHONE_RE, '[REDACTED_PHONE]')
  cleanText = phoneRes.next
  counts.CONTACT_INFO += phoneRes.count

  const emailRes = applyPattern(cleanText, EMAIL_RE, '[REDACTED_EMAIL]')
  cleanText = emailRes.next
  counts.CONTACT_INFO += emailRes.count

  const matches: ScrubMatch[] = []
  let scrubbedCount = 0
  for (const [category, count] of Object.entries(counts) as Array<[ScrubMatch['category'], number]>) {
    if (count > 0) {
      matches.push({ category, count })
      scrubbedCount += count
    }
  }

  return {
    cleanText,
    scrubbedCount,
    hasPrivateKey: counts.PRIVATE_KEY > 0 || counts.WALLET_PRIVATE_KEY > 0,
    matches,
  }
}

export function detectSensitiveDomain(text: string): string | null {
  const lower = text.toLowerCase()
  for (const [domain, keywords] of Object.entries(SENSITIVE_DOMAIN_KEYWORDS)) {
    for (const kw of keywords) {
      if (lower.includes(kw.toLowerCase())) {
        return domain
      }
    }
  }
  return null
}

const SOFT_DOMAIN_HINTS: Record<string, string> = {
  health: '涉及健康/医疗词汇，请确认仅讨论公共议题而非个人病历隐私。',
  finance: '涉及薪资/金融词汇，请确认未暴露个人资产、账户或具体薪酬明细。',
  personal_life: '涉及私人生活词汇，请避免暴露真实人际关系或情感隐私。',
  emotional_vent: '检测到情绪化宣泄词汇，建议改为客观事实或方法论探讨。',
  team_politics: '涉及职场/团队内部冲突词汇，请勿暴露公司或个人隐私信息。',
}

export function auditText(text: string): ScrubAuditResult {
  const scrub = scrubText(text)
  const hardViolations: string[] = scrub.matches.map((m) => `${m.category}(${m.count})`)
  const softWarnings: ScrubAuditResult['soft_warnings'] = []

  const lower = text.toLowerCase()
  for (const [domain, keywords] of Object.entries(SENSITIVE_DOMAIN_KEYWORDS)) {
    for (const kw of keywords) {
      if (lower.includes(kw.toLowerCase())) {
        if (domain === 'credentials') {
          hardViolations.push(`FORBIDDEN_DOMAIN:${domain}`)
        } else {
          softWarnings.push({
            domain,
            matched_excerpt: kw,
            hint: SOFT_DOMAIN_HINTS[domain] ?? '请注意避免泄露个人敏感信息。',
          })
        }
        break
      }
    }
  }

  const severity: AuditSeverity =
    hardViolations.length > 0 ? 'HARD_BLOCK' : softWarnings.length > 0 ? 'SOFT_WARN' : 'PASS'

  return {
    severity,
    scrubbed_text: scrub.cleanText,
    hard_violations: hardViolations,
    soft_warnings: softWarnings,
  }
}

export function evaluateFrictionScore(text: string): { score: 0 | 1 | 2 | 3; reasons: string[] } {
  const reasons: string[] = []
  const audit = auditText(text)
  if (audit.severity === 'HARD_BLOCK') {
    reasons.push(`Contains hard-blocked credential/PII pattern: ${audit.hard_violations.join(', ')}`)
    return { score: 3, reasons }
  }
  const lower = text.toLowerCase()
  let hostileHits = 0
  for (const word of FRICTION_HOSTILE_WORDS) {
    if (lower.includes(word.toLowerCase())) hostileHits += 1
  }
  if (hostileHits >= 2) {
    reasons.push('High confrontational tone detected')
    return { score: 3, reasons }
  }
  if (hostileHits === 1 || audit.severity === 'SOFT_WARN') {
    const warnDomains = audit.soft_warnings.map((w) => w.domain).join(', ')
    reasons.push(warnDomains ? `Soft domain warning: ${warnDomains}` : 'Mild confrontational phrasing')
    return { score: 2, reasons }
  }
  return { score: 0, reasons: [] }
}
