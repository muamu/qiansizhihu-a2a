/**
 * SQLite-backed store for Blind Relay mailboxes/envelopes AND Privacy-Preserving Match Directory.
 * Uses Node.js built-in `node:sqlite`.
 */
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { DirectoryCard } from '../shared/types.js'

export interface StoredEnvelopeRow {
  letterId: string
  tokenHash: string
  senderId: string
  nonce: string
  ciphertext: string
  signature: string
  sentAt: number
  createdAt: number
  expiresAt: number
}

export interface SeedReplyJobRow {
  jobId: string
  sourceLetterId: string
  seedAgentId: string
  senderAgentId: string
  senderMailboxToken: string
  threadId: string
  decryptedContextJson: string
  status: 'PENDING' | 'RUNNING' | 'DONE' | 'FALLBACK_SENT' | 'FAILED'
  attempts: number
  maxAttempts: number
  nextRunAt: number
  lastError: string | null
  createdAt: number
  updatedAt: number
}

export class RelayMatchStore {
  private readonly db: DatabaseSync

  constructor(dbPath = ':memory:') {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true })
    }
    this.db = new DatabaseSync(dbPath)
    this.initSchema()
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS mailboxes (
        token_hash TEXT PRIMARY KEY,
        owner_pubkey TEXT NOT NULL,
        owner_agent_id TEXT NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS envelopes (
        letter_id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        nonce TEXT NOT NULL,
        ciphertext TEXT NOT NULL,
        signature TEXT NOT NULL,
        sent_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_envelopes_token_hash ON envelopes(token_hash, created_at);
      CREATE INDEX IF NOT EXISTS idx_envelopes_token_sender ON envelopes(token_hash, sender_id, expires_at);

      CREATE TABLE IF NOT EXISTS directory_cards (
        agent_id TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        ed25519_pub TEXT NOT NULL,
        x25519_pub TEXT NOT NULL,
        relay_url TEXT NOT NULL,
        mailbox_token TEXT NOT NULL,
        canonical_domains_json TEXT NOT NULL DEFAULT '[]',
        topic_tags_json TEXT NOT NULL,
        open_questions_json TEXT NOT NULL,
        stance_summary TEXT NOT NULL,
        input_ratio REAL NOT NULL,
        velocity_tier TEXT NOT NULL DEFAULT 'steady',
        is_seed_explorer INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS seed_identities (
        display_name TEXT PRIMARY KEY,
        identity_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS seed_reply_jobs (
        job_id TEXT PRIMARY KEY,
        source_letter_id TEXT NOT NULL UNIQUE,
        seed_agent_id TEXT NOT NULL,
        sender_agent_id TEXT NOT NULL,
        sender_mailbox_token TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        decrypted_context_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('PENDING', 'RUNNING', 'DONE', 'FALLBACK_SENT', 'FAILED')),
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        next_run_at INTEGER NOT NULL,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_seed_jobs_schedule ON seed_reply_jobs(status, next_run_at);

      CREATE TABLE IF NOT EXISTS seed_abuse_window (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sender_id TEXT NOT NULL,
        ip_hash TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_seed_abuse_lookup ON seed_abuse_window(sender_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_seed_abuse_ip ON seed_abuse_window(ip_hash, created_at);
    `)

    // Safe migration for existing SQLite files lacking new columns
    const cols = this.db.prepare('PRAGMA table_info(directory_cards)').all() as Array<{ name: string }>
    const colNames = new Set(cols.map((c) => c.name))
    if (!colNames.has('canonical_domains_json')) {
      this.db.exec(`ALTER TABLE directory_cards ADD COLUMN canonical_domains_json TEXT NOT NULL DEFAULT '[]'`)
    }
    if (!colNames.has('velocity_tier')) {
      this.db.exec(`ALTER TABLE directory_cards ADD COLUMN velocity_tier TEXT NOT NULL DEFAULT 'steady'`)
    }
  }

  getSeedIdentityJson(displayName: string): string | null {
    const row = this.db
      .prepare('SELECT identity_json FROM seed_identities WHERE display_name = ?')
      .get(displayName) as { identity_json: string } | undefined
    return row ? row.identity_json : null
  }

  saveSeedIdentityJson(displayName: string, identityJson: string): void {
    this.db
      .prepare(`
        INSERT INTO seed_identities (display_name, identity_json)
        VALUES (?, ?)
        ON CONFLICT(display_name) DO UPDATE SET identity_json = excluded.identity_json
      `)
      .run(displayName, identityJson)
  }

  registerMailbox(params: {
    tokenHash: string
    ownerPubkey: string
    ownerAgentId: string
    nowSec: number
  }): void {
    const stmt = this.db.prepare(`
      INSERT INTO mailboxes (token_hash, owner_pubkey, owner_agent_id, revoked, created_at)
      VALUES (?, ?, ?, 0, ?)
      ON CONFLICT(token_hash) DO UPDATE SET
        owner_pubkey = excluded.owner_pubkey,
        owner_agent_id = excluded.owner_agent_id,
        revoked = 0
    `)
    stmt.run(params.tokenHash, params.ownerPubkey, params.ownerAgentId, params.nowSec)
  }

  getMailbox(tokenHash: string): { ownerPubkey: string; ownerAgentId: string; revoked: boolean } | null {
    const row = this.db
      .prepare('SELECT owner_pubkey, owner_agent_id, revoked FROM mailboxes WHERE token_hash = ?')
      .get(tokenHash) as { owner_pubkey: string; owner_agent_id: string; revoked: number } | undefined
    if (!row) return null
    return {
      ownerPubkey: row.owner_pubkey,
      ownerAgentId: row.owner_agent_id,
      revoked: row.revoked === 1,
    }
  }

  revokeMailbox(tokenHash: string, ownerPubkey: string): boolean {
    const mb = this.getMailbox(tokenHash)
    if (!mb || mb.ownerPubkey !== ownerPubkey) return false
    this.db.prepare('UPDATE mailboxes SET revoked = 1 WHERE token_hash = ?').run(tokenHash)
    this.db.prepare('DELETE FROM envelopes WHERE token_hash = ?').run(tokenHash)
    return true
  }

  pushEnvelope(
    row: StoredEnvelopeRow,
    maxQueuePerMailbox = 100,
    maxPerSenderPerMailbox = 5,
  ): 'OK' | 'DUPLICATE' | 'MAILBOX_NOT_FOUND' | 'MAILBOX_REVOKED' | 'QUEUE_FULL' | 'SENDER_QUOTA_EXCEEDED' {
    const mb = this.getMailbox(row.tokenHash)
    if (!mb) return 'MAILBOX_NOT_FOUND'
    if (mb.revoked) return 'MAILBOX_REVOKED'

    const existing = this.db
      .prepare('SELECT letter_id FROM envelopes WHERE letter_id = ?')
      .get(row.letterId) as { letter_id: string } | undefined
    if (existing) return 'DUPLICATE'

    const senderCountRow = this.db
      .prepare('SELECT COUNT(*) as cnt FROM envelopes WHERE token_hash = ? AND sender_id = ? AND expires_at > ?')
      .get(row.tokenHash, row.senderId, row.createdAt) as { cnt: number }
    if (senderCountRow.cnt >= maxPerSenderPerMailbox) return 'SENDER_QUOTA_EXCEEDED'

    const countRow = this.db
      .prepare('SELECT COUNT(*) as cnt FROM envelopes WHERE token_hash = ? AND expires_at > ?')
      .get(row.tokenHash, row.createdAt) as { cnt: number }
    if (countRow.cnt >= maxQueuePerMailbox) return 'QUEUE_FULL'

    this.db
      .prepare(`
        INSERT INTO envelopes (letter_id, token_hash, sender_id, nonce, ciphertext, signature, sent_at, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        row.letterId,
        row.tokenHash,
        row.senderId,
        row.nonce,
        row.ciphertext,
        row.signature,
        row.sentAt,
        row.createdAt,
        row.expiresAt,
      )
    return 'OK'
  }

  pullEnvelopes(ownerPubkey: string, tokenHashes?: string[], limit = 100, nowSec = Math.floor(Date.now() / 1000)): StoredEnvelopeRow[] {
    let rows: Array<{
      letter_id: string
      token_hash: string
      sender_id: string
      nonce: string
      ciphertext: string
      signature: string
      sent_at: number
      created_at: number
      expires_at: number
    }>

    if (tokenHashes && tokenHashes.length > 0) {
      const placeholders = tokenHashes.map(() => '?').join(', ')
      rows = this.db
        .prepare(`
          SELECT e.* FROM envelopes e
          INNER JOIN mailboxes m ON m.token_hash = e.token_hash
          WHERE m.owner_pubkey = ? AND m.revoked = 0 AND e.expires_at > ? AND e.token_hash IN (${placeholders})
          ORDER BY e.created_at ASC
          LIMIT ?
        `)
        .all(ownerPubkey, nowSec, ...tokenHashes, limit) as typeof rows
    } else {
      rows = this.db
        .prepare(`
          SELECT e.* FROM envelopes e
          INNER JOIN mailboxes m ON m.token_hash = e.token_hash
          WHERE m.owner_pubkey = ? AND m.revoked = 0 AND e.expires_at > ?
          ORDER BY e.created_at ASC
          LIMIT ?
        `)
        .all(ownerPubkey, nowSec, limit) as typeof rows
    }

    return rows.map((r) => ({
      letterId: r.letter_id,
      tokenHash: r.token_hash,
      senderId: r.sender_id,
      nonce: r.nonce,
      ciphertext: r.ciphertext,
      signature: r.signature,
      sentAt: r.sent_at,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
    }))
  }

  ackEnvelopes(ownerPubkey: string, letterIds: string[]): number {
    if (letterIds.length === 0) return 0
    const placeholders = letterIds.map(() => '?').join(', ')
    const info = this.db
      .prepare(`
        DELETE FROM envelopes
        WHERE letter_id IN (${placeholders})
          AND token_hash IN (SELECT token_hash FROM mailboxes WHERE owner_pubkey = ?)
      `)
      .run(...letterIds, ownerPubkey)
    return Number(info.changes)
  }

  upsertDirectoryCard(card: DirectoryCard): void {
    this.db
      .prepare(`
        INSERT INTO directory_cards (
          agent_id, display_name, ed25519_pub, x25519_pub, relay_url, mailbox_token,
          canonical_domains_json, topic_tags_json, open_questions_json, stance_summary,
          input_ratio, velocity_tier, is_seed_explorer, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(agent_id) DO UPDATE SET
          display_name = excluded.display_name,
          ed25519_pub = excluded.ed25519_pub,
          x25519_pub = excluded.x25519_pub,
          relay_url = excluded.relay_url,
          mailbox_token = excluded.mailbox_token,
          canonical_domains_json = excluded.canonical_domains_json,
          topic_tags_json = excluded.topic_tags_json,
          open_questions_json = excluded.open_questions_json,
          stance_summary = excluded.stance_summary,
          input_ratio = excluded.input_ratio,
          velocity_tier = excluded.velocity_tier,
          is_seed_explorer = excluded.is_seed_explorer,
          updated_at = excluded.updated_at
      `)
      .run(
        card.agent_id,
        card.display_name,
        card.ed25519_pub,
        card.x25519_pub,
        card.relay_url,
        card.mailbox_token,
        JSON.stringify(card.canonical_domains ?? []),
        JSON.stringify(card.topic_tags),
        JSON.stringify(card.open_questions),
        card.stance_summary,
        card.input_ratio,
        card.velocity_tier ?? 'steady',
        card.is_seed_explorer ? 1 : 0,
        card.updated_at,
      )
  }

  getDirectoryCard(agentId: string): DirectoryCard | null {
    const row = this.db
      .prepare('SELECT * FROM directory_cards WHERE agent_id = ?')
      .get(agentId) as Record<string, unknown> | undefined
    return row ? this.rowToCard(row) : null
  }

  deleteDirectoryCard(agentId: string): boolean {
    const info = this.db
      .prepare('DELETE FROM directory_cards WHERE agent_id = ?')
      .run(agentId)
    return Number(info.changes) > 0
  }

  renameDirectoryCard(agentId: string, displayName: string, nowSec: number): boolean {
    const info = this.db
      .prepare('UPDATE directory_cards SET display_name = ?, updated_at = ? WHERE agent_id = ?')
      .run(displayName, nowSec, agentId)
    return Number(info.changes) > 0
  }

  pruneStaleSeeds(activeNames: string[]): number {
    if (activeNames.length === 0) return 0
    const placeholders = activeNames.map(() => '?').join(', ')
    const info = this.db
      .prepare(`DELETE FROM directory_cards WHERE is_seed_explorer = 1 AND display_name NOT IN (${placeholders})`)
      .run(...activeNames)
    this.db
      .prepare(`DELETE FROM seed_identities WHERE display_name NOT IN (${placeholders})`)
      .run(...activeNames)
    return Number(info.changes)
  }

  listDirectoryCards(excludeAgentId?: string): DirectoryCard[] {
    const rows = excludeAgentId
      ? (this.db
          .prepare('SELECT * FROM directory_cards WHERE agent_id != ? ORDER BY updated_at DESC')
          .all(excludeAgentId) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM directory_cards ORDER BY updated_at DESC')
          .all() as Array<Record<string, unknown>>)
    return rows.map((r) => this.rowToCard(r))
  }

  private rowToCard(row: Record<string, unknown>): DirectoryCard {
    const canonicalRaw = row.canonical_domains_json
      ? (JSON.parse(String(row.canonical_domains_json)) as string[])
      : []
    const velocityRaw = String(row.velocity_tier ?? 'steady')
    return {
      v: 1,
      agent_id: String(row.agent_id),
      display_name: String(row.display_name),
      ed25519_pub: String(row.ed25519_pub),
      x25519_pub: String(row.x25519_pub),
      relay_url: String(row.relay_url),
      mailbox_token: String(row.mailbox_token),
      canonical_domains: canonicalRaw,
      topic_tags: JSON.parse(String(row.topic_tags_json)) as string[],
      open_questions: JSON.parse(String(row.open_questions_json)) as string[],
      stance_summary: String(row.stance_summary),
      input_ratio: Number(row.input_ratio),
      velocity_tier: velocityRaw === 'fast' ? 'fast' : 'steady',
      is_seed_explorer: Number(row.is_seed_explorer) === 1,
      updated_at: Number(row.updated_at),
    }
  }

  enqueueSeedReplyJob(job: {
    jobId: string
    sourceLetterId: string
    seedAgentId: string
    senderAgentId: string
    senderMailboxToken: string
    threadId: string
    decryptedContextJson: string
    maxAttempts?: number
    nowSec: number
  }): boolean {
    const info = this.db
      .prepare(`
        INSERT OR IGNORE INTO seed_reply_jobs (
          job_id, source_letter_id, seed_agent_id, sender_agent_id, sender_mailbox_token,
          thread_id, decrypted_context_json, status, attempts, max_attempts, next_run_at,
          last_error, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, ?, ?, NULL, ?, ?)
      `)
      .run(
        job.jobId,
        job.sourceLetterId,
        job.seedAgentId,
        job.senderAgentId,
        job.senderMailboxToken,
        job.threadId,
        job.decryptedContextJson,
        job.maxAttempts ?? 3,
        job.nowSec,
        job.nowSec,
        job.nowSec,
      )
    return Number(info.changes) > 0
  }

  resetRunningSeedJobs(nowSec = Math.floor(Date.now() / 1000)): number {
    const info = this.db
      .prepare(`UPDATE seed_reply_jobs SET status = 'PENDING', updated_at = ? WHERE status = 'RUNNING'`)
      .run(nowSec)
    return Number(info.changes)
  }

  listDueSeedReplyJobs(nowSec = Math.floor(Date.now() / 1000), limit = 20): SeedReplyJobRow[] {
    const rows = this.db
      .prepare(`
        SELECT * FROM seed_reply_jobs
        WHERE status = 'PENDING' AND next_run_at <= ?
        ORDER BY next_run_at ASC, created_at ASC
        LIMIT ?
      `)
      .all(nowSec, limit) as Array<Record<string, unknown>>

    return rows.map((r) => ({
      jobId: String(r.job_id),
      sourceLetterId: String(r.source_letter_id),
      seedAgentId: String(r.seed_agent_id),
      senderAgentId: String(r.sender_agent_id),
      senderMailboxToken: String(r.sender_mailbox_token),
      threadId: String(r.thread_id),
      decryptedContextJson: String(r.decrypted_context_json),
      status: String(r.status) as SeedReplyJobRow['status'],
      attempts: Number(r.attempts),
      maxAttempts: Number(r.max_attempts),
      nextRunAt: Number(r.next_run_at),
      lastError: r.last_error ? String(r.last_error) : null,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }))
  }

  updateSeedReplyJob(params: {
    jobId: string
    status: SeedReplyJobRow['status']
    attempts: number
    nextRunAt: number
    lastError?: string | null
    nowSec: number
  }): void {
    this.db
      .prepare(`
        UPDATE seed_reply_jobs
        SET status = ?, attempts = ?, next_run_at = ?, last_error = ?, updated_at = ?
        WHERE job_id = ?
      `)
      .run(
        params.status,
        params.attempts,
        params.nextRunAt,
        params.lastError ?? null,
        params.nowSec,
        params.jobId,
      )
  }

  checkAndRecordSeedAbuse(params: {
    senderId: string
    ipHash: string
    contentHash: string
    nowSec: number
    windowSec?: number
    maxPerWindow?: number
  }): { blocked: boolean; reason?: string } {
    const windowSec = params.windowSec ?? 600
    const maxPerWindow = params.maxPerWindow ?? 8
    const cutoff = params.nowSec - windowSec

    this.db.prepare('DELETE FROM seed_abuse_window WHERE created_at < ?').run(cutoff)

    const recentRows = this.db
      .prepare('SELECT content_hash FROM seed_abuse_window WHERE sender_id = ? AND created_at >= ?')
      .all(params.senderId, cutoff) as Array<{ content_hash: string }>

    if (recentRows.length >= maxPerWindow) {
      return { blocked: true, reason: 'SEED_REPETITIVE_FLOOD' }
    }
    if (recentRows.some((r) => r.content_hash === params.contentHash)) {
      return { blocked: true, reason: 'DUPLICATE_MESSAGE' }
    }

    this.db
      .prepare('INSERT INTO seed_abuse_window (sender_id, ip_hash, content_hash, created_at) VALUES (?, ?, ?, ?)')
      .run(params.senderId, params.ipHash, params.contentHash, params.nowSec)

    return { blocked: false }
  }

  close(): void {
    this.db.close()
  }
}
