'use strict';

// Weekly OHLC collector. Eastmoney is the primary provider because it serves
// finished weekly bars directly; Sina daily bars are an independent fallback
// that we aggregate ourselves. USD index has no working Sina symbol, so it
// relies on Eastmoney plus its local raw cache.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { PRICE_RAW_DIR, PRICE_WINDOW_DAYS } from '../config';
import { PriceAssetMeta, PriceBar } from './types';
import { addDays, compactDate, weekEndingFriday } from './price-time';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
const EM_BASE = 'https://push2his.eastmoney.com/api/qt/stock/kline/get';
const SINA_FUTURES_BASE =
  'https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20t=/GlobalFuturesService.getGlobalFuturesDailyKLine';
const SINA_FOREX_BASE =
  'http://vip.stock.finance.sina.com.cn/forex/api/jsonp.php/var%20_=/NewForexService.getDayKLine';

interface DailyBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function cachePath(name: string): string {
  return path.join(PRICE_RAW_DIR, name);
}

function readCache(name: string): string | null {
  const file = cachePath(name);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

function writeCache(name: string, text: string): void {
  fs.mkdirSync(PRICE_RAW_DIR, { recursive: true });
  fs.writeFileSync(cachePath(name), text);
}

/** Fetch text with a Node first / curl fallback and bounded retries. */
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

  fs.mkdirSync(PRICE_RAW_DIR, { recursive: true });
  const temp = cachePath(`.download-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`);
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      execFileSync(
        'curl',
        [
          '-sS', '-L', '--retry', '2', '--retry-delay', '2', '-m', '60',
          '-A', UA, '-H', `Referer: ${referer}`, '-o', temp, url,
        ],
        { timeout: 70000, stdio: 'ignore' },
      );
      const text = fs.readFileSync(temp, 'utf8');
      if (!text) throw new Error('empty response');
      return text;
    } catch (err) {
      lastErr = err;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp);
    }
  }
  throw new Error(`download failed: ${errorMessage(lastErr)}`);
}

/** Fetch raw text, falling back to the last validated local copy. */
async function fetchCached(
  url: string,
  referer: string,
  cacheName: string,
): Promise<{ text: string; source: 'network' | 'cache' }> {
  try {
    const text = await fetchText(url, referer);
    writeCache(cacheName, text);
    return { text, source: 'network' };
  } catch (err) {
    const cached = readCache(cacheName);
    if (cached) return { text: cached, source: 'cache' };
    throw err;
  }
}

function finite(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Keep open/close inside the high-low range; Sina occasionally has bad ticks. */
function normalizeBar(
  asset: string,
  date: string,
  open: unknown,
  high: unknown,
  low: unknown,
  close: unknown,
): PriceBar | null {
  const o = finite(open);
  const h = finite(high);
  const l = finite(low);
  const c = finite(close);
  if (o === null || h === null || l === null || c === null) return null;
  return {
    asset,
    date,
    open: o,
    high: Math.max(h, o, c),
    low: Math.min(l, o, c),
    close: c,
  };
}

function isInWindow(date: string, cutoff: string, completeFriday: string): boolean {
  return date >= cutoff && date <= completeFriday;
}

/** Eastmoney weekly payload: date, open, close, high, low, volume, amount, amplitude. */
function parseEastmoneyWeekly(
  asset: PriceAssetMeta,
  text: string,
  cutoff: string,
  completeFriday: string,
): PriceBar[] {
  let payload: { data?: { klines?: string[] } };
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('Eastmoney response is not JSON');
  }
  const lines = payload.data?.klines;
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new Error('Eastmoney response has no klines');
  }

  const bars: PriceBar[] = [];
  for (const line of lines) {
    const f = String(line).split(',');
    if (f.length < 5) continue;
    if (!isInWindow(f[0], cutoff, completeFriday)) continue;
    // Holiday weeks are labelled by the last trading day (often Thursday).
    // Normalize to the official week-ending Friday so every asset shares keys.
    const friday = weekEndingFriday(f[0]);
    const bar = normalizeBar(asset.key, friday, f[1], f[3], f[4], f[2]);
    if (bar) bars.push(bar);
  }
  if (bars.length === 0) throw new Error('Eastmoney response has no bars in the five-year window');
  return bars;
}

