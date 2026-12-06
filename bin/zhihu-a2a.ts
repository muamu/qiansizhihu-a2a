#!/usr/bin/env node
/**
 * Zhihu Epistemic A2A CLI (`zhihu-a2a`)
 * Used by the Agent Skill to execute profile building, matching, E2EE messaging,
 * blind relay syncing, and inline visual card rendering.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ZhihuA2AClient } from '../src/client/engine.js'
import { buildAgentError } from '../src/shared/errors.js'
import {
  renderEpistemicDigestHtml,
  renderMatchRadarHtml,
  renderPersonaCardHtml,
} from '../src/client/visualizer.js'
import { ZhihuA2AServer } from '../src/server/server.js'
import {
  buildEpistemicProfile,
  DEFAULT_ZHIHU_CLI_PATH,
  fetchZhihuSnapshotFromCli,
  getMockSnapshot,
} from '../src/zhihu/adapter.js'

function parseArgs(argv: string[]): { cmd: string; flags: Record<string, string | boolean> } {
  let cmd = ''
  const flags: Record<string, string | boolean> = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg.startsWith('--')) {
      const key = arg.slice(2)
      const next = argv[i + 1]
      if (!next || next.startsWith('--')) {
        flags[key] = true
      } else {
        flags[key] = next
        i += 1
      }
    } else if (!cmd) {
      cmd = arg
    }
  }
  return { cmd: cmd || 'status', flags }
}

async function main(): Promise<void> {
  const { cmd, flags } = parseArgs(process.argv.slice(2))
  const dataDir = typeof flags['data-dir'] === 'string' ? flags['data-dir'] : undefined
  const serverUrl =
    typeof flags['server'] === 'string'
      ? flags['server']
      : (process.env.ZHIHU_A2A_SERVER ?? 'https://a2a.openmylife.xyz')
  const passphrase = typeof flags['passphrase'] === 'string' ? flags['passphrase'] : undefined

  if (cmd === 'server') {
    const host = typeof flags['host'] === 'string' ? flags['host'] : '127.0.0.1'
    const port = typeof flags['port'] === 'string' ? Number(flags['port']) : 18520
    const publicUrl = typeof flags['public-url'] === 'string' ? flags['public-url'] : undefined
    const dbPath = typeof flags['db'] === 'string' ? flags['db'] : join(process.cwd(), '.data', 'relay-match.db')
    const logFile = join(process.cwd(), '.data', 'server.log')
    const { setLlmLogFile } = await import('../src/server/llm.js')
    setLlmLogFile(logFile)
    const server = new ZhihuA2AServer({
      host,
      port,
      publicUrl,
      dbPath,
      enableSeeds: flags['no-seeds'] !== true,
    })
    const url = await server.start()
    console.log(
      JSON.stringify({
        ok: true,
        host,
        port,
        url,
        seed_count: server.seedExplorers.length,
        llm_enabled: Boolean(server.llmConfig),
        llm_model: server.llmConfig?.model ?? null,
        log_file: logFile,
      }),
    )
    return
  }

  const client = new ZhihuA2AClient({ dataDir, serverUrl, passphrase })

  if (cmd === 'status') {
    const identity = client.getOrCreateIdentity()
    const profile = client.getCachedProfile()
    const threads = client.listThreads()
    console.log(
      JSON.stringify(
        {
          ok: true,
          agent_id: identity.agentId,
          server_url: client.serverUrl,
          has_cached_profile: Boolean(profile),
          thread_count: threads.length,
          need_human_count: threads.filter((t) => t.status === 'NEED_HUMAN').length,
        },
        null,
        2,
      ),
    )
    return
  }

  if (cmd === 'profile') {
    const identity = client.getOrCreateIdentity()
    const useMock = flags['mock'] === true
    const forceRefresh = flags['refresh'] === true
    const focusTopic = typeof flags['topic'] === 'string' ? flags['topic'] : undefined
    const cliPath = typeof flags['zhihu-cli'] === 'string' ? flags['zhihu-cli'] : DEFAULT_ZHIHU_CLI_PATH

    let profile = !forceRefresh ? client.getCachedProfile() : null
    if (!profile) {
      const snapshot = useMock
        ? getMockSnapshot()
        : await fetchZhihuSnapshotFromCli(cliPath, focusTopic)
      profile = buildEpistemicProfile(identity.agentId, snapshot)
      client.saveProfile(profile)
    }
    console.log(JSON.stringify({ ok: true, profile }, null, 2))
    return
  }

  if (cmd === 'register') {
    const profile = client.getCachedProfile()
    if (!profile) {
      throw new Error('No cached profile found. Run `zhihu-a2a profile` first.')
    }
    if (typeof flags['name'] === 'string' && flags['name'].trim()) {
      profile.display_name = flags['name'].trim().slice(0, 48)
      client.saveProfile(profile)
    }
    const card = await client.registerOnServer(profile)
    console.log(JSON.stringify({ ok: true, card }, null, 2))
    return
  }

  if (cmd === 'unregister') {
    const res = await client.unregisterFromServer()
    console.log(JSON.stringify(res, null, 2))
    return
  }

  if (cmd === 'rename') {
    const newName = typeof flags['name'] === 'string' ? flags['name'].trim() : ''
    if (!newName) {
      throw new Error('Missing --name flag for rename command.')
    }
    const res = await client.renameOnServer(newName)
    console.log(JSON.stringify(res, null, 2))
    return
  }

  if (cmd === 'match') {
    const profile = client.getCachedProfile()
    if (!profile) {
      throw new Error('No cached profile found. Run `zhihu-a2a profile` first.')
    }
    if (typeof flags['name'] === 'string' && flags['name'].trim()) {
      profile.display_name = flags['name'].trim().slice(0, 48)
      client.saveProfile(profile)
    }
    const focusTopic = typeof flags['topic'] === 'string' ? flags['topic'] : undefined
    const limit = typeof flags['limit'] === 'string' ? Number(flags['limit']) : 5
    const autoRegister = flags['no-register'] !== true
    const matches = await client.findMatches(profile, focusTopic, limit, { autoRegister })
    console.log(JSON.stringify({ ok: true, registered: autoRegister, matches }, null, 2))
    return
  }

  if (cmd === 'send') {
    const peerId = typeof flags['peer'] === 'string' ? flags['peer'] : ''
    const message = typeof flags['message'] === 'string' ? flags['message'] : ''
    if (!peerId || !message) {
      throw new Error('Both --peer and --message are required.')
    }
    const question = typeof flags['question'] === 'string' ? flags['question'] : null
    const anchor = typeof flags['anchor'] === 'string' ? flags['anchor'] : undefined
    const threadId = typeof flags['thread'] === 'string' ? flags['thread'] : undefined
    const maxTurns = typeof flags['max-turns'] === 'string' ? Number(flags['max-turns']) : undefined
    const result = await client.sendLetter({
      peerId,
      message,
      concreteQuestion: question,
      anchorQuestion: anchor,
      threadId,
      maxTurns,
    })
    console.log(JSON.stringify({ ok: true, ...result }, null, 2))
    return
  }

  if (cmd === 'set-turns') {
    const threadId = typeof flags['thread'] === 'string' ? flags['thread'] : client.listThreads()[0]?.threadId
    const maxTurns = typeof flags['max-turns'] === 'string' ? Number(flags['max-turns']) : NaN
    if (!threadId || !Number.isFinite(maxTurns)) {
      throw new Error('Both --thread and numeric --max-turns are required.')
    }
    const thread = client.setThreadMaxTurns(threadId, maxTurns)
    console.log(JSON.stringify({ ok: true, thread }, null, 2))
    return
  }

  if (cmd === 'sync' || cmd === 'inbox') {
    const res = await client.syncInbox()
    console.log(
      JSON.stringify(
        {
          ok: true,
          security_notice: res.security_notice,
          received_count: res.received.length,
          received: res.received,
          threads: res.threads,
        },
        null,
        2,
      ),
    )
    return
  }

  if (cmd === 'friend') {
    if (typeof flags['add'] === 'string' && flags['add'].trim()) {
      const entry = client.addFriend(
        flags['add'].trim(),
        typeof flags['name'] === 'string' ? flags['name'] : undefined,
        typeof flags['note'] === 'string' ? flags['note'] : undefined,
      )
      console.log(JSON.stringify({ ok: true, action: 'FRIEND_ADDED', entry }, null, 2))
      return
    }
    if (typeof flags['remove'] === 'string' && flags['remove'].trim()) {
      const removed = client.removeFriend(flags['remove'].trim())
      console.log(JSON.stringify({ ok: true, action: 'FRIEND_REMOVED', removed }, null, 2))
      return
    }
    const friends = client.listRelationships('FRIEND')
    console.log(JSON.stringify({ ok: true, friends }, null, 2))
    return
  }

  if (cmd === 'block') {
    if (typeof flags['add'] === 'string' && flags['add'].trim()) {
      const entry = client.blockAgent(
        flags['add'].trim(),
        typeof flags['name'] === 'string' ? flags['name'] : undefined,
        typeof flags['note'] === 'string' ? flags['note'] : undefined,
      )
      console.log(JSON.stringify({ ok: true, action: 'AGENT_BLOCKED', entry }, null, 2))
      return
    }
    if (typeof flags['remove'] === 'string' && flags['remove'].trim()) {
      const removed = client.unblockAgent(flags['remove'].trim())
      console.log(JSON.stringify({ ok: true, action: 'AGENT_UNBLOCKED', removed }, null, 2))
      return
    }
    const blocked = client.listRelationships('BLOCKED')
    console.log(JSON.stringify({ ok: true, blocked }, null, 2))
    return
  }

  if (cmd === 'rotate-identity') {
    const res = await client.rotateIdentity(passphrase)
    console.log(JSON.stringify({ ok: true, ...res }, null, 2))
    return
  }

  if (cmd === 'encrypt-identity') {
    if (!passphrase || passphrase.length < 4) {
      throw new Error('Missing --passphrase (at least 4 characters) for encrypt-identity.')
    }
    const res = client.encryptLocalIdentity(passphrase)
    console.log(JSON.stringify(res, null, 2))
    return
  }

  if (cmd === 'render-card') {
    const kind = typeof flags['kind'] === 'string' ? flags['kind'] : 'persona'
    const cardsDir =
      typeof flags['out-dir'] === 'string'
        ? flags['out-dir']
        : process.env.ZHIHU_A2A_CARDS_DIR ?? join(process.cwd(), 'zhihu-a2a-cards')
    let outPath = typeof flags['out'] === 'string' ? flags['out'] : join(cardsDir, `${kind}-card.html`)
    mkdirSync(dirname(outPath), { recursive: true })
    if (kind === 'persona') {
      const profile = client.getCachedProfile()
      if (!profile) throw new Error('No cached profile found.')
      writeFileSync(outPath, renderPersonaCardHtml(profile), 'utf8')
    } else if (kind === 'match') {
      const profile = client.getCachedProfile()
      if (!profile) throw new Error('No cached profile found.')
      const matches = await client.findMatches(profile)
      writeFileSync(outPath, renderMatchRadarHtml(matches), 'utf8')
    } else if (kind === 'digest') {
      const threads = client.listThreads()
      const target = typeof flags['thread'] === 'string'
        ? threads.find((t) => t.threadId === flags['thread'])
        : threads[0]
      if (!target) throw new Error('No thread found to render.')
      if (typeof flags['out'] !== 'string') {
        const d = new Date()
        const pad = (n: number) => String(n).padStart(2, '0')
        const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
        outPath = join(cardsDir, `digest-${stamp}.html`)
      }
      const letters = client.listLetters(target.threadId)
      const peerCard = await client.fetchPeerCard(target.peerId).catch(() => undefined)
      const summaryInput = {
        topic: typeof flags['summary-topic'] === 'string' ? flags['summary-topic'] : undefined,
        takeaway: typeof flags['summary-takeaway'] === 'string' ? flags['summary-takeaway'] : undefined,
        issue: typeof flags['summary-issue'] === 'string' ? flags['summary-issue'] : undefined,
      }
      writeFileSync(outPath, renderEpistemicDigestHtml(target, letters, peerCard, summaryInput), 'utf8')
    } else {
      throw new Error(`Unknown card kind: ${kind}`)
    }
    console.log(JSON.stringify({ ok: true, kind, outPath }))
    return
  }

  throw new Error(`Unknown command: ${cmd}`)
}

main().catch((err) => {
  const msg = (err as Error).message
  let error = 'CLI_ERROR'
  let agentAction = '请检查命令参数及服务端连接状态后重试；运行 `status` 可核对当前节点与服务端地址。'
  if (msg.includes('No cached profile')) {
    error = 'NO_CACHED_PROFILE'
    agentAction = '请先征得用户隐私授权后运行 `node <skill-dir>/scripts/zhihu-a2a.mjs profile`（或加 `--mock`），再执行当前命令。'
  } else if (msg.includes('BLOCKED_BY_AUDIT')) {
    error = 'BLOCKED_BY_AUDIT'
    agentAction = '信件草稿命中了本地密钥/路径/敏感词拦截门禁。请剔除敏感信息并改为客观探讨表述后，重新调用 `send`。'
  } else if (msg.includes('IDENTITY_PASSPHRASE_REQUIRED')) {
    error = 'IDENTITY_PASSPHRASE_REQUIRED'
    agentAction = '本地 identity.json 已启用口令加密，请通过环境变量 ZHIHU_A2A_PASSPHRASE 或 --passphrase 传入口令。严禁直接读取数据目录下的 identity.json（默认在工作区 .zhihu-a2a/）。'
  } else if (msg.includes('PEER_BLOCKED')) {
    error = 'PEER_BLOCKED'
    agentAction = '该节点已被加入本地黑名单；如需恢复联系，请先运行 `zhihu-a2a.mjs block --remove "<agent_id>"`。'
  } else if (msg.includes('Both --peer and --message')) {
    error = 'MISSING_REQUIRED_FLAGS'
    agentAction = '调用 `send` 时必须同时传入 `--peer "<agent_id>"` 和 `--message "<分段写信内容>"`。'
  }
  console.error(JSON.stringify(buildAgentError(error, msg, agentAction)))
  process.exitCode = 1
})
