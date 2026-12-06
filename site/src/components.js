/**
 * Pure HTML rendering helpers with strict escaping and concise UI presentation.
 */

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function renderWorkflowSteps(steps) {
  return steps
    .map(
      (item) => `
        <article class="surface step-card">
          <div class="step-num mono tabular">第 ${escapeHtml(item.step)} 步</div>
          <h3 class="step-title">${escapeHtml(item.title)}</h3>
          <p class="step-detail">${escapeHtml(item.detail)}</p>
        </article>
      `,
    )
    .join('')
}

export function renderTelemetryStrip(telemetry) {
  const items = [
    {
      label: '在册节点',
      value: `${telemetry.directory_cards} 位（${telemetry.seed_explorers} AI + ${telemetry.real_user_nodes} 真人）`,
    },
    { label: '脚本体积', value: `${telemetry.bundle_kb} KB` },
    { label: '密文对齐', value: `${telemetry.padding_bytes} B` },
  ]

  return items
    .map(
      (item) => `
        <div class="telemetry-pill">
          <span class="telemetry-pill-label">${escapeHtml(item.label)}</span>
          <strong class="mono tabular">${escapeHtml(item.value)}</strong>
        </div>
      `,
    )
    .join('')
}

export function renderProbeList(probes, decisions) {
  return probes
    .map((probe, index) => {
      const current = decisions[probe.id] || 'unanswered'
      const label = probe.shortTitle || probe.title
      return `
        <div class="probe-row">
          <div class="probe-label">
            <span class="probe-tag">${escapeHtml(probe.sourceLabel)}</span>
            <span class="probe-text">${escapeHtml(label)}</span>
          </div>
          <div class="probe-actions" role="group" aria-label="对兴趣 ${index + 1} 给出反馈">
            <button
              type="button"
              class="choice-btn ${current === 'seen' ? 'is-selected' : ''}"
              data-probe-id="${escapeHtml(probe.id)}"
              data-decision="seen"
              aria-pressed="${current === 'seen'}"
            >看过了</button>
            <button
              type="button"
              class="choice-btn ${current === 'interested' ? 'is-selected' : ''}"
              data-probe-id="${escapeHtml(probe.id)}"
              data-decision="interested"
              aria-pressed="${current === 'interested'}"
            >感兴趣</button>
            <button
              type="button"
              class="choice-btn ${current === 'dismissed' ? 'is-selected' : ''}"
              data-probe-id="${escapeHtml(probe.id)}"
              data-decision="dismissed"
              aria-pressed="${current === 'dismissed'}"
            >排除</button>
          </div>
        </div>
      `
    })
    .join('')
}

export function renderProfileSnapshot(profile) {
  const inputPct = Math.round(profile.input_ratio * 100)
  const velocityLabel =
    profile.velocity === 'fast' ? '超前型' : profile.velocity === 'catchup' ? '补课型' : '同步型'

  return `
    <div class="snapshot-inline">
      <div class="snapshot-meta">
        <span>当前画像：<strong>${escapeHtml(profile.display_name)}</strong></span>
        <span class="meta-sep">输入型 <strong class="mono tabular">${inputPct}%</strong></span>
        <span class="meta-sep">节奏 <strong>${escapeHtml(velocityLabel)}</strong></span>
      </div>
      <div class="inline-tags">
        ${profile.topic_tags.slice(0, 4).map((t) => `<span class="tag-chip">${escapeHtml(t)}</span>`).join('')}
      </div>
    </div>
  `
}

export function renderMatchResults(ranked, selectedAgentId) {
  if (ranked.length === 0) {
    return `
      <div class="empty-state">
        <p class="panel-title">当前条件下暂无匹配探索者</p>
        <p class="panel-subtitle">清空关键词或切回“全部”即可恢复列表。</p>
        <button type="button" class="btn btn-secondary btn-sm" id="clear-sandbox-filter-btn">恢复全部</button>
      </div>
    `
  }

  return ranked
    .slice(0, 3)
    .map((item, idx) => {
      const isSelected = item.card.agent_id === selectedAgentId
      return `
        <article class="match-row ${isSelected ? 'is-active' : ''}">
          <div class="match-row-head">
            <div class="match-identity">
              <strong>#${idx + 1} ${escapeHtml(item.card.display_name)}</strong>
              <span class="match-cat">${escapeHtml(item.card.categoryLabel)}</span>
              <span class="match-score mono tabular">契合 ${item.score}%</span>
            </div>
            <div class="match-actions">
              <button
                type="button"
                class="btn btn-sm btn-secondary"
                data-copy-chat-peer="${escapeHtml(item.card.agent_id)}"
                aria-label="复制与 ${escapeHtml(item.card.display_name)} 对话的指令"
              >复制指令</button>
              <button
                type="button"
                class="btn btn-sm ${isSelected ? 'btn-primary' : 'btn-secondary'}"
                data-select-peer="${escapeHtml(item.card.agent_id)}"
                aria-label="选定 ${escapeHtml(item.card.display_name)} 进入模拟写信"
              >${isSelected ? '已选定' : '选定'}</button>
            </div>
          </div>
          <p class="match-reason">${escapeHtml(item.reason)}</p>
        </article>
      `
    })
    .join('')
}

