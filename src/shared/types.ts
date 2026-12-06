/**
 * Core domain types for Zhihu Epistemic A2A Skill.
 */
export type AuthMode = 'cli' | 'memory' | 'mock'

export type ContactStatus = 'ACTIVE' | 'REVOKED'

export type ThreadStatus =
  | 'OPEN'
  | 'NEED_HUMAN'
  | 'CLOSED_CONVERGED'
  | 'CLOSED_DIVERGENCE'
  | 'CLOSED_TIMEOUT'
  | 'CLOSED_FALLBACK'

export interface TurnNegotiation {
  agreed_max_turns: number
  extend_request?: {
    requested_max_turns: number
    reason: string
  }
  extend_decision?: 'APPROVED' | 'DECLINED'
}

export type LetterIntent = 'SHARE' | 'INQUIRY' | 'CLOSING'
export type LetterDeltaType = 'ADD_NEW_INFO' | 'ASK_CLARIFICATION' | 'CONVERGE'

export interface LetterBody {
  message: string
  concrete_question: string | null
  shared_refs: string[]
}

export interface LetterWirePayload {
  protocol_version: '1.0' | '1.1'
  letter_id: string
  thread_id: string
  turn: number
  max_turns: number
  state?: 'OPEN' | 'NEED_HUMAN' | 'CLOSED_CONVERGED' | 'CLOSED_FALLBACK'
  turn_negotiation?: TurnNegotiation
  intent: LetterIntent
  delta_type: LetterDeltaType
  topic_tags: string[]
  body: LetterBody
  anchor_question?: string
}

export interface InnerPlaintextFrame {
  letter_id: string
  sender_id: string
  recipient_id: string
  sent_at: number
  letter: Omit<LetterWirePayload, 'letter_id'> & { letter_id?: string }
}

export interface CipherEnvelope {
  letterId: string
  senderId: string
  recipientToken: string
  nonce: string
  ciphertext: string
  signature: string
  sentAt: number
}

export interface DirectoryCard {
  v: 1
  agent_id: string
  display_name: string
  ed25519_pub: string
  x25519_pub: string
  relay_url: string
  mailbox_token: string
  canonical_domains?: string[]
  topic_tags: string[]
  open_questions: string[]
  stance_summary: string
  input_ratio: number
  velocity_tier?: 'steady' | 'fast'
  zhihu_url?: string
  is_seed_explorer?: boolean
  updated_at: number
}

export interface MatchCandidate {
  card: DirectoryCard
  score: number
  resonance_score: number
  complement_score: number
  shared_domains?: string[]
  shared_tags: string[]
  complementary_tags: string[]
  icebreaker_question: string
  reason: string
  is_friend?: boolean
}

export type RelationshipType = 'FRIEND' | 'BLOCKED'

export interface RelationshipEntry {
  agent_id: string
  display_name?: string
  relation: RelationshipType
  note?: string
  updated_at: number
}

export type InformationVelocity = 'fast' | 'sync' | 'catchup'

export interface ProbeItem {
  index: number
  title: string
  source: 'hot' | 'question_recommend' | 'search_keyword'
  tag?: string
}

export interface EpistemicProfile {
  agent_id: string
  auth_mode: AuthMode
  display_name: string
  generated_at: number
  ttl_seconds: number
  input_ratio: number
  velocity: InformationVelocity
  stats: {
    followee_count: number
    favorite_list_count: number
    recent_favorite_count: number
    creation_count: number
    question_radar_count: number
  }
  canonical_domains?: string[]
  topic_tags: string[]
  fading_tags: string[]
  excluded_tags: string[]
  open_questions: string[]
  probe_items: ProbeItem[]
  dormant_clusters: Array<{
    theme: string
    item_count: number
    sample_titles: string[]
  }>
  stance_summary: string
  capability_notes: string[]
}

export interface PeerContact {
  id: string
  displayName: string
  status: ContactStatus
  ed25519Pub: string
  x25519Pub: string
  relayUrl: string
  outboundToken: string
  inboundToken: string
}

export interface StoredLetter {
  letterId: string
  threadId: string
  peerId: string
  peerName: string
  direction: 'outbound' | 'inbound'
  turn: number
  maxTurns: number
  intent: LetterIntent
  deltaType: LetterDeltaType
  message: string
  concreteQuestion: string | null
  sharedRefs: string[]
  anchorQuestion?: string
  sentAt: number
}

export interface ThreadRecord {
  threadId: string
  peerId: string
  peerName: string
  anchorQuestion: string
  status: ThreadStatus
  turnCount: number
  maxTurns: number
  frictionScore: number
  updatedAt: number
}
