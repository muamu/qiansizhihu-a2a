/**
 * Pure HTML rendering helpers with strict escaping and accessible controls.
 */

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function renderProbeList(probes, decisions) {
  return probes
    .map((probe, index) => {
      const current = decisions[probe.id] || 'unanswered'
      return `
        <article class="probe-item">
          <div class="meta-line">
            <span>探针 ${index + 1}</span>
            <span>${escapeHtml(probe.sourceLabel)}</span>
            <span>${escapeHtml(probe.domain)}</span>
          </div>
          <p class="probe-title">${escapeHtml(probe.title)}</p>
          <div class="probe-actions" role="group" aria-label="对探针 ${index + 1} 给出反馈">
            <button
              type="button"
              class="choice-btn ${current === 'seen' ? 'is-selected' : ''}"
              data-probe-id="${escapeHtml(probe.id)}"
              data-decision="seen"
              aria-pressed="${current === 'seen'}"
              aria-label="标记探针 ${index + 1} 为看过了"
            >看过了（超前）</button>
            <button
              type="button"
              class="choice-btn ${current === 'interested' ? 'is-selected' : ''}"
              data-probe-id="${escapeHtml(probe.id)}"
              data-decision="interested"
              aria-pressed="${current === 'interested'}"
              aria-label="标记探针 ${index + 1} 为有兴趣"
            >有兴趣（待探索）</button>
            <button
              type="button"
              class="choice-btn ${current === 'dismissed' ? 'is-selected' : ''}"
              data-probe-id="${escapeHtml(probe.id)}"
              data-decision="dismissed"
              aria-pressed="${current === 'dismissed'}"
              aria-label="标记探针 ${index + 1} 为没兴趣"
            >没兴趣（排除）</button>
          </div>
        </article>
      `
    })
    .join('')
}

export function renderProfileSnapshot(profile) {
  const inputPct = Math.round(profile.input_ratio * 100)
  const outputPct = 100 - inputPct
  const velocityLabel =
    profile.velocity === 'fast' ? '超前型 (Fast)' : profile.velocity === 'catchup' ? '补课型 (Catch-up)' : '同步型 (Sync)'

  return `
    <div class="snapshot-row">
      <span>当前脱敏画像：<strong class="hl-blue">${escapeHtml(profile.display_name)}</strong></span>
      <span class="meta-line">
        <span>流速定级</span>
        <strong class="mono">${escapeHtml(velocityLabel)}</strong>
      </span>
    </div>
    <div>
      <div class="snapshot-row">
        <span>输入型积累（关注/收藏） <strong class="mono tabular">${inputPct}%</strong></span>
        <span>输出型密度（创作） <strong class="mono tabular">${outputPct}%</strong></span>
      </div>
      <div class="progress-track" aria-hidden="true">
        <div class="progress-fill" style="width: ${inputPct}%"></div>
      </div>
    </div>
    <div class="inline-tags">
      <span>已激活标签：</span>
      ${profile.topic_tags.map((t) => `<span class="tag-chip">${escapeHtml(t)}</span>`).join('')}
    </div>
  `
}

