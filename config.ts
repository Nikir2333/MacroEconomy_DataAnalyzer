'use strict';

import fs from 'fs';
import path from 'path';
import { AssetMeta, Category, ExchangeSource, PriceAssetMeta, XhsKeywordMeta } from './src/types';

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

// Annual futures-only archives, one per year; the current-year file grows
// weekly. Cover WINDOW_YEARS past years plus the current year so the cutoff
// never starves the earliest year of data.
//
// CFTC publishes two disjoint disaggregated report families:
//   - Disaggregated COT: physical commodities -> Producer/Merchant, Swap
//     Dealers, Managed Money, Other Reportables. Exact partition of Legacy
//     Commercial / Non-commercial.
//   - Traders in Financial Futures (TFF): currencies, rates, equity indexes
//     and crypto -> Dealer/Intermediary, Asset Manager/Institutional,
//     Leveraged Funds, Other Reportables. Reclassification by firm type, not
//     an exact sum of the Legacy buckets.
const reportArchives = (prefix: string, suffix: string): string[] => {
  const thisYear = new Date().getUTCFullYear();
  const files: string[] = [];
  for (let offset = WINDOW_YEARS; offset >= 0; offset -= 1) {
    files.push(`${prefix}${thisYear - offset}${suffix}`);
  }
  return files;
};
const DISAGG_FILES = reportArchives('fut_disagg_txt_', '.zip');
const TFF_FILES = reportArchives('fut_fin_txt_', '.zip');

// Legacy COT archive is retained alongside the two active report families so
// every asset page can show both the original Commercial / Noncommercial series
// and the newer Disaggregated / TFF series. Legacy mixes Swap Dealers into
// "Commercial", so it is kept as a clearly labelled legacy view, never merged
// silently into the newer classifications.
const LEGACY_FILES = reportArchives('deacot', '.zip');
const DATE_COL = 'As of Date in Form YYYY-MM-DD';
const NAME_COL = 'Market and Exchange Names';

// Both active report families use underscore headers.
const CFTC_REPORT_DATE_COL = 'Report_Date_as_YYYY-MM-DD';
const CFTC_REPORT_NAME_COL = 'Market_and_Exchange_Names';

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

// Weekly OHLC series live in their own pipeline and their own workbooks.
// The same asset keys are reused so the chart frontend can join the two later.
// Eastmoney serves weekly bars directly; Sina daily bars are a fallback for
// every series except the USD index, which has no working Sina symbol.
const PRICE_WINDOW_DAYS = WINDOW_YEARS * 365 + 7;

const PRICE_ASSETS: PriceAssetMeta[] = [
  { key: 'gold', category: 'Commodity', eastmoneySecid: '101.GC00Y', sinaSymbol: 'GC', sinaMarket: 'futures', sheetName: 'gold' },
  { key: 'silver', category: 'Commodity', eastmoneySecid: '101.SI00Y', sinaSymbol: 'SI', sinaMarket: 'futures', sheetName: 'silver' },
  { key: 'copper', category: 'Commodity', eastmoneySecid: '101.HG00Y', sinaSymbol: 'HG', sinaMarket: 'futures', sheetName: 'copper' },
  { key: 'wti', category: 'Commodity', eastmoneySecid: '102.CL00Y', sinaSymbol: 'CL', sinaMarket: 'futures', sheetName: 'wti' },
  { key: 'usd', category: 'Forex', eastmoneySecid: '100.UDI', sheetName: 'usd' },
  { key: 'eurusd', category: 'Forex', eastmoneySecid: '119.EURUSD', sinaSymbol: 'eurusd', sinaMarket: 'forex', sheetName: 'eurusd' },
  { key: 'gbpusd', category: 'Forex', eastmoneySecid: '119.GBPUSD', sinaSymbol: 'gbpusd', sinaMarket: 'forex', sheetName: 'gbpusd' },
  { key: 'usdjpy', category: 'Forex', eastmoneySecid: '119.USDJPY', sinaSymbol: 'usdjpy', sinaMarket: 'forex', sheetName: 'usdjpy' },
  { key: 'audusd', category: 'Forex', eastmoneySecid: '119.AUDUSD', sinaSymbol: 'audusd', sinaMarket: 'forex', sheetName: 'audusd' },
  { key: 'nzdusd', category: 'Forex', eastmoneySecid: '119.NZDUSD', sinaSymbol: 'nzdusd', sinaMarket: 'forex', sheetName: 'nzdusd' },
  { key: 'usdcad', category: 'Forex', eastmoneySecid: '119.USDCAD', sinaSymbol: 'usdcad', sinaMarket: 'forex', sheetName: 'usdcad' },
];

