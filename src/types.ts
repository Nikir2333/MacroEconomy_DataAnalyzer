'use strict';

// Shared domain types for both the Node.js collector and the future React frontend.
// Keeping these definitions in one place lets the browser import the same shapes
// without duplicating field names or guessing the JSON payload structure.

/** Top-level grouping used for output folders and workbooks. */
export type Category = 'Commodity' | 'Forex' | 'Stock' | 'Crypto';

/** Static metadata for one tracked futures contract. */
export interface AssetMeta {
  /** Short machine-readable key, e.g. "copper". */
  key: string;
  /** Exact CFTC contract market name; must match the source file verbatim. */
  contractName: string;
  /** Output folder / workbook group. */
  category: Category;
  /** English-only Excel sheet name (also used as the JSON key). */
  sheetName: string;
}

/** One weekly observation. `data` keeps every original CFTC column unchanged. */
export interface PositionRecord {
  asset: string;
  /** Report date in ISO form yyyy-mm-dd. */
  date: string;
  data: Record<string, string>;
}

/** Result of parsing the Disaggregated and TFF annual archives. */
export interface ParseResult {
  /** Source headers per category: Disaggregated for Commodity, TFF for Forex. */
  headers: Partial<Record<Category, string[]>>;
  records: PositionRecord[];
  cutoff: string;
  scanned: number;
}

/** Persistent on-disk store, keyed by `${asset}|${date}`. */
export interface PositionStore {
  headers: Partial<Record<Category, string[]>>;
  records: Record<string, Record<string, string>>;
}

/** Outcome of a single archive download attempt. */
export interface FetchResult {
  file: string;
  bytes: number;
  source: 'cached' | 'refreshed' | 'downloaded';
}

/** Metadata for one weekly OHLC price series (separate from CFTC positioning). */
export interface PriceAssetMeta {
  /** Same asset key used by the CFTC pipeline, e.g. "copper". */
  key: string;
  /** Output folder / workbook group. */
  category: Category;
  /** Eastmoney secid used by the weekly K-line endpoint. */
  eastmoneySecid: string;
  /** Optional Sina fallback symbol. */
  sinaSymbol?: string;
  /** Sina endpoint family for the fallback symbol. */
  sinaMarket?: 'futures' | 'forex';
  /** English-only Excel sheet name. */
  sheetName: string;
}

