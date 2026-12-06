/**
 * Zero-dependency preview & OAuth server for the qiansizhihu-a2a showcase website.
 * Serves static showcase assets (including llms.txt & llms-full.txt), exposes
 * read-only project telemetry at /api/metrics, and handles Zhihu OAuth flows.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { createOAuth } from './lib/oauth.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const SKILL_DIR = path.join(ROOT_DIR, 'skills', 'qiansizhihu-a2a')

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.zip': 'application/zip',
}

function loadHackathonConfig() {
  const configPath = path.join(ROOT_DIR, 'hackathon.config.json')
  try {
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf8'))
    }
  } catch {
    // Fall back to defaults below
  }
  return {
    schemaVersion: 1,
    projectName: 'qiansizhihu-a2a',
    oauth: { enabled: false },
    host: '127.0.0.1',
    port: 4173,
  }
}

function readLocalTelemetry() {
  const baseline = {
    source_mode: 'repo_snapshot',
    relay_online: false,
    directory_cards: 8,
    seed_explorers: 8,
    real_user_nodes: 0,
    mailboxes: 8,
    envelopes_in_flight: 0,
    bundle_kb: 380,
    source_lines: 5339,
    canonical_domains: 27,
    forbidden_domains: 6,
    api_routes: 11,
    padding_bytes: 1024,
  }

  try {
    const bundlePath = path.join(SKILL_DIR, 'scripts', 'zhihu-a2a.mjs')
    if (fs.existsSync(bundlePath)) {
      baseline.bundle_kb = Math.round(fs.statSync(bundlePath).size / 1024)
    }
  } catch {
    // Keep baseline bundle_kb
  }

  try {
    const dbPath = path.join(ROOT_DIR, '.data', 'relay-match.db')
    if (fs.existsSync(dbPath)) {
      const db = new DatabaseSync(dbPath, { readOnly: true })
      const cardsRow = db.prepare('SELECT count(*) as c FROM directory_cards').get()
      const seedsRow = db.prepare('SELECT count(*) as c FROM directory_cards WHERE is_seed_explorer = 1').get()
      const mailboxesRow = db.prepare('SELECT count(*) as c FROM mailboxes WHERE revoked = 0').get()
      const envelopesRow = db.prepare('SELECT count(*) as c FROM envelopes').get()
      db.close()

      baseline.source_mode = 'local_sqlite'
      baseline.directory_cards = Number(cardsRow?.c ?? baseline.directory_cards)
      baseline.seed_explorers = Number(seedsRow?.c ?? baseline.seed_explorers)
      baseline.real_user_nodes = Math.max(0, baseline.directory_cards - baseline.seed_explorers)
      baseline.mailboxes = Number(mailboxesRow?.c ?? baseline.mailboxes)
      baseline.envelopes_in_flight = Number(envelopesRow?.c ?? 0)
    }
  } catch {
    // Keep baseline if SQLite file is unavailable or locked
  }

  return baseline
}

async function getMetricsPayload(relayUrl) {
  const telemetry = readLocalTelemetry()
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 500)
    const resp = await fetch(`${relayUrl}/health`, { signal: controller.signal })
    clearTimeout(timer)
    if (resp.ok) {
      const health = await resp.json()
      if (health && health.ok) {
        telemetry.relay_online = true
        telemetry.source_mode = 'live_relay'
        if (typeof health.directory_count === 'number') {
          telemetry.directory_cards = health.directory_count
        }
        if (typeof health.seed_count === 'number') {
          telemetry.seed_explorers = health.seed_count
        }
        telemetry.real_user_nodes = Math.max(0, telemetry.directory_cards - telemetry.seed_explorers)
      }
    }
  } catch {
    // Live relay offline; return local SQLite / repo snapshot cleanly
  }
  return telemetry
}

const SKILL_ALLOWLIST = new Set([
  'SKILL.md',
  'user-profiling-playbook.md',
  'references/external-memory-import.md',
  'scripts/zhihu-a2a.mjs',
])

function buildRemoteInstallScript(origin) {
  return `#!/usr/bin/env bash
set -euo pipefail

TARGET_DIR="\${1:-$HOME/.agents/skills/qiansizhihu-a2a}"
BASE_URL="\${ZHIHU_A2A_BASE_URL:-${origin}}"

mkdir -p "$TARGET_DIR/references" "$TARGET_DIR/scripts"
curl -fsSL "$BASE_URL/skill/SKILL.md" -o "$TARGET_DIR/SKILL.md"
curl -fsSL "$BASE_URL/skill/user-profiling-playbook.md" -o "$TARGET_DIR/user-profiling-playbook.md"
curl -fsSL "$BASE_URL/skill/references/external-memory-import.md" -o "$TARGET_DIR/references/external-memory-import.md"
curl -fsSL "$BASE_URL/skill/scripts/zhihu-a2a.mjs" -o "$TARGET_DIR/scripts/zhihu-a2a.mjs"
chmod +x "$TARGET_DIR/scripts/zhihu-a2a.mjs"

echo "Installed qiansizhihu-a2a Skill to $TARGET_DIR"
node "$TARGET_DIR/scripts/zhihu-a2a.mjs" status --server "$BASE_URL"
`
}

function securityHeaders(contentType = 'application/json; charset=utf-8') {
  return {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  }
}

function sendJson(res, status, payload) {
  res.writeHead(status, securityHeaders('application/json; charset=utf-8'))
  res.end(JSON.stringify(payload))
}

function sendRedirect(res, location) {
  res.writeHead(302, {
    Location: location,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
  })
  res.end()
}

export function createSiteServer(options = {}) {
  const config = options.config || loadHackathonConfig()
  const port = Number(options.port ?? process.env.SITE_PORT ?? process.env.PORT ?? config.port ?? 4173)
  const host = options.host || process.env.HOST || config.host || '127.0.0.1'
  const relayUrl = (options.relayUrl || process.env.ZHIHU_A2A_SERVER || 'http://127.0.0.1:18520').replace(/\/+$/, '')
  const oauth = options.oauth || createOAuth(config, options.oauthDeps)

  const server = http.createServer(async (req, res) => {
    const reqHost = req.headers.host || `${host}:${port}`
    const urlObj = new URL(req.url || '/', `http://${reqHost}`)
    const urlPath = urlObj.pathname
    const method = (req.method || 'GET').toUpperCase()

    try {
      if (method === 'GET' && urlPath === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          project: config.projectName || 'qiansizhihu-a2a',
          oauthEnabled: Boolean(config.oauth?.enabled),
        })
      }

      if (method === 'GET' && urlPath === '/api/oauth/status') {
        return sendJson(res, 200, { ok: true, ...(await oauth.status(req, res)) })
      }

      if (method === 'GET' && urlPath === '/api/oauth/start') {
        try {
          return sendRedirect(res, await oauth.start(req, res))
        } catch (error) {
          oauth.record(req, res, error)
          return sendRedirect(res, '/?oauth=error#oauth')
        }
      }

      if (method === 'GET' && urlPath === '/auth/callback') {
        try {
          await oauth.callback(req, res, urlObj)
          return sendRedirect(res, '/?oauth=success#oauth')
        } catch (error) {
          oauth.record(req, res, error)
          return sendRedirect(res, '/?oauth=error#oauth')
        }
      }

      if (method === 'POST' && urlPath === '/api/oauth/run-all') {
        const payload = await oauth.runAll(req, res)
        return sendJson(res, 200, { ok: true, ...payload })
      }

      if (method === 'POST' && urlPath === '/api/oauth/logout') {
        oauth.logout(req, res)
        return sendJson(res, 200, { ok: true })
      }

      if (method === 'GET' && urlPath === '/api/metrics') {
        return sendJson(res, 200, await getMetricsPayload(relayUrl))
      }

      if (method === 'GET' && urlPath === '/install.sh') {
        const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'
        const script = buildRemoteInstallScript(`${proto}://${reqHost}`)
        res.writeHead(200, { 'Content-Type': 'text/x-shellscript; charset=utf-8' })
        res.end(script)
        return
      }

      if (method === 'GET' && urlPath.startsWith('/skill/')) {
        const rel = urlPath.slice('/skill/'.length)
        if (!SKILL_ALLOWLIST.has(rel)) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
          res.end('Not Found')
          return
        }
        const target = path.resolve(SKILL_DIR, rel)
        if (!target.startsWith(SKILL_DIR) || !fs.existsSync(target)) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
          res.end('Not Found')
          return
        }
        const ext = path.extname(target)
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'text/plain; charset=utf-8' })
        fs.createReadStream(target).pipe(res)
        return
      }

      if (method !== 'GET') {
        return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '不支持的请求方法' } })
      }

      const safePath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '')
      const resolved = path.resolve(__dirname, safePath)
      // Block accidental exposure of server-side files (`server.mjs`, `lib/`, `test/`)
      const blockedPrefixes = [path.join(__dirname, 'lib'), path.join(__dirname, 'test')]
      if (
        !resolved.startsWith(__dirname) ||
        resolved === path.join(__dirname, 'server.mjs') ||
        blockedPrefixes.some((dir) => resolved.startsWith(dir + path.sep) || resolved === dir) ||
        !fs.existsSync(resolved) ||
        fs.statSync(resolved).isDirectory()
      ) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Not Found')
        return
      }

      const ext = path.extname(resolved)
      const headers = {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      }
      if (ext === '.zip') {
        headers['Content-Disposition'] = `attachment; filename="${path.basename(resolved)}"`
      }
      res.writeHead(200, headers)
      fs.createReadStream(resolved).pipe(res)
    } catch (error) {
      sendJson(res, error?.code === 'LOGIN_REQUIRED' ? 401 : 500, {
        ok: false,
        error: {
          code: error?.code || 'REQUEST_FAILED',
          message: error?.message || '请求失败',
        },
      })
    }
  })

  return { server, host, port, config }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server, host, port } = createSiteServer()
  server.listen(port, host, () => {
    console.log(`qiansizhihu-a2a showcase ready at http://${host}:${port}/`)
  })
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => server.close(() => process.exit(0)))
  }
}
