'use strict';

import fs from 'fs';
import path from 'path';
import { DATA_DIR } from '../config';
import { Category, ParseResult, PositionRecord, PositionStore } from './types';

const STORE_FILE = path.join(DATA_DIR, 'positions-store.json');

/** Load the persistent store; an unreadable file is treated as empty. */
export function loadStore(): PositionStore {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_FILE)) return { headers: {}, records: {} };
  try {
    const obj = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as PositionStore;
    return { headers: obj.headers || {}, records: obj.records || {} };
  } catch {
    return { headers: {}, records: {} };
  }
}

/**
 * Merge freshly parsed rows into the store.
 * Key is `${asset}|${date}`; new rows overwrite old ones because CFTC revises data.
 * A schema change (Legacy -> Disaggregated/TFF) replaces the per-category headers.
 */
export function mergeStore(parsed: ParseResult): {
  store: PositionStore;
  added: number;
  updated: number;
  pruned: number;
} {
  const store = loadStore();
  for (const category of Object.keys(parsed.headers) as Category[]) {
    const header = parsed.headers[category];
    if (header?.length) store.headers[category] = header;
  }

  let added = 0;
  let updated = 0;
  for (const rec of parsed.records) {
    const key = `${rec.asset}|${rec.date}`;
    if (store.records[key]) updated += 1;
    else added += 1;
    store.records[key] = rec.data;
  }

  // Drop rows outside the rolling window so the store never grows unbounded.
  const validKeys = new Set(parsed.records.map((rec) => `${rec.asset}|${rec.date}`));
  let pruned = 0;
  for (const key of Object.keys(store.records)) {
    if (!validKeys.has(key)) {
      delete store.records[key];
      pruned += 1;
    }
  }

  fs.writeFileSync(STORE_FILE, JSON.stringify(store));
  return { store, added, updated, pruned };
}

/** Flatten the keyed store into sorted records, grouped by asset and date descending. */
export function toSortedRecords(store: PositionStore): PositionRecord[] {
  const records = Object.keys(store.records).map((key) => {
    const [asset, date] = key.split('|');
    return { asset, date, data: store.records[key] };
  });

  records.sort((a, b) => {
    if (a.asset !== b.asset) return a.asset.localeCompare(b.asset);
    return b.date.localeCompare(a.date);
  });
  return records;
}

export { STORE_FILE };
