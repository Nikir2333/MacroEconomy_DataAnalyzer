'use strict';

// Investor-relevant concepts watched in the three-platform hot search boards.
//
// Purpose: this is an *observation* layer for retail attention, not a trading
// signal. When a speculative concept (gold, silver, Nvidia, ...) suddenly
// occupies top slots on several platforms at once, it often coincides with a
// crowded / euphoric phase. The dictionary is deliberately editable: add or
// remove keywords here and the weekly scores rebuild from stored snapshots.

export type ConceptCategory =
  | 'precious-metal'
  | 'tech'
  | 'energy'
  | 'macro'
  | 'consumer';

export interface ConceptDef {
  id: string;
  label: string;
  category: ConceptCategory;
  /** True for themes that tend to become retail-euphoric (fever watchlist). */
  speculative: boolean;
  /** Substring (CJK) or whole-word (ASCII) matches against a hot-search title. */
  keywords: string[];
}

export const CONCEPTS: ConceptDef[] = [
  {
    id: 'gold',
    label: '黄金',
    category: 'precious-metal',
    speculative: true,
    keywords: ['黄金', '金价', '金条', '现货黄金', '伦敦金', '金饰'],
  },
  {
    id: 'silver',
    label: '白银',
    category: 'precious-metal',
    speculative: true,
    keywords: ['白银', '银价', '现货白银', '银饰'],
  },
  {
    id: 'nvidia',
    label: '英伟达',
    category: 'tech',
    speculative: true,
    keywords: ['英伟达', 'NVIDIA', '黄仁勋', 'GPU', '显卡'],
  },
  {
    id: 'ai',
    label: 'AI / 大模型',
    category: 'tech',
    speculative: true,
    keywords: ['AI', '人工智能', '大模型', 'ChatGPT', 'DeepSeek', '豆包', '算力'],
  },
  {
    id: 'chip',
    label: '芯片 / 半导体',
    category: 'tech',
    speculative: true,
    keywords: ['芯片', '半导体', '光刻机', '晶圆', '国产替代'],
  },
  {
    id: 'robot',
    label: '机器人',
    category: 'tech',
    speculative: true,
    keywords: ['机器人', '人形机器人', '具身智能'],
  },
  {
    id: 'crypto',
    label: '加密货币',
    category: 'tech',
    speculative: true,
    keywords: ['比特币', '加密货币', '稳定币', 'USDT', '币圈'],
  },
  {
    id: 'rare-earth',
    label: '稀土 / 锂',
    category: 'energy',
    speculative: true,
    keywords: ['稀土', '锂矿', '锂价', '碳酸锂'],
  },
  {
    id: 'ev',
    label: '新能源车',
    category: 'energy',
    speculative: true,
    keywords: ['新能源车', '电动车', '特斯拉', '比亚迪', '小米汽车'],
  },
  {
    id: 'oil',
    label: '原油 / 油价',
    category: 'energy',
    speculative: false,
    keywords: ['原油', '油价', '石油', '霍尔木兹'],
  },
  {
    id: 'property',
    label: '房地产',
    category: 'macro',
    speculative: false,
    keywords: ['房价', '楼市', '房地产', '限购'],
  },
  {
    id: 'pharma',
    label: '创新药',
    category: 'macro',
    speculative: false,
    keywords: ['创新药', '减肥药', '医药', '集采'],
  },
];

export const CONCEPT_CATEGORY_LABELS: Record<ConceptCategory, string> = {
  'precious-metal': '贵金属',
  tech: '科技',
  energy: '能源',
  macro: '宏观',
  consumer: '消费',
};

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Case-insensitive whole-word match for ASCII, substring match for CJK. */
export function titleMatches(title: string, keyword: string): boolean {
  if (!title || !keyword) return false;
  const isAscii = /^[\x20-\x7e]+$/.test(keyword);
  if (isAscii) {
    return new RegExp(`(^|[^a-z0-9])${escapeRegExp(keyword)}([^a-z0-9]|$)`, 'i').test(title);
  }
  return title.includes(keyword);
}

/** Concept ids whose keywords appear in the given title. */
export function matchConcepts(title: string): string[] {
  return CONCEPTS.filter((c) => c.keywords.some((k) => titleMatches(title, k))).map((c) => c.id);
}
