'use strict';

// Bilingual query dictionary for the rolling overseas attention observation
// (Google Trends 30d / Reddit 7d).
//
// The Chinese labels match `CONCEPTS` in src/hot-search-concepts.ts and the
// user-editable shortlist in the frontend. Google Trends and Reddit are
// English-dominant: searching Chinese terms there returns sparse, noisy data,
// so every watched keyword is mapped to an explicit English query.
//
// This is an observation layer, not a trading signal. Keep queries short and
// stable so day-to-day changes reflect attention shifts rather than wording
// changes. Add new labels here when the user adds a custom Chinese keyword.

export interface GlobalHeatMapping {
  /** Chinese label shown in the UI (case-insensitive match with hot keywords). */
  label: string;
  /** English query sent to Google Trends (US, today 1-m / last 30 days). */
  googleQuery: string;
  /** English whole-word terms matched in Reddit post titles. */
  redditTerms: string[];
  /** Subreddits searched for the past week (official Data API, 100 QPM free). */
  subreddits: string[];
}

const FINANCE_SUBS = ['WallStreetBets', 'stocks', 'investing', 'economics'];

export const GLOBAL_HEAT_MAPPINGS: GlobalHeatMapping[] = [
  {
    label: '黄金',
    googleQuery: 'gold price',
    redditTerms: ['gold', 'gold price', 'XAU'],
    subreddits: ['Gold', ...FINANCE_SUBS],
  },
  {
    label: '白银',
    googleQuery: 'silver price',
    redditTerms: ['silver', 'silver price', 'XAG'],
    subreddits: ['silverbugs', ...FINANCE_SUBS],
  },
  {
    label: '英伟达',
    googleQuery: 'NVIDIA',
    redditTerms: ['NVIDIA', 'NVDA', 'Jensen Huang'],
    subreddits: ['NVDA_Stock', ...FINANCE_SUBS],
  },
  {
    label: 'AI / 大模型',
    googleQuery: 'artificial intelligence',
    redditTerms: ['AI', 'artificial intelligence', 'LLM', 'ChatGPT'],
    subreddits: ['artificial', 'MachineLearning', ...FINANCE_SUBS],
  },
  {
    label: '芯片 / 半导体',
    googleQuery: 'semiconductor',
    redditTerms: ['semiconductor', 'semiconductors', 'chip', 'chips'],
    subreddits: ['semiconductors', ...FINANCE_SUBS],
  },
  {
    label: '机器人',
    googleQuery: 'humanoid robot',
    redditTerms: ['robot', 'robotics', 'humanoid'],
    subreddits: ['robotics', 'Futurology', ...FINANCE_SUBS],
  },
  {
    label: '加密货币',
    googleQuery: 'bitcoin',
    redditTerms: ['bitcoin', 'BTC', 'crypto', 'cryptocurrency'],
    subreddits: ['Bitcoin', 'CryptoCurrency', ...FINANCE_SUBS],
  },
  {
    label: '稀土 / 锂',
    googleQuery: 'lithium',
    redditTerms: ['lithium', 'rare earth', 'rare-earth'],
    subreddits: ['electricvehicles', ...FINANCE_SUBS],
  },
  {
    label: '新能源车',
    googleQuery: 'electric vehicle',
    redditTerms: ['Tesla', 'EV', 'electric vehicle', 'BYD'],
    subreddits: ['teslamotors', 'electricvehicles', ...FINANCE_SUBS],
  },
  {
    label: '原油 / 油价',
    googleQuery: 'crude oil',
    redditTerms: ['oil', 'crude', 'OPEC'],
    subreddits: ['oil', 'Commodities', ...FINANCE_SUBS],
  },
  {
    label: '房地产',
    googleQuery: 'housing market',
    redditTerms: ['housing', 'real estate', 'mortgage', 'home prices'],
    subreddits: ['RealEstate', 'Economics', 'Mortgages', 'personalfinance'],
  },
  {
    label: '创新药',
    googleQuery: 'GLP-1',
    redditTerms: ['GLP-1', 'biotech', 'obesity drug', 'pharma'],
    subreddits: ['biotech', 'pharma', ...FINANCE_SUBS],
  },
  // Common custom labels added via the frontend editor.
  {
    label: '比特币',
    googleQuery: 'bitcoin',
    redditTerms: ['bitcoin', 'BTC'],
    subreddits: ['Bitcoin', 'CryptoCurrency', ...FINANCE_SUBS],
  },
  {
    label: '金价',
    googleQuery: 'gold price',
    redditTerms: ['gold', 'gold price'],
    subreddits: ['Gold', ...FINANCE_SUBS],
  },
  {
    label: '特斯拉',
    googleQuery: 'Tesla',
    redditTerms: ['Tesla', 'TSLA'],
    subreddits: ['teslamotors', 'Tesla', ...FINANCE_SUBS],
  },
  {
    label: '美联储',
    googleQuery: 'Federal Reserve',
    redditTerms: ['Fed', 'Federal Reserve', 'FOMC'],
    subreddits: ['economics', ...FINANCE_SUBS],
  },
  {
    label: '美元',
    googleQuery: 'US dollar',
    redditTerms: ['dollar', 'DXY', 'USD'],
    subreddits: ['Forex', 'economics', ...FINANCE_SUBS],
  },
];

export function findGlobalHeatMapping(label: string): GlobalHeatMapping | undefined {
  const key = label.trim().toLowerCase();
  return GLOBAL_HEAT_MAPPINGS.find((m) => m.label.toLowerCase() === key);
}
