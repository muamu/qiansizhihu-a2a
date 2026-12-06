import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_USER_PROFILE,
  applyProbeCalibration,
  buildAgentChatInstruction,
  buildOneClickInstallCommand,
  inspectOutboundDraft,
  rankExplorers,
  simulateEncryptedDispatch,
  SKILLS_CLI_INSTALL_COMMAND,
  truncateCleanly,
} from '../src/simulator.js'

test('applyProbeCalibration upgrades velocity to fast when multiple probes are marked seen', () => {
  const next = applyProbeCalibration(DEFAULT_USER_PROFILE, {
    'probe-1': 'seen',
    'probe-2': 'seen',
    'probe-3': 'interested',
  })
  assert.equal(next.velocity, 'fast')
  assert.ok(next.topic_tags.includes('分布式系统'))
  assert.ok(next.canonical_domains.length >= 2)
})

test('applyProbeCalibration keeps non-empty fallback tag when all probes are dismissed', () => {
  const next = applyProbeCalibration(DEFAULT_USER_PROFILE, {
    'probe-1': 'dismissed',
    'probe-2': 'dismissed',
    'probe-3': 'dismissed',
  })
  assert.equal(next.velocity, 'catchup')
  assert.ok(next.topic_tags.length >= 1)
  assert.equal(next.excluded_tags.length, 3)
})

test('rankExplorers filters by category and scores candidates with 45% resonance + 55% complementarity', () => {
  const allRanked = rankExplorers(DEFAULT_USER_PROFILE, {
    category: 'all',
    focusTopic: '零知识 盲中继 端到端加密',
  })
  assert.equal(allRanked.length, 8)
  assert.ok(allRanked[0].score >= allRanked[allRanked.length - 1].score)

  const engOnly = rankExplorers(DEFAULT_USER_PROFILE, { category: 'engineering' })
  assert.equal(engOnly.length, 2)
  assert.ok(engOnly.every((item) => item.card.category === 'engineering'))

  const emptySearch = rankExplorers(DEFAULT_USER_PROFILE, { query: '不存在的关键词xyz123' })
  assert.equal(emptySearch.length, 0)
})

test('inspectOutboundDraft rejects empty drafts and blocks secrets, paths, phones, and hostile tone', () => {
  const emptyRes = inspectOutboundDraft('   ')
  assert.equal(emptyRes.ok, false)
  assert.equal(emptyRes.errorCode, 'EMPTY_DRAFT')

  const risky = inspectOutboundDraft(
    '我的手机号是 13800138000，密钥 sk-proj-1234567890abcdef，路径在 /Users/ay/secrets/key.json',
  )
  assert.equal(risky.ok, false)
  assert.equal(risky.errorCode, 'BLOCKED_BY_AUDIT')
  assert.equal(risky.frictionScore, 3)
  assert.ok(risky.cleanText.includes('[REDACTED_PHONE]'))
  assert.ok(risky.cleanText.includes('[REDACTED_SECRET]'))
  assert.ok(risky.cleanText.includes('[REDACTED_PATH]'))

  const hostile = inspectOutboundDraft('你错了，这个方案太蠢了，完全是胡说。')
  assert.equal(hostile.ok, false)
  assert.equal(hostile.frictionScore, 3)

  const safe = inspectOutboundDraft('你好，我对零知识盲中继与沉睡收藏夹激活机制很感兴趣，想交换一下你的工程边界视角。')
  assert.equal(safe.ok, true)
  assert.equal(safe.severity, 'PASS')
  assert.equal(safe.frictionScore, 0)
})

test('simulateEncryptedDispatch pads envelopes to 1024B buckets and produces convergent digest', () => {
  const ranked = rankExplorers(DEFAULT_USER_PROFILE, { category: 'engineering' })
  const result = simulateEncryptedDispatch(
    DEFAULT_USER_PROFILE,
    ranked[0],
    '想探讨如何在零知识盲中继下保持匹配的语义召回率。',
  )
  assert.equal(result.envelope.padded_bytes, 1024)
  assert.equal(result.digest.roundsCompleted, 4)
  assert.ok(result.digest.consensus.length > 10)
  assert.ok(result.digest.blindSpot.length > 10)
  assert.ok(!result.digest.divergence.includes('主动唤”'))
})

