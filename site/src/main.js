/**
 * Main interactive controller for the qiansizhihu-a2a showcase website.
 */
import {
  ARCHITECTURE_API_ROUTES,
  CRYPTO_STEPS,
  DEFAULT_TELEMETRY,
  EXPLORER_CATEGORIES,
  INFORMATION_FUNNEL_STAGES,
  INITIAL_PROBES,
  INSTALL_TARGETS,
  PRIVACY_BOUNDARY_LAYERS,
  QUICKSTART_TABS,
  SECURITY_COMPARISON_ROWS,
  SEED_EXPLORERS,
} from './data.js'
import {
  applyProbeCalibration,
  buildAgentChatInstruction,
  buildOneClickInstallCommand,
  DEFAULT_USER_PROFILE,
  inspectOutboundDraft,
  rankExplorers,
  simulateEncryptedDispatch,
} from './simulator.js'
import {
  escapeHtml,
  renderAuditFeedback,
  renderDigestOutput,
  renderExplorersGrid,
  renderInformationFunnel,
  renderMatchResults,
  renderProbeList,
  renderProfileSnapshot,
  renderTelemetryCards,
} from './components.js'

const STORAGE_KEY = 'zhihu_epistemic_a2a_showcase_v1'

const DEFAULT_STATE = {
  activeLayer: 'local',
  probeDecisions: {
    'probe-1': 'unanswered',
    'probe-2': 'unanswered',
    'probe-3': 'unanswered',
  },
  sandboxCategory: 'all',
  focusTopic: '零知识盲中继与沉睡收藏夹激活',
  selectedAgentId: SEED_EXPLORERS[0].agent_id,
  draftText:
    '你好！我是偏重长期知识沉淀的输入型读者，最近在思考如何把沉睡的知乎收藏夹，在不暴露原始历史的前提下与异质视角对照。想请教你在系统边界与收敛控制上有什么实操取舍？',
  directoryCategory: 'all',
  directoryQuery: '',
  quickstartTab: 'skill',
  installTarget: 'global_agents',
  installMode: 'remote',
  chatPeerName: SEED_EXPLORERS[0].display_name,
  chatPeerId: SEED_EXPLORERS[0].agent_id,
  chatTopic: '零知识盲中继与沉睡收藏夹激活',
  chatTurns: 4,
  lastAudit: null,
  lastDispatch: null,
}

let telemetryData = { ...DEFAULT_TELEMETRY }

function loadState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return structuredClone(DEFAULT_STATE)
    const parsed = JSON.parse(raw)
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      probeDecisions: {
        ...DEFAULT_STATE.probeDecisions,
        ...(parsed.probeDecisions || {}),
      },
    }
  } catch {
    return structuredClone(DEFAULT_STATE)
  }
}

function saveState(state) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignore storage errors in private contexts
  }
}

let state = loadState()

function getCalibratedProfile() {
  return applyProbeCalibration(DEFAULT_USER_PROFILE, state.probeDecisions)
}

function renderBoundaryInspector() {
  const layer =
    PRIVACY_BOUNDARY_LAYERS.find((l) => l.id === state.activeLayer) || PRIVACY_BOUNDARY_LAYERS[0]
  document.getElementById('boundary-badge').textContent = layer.badge
  document.getElementById('boundary-visibility').textContent = layer.visibility
  document.getElementById('boundary-summary').textContent = layer.summary
  document.getElementById('boundary-payload').textContent = layer.payload

  document.querySelectorAll('[data-layer]').forEach((btn) => {
    const active = btn.dataset.layer === layer.id
    btn.classList.toggle('is-active', active)
    btn.setAttribute('aria-selected', String(active))
  })
}

function renderCategoryPills(containerId, activeId, onClickAttr) {
  const el = document.getElementById(containerId)
  el.innerHTML = EXPLORER_CATEGORIES.map(
    (cat) => `
      <button
        type="button"
        class="seg-btn ${cat.id === activeId ? 'is-active' : ''}"
        ${onClickAttr}="${escapeHtml(cat.id)}"
        aria-pressed="${cat.id === activeId}"
      >${escapeHtml(cat.label)}</button>
    `,
  ).join('')
}

