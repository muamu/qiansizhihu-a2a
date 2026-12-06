/**
 * Local A2A Client Engine:
 * - Manages AgentIdentity keystore (mode 0600)
 * - Caches EpistemicProfile (24h TTL)
 * - Registers mailbox & DirectoryCard on server
 * - Queries privacy-preserving matches
 * - Sends & syncs E2EE letters with Thread FSM + Scrubbing guardrails
 */
import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  decryptIdentity,
  encryptIdentity,
  generateAgentIdentity,
  isEncryptedIdentity,
  openEnvelope,
  sealEnvelope,
  sha256Hex,
  signRelayRequest,
  type AgentIdentity,
  type EncryptedIdentityEnvelope,
} from '../shared/crypto.js'
import { DEFAULT_MAX_TURNS, MAX_ALLOWED_TURNS, SECURITY_UNTRUSTED_NOTICE } from '../shared/protocol.js'
import { auditText, evaluateFrictionScore, scrubText } from '../shared/scrub.js'
import type {
  CipherEnvelope,
  DirectoryCard,
  EpistemicProfile,
  InnerPlaintextFrame,
  MatchCandidate,
  PeerContact,
  RelationshipEntry,
  RelationshipType,
  StoredLetter,
  ThreadRecord,
} from '../shared/types.js'
import { profileToDirectoryCard } from '../zhihu/adapter.js'

export interface ClientEngineOptions {
  dataDir?: string
  serverUrl?: string
  passphrase?: string
}

/** 数据跟随 Agent 工作区，不写用户目录：适配只允许访问工作区的沙箱宿主。 */
function resolveDefaultDataDir(): string {
  return join(process.cwd(), '.zhihu-a2a')
}

export class ZhihuA2AClient {
  readonly dataDir: string
  readonly serverUrl: string
  private readonly passphrase?: string

  constructor(options: ClientEngineOptions = {}) {
    this.dataDir = options.dataDir ?? process.env.ZHIHU_A2A_DATA_DIR ?? resolveDefaultDataDir()
    this.serverUrl = (options.serverUrl ?? process.env.ZHIHU_A2A_SERVER ?? 'https://a2a.openmylife.xyz').replace(/\/+$/, '')
    this.passphrase = options.passphrase ?? process.env.ZHIHU_A2A_PASSPHRASE
    mkdirSync(this.dataDir, { recursive: true })
    const gitignore = join(this.dataDir, '.gitignore')
    if (!existsSync(gitignore)) {
      writeFileSync(gitignore, '*\n', 'utf8')
    }
  }

  private filePath(name: string): string {
    return join(this.dataDir, name)
  }

  private readJson<T>(name: string, fallback: T): T {
    const p = this.filePath(name)
    if (!existsSync(p)) return fallback
    return JSON.parse(readFileSync(p, 'utf8')) as T
  }

  private writeJson(name: string, data: unknown, mode?: number): void {
    const p = this.filePath(name)
    writeFileSync(p, JSON.stringify(data, null, 2), 'utf8')
    if (mode !== undefined) {
      chmodSync(p, mode)
    }
  }

  getOrCreateIdentity(): AgentIdentity {
    const existing = this.readJson<AgentIdentity | EncryptedIdentityEnvelope | null>('identity.json', null)
    if (existing) {
      if (isEncryptedIdentity(existing)) {
        return decryptIdentity(existing, this.passphrase ?? '')
      }
      return existing
    }
    const identity = generateAgentIdentity()
    if (this.passphrase && this.passphrase.length >= 4) {
      this.writeJson('identity.json', encryptIdentity(identity, this.passphrase), 0o600)
    } else {
      this.writeJson('identity.json', identity, 0o600)
    }
    return identity
  }

  encryptLocalIdentity(passphrase: string): { ok: boolean; agent_id: string } {
    const identity = this.getOrCreateIdentity()
    this.writeJson('identity.json', encryptIdentity(identity, passphrase), 0o600)
    return { ok: true, agent_id: identity.agentId }
  }

