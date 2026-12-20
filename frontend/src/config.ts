// Central configuration for sidebar navigation and the seven main-chart series.
// Column names are the exact CFTC legacy headers preserved by the collector.

import type { AssetView, Category, ForwardHorizon, MetricDef, RangeKey } from './types';

// FICC top-level tree. Each category maps to a static JSON payload; Stock is an
// intentionally empty CFTC placeholder, while Crypto is fed by the dedicated
// BTC positioning collector (btc_positioning.json, not a generic crypto.json).
export const CATEGORY_ORDER: Category[] = ['Commodity', 'Forex', 'Stock', 'Crypto'];

export const CATEGORY_LABELS: Record<Category, string> = {
  Commodity: 'Commodity',
  Forex: 'Forex',
  Stock: 'Stock',
  Crypto: 'Crypto',
};

// FX labels are the FICC trading codes rather than currency English names.
export const ASSETS: AssetView[] = [
  { key: 'copper', label: 'Copper', sublabel: 'COPPER - COMEX', category: 'Commodity' },
  { key: 'gold', label: 'Gold', sublabel: 'GOLD - COMEX', category: 'Commodity' },
  { key: 'silver', label: 'Silver', sublabel: 'SILVER - COMEX', category: 'Commodity' },
  { key: 'wti', label: 'WTI Crude', sublabel: 'LIGHT SWEET WTI', category: 'Commodity' },
  { key: 'usd', label: 'USD', sublabel: 'USD INDEX - ICE', category: 'Forex' },
  { key: 'eurusd', label: 'EUR', sublabel: 'EURO FX - CME', category: 'Forex' },
  { key: 'gbpusd', label: 'GBP', sublabel: 'BRITISH POUND - CME', category: 'Forex' },
  { key: 'usdjpy', label: 'JPY', sublabel: 'JAPANESE YEN - CME', category: 'Forex' },
  { key: 'nzdusd', label: 'NZD', sublabel: 'NZ DOLLAR - CME', category: 'Forex' },
  { key: 'audusd', label: 'AUD', sublabel: 'AUSTRALIAN DOLLAR - CME', category: 'Forex' },
  { key: 'usdcad', label: 'CAD', sublabel: 'CANADIAN DOLLAR - CME', category: 'Forex' },
  // On-demand A-share daily OHLCV; routed to its own page rather than the
  // static CFTC asset page.
  {
    key: 'cn_equity_daily',
    label: 'A股日线',
    sublabel: 'CN equity · daily OHLCV',
    category: 'Stock',
  },
  // Stock view: a reconstructed daily signal rather than CFTC positioning.
  // The label stays Chinese as requested; the English name is kept in the
  // sublabel so the sidebar still reads cleanly in an ASCII-keyed codebase.
  {
    key: 'cn_dividend_heat',
    label: '中国红利热度',
    sublabel: 'China Dividend Heat Index · 000922',
    category: 'Stock',
  },
  {
    key: 'hsi_hkd_pulse',
    label: 'HSI-HKD脉冲',
    sublabel: 'HK M2 Pulse · monthly',
    category: 'Stock',
  },
  // Weekly retail-attention snapshot across Weibo / Douyin / Xiaohongshu,
  // scored against investor-relevant concepts. Observation, not a signal.
  {
    key: 'hot_search',
    label: '热搜关注度',
    sublabel: 'Hot Search · weekly',
    category: 'Stock',
  },
  // Crypto: only the standard CME Bitcoin futures contract is exposed here.
  // Its payload is btc_positioning.json (flat keys) adapted to the shared
  // CategoryPayload shape by loadBtcPayload, so it reuses AssetPage verbatim.
  {
    key: 'btc',
    label: 'BTC',
    sublabel: 'BITCOIN - CME',
    category: 'Crypto',
  },
];

export const DIVIDEND_HORIZONS: Array<{
  key: ForwardHorizon;
  label: string;
  days: number;
}> = [
  { key: '3M', label: '3M', days: 63 },
  { key: '6M', label: '6M', days: 126 },
  { key: '12M', label: '12M', days: 252 },
];

// Column helpers: values arrive as strings or numbers; blank cells become 0.
const num = (values: Record<string, string | number>, key: string): number => {
  const raw = values[key];
  if (raw === undefined || raw === null || raw === '') return 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
};

const C = {
  oi: 'Open Interest (All)',
  ncLong: 'Noncommercial Positions-Long (All)',
  ncShort: 'Noncommercial Positions-Short (All)',
  ncSpread: 'Noncommercial Positions-Spreading (All)',
  cLong: 'Commercial Positions-Long (All)',
  cShort: 'Commercial Positions-Short (All)',
};

// The seven selectable series. Three are derived totals: the legacy report has
// no single "total" column for each trader group, so the parts are summed.
export const METRICS: MetricDef[] = [
  {
    key: 'commercialShort',
    label: 'Commercial Short',
    color: '#ef6c6c',
    resolve: (v) => num(v, C.cShort),
  },
  {
    key: 'commercialLong',
    label: 'Commercial Long',
    color: '#2e9e7b',
    resolve: (v) => num(v, C.cLong),
  },
  {
    key: 'noncommercialLong',
    label: 'Noncommercial Long',
    color: '#3b82f6',
    resolve: (v) => num(v, C.ncLong),
  },
  {
    key: 'noncommercialShort',
    label: 'Noncommercial Short',
    color: '#f59e0b',
    resolve: (v) => num(v, C.ncShort),
  },
  {
    key: 'noncommercialTotal',
    label: 'Noncommercial Total',
    color: '#8b5cf6',
    resolve: (v) => num(v, C.ncLong) + num(v, C.ncShort) + num(v, C.ncSpread),
  },
  {
    key: 'commercialTotal',
    label: 'Commercial Total',
    color: '#0ea5e9',
    resolve: (v) => num(v, C.cLong) + num(v, C.cShort),
  },
  {
    key: 'openInterest',
    label: 'Open Interest',
    color: '#334155',
    resolve: (v) => num(v, C.oi),
  },
];

export const DEFAULT_METRICS = ['commercialShort', 'commercialLong', 'noncommercialLong', 'noncommercialShort'];

export const RANGES: Array<{ key: RangeKey; label: string; years: number }> = [
  { key: '1Y', label: '1 Year', years: 1 },
  { key: '3Y', label: '3 Years', years: 3 },
  { key: '5Y', label: '5 Years', years: 5 },
];
