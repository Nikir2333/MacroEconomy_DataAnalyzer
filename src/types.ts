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