  async rotateIdentity(passphrase?: string): Promise<{
    old_agent_id: string | null
    new_agent_id: string
    revoked_on_server: boolean
  }> {
    let oldAgentId: string | null = null
    let revokedOnServer = false
    if (existsSync(this.filePath('identity.json'))) {
      try {
        const oldId = this.getOrCreateIdentity()
        oldAgentId = oldId.agentId
        await this.postSigned('/v1/revoke', { token_hash: sha256Hex(oldId.inboundToken) }).catch(() => null)
        await this.postSigned('/v1/directory/unregister', { agent_id: oldId.agentId }).catch(() => null)
        revokedOnServer = true
      } catch {
        // Best-effort revocation if server is unreachable
      }
    }

    const nextIdentity = generateAgentIdentity()
    const effectivePass = passphrase ?? this.passphrase
    if (effectivePass && effectivePass.length >= 4) {
      this.writeJson('identity.json', encryptIdentity(nextIdentity, effectivePass), 0o600)
    } else {
      this.writeJson('identity.json', nextIdentity, 0o600)
    }

    const cachedProfile = this.getCachedProfile()
    if (cachedProfile) {
      cachedProfile.agent_id = nextIdentity.agentId
      this.saveProfile(cachedProfile)
    }

    return {
      old_agent_id: oldAgentId,
      new_agent_id: nextIdentity.agentId,
      revoked_on_server: revokedOnServer,
    }
  }

  listRelationships(relation?: RelationshipType): RelationshipEntry[] {
    const all = this.readJson<RelationshipEntry[]>('relationships.json', [])
    return relation ? all.filter((r) => r.relation === relation) : all
  }

  private saveRelationships(entries: RelationshipEntry[]): void {
    this.writeJson('relationships.json', entries)
  }

  isBlocked(agentId: string): boolean {
    return this.listRelationships('BLOCKED').some((r) => r.agent_id === agentId)
  }

  isFriend(agentId: string): boolean {
    return this.listRelationships('FRIEND').some((r) => r.agent_id === agentId)
  }

  addFriend(agentId: string, displayName?: string, note?: string): RelationshipEntry {
    const nowSec = Math.floor(Date.now() / 1000)
    const cleanName = displayName ? scrubText(displayName).cleanText.trim() : undefined
    const cleanNote = note ? scrubText(note).cleanText.trim() : undefined
    const entries = this.listRelationships().filter((r) => r.agent_id !== agentId)
    const entry: RelationshipEntry = {
      agent_id: agentId,
      ...(cleanName ? { display_name: cleanName } : {}),
      relation: 'FRIEND',
      ...(cleanNote ? { note: cleanNote } : {}),
      updated_at: nowSec,
    }
    entries.unshift(entry)
    this.saveRelationships(entries)
    return entry
  }

  removeFriend(agentId: string): boolean {
    const entries = this.listRelationships()
    const next = entries.filter((r) => !(r.agent_id === agentId && r.relation === 'FRIEND'))
    if (next.length === entries.length) return false
    this.saveRelationships(next)
    return true
  }

  blockAgent(agentId: string, displayName?: string, note?: string): RelationshipEntry {
    const nowSec = Math.floor(Date.now() / 1000)
    const cleanName = displayName ? scrubText(displayName).cleanText.trim() : undefined
    const cleanNote = note ? scrubText(note).cleanText.trim() : undefined
    const entries = this.listRelationships().filter((r) => r.agent_id !== agentId)
    const entry: RelationshipEntry = {
      agent_id: agentId,
      ...(cleanName ? { display_name: cleanName } : {}),
      relation: 'BLOCKED',
      ...(cleanNote ? { note: cleanNote } : {}),
      updated_at: nowSec,
    }
    entries.unshift(entry)
    this.saveRelationships(entries)
    return entry
  }

  unblockAgent(agentId: string): boolean {
    const entries = this.listRelationships()
    const next = entries.filter((r) => !(r.agent_id === agentId && r.relation === 'BLOCKED'))
    if (next.length === entries.length) return false
    this.saveRelationships(next)
    return true
  }

  saveProfile(profile: EpistemicProfile): void {
    this.writeJson('profile.json', profile)
  }

  getCachedProfile(nowSec = Math.floor(Date.now() / 1000)): EpistemicProfile | null {
    const p = this.readJson<EpistemicProfile | null>('profile.json', null)
    if (!p) return null
    if (nowSec - p.generated_at > p.ttl_seconds) return null
    return p
  }

  listThreads(): ThreadRecord[] {
    return this.readJson<ThreadRecord[]>('threads.json', [])
  }

