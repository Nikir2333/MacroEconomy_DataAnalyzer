'use strict';

// Dividend thermometer collector. Four independent inputs, merged by date:
//   1. CSIndex legacy .xls  -> dividend yield (D/P2) and PE (P/E2), recent ~20 days
//   2. ChinaBond HTML curve -> 10-year government bond yield
//   3. Eastmoney daily K    -> index close/amount for the tracked index and CSI 800
//   4. Option forum QVIX    -> 300ETF implied volatility
//
// Every provider is fetched for its full available history in one weekend run;
// rows older than the rolling window are pruned by the store, not here.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import XLSX from 'xlsx';
import {
  DIVIDEND_INDEX_CODE,
  DIVIDEND_BENCHMARK_CODE,
  DIVIDEND_RAW_DIR,
  CSINDEX_INDICATOR_URL,
  CHINABOND_HISTORY_URL,
  QVIX_CSV_URL,
  CSINDEX_PERF_URL,
} from '../config';
import { DividendRow } from './types';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
const EM_BASE = 'https://push2his.eastmoney.com/api/qt/stock/kline/get';

export interface FetchOutcome {
  /** Partial rows keyed by `${indexCode}|${date}`, merged into the store. */
  updates: Map<string, Partial<DividendRow>>;
  /** Human-readable source tag, e.g. "csindex/network". */
  source: string;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function cachePath(name: string): string {
  return path.join(DIVIDEND_RAW_DIR, name);
}

function readCache(name: string): Buffer | null {
  const file = cachePath(name);
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}

function writeCache(name: string, data: Buffer): void {
  fs.mkdirSync(DIVIDEND_RAW_DIR, { recursive: true });
  fs.writeFileSync(cachePath(name), data);
}

/** Fetch bytes with Node first / curl fallback, then fall back to local cache. */
async function fetchBytes(
  url: string,
  referer: string,
  cacheName: string,
): Promise<{ data: Buffer; source: 'network' | 'cache' }> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Referer: referer },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length === 0) throw new Error('empty response');
    writeCache(cacheName, data);
    return { data, source: 'network' };
  } catch {
    // Node fetch is frequently blocked by the local proxy; curl is more robust.
  }

  fs.mkdirSync(DIVIDEND_RAW_DIR, { recursive: true });
  const temp = cachePath(`.download-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`);
  try {
    execFileSync(
      'curl',
      [
        '-sS', '-L', '--retry', '2', '--retry-delay', '2', '-m', '60',
        '-A', UA, '-H', `Referer: ${referer}`, '-o', temp, url,
      ],
      { timeout: 70000, stdio: 'ignore' },
    );
    const data = fs.readFileSync(temp);
    if (!data.length) throw new Error('empty response');
    writeCache(cacheName, data);
    return { data, source: 'network' };
  } catch {
    const cached = readCache(cacheName);
    if (cached) return { data: cached, source: 'cache' };
    throw new Error(`download failed: ${url}`);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}

/** Normalize yyyymmdd / yyyy/mm/dd / yyyy-mm-dd into ISO yyyy-mm-dd. */
function isoDate(raw: string): string | null {
  const digits = String(raw).trim().replace(/[\/\-.]/g, '');
  if (!/^\d{8}$/.test(digits)) return null;
  const y = digits.slice(0, 4);
  const m = digits.slice(4, 6);
  const d = digits.slice(6, 8);
  return `${y}-${m}-${d}`;
}