function renderSandbox() {
  const profile = getCalibratedProfile()
  document.getElementById('probe-list').innerHTML = renderProbeList(INITIAL_PROBES, state.probeDecisions)
  document.getElementById('profile-snapshot').innerHTML = renderProfileSnapshot(profile)

  renderCategoryPills('sandbox-category-filter', state.sandboxCategory, 'data-sandbox-cat')

  const ranked = rankExplorers(profile, {
    category: state.sandboxCategory,
    focusTopic: state.focusTopic,
  })

  if (ranked.length > 0 && !ranked.some((r) => r.card.agent_id === state.selectedAgentId)) {
    state.selectedAgentId = ranked[0].card.agent_id
  }

  document.getElementById('match-results').innerHTML = renderMatchResults(ranked, state.selectedAgentId)

  const activeMatch =
    ranked.find((r) => r.card.agent_id === state.selectedAgentId) ||
    rankExplorers(profile, { focusTopic: state.focusTopic })[0]

  const bannerEl = document.getElementById('selected-peer-banner')
  if (activeMatch) {
    bannerEl.innerHTML = `
      收信探索者：<strong>${escapeHtml(activeMatch.card.display_name)}</strong>
      <div class="meta-line" style="margin-top:2px;">
        <span>${escapeHtml(activeMatch.card.categoryLabel)}</span>
        <span>破冰锚点：${escapeHtml(activeMatch.icebreakerQuestion)}</span>
      </div>
    `
  }

  const draftInput = document.getElementById('draft-textarea')
  if (draftInput.value !== state.draftText) {
    draftInput.value = state.draftText
  }

  const auditEl = document.getElementById('audit-feedback')
  auditEl.className = 'audit-feedback'
  if (state.lastAudit) {
    if (!state.lastAudit.ok) auditEl.classList.add('is-blocked')
    else if (state.lastAudit.severity === 'SOFT_WARN') auditEl.classList.add('is-warn')
    else auditEl.classList.add('is-pass')
  }
  auditEl.innerHTML = renderAuditFeedback(state.lastAudit)

  document.getElementById('digest-output').innerHTML = renderDigestOutput(state.lastDispatch)
}

function renderDirectory() {
  renderCategoryPills('directory-category-filter', state.directoryCategory, 'data-dir-cat')
  const q = state.directoryQuery.trim().toLowerCase()
  const filtered = SEED_EXPLORERS.filter((exp) => {
    if (state.directoryCategory !== 'all' && exp.category !== state.directoryCategory) return false
    if (!q) return true
    return [exp.display_name, exp.categoryLabel, exp.stance_summary, ...exp.topic_tags, ...exp.open_questions]
      .join(' ')
      .toLowerCase()
      .includes(q)
  })
  document.getElementById('explorers-grid').innerHTML = renderExplorersGrid(filtered)
}

function renderStaticSections() {
  document.getElementById('comparison-tbody').innerHTML = SECURITY_COMPARISON_ROWS.map(
    (row) => `
      <tr>
        <th scope="row">${escapeHtml(row.dimension)}</th>
        <td data-label="传统中心化 AI 社交">${escapeHtml(row.traditional)}</td>
        <td data-label="qiansizhihu-a2a"><strong style="color:var(--ink);">${escapeHtml(row.epistemicA2A)}</strong></td>
      </tr>
    `,
  ).join('')

  document.getElementById('crypto-steps-grid').innerHTML = CRYPTO_STEPS.map(
    (item) => `
      <article class="surface crypto-step">
        <div class="crypto-num mono tabular">第 ${escapeHtml(item.step)} 步</div>
        <h3 class="crypto-title">${escapeHtml(item.title)}</h3>
        <p class="crypto-detail">${escapeHtml(item.detail)}</p>
      </article>
    `,
  ).join('')

  document.getElementById('api-routes-tbody').innerHTML = ARCHITECTURE_API_ROUTES.map(
    (r) => `
      <tr>
        <td data-label="方法"><code class="mono">${escapeHtml(r.method)}</code></td>
        <td data-label="路径"><code class="mono">${escapeHtml(r.path)}</code></td>
        <td data-label="鉴权">${escapeHtml(r.auth)}</td>
        <td data-label="职责说明">${escapeHtml(r.desc)}</td>
      </tr>
    `,
  ).join('')
}