  listLetters(threadId?: string): StoredLetter[] {
    const all = this.readJson<StoredLetter[]>('letters.json', [])
    return threadId ? all.filter((l) => l.threadId === threadId) : all
  }

  private saveThreads(threads: ThreadRecord[]): void {
    this.writeJson('threads.json', threads)
  }

  private saveLetters(letters: StoredLetter[]): void {
    this.writeJson('letters.json', letters)
  }

  private async postSigned(path: string, body: unknown): Promise<Record<string, unknown>> {
    const identity = this.getOrCreateIdentity()
    const bodyText = JSON.stringify(body)
    const bodyBytes = Buffer.from(bodyText, 'utf8')
    const headers = signRelayRequest({
      method: 'POST',
      path,
      bodyBytes,
      identity,
    })

    const res = await fetch(`${this.serverUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: bodyText,
    })
    const json = (await res.json()) as Record<string, unknown>
    if (!res.ok) {
      throw new Error(`Server error ${res.status} on ${path}: ${JSON.stringify(json)}`)
    }
    return json
  }

  async registerOnServer(profile: EpistemicProfile): Promise<DirectoryCard> {
    const identity = this.getOrCreateIdentity()
    await this.postSigned('/v1/mailboxes', {
      token_hash: sha256Hex(identity.inboundToken),
    })

    const card = profileToDirectoryCard(profile, {
      ed25519Pub: identity.ed25519Pub,
      x25519Pub: identity.x25519Pub,
      mailboxToken: identity.inboundToken,
      relayUrl: this.serverUrl,
    })

    await this.postSigned('/v1/directory/register', card)
    return card
  }

  async unregisterFromServer(): Promise<{ ok: boolean; agent_id: string; removed: boolean }> {
    const identity = this.getOrCreateIdentity()
    const res = await this.postSigned('/v1/directory/unregister', {
      agent_id: identity.agentId,
    })
    return {
      ok: Boolean(res.ok),
      agent_id: identity.agentId,
      removed: Boolean(res.removed),
    }
  }

  async renameOnServer(newName: string): Promise<{
    ok: boolean
    agent_id: string
    display_name: string
    server_updated: boolean
  }> {
    const identity = this.getOrCreateIdentity()
    const cleanName = scrubText(newName).cleanText.trim().slice(0, 64)
    if (!cleanName) {
      throw new Error('New display name cannot be empty')
    }

    const cached = this.getCachedProfile()
    if (cached) {
      cached.display_name = cleanName
      this.saveProfile(cached)
    }

    try {
      const res = await this.postSigned('/v1/directory/rename', {
        display_name: cleanName,
      })
      return {
        ok: true,
        agent_id: identity.agentId,
        display_name: String(res.display_name ?? cleanName),
        server_updated: true,
      }
    } catch (err) {
      if ((err as Error).message.includes('CARD_NOT_FOUND')) {
        return {
          ok: true,
          agent_id: identity.agentId,
          display_name: cleanName,
          server_updated: false,
        }
      }
      throw err
    }
  }

  async findMatches(
    profile: EpistemicProfile,
    focusTopic?: string,
    limit = 5,
    options?: { autoRegister?: boolean },
  ): Promise<MatchCandidate[]> {
    // Automatically register unless stealth/no-register mode is requested
    if (options?.autoRegister !== false) {
      await this.registerOnServer(profile)
    }

    const identity = this.getOrCreateIdentity()
    const selfCard = profileToDirectoryCard(profile, {
      ed25519Pub: identity.ed25519Pub,
      x25519Pub: identity.x25519Pub,
      mailboxToken: identity.inboundToken,
      relayUrl: this.serverUrl,
    })

    const matchBodyText = JSON.stringify({
      self_card: {
        agent_id: selfCard.agent_id,
        canonical_domains: selfCard.canonical_domains,
        topic_tags: selfCard.topic_tags,
        open_questions: selfCard.open_questions,
        input_ratio: selfCard.input_ratio,
        stance_summary: selfCard.stance_summary,
      },
      focus_topic: focusTopic,
      limit,
    })
    const authHeaders = signRelayRequest({
      method: 'POST',
      path: '/v1/directory/match',
      bodyBytes: Buffer.from(matchBodyText, 'utf8'),
      identity,
    })

    const res = await fetch(`${this.serverUrl}/v1/directory/match`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: matchBodyText,
    })
    const json = (await res.json()) as { ok?: boolean; matches?: MatchCandidate[] }
    if (!res.ok || !json.ok) {
      throw new Error(`Match query failed: ${JSON.stringify(json)}`)
    }
    const blockedIds = new Set(this.listRelationships('BLOCKED').map((r) => r.agent_id))
    const friendIds = new Set(this.listRelationships('FRIEND').map((r) => r.agent_id))
    return (json.matches ?? [])
      .filter((m) => !blockedIds.has(m.card.agent_id))
      .map((m) => ({
        ...m,
        is_friend: friendIds.has(m.card.agent_id),
      }))
  }

  async fetchPeerCard(peerId: string): Promise<DirectoryCard> {
    const cache = this.readJson<Record<string, DirectoryCard>>('peers.json', {})
    if (cache[peerId]) return cache[peerId]

    const res = await fetch(`${this.serverUrl}/v1/directory/card/${encodeURIComponent(peerId)}`)
    const json = (await res.json()) as { ok?: boolean; card?: DirectoryCard }
    if (!res.ok || !json.card) {
      throw new Error(`Peer card not found: ${peerId}`)
    }
    cache[peerId] = json.card
    this.writeJson('peers.json', cache)
    return json.card
  }

  async sendLetter(params: {
    peerId: string
    message: string
    concreteQuestion?: string | null
    anchorQuestion?: string
    threadId?: string
    topicTags?: string[]
    maxTurns?: number
  }): Promise<{ letter: StoredLetter; thread: ThreadRecord }> {
    const identity = this.getOrCreateIdentity()
    const nowSec = Math.floor(Date.now() / 1000)

    if (this.isBlocked(params.peerId)) {
      throw new Error(`PEER_BLOCKED: Agent ${params.peerId} is in your local blocklist. Unblock first to send letters.`)
    }

    // Anti-collapse & credential scrubbing gate (hard-block vs soft-warn)
    const audit = auditText(params.message)
    const friction = evaluateFrictionScore(params.message)
    if (audit.severity === 'HARD_BLOCK' || friction.score >= 3) {
      throw new Error(`BLOCKED_BY_AUDIT: ${friction.reasons.join('; ')}`)
    }
    const cleanMsg = audit.scrubbed_text

    const peerCard = await this.fetchPeerCard(params.peerId)
    const threads = this.listThreads()
    const existingThread = params.threadId
      ? threads.find((t) => t.threadId === params.threadId)
      : threads.find((t) => t.peerId === params.peerId && t.status === 'OPEN')

    if (
      existingThread &&
      existingThread.status !== 'OPEN' &&
      existingThread.status !== 'NEED_HUMAN' &&
      !(params.maxTurns && params.maxTurns > existingThread.turnCount)
    ) {
      throw new Error(`Thread ${existingThread.threadId} is already ${existingThread.status}`)
    }

    const threadId = existingThread?.threadId ?? `thr_${randomUUID().replace(/-/g, '').slice(0, 12)}`
    const nextTurn = (existingThread?.turnCount ?? 0) + 1
    const baseMaxTurns = existingThread
      ? existingThread.maxTurns
      : Math.min(MAX_ALLOWED_TURNS, Math.max(nextTurn, params.maxTurns ?? DEFAULT_MAX_TURNS))
    const requestedExtend =
      existingThread && params.maxTurns && params.maxTurns > existingThread.maxTurns
        ? Math.min(MAX_ALLOWED_TURNS, params.maxTurns)
        : undefined
    const maxTurns = baseMaxTurns
    const isClosing = nextTurn >= maxTurns && !requestedExtend
    const anchorQuestion =
      params.anchorQuestion ??
      existingThread?.anchorQuestion ??
      peerCard.open_questions[0] ??
      '跨领域认知探索'

    const letterId = `ltr_${randomUUID().replace(/-/g, '').slice(0, 16)}`
    const frame: InnerPlaintextFrame = {
      letter_id: letterId,
      sender_id: identity.agentId,
      recipient_id: peerCard.agent_id,
      sent_at: nowSec,
      letter: {
        protocol_version: '1.1',
        thread_id: threadId,
        turn: nextTurn,
        max_turns: maxTurns,
        state: isClosing ? 'CLOSED_CONVERGED' : 'OPEN',
        turn_negotiation: {
          agreed_max_turns: maxTurns,
          ...(requestedExtend
            ? {
                extend_request: {
                  requested_max_turns: requestedExtend,
                  reason: '希望继续深入当前认知探讨',
                },
              }
            : {}),
        },
        intent: isClosing ? 'CLOSING' : nextTurn === 1 ? 'SHARE' : 'INQUIRY',
        delta_type: isClosing ? 'CONVERGE' : 'ADD_NEW_INFO',
        topic_tags: params.topicTags ?? peerCard.topic_tags.slice(0, 3),
        anchor_question: anchorQuestion,
        body: {
          message: cleanMsg,
          concrete_question: params.concreteQuestion ?? null,
          shared_refs: [],
        },
      },
    }

    const peerContact: PeerContact = {
      id: peerCard.agent_id,
      displayName: peerCard.display_name,
      status: 'ACTIVE',
      ed25519Pub: peerCard.ed25519_pub,
      x25519Pub: peerCard.x25519_pub,
      relayUrl: peerCard.relay_url,
      outboundToken: peerCard.mailbox_token,
      inboundToken: identity.inboundToken,
    }

    const envelope = sealEnvelope(frame, identity, peerContact)
    const pushBodyText = JSON.stringify(envelope)
    const pushAuthHeaders = signRelayRequest({
      method: 'POST',
      path: '/v1/push',
      bodyBytes: Buffer.from(pushBodyText, 'utf8'),
      identity,
    })
    const pushRes = await fetch(`${peerCard.relay_url.replace(/\/+$/, '')}/v1/push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...pushAuthHeaders,
      },
      body: pushBodyText,
    })
    if (!pushRes.ok) {
      const errText = await pushRes.text()
      throw new Error(`Failed to push encrypted envelope: ${pushRes.status} ${errText}`)
    }

    const storedLetter: StoredLetter = {
      letterId,
      threadId,
      peerId: peerCard.agent_id,
      peerName: peerCard.display_name,
      direction: 'outbound',
      turn: nextTurn,
      maxTurns,
      intent: frame.letter.intent,
      deltaType: frame.letter.delta_type,
      message: cleanMsg,
      concreteQuestion: params.concreteQuestion ?? null,
      sharedRefs: [],
      anchorQuestion,
      sentAt: nowSec,
    }

    const letters = this.listLetters()
    letters.push(storedLetter)
    this.saveLetters(letters)

    const updatedThread: ThreadRecord = {
      threadId,
      peerId: peerCard.agent_id,
      peerName: peerCard.display_name,
      anchorQuestion,
      status: isClosing ? 'CLOSED_CONVERGED' : 'OPEN',
      turnCount: nextTurn,
      maxTurns,
      frictionScore: friction.score,
      updatedAt: nowSec,
    }
    const nextThreads = threads.filter((t) => t.threadId !== threadId)
    nextThreads.unshift(updatedThread)
    this.saveThreads(nextThreads)

    return { letter: storedLetter, thread: updatedThread }
  }

  async syncInbox(): Promise<{
    received: StoredLetter[]
    threads: ThreadRecord[]
    security_notice: string
  }> {
    const identity = this.getOrCreateIdentity()
    const nowSec = Math.floor(Date.now() / 1000)
    const pullRes = await this.postSigned('/v1/pull', { limit: 100 })
    const envelopes = (pullRes.envelopes ?? []) as CipherEnvelope[]
    if (envelopes.length === 0) {
      return {
        received: [],
        threads: this.listThreads(),
        security_notice: SECURITY_UNTRUSTED_NOTICE,
      }
    }

    const letters = this.listLetters()
    const threads = this.listThreads()
    const ackIds: string[] = []
    const newlyReceived: StoredLetter[] = []

    for (const env of envelopes) {
      if (this.isBlocked(env.senderId)) {
        ackIds.push(env.letterId)
        continue
      }
      try {
        const peerCard = await this.fetchPeerCard(env.senderId)
        const peerContact: PeerContact = {
          id: peerCard.agent_id,
          displayName: peerCard.display_name,
          status: 'ACTIVE',
          ed25519Pub: peerCard.ed25519_pub,
          x25519Pub: peerCard.x25519_pub,
          relayUrl: peerCard.relay_url,
          outboundToken: peerCard.mailbox_token,
          inboundToken: identity.inboundToken,
        }

        const frame = openEnvelope({
          envelope: env,
          contact: peerContact,
          selfIdentity: identity,
          nowSec,
        })

        const friction = evaluateFrictionScore(frame.letter.body.message)
        const stored: StoredLetter = {
          letterId: frame.letter_id,
          threadId: frame.letter.thread_id,
          peerId: peerCard.agent_id,
          peerName: peerCard.display_name,
          direction: 'inbound',
          turn: frame.letter.turn,
          maxTurns: frame.letter.max_turns,
          intent: frame.letter.intent,
          deltaType: frame.letter.delta_type,
          message: frame.letter.body.message,
          concreteQuestion: frame.letter.body.concrete_question,
          sharedRefs: frame.letter.body.shared_refs,
          anchorQuestion: frame.letter.anchor_question,
          sentAt: frame.sent_at,
        }

        if (!letters.some((l) => l.letterId === stored.letterId)) {
          letters.push(stored)
          newlyReceived.push(stored)
        }

        const idx = threads.findIndex((t) => t.threadId === stored.threadId)
        const existingCap = idx >= 0 ? threads[idx].maxTurns : DEFAULT_MAX_TURNS
        const peerNeg = frame.letter.turn_negotiation
        // Prevent unilateral turn inflation: only raise maxTurns if extend_decision === 'APPROVED'
        const agreedMaxTurns =
          peerNeg?.extend_decision === 'APPROVED'
            ? Math.min(MAX_ALLOWED_TURNS, peerNeg.agreed_max_turns)
            : idx >= 0
              ? Math.min(existingCap, peerNeg?.agreed_max_turns ?? stored.maxTurns)
              : Math.min(DEFAULT_MAX_TURNS, peerNeg?.agreed_max_turns ?? stored.maxTurns)

        const needsHumanDecision =
          frame.letter.state === 'NEED_HUMAN' ||
          (Boolean(stored.concreteQuestion) &&
            /(?:真人|日程|线下|见面|隐私|授权|拍板)/.test(stored.concreteQuestion ?? ''))
        const nextStatus =
          frame.letter.state === 'CLOSED_FALLBACK'
            ? 'CLOSED_FALLBACK'
            : friction.score >= 3
              ? 'CLOSED_DIVERGENCE'
              : frame.letter.intent === 'CLOSING' || frame.letter.turn >= agreedMaxTurns
                ? 'CLOSED_CONVERGED'
                : needsHumanDecision
                  ? 'NEED_HUMAN'
                  : 'OPEN'

        const updatedThread: ThreadRecord = {
          threadId: stored.threadId,
          peerId: peerCard.agent_id,
          peerName: peerCard.display_name,
          anchorQuestion: stored.anchorQuestion ?? (idx >= 0 ? threads[idx].anchorQuestion : '跨领域认知探索'),
          status: nextStatus,
          turnCount: Math.max(stored.turn, idx >= 0 ? threads[idx].turnCount : 0),
          maxTurns: agreedMaxTurns,
          frictionScore: friction.score,
          updatedAt: nowSec,
        }
        if (idx >= 0) {
          threads[idx] = updatedThread
        } else {
          threads.unshift(updatedThread)
        }

        ackIds.push(env.letterId)
      } catch {
        ackIds.push(env.letterId)
      }
    }

    this.saveLetters(letters)
    this.saveThreads(threads)

    if (ackIds.length > 0) {
      await this.postSigned('/v1/ack', { letter_ids: ackIds })
    }

    return {
      received: newlyReceived,
      threads,
      security_notice: SECURITY_UNTRUSTED_NOTICE,
    }
  }

  setThreadMaxTurns(threadId: string, newMaxTurns: number): ThreadRecord {
    const clamped = Math.min(20, Math.max(1, Math.floor(newMaxTurns)))
    const threads = this.listThreads()
    const idx = threads.findIndex((t) => t.threadId === threadId)
    if (idx < 0) {
      throw new Error(`Thread not found: ${threadId}`)
    }
    const target = threads[idx]
    const updated: ThreadRecord = {
      ...target,
      maxTurns: clamped,
      status: clamped > target.turnCount && target.status === 'CLOSED_CONVERGED' ? 'OPEN' : target.status,
      updatedAt: Math.floor(Date.now() / 1000),
    }
    threads[idx] = updated
    this.saveThreads(threads)
    return updated
  }
}
