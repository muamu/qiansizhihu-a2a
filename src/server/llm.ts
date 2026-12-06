/**
 * Server-side OpenAI-compatible LLM client with:
 * - Zero-dependency `.env` loader
 * - 429 / 5xx exponential backoff retry (respecting Retry-After)
 * - Content moderation / forbidden-word error classification
 * - Structured audit logging (never logs API keys)
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface LlmConfig {
  baseUrl: string
  apiKey: string
  model: string
  maxTokens: number
  timeoutMs: number
  maxRetries: number
}

export interface LlmLogEntry {
  ts: string
  level: 'INFO' | 'WARN' | 'ERROR'
  event: string
  model: string
  attempt: number
  status?: number
  latencyMs?: number
  detail?: string
}

export class LlmModerationError extends Error {
  readonly code = 'CONTENT_MODERATION_BLOCKED'
  constructor(message: string) {
    super(message)
    this.name = 'LlmModerationError'
  }
}

export class LlmRateLimitError extends Error {
  readonly code = 'RATE_LIMIT_EXHAUSTED'
  constructor(message: string) {
    super(message)
    this.name = 'LlmRateLimitError'
  }
}

export function loadEnvFile(envPath = join(process.cwd(), '.env')): Record<string, string> {
  if (!existsSync(envPath)) return {}
  const content = readFileSync(envPath, 'utf8')
  const loaded: Record<string, string> = {}
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eqIdx = line.indexOf('=')
    if (eqIdx <= 0) continue
    const key = line.slice(0, eqIdx).trim()
    let val = line.slice(eqIdx + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    loaded[key] = val
    if (process.env[key] === undefined) {
      process.env[key] = val
    }
  }
  return loaded
}

export function getLlmConfigFromEnv(envPath?: string): LlmConfig | null {
  const candidates = envPath
    ? [envPath]
    : [
        join(process.cwd(), '.env'),
        join(dirname(fileURLToPath(import.meta.url)), '../../.env'),
        join(dirname(fileURLToPath(import.meta.url)), '../../../.env'),
      ]
  for (const candidate of candidates) {
    loadEnvFile(candidate)
  }
  const apiKey = process.env.LLM_API_KEY?.trim()
  const baseUrl = process.env.LLM_BASE_URL?.trim()
  const model = process.env.LLM_MODEL?.trim() || 'Xing4.1-Preview'
  if (!apiKey || !baseUrl) return null

  return {
    baseUrl: baseUrl.replace(/\/+$/, ''),
    apiKey,
    model,
    maxTokens: Number(process.env.LLM_MAX_TOKENS ?? 1024),
    timeoutMs: Number(process.env.LLM_TIMEOUT_MS ?? 30000),
    maxRetries: Number(process.env.LLM_MAX_RETRIES ?? 3),
  }
}

let activeLogFilePath: string | null = null

export function setLlmLogFile(logPath: string | null): void {
  activeLogFilePath = logPath
  if (logPath) {
    mkdirSync(dirname(logPath), { recursive: true })
  }
}

function isModerationPayload(status: number, bodyText: string): boolean {
  if (status !== 400 && status !== 403 && status !== 422) return false
  return /(?:content_filter|moderation|sensitive|inappropriate|违禁|敏感词|内容安全|违规)/i.test(bodyText)
}

function defaultLogger(entry: LlmLogEntry): void {
  const line = JSON.stringify(entry)
  console.error(line)
  if (activeLogFilePath) {
    try {
      appendFileSync(activeLogFilePath, line + '\n', 'utf8')
    } catch {
      // ignore log file write failures
    }
  }
}

export interface ChatCompletionOptions {
  config: LlmConfig
  systemPrompt: string
  userPrompt: string
  fetchImpl?: typeof fetch
  sleepImpl?: (ms: number) => Promise<void>
  logger?: (entry: LlmLogEntry) => void
}

export async function callLlmWithRetry(opts: ChatCompletionOptions): Promise<string> {
  const { config } = opts
  const fetchFn = opts.fetchImpl ?? fetch
  const sleepFn = opts.sleepImpl ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const log = opts.logger ?? defaultLogger
  const endpoint = `${config.baseUrl}/chat/completions`

  let lastErr: Error | null = null

  for (let attempt = 0; attempt <= config.maxRetries; attempt += 1) {
    const startMs = Date.now()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), config.timeoutMs)

    try {
      const res = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: 'system', content: opts.systemPrompt },
            { role: 'user', content: opts.userPrompt },
          ],
          max_tokens: config.maxTokens,
          temperature: 0.7,
        }),
        signal: controller.signal,
      })
      clearTimeout(timer)

      const latencyMs = Date.now() - startMs
      const rawText = await res.text()

      if (res.ok) {
        const parsed = JSON.parse(rawText) as {
          choices?: Array<{
            finish_reason?: string
            message?: { content?: string }
          }>
        }
        const choice = parsed.choices?.[0]
        if (choice?.finish_reason === 'content_filter') {
          log({
            ts: new Date().toISOString(),
            level: 'WARN',
            event: 'llm_content_filter',
            model: config.model,
            attempt,
            status: res.status,
            latencyMs,
            detail: 'Upstream finish_reason=content_filter',
          })
          throw new LlmModerationError('违禁词或内容安全拦截：模型输出被内容安全策略阻断，请调整话题表述后重试。')
        }
        const content = choice?.message?.content?.trim()
        if (!content) {
          throw new Error('Empty LLM response content')
        }
        log({
          ts: new Date().toISOString(),
          level: 'INFO',
          event: 'llm_completion_ok',
          model: config.model,
          attempt,
          status: res.status,
          latencyMs,
        })
        return content
      }

      if (isModerationPayload(res.status, rawText)) {
        log({
          ts: new Date().toISOString(),
          level: 'WARN',
          event: 'llm_moderation_rejected',
          model: config.model,
          attempt,
          status: res.status,
          latencyMs,
          detail: rawText.slice(0, 200),
        })
        throw new LlmModerationError('违禁词或内容安全拦截：输入包含敏感内容，已被上游模型拒绝，请修改后重试。')
      }

      if (res.status === 429 || res.status >= 500) {
        const retryAfterRaw = res.headers.get('retry-after')
        const retryAfterMs = retryAfterRaw && /^\d+$/.test(retryAfterRaw)
          ? Number(retryAfterRaw) * 1000
          : Math.min(16000, 1000 * 2 ** attempt + Math.floor(Math.random() * 250))

        log({
          ts: new Date().toISOString(),
          level: 'WARN',
          event: res.status === 429 ? 'llm_rate_limited_retry' : 'llm_upstream_retry',
          model: config.model,
          attempt,
          status: res.status,
          latencyMs,
          detail: `Retrying in ${retryAfterMs}ms`,
        })

        if (attempt < config.maxRetries) {
          await sleepFn(retryAfterMs)
          continue
        }
        if (res.status === 429) {
          throw new LlmRateLimitError(`上游模型限流 (429)，已退避重试 ${config.maxRetries} 次仍失败，请稍后再试。`)
        }
      }

      log({
        ts: new Date().toISOString(),
        level: 'ERROR',
        event: 'llm_http_error',
        model: config.model,
        attempt,
        status: res.status,
        latencyMs,
        detail: rawText.slice(0, 200),
      })
      throw new Error(`LLM HTTP ${res.status}: ${rawText.slice(0, 200)}`)
    } catch (err) {
      clearTimeout(timer)
      if (err instanceof LlmModerationError || err instanceof LlmRateLimitError) {
        throw err
      }
      lastErr = err as Error
      if (attempt < config.maxRetries) {
        const backoff = 1000 * 2 ** attempt
        log({
          ts: new Date().toISOString(),
          level: 'WARN',
          event: 'llm_network_retry',
          model: config.model,
          attempt,
          detail: `${lastErr.message}; retrying in ${backoff}ms`,
        })
        await sleepFn(backoff)
        continue
      }
    }
  }

  throw lastErr ?? new Error('LLM call failed after retries')
}
