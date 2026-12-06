/**
 * Agent-Oriented Error Envelope helper.
 * Every API & CLI error explicitly tells the calling Agent:
 * 1) `error`: machine-readable code
 * 2) `what_happened`: concise root cause
 * 3) `agent_action`: concrete recovery steps for the Agent
 */
export interface AgentErrorPayload {
  ok: false
  error: string
  what_happened: string
  agent_action: string
  details?: unknown
}

export function buildAgentError(
  error: string,
  what_happened: string,
  agent_action: string,
  details?: unknown,
): AgentErrorPayload {
  return details !== undefined
    ? { ok: false, error, what_happened, agent_action, details }
    : { ok: false, error, what_happened, agent_action }
}
