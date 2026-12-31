// Static payload loaders. The collector emits one positioning JSON and one
// weekly price JSON per category into output/<Category>/; sync-data.mjs copies
// both into public/data. Fetching static assets removes the need for an API.

import type {
  Category,
  CategoryPayload,
  DividendPayload,
  GlobalHeatPayload,
  HkM2Payload,
  HotSearchPayload,
  PositionRow,
  PricePayload,
  XhsPayload,
} from '../types';

// The BTC collector writes flat numeric TFF keys (dealerLong, levMoneyShort,
// oi, …) rather than raw CFTC headers. Map them onto the TFF column names so
// PositioningChart / METRICS_BY_CATEGORY.Crypto work unchanged.
const BTC_TO_TFF: Record<string, string> = {
  oi: 'Open_Interest_All',
  dealerLong: 'Dealer_Positions_Long_All',
  dealerShort: 'Dealer_Positions_Short_All',
  dealerSpreading: 'Dealer_Positions_Spread_All',
  assetMgrLong: 'Asset_Mgr_Positions_Long_All',
  assetMgrShort: 'Asset_Mgr_Positions_Short_All',
  assetMgrSpreading: 'Asset_Mgr_Positions_Spread_All',
  levMoneyLong: 'Lev_Money_Positions_Long_All',
  levMoneyShort: 'Lev_Money_Positions_Short_All',
  levMoneySpreading: 'Lev_Money_Positions_Spread_All',
};

interface BtcPayload {
  title: string;
  updatedAt: string;
  columns: string[];
  assets: string[];
  rows: Array<Record<string, string | number | null>>;
}

export interface BtcDistributionBandView {
  label: string;
  minBtc: number;
  maxBtc: number | null;
  addresses: number;
  btc: number;
  supplyPct: number;
}
export interface BtcDistributionCumulativeView {
  minBtc: number;
  label: string;
  addresses: number;
  btc: number;
  cumulativePct: number;
}
export interface BtcDistributionThresholdView {
  targetPct: number;
  minBtc: number;
  addresses: number;
  cumulativePct: number;
  exact: boolean;
}
export interface BtcDistributionSnapshotView {
  week: string;
  capturedAt: string;
  sourceDate: string;
  totalFundedAddresses: number;
  totalBtc: number;
  bands: BtcDistributionBandView[];
}
export interface BtcAddressTrendView {
  week: string;
  date: string;
  fundedAddresses: number;
  circulatingBtc: number;
  medianBtc: number | null;
  medianBand: string | null;
  addressChangePct: number | null;
}
export interface BtcDistributionPayload {
  title: string;
  updatedAt: string;
  source: string;
  sourceUrl: string;
  note: string;
  latest: BtcDistributionSnapshotView | null;
  cumulative: BtcDistributionCumulativeView[];
  thresholds: BtcDistributionThresholdView[];
  snapshots: BtcDistributionSnapshotView[];
  addressTrend: BtcAddressTrendView[];
  addressTrendSource: string;
  addressTrendCached: boolean;
}

const payloadCache = new Map<Category, Promise<CategoryPayload>>();
const legacyCache = new Map<Category, Promise<CategoryPayload | null>>();
const btcCache: { current: Promise<CategoryPayload> | null } = { current: null };
let btcDistributionCache: Promise<BtcDistributionPayload | null> | null = null;
const priceCache = new Map<Category, Promise<PricePayload>>();
let dividendCache: Promise<DividendPayload> | null = null;
let hkM2Cache: Promise<HkM2Payload> | null = null;
let hotSearchCache: Promise<HotSearchPayload> | null = null;
let globalHeatCache: Promise<GlobalHeatPayload | null> | null = null;
let xhsHeatCache: Promise<XhsPayload> | null = null;

/** Optional retained Legacy COT payload; a missing file must not break the page. */
function loadLegacyPayload(category: Category): Promise<CategoryPayload | null> {
  if (!legacyCache.has(category)) {
    const url = `${import.meta.env.BASE_URL}data/${category.toLowerCase()}_legacy.json`;
    legacyCache.set(
      category,
      fetch(url)
        .then((response) => (response.ok ? (response.json() as Promise<CategoryPayload>) : null))
        .catch(() => null),
    );
  }
  return legacyCache.get(category)!;
}

/**
 * Merge retained Legacy COT columns into the active (Disaggregated / TFF) rows
 * by asset + report date. The two families use disjoint column names, so both
 * sets of series can be selected on the same chart; legacy never overwrites
 * active values.
 */
async function withLegacyRows(
  category: Category,
  primary: CategoryPayload,
): Promise<CategoryPayload> {
  const legacy = await loadLegacyPayload(category);
  if (!legacy) return primary;
  const byKey = new Map(legacy.rows.map((row) => [`${row.asset}|${row.date}`, row.values]));
  const rows = primary.rows.map((row) => {
    const legacyValues = byKey.get(`${row.asset}|${row.date}`);
    return legacyValues
      ? { ...row, values: { ...row.values, ...legacyValues } }
      : row;
  });
  const columns = [
    ...primary.columns,
    ...legacy.columns.filter((column) => !primary.columns.includes(column)),
  ];
  return { ...primary, columns, legacySourceReport: legacy.sourceReport, rows };
}

export function loadPayload(category: Category): Promise<CategoryPayload> {
  if (!payloadCache.has(category)) {
    const url = `${import.meta.env.BASE_URL}data/${category.toLowerCase()}.json`;
    const request = fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`${category} payload not found (${response.status}). Run the collector first.`);
        }
        return response.json() as Promise<CategoryPayload>;
      })
      .then((data) => withLegacyRows(category, data));
    payloadCache.set(category, request);
  }
  return payloadCache.get(category)!;
}