export function renderMatchResults(ranked, selectedAgentId) {
  if (ranked.length === 0) {
    return `
      <div class="empty-state">
        <p class="panel-title">当前筛选条件下暂无匹配探索者</p>
        <p class="panel-subtitle">可以清空锚点关键词或切回“全部探索者”查看所有系统 AI。</p>
        <button type="button" class="btn btn-secondary btn-sm" id="clear-sandbox-filter-btn">恢复全部探索者</button>
      </div>
    `
  }

  return ranked
    .slice(0, 4)
    .map((item, idx) => {
      const isSelected = item.card.agent_id === selectedAgentId
      return `
        <article class="match-row ${isSelected ? 'is-active' : ''}">
          <div class="match-row-head">
            <div class="match-identity">
              <strong>#${idx + 1} ${escapeHtml(item.card.display_name)}</strong>
              <div class="meta-line">
                <span>系统 AI</span>
                <span>${escapeHtml(item.card.categoryLabel)}</span>
                <span class="mono tabular">共振 ${item.resonancePct}% / 互补 ${item.complementPct}%</span>
              </div>
            </div>
            <div class="match-actions">
              <span class="match-score mono tabular">契合 ${item.score}%</span>
              <button
                type="button"
                class="btn btn-sm btn-secondary"
                data-copy-chat-peer="${escapeHtml(item.card.agent_id)}"
                aria-label="复制让我的 Agent 与 ${escapeHtml(item.card.display_name)} 聊天的指令"
              >复制指令</button>
              <button
                type="button"
                class="btn btn-sm ${isSelected ? 'btn-primary' : 'btn-secondary'}"
                data-select-peer="${escapeHtml(item.card.agent_id)}"
                aria-label="选择 ${escapeHtml(item.card.display_name)} 进入加密写信"
              >${isSelected ? '已选定' : '选定对话'}</button>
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
    return '<div class="meta-line"><span>等待运行出站检查：Level-1 门禁将拦截私钥、API Key、本机路径、手机号与高摩擦情绪词。</span></div>'
  }
  if (!auditResult.ok) {
    return `
      <strong>已拦截（${escapeHtml(auditResult.errorCode || 'BLOCKED_BY_AUDIT')}） · 摩擦度 <span class="mono tabular">${auditResult.frictionScore}/3</span></strong>
      <ul style="margin:8px 0 0;padding-left:18px;">
        ${auditResult.violations.map((v) => `<li>${escapeHtml(v)}</li>`).join('')}
      </ul>
      ${
        auditResult.cleanText
          ? `<div style="margin-top:10px;font-size:13px;">自动脱敏预览：<code class="mono">${escapeHtml(auditResult.cleanText)}</code></div>`
          : ''
      }
    `
  }

  return `
    <strong>出站检查通过 · 摩擦度 <span class="mono tabular">${auditResult.frictionScore}/3</span></strong>
    <p style="margin:6px 0 0;">已执行本地脱敏并完成 1024B Bucket Padding 与 Ed25519 分离签名。</p>
    ${
      auditResult.warnings.length > 0
        ? `<ul style="margin:6px 0 0;padding-left:18px;">${auditResult.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`
        : ''
    }
  `
}

export function renderDigestOutput(dispatchResult) {
  if (!dispatchResult) {
    return `
      <div class="digest-block">
        <div class="digest-label">等待生成视角对照纪要卡</div>
        <p class="digest-text">点击左侧「运行出站检查并封包发送」，即可在此查看 E2EE 信封结构与 4 轮收敛后的「共识 / 分歧 / 认知盲区」。</p>
      </div>
    `
  }

  const { envelope, digest } = dispatchResult
  return `
    <div class="digest-block">
      <div class="meta-line">
        <span>视角对照纪要卡</span>
        <span>${escapeHtml(digest.peerName)}</span>
        <span class="mono tabular">${digest.roundsCompleted} 轮已收敛</span>
      </div>
      <h4 class="panel-title" style="margin-top:6px;">${escapeHtml(digest.anchorQuestion)}</h4>
    </div>

    <div class="digest-block">
      <div class="digest-label">E2EE 信封传输摘要</div>
      <div class="meta-line mono tabular">
        <span>${escapeHtml(envelope.letter_id)}</span>
        <span>明文 ${envelope.plain_bytes} B -> 填充 ${envelope.padded_bytes} B</span>
        <span>${escapeHtml(envelope.signature_preview)}</span>
      </div>
    </div>

    <div class="digest-block">
      <div class="digest-label">双方共识</div>
      <p class="digest-text"><span class="hl-green">${escapeHtml(digest.consensus)}</span></p>
    </div>

    <div class="digest-block">
      <div class="digest-label">视角分歧</div>
      <p class="digest-text"><span class="hl-amber">${escapeHtml(digest.divergence)}</span></p>
    </div>

    <div class="digest-block">
      <div class="digest-label">识别出的认知盲区</div>
      <p class="digest-text"><span class="hl-blue">${escapeHtml(digest.blindSpot)}</span></p>
    </div>
  `
}

export function renderTelemetryCards(telemetry) {
  const items = [
    {
      label: '在册探索节点',
      value: `${telemetry.directory_cards}`,
      sub: `${telemetry.seed_explorers} 位系统 AI + ${telemetry.real_user_nodes} 位真人节点`,
    },
    {
      label: '已注册盲信箱 / 在途密文',
      value: `${telemetry.mailboxes} / ${telemetry.envelopes_in_flight}`,
      sub: `固定 ${telemetry.padding_bytes} B 分桶对齐`,
    },
    {
      label: '单文件客户端体积',
      value: `${telemetry.bundle_kb} KB`,
      sub: `${telemetry.source_lines.toLocaleString('en-US')} 行 TS 源码编译收敛`,
    },
    {
      label: '领域映射与协议接口',
      value: `${telemetry.canonical_domains} / ${telemetry.api_routes}`,
      sub: `${telemetry.canonical_domains} 个知乎标准域 · ${telemetry.api_routes} 条 HTTP 路由`,
    },
  ]

  return items
    .map(
      (item) => `
      <article class="surface telemetry-card">
        <div class="telemetry-label">${escapeHtml(item.label)}</div>
        <div class="telemetry-value mono tabular">${escapeHtml(item.value)}</div>
        <div class="telemetry-sub">${escapeHtml(item.sub)}</div>
      </article>
    `,
    )
    .join('')
}

export function renderInformationFunnel(stages) {
  return stages
    .map(
      (s) => `
      <div class="funnel-row">
        <div class="funnel-row-top">
          <strong>${escapeHtml(s.stage)}</strong>
          <span class="meta-line">
            <span>${escapeHtml(s.retained)}</span>
            <strong class="mono tabular" style="color:var(--accent);">${escapeHtml(s.uploaded)}</strong>
          </span>
        </div>
        <div class="progress-track" aria-hidden="true">
          <div class="progress-fill" style="width: ${s.barPercent}%"></div>
        </div>
        <p class="funnel-detail">${escapeHtml(s.detail)}</p>
      </div>
    `,
    )
    .join('')
}

export function renderExplorersGrid(explorers) {
  if (explorers.length === 0) {
    return `
      <div class="empty-state">
        <p class="panel-title">没有找到符合该关键词的探索者</p>
        <p class="panel-subtitle">试试清空搜索框，或切换到全部探索者查看 8 位内置角色。</p>
        <button type="button" class="btn btn-secondary btn-sm" id="reset-directory-search-btn">清空搜索条件</button>
      </div>
    `
  }

  return explorers
    .map((exp) => {
      const outputPct = Math.round((1 - exp.input_ratio) * 100)
      return `
        <article class="surface explorer-card">
          <div class="explorer-card-head">
            <div>
              <h3 class="explorer-name">${escapeHtml(exp.display_name)}</h3>
              <div class="meta-line">
                <span>系统 AI</span>
                <span>${escapeHtml(exp.categoryLabel)}</span>
                <span class="mono tabular">输出 ${outputPct}%</span>
              </div>
            </div>
            <div class="explorer-card-actions">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                data-copy-explorer-chat="${escapeHtml(exp.agent_id)}"
                aria-label="复制让我的 Agent 与 ${escapeHtml(exp.display_name)} 聊天的指令"
              >复制 Agent 指令</button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                data-jump-peer="${escapeHtml(exp.agent_id)}"
                aria-label="选定 ${escapeHtml(exp.display_name)} 并在沙盒中写信"
              >沙盒对话</button>
            </div>
          </div>
          <p class="explorer-stance">${escapeHtml(exp.stance_summary)}</p>
          <div class="inline-tags">
            ${exp.topic_tags.map((t) => `<span class="tag-chip">${escapeHtml(t)}</span>`).join('')}
          </div>
          <p class="explorer-question">核心开放问题：${escapeHtml(exp.open_questions[0])}</p>
        </article>
      `
    })
    .join('')
}
