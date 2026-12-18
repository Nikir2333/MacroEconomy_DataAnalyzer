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
  PricePayload,
} from '../types';

const payloadCache = new Map<Category, Promise<CategoryPayload>>();
const priceCache = new Map<Category, Promise<PricePayload>>();
let dividendCache: Promise<DividendPayload> | null = null;
let hkM2Cache: Promise<HkM2Payload> | null = null;
let hotSearchCache: Promise<HotSearchPayload> | null = null;
let globalHeatCache: Promise<GlobalHeatPayload | null> | null = null;

export function loadPayload(category: Category): Promise<CategoryPayload> {
  if (!payloadCache.has(category)) {
    const url = `${import.meta.env.BASE_URL}data/${category.toLowerCase()}.json`;
    const request = fetch(url).then((response) => {
      if (!response.ok) {
        throw new Error(`${category} payload not found (${response.status}). Run the collector first.`);
      }
      return response.json() as Promise<CategoryPayload>;
    });
    payloadCache.set(category, request);
  }
  return payloadCache.get(category)!;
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
