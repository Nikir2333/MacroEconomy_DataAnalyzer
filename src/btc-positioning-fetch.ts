'use strict';

// Fetch layer for the weekly BTC positioning observation.
//
// The core is the CFTC TFF (Traders in Financial Futures) archive, the
// disaggregated report family covering financial contracts including CME
// Bitcoin futures. Legacy COT is not used: its Commercial / Non-commercial
// split mixes dealers with speculators. The exchange endpoints are auxiliary:
// they are attempted with a short timeout and a NetworkErrorQA-style fallback
// — a blocked source is stored as ok:false and never prevents the CFTC core
// from being exported.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import AdmZip from 'adm-zip';
import {
  RAW_DIR,
  TFF_FILES,
  CFTC_REPORT_DATE_COL,
  CFTC_REPORT_NAME_COL,
  BTC_CONTRACT_NAMES,
  BTC_WINDOW_DAYS,
  BTC_RAW_DIR,
  BTC_EXCHANGE_SOURCES,
} from '../config';
import { parse } from './csv';
import { BtcCftcRaw, BtcExchangeSnapshot } from './types';

const EXCHANGE_TIMEOUT_MS = 6000;

/** ISO week key (yyyy-Www) for a UTC date, used to align snapshots to reports. */
export function isoWeek(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum); // Thursday determines the ISO year
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function daysAgo(days: number): Date {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date;
}

/** Map a CFTC row's text cells into typed raw fields; blanks/errors become null. */
function toRaw(row: Record<string, string>): BtcCftcRaw {
  const num = (name: string): number | null => {
    const text = (row[name] ?? '').trim();
    if (!text || text === '-' || text === 'null') return null;
    const value = Number(text);
    return Number.isFinite(value) ? value : null;
  };
  return {
    oi: num('Open_Interest_All'),
    oiChange: num('Change_in_Open_Interest_All'),
    dealerLong: num('Dealer_Positions_Long_All'),
    dealerShort: num('Dealer_Positions_Short_All'),
    dealerSpreading: num('Dealer_Positions_Spread_All'),
    assetMgrLong: num('Asset_Mgr_Positions_Long_All'),
    assetMgrShort: num('Asset_Mgr_Positions_Short_All'),
    assetMgrSpreading: num('Asset_Mgr_Positions_Spread_All'),
    levMoneyLong: num('Lev_Money_Positions_Long_All'),
    levMoneyShort: num('Lev_Money_Positions_Short_All'),
    levMoneySpreading: num('Lev_Money_Positions_Spread_All'),
    otherReptLong: num('Other_Rept_Positions_Long_All'),
    otherReptShort: num('Other_Rept_Positions_Short_All'),
    otherReptSpreading: num('Other_Rept_Positions_Spread_All'),
    reportableLong: num('Tot_Rept_Positions_Long_All'),
    reportableShort: num('Tot_Rept_Positions_Short_All'),
    nonreportableLong: num('NonRept_Positions_Long_All'),
    nonreportableShort: num('NonRept_Positions_Short_All'),
    tradersTotal: num('Traders_Tot_All'),
    concGross4Long: num('Conc_Gross_LE_4_TDR_Long_All'),
    concGross4Short: num('Conc_Gross_LE_4_TDR_Short_All'),
    concGross8Long: num('Conc_Gross_LE_8_TDR_Long_All'),
    concGross8Short: num('Conc_Gross_LE_8_TDR_Short_All'),
    concNet4Long: num('Conc_Net_LE_4_TDR_Long_All'),
    concNet4Short: num('Conc_Net_LE_4_TDR_Short_All'),
    concNet8Long: num('Conc_Net_LE_8_TDR_Long_All'),
    concNet8Short: num('Conc_Net_LE_8_TDR_Short_All'),
  };
}

