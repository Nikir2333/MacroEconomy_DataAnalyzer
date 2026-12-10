'use strict';

import fs from 'fs';
import path from 'path';
import { AssetMeta, Category } from './src/types';

// Resolve the project root from either the TypeScript source or the compiled
// dist/ directory, so paths stay identical in development and production.
function findProjectRoot(start: string): string {
  let dir = start;
  for (let i = 0; i < 4; i += 1) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    dir = path.dirname(dir);
  }
  return start;
}

const ROOT = findProjectRoot(__dirname);
const DATA_DIR = path.join(ROOT, 'data');
const RAW_DIR = path.join(DATA_DIR, 'raw');
const OUTPUT_DIR = path.join(ROOT, 'output');

// Rolling window: keep roughly the latest five years of weekly reports.
// The 30-day margin ensures a full five calendar years survive the cutoff.
const WINDOW_YEARS = 5;
const WINDOW_DAYS = WINDOW_YEARS * 365 + 30;

const CFTC_BASE = 'https://www.cftc.gov/files/dea/history/';

// Legacy COT report: the only report family with Commercial / Noncommercial
// classification. One archive per year; the current-year file grows weekly.
// Cover WINDOW_YEARS past years plus the current year so the cutoff never
// starves the earliest year of data.
const LEGACY_FILES: string[] = (() => {
  const thisYear = new Date().getUTCFullYear();
  const files: string[] = [];
  for (let offset = WINDOW_YEARS; offset >= 0; offset -= 1) {
    files.push(`deacot${thisYear - offset}.zip`);
  }
  return files;
})();

// Column names inside the legacy annual .txt file.
const DATE_COL = 'As of Date in Form YYYY-MM-DD';
const NAME_COL = 'Market and Exchange Names';

// Output folders are created in this order, even when a category has no data yet.
const CATEGORIES: Category[] = ['Commodity', 'Forex', 'Stock', 'Crypto'];

// Excel file name for each category (English only).
const CATEGORY_FILES: Record<Category, string> = {
  Commodity: 'commodity.xlsx',
  Forex: 'forex.xlsx',
  Stock: 'stock.xlsx',
  Crypto: 'crypto.xlsx',
};

// JSON payload name for each category, consumed directly by the React frontend.
const CATEGORY_JSON_FILES: Record<Category, string> = {
  Commodity: 'commodity.json',
  Forex: 'forex.json',
  Stock: 'stock.json',
  Crypto: 'crypto.json',
};

// Tracked contracts. Labels and sheet names are deliberately English-only so
// the whole output tree can be served as static assets without path rewriting.
const ASSETS: AssetMeta[] = [
  {
    key: 'gold',
    contractName: 'GOLD - COMMODITY EXCHANGE INC.',
    category: 'Commodity',
    sheetName: 'gold',
  },
  {
    key: 'silver',
    contractName: 'SILVER - COMMODITY EXCHANGE INC.',
    category: 'Commodity',
    sheetName: 'silver',
  },
  {
    key: 'copper',
    contractName: 'COPPER- #1 - COMMODITY EXCHANGE INC.',
    category: 'Commodity',
    sheetName: 'copper',
  },
  {
    key: 'wti',
    contractName: 'CRUDE OIL, LIGHT SWEET-WTI - ICE FUTURES EUROPE',
    category: 'Commodity',
    sheetName: 'wti',
  },
  {
    key: 'usd',
    contractName: 'USD INDEX - ICE FUTURES U.S.',
    category: 'Forex',
    sheetName: 'usd',
  },
  {
    key: 'eurusd',
    contractName: 'EURO FX - CHICAGO MERCANTILE EXCHANGE',
    category: 'Forex',
    sheetName: 'eurusd',
  },
  {
    key: 'gbpusd',
    contractName: 'BRITISH POUND - CHICAGO MERCANTILE EXCHANGE',
    category: 'Forex',
    sheetName: 'gbpusd',
  },
  {
    key: 'usdjpy',
    contractName: 'JAPANESE YEN - CHICAGO MERCANTILE EXCHANGE',
    category: 'Forex',
    sheetName: 'usdjpy',
  },
  {
    key: 'audusd',
    contractName: 'AUSTRALIAN DOLLAR - CHICAGO MERCANTILE EXCHANGE',
    category: 'Forex',
    sheetName: 'audusd',
  },
  {
    key: 'nzdusd',
    contractName: 'NZ DOLLAR - CHICAGO MERCANTILE EXCHANGE',
    category: 'Forex',
    sheetName: 'nzdusd',
  },
  {
    key: 'usdcad',
    contractName: 'CANADIAN DOLLAR - CHICAGO MERCANTILE EXCHANGE',
    category: 'Forex',
    sheetName: 'usdcad',
  },
];

// Reverse lookup: exact CFTC contract name -> short asset key.
const CONTRACTS: Record<string, string> = Object.fromEntries(
  ASSETS.map((asset) => [asset.contractName, asset.key]),
);

// CFTC renamed two contracts in February 2022. Keep the legacy names so a
// five-year window does not silently lose the earlier weeks of those assets.
const CONTRACT_ALIASES: Record<string, string> = {
  'COPPER-GRADE #1 - COMMODITY EXCHANGE INC.': 'copper',
  'BRITISH POUND STERLING - CHICAGO MERCANTILE EXCHANGE': 'gbpusd',
  // CFTC shortened this name on 2022-02-08; keep the earlier weeks reachable.
  'NEW ZEALAND DOLLAR - CHICAGO MERCANTILE EXCHANGE': 'nzdusd',
  // The US dollar index was renamed on 2022-02-08 as well.
  'U.S. DOLLAR INDEX - ICE FUTURES U.S.': 'usd',
};

// Combine current names and historical aliases into one lookup table.
const NAME_TO_ASSET: Record<string, string> = { ...CONTRACTS, ...CONTRACT_ALIASES };

// Asset key -> metadata, used by the exporter to group rows into workbooks.
const ASSET_META: Record<string, AssetMeta> = Object.fromEntries(
  ASSETS.map((asset) => [asset.key, asset]),
);

export {
  ROOT,
  DATA_DIR,
  RAW_DIR,
  OUTPUT_DIR,
  WINDOW_DAYS,
  CFTC_BASE,
  LEGACY_FILES,
  DATE_COL,
  NAME_COL,
  CATEGORIES,
  CATEGORY_FILES,
  CATEGORY_JSON_FILES,
  WINDOW_YEARS,
  ASSETS,
  ASSET_META,
  CONTRACTS,
  CONTRACT_ALIASES,
  NAME_TO_ASSET,
};