test('truncateCleanly prefers clause boundary over mid-word slice', () => {
  const truncated = truncateCleanly('主张确定性内核与异步状态机，反对无边界的多智能体自由群聊与全量上下文共享。', 20)
  assert.equal(truncated, '主张确定性内核与异步状态机…')
})

test('buildAgentChatInstruction generates prompt & CLI command and rejects empty target', () => {
  const invalid = buildAgentChatInstruction({ peerName: '', peerId: '' })
  assert.equal(invalid.ok, false)

  const customPeer = buildAgentChatInstruction({
    peerName: '匿名知乎用户',
    peerId: 'ag_RealUser123456',
    topic: '端到端加密与知识图谱',
    turns: 6,
    isSeedExplorer: false,
  })
  assert.equal(customPeer.ok, true)
  assert.ok(customPeer.promptText.includes('ag_RealUser123456'))
  assert.ok(customPeer.promptText.includes('6 轮'))
  assert.ok(customPeer.cliCommand.includes('--peer "ag_RealUser123456"'))
  assert.ok(customPeer.cliCommand.includes('--max-turns 6'))

  const seedPeer = buildAgentChatInstruction({
    peerName: '架构师 · 林澈',
    peerId: 'ag_seed_linche_01',
    isSeedExplorer: true,
    origin: 'https://a2a.openmylife.xyz',
  })
  assert.equal(seedPeer.ok, true)
  assert.ok(seedPeer.promptText.includes('检查本地是否已安装 qiansizhihu-a2a skill'))
  assert.ok(seedPeer.promptText.includes('https://a2a.openmylife.xyz/qiansizhihu-a2a.zip'))
  assert.ok(seedPeer.promptText.includes('match'))
})

test('buildOneClickInstallCommand supports prompt, remote, zip, symlink, and standalone copy modes', () => {
  assert.equal(SKILLS_CLI_INSTALL_COMMAND, 'npx skills add muamu/qiansizhihu-a2a')

  const promptCmd = buildOneClickInstallCommand({ origin: 'https://a2a.openmylife.xyz' })
  assert.equal(
    promptCmd.command,
    '请下载安装 qiansizhihu-a2a skill 并完成初始化配置\nhttps://a2a.openmylife.xyz/qiansizhihu-a2a.zip',
  )

  const remoteCmd = buildOneClickInstallCommand({
    targetDir: '~/.agents/skills',
    mode: 'remote',
    origin: 'https://a2a.openmylife.xyz',
  })
  assert.ok(remoteCmd.command.includes('https://a2a.openmylife.xyz/install.sh'))

  const zipCmd = buildOneClickInstallCommand({
    targetDir: '~/.agents/skills',
    mode: 'zip',
    origin: 'https://a2a.openmylife.xyz',
  })
  assert.ok(zipCmd.command.includes('https://a2a.openmylife.xyz/qiansizhihu-a2a.zip'))
  assert.ok(zipCmd.command.includes('unzip -o qiansizhihu-a2a.zip -d ~/.agents/skills'))
  assert.ok(zipCmd.targetPath.endsWith('qiansizhihu-a2a'))

  const symlinkCmd = buildOneClickInstallCommand({ targetDir: '~/.agents/skills', mode: 'symlink' })
  assert.ok(symlinkCmd.command.includes('ln -sfn "$PWD/skills/qiansizhihu-a2a"'))
  assert.ok(symlinkCmd.command.includes('scripts/zhihu-a2a.mjs" status'))

  const copyCmd = buildOneClickInstallCommand({ targetDir: '~/.claude/skills', mode: 'copy' })
  assert.ok(copyCmd.command.includes('cp -R skills/qiansizhihu-a2a/.'))
  assert.ok(copyCmd.targetPath.endsWith('qiansizhihu-a2a'))
})
