// Static payload loader. The collector emits one JSON file per category into
// output/<Category>/<category>.json; the sync script copies them to public/data.
// Fetching them as static assets removes the need for any API layer.

import type { Category, CategoryPayload } from '../types';

const cache = new Map<Category, Promise<CategoryPayload>>();

export function loadPayload(category: Category): Promise<CategoryPayload> {
  if (!cache.has(category)) {
    const url = `${import.meta.env.BASE_URL}data/${category.toLowerCase()}.json`;
    const request = fetch(url).then((response) => {
      if (!response.ok) {
        throw new Error(`${category} payload not found (${response.status}). Run the collector first.`);
      }
      return response.json() as Promise<CategoryPayload>;
    });
    cache.set(category, request);
  }
  return cache.get(category)!;
}