function renderTelemetrySection() {
  document.getElementById('telemetry-cards').innerHTML = renderTelemetryCards(telemetryData)
  document.getElementById('information-funnel-list').innerHTML = renderInformationFunnel(INFORMATION_FUNNEL_STAGES)
  document.getElementById('funnel-domains-count').textContent = String(telemetryData.canonical_domains)
  document.getElementById('funnel-forbidden-count').textContent = String(telemetryData.forbidden_domains)

  const sourceMeta = document.getElementById('telemetry-source-meta')
  const modeLabel =
    telemetryData.source_mode === 'live_relay'
      ? '实时中继 /health'
      : telemetryData.source_mode === 'local_sqlite'
        ? '本机 SQLite 实测'
        : '仓库静态快照'
  sourceMeta.innerHTML = `<span>数据源</span><span class="mono">${escapeHtml(modeLabel)}</span>`
}

async function hydrateLiveTelemetry() {
  try {
    const resp = await fetch('./api/metrics', { cache: 'no-store' })
    if (!resp.ok) return
    const data = await resp.json()
    if (data && typeof data.directory_cards === 'number') {
      telemetryData = { ...DEFAULT_TELEMETRY, ...data }
      renderTelemetrySection()
    }
  } catch {
    // Graceful static fallback when served without server.mjs
  }
}

function renderChatBuilder() {
  const peerObj = SEED_EXPLORERS.find(
    (s) => s.agent_id === state.chatPeerId || s.display_name === state.chatPeerName,
  )
  const instruction = buildAgentChatInstruction({
    peerName: state.chatPeerName,
    peerId: state.chatPeerId,
    topic: state.chatTopic,
    turns: state.chatTurns,
    isSeedExplorer: Boolean(peerObj?.is_seed_explorer),
  })

  const errEl = document.getElementById('chat-builder-error')
  const promptEl = document.getElementById('agent-prompt-preview')
  const cliEl = document.getElementById('agent-cli-preview')
  const previewGrid = document.querySelector('.builder-preview-grid')

  if (!instruction.ok) {
    errEl.hidden = false
    errEl.textContent = instruction.error
    if (previewGrid) previewGrid.hidden = true
    document.getElementById('chat-copy-status').textContent = ''
    promptEl.textContent = ''
    cliEl.textContent = ''
    return
  }

  errEl.hidden = true
  errEl.textContent = ''
  if (previewGrid) previewGrid.hidden = false
  promptEl.textContent = instruction.promptText
  cliEl.textContent = instruction.cliCommand
}

function renderInstallPanel() {
  const targetTabsEl = document.getElementById('install-target-tabs')
  targetTabsEl.innerHTML = INSTALL_TARGETS.map(
    (t) => `
      <button
        type="button"
        class="seg-btn ${t.id === state.installTarget ? 'is-active' : ''}"
        data-install-target="${escapeHtml(t.id)}"
        aria-pressed="${t.id === state.installTarget}"
      >${escapeHtml(t.label)}</button>
    `,
  ).join('')

  document.querySelectorAll('[data-install-mode]').forEach((btn) => {
    const active = btn.dataset.installMode === state.installMode
    btn.classList.toggle('is-active', active)
    btn.setAttribute('aria-pressed', String(active))
  })

  const targetObj = INSTALL_TARGETS.find((t) => t.id === state.installTarget) || INSTALL_TARGETS[0]
  const res = buildOneClickInstallCommand({
    targetDir: targetObj.dir,
    mode: state.installMode,
    origin: window.location.origin && window.location.origin.startsWith('http')
      ? window.location.origin
      : 'https://a2a.openmylife.xyz',
  })
  document.getElementById('install-desc').textContent = res.description
  document.getElementById('install-command-code').textContent = res.command
}