/** Strip the JSONP wrapper used by both Sina endpoints. */
function unwrapJsonp(text: string): string {
  const match = text.match(/\(\s*([\s\S]*?)\s*\)\s*;?\s*$/);
  if (!match) throw new Error('Sina response is not JSONP');
  return match[1];
}

function parseSinaDaily(asset: PriceAssetMeta, text: string): DailyBar[] {
  const raw = JSON.parse(unwrapJsonp(text));
  const rows: DailyBar[] = [];

  if (asset.sinaMarket === 'futures') {
    if (!Array.isArray(raw)) throw new Error('Sina futures response is not an array');
    for (const item of raw) {
      const bar = normalizeBar(
        asset.key, String(item.date), item.open, item.high, item.low, item.close,
      );
      if (bar) rows.push(bar);
    }
  } else {
    // Sina forex rows are: date, open, low, high, close, ...
    if (typeof raw !== 'string') throw new Error('Sina forex response is not a string');
    for (const chunk of raw.split('|')) {
      const f = chunk.split(',');
      if (f.length < 5) continue;
      const bar = normalizeBar(asset.key, f[0], f[1], f[3], f[2], f[4]);
      if (bar) rows.push(bar);
    }
  }

  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (rows.length === 0) throw new Error('Sina response has no usable daily bars');
  return rows;
}

/** Roll daily bars into Friday-ending weekly OHLC bars. */
function aggregateWeekly(
  asset: PriceAssetMeta,
  daily: DailyBar[],
  cutoff: string,
  completeFriday: string,
): PriceBar[] {
  const weeks = new Map<string, DailyBar[]>();
  for (const bar of daily) {
    if (!isInWindow(bar.date, cutoff, completeFriday)) continue;
    const friday = weekEndingFriday(bar.date);
    const bucket = weeks.get(friday) ?? [];
    bucket.push(bar);
    weeks.set(friday, bucket);
  }

  const result: PriceBar[] = [];
  for (const [date, bucket] of weeks) {
    bucket.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const first = bucket[0];
    const last = bucket[bucket.length - 1];
    const bar = normalizeBar(
      asset.key,
      date,
      first.open,
      Math.max(...bucket.map((b) => b.high)),
      Math.min(...bucket.map((b) => b.low)),
      last.close,
    );
    if (bar) result.push(bar);
  }
  return result.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** Fetch one asset's weekly bars, with Eastmoney first and Sina as fallback. */
export async function fetchWeeklyBars(
  asset: PriceAssetMeta,
  completeFriday: string,
): Promise<{ bars: PriceBar[]; source: string }> {
  const cutoff = addDays(completeFriday, -PRICE_WINDOW_DAYS);
  let lastErr: unknown = null;

  const emUrl =
    `${EM_BASE}?secid=${asset.eastmoneySecid}&klt=102&fqt=0` +
    `&beg=${compactDate(cutoff)}&end=20500101` +
    '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58';
  try {
    const { text, source } = await fetchCached(emUrl, 'https://quote.eastmoney.com/', `eastmoney-${asset.key}.json`);
    return { bars: parseEastmoneyWeekly(asset, text, cutoff, completeFriday), source: `eastmoney/${source}` };
  } catch (err) {
    lastErr = err;
  }

  if (asset.sinaSymbol) {
    const base = asset.sinaMarket === 'futures' ? SINA_FUTURES_BASE : SINA_FOREX_BASE;
    const referer = asset.sinaMarket === 'futures'
      ? 'https://finance.sina.com.cn/futuremarket/'
      : 'https://finance.sina.com.cn/forex/';
    const url = `${base}?symbol=${asset.sinaSymbol}`;
    try {
      const { text, source } = await fetchCached(url, referer, `sina-${asset.key}.txt`);
      const daily = parseSinaDaily(asset, text);
      const bars = aggregateWeekly(asset, daily, cutoff, completeFriday);
      if (bars.length === 0) throw new Error('Sina aggregation produced no weekly bars');
      return { bars, source: `sina/${source}` };
    } catch (err) {
      lastErr = err;
    }
  }

  throw new Error(`${asset.key}: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}
