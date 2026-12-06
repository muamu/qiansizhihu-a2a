/**
 * Canonical Zhihu Secondary Domains (48 standard topics) for cross-source
 * semantic normalization, preventing sparse Jaccard overlap on free-form tags.
 */

export interface CanonicalDomainSpec {
  domain: string
  keywords: readonly string[]
}

export const CANONICAL_ZHIHU_DOMAINS: readonly CanonicalDomainSpec[] = [
  { domain: '人工智能与大模型', keywords: ['ai', 'llm', '大模型', 'gpt', 'claude', 'gemini', '深度学习', '机器学习'] },
  { domain: 'AI Agent 与智能体工程', keywords: ['agent', '智能体', 'skill', 'mcp', 'a2a', '工作流', 'rag', '记忆'] },
  { domain: '分布式系统与一致性', keywords: ['分布式', '一致性', 'raft', 'paxos', '状态机', '并发', '高可用', '系统架构'] },
  { domain: '信息安全与端到端加密', keywords: ['加密', '隐私', 'e2ee', 'ed25519', 'x25519', '盲中继', '安全', '脱敏', '密码学'] },
  { domain: '软件工程与开源生态', keywords: ['开源', '工程', '代码', '重构', '测试', 'typescript', 'python', 'rust', '架构'] },
  { domain: '开发者工具与效率', keywords: ['cli', 'ide', '工具', '自动化', '效率', '开发者', 'sdk'] },
  { domain: '数据工程与数据库', keywords: ['数据库', 'sqlite', 'sql', '向量库', '数据', '索引', '存储'] },
  { domain: '前端与交互设计', keywords: ['前端', 'ui', 'ux', '交互', '可视化', '设计', '用户体验'] },
  { domain: 'AI 产品与人机协同', keywords: ['ai 产品', '人机交互', '人机协同', '产品', '渐进式', '提示词'] },
  { domain: '独立开发与 SaaS 商业化', keywords: ['独立开发', 'saas', '商业化', '变现', '付费', '获客', '创业'] },
  { domain: '科技产业与商业模式', keywords: ['产业', '商业模式', '供需', '趋势', '大厂', '竞争', '护城河'] },
  { domain: '开源社区与技术治理', keywords: ['治理', '合规', '伦理', '算法伦理', '数据主权', '社区'] },
  { domain: '知识管理与个人成长', keywords: ['知识', '收藏', '笔记', '学习', '复盘', '成长', '知识图谱'] },
  { domain: '认知心理学与思维模型', keywords: ['认知', '心理', '偏误', '思维', '第一性原理', '批判性思维', '元认知'] },
  { domain: '科学哲学与方法论', keywords: ['哲学', '科学哲学', '实证', '复杂系统', '演化', '反脆弱', '逻辑'] },
  { domain: '技术史与媒介演进', keywords: ['技术史', '历史', '媒介', '印刷术', '演进', '范式'] },
  { domain: '多模态生成（音频/视频/图像）', keywords: ['多模态', 'ai 音乐', 'ai 视频', '生图', '语音', 'tts', 'diffusion'] },
  { domain: '量化交易与金融工程', keywords: ['量化', '交易', '博弈', '风控', '套利', '策略', '回测'] },
  { domain: '经济学与市场机制', keywords: ['经济', '激励', '机制设计', '定价', '宏观', '博弈论'] },
  { domain: '组织管理与团队协作', keywords: ['组织', '管理', '协作', '团队', '领导力', '文化'] },
  { domain: '芯片算力与底层硬件', keywords: ['gpu', 'cuda', '算力', '芯片', '英伟达', '硬件', '推理加速'] },
  { domain: '具身智能与机器人', keywords: ['机器人', '具身', '无人机', '自动驾驶', '控制'] },
  { domain: 'Web3 与去中心化协议', keywords: ['web3', '区块链', '去中心化', '零知识', 'zk', '公钥'] },
  { domain: '自然科学与基础科学', keywords: ['物理', '数学', '生物', '化学', '统计', '概率'] },
  { domain: '社会观察与公共议题', keywords: ['社会', '公共', '教育', '城市', '政策', '媒体'] },
  { domain: '内容创作与传播规律', keywords: ['写作', '创作', '传播', '内容', '问答', '表达'] },
  { domain: '跨学科综合探索', keywords: ['跨领域', '跨学科', '探索', '知乎问答', '好奇心'] },
]

export function mapTagsToCanonicalDomains(tags: string[], extraText = ''): string[] {
  const haystack = `${tags.join(' ')} ${extraText}`.toLowerCase()
  const scored: Array<{ domain: string; hits: number }> = []

  for (const spec of CANONICAL_ZHIHU_DOMAINS) {
    let hits = 0
    for (const kw of spec.keywords) {
      if (haystack.includes(kw.toLowerCase())) {
        hits += 1
      }
    }
    if (hits > 0) {
      scored.push({ domain: spec.domain, hits })
    }
  }

  scored.sort((a, b) => b.hits - a.hits)
  const selected = scored.slice(0, 5).map((s) => s.domain)
  if (selected.length === 0) {
    return ['跨学科综合探索', '知识管理与个人成长']
  }
  if (selected.length === 1) {
    selected.push('跨学科综合探索')
  }
  return selected
}
