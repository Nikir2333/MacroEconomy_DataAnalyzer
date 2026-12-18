'use strict';

// On-demand A-share daily OHLCV collector — deliberately minimal.
//
// Input is a six-digit A-share code. The Eastmoney secid is derived locally
// (1. for Shanghai, 0. for Shenzhen / Beijing), so no symbol-search API is
// involved and the only upstream dependency is the Eastmoney daily K-line
// endpoint. Each row carries exactly the fields we need: date, open, high,
// low, close, volume (手) and turnoverRate (%). The stock name comes from the
// K-line response itself. Raw payloads are cached locally and a failed refresh
// reuses the last good copy. The in-progress session is dropped until 15:30
// Shanghai time.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { DATA_DIR } from '../config';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
const EM_BASE = 'https://push2his.eastmoney.com/api/qt/stock/kline/get';
const CACHE_DIR = path.join(DATA_DIR, 'raw', 'equity-daily');
const FRESH_MS = 10 * 60 * 1000;
const SESSION_CLOSE_MINUTES = 15 * 60 + 30;

export interface EquityDailyBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /** Turnover rate in percent, e.g. 1.26 means 1.26%. */
  turnoverRate: number;
}

export interface EquityDailyPayload {
  code: string;
  name: string;
  adjust: 'none' | 'qfq' | 'hfq';
  fqt: 0 | 1 | 2;
  volumeUnit: '手';
  updatedAt: string;
  fetchedMs: number;
  source: 'network' | 'cache';
  rows: EquityDailyBar[];
}

interface ShanghaiClock {
  date: string;
  minutes: number;
}

interface EastmoneyResult {
  name: string;
  rows: EquityDailyBar[];
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Shanghai wall-clock date/time, used for session cutoffs and cache freshness. */
function shanghaiNow(date = new Date()): ShanghaiClock {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return {
    date: `${value('year')}-${value('month')}-${value('day')}`,
    minutes: Number(value('hour')) * 60 + Number(value('minute')),
  };
}

function compactDate(iso: string): string {
  return iso.replace(/-/g, '');
}

function shiftDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Six-digit code → Eastmoney secid: 1. = Shanghai, 0. = Shenzhen / Beijing. */
function secidFromCode(raw: string): { code: string; secid: string } {
  const code = raw.trim();
  if (!/^\d{6}$/.test(code)) throw new Error('请输入 6 位 A 股代码，例如 600519');
  const secid = /^(60|68|9)/.test(code) ? `1.${code}` : `0.${code}`;
  return { code, secid };
}

/** Node fetch first, curl fallback: the local proxy blocks fetch intermittently.
 *  Both paths reject non-JSON bodies so an HTML error page never reaches JSON.parse. */
async function fetchText(url: string, referer: string): Promise<string> {
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': UA, Referer: referer },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (!text || !text.trimStart().startsWith('{')) throw new Error('response is not JSON');
    return text;
  } catch {
    // Fall through to curl.
  }

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const temp = path.join(CACHE_DIR, `.download-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`);
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      execFileSync(
        'curl',
        [
          '-sS', '-L', '--fail', '--retry', '1', '--retry-delay', '2', '-m', '45',
          '-A', UA, '-H', `Referer: ${referer}`, '-o', temp, url,
        ],
        { timeout: 55000, stdio: 'ignore' },
      );
      const text = fs.readFileSync(temp, 'utf8');
      if (!text || !text.trimStart().startsWith('{')) throw new Error('response is not JSON');
      return text;
    } catch (err) {
      lastErr = err;
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1200));
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp);
    }
  }
  throw new Error(`download failed: ${errorMessage(lastErr)}`);
}

/** A completed trading day: today is included only after the 15:30 close. */
function isCompletedSession(date: string, clock: ShanghaiClock): boolean {
  if (date < clock.date) return true;
  if (date > clock.date) return false;
  return clock.minutes >= SESSION_CLOSE_MINUTES;
}

function positive(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function normaliseBars(
  input: Array<{
    date: string;
    open: number;
    close: number;
    high: number;
    low: number;
    volume: number;
    turnoverRate: number;
  }>,
  clock: ShanghaiClock,
): EquityDailyBar[] {
  const byDate = new Map<string, EquityDailyBar>();
  for (const raw of input) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.date) || !isCompletedSession(raw.date, clock)) continue;
    const open = positive(raw.open);
    const close = positive(raw.close);
    const high = positive(raw.high);
    const low = positive(raw.low);
    const volume = positive(raw.volume);
    if (open === null || close === null || high === null || low === null || volume === null) continue;
    const turnoverRate =
      Number.isFinite(raw.turnoverRate) && raw.turnoverRate > 0 ? raw.turnoverRate : 0;
    byDate.set(raw.date, {
      date: raw.date,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume,
      turnoverRate,
    });
  }
  const bars = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (bars.length === 0) throw new Error('No completed daily bars returned');
  return bars;
}