const PRICE_ASSET_META: Record<string, PriceAssetMeta> = Object.fromEntries(
  PRICE_ASSETS.map((asset) => [asset.key, asset]),
);

const PRICE_CATEGORY_FILES: Record<Category, string> = {
  Commodity: 'commodity_prices.xlsx',
  Forex: 'forex_prices.xlsx',
  Stock: 'stock_prices.xlsx',
  Crypto: 'crypto_prices.xlsx',
};

const PRICE_CATEGORY_JSON_FILES: Record<Category, string> = {
  Commodity: 'commodity_prices.json',
  Forex: 'forex_prices.json',
  Stock: 'stock_prices.json',
  Crypto: 'crypto_prices.json',
};

const PRICE_RAW_DIR = path.join(DATA_DIR, 'raw', 'prices');
const PRICE_STORE_FILE = path.join(DATA_DIR, 'price-store.json');

// Dividend thermometer inputs. This is a separate, weekend-updated pipeline:
// one snapshot per trading day, stored in its own JSON store and workbook.
// CSI Dividend (000922) is the tracked index and CSI 800 (000906) is the
// crowding denominator. Keep codes configurable so more indices can be added.
const DIVIDEND_INDEX_CODE = '000922';
const DIVIDEND_BENCHMARK_CODE = '000906';
const DIVIDEND_WINDOW_DAYS = WINDOW_YEARS * 365 + 7;

// Dividend is a Stock category dataset: keep its workbooks and payload inside
// output/Stock alongside future equity data, never at the output root.
const DIVIDEND_OUTPUT_DIR = path.join(OUTPUT_DIR, 'Stock');
const DIVIDEND_RAW_DIR = path.join(DATA_DIR, 'raw', 'dividend');
const DIVIDEND_STORE_FILE = path.join(DATA_DIR, 'dividend-store.json');
const DIVIDEND_OUTPUT_FILE = path.join(DIVIDEND_OUTPUT_DIR, 'dividend_temperature.xlsx');
// Browser-facing payload: raw daily inputs only. The weight-dependent signal
// is recomputed in the frontend so sliders can change it without a rebuild.
const DIVIDEND_JSON_FILE = path.join(DIVIDEND_OUTPUT_DIR, 'dividend.json');
// Validation report is written by the backtest script itself, so it never
// depends on a shell redirect that could place it at the output root.
const DIVIDEND_BACKTEST_REPORT_FILE = path.join(DIVIDEND_OUTPUT_DIR, 'dividend_backtest_report.txt');

// HSI vs Hong Kong M2 (long-cycle turning points). Monthly grain because M2 is
// only published monthly; HSI uses Eastmoney monthly bars aligned to month end.
// Stored under Stock/ in its own workbook, never mixed with CFTC positioning.
const HSI_M2_WINDOW_DAYS = WINDOW_YEARS * 365 + 40;
const HSI_EASTMONEY_SECID = '100.HSI';
const HKMA_M2_URL = 'https://api.hkma.gov.hk/public/market-data-and-statistics/monthly-statistical-bulletin/money/supply-unadjusted-fc';
const HKMA_M2_SEGMENTS = ['new', 'old'] as const;
const HSI_M2_OUTPUT_DIR = path.join(OUTPUT_DIR, 'Stock');
const HSI_M2_XLSX_FILE = path.join(HSI_M2_OUTPUT_DIR, 'hk_m2.xlsx');
const HSI_M2_JSON_FILE = path.join(HSI_M2_OUTPUT_DIR, 'hk_m2.json');
const HSI_M2_STORE_FILE = path.join(DATA_DIR, 'hk-m2-store.json');
const HSI_M2_RAW_DIR = path.join(DATA_DIR, 'raw', 'hk-m2');

