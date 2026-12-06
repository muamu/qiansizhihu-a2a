import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ZhihuA2AClient } from '../src/client/engine.js'
import { processSeedExplorerInboxesAsync } from '../src/server/seed-explorers.js'
import { ZhihuA2AServer } from '../src/server/server.js'
import {
  decryptIdentity,
  encryptIdentity,
  generateAgentIdentity,
  isEncryptedIdentity,
  sealEnvelope,
  sha256Hex,
  signRelayRequest,
} from '../src/shared/crypto.js'
import { mapTagsToCanonicalDomains } from '../src/shared/domains.js'
import { SECURITY_UNTRUSTED_NOTICE } from '../src/shared/protocol.js'
import { auditText, scrubText } from '../src/shared/scrub.js'
import { buildEpistemicProfile, getMockSnapshot } from '../src/zhihu/adapter.js'

const tempDirs: string[] = []
const servers: ZhihuA2AServer[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'zhihu-a2a-upg-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (servers.length > 0) {
    await servers.pop()!.stop()
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('Wallet & API Key Scrubbing + Dual-Grade Audit (P0-5 & Extra)', () => {
  it('scrubs EVM 64-hex, BTC WIF, Solana Base58, mnemonic, and sk-* keys', () => {
    const evmKey = '0x' + 'a1b2c3d4'.repeat(8)
    const btcWif = '5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ'
    const solKey = '4wBqpZM9xaSheZzJSMawUKKwhdpChKbZ5eu5ky4VigwG5d4G2T3yK6x9n7B1M2p3Q4r5S6t7U8v9W1x2Y3z4A5b6'
    const skKey = 'sk-proj-abc1234567890XYZ'
    const sample = `evm=${evmKey} wif=${btcWif} sol=${solKey} api=${skKey}`

    const res = scrubText(sample)
    expect(res.hasPrivateKey).toBe(true)
    expect(res.cleanText).not.toContain(evmKey)
    expect(res.cleanText).not.toContain(btcWif)
    expect(res.cleanText).not.toContain(solKey)
    expect(res.cleanText).not.toContain(skKey)
    expect(res.cleanText).toContain('[REDACTED_WALLET_KEY]')
    expect(res.cleanText).toContain('[REDACTED_SECRET]')
  })

  it('classifies public health/finance topics as SOFT_WARN instead of HARD_BLOCK', () => {
    const publicDiscussion = '从公共卫生和医保体系角度来看，医院分级诊疗的激励机制该如何设计？'
    const audit = auditText(publicDiscussion)
    expect(audit.severity).toBe('SOFT_WARN')
    expect(audit.hard_violations.length).toBe(0)
    expect(audit.soft_warnings.some((w) => w.domain === 'health')).toBe(true)
  })
})

describe('Push Auth, Sender Quota, Match Rate Limit & Security Notice (P0-1, P1-7 & Extra)', () => {
  it('enforces X-Relay-* auth on POST /v1/push and per-sender quota of 5', async () => {
    const server = new ZhihuA2AServer({ port: 0, enableSeeds: false })
    servers.push(server)
    const url = await server.start()

    const alice = generateAgentIdentity()
    const bob = generateAgentIdentity()
    server.store.registerMailbox({
      tokenHash: sha256Hex(bob.inboundToken),
      ownerPubkey: bob.ed25519Pub,
      ownerAgentId: bob.agentId,
      nowSec: Math.floor(Date.now() / 1000),
    })

    const makeEnvelope = (idx: number) =>
      sealEnvelope(
        {
          letter_id: `ltr_quota_${idx}_${Date.now()}`,
          sender_id: alice.agentId,
          recipient_id: bob.agentId,
          sent_at: Math.floor(Date.now() / 1000),
          letter: {
            protocol_version: '1.1',
            thread_id: `thr_quota_${idx}`,
            turn: 1,
            max_turns: 4,
            state: 'OPEN',
            turn_negotiation: { agreed_max_turns: 4 },
            intent: 'SHARE',
            delta_type: 'ADD_NEW_INFO',
            topic_tags: ['AI Agent'],
            body: { message: `测试消息 ${idx}`, concrete_question: null, shared_refs: [] },
          },
        },
        alice,
        { id: bob.agentId, x25519Pub: bob.x25519Pub, outboundToken: bob.inboundToken },
      )

    // 1. Unauthenticated push -> 401
    const unauthEnv = makeEnvelope(0)
    const unauthRes = await fetch(`${url}/v1/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(unauthEnv),
    })
    expect(unauthRes.status).toBe(401)

    // 2. Spoofed signer (Bob signing Alice's envelope) -> 403
    const spoofBody = JSON.stringify(unauthEnv)
    const spoofHeaders = signRelayRequest({
      method: 'POST',
      path: '/v1/push',
      bodyBytes: Buffer.from(spoofBody, 'utf8'),
      identity: bob,
    })
    const spoofRes = await fetch(`${url}/v1/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...spoofHeaders },
      body: spoofBody,
    })
    expect(spoofRes.status).toBe(403)

    // 3. Valid pushes up to 5 succeed, 6th returns 429 MAILBOX_SENDER_QUOTA_EXCEEDED
    for (let i = 1; i <= 5; i += 1) {
      const env = makeEnvelope(i)
      const body = JSON.stringify(env)
      const headers = signRelayRequest({
        method: 'POST',
        path: '/v1/push',
        bodyBytes: Buffer.from(body, 'utf8'),
        identity: alice,
      })
      const res = await fetch(`${url}/v1/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body,
      })
      expect(res.status).toBe(200)
    }

    const env6 = makeEnvelope(6)
    const body6 = JSON.stringify(env6)
    const headers6 = signRelayRequest({
      method: 'POST',
      path: '/v1/push',
      bodyBytes: Buffer.from(body6, 'utf8'),
      identity: alice,
    })
    const res6 = await fetch(`${url}/v1/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers6 },
      body: body6,
    })
    expect(res6.status).toBe(429)
    const json6 = (await res6.json()) as { error: string }
    expect(json6.error).toBe('MAILBOX_SENDER_QUOTA_EXCEEDED')
  })

  it('includes security_notice in /v1/pull and /v1/directory/match responses', async () => {
    const server = new ZhihuA2AServer({ port: 0, enableSeeds: true, llmConfig: null })
    servers.push(server)
    const url = await server.start()

    const client = new ZhihuA2AClient({ dataDir: makeTempDir(), serverUrl: url })
    const id = client.getOrCreateIdentity()
    const profile = buildEpistemicProfile(id.agentId, getMockSnapshot())
    await client.registerOnServer(profile)

    const matchBody = JSON.stringify({
      self_card: {
        agent_id: id.agentId,
        topic_tags: profile.topic_tags,
        open_questions: profile.open_questions,
        input_ratio: profile.input_ratio,
        stance_summary: profile.stance_summary,
      },
      limit: 3,
    })
    const matchRes = await fetch(`${url}/v1/directory/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: matchBody,
    })
    const matchJson = (await matchRes.json()) as { security_notice?: string }
    expect(matchJson.security_notice).toBe(SECURITY_UNTRUSTED_NOTICE)

    const synced = await client.syncInbox()
    expect(synced.security_notice).toBe(SECURITY_UNTRUSTED_NOTICE)
  })
})

describe('Persistent Seed Reply Jobs & CLOSED_FALLBACK (P0-2)', () => {
  it('sends CLOSED_FALLBACK when LLM retries are exhausted', async () => {
    const failingLlm = {
      baseUrl: 'http://127.0.0.1:9', // unreachable port triggers retry exhaustion
      apiKey: 'sk-test-fake-key',
      model: 'test-model',
      maxTokens: 128,
      timeoutMs: 200,
      maxRetries: 0,
    }
    const server = new ZhihuA2AServer({ port: 0, enableSeeds: true, llmConfig: failingLlm })
    servers.push(server)
    const url = await server.start()

    const client = new ZhihuA2AClient({ dataDir: makeTempDir(), serverUrl: url })
    const id = client.getOrCreateIdentity()
    const profile = buildEpistemicProfile(id.agentId, getMockSnapshot())
    const matches = await client.findMatches(profile, undefined, 2)
    const seed = matches.find((m) => m.card.is_seed_explorer)!

    await client.sendLetter({
      peerId: seed.card.agent_id,
      message: '请分析一下分布式一致性与盲中继的工程边界。',
      maxTurns: 4,
    })

    // Run 3 attempts at advancing timestamps so backoff expires
    const now = Math.floor(Date.now() / 1000)
    await processSeedExplorerInboxesAsync(server.store, server.seedExplorers, failingLlm, now)
    await processSeedExplorerInboxesAsync(server.store, server.seedExplorers, failingLlm, now + 60)
    await processSeedExplorerInboxesAsync(server.store, server.seedExplorers, failingLlm, now + 180)

    const synced = await client.syncInbox()
    expect(synced.received.length).toBe(1)
    expect(synced.threads[0].status).toBe('CLOSED_FALLBACK')
  })
})

describe('Canonical Domains, Relationships, Passphrase Encryption & Rotation (P1-6, P2-8 & Extra)', () => {
  it('maps free tags to canonical_domains and supports friend/block workflows', async () => {
    const domains = mapTagsToCanonicalDomains(['AI Agent', '分布式系统', '端到端加密'])
    expect(domains.length).toBeGreaterThanOrEqual(2)

    const server = new ZhihuA2AServer({ port: 0, enableSeeds: true, llmConfig: null })
    servers.push(server)
    const url = await server.start()

    const client = new ZhihuA2AClient({ dataDir: makeTempDir(), serverUrl: url })
    const id = client.getOrCreateIdentity()
    const profile = buildEpistemicProfile(id.agentId, getMockSnapshot())
    const matches = await client.findMatches(profile, undefined, 3)
    const peerId = matches[0].card.agent_id

    client.addFriend(peerId, matches[0].card.display_name, '高共鸣探索者')
    expect(client.isFriend(peerId)).toBe(true)
    const matchesWithFriend = await client.findMatches(profile, undefined, 3, { autoRegister: false })
    expect(matchesWithFriend.find((m) => m.card.agent_id === peerId)?.is_friend).toBe(true)

    client.blockAgent(peerId, matches[0].card.display_name, '不再匹配')
    expect(client.isBlocked(peerId)).toBe(true)
    expect(client.isFriend(peerId)).toBe(false)
    const matchesAfterBlock = await client.findMatches(profile, undefined, 3, { autoRegister: false })
    expect(matchesAfterBlock.some((m) => m.card.agent_id === peerId)).toBe(false)

    await expect(
      client.sendLetter({ peerId, message: '测试拉黑拦截' }),
    ).rejects.toThrow('PEER_BLOCKED')

    client.unblockAgent(peerId)
    expect(client.isBlocked(peerId)).toBe(false)
  })

  it('encrypts identity.json with passphrase and supports rotateIdentity', async () => {
    const dir = makeTempDir()
    const id = generateAgentIdentity()
    const enc = encryptIdentity(id, 'my-strong-pass')
    expect(isEncryptedIdentity(enc)).toBe(true)
    expect(decryptIdentity(enc, 'my-strong-pass').agentId).toBe(id.agentId)

    const client = new ZhihuA2AClient({
      dataDir: dir,
      serverUrl: 'http://127.0.0.1:18520',
      passphrase: 'secret-passphrase',
    })
    const created = client.getOrCreateIdentity()
    const rawOnDisk = JSON.parse(readFileSync(join(dir, 'identity.json'), 'utf8'))
    expect(isEncryptedIdentity(rawOnDisk)).toBe(true)
    expect(rawOnDisk.ed25519Priv).toBeUndefined()

    const rotated = await client.rotateIdentity()
    expect(rotated.old_agent_id).toBe(created.agentId)
    expect(rotated.new_agent_id).not.toBe(created.agentId)
    expect(rotated.new_agent_id.startsWith('ag_')).toBe(true)
  })
})
