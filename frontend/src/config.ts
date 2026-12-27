// Central configuration for sidebar navigation and the selectable chart series.
// Column names are the exact headers of the CFTC Disaggregated (Commodity) and
// TFF (Forex / Crypto) reports preserved by the collector.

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

// Disaggregated COT (physical commodities) — underscore headers.
// Note the double underscore in CFTC's Swap__Positions_Short_All.
const D = {
  oi: 'Open_Interest_All',
  pmLong: 'Prod_Merc_Positions_Long_All',
  pmShort: 'Prod_Merc_Positions_Short_All',
  swapLong: 'Swap_Positions_Long_All',
  swapShort: 'Swap__Positions_Short_All',
  swapSpread: 'Swap__Positions_Spread_All',
  mmLong: 'M_Money_Positions_Long_All',
  mmShort: 'M_Money_Positions_Short_All',
  mmSpread: 'M_Money_Positions_Spread_All',
};

// Traders in Financial Futures (FX and BTC) — underscore headers.
const F = {
  oi: 'Open_Interest_All',
  dealerLong: 'Dealer_Positions_Long_All',
  dealerShort: 'Dealer_Positions_Short_All',
  dealerSpread: 'Dealer_Positions_Spread_All',
  amLong: 'Asset_Mgr_Positions_Long_All',
  amShort: 'Asset_Mgr_Positions_Short_All',
  levLong: 'Lev_Money_Positions_Long_All',
  levShort: 'Lev_Money_Positions_Short_All',
  levSpread: 'Lev_Money_Positions_Spread_All',
};

// Selectable series per report family. Derived totals sum long + short +
// spreading because CFTC publishes no single "total" column per group.
const COMMODITY_METRICS: MetricDef[] = [
  {
    key: 'swapShort',
    label: 'Swap Dealers Short',
    color: '#ef6c6c',
    resolve: (v) => num(v, D.swapShort),
  },
  {
    key: 'swapLong',
    label: 'Swap Dealers Long',
    color: '#2e9e7b',
    resolve: (v) => num(v, D.swapLong),
  },
  {
    key: 'mmLong',
    label: 'Managed Money Long',
    color: '#3b82f6',
    resolve: (v) => num(v, D.mmLong),
  },
  {
    key: 'mmShort',
    label: 'Managed Money Short',
    color: '#f59e0b',
    resolve: (v) => num(v, D.mmShort),
  },
  {
    key: 'prodMercLong',
    label: 'Producer / Merchant Long',
    color: '#14b8a6',
    resolve: (v) => num(v, D.pmLong),
  },
  {
    key: 'prodMercShort',
    label: 'Producer / Merchant Short',
    color: '#fb7185',
    resolve: (v) => num(v, D.pmShort),
  },
  {
    key: 'mmTotal',
    label: 'Managed Money Total',
    color: '#8b5cf6',
    resolve: (v) => num(v, D.mmLong) + num(v, D.mmShort) + num(v, D.mmSpread),
  },
  {
    key: 'swapTotal',
    label: 'Swap Dealers Total',
    color: '#0ea5e9',
    resolve: (v) => num(v, D.swapLong) + num(v, D.swapShort) + num(v, D.swapSpread),
  },
  {
    key: 'openInterest',
    label: 'Open Interest',
    color: '#334155',
    resolve: (v) => num(v, D.oi),
  },
];

const FINANCIAL_METRICS: MetricDef[] = [
  {
    key: 'dealerShort',
    label: 'Dealer Short',
    color: '#ef6c6c',
    resolve: (v) => num(v, F.dealerShort),
  },
  {
    key: 'dealerLong',
    label: 'Dealer Long',
    color: '#2e9e7b',
    resolve: (v) => num(v, F.dealerLong),
  },
  {
    key: 'levFundLong',
    label: 'Leveraged Funds Long',
    color: '#3b82f6',
    resolve: (v) => num(v, F.levLong),
  },
  {
    key: 'levFundShort',
    label: 'Leveraged Funds Short',
    color: '#f59e0b',
    resolve: (v) => num(v, F.levShort),
  },
  {
    key: 'assetMgrLong',
    label: 'Asset Manager Long',
    color: '#14b8a6',
    resolve: (v) => num(v, F.amLong),
  },
  {
    key: 'assetMgrShort',
    label: 'Asset Manager Short',
    color: '#fb7185',
    resolve: (v) => num(v, F.amShort),
  },
  {
    key: 'levFundTotal',
    label: 'Leveraged Funds Total',
    color: '#8b5cf6',
    resolve: (v) => num(v, F.levLong) + num(v, F.levShort) + num(v, F.levSpread),
  },
  {
    key: 'dealerTotal',
    label: 'Dealer Total',
    color: '#0ea5e9',
    resolve: (v) => num(v, F.dealerLong) + num(v, F.dealerShort) + num(v, F.dealerSpread),
  },
  {
    key: 'openInterest',
    label: 'Open Interest',
    color: '#334155',
    resolve: (v) => num(v, F.oi),
  },
];

export const METRICS_BY_CATEGORY: Record<Category, MetricDef[]> = {
  Commodity: COMMODITY_METRICS,
  Forex: FINANCIAL_METRICS,
  Stock: [],
  Crypto: FINANCIAL_METRICS,
};

export const DEFAULT_METRICS_BY_CATEGORY: Record<Category, string[]> = {
  Commodity: ['swapShort', 'swapLong', 'mmLong', 'mmShort'],
  Forex: ['dealerShort', 'dealerLong', 'levFundLong', 'levFundShort'],
  Stock: [],
  Crypto: ['dealerShort', 'dealerLong', 'levFundLong', 'levFundShort'],
};

export const REPORT_LABELS: Record<Category, string> = {
  Commodity: 'CFTC Disaggregated COT',
  Forex: 'CFTC TFF',
  Stock: '',
  Crypto: 'CFTC TFF',
};

// Backwards-compatible aliases for the commodity (Disaggregated) family.
export const METRICS = COMMODITY_METRICS;
export const DEFAULT_METRICS = DEFAULT_METRICS_BY_CATEGORY.Commodity;

export const RANGES: Array<{ key: RangeKey; label: string; years: number }> = [
  { key: '1Y', label: '1 Year', years: 1 },
  { key: '3Y', label: '3 Years', years: 3 },
  { key: '5Y', label: '5 Years', years: 5 },
];