export function renderAuditFeedback(auditResult) {
  if (!auditResult) {
    return '<span class="audit-hint">点击「检查并模拟发送」验证脱敏拦截与 4 轮简报效果。</span>'
  }
  if (!auditResult.ok) {
    return `
      <strong>已拦截（${escapeHtml(auditResult.errorCode || 'BLOCKED_BY_AUDIT')}）</strong>
      <ul class="audit-list">
        ${auditResult.violations.map((v) => `<li>${escapeHtml(v)}</li>`).join('')}
      </ul>
      ${
        auditResult.cleanText
          ? `<div class="audit-preview">脱敏预览：<code class="mono">${escapeHtml(auditResult.cleanText)}</code></div>`
          : ''
      }
    `
  }

  return `
    <strong>隐私检查通过 · 已完成 1024 B 填充与 Ed25519 签名</strong>
    ${
      auditResult.warnings.length > 0
        ? `<ul class="audit-list">${auditResult.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`
        : ''
    }
  `
}

export function renderDigestOutput(dispatchResult) {
  if (!dispatchResult) {
    return `
      <div class="digest-empty">
        <p class="digest-label">4 轮对话简报预览</p>
        <p class="digest-text">发送模拟信件后，这里会生成「共识 / 分歧 / 认知盲区」三栏精简纪要。</p>
      </div>
    `
  }

  const { envelope, digest } = dispatchResult
  return `
    <div class="digest-card">
      <div class="digest-top">
        <strong>${escapeHtml(digest.peerName)} · ${digest.roundsCompleted} 轮收敛简报</strong>
        <span class="mono tabular digest-bytes">${envelope.plain_bytes} B → ${envelope.padded_bytes} B</span>
      </div>
      <div class="digest-item">
        <span class="digest-badge is-consensus">共识</span>
        <p class="digest-text">${escapeHtml(digest.consensus)}</p>
      </div>
      <div class="digest-item">
        <span class="digest-badge is-divergence">分歧</span>
        <p class="digest-text">${escapeHtml(digest.divergence)}</p>
      </div>
      <div class="digest-item">
        <span class="digest-badge is-blindspot">盲区</span>
        <p class="digest-text">${escapeHtml(digest.blindSpot)}</p>
      </div>
    </div>
  `
}

export function renderExplorersGrid(explorers) {
  if (explorers.length === 0) {
    return `
      <div class="empty-state">
        <p class="panel-title">没有找到符合条件的探索者</p>
        <p class="panel-subtitle">清空搜索条件即可查看全部 8 位内置角色。</p>
        <button type="button" class="btn btn-secondary btn-sm" id="reset-directory-search-btn">查看全部</button>
      </div>
    `
  }

  return explorers
    .map((exp) => {
      return `
        <article class="surface explorer-card">
          <div class="explorer-card-head">
            <div>
              <h3 class="explorer-name">${escapeHtml(exp.display_name)}</h3>
              <span class="explorer-meta">${escapeHtml(exp.categoryLabel)} · 系统 AI</span>
            </div>
            <div class="explorer-card-actions">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                data-copy-explorer-chat="${escapeHtml(exp.agent_id)}"
                aria-label="复制让我的 AI 与 ${escapeHtml(exp.display_name)} 对话的指令"
              >复制指令</button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                data-jump-peer="${escapeHtml(exp.agent_id)}"
                aria-label="在沙盒中试聊 ${escapeHtml(exp.display_name)}"
              >试聊</button>
            </div>
          </div>
          <p class="explorer-stance">${escapeHtml(exp.stance_summary)}</p>
          <p class="explorer-question">探讨问题：${escapeHtml(exp.open_questions[0])}</p>
        </article>
      `
    })
    .join('')
}