/** Eastmoney K-line: five years of daily bars, all adjustment modes, volume in 手,
 *  turnover rate in percent. The response also carries the stock name. */
async function fetchEastmoney(
  code: string,
  secid: string,
  fqt: 0 | 1 | 2,
  clock: ShanghaiClock,
): Promise<EastmoneyResult> {
  const cutoff = compactDate(shiftDays(clock.date, -(5 * 365 + 7)));
  const url =
    `${EM_BASE}?secid=${secid}&klt=101&fqt=${fqt}` +
    `&beg=${cutoff}&end=20500101` +
    '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f61';
  const text = await fetchText(url, 'https://quote.eastmoney.com/');
  let payload: { data?: { name?: string; klines?: string[] } };
  try {
    payload = JSON.parse(text) as typeof payload;
  } catch {
    throw new Error('Eastmoney response is not JSON');
  }
  const data = payload.data;
  if (!data || !Array.isArray(data.klines) || data.klines.length === 0) {
    throw new Error(`未找到 A 股标的或无日线数据：${code}`);
  }
  const rows = normaliseBars(
    data.klines.map((line) => {
      const f = String(line).split(',');
      return {
        date: f[0],
        open: Number(f[1]),
        close: Number(f[2]),
        high: Number(f[3]),
        low: Number(f[4]),
        volume: Number(f[5]),
        turnoverRate: Number(f[8]),
      };
    }),
    clock,
  );
  return { name: data.name?.trim() || code, rows };
}

function cachePath(code: string, fqt: 0 | 1 | 2): string {
  return path.join(CACHE_DIR, `${code}-fqt${fqt}.json`);
}

/** Schema check makes files written by the old amount/amplitude format expire
 *  on the next read instead of being served as if turnoverRate were present. */
function isCurrentPayload(value: unknown): value is EquityDailyPayload {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Partial<EquityDailyPayload>;
  return (
    typeof payload.code === 'string' &&
    typeof payload.fetchedMs === 'number' &&
    Array.isArray(payload.rows) &&
    payload.rows.length > 0 &&
    typeof payload.rows[0]?.turnoverRate === 'number'
  );
}

function readCache(code: string, fqt: 0 | 1 | 2): EquityDailyPayload | null {
  const file = cachePath(code, fqt);
  if (!fs.existsSync(file)) return null;
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return isCurrentPayload(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeCache(payload: EquityDailyPayload): void {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cachePath(payload.code, payload.fqt), JSON.stringify(payload, null, 2), 'utf8');
}

/**
 * Query one stock's daily bars by six-digit code. Fresh cached results are
 * reused for ten minutes; a failed fetch reuses the last good copy.
 */
export async function queryEquityDaily(
  code: string,
  options: { fqt?: 0 | 1 | 2; refresh?: boolean } = {},
): Promise<EquityDailyPayload> {
  const fqt = options.fqt ?? 1;
  if (![0, 1, 2].includes(fqt)) throw new Error('fqt must be 0, 1 or 2');

  const { code: symbol, secid } = secidFromCode(code);
  const cached = readCache(symbol, fqt);
  if (
    !options.refresh &&
    cached &&
    Date.now() - cached.fetchedMs < FRESH_MS
  ) {
    return { ...cached, source: 'cache' };
  }

  const clock = shanghaiNow();
  let result: EastmoneyResult;
  try {
    result = await fetchEastmoney(symbol, secid, fqt, clock);
  } catch (err) {
    if (cached) return { ...cached, source: 'cache' };
    throw new Error(`日线数据获取失败 · eastmoney: ${errorMessage(err)}`);
  }

  const fetchedMs = Date.now();
  const payload: EquityDailyPayload = {
    code: symbol,
    name: result.name,
    adjust: fqt === 0 ? 'none' : fqt === 1 ? 'qfq' : 'hfq',
    fqt,
    volumeUnit: '手',
    updatedAt: shanghaiNow(new Date(fetchedMs)).date,
    fetchedMs,
    source: 'network',
    rows: result.rows,
  };
  writeCache(payload);
  return payload;
}