/** One completed weekly OHLC bar, keyed by the week-ending Friday date. */
export interface PriceBar {
  asset: string;
  /** Week-ending date in ISO form yyyy-mm-dd (always a Friday). */
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** Persisted price store. Keys are `${asset}|${date}`. */
export interface PriceStore {
  updatedAt: string;
  bars: Record<string, PriceBar>;
}

/**
 * Dividend thermometer observation. One row per trading day, identified by
 * `${indexCode}|${date}` in the local store. All four inputs are collected by
 * the weekend-updated dividend pipeline and never touch the CFTC schema.
 */
export interface DividendRow {
  /** Tracked index code, e.g. "000922" (CSI Dividend). */
  indexCode: string;
  /** Trading date in ISO form yyyy-mm-dd. */
  date: string;
  /** Dividend yield using calculation shares (D/P2), in percent. Null if unavailable. */
  dividendYield2: number | null;
  /** Dividend yield using total shares (D/P1), in percent. Reference only. */
  dividendYield1: number | null;
  /** PE using calculation shares (P/E2), official CSIndex xls value. */
  pe2: number | null;
  /** PE-TTM from the CSIndex perf endpoint (its `peg` field), long history. */
  peTtm: number | null;
  /** Estimated dividend yield back-filled as payout / peTtm. Distinguished from the official dividendYield2. */
  estimatedYield: number | null;
  /** 10-year China government bond yield, in percent. */
  bondYield10y: number | null;
  /** Index closing level. */
  close: number | null;
  /** Index turnover in yuan, used for the crowding ratio. */
  amount: number | null;
  /** Benchmark (CSI 800) turnover in yuan, the crowding denominator. */
  benchmarkAmount: number | null;
  /** Benchmark closing level. */
  benchmarkClose: number | null;
  /** 300ETF implied volatility index (QVIX close). */
  qvix: number | null;
}

/** Persisted dividend store, keyed by `${indexCode}|${date}`. */
export interface DividendStore {
  updatedAt: string;
  rows: Record<string, DividendRow>;
}

/** One month joining HSI monthly OHLC with HKMA money-supply originals. */
export interface HkM2Row {
  /** Month key in ISO form yyyy-mm (the join key for both sources). */
  month: string;
  /** HSI monthly bar: month-end trading date, ISO yyyy-mm-dd. */
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  /** HKMA raw fields, names verbatim from the API (HK$ million). */
  m1_hkd: number | null;
  m1_fc: number | null;
  m1_total: number | null;
  m2_hkd: number | null;
  m2_fc: number | null;
  m2_total: number | null;
  m3_hkd: number | null;
  m3_fc: number | null;
  m3_total: number | null;
  /** Derived: M2 yoy in percent, and its 3-month change (the "pulse"). */
  m2_yoy: number | null;
  m2_pulse: number | null;
}

/** Persisted monthly store keyed by yyyy-mm, holding raw source values only. */
export interface HkM2Store {
  updatedAt: string;
  rows: Record<string, Omit<HkM2Row, 'm2_yoy' | 'm2_pulse'>>;
}

/** A public exchange endpoint used as a BTC positioning auxiliary snapshot. */
export interface ExchangeSource {
  id: string;
  label: string;
  url: string;
}

/**
 * One weekly BTC report row from CFTC TFF (Traders in Financial Futures).
 * Raw CFTC fields are kept verbatim beside a small set of derived
 * concentration / long-short ratios and optional exchange snapshot columns.
 * `date` is the CFTC report date.
 */
export interface BtcPositionRow {
  asset: string;
  date: string;
  oi: number | null;
  oiChange: number | null;
  dealerLong: number | null;
  dealerShort: number | null;
  dealerSpreading: number | null;
  assetMgrLong: number | null;
  assetMgrShort: number | null;
  assetMgrSpreading: number | null;
  levMoneyLong: number | null;
  levMoneyShort: number | null;
  levMoneySpreading: number | null;
  otherReptLong: number | null;
  otherReptShort: number | null;
  otherReptSpreading: number | null;
  reportableLong: number | null;
  reportableShort: number | null;
  nonreportableLong: number | null;
  nonreportableShort: number | null;
  tradersTotal: number | null;
  /** Top-4/8 trader concentration percentages from CFTC (gross and net). */
  concGross4Long: number | null;
  concGross4Short: number | null;
  concGross8Long: number | null;
  concGross8Short: number | null;
  concNet4Long: number | null;
  concNet4Short: number | null;
  concNet8Long: number | null;
  concNet8Short: number | null;
  /** Derived: long / short ratio and net-long as % of open interest. */
  dealerLongShortRatio: number | null;
  assetMgrLongShortRatio: number | null;
  levMoneyLongShortRatio: number | null;
  reportableLongShortRatio: number | null;
  dealerNetPctOi: number | null;
  assetMgrNetPctOi: number | null;
  levMoneyNetPctOi: number | null;
  reportableNetPctOi: number | null;
  /** Exchange auxiliary snapshot, captured near the report date. */
  exchangeCapturedAt: string | null;
  exchangeSource: string | null;
  exchangeLongUsers: number | null;
  exchangeShortUsers: number | null;
  exchangeUserLongShortRatio: number | null;
  exchangePositionSize: number | null;
  exchangeFundingRate: number | null;
}

/** Persisted BTC store, keyed by `${asset}|${date}`, raw CFTC values only. */
export interface BtcStore {
  updatedAt: string;
  rows: Record<string, BtcCftcRaw>;
}

/** Raw TFF subset stored before derivation (no exchange data in the store). */
export interface BtcCftcRaw {
  oi: number | null;
  oiChange: number | null;
  dealerLong: number | null;
  dealerShort: number | null;
  dealerSpreading: number | null;
  assetMgrLong: number | null;
  assetMgrShort: number | null;
  assetMgrSpreading: number | null;
  levMoneyLong: number | null;
  levMoneyShort: number | null;
  levMoneySpreading: number | null;
  otherReptLong: number | null;
  otherReptShort: number | null;
  otherReptSpreading: number | null;
  reportableLong: number | null;
  reportableShort: number | null;
  nonreportableLong: number | null;
  nonreportableShort: number | null;
  tradersTotal: number | null;
  concGross4Long: number | null;
  concGross4Short: number | null;
  concGross8Long: number | null;
  concGross8Short: number | null;
  concNet4Long: number | null;
  concNet4Short: number | null;
  concNet8Long: number | null;
  concNet8Short: number | null;
}

/** One exchange observation, stored per ISO week under data/raw/btc-positioning. */
export interface BtcExchangeSnapshot {
  week: string;
  capturedAt: string;
  sources: Array<{
    id: string;
    label: string;
    ok: boolean;
    error?: string;
    longUsers: number | null;
    shortUsers: number | null;
    userLongShortRatio: number | null;
    positionSize: number | null;
    fundingRate: number | null;
  }>;
}

/** One balance band from the published on-chain address distribution. */
export interface BtcDistributionBand {
  /** Verbatim band label as published, e.g. "100 - 1,000". */
  label: string;
  /** Lower bound in BTC (inclusive). */
  minBtc: number;
  /** Upper bound in BTC (exclusive); null for the open-ended top band. */
  maxBtc: number | null;
  addresses: number;
  btc: number;
  /** Share of total BTC supply held by this band, as published percent. */
  supplyPct: number;
}

/** One weekly snapshot of the published address distribution (no live scan). */
export interface BtcDistributionSnapshot {
  week: string;
  /** When this collector fetched the page. */
  capturedAt: string;
  /** Date the source states the figures are "as of"; blank if not stated. */
  sourceDate: string;
  /** Publisher-reported totals used for the share denominators. */
  totalFundedAddresses: number;
  totalBtc: number;
  bands: BtcDistributionBand[];
}

/** Derived "top N addresses hold at least X% of supply" from published bands. */
export interface BtcDistributionThreshold {
  targetPct: number;
  /** Minimum balance (BTC) an address must hold to be in this top group. */
  minBtc: number;
  /** Cumulative address count at/above minBtc. */
  addresses: number;
  /** Cumulative supply share at/above minBtc, from published bands. */
  cumulativePct: number;
  /** True when the target is reached exactly on a band boundary. */
  exact: boolean;
}

/** One weekly point in the funded-address / circulating-supply time series. */
export interface BtcAddressTrendPoint {
  /** ISO week key (yyyy-Www), also the chart x-axis label. */
  week: string;
  /** Week-ending date (yyyy-mm-dd), the last daily observation in that week. */
  date: string;
  /** Number of addresses holding a non-zero balance (Coin Metrics AdrBalCnt). */
  fundedAddresses: number;
  /** Circulating supply in BTC at week end (Coin Metrics SplyCur). */
  circulatingBtc: number;
  /**
   * Grouped median of address holdings in BTC, derived from Bitview's published
   * daily balance-band counts (uniform-within-band assumption). Estimated value.
   */
  medianBtc: number | null;
  /** Published balance band containing the 50th-percentile funded address. */
  medianBand: string | null;
  /** Week-over-week change in funded addresses, in percent. */
  addressChangePct: number | null;
}

/** One tracked Xiaohongshu keyword for the attention-heat observation. */
export interface XhsKeywordMeta {
  /** Human label, e.g. "黄金". */
  label: string;
  /** Exact search query sent to DataXAPI, e.g. "黄金". */
  query: string;
}

/** One note card copied verbatim from DataXAPI xiaohongshu.notes.search. */
export interface XhsNote {
  id: string;
  title: string;
  url: string;
  /** ISO timestamp from published_at. */
  publishedAt: string;
  /** metrics.likes */
  likes: number;
  /** metrics.favorites (DataXAPI's name for saves/collects). */
  saves: number;
  /** metrics.comments */
  comments: number;
  /** ext.is_sponsored (only present in the `full` view). */
  isPromoted: boolean;
}

/** One daily point from DataXAPI xiaohongshu.pgy.keywords.history. */
export interface XhsPublishPoint {
  /** China-time calendar day, yyyy-mm-dd (from points[].date UTC midnight). */
  date: string;
  /** Platform daily related-content count — NOT deduped new publishes. */
  notes: number;
  searchIndex: number;
  impressions: number;
  views: number;
  engagements: number;
}

/** Per-keyword raw capture for one ISO week, before any cleaning. */
export interface XhsKeywordSnapshot {
  label: string;
  query: string;
  /** True only when both DataXAPI calls returned usable data. */
  ok: boolean;
  /** First-page note cards verbatim (before dedupe / window filter). */
  notes: XhsNote[];
  /** Daily keyword publish/search history from PGY; empty when unavailable. */
  publish: {
    ok: boolean;
    points: XhsPublishPoint[];
  };
  /** USD actually charged for each call (0 for failed calls). */
  billing: { notes: number; publish: number };
  /** Error text when a call failed; never fabricate data. */
  error?: string;
}

/** One weekly capture across all tracked keywords. */
export interface XhsSnapshot {
  week: string;
  capturedAt: string;
  source: string;
  /** Fixed sort used for the first-page note sample. */
  sort: string;
  /** Fixed publish window (days) for both the note sample and publish total. */
  windowDays: number;
  keywords: XhsKeywordSnapshot[];
}

/** One derived weekly point for one keyword. */
export interface XhsPoint {
  week: string;
  /** Beijing calendar date of capture, yyyy-mm-dd. */
  date: string;
  /** round(X² × 10) from the 中科网联 formula. */
  index: number;
  /** Sum of daily related-content counts over the window (发文). */
  publishCount: number;
  likes: number;
  saves: number;
  comments: number;
  /** Notes kept after dedupe / promoted removal / window filter. */
  sampleSize: number;
  /** Days of publish history actually inside the window (audit: detects lag). */
  publishDays: number;
  lnPublish: number;
  lnLikes: number;
  lnSaves: number;
  lnComments: number;
  publishWindow: { from: string; to: string };
}

/** One keyword's self-contained index series — never a cross-keyword ranking. */
export interface XhsSeries {
  label: string;
  query: string;
  ok: boolean;
  /** Date-ascending; one point per ISO week. */
  points: XhsPoint[];
}

/** Browser payload written to output/Stock/xhs_heat.json. */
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

/** Frontend-friendly payload written as JSON beside every Excel workbook. */
export interface CategoryPayload {
  category: Category;
  updatedAt: string;
  /** CFTC report family behind this payload, e.g. "Disaggregated COT" or "TFF". */
  sourceReport?: string;
  columns: string[];
  assets: string[];
  rows: Array<{
    asset: string;
    date: string;
    values: Record<string, string | number>;
  }>;
}
