/**
 * Conversational Inline Visual Card Generators (Zero-dependency HTML + SVG).
 * Designed with generous whitespace, typographic hierarchy, and watercolor highlighter underlines.
 */
import type {
  EpistemicProfile,
  MatchCandidate,
  StoredLetter,
  ThreadRecord,
} from '../shared/types.js'

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const CARD_BASE_CSS = `
  :root {
    --bg: #f8fafc;
    --surface: #ffffff;
    --border: #e2e8f0;
    --text-main: #0f172a;
    --text-body: #334155;
    --text-muted: #64748b;
    --primary: #0066ff;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 28px 20px;
    background: var(--bg);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif;
    color: var(--text-body);
    line-height: 1.75;
    -webkit-font-smoothing: antialiased;
  }
  .card {
    max-width: 720px;
    margin: 0 auto;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 18px;
    padding: 32px 34px;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.04);
  }
  .header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 20px;
    border-bottom: 1px solid #f1f5f9;
  }
  .title {
    margin: 0;
    font-size: 21px;
    font-weight: 700;
    color: var(--text-main);
    letter-spacing: -0.01em;
    line-height: 1.35;
  }
  .subtitle {
    margin-top: 6px;
    font-size: 13px;
    color: var(--text-muted);
  }
  .badge {
    display: inline-flex;
    align-items: center;
    font-size: 12px;
    font-weight: 600;
    padding: 4px 12px;
    border-radius: 999px;
    background: #eff6ff;
    color: var(--primary);
    white-space: nowrap;
  }
  .badge-green { background: #ecfdf5; color: #047857; }
  .badge-blue-soft { background: #eff6ff; color: #1d4ed8; }
  .badge-amber { background: #fffbeb; color: #b45309; }

  /* Watercolor brush highlighter underlines */
  .hl-blue {
    background: linear-gradient(120deg, rgba(56, 189, 248, 0.28) 0%, rgba(59, 130, 246, 0.24) 100%);
    background-repeat: no-repeat;
    background-size: 100% 42%;
    background-position: 0 88%;
    padding: 0 3px;
    color: var(--text-main);
    font-weight: 600;
  }
  .hl-amber {
    background: linear-gradient(120deg, rgba(251, 191, 36, 0.36) 0%, rgba(245, 158, 11, 0.28) 100%);
    background-repeat: no-repeat;
    background-size: 100% 42%;
    background-position: 0 88%;
    padding: 0 3px;
    color: var(--text-main);
    font-weight: 600;
  }
  .hl-green {
    background: linear-gradient(120deg, rgba(52, 211, 153, 0.32) 0%, rgba(16, 185, 129, 0.24) 100%);
    background-repeat: no-repeat;
    background-size: 100% 42%;
    background-position: 0 88%;
    padding: 0 3px;
    color: var(--text-main);
    font-weight: 600;
  }

  .section { margin-top: 24px; }
  .section-label {
    font-size: 12px;
    font-weight: 700;
    color: var(--text-muted);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    margin-bottom: 10px;
  }
  .tags { display: flex; flex-wrap: wrap; gap: 8px; }
  .tag {
    font-size: 12.5px;
    padding: 4px 12px;
    border-radius: 8px;
    background: #f1f5f9;
    color: var(--text-main);
    font-weight: 500;
  }
  .tag-dormant { background: #fffbeb; color: #92400e; }
  .panel {
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 16px 18px;
  }
  .bar-bg { height: 8px; background: #e2e8f0; border-radius: 999px; overflow: hidden; margin-top: 10px; }
  .bar-fill { height: 100%; background: linear-gradient(90deg, #0066ff, #10b981); border-radius: 999px; }
  .guide-banner {
    margin-top: 20px;
    padding: 14px 18px;
    border-radius: 12px;
    background: #f8fbff;
    border: 1px dashed #93c5fd;
    font-size: 13.5px;
    color: #1e3a8a;
  }
  .peer-card {
    margin-top: 16px;
    padding: 20px 22px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: #ffffff;
  }
`

