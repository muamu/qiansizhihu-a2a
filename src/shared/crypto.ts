/**
 * Cryptographic primitives for Zhihu Epistemic A2A.
 *
 * - Ed25519 signing + X25519/XSalsa20-Poly1305 authenticated encryption (`tweetnacl`)
 * - BLAKE2b-128 `ag_` agent_id derivation (`@noble/hashes/blake2.js`)
 * - 1024-byte bucket padding + Encrypt-then-Sign canonical envelope
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto'
import nacl from 'tweetnacl'
import { blake2b } from '@noble/hashes/blake2.js'
import {
  BUCKET_PADDING_BYTES,
  CLOCK_SKEW_TOLERANCE_SECONDS,
  ENVELOPE_TTL_SECONDS,
  InnerPlaintextFrameSchema,
  MAX_INNER_PLAINTEXT_BYTES,
} from './protocol.js'
import type {
  CipherEnvelope,
  InnerPlaintextFrame,
  PeerContact,
} from './types.js'

export interface AgentIdentity {
  identityKid: string
  agentId: string
  ed25519Pub: string
  ed25519Priv: string
  x25519Pub: string
  x25519Priv: string
  inboundToken: string
  createdAt: number
}

export class EnvelopeSecurityError extends Error {
  readonly code:
    | 'CONTACT_INACTIVE'
    | 'SENDER_MISMATCH'
    | 'SIGNATURE_INVALID'
    | 'TIMESTAMP_OUT_OF_WINDOW'
    | 'DECRYPT_FAILED'
    | 'PADDING_INVALID'
    | 'METADATA_MISMATCH'

  constructor(code: EnvelopeSecurityError['code'], message: string) {
    super(message)
    this.name = 'EnvelopeSecurityError'
    this.code = code
  }
}

export function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url')
}

export function fromBase64Url(encoded: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new Error('Invalid base64url string')
  }
  return new Uint8Array(Buffer.from(encoded, 'base64url'))
}

export function sha256Hex(input: string | Uint8Array): string {
  return createHash('sha256').update(input).digest('hex')
}

export function generateRandomToken(byteLength = 32): string {
  return toBase64Url(randomBytes(byteLength))
}

export function deriveAgentId(ed25519PubBytes: Uint8Array): string {
  if (ed25519PubBytes.length !== nacl.sign.publicKeyLength) {
    throw new Error(`Invalid Ed25519 public key length: ${ed25519PubBytes.length}`)
  }
  const hash = blake2b(ed25519PubBytes, { dkLen: 16 })
  return `ag_${toBase64Url(hash)}`
}

export function validateCardKeys(
  agentId: string,
  ed25519PubB64: string,
  x25519PubB64: string,
): boolean {
  try {
    const edPub = fromBase64Url(ed25519PubB64)
    const xPub = fromBase64Url(x25519PubB64)
    if (edPub.length !== nacl.sign.publicKeyLength) return false
    if (xPub.length !== nacl.box.publicKeyLength) return false
    return deriveAgentId(edPub) === agentId
  } catch {
    return false
  }
}

export function generateAgentIdentity(nowSec = Math.floor(Date.now() / 1000)): AgentIdentity {
  const signKp = nacl.sign.keyPair()
  const boxKp = nacl.box.keyPair()
  const agentId = deriveAgentId(signKp.publicKey)
  const identityKid = `kid_${sha256Hex(signKp.publicKey).slice(0, 16)}`
  return {
    identityKid,
    agentId,
    ed25519Pub: toBase64Url(signKp.publicKey),
    ed25519Priv: toBase64Url(signKp.secretKey),
    x25519Pub: toBase64Url(boxKp.publicKey),
    x25519Priv: toBase64Url(boxKp.secretKey),
    inboundToken: generateRandomToken(32),
    createdAt: nowSec,
  }
}

export function bucketPad(plaintext: Uint8Array): Uint8Array {
  const len = plaintext.length
  if (len === 0 || len > MAX_INNER_PLAINTEXT_BYTES) {
    throw new Error(`Inner payload length out of range: ${len}`)
  }
  const targetLen = Math.max(
    BUCKET_PADDING_BYTES,
    Math.ceil((4 + len) / BUCKET_PADDING_BYTES) * BUCKET_PADDING_BYTES,
  )
  const frame = Buffer.allocUnsafe(targetLen)
  frame.writeUInt32BE(len, 0)
  Buffer.from(plaintext).copy(frame, 4)
  if (targetLen > 4 + len) {
    randomBytes(targetLen - 4 - len).copy(frame, 4 + len)
  }
  return new Uint8Array(frame)
}

export function bucketUnpad(frameBytes: Uint8Array): Uint8Array {
  if (frameBytes.length < 5 || frameBytes.length % BUCKET_PADDING_BYTES !== 0) {
    throw new EnvelopeSecurityError('PADDING_INVALID', 'Invalid bucket-padded frame size')
  }
  const buf = Buffer.from(frameBytes)
  const len = buf.readUInt32BE(0)
  if (len <= 0 || len > frameBytes.length - 4) {
    throw new EnvelopeSecurityError('PADDING_INVALID', `Invalid inner frame length prefix: ${len}`)
  }
  return new Uint8Array(buf.subarray(4, 4 + len))
}

export function buildEnvelopeSigningString(params: {
  letterId: string
  senderId: string
  recipientTokenHash: string
  sentAt: number
  nonceB64: string
  ciphertextB64: string
}): string {
  return [
    'zhihu-a2a-envelope-v1',
    params.letterId,
    params.senderId,
    params.recipientTokenHash,
    String(params.sentAt),
    params.nonceB64,
    params.ciphertextB64,
  ].join('\n')
}

export function sealEnvelope(
  inner: InnerPlaintextFrame,
  senderIdentity: Pick<AgentIdentity, 'agentId' | 'ed25519Priv' | 'x25519Priv'>,
  recipient: Pick<PeerContact, 'id' | 'x25519Pub' | 'outboundToken'>,
): CipherEnvelope {
  if (inner.sender_id !== senderIdentity.agentId) {
    throw new Error('Inner sender_id must match sender identity agentId')
  }
  if (inner.recipient_id !== recipient.id) {
    throw new Error('Inner recipient_id must match recipient contact id')
  }
  const plaintext = new TextEncoder().encode(JSON.stringify(inner))
  const paddedFrame = bucketPad(plaintext)
  const nonce = new Uint8Array(randomBytes(nacl.box.nonceLength))
  const recipientXPub = fromBase64Url(recipient.x25519Pub)
  const senderXPriv = fromBase64Url(senderIdentity.x25519Priv)
  const senderEdPriv = fromBase64Url(senderIdentity.ed25519Priv)

  const ciphertext = nacl.box(paddedFrame, nonce, recipientXPub, senderXPriv)
  const nonceB64 = toBase64Url(nonce)
  const ciphertextB64 = toBase64Url(ciphertext)
  const recipientTokenHash = sha256Hex(recipient.outboundToken)

  const signingString = buildEnvelopeSigningString({
    letterId: inner.letter_id,
    senderId: inner.sender_id,
    recipientTokenHash,
    sentAt: inner.sent_at,
    nonceB64,
    ciphertextB64,
  })
  const sig = nacl.sign.detached(Buffer.from(signingString, 'utf8'), senderEdPriv)

  return {
    letterId: inner.letter_id,
    senderId: inner.sender_id,
    recipientToken: recipient.outboundToken,
    nonce: nonceB64,
    ciphertext: ciphertextB64,
    signature: toBase64Url(sig),
    sentAt: inner.sent_at,
  }
}

export interface OpenEnvelopeOptions {
  envelope: {
    letterId: string
    senderId: string
    nonce: string
    ciphertext: string
    signature: string
    sentAt: number
  }
  contact: Pick<PeerContact, 'id' | 'status' | 'ed25519Pub' | 'x25519Pub' | 'inboundToken'>
  selfIdentity: Pick<AgentIdentity, 'agentId' | 'x25519Priv'>
  nowSec?: number
}

export function openEnvelope(opts: OpenEnvelopeOptions): InnerPlaintextFrame {
  const { envelope, contact, selfIdentity } = opts
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000)

  if (contact.status !== 'ACTIVE') {
    throw new EnvelopeSecurityError('CONTACT_INACTIVE', `Contact ${contact.id} is ${contact.status}`)
  }
  if (envelope.senderId !== contact.id) {
    throw new EnvelopeSecurityError('SENDER_MISMATCH', 'Envelope senderId does not match bound contact')
  }

  const expectedTokenHash = sha256Hex(contact.inboundToken)
  const signingString = buildEnvelopeSigningString({
    letterId: envelope.letterId,
    senderId: envelope.senderId,
    recipientTokenHash: expectedTokenHash,
    sentAt: envelope.sentAt,
    nonceB64: envelope.nonce,
    ciphertextB64: envelope.ciphertext,
  })

  let sigBytes: Uint8Array
  let contactEdPub: Uint8Array
  let nonceBytes: Uint8Array
  let ciphertextBytes: Uint8Array
  try {
    sigBytes = fromBase64Url(envelope.signature)
    contactEdPub = fromBase64Url(contact.ed25519Pub)
    nonceBytes = fromBase64Url(envelope.nonce)
    ciphertextBytes = fromBase64Url(envelope.ciphertext)
  } catch (err) {
    throw new EnvelopeSecurityError('SIGNATURE_INVALID', `Malformed cryptographic field: ${(err as Error).message}`)
  }

  if (
    sigBytes.length !== nacl.sign.signatureLength ||
    contactEdPub.length !== nacl.sign.publicKeyLength ||
    !nacl.sign.detached.verify(Buffer.from(signingString, 'utf8'), sigBytes, contactEdPub)
  ) {
    throw new EnvelopeSecurityError('SIGNATURE_INVALID', 'Ed25519 signature verification failed')
  }

  const maxSkew = ENVELOPE_TTL_SECONDS + CLOCK_SKEW_TOLERANCE_SECONDS
  if (Math.abs(nowSec - envelope.sentAt) > maxSkew) {
    throw new EnvelopeSecurityError('TIMESTAMP_OUT_OF_WINDOW', `sentAt ${envelope.sentAt} outside allowed window`)
  }

  if (nonceBytes.length !== nacl.box.nonceLength) {
    throw new EnvelopeSecurityError('DECRYPT_FAILED', 'Invalid nonce length')
  }
  const decrypted = nacl.box.open(
    ciphertextBytes,
    nonceBytes,
    fromBase64Url(contact.x25519Pub),
    fromBase64Url(selfIdentity.x25519Priv),
  )
  if (!decrypted) {
    throw new EnvelopeSecurityError('DECRYPT_FAILED', 'Authenticated decryption failed')
  }

  const unpadded = bucketUnpad(decrypted)
  let parsed: InnerPlaintextFrame
  try {
    const rawJson = JSON.parse(Buffer.from(unpadded).toString('utf8'))
    parsed = InnerPlaintextFrameSchema.parse(rawJson)
  } catch (err) {
    throw new EnvelopeSecurityError('PADDING_INVALID', `Invalid inner payload JSON: ${(err as Error).message}`)
  }

  if (
    parsed.letter_id !== envelope.letterId ||
    parsed.sender_id !== contact.id ||
    parsed.recipient_id !== selfIdentity.agentId ||
    parsed.sent_at !== envelope.sentAt
  ) {
    throw new EnvelopeSecurityError('METADATA_MISMATCH', 'Inner frame metadata disagrees with outer envelope')
  }

  return parsed
}

export interface EncryptedIdentityEnvelope {
  v: 1
  encrypted: true
  kdf: 'scrypt'
  cipher: 'aes-256-gcm'
  salt: string
  iv: string
  tag: string
  ciphertext: string
}

export function isEncryptedIdentity(raw: unknown): raw is EncryptedIdentityEnvelope {
  if (!raw || typeof raw !== 'object') return false
  const r = raw as Record<string, unknown>
  return r.encrypted === true && r.kdf === 'scrypt' && r.cipher === 'aes-256-gcm'
}

export function encryptIdentity(identity: AgentIdentity, passphrase: string): EncryptedIdentityEnvelope {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters')
  }
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = scryptSync(passphrase, salt, 32)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const plaintext = Buffer.from(JSON.stringify(identity), 'utf8')
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()])
  const tag = cipher.getAuthTag()
  return {
    v: 1,
    encrypted: true,
    kdf: 'scrypt',
    cipher: 'aes-256-gcm',
    salt: toBase64Url(salt),
    iv: toBase64Url(iv),
    tag: toBase64Url(tag),
    ciphertext: toBase64Url(encrypted),
  }
}

export function decryptIdentity(envelope: EncryptedIdentityEnvelope, passphrase: string): AgentIdentity {
  if (!passphrase) {
    throw new Error('IDENTITY_PASSPHRASE_REQUIRED: identity.json is encrypted; provide passphrase via ZHIHU_A2A_PASSPHRASE or --passphrase')
  }
  const salt = fromBase64Url(envelope.salt)
  const iv = fromBase64Url(envelope.iv)
  const tag = fromBase64Url(envelope.tag)
  const ciphertext = fromBase64Url(envelope.ciphertext)
  const key = scryptSync(passphrase, salt, 32)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  return JSON.parse(decrypted.toString('utf8')) as AgentIdentity
}

export function buildRelayRequestSigningString(params: {
  method: string
  path: string
  timestamp: number
  bodyBytes: Uint8Array
}): string {
  return [
    'zhihu-a2a-relay-v1',
    params.method.toUpperCase(),
    params.path,
    String(params.timestamp),
    sha256Hex(params.bodyBytes),
  ].join('\n')
}

export function signRelayRequest(params: {
  method: string
  path: string
  bodyBytes: Uint8Array
  identity: Pick<AgentIdentity, 'ed25519Pub' | 'ed25519Priv'>
  timestamp?: number
}): {
  'X-Relay-Timestamp': string
  'X-Relay-PubKey': string
  'X-Relay-Signature': string
} {
  const ts = params.timestamp ?? Math.floor(Date.now() / 1000)
  const signingString = buildRelayRequestSigningString({
    method: params.method,
    path: params.path,
    timestamp: ts,
    bodyBytes: params.bodyBytes,
  })
  const sig = nacl.sign.detached(
    Buffer.from(signingString, 'utf8'),
    fromBase64Url(params.identity.ed25519Priv),
  )
  return {
    'X-Relay-Timestamp': String(ts),
    'X-Relay-PubKey': params.identity.ed25519Pub,
    'X-Relay-Signature': toBase64Url(sig),
  }
}

export function verifyRelayRequest(params: {
  method: string
  path: string
  bodyBytes: Uint8Array
  timestampHeader: string | undefined
  pubKeyHeader: string | undefined
  signatureHeader: string | undefined
  nowSec?: number
  maxSkewSec?: number
}): { ok: true; pubKeyB64: string; agentId: string } | { ok: false; reason: string } {
  const { timestampHeader, pubKeyHeader, signatureHeader } = params
  if (!timestampHeader || !pubKeyHeader || !signatureHeader) {
    return { ok: false, reason: 'Missing relay auth headers' }
  }
  const ts = Number(timestampHeader)
  if (!Number.isInteger(ts) || ts <= 0) {
    return { ok: false, reason: 'Invalid relay timestamp' }
  }
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000)
  const maxSkew = params.maxSkewSec ?? 300
  if (Math.abs(nowSec - ts) > maxSkew) {
    return { ok: false, reason: 'Relay request timestamp expired' }
  }
  let pubBytes: Uint8Array
  let sigBytes: Uint8Array
  try {
    pubBytes = fromBase64Url(pubKeyHeader)
    sigBytes = fromBase64Url(signatureHeader)
  } catch {
    return { ok: false, reason: 'Invalid base64url relay auth header' }
  }
  if (
    pubBytes.length !== nacl.sign.publicKeyLength ||
    sigBytes.length !== nacl.sign.signatureLength
  ) {
    return { ok: false, reason: 'Invalid Ed25519 key or signature length' }
  }
  const signingString = buildRelayRequestSigningString({
    method: params.method,
    path: params.path,
    timestamp: ts,
    bodyBytes: params.bodyBytes,
  })
  const verified = nacl.sign.detached.verify(
    Buffer.from(signingString, 'utf8'),
    sigBytes,
    pubBytes,
  )
  if (!verified) {
    return { ok: false, reason: 'Relay signature verification failed' }
  }
  return {
    ok: true,
    pubKeyB64: pubKeyHeader,
    agentId: deriveAgentId(pubBytes),
  }
}