// Value–Volume momentum: stage 1 of the chip-distribution / liquidity-imbalance
// framework. Shares the Stock output folder with dividend and HSI/M2, but has its
// own workbook and browser payload so the JSON contract stays independent.
const VV_OUTPUT_DIR = path.join(OUTPUT_DIR, 'Stock');
const VV_XLSX_FILE = path.join(VV_OUTPUT_DIR, 'vv_momentum.xlsx');
const VV_JSON_FILE = path.join(VV_OUTPUT_DIR, 'vv_momentum.json');

// BTC weekly positioning observation (Crypto). CFTC CME Bitcoin futures are the
// accessible core: the Legacy COT report carries top-4/8 trader concentration
// and commercial / noncommercial long-short positions. Two CME contracts are
// tracked (standard + micro) so neither size class is silently dropped.
// Crypto exchange APIs are only an auxiliary snapshot: most are blocked by the
// local proxy, so they are attempted with a short timeout and stored as
// ok:false instead of failing the whole run. Gate.io is currently reachable.
const BTC_CONTRACTS: AssetMeta[] = [
  { key: 'btc', contractName: 'BITCOIN - CHICAGO MERCANTILE EXCHANGE', category: 'Crypto', sheetName: 'btc' },
  { key: 'btcmicro', contractName: 'MICRO BITCOIN - CHICAGO MERCANTILE EXCHANGE', category: 'Crypto', sheetName: 'btcmicro' },
];
const BTC_CONTRACT_NAMES: Record<string, string> = Object.fromEntries(
  BTC_CONTRACTS.map((asset) => [asset.contractName, asset.key]),
);

// Report-family-specific contract lookup. Disaggregated covers physical
// commodities only; TFF covers financial contracts only. Keeping them separate
// makes an accidental cross-family contract match impossible.
const DISAGG_NAME_TO_ASSET: Record<string, string> = {
  ...Object.fromEntries(
    ASSETS.filter((asset) => asset.category === 'Commodity')
      .map((asset) => [asset.contractName, asset.key]),
  ),
  'COPPER-GRADE #1 - COMMODITY EXCHANGE INC.': 'copper',
};
const TFF_NAME_TO_ASSET: Record<string, string> = {
  ...Object.fromEntries(
    ASSETS.filter((asset) => asset.category === 'Forex')
      .map((asset) => [asset.contractName, asset.key]),
  ),
  'BRITISH POUND STERLING - CHICAGO MERCANTILE EXCHANGE': 'gbpusd',
  'NEW ZEALAND DOLLAR - CHICAGO MERCANTILE EXCHANGE': 'nzdusd',
  'U.S. DOLLAR INDEX - ICE FUTURES U.S.': 'usd',
};
const BTC_ASSET_META: Record<string, AssetMeta> = Object.fromEntries(
  BTC_CONTRACTS.map((asset) => [asset.key, asset]),
);
const BTC_WINDOW_DAYS = WINDOW_DAYS;
const BTC_OUTPUT_DIR = path.join(OUTPUT_DIR, 'Crypto');
const BTC_XLSX_FILE = path.join(BTC_OUTPUT_DIR, 'btc_positioning.xlsx');
const BTC_JSON_FILE = path.join(BTC_OUTPUT_DIR, 'btc_positioning.json');
const BTC_STORE_FILE = path.join(DATA_DIR, 'btc-positioning-store.json');
const BTC_RAW_DIR = path.join(DATA_DIR, 'raw', 'btc-positioning');

// BTC on-chain address distribution (free public source, no key). The
// distribution is a snapshot published by bitcoin.rich sourced from the public
// BitInfoCharts rich list; it is NOT a live chain scan. We store one snapshot
// per ISO week and derive the "top N addresses hold X% of supply" bands from
// the published figures — no power-law fitting or invented numbers.
const BTC_DISTRIBUTION_URL = 'https://bitcoin.rich/rich-list';
const BTC_DISTRIBUTION_STORE_FILE = path.join(DATA_DIR, 'btc-distribution-store.json');
const BTC_DISTRIBUTION_RAW_DIR = path.join(DATA_DIR, 'raw', 'btc-distribution');
const BTC_DISTRIBUTION_XLSX_FILE = path.join(BTC_OUTPUT_DIR, 'btc_distribution.xlsx');
const BTC_DISTRIBUTION_JSON_FILE = path.join(BTC_OUTPUT_DIR, 'btc_distribution.json');