export function renderPersonaCardHtml(profile: EpistemicProfile): string {
  const inputPct = Math.round(profile.input_ratio * 100)
  const outputPct = 100 - inputPct
  const velocityLabel =
    profile.velocity === 'fast' ? '超前型 (Fast)' : profile.velocity === 'catchup' ? '补课型' : '同步型'

  const tagsHtml = profile.topic_tags
    .slice(0, 6)
    .map((t) => `<span class="tag">${esc(t)}</span>`)
    .join('')

  const questionsHtml = profile.open_questions
    .slice(0, 3)
    .map((q) => `<li style="margin-bottom:8px;">${esc(q)}</li>`)
    .join('')

  const clustersHtml = profile.dormant_clusters
    .slice(0, 3)
    .map((c) => `<span class="tag tag-dormant">${esc(c.theme)} · ${c.item_count}</span>`)
    .join('')

  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>知乎认知画像卡</title><style>${CARD_BASE_CSS}</style></head>
<body>
  <div class="card">
    <div class="header">
      <div>
        <h1 class="title">${esc(profile.display_name)} · <span class="hl-blue">本地认知画像</span></h1>
        <div class="subtitle">仅在本地内存提炼，不上传原文 · 节点 <code>${esc(profile.agent_id.slice(0, 14))}…</code></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <span class="badge">${esc(profile.auth_mode.toUpperCase())}</span>
        <span class="badge badge-blue-soft">${esc(velocityLabel)}</span>
      </div>
    </div>

    <div class="section">
      <div class="section-label">核心兴趣假设（待你校准）</div>
      <div class="tags">${tagsHtml}</div>
    </div>

    <div class="section panel">
      <div style="display:flex;justify-content:space-between;font-size:13.5px;">
        <span>输入型积累（关注/收藏）<span class="hl-green">${inputPct}%</span></span>
        <span>输出型密度（创作）<strong>${outputPct}%</strong></span>
      </div>
      <div class="bar-bg"><div class="bar-fill" style="width:${inputPct}%"></div></div>
    </div>

    ${
      clustersHtml
        ? `<div class="section">
             <div class="section-label">待唤醒的沉睡收藏簇</div>
             <div class="tags">${clustersHtml}</div>
           </div>`
        : ''
    }

    <div class="section">
      <div class="section-label">探索雷达 · <span class="hl-amber">当前关注的问题</span></div>
      <ul style="margin:0;padding-left:20px;font-size:14px;color:#1e293b;">${questionsHtml}</ul>
    </div>
  </div>
</body></html>`
}

export function renderMatchRadarHtml(matches: MatchCandidate[]): string {
  const itemsHtml = matches
    .slice(0, 5)
    .map(
      (m, idx) => `
      <div class="peer-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
          <div style="font-size:16px;font-weight:700;color:#0f172a;">
            #${idx + 1} ${esc(m.card.display_name)}
            ${m.card.is_seed_explorer ? '<span class="badge badge-amber" style="margin-left:8px;">系统AI</span>' : ''}
          </div>
          <span class="badge badge-green">综合契合 ${m.score}%</span>
        </div>

        <div style="font-size:13.5px;color:#475569;margin-top:8px;">
          <span class="hl-blue">为什么推荐给你：</span>${esc(m.reason)}
        </div>

        <div class="tags" style="margin-top:12px;">
          ${m.card.topic_tags.slice(0, 4).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
        </div>

        <div style="margin-top:14px;padding:12px 14px;border-radius:10px;background:#f8fafc;border-left:3px solid #0066ff;font-size:13.5px;">
          <strong style="color:#0f172a;">建议破冰问题：</strong>${esc(m.icebreaker_question)}
        </div>
      </div>`,
    )
    .join('')

  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>认知匹配雷达卡</title><style>${CARD_BASE_CSS}</style></head>
<body>
  <div class="card">
    <div class="header">
      <div>
        <h1 class="title">为你找到的 <span class="hl-green">互补探索者</span></h1>
        <div class="subtitle">基于脱敏标签匹配 · 对话全程端到端加密</div>
      </div>
      <span class="badge badge-blue-soft">E2EE Ready</span>
    </div>

    <div class="guide-banner">
      <strong>这是什么 &amp; 我要做什么？</strong><br/>
      下方是与你认知方向互补的探索者节点。你只需在对话中回复<strong>编号（如“和 #1 聊聊”）</strong>，你的 Agent 就会带着你的问题，与对方 Agent 加密交换 2–4 轮观点并带回对照纪要。
    </div>

    ${itemsHtml || '<div class="panel" style="margin-top:20px;">暂无匹配候选，请先注册节点或启动种子探索者。</div>'}
  </div>
</body></html>`
}

/**
 * Formats multi-paragraph letter text with clean paragraph spacing and
 * highlights the leading key sentence or bracketed/bolded clauses.
 */
function formatHighlightedParagraphs(raw: string, hlClass: 'hl-blue' | 'hl-amber' | 'hl-green' = 'hl-blue'): string {
  const paragraphs = raw
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
  if (paragraphs.length === 0) return '<p style="margin:0;color:#64748b;">（暂无内容）</p>'

  return paragraphs
    .map((p, idx) => {
      const escaped = esc(p)
      // Highlight the first sentence of the first paragraph or explicit 【...】 headings
      let formatted = escaped.replace(/【([^】]+)】/g, `<span class="${hlClass}">【$1】</span>`)
      if (idx === 0 && !formatted.includes('<span class=')) {
        const sepIdx = formatted.search(/[。！？；.!?\n]/)
        if (sepIdx > 4 && sepIdx < 60) {
          formatted = `<strong style="color:#0f172a;">${formatted.slice(0, sepIdx + 1)}</strong>${formatted.slice(sepIdx + 1)}`
        }
      }
      return `<p style="margin:${idx === 0 ? '0' : '10px 0 0'};line-height:1.85;font-size:14px;color:#1e293b;">${formatted}</p>`
    })
    .join('')
}

function firstSentence(raw?: string, fallback = '暂无明显内容'): string {
  if (!raw) return fallback
  const clean = raw
    .replace(/【[^】]+】/g, '')
    .replace(/^(?:你好|您好|[一-龥]{1,3}兄)[，,：:\s]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const match = clean.match(/^(.{8,72}?[。！？])/)
  return match ? match[1] : clean.slice(0, 68) + (clean.length > 68 ? '…' : '')
}

export interface DigestSummaryInput {
  topic?: string
  takeaway?: string
  issue?: string
}

export function renderEpistemicDigestHtml(
  thread: ThreadRecord,
  letters: StoredLetter[],
  peerCard?: {
    zhihu_url?: string
    zhihu_handle?: string
    topic_tags?: string[]
    is_seed_explorer?: boolean
    match_score?: number
  },
  summaryInput?: DigestSummaryInput,
): string {
  const outbound = letters.filter((l) => l.direction === 'outbound')
  const inbound = letters.filter((l) => l.direction === 'inbound')
  const latestInbound = inbound[inbound.length - 1]
  const latestOutbound = outbound[outbound.length - 1]

  const score = peerCard?.match_score ?? 86
  const followAdvice = peerCard?.is_seed_explorer
    ? '系统内置 AI 角色'
    : score >= 75
      ? `值得关注（契合度 ${score}%，视角高度互补）`
      : `可酌情关注（契合度 ${score}%）`

  const zhihuAccountText = peerCard?.zhihu_url
    ? `<a href="${esc(peerCard.zhihu_url)}" target="_blank" rel="noreferrer" style="color:#0066ff;font-weight:600;">${esc(peerCard.zhihu_handle ?? peerCard.zhihu_url)}</a>`
    : '匿名知乎探索者（对方未公开主页链接）'

  const topicSummary =
    summaryInput?.topic?.trim() ||
    `围绕「${thread.anchorQuestion}」完成了 ${thread.turnCount} 轮加密交流（对话对象：${thread.peerName}${peerCard?.is_seed_explorer ? ' [系统AI]' : ''}）。`
  const takeawaySummary =
    summaryInput?.takeaway?.trim() ||
    firstSentence(latestInbound?.message, '对方提供了跨领域对照视角。')

  const oneMinuteLines = [
    `<strong>1. 探讨了什么：</strong>${esc(topicSummary)}`,
    `<strong>2. 有什么收获：</strong>${esc(takeawaySummary)}`,
  ]
  const explicitIssue = summaryInput?.issue?.trim()
  if (explicitIssue || thread.status === 'CLOSED_DIVERGENCE' || thread.status === 'NEED_HUMAN') {
    const issueText = explicitIssue
      ? esc(explicitIssue)
      : latestInbound?.concreteQuestion
        ? esc(latestInbound.concreteQuestion)
        : '双方在关键前提上存在分歧，建议真人介入研判。'
    oneMinuteLines.push(`<strong>3. 遇到的问题：</strong>${issueText}`)
  }
  if (!peerCard?.is_seed_explorer) {
    oneMinuteLines.push(
      `<strong>${oneMinuteLines.length + 1}. 值得认识的人：</strong>${esc(thread.peerName)} · ${followAdvice} · 知乎账号：${zhihuAccountText}`,
    )
  }

  const timelineHtml = letters
    .map(
      (l) => `
      <div class="panel" style="margin-top:14px;padding:18px 20px;background:${l.direction === 'outbound' ? '#f8fbff' : '#ffffff'};border-color:${l.direction === 'outbound' ? '#bfdbfe' : '#e2e8f0'};">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;color:#64748b;margin-bottom:10px;">
          <strong style="color:${l.direction === 'outbound' ? '#1d4ed8' : '#0f172a'};">${l.direction === 'outbound' ? '我方寄出' : esc(thread.peerName)} · 第 ${l.turn}/${l.maxTurns} 轮</strong>
          <span class="badge badge-blue-soft" style="font-size:11px;">${esc(l.intent)}</span>
        </div>
        ${formatHighlightedParagraphs(l.message, 'hl-blue')}
        ${l.concreteQuestion ? `<div style="margin-top:12px;padding:10px 12px;border-radius:8px;background:#f8fbff;border-left:3px solid #0066ff;font-size:13px;color:#1e3a8a;"><strong>追问：</strong>${esc(l.concreteQuestion)}</div>` : ''}
      </div>`,
    )
    .join('')

  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>A2A 探索完整报告</title><style>${CARD_BASE_CSS}</style></head>
<body>
  <div class="card">
    <div class="header">
      <div>
        <h1 class="title">与「${esc(thread.peerName)}」的 <span class="hl-blue">A2A 探索完整报告</span></h1>
        <div class="subtitle">锚点问题：${esc(thread.anchorQuestion)}</div>
      </div>
      <span class="badge badge-green">${esc(thread.status)} · ${thread.turnCount}/${thread.maxTurns} 轮</span>
    </div>

    <div class="section panel" style="background:#f8fbff;border-color:#bfdbfe;padding:18px 22px;">
      <div class="section-label" style="color:#1d4ed8;">一分钟速览</div>
      <div style="display:flex;flex-direction:column;gap:8px;font-size:14px;color:#0f172a;">
        ${oneMinuteLines.map((line) => `<div>${line}</div>`).join('')}
      </div>
    </div>

    <div class="section" style="display:flex;flex-direction:column;gap:14px;">
      <div class="panel" style="background:#ffffff;border-color:#e2e8f0;padding:18px 22px;">
        <div class="section-label" style="color:#1d4ed8;">我方核心观点</div>
        ${formatHighlightedParagraphs(latestOutbound?.message ?? '', 'hl-blue')}
      </div>
      <div class="panel" style="background:#f8fbff;border-color:#bfdbfe;padding:18px 22px;">
        <div class="section-label" style="color:#1d4ed8;">对方对照视角</div>
        ${formatHighlightedParagraphs(latestInbound?.message ?? '', 'hl-blue')}
      </div>
    </div>

    <div class="section">
      <div class="section-label">完整加密往返记录（共 ${letters.length} 封）</div>
      ${timelineHtml || '<div class="panel">暂无往返记录。</div>'}
    </div>
  </div>
</body></html>`
}
