// Browser-side view types. The raw payload shape mirrors `CategoryPayload`
// from the collector but is declared locally so the frontend stays decoupled.

export type Category = 'Commodity' | 'Forex' | 'Stock' | 'Crypto';

/** One row as delivered by the collector JSON payload. */
export interface PositionRow {
  asset: string;
  date: string;
  values: Record<string, string | number>;
}

/** Static JSON file written by the collector beside each workbook. */
export interface CategoryPayload {
  category: Category;
  updatedAt: string;
  /** Active report family (Disaggregated COT or TFF). */
  sourceReport?: string;
  /** Retained Legacy COT family merged into the same rows. */
  legacySourceReport?: string;
  columns: string[];
  assets: string[];
  rows: PositionRow[];
}

/** Sidebar navigation entry for a single asset. */
export interface AssetView {
  key: string;
  label: string;
  sublabel: string;
  category: Category;
}

/** Time span shown on the X axis; exactly one is active at a time. */
export type RangeKey = '1Y' | '3Y' | '5Y';

/** Definition of one selectable main-chart series. */
export interface MetricDef {
  key: string;
  label: string;
  color: string;
  /** Resolve a numeric value for one row (direct column or derived total). */
  resolve: (values: Record<string, string | number>) => number;
}

/** One weekly OHLC bar from the independent price payload. */
export interface PriceBar {
  asset: string;
  /** ISO date of the completed week ending Friday. */
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** Static weekly price payload, separate from the CFTC positioning payload. */
export interface PricePayload {
  category: Category;
  updatedAt: string;
  columns: string[];
  assets: string[];
  rows: PriceBar[];
}

/** One completed-session A-share daily bar. Volume is reported in 手 (lots),
 *  turnoverRate is a percentage (1.26 means 1.26%). */
export interface EquityDailyBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnoverRate: number;
}

/** Payload returned by the on-demand equity API. */
export interface EquityDailyPayload {
  code: string;
  name: string;
  adjust: 'none' | 'qfq' | 'hfq';
  fqt: 0 | 1 | 2;
  volumeUnit: '手';
  updatedAt: string;
  fetchedMs: number;
  source: 'network' | 'cache';
  rows: EquityDailyBar[];
}

/** Main price chart rendering mode. Subcharts are managed independently. */
export type PriceChartType = 'line' | 'candlestick';

/** Fixed sub-chart indicators. The catalogue is intentionally closed. */
export type IndicatorId =
  | 'rsi'
  | 'macd'
  | 'atr'
  | 'stochastic'
  | 'adx'
  | 'cftcPriceMove';

/** Forward-return horizon for the dividend heat chart. 6M is the default
 * because it is the only horizon with a marginally significant composite IC. */
export type ForwardHorizon = '3M' | '6M' | '12M';

/** One daily input row of the China Dividend Heat Index. Mirrors the
 * collector's DividendRow; the score itself is recomputed in the browser. */
export interface DividendRowPayload {
  indexCode: string;
  date: string;
  dividendYield2: number | null;
  dividendYield1: number | null;
  pe2: number | null;
  peTtm: number | null;
  estimatedYield: number | null;
  bondYield10y: number | null;
  close: number | null;
  amount: number | null;
  benchmarkAmount: number | null;
  benchmarkClose: number | null;
  qvix: number | null;
}

export interface DividendPayload {
  category: 'Stock';
  updatedAt: string;
  indexCode: string;
  benchmarkCode: string;
  columns: string[];
  rows: DividendRowPayload[];
}

/** One monthly HSI + HK M2 row. Derived yoy/pulse come from the collector,
 * which keeps a 15-month warm-up for the t-12 / t-15 bases. */
export interface HkM2RowPayload {
  month: string;
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  m1_hkd: number | null;
  m1_fc: number | null;
  m1_total: number | null;
  m2_hkd: number | null;
  m2_fc: number | null;
  m2_total: number | null;
  m3_hkd: number | null;
  m3_fc: number | null;
  m3_total: number | null;
  m2_yoy: number | null;
  m2_pulse: number | null;
}

export interface HkM2Payload {
  title: string;
  updatedAt: string;
  windowYears: number;
  columns: string[];
  rows: HkM2RowPayload[];
}

