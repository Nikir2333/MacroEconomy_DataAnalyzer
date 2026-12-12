'use strict';

// Local, database-free store for dividend thermometer inputs. Rows are keyed
// by `${indexCode}|${date}`, so a late revision simply overwrites that key.
// Each source populates a subset of columns; merge keeps the rest intact.

import fs from 'fs';
import path from 'path';
import { DIVIDEND_STORE_FILE } from '../config';
import { DividendRow, DividendStore } from './types';

export function loadDividendStore(): DividendStore {
  if (!fs.existsSync(DIVIDEND_STORE_FILE)) {
    return { updatedAt: '', rows: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DIVIDEND_STORE_FILE, 'utf8')) as DividendStore;
    if (parsed && parsed.rows && typeof parsed.rows === 'object') return parsed;
  } catch {
    // A corrupt store is ignored; the next fresh fetch rebuilds it.
  }
  return { updatedAt: '', rows: {} };
}

export function saveDividendStore(store: DividendStore): void {
  fs.mkdirSync(path.dirname(DIVIDEND_STORE_FILE), { recursive: true });
  store.updatedAt = new Date().toISOString();
  fs.writeFileSync(DIVIDEND_STORE_FILE, JSON.stringify(store));
}

const FIELDS: Array<keyof DividendRow> = [
  'dividendYield2', 'dividendYield1', 'pe2', 'peTtm', 'estimatedYield',
  'bondYield10y', 'close', 'amount', 'benchmarkAmount', 'benchmarkClose', 'qvix',
];

/** Merge partial source updates into the store. Returns added/updated counts. */
export function mergeDividendRows(
  store: DividendStore,
  updates: Map<string, Partial<DividendRow>>,
): { added: number; updated: number } {
  let added = 0;
  let updated = 0;

  for (const [k, partial] of updates) {
    const existing = store.rows[k];
    if (!existing) {
      added += 1;
      store.rows[k] = {
        indexCode: partial.indexCode ?? k.slice(0, k.indexOf('|')),
        date: partial.date ?? k.slice(k.indexOf('|') + 1),
        dividendYield2: null,
        dividendYield1: null,
        pe2: null,
        peTtm: null,
        estimatedYield: null,
        bondYield10y: null,
        close: null,
        amount: null,
        benchmarkAmount: null,
        benchmarkClose: null,
        qvix: null,
      };
    } else {
      updated += 1;
    }
    const row = store.rows[k];
    for (const field of FIELDS) {
      const value = partial[field];
      if (value !== undefined) {
        (row[field] as number | null) = value as number | null;
      }
    }
  }
  return { added, updated };
}

/** Drop rows older than the rolling five-year window. */
export function pruneDividendRows(store: DividendStore, cutoff: string): number {
  let pruned = 0;
  for (const k of Object.keys(store.rows)) {
    const date = k.slice(k.indexOf('|') + 1);
    if (date < cutoff) {
      delete store.rows[k];
      pruned += 1;
    }
  }
  return pruned;
}

/**
 * Back-fill a long dividend-yield history from the stable payout ratio.
 * The official D/P2 sheet only publishes ~20 recent days, but payout = D/P2 x
 * P/E2 is near-constant (observed 0.463-0.466). For each row that has peTtm but
 * no official yield, estimatedYield = payout / peTtm * 100.
 * Returns the payout ratio used so callers can audit the estimate.
 */
export function backfillDividendYield(store: DividendStore): { payout: number; filled: number } {
  const observed: number[] = [];
  for (const row of Object.values(store.rows)) {
    if (row.dividendYield2 !== null && row.pe2 !== null && row.pe2 > 0) {
      observed.push((row.dividendYield2 * row.pe2) / 100);
    }
  }
  if (observed.length === 0) return { payout: 0, filled: 0 };
  observed.sort((a, b) => a - b);
  const payout = observed[Math.floor(observed.length / 2)];

  let filled = 0;
  for (const row of Object.values(store.rows)) {
    if (row.peTtm !== null && row.peTtm > 0) {
      row.estimatedYield = (payout / row.peTtm) * 100;
      filled += 1;
    }
  }
  return { payout, filled };
}

/** Latest date first, then by index code, ready for Excel export. */
export function toSortedDividendRows(store: DividendStore): DividendRow[] {
  return Object.values(store.rows).sort((a, b) => {
    if (a.date !== b.date) return a.date > b.date ? -1 : 1;
    return a.indexCode < b.indexCode ? -1 : a.indexCode > b.indexCode ? 1 : 0;
  });
}