function finite(value: unknown): number | null {
  const n = Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

function key(indexCode: string, date: string): string {
  return `${indexCode}|${date}`;
}

/**
 * CSIndex valuation sheet. Uses dividend_yield2 (calculation shares), which is
 * the correct field for dividend-weighted indices; pe2 is its matching PE.
 */
export async function fetchDividendYield(): Promise<FetchOutcome> {
  const url = CSINDEX_INDICATOR_URL.replace('{code}', DIVIDEND_INDEX_CODE);
  const { data, source } = await fetchBytes(url, 'https://www.csindex.com.cn/', `csindex-${DIVIDEND_INDEX_CODE}.xls`);
  const wb = XLSX.read(data, { type: 'buffer' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) throw new Error('CSIndex sheet is empty');
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { header: 1 }) as unknown as unknown[][];

  const updates = new Map<string, Partial<DividendRow>>();
  for (const row of rows) {
    if (!row || row.length < 7) continue;
    const date = isoDate(String(row[0] ?? ''));
    if (!date) continue;
    updates.set(key(DIVIDEND_INDEX_CODE, date), {
      indexCode: DIVIDEND_INDEX_CODE,
      date,
      dividendYield2: finite(row[9]),
      dividendYield1: finite(row[8]),
      pe2: finite(row[7]),
    });
  }
  if (updates.size === 0) throw new Error('CSIndex sheet has no usable rows');
  return { updates, source: `csindex/${source}` };
}

/**
 * ChinaBond yield curve. The endpoint returns an HTML table whose first data
 * row is "ChinaBond Treasury Yield Curve"; the 10-year value is the 7th number
 * after the date (3m, 6m, 1y, 3y, 5y, 7y, 10y). One request per calendar year,
 * because the service rejects spans of a year or more.
 */
export async function fetchBondYield(years: string[]): Promise<FetchOutcome> {
  const updates = new Map<string, Partial<DividendRow>>();
  let lastSource = 'cache';

  for (const year of years) {
    const start = `${year}-01-01`;
    const end = `${year}-12-31`;
    const url =
      `${CHINABOND_HISTORY_URL}?startDate=${start}&endDate=${end}` +
      `&gjqx=0&qxId=ycqx&locale=cn_ZH`;
    const { data, source } = await fetchBytes(url, 'https://yield.chinabond.com.cn/', `chinabond-${year}.html`);
    lastSource = source;
    const html = data.toString('utf8').replace(/&nbsp;/g, '');
    const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];

    for (const row of rows) {
      if (!row.includes('中债国债收益率曲线')) continue;
      const cells = Array.from(row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map(
        (m) => m[1].replace(/<[^>]+>/g, '').trim(),
      );
      // cells[0] = curve name, cells[1] = date, then 3m/6m/1y/3y/5y/7y/10y/30y
      if (cells.length < 9) continue;
      const date = isoDate(cells[1]);
      if (!date) continue;
      updates.set(key(DIVIDEND_INDEX_CODE, date), {
        indexCode: DIVIDEND_INDEX_CODE,
        date,
        bondYield10y: finite(cells[8]),
      });
    }
  }

  if (updates.size === 0) throw new Error('ChinaBond response has no treasury curve rows');
  return { updates, source: `chinabond/${lastSource}` };
}

/** Parse Eastmoney daily klines: date, open, close, high, low, volume, amount, amplitude. */
export async function fetchIndexDaily(
  indexCode: string,
  secid: string,
  beg: string,
  field: 'amount' | 'benchmarkAmount',
  closeField: 'close' | 'benchmarkClose',
): Promise<FetchOutcome> {
  const url =
    `${EM_BASE}?secid=${secid}&klt=101&fqt=0` +
    `&beg=${beg.replace(/-/g, '')}&end=20500101` +
    '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58';
  const { data, source } = await fetchBytes(url, 'https://quote.eastmoney.com/', `dividend-em-${indexCode}.json`);
  let payload: { data?: { klines?: string[] } };
  try {
    payload = JSON.parse(data.toString('utf8'));
  } catch {
    throw new Error(`Eastmoney ${indexCode} response is not JSON`);
  }
  const lines = payload.data?.klines;
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new Error(`Eastmoney ${indexCode} response has no klines`);
  }

  const updates = new Map<string, Partial<DividendRow>>();
  for (const line of lines) {
    const f = String(line).split(',');
    if (f.length < 7) continue;
    const date = isoDate(f[0]);
    if (!date) continue;
    updates.set(key(DIVIDEND_INDEX_CODE, date), {
      indexCode: DIVIDEND_INDEX_CODE,
      date,
      [field]: finite(f[6]),
      [closeField]: finite(f[2]),
    });
  }
  return { updates, source: `eastmoney-${indexCode}/${source}` };
}

/**
 * CSIndex perf endpoint. Despite its `peg` key, the value is PE-TTM and comes
 * with a full daily history. Used to back-fill dividend yield from the payout
 * ratio observed in the recent official D/P2 snapshot.
 */
export async function fetchPeHistory(beg: string): Promise<FetchOutcome> {
  const url =
    `${CSINDEX_PERF_URL}?indexCode=${DIVIDEND_INDEX_CODE}` +
    `&startDate=${beg}&endDate=20500101`;
  const { data, source } = await fetchBytes(url, 'https://www.csindex.com.cn/', `csindex-pe-${DIVIDEND_INDEX_CODE}.json`);
  let payload: { data?: Array<Record<string, unknown>> };
  try {
    payload = JSON.parse(data.toString('utf8'));
  } catch {
    throw new Error('CSIndex perf response is not JSON');
  }
  if (!Array.isArray(payload.data) || payload.data.length === 0) {
    throw new Error('CSIndex perf response has no rows');
  }

  const updates = new Map<string, Partial<DividendRow>>();
  for (const item of payload.data) {
    const date = isoDate(String(item.tradeDate ?? ''));
    if (!date) continue;
    updates.set(key(DIVIDEND_INDEX_CODE, date), {
      indexCode: DIVIDEND_INDEX_CODE,
      date,
      peTtm: finite(item.peg), // PE-TTM proxy used only for yield back-fill
    });
  }
  return { updates, source: `csindex-pe/${source}` };
}

/** Parse the QVIX CSV. 300ETF block occupies columns 9..12; close is column 12. */
export async function fetchQvix(): Promise<FetchOutcome> {
  const { data, source } = await fetchBytes(QVIX_CSV_URL, 'http://1.optbbs.com/', 'qvix.csv');
  // The CSV is GBK-encoded, but the fields we use are ASCII (dates and numbers).
  const text = new TextDecoder('utf-8').decode(data);
  const updates = new Map<string, Partial<DividendRow>>();

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const f = line.split(',');
    if (f.length < 13) continue;
    const date = isoDate(f[0]);
    if (!date) continue;
    const value = finite(f[12]);
    if (value === null || value <= 0) continue; // skip #VALUE! / blank placeholders
    updates.set(key(DIVIDEND_INDEX_CODE, date), {
      indexCode: DIVIDEND_INDEX_CODE,
      date,
      qvix: value,
    });
  }
  if (updates.size === 0) throw new Error('QVIX response has no usable values');
  return { updates, source: `qvix/${source}` };
}

export { DIVIDEND_INDEX_CODE, DIVIDEND_BENCHMARK_CODE };
