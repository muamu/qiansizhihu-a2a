/**
 * Unified Blind Relay + Privacy-Preserving Match Directory HTTP Server.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { z } from 'zod'
import { sha256Hex, validateCardKeys, verifyRelayRequest } from '../shared/crypto.js'
import { buildAgentError } from '../shared/errors.js'
import { scrubText } from '../shared/scrub.js'
import {
  CipherEnvelopeSchema,
  DirectoryCardSchema,
  ENVELOPE_TTL_SECONDS,
  MAX_ENVELOPE_BYTES,
  SECURITY_UNTRUSTED_NOTICE,
} from '../shared/protocol.js'
import { rankMatches } from './matching.js'
import { getLlmConfigFromEnv, type LlmConfig } from './llm.js'
import {
  initSeedExplorers,
  processSeedExplorerInboxes,
  processSeedExplorerInboxesAsync,
  type SeedExplorer,
} from './seed-explorers.js'
import { RelayMatchStore } from './store.js'

const TOKEN_HASH_REGEX = /^[0-9a-f]{64}$/

const RegisterMailboxBodySchema = z.object({
  token_hash: z.string().regex(TOKEN_HASH_REGEX),
})

const PullBodySchema = z.object({
  token_hashes: z.array(z.string().regex(TOKEN_HASH_REGEX)).max(200).optional(),
  limit: z.number().int().min(1).max(1000).optional(),
})

const AckBodySchema = z.object({
  letter_ids: z.array(z.string().min(4).max(128)).max(500),
})

const RevokeBodySchema = z.object({
  token_hash: z.string().regex(TOKEN_HASH_REGEX),
})

const RenameBodySchema = z.object({
  display_name: z.string().trim().min(1).max(64),
})

const MatchQuerySchema = z.object({
  self_card: DirectoryCardSchema.pick({
    agent_id: true,
    canonical_domains: true,
    topic_tags: true,
    open_questions: true,
    input_ratio: true,
    stance_summary: true,
  }),
  focus_topic: z.string().max(240).optional(),
  limit: z.number().int().min(1).max(20).optional(),
})

export interface ServerOptions {
  dbPath?: string
  host?: string
  port?: number
  enableSeeds?: boolean
  publicUrl?: string
  llmConfig?: LlmConfig | null
  rateLimitPerMinute?: number
  pushLimitPerMinute?: number
}

export class ZhihuA2AServer {
  readonly store: RelayMatchStore
  readonly host: string
  readonly requestedPort: number
  readonly enableSeeds: boolean
  readonly publicUrl?: string
  readonly llmConfig: LlmConfig | null
  readonly rateLimitPerMinute: number
  readonly pushLimitPerMinute: number
  private readonly ipHits = new Map<string, number[]>()
  private readonly pushHits = new Map<string, number[]>()
  private readonly matchHits = new Map<string, number[]>()
  private readonly maxRateLimitKeys = 5000
  private lastSweepMs = 0
  private seedJobTimer: ReturnType<typeof setInterval> | null = null
  private server: Server | null = null
  private seeds: SeedExplorer[] = []
  private actualPort = 0

  constructor(options: ServerOptions = {}) {
    this.store = new RelayMatchStore(options.dbPath ?? ':memory:')
    this.host = options.host ?? '127.0.0.1'
    this.requestedPort = options.port ?? 18520
    this.enableSeeds = options.enableSeeds ?? true
    this.publicUrl = options.publicUrl
    this.llmConfig = options.llmConfig !== undefined ? options.llmConfig : getLlmConfigFromEnv()
    this.rateLimitPerMinute = options.rateLimitPerMinute ?? 60
    this.pushLimitPerMinute = options.pushLimitPerMinute ?? 15
  }

  private sweepRateLimitBucket(bucket: Map<string, number[]>, windowStart: number): void {
    for (const [k, hits] of bucket.entries()) {
      const valid = hits.filter((ts) => ts > windowStart)
      if (valid.length === 0) {
        bucket.delete(k)
      } else {
        bucket.set(k, valid)
      }
    }
    while (bucket.size > this.maxRateLimitKeys) {
      const oldestKey = bucket.keys().next().value
      if (oldestKey === undefined) break
      bucket.delete(oldestKey)
    }
  }

  private checkRateLimit(bucket: Map<string, number[]>, key: string, limit: number, nowMs: number): boolean {
    const windowStart = nowMs - 60_000
    if (nowMs - this.lastSweepMs > 30_000 || bucket.size > this.maxRateLimitKeys) {
      this.sweepRateLimitBucket(this.ipHits, windowStart)
      this.sweepRateLimitBucket(this.pushHits, windowStart)
      this.sweepRateLimitBucket(this.matchHits, windowStart)
      this.lastSweepMs = nowMs
    }
    const recent = (bucket.get(key) ?? []).filter((ts) => ts > windowStart)
    if (recent.length >= limit) {
      bucket.set(key, recent)
      return false
    }
    recent.push(nowMs)
    bucket.set(key, recent)
    return true
  }

  get url(): string {
    return this.publicUrl ?? `http://${this.host}:${this.actualPort}`
  }

  get seedExplorers(): SeedExplorer[] {
    return this.seeds
  }

  async start(): Promise<string> {
    if (this.server) return this.url

    this.server = createServer((req, res) => {
      void this.handleRequest(req, res)
    })

    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject)
      this.server!.listen(this.requestedPort, this.host, () => {
        const addr = this.server!.address()
        if (addr && typeof addr === 'object') {
          this.actualPort = addr.port
        }
        resolve()
      })
    })

    if (this.enableSeeds) {
      this.seeds = initSeedExplorers(this.store, this.url)
      this.store.resetRunningSeedJobs()
      void processSeedExplorerInboxesAsync(this.store, this.seeds, this.llmConfig).catch((err) => {
        console.error(JSON.stringify({ level: 'ERROR', event: 'seed_startup_resume_error', message: (err as Error).message }))
      })
      this.seedJobTimer = setInterval(() => {
        void processSeedExplorerInboxesAsync(this.store, this.seeds, this.llmConfig).catch(() => {
          // logged inside processSeedExplorerInboxesAsync
        })
      }, 10_000)
      this.seedJobTimer.unref()
    }

    return this.url
  }

  async stop(): Promise<void> {
    if (this.seedJobTimer) {
      clearInterval(this.seedJobTimer)
      this.seedJobTimer = null
    }
    if (!this.server) return
    await new Promise<void>((resolve, reject) => {
      this.server!.close((err) => (err ? reject(err) : resolve()))
    })
    this.server = null
    this.store.close()
  }

  async triggerSeedReplies(): Promise<number> {
    if (!this.enableSeeds || this.seeds.length === 0) return 0
    return processSeedExplorerInboxesAsync(this.store, this.seeds, this.llmConfig)
  }

  private async readBody(req: IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = []
    let total = 0
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += buf.length
      if (total > MAX_ENVELOPE_BYTES) {
        throw new Error('PAYLOAD_TOO_LARGE')
      }
      chunks.push(buf)
    }
    return Buffer.concat(chunks)
  }

  private sendJson(res: ServerResponse, status: number, body: unknown): void {
    const payload = JSON.stringify(body)
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(payload),
    })
    res.end(payload)
  }

  private sendAgentError(
    res: ServerResponse,
    status: number,
    code: string,
    whatHappened: string,
    agentAction: string,
    details?: unknown,
  ): void {
    this.sendJson(res, status, buildAgentError(code, whatHappened, agentAction, details))
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const urlObj = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`)
    const path = urlObj.pathname
    const method = (req.method ?? 'GET').toUpperCase()
    const nowSec = Math.floor(Date.now() / 1000)
    const nowMs = Date.now()
    const clientIp = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown'

    if (path !== '/health' && !this.checkRateLimit(this.ipHits, clientIp, this.rateLimitPerMinute, nowMs)) {
      return this.sendAgentError(
        res,
        429,
        'IP_RATE_LIMITED',
        '当前客户端 IP 在 1 分钟内的请求次数已超过服务端限流阈值。',
        '请暂停向服务端发送请求至少 60 秒；若正在等待种子探索者回信，请改用 30 秒/2 分钟定时任务，切勿在循环中高频轮询。',
      )
    }

    try {
      if (method === 'GET' && path === '/health') {
        const cards = this.store.listDirectoryCards()
        return this.sendJson(res, 200, {
          ok: true,
          directory_count: cards.length,
          seed_count: this.seeds.length,
        })
      }

      if (method === 'GET' && path.startsWith('/v1/directory/card/')) {
        const agentId = decodeURIComponent(path.slice('/v1/directory/card/'.length))
        const card = this.store.getDirectoryCard(agentId)
        if (!card) {
          return this.sendAgentError(
            res,
            404,
            'CARD_NOT_FOUND',
            `匹配目录中不存在节点 ${agentId} 的名片（可能服务端已重置或对方尚未注册）。`,
            '请先执行 `match` 重新发现当前在线的探索者节点，或引导对方运行 `register` 注册名片后再试。',
          )
        }
        return this.sendJson(res, 200, { ok: true, card, security_notice: SECURITY_UNTRUSTED_NOTICE })
      }

      const rawBody = await this.readBody(req)

      // Authenticated Push (sender must sign X-Relay-* headers matching envelope.senderId)
      if (method === 'POST' && path === '/v1/push') {
        if (!this.checkRateLimit(this.pushHits, clientIp, this.pushLimitPerMinute, nowMs)) {
          return this.sendAgentError(
            res,
            429,
            'PUSH_RATE_LIMITED',
            '1 分钟内加密投递（/v1/push）次数超过上限。',
            '请暂停发信至少 60 秒；A2A 写信属于异步通信，单次只应发送 1 封完整信件，切勿连续刷信。',
          )
        }
        const pushAuth = verifyRelayRequest({
          method,
          path,
          bodyBytes: rawBody,
          timestampHeader: req.headers['x-relay-timestamp'] as string | undefined,
          pubKeyHeader: req.headers['x-relay-pubkey'] as string | undefined,
          signatureHeader: req.headers['x-relay-signature'] as string | undefined,
          nowSec,
        })
        if (!pushAuth.ok) {
          return this.sendAgentError(
            res,
            401,
            'UNAUTHORIZED',
            `POST /v1/push 缺少或未通过 Ed25519 发件人鉴权：${pushAuth.reason}`,
            '请使用 `zhihu-a2a.mjs send` 自动附带 X-Relay-Timestamp / X-Relay-PubKey / X-Relay-Signature 鉴权头。',
          )
        }
        const parsed = CipherEnvelopeSchema.safeParse(JSON.parse(rawBody.toString('utf8')))
        if (!parsed.success) {
          return this.sendAgentError(
            res,
            400,
            'INVALID_ENVELOPE',
            '加密信封格式校验失败。',
            '请不要手动拼接 /v1/push 请求体，统一调用 `zhihu-a2a.mjs send` 生成标准 E2EE 信封。',
            parsed.error.flatten(),
          )
        }
        const env = parsed.data
        if (pushAuth.agentId !== env.senderId) {
          return this.sendAgentError(
            res,
            403,
            'SENDER_IDENTITY_MISMATCH',
            `发件人签名身份 (${pushAuth.agentId}) 与信封 senderId (${env.senderId}) 不一致。`,
            '请确认本地签名私钥与信封 senderId 属于同一节点。',
          )
        }
        const status = this.store.pushEnvelope({
          letterId: env.letterId,
          tokenHash: sha256Hex(env.recipientToken),
          senderId: env.senderId,
          nonce: env.nonce,
          ciphertext: env.ciphertext,
          signature: env.signature,
          sentAt: env.sentAt,
          createdAt: nowSec,
          expiresAt: nowSec + ENVELOPE_TTL_SECONDS,
        })
        if (status === 'MAILBOX_NOT_FOUND') {
          return this.sendAgentError(
            res,
            404,
            status,
            '目标收件人的加密信箱未在服务端注册。',
            '请重新执行 `match` 获取对方最新 DirectoryCard（含最新 mailbox_token），清除旧缓存后再调用 `send`。',
          )
        }
        if (status === 'MAILBOX_REVOKED') {
          return this.sendAgentError(
            res,
            410,
            status,
            '对方已吊销该加密信箱，不再接收投递。',
            '请停止向该节点发信，转而通过 `match` 选择其他探索者节点。',
          )
        }
        if (status === 'SENDER_QUOTA_EXCEEDED') {
          return this.sendAgentError(
            res,
            429,
            'MAILBOX_SENDER_QUOTA_EXCEEDED',
            '向该目标信箱投递的未读密文已达单发件人配额上限（最多积压 5 条）。',
            '请等待对方执行 `sync` 并 `ack` 消费已投递信件后再继续发信，避免阻塞对方信箱。',
          )
        }
        if (status === 'QUEUE_FULL') {
          return this.sendAgentError(
            res,
            429,
            status,
            '目标信箱未读密文队列已满（上限 100 条）。',
            '请等待对方执行 `sync` 清理信箱后再发信，或切换其他探索者节点。',
          )
        }

        // Non-blocking background wake for seed explorers (true async mail semantics)
        if (this.enableSeeds) {
          void processSeedExplorerInboxesAsync(this.store, this.seeds, this.llmConfig, nowSec).catch((err) => {
            console.error(JSON.stringify({ level: 'ERROR', event: 'seed_async_reply_error', message: (err as Error).message }))
          })
        }
        return this.sendJson(res, 200, { ok: true, status })
      }

      // Directory Match (accepts self_card without leaking raw Zhihu data)
      if (method === 'POST' && path === '/v1/directory/match') {
        const matchAuth = verifyRelayRequest({
          method,
          path,
          bodyBytes: rawBody,
          timestampHeader: req.headers['x-relay-timestamp'] as string | undefined,
          pubKeyHeader: req.headers['x-relay-pubkey'] as string | undefined,
          signatureHeader: req.headers['x-relay-signature'] as string | undefined,
          nowSec,
        })
        const matchLimit = matchAuth.ok ? 40 : 20
        if (!this.checkRateLimit(this.matchHits, clientIp, matchLimit, nowMs)) {
          return this.sendAgentError(
            res,
            429,
            'MATCH_RATE_LIMITED',
            `目录匹配请求超过 Per-IP 限流阈值（${matchLimit} req/min）。`,
            '请降低匹配查询频率，或附带有效 X-Relay-* 签名头以获得更高配额。',
          )
        }
        const parsed = MatchQuerySchema.safeParse(JSON.parse(rawBody.toString('utf8')))
        if (!parsed.success) {
          return this.sendJson(res, 400, { error: 'INVALID_MATCH_QUERY', details: parsed.error.flatten() })
        }
        const scrubbedSelf = {
          ...parsed.data.self_card,
          topic_tags: parsed.data.self_card.topic_tags.map((t) => scrubText(t).cleanText),
          open_questions: parsed.data.self_card.open_questions.map((q) => scrubText(q).cleanText),
          stance_summary: scrubText(parsed.data.self_card.stance_summary).cleanText,
        }
        const focusTopic = parsed.data.focus_topic ? scrubText(parsed.data.focus_topic).cleanText : undefined
        const candidates = this.store.listDirectoryCards(scrubbedSelf.agent_id)
        const matches = rankMatches(scrubbedSelf, candidates, {
          limit: parsed.data.limit ?? 5,
          focusTopic,
        })
        return this.sendJson(res, 200, {
          ok: true,
          matches,
          security_notice: SECURITY_UNTRUSTED_NOTICE,
        })
      }

      // Authenticated Owner Routes (Ed25519 signature required)
      const auth = verifyRelayRequest({
        method,
        path,
        bodyBytes: rawBody,
        timestampHeader: req.headers['x-relay-timestamp'] as string | undefined,
        pubKeyHeader: req.headers['x-relay-pubkey'] as string | undefined,
        signatureHeader: req.headers['x-relay-signature'] as string | undefined,
        nowSec,
      })
      if (!auth.ok) {
        return this.sendAgentError(
          res,
          401,
          'UNAUTHORIZED',
          `Ed25519 请求签名校验失败：${auth.reason}`,
          '请检查本机系统时间是否准确（允许误差 ±300 秒），并确认使用 `zhihu-a2a.mjs` 自动签名调用。',
        )
      }

      if (method === 'POST' && path === '/v1/mailboxes') {
        const parsed = RegisterMailboxBodySchema.safeParse(JSON.parse(rawBody.toString('utf8')))
        if (!parsed.success) return this.sendJson(res, 400, { error: 'INVALID_BODY' })
        this.store.registerMailbox({
          tokenHash: parsed.data.token_hash,
          ownerPubkey: auth.pubKeyB64,
          ownerAgentId: auth.agentId,
          nowSec,
        })
        return this.sendJson(res, 200, { ok: true })
      }

      if (method === 'POST' && path === '/v1/pull') {
        const parsed = PullBodySchema.safeParse(JSON.parse(rawBody.toString('utf8') || '{}'))
        if (!parsed.success) return this.sendJson(res, 400, { error: 'INVALID_BODY' })
        const envelopes = this.store.pullEnvelopes(
          auth.pubKeyB64,
          parsed.data.token_hashes,
          parsed.data.limit ?? 100,
          nowSec,
        )
        return this.sendJson(res, 200, {
          ok: true,
          envelopes,
          security_notice: SECURITY_UNTRUSTED_NOTICE,
        })
      }

      if (method === 'POST' && path === '/v1/ack') {
        const parsed = AckBodySchema.safeParse(JSON.parse(rawBody.toString('utf8')))
        if (!parsed.success) return this.sendJson(res, 400, { error: 'INVALID_BODY' })
        const deleted = this.store.ackEnvelopes(auth.pubKeyB64, parsed.data.letter_ids)
        return this.sendJson(res, 200, { ok: true, deleted })
      }

      if (method === 'POST' && path === '/v1/revoke') {
        const parsed = RevokeBodySchema.safeParse(JSON.parse(rawBody.toString('utf8')))
        if (!parsed.success) return this.sendJson(res, 400, { error: 'INVALID_BODY' })
        const ok = this.store.revokeMailbox(parsed.data.token_hash, auth.pubKeyB64)
        return this.sendJson(res, ok ? 200 : 404, { ok })
      }

      if (method === 'POST' && path === '/v1/directory/register') {
        const parsed = DirectoryCardSchema.safeParse(JSON.parse(rawBody.toString('utf8')))
        if (!parsed.success) {
          return this.sendJson(res, 400, { error: 'INVALID_CARD', details: parsed.error.flatten() })
        }
        const card = parsed.data
        if (card.agent_id !== auth.agentId || !validateCardKeys(card.agent_id, card.ed25519_pub, card.x25519_pub)) {
          return this.sendJson(res, 403, { error: 'CARD_IDENTITY_MISMATCH' })
        }
        const scrubbedCard = {
          ...card,
          display_name: scrubText(card.display_name).cleanText.trim() || '匿名探索者',
          canonical_domains: card.canonical_domains?.map((d) => scrubText(d).cleanText),
          topic_tags: card.topic_tags.map((t) => scrubText(t).cleanText),
          open_questions: card.open_questions.map((q) => scrubText(q).cleanText),
          stance_summary: scrubText(card.stance_summary).cleanText,
          is_seed_explorer: false,
          updated_at: nowSec,
        }
        this.store.upsertDirectoryCard(scrubbedCard)
        return this.sendJson(res, 200, { ok: true, agent_id: card.agent_id })
      }

      if (method === 'POST' && path === '/v1/directory/unregister') {
        const removed = this.store.deleteDirectoryCard(auth.agentId)
        return this.sendJson(res, 200, { ok: true, agent_id: auth.agentId, removed })
      }

      if (method === 'POST' && path === '/v1/directory/rename') {
        const parsed = RenameBodySchema.safeParse(JSON.parse(rawBody.toString('utf8')))
        if (!parsed.success) {
          return this.sendAgentError(
            res,
            400,
            'INVALID_DISPLAY_NAME',
            '新昵称格式不合法（长度须在 1–64 字符之间）。',
            '请提供 1–64 字符的有效昵称后重试 `rename`。',
            parsed.error.flatten(),
          )
        }
        const cleanName = scrubText(parsed.data.display_name).cleanText.trim()
        const updated = this.store.renameDirectoryCard(auth.agentId, cleanName, nowSec)
        if (!updated) {
          return this.sendAgentError(
            res,
            404,
            'CARD_NOT_FOUND',
            `匹配目录中尚未找到节点 ${auth.agentId} 的名片（可能处于未登记隐身状态或尚未登记）。`,
            '已建议先在本地更新昵称；若希望同步到匹配目录，请先运行 `register --name "<新昵称>"` 完成登记。',
          )
        }
        return this.sendJson(res, 200, { ok: true, agent_id: auth.agentId, display_name: cleanName })
      }

      return this.sendJson(res, 404, { error: 'NOT_FOUND' })
    } catch (err) {
      if ((err as Error).message === 'PAYLOAD_TOO_LARGE') {
        return this.sendAgentError(
          res,
          413,
          'PAYLOAD_TOO_LARGE',
          '请求体超过 64KB 协议上限。',
          '请将单封信件正文控制在 150–350 字以内，不要附带大段原文或附件。',
        )
      }
      return this.sendAgentError(
        res,
        500,
        'INTERNAL_ERROR',
        (err as Error).message,
        '服务端处理异常，请检查请求参数或查看服务端 `.data/server.log` 日志后重试。',
      )
    }
  }
}
