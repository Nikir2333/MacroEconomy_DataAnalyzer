'use strict';

// Local, database-free store for weekly OHLC bars. Each bar is keyed by
// `${asset}|${date}`, so a late revision to a week simply overwrites that key.

import fs from 'fs';
import path from 'path';
import { PRICE_STORE_FILE } from '../config';
import { PriceBar, PriceStore } from './types';

export function loadPriceStore(): PriceStore {
  if (!fs.existsSync(PRICE_STORE_FILE)) {
    return { updatedAt: '', bars: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(PRICE_STORE_FILE, 'utf8')) as PriceStore;
    if (parsed && parsed.bars && typeof parsed.bars === 'object') return parsed;
  } catch {
    // A corrupt store is ignored; the next fresh fetch rebuilds it.
  }
  return { updatedAt: '', bars: {} };
}

export function savePriceStore(store: PriceStore): void {
  fs.mkdirSync(path.dirname(PRICE_STORE_FILE), { recursive: true });
  store.updatedAt = new Date().toISOString();
  fs.writeFileSync(PRICE_STORE_FILE, JSON.stringify(store));
}

export function mergePriceBars(
  store: PriceStore,
  bars: PriceBar[],
  cutoff: string,
): { added: number; updated: number; pruned: number } {
  let added = 0;
  let updated = 0;

  for (const bar of bars) {
    const key = `${bar.asset}|${bar.date}`;
    if (store.bars[key]) updated += 1;
    else added += 1;
    store.bars[key] = bar;
  }

  let pruned = 0;
  for (const key of Object.keys(store.bars)) {
    if (key.slice(key.indexOf('|') + 1) < cutoff) {
      delete store.bars[key];
      pruned += 1;
    }
  }

  return { added, updated, pruned };
}

/** Latest week first, grouped by asset in the order of the incoming array. */
export function toSortedPriceBars(store: PriceStore): PriceBar[] {
  return Object.values(store.bars).sort((a, b) => {
    if (a.asset !== b.asset) return a.asset < b.asset ? -1 : 1;
    return a.date > b.date ? -1 : a.date < b.date ? 1 : 0;
  });
}