/** One monthly HSI / Hong Kong M2 row. Mirrors the collector's HkM2Row;
 * raw HKMA columns are kept verbatim and the two derived columns arrive
 * precomputed from the store (they rely on warm-up months not in this file). */
export interface HkM2RowPayload {
  month: string;
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  m1_hkd: number | null;
  m1_fc: number | null;
  m1_total: number | null;
  m2_hkd: number | null;
  m2_fc: number | null;
  m2_total: number | null;
  m3_hkd: number | null;
  m3_fc: number | null;
  m3_total: number | null;
  m2_yoy: number | null;
  m2_pulse: number | null;
}

/** Static monthly payload written by `npm run hk-m2` and copied by `npm run sync`. */
export interface HkM2Payload {
  title: string;
  updatedAt: string;
  windowYears: number;
  columns: string[];
  rows: HkM2RowPayload[];
}

// ---- Weekly hot-search attention (observation layer, not a trading signal) ----

export interface HotSearchItem {
  rank: number;
  title: string;
  url: string;
  hot: number | null;
  tag?: string;
  concepts: string[];
}

export interface HotSearchBoard {
  platform: string;
  name: string;
  ok: boolean;
  fetchedAt: string;
  items: HotSearchItem[];
}

export interface HotConceptMatch {
  platform: string;
  name: string;
  rank: number;
  title: string;
  url: string;
}

export interface HotConceptScore {
  id: string;
  label: string;
  category: string;
  speculative: boolean;
  score: number;
  platforms: number;
  hits: number;
  matches: HotConceptMatch[];
}

export interface HotWeekSignal {
  week: string;
  capturedAt: string;
  boards: HotSearchBoard[];
  concepts: HotConceptScore[];
  fever: HotConceptScore[];
  feverIndex: number;
}

export interface HotConceptDef {
  id: string;
  label: string;
  category: string;
  speculative: boolean;
  keywords: string[];
}

/** Static weekly payload written by `npm run hot-search` and copied by `npm run sync`. */
export interface HotSearchPayload {
  title: string;
  updatedAt: string;
  source: string;
  note: string;
  concepts: HotConceptDef[];
  weeks: HotWeekSignal[];
}

// ---- 7-day rolling overseas attention (Google Trends + Reddit, English queries) ----

export type GlobalHeatSource = 'google_trends' | 'reddit';
export type GlobalHeatStatus = 'ok' | 'unconfigured' | 'error';

export interface GlobalHeatPoint {
  /** UTC calendar date, yyyy-mm-dd. */
  date: string;
  value: number;
}

export interface GlobalHeatMapping {
  label: string;
  googleQuery: string;
  redditTerms: string[];
  subreddits: string[];
}

export interface GlobalHeatSeries {
  keyword: string;
  query: string;
  source: GlobalHeatSource;
  unit: string;
  status: GlobalHeatStatus;
  points: GlobalHeatPoint[];
  calibratedDaily?: number | null;
  error?: string;
}

export interface GlobalHeatPayload {
  title: string;
  updatedAt: string;
  /** Legacy max rolling window (equals the Google window). */
  windowDays: number;
  /** Per-source rolling window in completed UTC days; defaults to 30 / 7. */
  sourceWindows?: Partial<Record<GlobalHeatSource, number>>;
  geo: string;
  subreddits: string[];
  mappings: GlobalHeatMapping[];
  series: GlobalHeatSeries[];
  note: string;
}

// ---- Weekly Xiaohongshu keyword-heat index (DataXAPI, observation only) ----

export interface XhsPoint {
  week: string;
  date: string;
  index: number;
  publishCount: number;
  likes: number;
  saves: number;
  comments: number;
  sampleSize: number;
  publishDays: number;
  lnPublish: number;
  lnLikes: number;
  lnSaves: number;
  lnComments: number;
  publishWindow: { from: string; to: string };
}

export interface XhsSeries {
  label: string;
  query: string;
  ok: boolean;
  points: XhsPoint[];
}

export interface XhsPayload {
  title: string;
  updatedAt: string;
  source: string;
  sourceUrl: string;
  note: string;
  windowDays: number;
  sort: string;
  formula: string;
  keywords: XhsSeries[];
}
