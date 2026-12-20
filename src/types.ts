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

/** Result of parsing the annual archives. */
export interface ParseResult {
  header: string[];
  records: PositionRecord[];
  cutoff: string;
  scanned: number;
}

/** Persistent on-disk store, keyed by `${asset}|${date}`. */
export interface PositionStore {
  header: string[] | null;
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
 * One weekly BTC report row. Raw CFTC fields are kept verbatim beside a small
 * set of derived concentration / long-short ratios and optional exchange
 * snapshot columns. `date` is the CFTC Tuesday report date.
 */
export interface BtcPositionRow {
  asset: string;
  date: string;
  oi: number | null;
  oiChange: number | null;
  ncLong: number | null;
  ncShort: number | null;
  ncSpreading: number | null;
  comLong: number | null;
  comShort: number | null;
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
  ncLongShortRatio: number | null;
  comLongShortRatio: number | null;
  reportableLongShortRatio: number | null;
  ncNetPctOi: number | null;
  comNetPctOi: number | null;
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

/** Raw CFTC subset stored before derivation (no exchange data in the store). */
export interface BtcCftcRaw {
  oi: number | null;
  oiChange: number | null;
  ncLong: number | null;
  ncShort: number | null;
  ncSpreading: number | null;
  comLong: number | null;
  comShort: number | null;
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

/** Frontend-friendly payload written as JSON beside every Excel workbook. */
export interface CategoryPayload {
  category: Category;
  updatedAt: string;
  columns: string[];
  assets: string[];
  rows: Array<{
    asset: string;
    date: string;
    values: Record<string, string | number>;
  }>;
}
