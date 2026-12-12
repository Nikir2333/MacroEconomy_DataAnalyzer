'use strict';

// Persistent store for the HSI / HK M2 monthly view. Keyed by yyyy-mm so both
// sources merge deterministically. CFTC revises past values, so new rows always
// overwrite old ones for the same month.

import fs from 'fs';
import path from 'path';
import { HSI_M2_STORE_FILE, HSI_M2_WINDOW_DAYS } from '../config';
import { HkM2Row, HkM2Store } from './types';

type RawRow = Omit<HkM2Row, 'm2_yoy' | 'm2_pulse'>;

function emptyStore(): HkM2Store {
  return { updatedAt: '', rows: {} };
}

/** Load the on-disk store, tolerating a missing or corrupt file. */
export function loadHkM2Store(): HkM2Store {
  if (!fs.existsSync(HSI_M2_STORE_FILE)) return emptyStore();
  try {
    const parsed = JSON.parse(fs.readFileSync(HSI_M2_STORE_FILE, 'utf8')) as HkM2Store;
    if (!parsed.rows || typeof parsed.rows !== 'object') return emptyStore();
    return parsed;
  } catch {
    return emptyStore();
  }
}

/** Merge fetched rows into the store, prune to the rolling window, and save. */
export function mergeHkM2Store(fetched: RawRow[]): {
  store: HkM2Store;
  added: number;
  revised: number;
  pruned: number;
} {
  const store = loadHkM2Store();
  let added = 0;
  let revised = 0;

  for (const row of fetched) {
    const key = row.month;
    const prev = store.rows[key];
    if (!prev) added += 1;
    else if (JSON.stringify(prev) !== JSON.stringify(row)) revised += 1;
    store.rows[key] = row;
  }

  // Rolling window: keep a 12-month warm-up buffer beyond the export window so
  // the yoy (t-12) and pulse (t-15) bases survive for the oldest exported rows.
  const latest = Object.keys(store.rows).sort().slice(-1)[0] ?? '';
  const cutoff = new Date(`${latest}-01T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - HSI_M2_WINDOW_DAYS);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 15);
  const cutoffMonth = cutoff.toISOString().slice(0, 7);
  let pruned = 0;
  for (const key of Object.keys(store.rows)) {
    if (key < cutoffMonth) {
      delete store.rows[key];
      pruned += 1;
    }
  }

  store.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(HSI_M2_STORE_FILE), { recursive: true });
  fs.writeFileSync(HSI_M2_STORE_FILE, JSON.stringify(store));
  return { store, added, revised, pruned };
}

/**
 * Build the final rows from the store: date-descending, with m2_yoy and
 * m2_pulse derived point-in-time from the raw M2 series.
 *   m2_yoy   = (m2_hkd[t] / m2_hkd[t-12] - 1) * 100
 *   m2_pulse = m2_yoy[t] - m2_yoy[t-3]   (acceleration over one quarter)
 * Raw columns are never modified; derived columns are appended only.
 */
export function buildHkM2Rows(store: HkM2Store): HkM2Row[] {
  const months = Object.keys(store.rows).sort().reverse(); // newest first
  const byMonth = store.rows;

  return months.map((month) => {
    const raw = byMonth[month];
    const m2Now = raw.m2_hkd;
    const prev12 = byMonth[shiftMonth(month, -12)]?.m2_hkd ?? null;
    const yoyNow = m2Now !== null && prev12 !== null && prev12 !== 0
      ? (m2Now / prev12 - 1) * 100
      : null;

    let pulse: number | null = null;
    if (yoyNow !== null) {
      const yoyPrev3Month = shiftMonth(month, -3);
      const m2Prev3 = byMonth[yoyPrev3Month]?.m2_hkd ?? null;
      const m2Prev3Base = byMonth[shiftMonth(yoyPrev3Month, -12)]?.m2_hkd ?? null;
      if (m2Prev3 !== null && m2Prev3Base !== null && m2Prev3Base !== 0) {
        const yoyPrev3 = (m2Prev3 / m2Prev3Base - 1) * 100;
        pulse = yoyNow - yoyPrev3;
      }
    }

    return { ...raw, m2_yoy: yoyNow, m2_pulse: pulse };
  });
}

/** Return the oldest month allowed in the export window (warm-up excluded). */
export function exportCutoffMonth(): string {
  const now = new Date();
  const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  cutoff.setUTCDate(cutoff.getUTCDate() - HSI_M2_WINDOW_DAYS);
  return cutoff.toISOString().slice(0, 7);
}

/** Trim built rows to the rolling export window, dropping the warm-up months. */
export function trimHkM2Rows(rows: HkM2Row[], cutoffMonth: string): HkM2Row[] {
  return rows.filter((row) => row.month >= cutoffMonth);
}

/** Shift a yyyy-mm month key by n months. */
function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}