/**
 * BTC positioning payload. Written by `npm run btc` as btc_positioning.json
 * with flat numeric keys; adapted here to the shared CategoryPayload shape so
 * the exact same AssetPage + PositioningChart render as for Commodity.
 * Only the standard CME Bitcoin contract (`btc`) is exposed — `btcmicro` is
 * intentionally hidden from the UI.
 */
export function loadBtcPayload(): Promise<CategoryPayload> {
  if (!btcCache.current) {
    btcCache.current = fetch(`${import.meta.env.BASE_URL}data/btc_positioning.json`)
      .then((response) => {
        if (!response.ok) {
          throw new Error(
            `BTC payload not found (${response.status}). Run \`npm run btc\` first.`,
          );
        }
        return response.json() as Promise<BtcPayload>;
      })
      .then((raw): CategoryPayload => {
        const rows: PositionRow[] = raw.rows
          .filter((row) => row.asset === 'btc')
          .map((row) => {
            const values: Record<string, string | number> = {};
            for (const [flat, header] of Object.entries(BTC_TO_TFF)) {
              const value = row[flat];
              values[header] = typeof value === 'number' && Number.isFinite(value) ? value : 0;
            }
            // Carry the raw flat keys through as well: the BTC analytics
            // sub-charts (long/short ratios, concentration) read these directly.
            for (const [key, value] of Object.entries(row)) {
              if (key === 'asset' || key === 'date') continue;
              if (typeof value === 'number' && Number.isFinite(value)) values[key] = value;
            }
            return { asset: 'btc', date: String(row.date), values };
          });
        return {
          category: 'Crypto',
          updatedAt: raw.updatedAt,
          columns: Object.values(BTC_TO_TFF),
          assets: ['btc'],
          rows,
        };
      })
      .then((data) => withLegacyRows('Crypto', data));
  }
  return btcCache.current;
}

/** Weekly published BTC address distribution. Optional until `npm run btc:distribution` runs. */
export function loadBtcDistributionPayload(): Promise<BtcDistributionPayload | null> {
  if (!btcDistributionCache) {
    btcDistributionCache = fetch(`${import.meta.env.BASE_URL}data/btc_distribution.json`)
      .then((response) => {
        if (!response.ok) return null;
        return response.json() as Promise<BtcDistributionPayload>;
      })
      .catch(() => null);
  }
  return btcDistributionCache;
}

export function loadPricePayload(category: Category): Promise<PricePayload> {
  if (!priceCache.has(category)) {
    const url = `${import.meta.env.BASE_URL}data/${category.toLowerCase()}_prices.json`;
    const request = fetch(url).then((response) => {
      if (!response.ok) {
        throw new Error(
          `${category} price payload not found (${response.status}). Run \`npm run prices\` first.`,
        );
      }
      return response.json() as Promise<PricePayload>;
    });
    priceCache.set(category, request);
  }
  return priceCache.get(category)!;
}

/** Daily dividend inputs. Written by `npm run dividend` and copied by `npm run sync`. */
export function loadDividendPayload(): Promise<DividendPayload> {
  if (!dividendCache) {
    dividendCache = fetch(`${import.meta.env.BASE_URL}data/dividend.json`).then((response) => {
      if (!response.ok) {
        throw new Error(
          `Dividend payload not found (${response.status}). Run \`npm run dividend\` first.`,
        );
      }
      return response.json() as Promise<DividendPayload>;
    });
  }
  return dividendCache;
}

/** Monthly HSI / HK M2 pulse inputs. Written by `npm run hk-m2` and copied by `npm run sync`. */
export function loadHkM2Payload(): Promise<HkM2Payload> {
  if (!hkM2Cache) {
    hkM2Cache = fetch(`${import.meta.env.BASE_URL}data/hk_m2.json`).then((response) => {
      if (!response.ok) {
        throw new Error(
          `HK M2 payload not found (${response.status}). Run \`npm run hk-m2\` first.`,
        );
      }
      return response.json() as Promise<HkM2Payload>;
    });
  }
  return hkM2Cache;
}

/** Weekly hot-search attention snapshots. Written by `npm run hot-search`. */
export function loadHotSearchPayload(): Promise<HotSearchPayload> {
  if (!hotSearchCache) {
    hotSearchCache = fetch(`${import.meta.env.BASE_URL}data/hot_search.json`).then((response) => {
      if (!response.ok) {
        throw new Error(
          `Hot-search payload not found (${response.status}). Run \`npm run hot-search\` first.`,
        );
      }
      return response.json() as Promise<HotSearchPayload>;
    });
  }
  return hotSearchCache;
}

/** 7-day rolling Google Trends + Reddit series. Optional until `npm run global-heat` runs. */
export function loadGlobalHeatPayload(): Promise<GlobalHeatPayload | null> {
  if (!globalHeatCache) {
    globalHeatCache = fetch(`${import.meta.env.BASE_URL}data/global_heat.json`).then((response) => {
      if (!response.ok) return null;
      return response.json() as Promise<GlobalHeatPayload>;
    });
  }
  return globalHeatCache;
}

/** Weekly Xiaohongshu keyword-heat index. Written by `npm run xhs-heat`. */
export function loadXhsHeatPayload(): Promise<XhsPayload> {
  if (!xhsHeatCache) {
    xhsHeatCache = fetch(`${import.meta.env.BASE_URL}data/xhs_heat.json`).then((response) => {
      if (!response.ok) {
        throw new Error(
          `Xiaohongshu heat payload not found (${response.status}). Run \`npm run xhs-heat\` first.`,
        );
      }
      return response.json() as Promise<XhsPayload>;
    });
  }
  return xhsHeatCache;
}
