'use strict';

// Fetch the two inputs for the HSI / Hong Kong M2 long-cycle view:
//   1. HKMA money supply (unadjusted for foreign currency swap deposits),
//      monthly M1/M2/M3 by currency. segment=new covers 2018-07..; segment=old
//      reaches back to 1994 and is merged for completeness.
//   2. Eastmoney monthly OHLC bars for the Hang Seng Index (100.HSI, klt=103).
//
// Raw responses are cached under data/raw/hk-m2/ and reused if a request fails,
// matching the resilience pattern of the CFTC and price collectors.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  HKMA_M2_URL,
  HKMA_M2_SEGMENTS,
  HSI_EASTMONEY_SECID,
  HSI_M2_RAW_DIR,
} from '../config';
import { HkM2Row } from './types';

type RawMoneyRow = Record<string, string | number | null>;

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
const EM_REFERER = 'https://quote.eastmoney.com/';
const HKMA_REFERER = 'https://www.hkma.gov.hk/';

function cachePath(name: string): string {
  return path.join(HSI_M2_RAW_DIR, name);
}

function readCache(name: string): string | null {
  const file = cachePath(name);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

function writeCache(name: string, text: string): void {
  fs.mkdirSync(HSI_M2_RAW_DIR, { recursive: true });
  fs.writeFileSync(cachePath(name), text);
}

/** Fetch text with a Node first / curl fallback, bounded retries. */
async function fetchText(url: string, referer: string): Promise<string> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Referer: referer },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > 0) return text;
    throw new Error('empty response');
  } catch {
    // Node fetch is frequently blocked by the local proxy; curl is more robust.
  }

  fs.mkdirSync(HSI_M2_RAW_DIR, { recursive: true });
  const temp = cachePath(`.download-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`);
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      execFileSync(
        'curl',
        ['-sS', '-L', '--retry', '2', '--retry-delay', '2', '-m', '60', '-A', UA,
          '-H', `Referer: ${referer}`, '-o', temp, url],
        { timeout: 70000, stdio: 'ignore' },
      );
      const text = fs.readFileSync(temp, 'utf8');
      if (fs.existsSync(temp)) fs.unlinkSync(temp);
      if (!text) throw new Error('empty response');
      return text;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`fetch failed: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}

/** Fetch with local-cache fallback: return fresh text or the last valid copy. */
async function cachedFetch(url: string, cacheName: string, referer: string): Promise<string> {
  try {
    const body = await fetchText(url, referer);
    JSON.parse(body); // validate before trusting
    writeCache(cacheName, body);
    return body;
  } catch (error) {
    const cached = readCache(cacheName);
    if (cached) {
      JSON.parse(cached);
      console.warn(`[hk-m2] using cached ${cacheName}: ${(error as Error).message}`);
      return cached;
    }
    throw error;
  }
}

/** Parse HKMA money-supply payload: array of monthly rows, newest first. */
function parseMoney(json: string): RawMoneyRow[] {
  const parsed = JSON.parse(json);
  if (!parsed.header?.success) {
    throw new Error(`HKMA API error: ${parsed.header?.err_msg ?? 'unknown'}`);
  }
  const rows = parsed.result?.records ?? [];
  if (!rows.length) throw new Error('HKMA returned no records');
  return rows as RawMoneyRow[];
}

/** Parse Eastmoney monthly klines into a month -> OHLC map. */
function parseHsi(json: string): Map<string, { date: string; open: number; high: number; low: number; close: number }> {
  const parsed = JSON.parse(json);
  const klines = parsed.data?.klines ?? [];
  if (!klines.length) throw new Error('Eastmoney returned no HSI klines');
  const out = new Map<string, { date: string; open: number; high: number; low: number; close: number }>();
  for (const line of klines as string[]) {
    const f = line.split(',');
    // f51=date, f52=open, f53=close, f54=high, f55=low
    const date = f[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const month = date.slice(0, 7);
    const open = Number(f[1]);
    const close = Number(f[2]);
    const high = Number(f[3]);
    const low = Number(f[4]);
    if (![open, close, high, low].every(Number.isFinite)) continue;
    out.set(month, { date, open, high, low, close });
  }
  return out;
}

function num(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Fetch and join HSI + HKMA M2 into raw monthly rows (newest first). */
export async function fetchHkM2(): Promise<{
  rows: Omit<HkM2Row, 'm2_yoy' | 'm2_pulse'>[];
  sources: string[];
}> {
  const sources: string[] = [];

  // Money supply: merge segment=new and segment=old, deduped by end_of_month.
  // HKMA returns 100 per page; the five-year window needs only the first page
  // of segment=new, but we page until a short page to be safe for long cycles.
  const money = new Map<string, RawMoneyRow>();
  for (const segment of HKMA_M2_SEGMENTS) {
    for (let offset = 0; offset <= 500; offset += 100) {
      const url = `${HKMA_M2_URL}?segment=${segment}&offset=${offset}`;
      const body = await cachedFetch(url, `hkma-m2-${segment}-${offset}.json`, HKMA_REFERER);
      const rows = parseMoney(body);
      sources.push(`hkma:${segment}:${offset}`);
      for (const row of rows) {
        const month = String(row.end_of_month ?? '');
        if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && !money.has(month)) money.set(month, row);
      }
      if (rows.length < 100) break;
    }
  }

  // HSI monthly bars.
  const hsiUrl = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${HSI_EASTMONEY_SECID}&klt=103&fqt=0&beg=19900101&end=20500101&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58`;
  const hsiBody = await cachedFetch(hsiUrl, 'hsi-monthly.json', EM_REFERER);
  const hsi = parseHsi(hsiBody);
  sources.push('eastmoney:HSI:monthly');

  // Union of months from both sources, newest first. Keep rows where at least
  // one side has data so partial months remain visible for diagnosis.
  const months = new Set<string>([...money.keys(), ...hsi.keys()]);
  const ordered = [...months].sort().reverse();
  const rows = ordered.map((month) => {
    const m = money.get(month);
    const h = hsi.get(month);
    return {
      month,
      date: h?.date ?? `${month}-01`,
      open: h?.open ?? null,
      high: h?.high ?? null,
      low: h?.low ?? null,
      close: h?.close ?? null,
      m1_hkd: num(m?.m1_hkd),
      m1_fc: num(m?.m1_fc),
      m1_total: num(m?.m1_total),
      m2_hkd: num(m?.m2_hkd),
      m2_fc: num(m?.m2_fc),
      m2_total: num(m?.m2_total),
      m3_hkd: num(m?.m3_hkd),
      m3_fc: num(m?.m3_fc),
      m3_total: num(m?.m3_total),
    };
  });

  return { rows, sources };
}
