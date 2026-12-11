// Static payload loaders. The collector emits one positioning JSON and one
// weekly price JSON per category into output/<Category>/; sync-data.mjs copies
// both into public/data. Fetching static assets removes the need for an API.

import type { Category, CategoryPayload, PricePayload } from '../types';

const payloadCache = new Map<Category, Promise<CategoryPayload>>();
const priceCache = new Map<Category, Promise<PricePayload>>();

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
