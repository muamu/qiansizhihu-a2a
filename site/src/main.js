/**
 * Main interactive controller for the qiansizhihu-a2a showcase website.
 */
import {
  ARCHITECTURE_API_ROUTES,
  DEFAULT_TELEMETRY,
  EXPLORER_CATEGORIES,
  INITIAL_PROBES,
  PRIVACY_BOUNDARY_LAYERS,
  SEED_EXPLORERS,
  WORKFLOW_STEPS,
} from './data.js'
import {
  applyProbeCalibration,
  buildAgentChatInstruction,
  buildOneClickInstallCommand,
  DEFAULT_USER_PROFILE,
  inspectOutboundDraft,
  rankExplorers,
  simulateEncryptedDispatch,
  SKILLS_CLI_INSTALL_COMMAND,
} from './simulator.js'
import {
  escapeHtml,
  renderAuditFeedback,
  renderDigestOutput,
  renderExplorersGrid,
  renderMatchResults,
  renderProbeList,
  renderProfileSnapshot,
  renderTelemetryStrip,
  renderWorkflowSteps,
} from './components.js'

const STORAGE_KEY = 'zhihu_epistemic_a2a_showcase_v2'
const HELLO_AGENT_PROMPT = '用 qiansizhihu-a2a 帮我找视角互补的人聊聊'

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
    '你好！我是偏重长期知识沉淀的读者，想就如何在不暴露原始收藏历史的前提下，与互补视角做有限回合对照，请教你的实操经验。',
  directoryCategory: 'all',
  directoryQuery: '',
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

function saveState(nextState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState))
  } catch {
    // Ignore storage errors in private contexts
  }
}

let state = loadState()

function getCalibratedProfile() {
  return applyProbeCalibration(DEFAULT_USER_PROFILE, state.probeDecisions)
}

function getCurrentOrigin() {
  return window.location.origin && window.location.origin.startsWith('http')
    ? window.location.origin
    : 'https://a2a.openmylife.xyz'
}

function renderInstallPanel() {
  const res = buildOneClickInstallCommand({
    mode: 'prompt',
    origin: getCurrentOrigin(),
  })
  document.getElementById('npx-install-code').textContent = SKILLS_CLI_INSTALL_COMMAND
  document.getElementById('install-command-code').textContent = res.command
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
      <span>收信探索者：<strong>${escapeHtml(activeMatch.card.display_name)}</strong></span>
      <span class="banner-sub">${escapeHtml(activeMatch.card.categoryLabel)}</span>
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
  document.getElementById('workflow-steps-grid').innerHTML = renderWorkflowSteps(WORKFLOW_STEPS)

  document.getElementById('api-routes-tbody').innerHTML = ARCHITECTURE_API_ROUTES.map(
    (r) => `
      <tr>
        <td data-label="方法"><code class="mono">${escapeHtml(r.method)}</code></td>
        <td data-label="路径"><code class="mono">${escapeHtml(r.path)}</code></td>
        <td data-label="鉴权">${escapeHtml(r.auth)}</td>
        <td data-label="说明">${escapeHtml(r.desc)}</td>
      </tr>
    `,
  ).join('')
}

function renderTelemetrySection() {
  document.getElementById('telemetry-strip').innerHTML = renderTelemetryStrip(telemetryData)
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

function copyWithFeedback(text, btn, statusEl, copiedLabel, defaultLabel) {
  const applySuccess = (msg) => {
    if (statusEl) statusEl.textContent = msg
    if (btn) btn.textContent = copiedLabel
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard
      .writeText(text)
      .then(() => applySuccess('已复制'))
      .catch(() => applySuccess('请手动复制'))
  } else {
    applySuccess('请手动复制')
  }
  if (btn) {
    window.setTimeout(() => {
      btn.textContent = defaultLabel
    }, 2000)
  }
}

function bindEvents() {
  // One-click install copy & quick AI prompt copy
  document.getElementById('copy-npx-install-btn').addEventListener('click', (e) => {
    copyWithFeedback(
      SKILLS_CLI_INSTALL_COMMAND,
      e.currentTarget,
      document.getElementById('install-copy-status'),
      '已复制命令',
      '复制命令',
    )
  })

  document.getElementById('copy-install-btn').addEventListener('click', (e) => {
    const cmd = document.getElementById('install-command-code').textContent
    copyWithFeedback(
      cmd,
      e.currentTarget,
      document.getElementById('install-copy-status'),
      '已复制指令',
      '复制安装指令',
    )
  })

  document.getElementById('copy-hello-prompt-btn').addEventListener('click', (e) => {
    copyWithFeedback(
      HELLO_AGENT_PROMPT,
      e.currentTarget,
      document.getElementById('install-copy-status'),
      '已复制这句话',
      '复制这句话',
    )
  })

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

  // Sandbox category filter & match results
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
      const built = buildAgentChatInstruction({
        peerName: peer.display_name,
        peerId: peer.agent_id,
        topic: state.focusTopic || peer.open_questions[0],
        turns: 4,
        isSeedExplorer: true,
        origin: getCurrentOrigin(),
      })
      copyWithFeedback(built.promptText, copyChatBtn, null, '已复制', '复制指令')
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
      '你好！我想就「如何在不暴露历史收藏的前提下，与互补视角做高效对照」请教你的实操取舍。'
    state.lastAudit = null
    saveState(state)
    renderSandbox()
  })

  document.getElementById('fill-risky-draft-btn').addEventListener('click', () => {
    state.draftText =
      '我的密钥 sk-proj-998877665544332211 在 /Users/ay/secrets/id.json，有问题请打我手机 13800138000。'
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
    saveState(state)
    renderBoundaryInspector()
    renderSandbox()
    renderDirectory()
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
      const built = buildAgentChatInstruction({
        peerName: peer.display_name,
        peerId: peer.agent_id,
        topic: peer.open_questions[0],
        turns: 4,
        isSeedExplorer: true,
        origin: getCurrentOrigin(),
      })
      copyWithFeedback(
        built.promptText,
        copyExplorerBtn,
        null,
        '已复制',
        '复制指令',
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

  // Native Dialog (Header & Footer triggers)
  const dialog = document.getElementById('api-dialog')
  const openDialog = () => dialog.showModal()
  document.getElementById('open-api-dialog-btn').addEventListener('click', openDialog)
  document.getElementById('footer-api-btn').addEventListener('click', openDialog)
  document.getElementById('close-api-dialog-btn').addEventListener('click', () => {
    dialog.close()
  })
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close()
  })
}

function init() {
  renderStaticSections()
  renderTelemetrySection()
  renderInstallPanel()
  renderBoundaryInspector()
  renderSandbox()
  renderDirectory()
  bindEvents()
  hydrateLiveTelemetry()
}

init()