// BTC address-count time series (Coin Metrics Community API, free, no key).
// Provides real daily history for the number of funded addresses (AdrBalCnt)
// and circulating supply (SplyCur), resampled to weekly. This is a network-wide
// address series — NOT the top-holder concentration from the published bands.
// A failed fetch reuses the cached raw response so the export never loses data.
const COINMETRICS_COMMUNITY_URL = 'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics';
const BTC_ADDRESS_TREND_CACHE = path.join(DATA_DIR, 'raw', 'btc-address-trend.json');
const BTC_ADDRESS_TREND_YEARS = 5;

// Median holdings need a published address-balance distribution. Coin Metrics
// Community and other free sources publish only band counts, never an exact
// median, so we use Bitview's free, keyless daily balance-band series and apply
// the standard grouped-median formula (explicitly labelled as an estimate).
// Nothing is fitted or extrapolated: every input is a published band count.
const BITVIEW_API_URL = 'https://bitview.space/api';
const BTC_MEDIAN_BANDS_CACHE = path.join(DATA_DIR, 'raw', 'btc-balance-bands.json');

// Exchange snapshots are point-in-time auxiliaries capped by a short timeout.
// Include the two most common public long/short endpoints plus Gate.io's
// contract stats (long_users / short_users / position_size) which is reachable
// from this environment. Each source is attempted independently.
const BTC_EXCHANGE_SOURCES: ExchangeSource[] = [
  {
    id: 'gateio',
    label: 'Gate.io BTC_USDT perpetual',
    url: 'https://api.gateio.ws/api/v4/futures/usdt/contracts/BTC_USDT',
  },
  {
    id: 'binance',
    label: 'Binance USD-M BTC top trader position ratio',
    url: 'https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol=BTCUSDT&period=1d&limit=1',
  },
  {
    id: 'okx',
    label: 'OKX BTC long/short ratio',
    url: 'https://www.okx.com/api/v5/rubik/stat/contracts/long-short-ratio?ccy=BTC&period=1D',
  },
];

// Xiaohongshu keyword-heat observation (Stock). DataXAPI is the per-call data
// source: `xiaohongshu.notes.search` supplies one fixed-sort first page of note
// cards (likes / saves / comments on each card), and
// `xiaohongshu.pgy.keywords.history` supplies a real platform-side daily
// related-content count so the 发文 term of the 中科网联 formula is never the
// fixed page-one note count. Two calls per keyword, no pagination. The key is
// read only from DATAXAPI_API_KEY and is never stored in the repo.
const XHS_KEYWORDS: XhsKeywordMeta[] = [
  { label: '黄金', query: '黄金' },
  { label: '白银', query: '白银' },
  { label: 'BTC', query: '比特币' },
  { label: '半导体', query: '半导体' },
  { label: '英伟达', query: '英伟达' },
];
const XHS_API_BASE = 'https://api.dataxapi.com/v1';
const XHS_SEARCH_ENDPOINT = `${XHS_API_BASE}/xiaohongshu/notes/search`;
const XHS_KEYWORD_HISTORY_ENDPOINT = `${XHS_API_BASE}/xiaohongshu/pgy/keywords/history`;
// `latest` keeps the sample fresh so cumulative interaction counts are
// comparable week to week; `full` view is required for ext.is_sponsored.
const XHS_SORT = 'latest';
const XHS_VIEW = 'full';
const XHS_WINDOW_DAYS = 30;
const XHS_PAGE_LIMIT = 20;
const XHS_RAW_DIR = path.join(DATA_DIR, 'raw', 'xhs-heat');
const XHS_STOCK_OUTPUT_DIR = path.join(OUTPUT_DIR, 'Stock');
const XHS_JSON_FILE = path.join(XHS_STOCK_OUTPUT_DIR, 'xhs_heat.json');