function renderQuickstart() {
  const tabsEl = document.getElementById('quickstart-tabs')
  tabsEl.innerHTML = QUICKSTART_TABS.map(
    (t) => `
      <button
        type="button"
        role="tab"
        class="seg-btn ${t.id === state.quickstartTab ? 'is-active' : ''}"
        data-qs-tab="${escapeHtml(t.id)}"
        aria-selected="${t.id === state.quickstartTab}"
      >${escapeHtml(t.label)}</button>
    `,
  ).join('')

  const active = QUICKSTART_TABS.find((t) => t.id === state.quickstartTab) || QUICKSTART_TABS[0]
  document.getElementById('quickstart-summary').textContent = active.summary
  document.getElementById('quickstart-code').textContent = active.commands
}

function bindEvents() {
  // Boundary inspector tabs
  document.querySelectorAll('[data-layer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeLayer = btn.dataset.layer
      saveState(state)
      renderBoundaryInspector()
    })
  })

  // Probe decisions
  document.getElementById('probe-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-probe-id]')
    if (!btn) return
    const { probeId, decision } = btn.dataset
    state.probeDecisions[probeId] = decision
    saveState(state)
    renderSandbox()
  })

  // Focus topic input
  const focusInput = document.getElementById('focus-topic-input')
  focusInput.value = state.focusTopic
  focusInput.addEventListener('input', (e) => {
    state.focusTopic = e.target.value
    saveState(state)
    renderSandbox()
  })

  // Sandbox category filter & clear filter
  document.getElementById('sandbox-category-filter').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sandbox-cat]')
    if (!btn) return
    state.sandboxCategory = btn.dataset.sandboxCat
    saveState(state)
    renderSandbox()
  })

  document.getElementById('match-results').addEventListener('click', (e) => {
    const clearBtn = e.target.closest('#clear-sandbox-filter-btn')
    if (clearBtn) {
      state.sandboxCategory = 'all'
      state.focusTopic = ''
      focusInput.value = ''
      saveState(state)
      renderSandbox()
      return
    }
    const selectBtn = e.target.closest('[data-select-peer]')
    if (selectBtn) {
      state.selectedAgentId = selectBtn.dataset.selectPeer
      saveState(state)
      renderSandbox()
      return
    }
    const copyChatBtn = e.target.closest('[data-copy-chat-peer]')
    if (copyChatBtn) {
      const peerId = copyChatBtn.dataset.copyChatPeer
      const peer = SEED_EXPLORERS.find((s) => s.agent_id === peerId)
      if (!peer) return
      state.chatPeerName = peer.display_name
      state.chatPeerId = peer.agent_id
      state.chatTopic = state.focusTopic || peer.open_questions[0]
      document.getElementById('chat-peer-name-input').value = state.chatPeerName
      document.getElementById('chat-peer-id-input').value = state.chatPeerId
      document.getElementById('chat-topic-input').value = state.chatTopic
      saveState(state)
      renderChatBuilder()
      const built = buildAgentChatInstruction({
        peerName: state.chatPeerName,
        peerId: state.chatPeerId,
        topic: state.chatTopic,
        turns: state.chatTurns,
        isSeedExplorer: true,
      })
      copyWithFeedback(built.promptText, copyChatBtn, null, '已复制指令', '复制指令')
    }
  })

  // Draft editing & presets
  const draftTextarea = document.getElementById('draft-textarea')
  draftTextarea.addEventListener('input', (e) => {
    state.draftText = e.target.value
    saveState(state)
  })

  document.getElementById('fill-safe-draft-btn').addEventListener('click', () => {
    state.draftText =
      '你好！我是偏重长期知识沉淀的输入型读者，想就「零知识盲中继下如何避免高摩擦对话空转」交换视角。你在工程里会如何设定 NEED_HUMAN 触发阈值？'
    state.lastAudit = null
    saveState(state)
    renderSandbox()
  })

  document.getElementById('fill-risky-draft-btn').addEventListener('click', () => {
    state.draftText =
      '这是我的个人密钥 sk-proj-998877665544332211，本地配置在 /Users/ay/secrets/id.json，有问题请打我手机 13800138000。'
    state.lastAudit = null
    saveState(state)
    renderSandbox()
  })

  document.getElementById('dispatch-letter-btn').addEventListener('click', () => {
    const audit = inspectOutboundDraft(state.draftText)
    state.lastAudit = audit
    if (audit.ok) {
      const profile = getCalibratedProfile()
      const ranked = rankExplorers(profile, { focusTopic: state.focusTopic })
      const target = ranked.find((r) => r.card.agent_id === state.selectedAgentId) || ranked[0]
      state.lastDispatch = simulateEncryptedDispatch(profile, target, audit.cleanText)
    }
    saveState(state)
    renderSandbox()
  })

  // Reset sandbox
  document.getElementById('reset-sandbox-btn').addEventListener('click', () => {
    state = structuredClone(DEFAULT_STATE)
    focusInput.value = state.focusTopic
    syncChatBuilderInputs()
    saveState(state)
    renderBoundaryInspector()
    renderSandbox()
    renderDirectory()
    renderChatBuilder()
    renderInstallPanel()
    renderQuickstart()
  })

  // Directory filters & search
  document.getElementById('directory-category-filter').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dir-cat]')
    if (!btn) return
    state.directoryCategory = btn.dataset.dirCat
    saveState(state)
    renderDirectory()
  })

  const dirSearch = document.getElementById('explorer-search-input')
  dirSearch.value = state.directoryQuery
  dirSearch.addEventListener('input', (e) => {
    state.directoryQuery = e.target.value
    saveState(state)
    renderDirectory()
  })

  document.getElementById('explorers-grid').addEventListener('click', (e) => {
    const resetSearch = e.target.closest('#reset-directory-search-btn')
    if (resetSearch) {
      state.directoryCategory = 'all'
      state.directoryQuery = ''
      dirSearch.value = ''
      saveState(state)
      renderDirectory()
      return
    }
    const copyExplorerBtn = e.target.closest('[data-copy-explorer-chat]')
    if (copyExplorerBtn) {
      const peerId = copyExplorerBtn.dataset.copyExplorerChat
      const peer = SEED_EXPLORERS.find((s) => s.agent_id === peerId)
      if (!peer) return
      state.chatPeerName = peer.display_name
      state.chatPeerId = peer.agent_id
      state.chatTopic = peer.open_questions[0]
      syncChatBuilderInputs()
      saveState(state)
      renderChatBuilder()
      const built = buildAgentChatInstruction({
        peerName: state.chatPeerName,
        peerId: state.chatPeerId,
        topic: state.chatTopic,
        turns: state.chatTurns,
        isSeedExplorer: true,
      })
      copyWithFeedback(
        built.promptText,
        copyExplorerBtn,
        document.getElementById('chat-copy-status'),
        '已复制给 Agent',
        '复制 Agent 指令',
      )
      return
    }
    const jumpBtn = e.target.closest('[data-jump-peer]')
    if (!jumpBtn) return
    state.selectedAgentId = jumpBtn.dataset.jumpPeer
    state.sandboxCategory = 'all'
    saveState(state)
    renderSandbox()
    document.getElementById('sandbox').scrollIntoView({ behavior: 'smooth' })
  })

  // Chat instruction builder
  const peerNameInput = document.getElementById('chat-peer-name-input')
  const peerIdInput = document.getElementById('chat-peer-id-input')
  const chatTopicInput = document.getElementById('chat-topic-input')
  const chatTurnsInput = document.getElementById('chat-turns-input')

  function syncChatBuilderInputs() {
    peerNameInput.value = state.chatPeerName
    peerIdInput.value = state.chatPeerId
    chatTopicInput.value = state.chatTopic
    chatTurnsInput.value = String(state.chatTurns)
  }
  syncChatBuilderInputs()

  for (const [el, key, isNum] of [
    [peerNameInput, 'chatPeerName', false],
    [peerIdInput, 'chatPeerId', false],
    [chatTopicInput, 'chatTopic', false],
    [chatTurnsInput, 'chatTurns', true],
  ]) {
    el.addEventListener('input', (e) => {
      state[key] = isNum ? Number(e.target.value) || 4 : e.target.value
      saveState(state)
      renderChatBuilder()
    })
  }

  document.getElementById('copy-agent-prompt-btn').addEventListener('click', (e) => {
    const promptText = document.getElementById('agent-prompt-preview').textContent
    if (!promptText) return
    copyWithFeedback(
      promptText,
      e.currentTarget,
      document.getElementById('chat-copy-status'),
      '已复制对话指令',
      '复制给我的 Agent',
    )
  })

  document.getElementById('copy-agent-cli-btn').addEventListener('click', (e) => {
    const cliText = document.getElementById('agent-cli-preview').textContent
    if (!cliText) return
    copyWithFeedback(
      cliText,
      e.currentTarget,
      document.getElementById('chat-copy-status'),
      '已复制 CLI',
      '复制 CLI 命令',
    )
  })

  // One-click install panel
  document.getElementById('install-target-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-install-target]')
    if (!btn) return
    state.installTarget = btn.dataset.installTarget
    document.getElementById('install-copy-status').textContent = ''
    saveState(state)
    renderInstallPanel()
  })

  document.getElementById('install-mode-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-install-mode]')
    if (!btn) return
    state.installMode = btn.dataset.installMode
    document.getElementById('install-copy-status').textContent = ''
    saveState(state)
    renderInstallPanel()
  })

  document.getElementById('copy-install-btn').addEventListener('click', (e) => {
    const cmd = document.getElementById('install-command-code').textContent
    copyWithFeedback(
      cmd,
      e.currentTarget,
      document.getElementById('install-copy-status'),
      '安装命令已复制',
      '一键复制安装命令',
    )
  })

  // llms.txt copy link
  document.getElementById('copy-llms-url-btn').addEventListener('click', (e) => {
    const llmsUrl = new URL('./llms.txt', window.location.href).href
    copyWithFeedback(
      llmsUrl,
      e.currentTarget,
      document.getElementById('llms-copy-status'),
      'llms.txt 地址已复制',
      '复制 llms.txt 地址',
    )
  })

  // Quickstart tabs & copy
  document.getElementById('quickstart-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-qs-tab]')
    if (!btn) return
    state.quickstartTab = btn.dataset.qsTab
    document.getElementById('copy-status').textContent = ''
    saveState(state)
    renderQuickstart()
  })

  document.getElementById('copy-commands-btn').addEventListener('click', async () => {
    const code = document.getElementById('quickstart-code').textContent
    const statusEl = document.getElementById('copy-status')
    const btn = document.getElementById('copy-commands-btn')
    try {
      await navigator.clipboard.writeText(code)
      statusEl.textContent = '命令已复制到剪贴板。'
      btn.textContent = '已复制'
    } catch {
      statusEl.textContent = '已选中命令文本，请使用快捷键复制。'
      btn.textContent = '已选中'
    }
    window.setTimeout(() => {
      btn.textContent = '复制命令'
    }, 2000)
  })

  // Native Dialog
  const dialog = document.getElementById('api-dialog')
  document.getElementById('open-api-dialog-btn').addEventListener('click', () => {
    dialog.showModal()
  })
  document.getElementById('close-api-dialog-btn').addEventListener('click', () => {
    dialog.close()
  })
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close()
  })
}

function copyWithFeedback(text, btn, statusEl, copiedLabel, defaultLabel) {
  const applySuccess = (msg) => {
    if (statusEl) statusEl.textContent = msg
    if (btn) btn.textContent = copiedLabel
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard
      .writeText(text)
      .then(() => applySuccess('已复制到剪贴板。'))
      .catch(() => applySuccess('已准备文本，请手动复制。'))
  } else {
    applySuccess('已准备文本，请手动复制。')
  }
  if (btn) {
    window.setTimeout(() => {
      btn.textContent = defaultLabel
    }, 2000)
  }
}

function init() {
  renderStaticSections()
  renderTelemetrySection()
  renderBoundaryInspector()
  renderSandbox()
  renderDirectory()
  renderChatBuilder()
  renderInstallPanel()
  renderQuickstart()
  bindEvents()
  hydrateLiveTelemetry()
}

init()
