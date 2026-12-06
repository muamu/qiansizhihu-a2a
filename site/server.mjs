/**
 * Zero-dependency preview server for the qiansizhihu-a2a showcase website.
 * Serves static showcase assets (including llms.txt & llms-full.txt) and exposes
 * read-only project telemetry at /api/metrics.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SKILL_DIR = path.join(ROOT_DIR, 'skills', 'qiansizhihu-a2a')
const PORT = Number(process.env.SITE_PORT || 4173)
const RELAY_URL = (process.env.ZHIHU_A2A_SERVER || 'http://127.0.0.1:18520').replace(/\/+$/, '')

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

async function getMetricsPayload() {
  const telemetry = readLocalTelemetry()
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 500)
    const resp = await fetch(`${RELAY_URL}/health`, { signal: controller.signal })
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

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0]

  if (urlPath === '/api/metrics') {
    const payload = JSON.stringify(await getMetricsPayload())
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    })
    res.end(payload)
    return
  }

  if (urlPath === '/install.sh') {
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'
    const host = req.headers.host || `127.0.0.1:${PORT}`
    const script = buildRemoteInstallScript(`${proto}://${host}`)
    res.writeHead(200, { 'Content-Type': 'text/x-shellscript; charset=utf-8' })
    res.end(script)
    return
  }

  if (urlPath.startsWith('/skill/')) {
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

  const safePath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '')
  const resolved = path.resolve(__dirname, safePath)

  if (!resolved.startsWith(__dirname) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Not Found')
    return
  }

  const ext = path.extname(resolved)
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' })
  fs.createReadStream(resolved).pipe(res)
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`qiansizhihu-a2a showcase ready at http://127.0.0.1:${PORT}/`)
})