// CSIndex serves the official valuation sheet as a legacy .xls (recent ~20
// trading days only). dividend_yield2 is the correct field for dividend-weighted indices.
const CSINDEX_INDICATOR_URL =
  'https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/indicator/{code}indicator.xls';
// ChinaBond curve history: HTML table, one call per year (span must be < 1 year).
const CHINABOND_HISTORY_URL = 'https://yield.chinabond.com.cn/cbweb-pbc-web/pbc/historyQuery';
// Option forum QVIX: one wide CSV; 300ETF columns are 9..12, close is 12.
const QVIX_CSV_URL = 'http://1.optbbs.com/d/csv/d/k.csv';
// CSIndex perf endpoint: the `peg` field actually carries PE-TTM, with a long
// daily history. Used to back-fill dividend yield via payout ratio / PE.
const CSINDEX_PERF_URL = 'https://www.csindex.com.cn/csindex-home/perf/index-perf';

export {
  ROOT,
  DATA_DIR,
  RAW_DIR,
  OUTPUT_DIR,
  WINDOW_DAYS,
  CFTC_BASE,
  DISAGG_FILES,
  TFF_FILES,
  CFTC_REPORT_DATE_COL,
  CFTC_REPORT_NAME_COL,
  DISAGG_NAME_TO_ASSET,
  TFF_NAME_TO_ASSET,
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
  PRICE_WINDOW_DAYS,
  PRICE_ASSETS,
  PRICE_ASSET_META,
  PRICE_CATEGORY_FILES,
  PRICE_CATEGORY_JSON_FILES,
  PRICE_RAW_DIR,
  PRICE_STORE_FILE,
  DIVIDEND_INDEX_CODE,
  DIVIDEND_BENCHMARK_CODE,
  DIVIDEND_WINDOW_DAYS,
  DIVIDEND_OUTPUT_DIR,
  DIVIDEND_RAW_DIR,
  DIVIDEND_STORE_FILE,
  DIVIDEND_OUTPUT_FILE,
  DIVIDEND_JSON_FILE,
  DIVIDEND_BACKTEST_REPORT_FILE,
  HSI_M2_WINDOW_DAYS,
  HSI_EASTMONEY_SECID,
  HKMA_M2_URL,
  HKMA_M2_SEGMENTS,
  HSI_M2_OUTPUT_DIR,
  HSI_M2_XLSX_FILE,
  HSI_M2_JSON_FILE,
  HSI_M2_STORE_FILE,
  HSI_M2_RAW_DIR,
  VV_OUTPUT_DIR,
  VV_XLSX_FILE,
  VV_JSON_FILE,
  BTC_CONTRACTS,
  BTC_CONTRACT_NAMES,
  BTC_ASSET_META,
  BTC_WINDOW_DAYS,
  BTC_OUTPUT_DIR,
  BTC_XLSX_FILE,
  BTC_JSON_FILE,
  BTC_STORE_FILE,
  BTC_RAW_DIR,
  BTC_EXCHANGE_SOURCES,
  BTC_DISTRIBUTION_URL,
  BTC_DISTRIBUTION_STORE_FILE,
  BTC_DISTRIBUTION_RAW_DIR,
  BTC_DISTRIBUTION_XLSX_FILE,
  BTC_DISTRIBUTION_JSON_FILE,
  COINMETRICS_COMMUNITY_URL,
  BTC_ADDRESS_TREND_CACHE,
  BTC_ADDRESS_TREND_YEARS,
  BITVIEW_API_URL,
  BTC_MEDIAN_BANDS_CACHE,
  XHS_KEYWORDS,
  XHS_API_BASE,
  XHS_SEARCH_ENDPOINT,
  XHS_KEYWORD_HISTORY_ENDPOINT,
  XHS_SORT,
  XHS_VIEW,
  XHS_WINDOW_DAYS,
  XHS_PAGE_LIMIT,
  XHS_RAW_DIR,
  XHS_STOCK_OUTPUT_DIR,
  XHS_JSON_FILE,
  CSINDEX_INDICATOR_URL,
  CHINABOND_HISTORY_URL,
  QVIX_CSV_URL,
  CSINDEX_PERF_URL,
};