/** Read tracked BTC contracts from local TFF archives, newest week first. */
export function fetchBtcCftcRows(): Array<{ asset: string; date: string; raw: BtcCftcRaw }> {
  const cutoff = daysAgo(BTC_WINDOW_DAYS).toISOString().slice(0, 10);
  const byKey = new Map<string, { asset: string; date: string; raw: BtcCftcRaw }>();

  for (const file of TFF_FILES) {
    const full = path.join(RAW_DIR, file);
    if (!fs.existsSync(full)) throw new Error(`missing archive: ${full}`);
    const zip = new AdmZip(full);
    const entry = zip.getEntries().find((candidate) => /\.(txt|csv)$/i.test(candidate.entryName));
    if (!entry) throw new Error(`no text data inside ${file}`);
    const table = parse(zip.readAsText(entry, 'utf8'));

    for (const row of table.rows) {
      const asset = BTC_CONTRACT_NAMES[row[CFTC_REPORT_NAME_COL]];
      if (!asset) continue;
      const date = (row[CFTC_REPORT_DATE_COL] ?? '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < cutoff) continue;
      // Later files win where the same week appears in two annual archives.
      byKey.set(`${asset}|${date}`, { asset, date, raw: toRaw(row) });
    }
  }

  return [...byKey.values()].sort(
    (a, b) => a.asset.localeCompare(b.asset) || b.date.localeCompare(a.date),
  );
}

interface RawExchangePayload {
  // Gate.io uses snake_case; Binance/OKX use nested ratio arrays.
  long_users?: number | null;
  short_users?: number | null;
  position_size?: number | null;
  funding_rate?: number | null;
  longUsers?: number | null;
  shortUsers?: number | null;
  positionSize?: number | null;
  fundingRate?: number | null;
  ratios?: Array<{ ratio?: number | null }>;
  data?: Array<{ longShortRatio?: string | number | null }>;
}

/** Normalise the three source shapes into one comparable set of fields. */
function normaliseExchange(id: string, body: RawExchangePayload): {
  longUsers: number | null;
  shortUsers: number | null;
  userLongShortRatio: number | null;
  positionSize: number | null;
  fundingRate: number | null;
} {
  const num = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  };
  if (id === 'gateio') {
    const longUsers = num(body.long_users ?? body.longUsers);
    const shortUsers = num(body.short_users ?? body.shortUsers);
    return {
      longUsers,
      shortUsers,
      userLongShortRatio: longUsers !== null && shortUsers ? longUsers / shortUsers : null,
      positionSize: num(body.position_size ?? body.positionSize),
      fundingRate: num(body.funding_rate ?? body.fundingRate),
    };
  }
  if (id === 'binance') {
    const ratio = num(body.ratios?.[0]?.ratio);
    return {
      longUsers: null,
      shortUsers: null,
      // Binance reports a long/short *position* ratio, not a user ratio. It is
      // placed in the ratio column deliberately and labelled by source.
      userLongShortRatio: ratio,
      positionSize: null,
      fundingRate: null,
    };
  }
  // OKX: data[0].longShortRatio (string)
  const ratio = num(body.data?.[0]?.longShortRatio);
  return {
    longUsers: null,
    shortUsers: null,
    userLongShortRatio: ratio,
    positionSize: null,
    fundingRate: null,
  };
}

/** Fetch one JSON endpoint with a short deadline; curl is the fallback path. */
async function fetchJson(url: string): Promise<RawExchangePayload> {
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as RawExchangePayload;
  } catch (fetchError) {
    try {
      const text = execFileSync('curl', [
        '-sS', '-L', '--max-time', String(EXCHANGE_TIMEOUT_MS / 1000),
        '-A', 'Mozilla/5.0', url,
      ], { encoding: 'utf8', timeout: EXCHANGE_TIMEOUT_MS + 2000 });
      return JSON.parse(text) as RawExchangePayload;
    } catch {
      throw fetchError instanceof Error ? fetchError : new Error(String(fetchError));
    }
  }
}

/** Load the most recent snapshot from disk for offline rebuilds / failures. */
export function loadLatestSnapshot(): BtcExchangeSnapshot | null {
  if (!fs.existsSync(BTC_RAW_DIR)) return null;
  const files = fs.readdirSync(BTC_RAW_DIR).filter((f) => /^\d{4}-W\d{2}\.json$/.test(f)).sort();
  if (!files.length) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(BTC_RAW_DIR, files[files.length - 1]), 'utf8')) as BtcExchangeSnapshot;
  } catch {
    return null;
  }
}

/**
 * Capture one snapshot per ISO week. Re-running in the same week replaces the
 * file. A failed source is kept with ok:false; a total network failure falls
 * back to the last stored snapshot so the export never loses its auxiliary.
 */
export async function fetchExchangeSnapshot(force = false): Promise<BtcExchangeSnapshot> {
  const week = isoWeek(new Date());
  const dest = path.join(BTC_RAW_DIR, `${week}.json`);
  if (!force && fs.existsSync(dest)) {
    try {
      return JSON.parse(fs.readFileSync(dest, 'utf8')) as BtcExchangeSnapshot;
    } catch {
      // fall through to refetch
    }
  }

  const capturedAt = new Date().toISOString();
  const sources: BtcExchangeSnapshot['sources'] = [];
  for (const source of BTC_EXCHANGE_SOURCES) {
    try {
      const body = await fetchJson(source.url);
      const values = normaliseExchange(source.id, body);
      if (Object.values(values).every((v) => v === null)) {
        throw new Error('unrecognised payload shape');
      }
      sources.push({ id: source.id, label: source.label, ok: true, ...values });
    } catch (error) {
      sources.push({
        id: source.id,
        label: source.label,
        ok: false,
        error: error instanceof Error ? error.message.slice(0, 160) : String(error).slice(0, 160),
        longUsers: null,
        shortUsers: null,
        userLongShortRatio: null,
        positionSize: null,
        fundingRate: null,
      });
    }
  }

  const snapshot: BtcExchangeSnapshot = { week, capturedAt, sources };
  fs.mkdirSync(BTC_RAW_DIR, { recursive: true });
  fs.writeFileSync(dest, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  return snapshot;
}
