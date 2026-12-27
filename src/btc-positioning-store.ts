'use strict';

// Store + derivation for the weekly BTC positioning observation.
// Raw CFTC values are persisted; ratios are derived point-in-time at export so
// a formula change never rewrites the stored source data.

import fs from 'fs';
import path from 'path';
import { BTC_STORE_FILE, BTC_WINDOW_DAYS, BTC_RAW_DIR } from '../config';
import { BtcCftcRaw, BtcExchangeSnapshot, BtcPositionRow, BtcStore } from './types';
import { isoWeek } from './btc-positioning-fetch';

function emptyStore(): BtcStore {
  return { updatedAt: '', rows: {} };
}

export function loadBtcStore(): BtcStore {
  if (!fs.existsSync(BTC_STORE_FILE)) return emptyStore();
  try {
    const parsed = JSON.parse(fs.readFileSync(BTC_STORE_FILE, 'utf8')) as BtcStore;
    if (!parsed.rows || typeof parsed.rows !== 'object') return emptyStore();
    return parsed;
  } catch {
    return emptyStore();
  }
}

/** Merge fetched rows into the store and prune to the rolling window. */
export function mergeBtcStore(
  fetched: Array<{ asset: string; date: string; raw: BtcCftcRaw }>,
): { store: BtcStore; added: number; revised: number; pruned: number } {
  const store = loadBtcStore();
  let added = 0;
  let revised = 0;
  for (const item of fetched) {
    const key = `${item.asset}|${item.date}`;
    if (store.rows[key]) revised += 1;
    else added += 1;
    store.rows[key] = item.raw;
  }

  const latest = Object.keys(store.rows).map((k) => k.split('|')[1]).sort().slice(-1)[0] ?? '';
  const cutoff = new Date(`${latest}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - BTC_WINDOW_DAYS);
  const cutoffDate = cutoff.toISOString().slice(0, 10);
  let pruned = 0;
  for (const key of Object.keys(store.rows)) {
    if (key.split('|')[1] < cutoffDate) {
      delete store.rows[key];
      pruned += 1;
    }
  }

  store.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(BTC_STORE_FILE), { recursive: true });
  fs.writeFileSync(BTC_STORE_FILE, JSON.stringify(store));
  return { store, added, revised, pruned };
}

/** Safe division: null when denominator is missing or zero. */
function divide(numerator: number | null, denominator: number | null): number | null {
  if (numerator === null || denominator === null || denominator === 0) return null;
  return numerator / denominator;
}

/** Net position as a percentage of open interest (cross-zero-safe). */
function netPctOi(long: number | null, short: number | null, oi: number | null): number | null {
  if (long === null || short === null || oi === null || oi === 0) return null;
  return ((long - short) / oi) * 100;
}

function round(value: number | null): number | null {
  return value === null || !Number.isFinite(value) ? null : Math.round(value * 10000) / 10000;
}

/**
 * Build final rows: date-descending per asset, with derived ratios and the
 * exchange snapshot matched on the ISO week of the CFTC report date. Snapshots
 * only exist from the first collector run, so earlier weeks stay null.
 */
export function buildBtcRows(
  store: BtcStore,
  snapshots: BtcExchangeSnapshot[],
): BtcPositionRow[] {
  const sorted = [...snapshots].sort((a, b) => a.week.localeCompare(b.week));

  const keys = Object.keys(store.rows);
  const rows: BtcPositionRow[] = keys.map((key) => {
    const [asset, date] = key.split('|');
    const raw = store.rows[key];
    const reportWeek = isoWeek(new Date(`${date}T00:00:00Z`));
    // Use the snapshot captured in the same week as the report, or the most
    // recent earlier one. Never attach a future snapshot to an older report.
    const snapshot = sorted.filter((s) => s.week <= reportWeek).slice(-1)[0] ?? null;
    const okSource = snapshot?.sources.find((s) => s.ok);
    return {
      asset,
      date,
      ...raw,
      dealerLongShortRatio: round(divide(raw.dealerLong, raw.dealerShort)),
      assetMgrLongShortRatio: round(divide(raw.assetMgrLong, raw.assetMgrShort)),
      levMoneyLongShortRatio: round(divide(raw.levMoneyLong, raw.levMoneyShort)),
      reportableLongShortRatio: round(divide(raw.reportableLong, raw.reportableShort)),
      dealerNetPctOi: round(netPctOi(raw.dealerLong, raw.dealerShort, raw.oi)),
      assetMgrNetPctOi: round(netPctOi(raw.assetMgrLong, raw.assetMgrShort, raw.oi)),
      levMoneyNetPctOi: round(netPctOi(raw.levMoneyLong, raw.levMoneyShort, raw.oi)),
      reportableNetPctOi: round(netPctOi(raw.reportableLong, raw.reportableShort, raw.oi)),
      exchangeCapturedAt: snapshot?.capturedAt ?? null,
      exchangeSource: okSource?.id ?? null,
      exchangeLongUsers: okSource?.longUsers ?? null,
      exchangeShortUsers: okSource?.shortUsers ?? null,
      exchangeUserLongShortRatio: round(okSource?.userLongShortRatio ?? null),
      exchangePositionSize: okSource?.positionSize ?? null,
      exchangeFundingRate: okSource?.fundingRate ?? null,
    };
  });

  rows.sort((a, b) => a.asset.localeCompare(b.asset) || b.date.localeCompare(a.date));
  return rows;
}

/** Load all stored weekly snapshots (newest first) for the JSON payload. */
export function loadSnapshots(): BtcExchangeSnapshot[] {
  if (!fs.existsSync(BTC_RAW_DIR)) return [];
  return fs.readdirSync(BTC_RAW_DIR)
    .filter((f) => /^\d{4}-W\d{2}\.json$/.test(f))
    .sort()
    .reverse()
    .flatMap((file) => {
      try {
        return [JSON.parse(fs.readFileSync(path.join(BTC_RAW_DIR, file), 'utf8')) as BtcExchangeSnapshot];
      } catch {
        return [];
      }
    });
}
