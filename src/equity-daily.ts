'use strict';

// On-demand A-share daily OHLCV collector.
//
// Query-driven counterpart to the FICC weekly pipelines: resolve a stock code
// or name through Eastmoney search, then fetch completed daily bars from the
// first available provider. Eastmoney serves the full five-year adjusted
// series but intermittently drops long responses on this host, so Tencent is
// the adjusted fallback (~640 sessions) and Sina is the unadjusted full-history
// fallback. Raw payloads are cached locally and a failed refresh reuses the
// last good copy. The in-progress session is dropped until 15:30 Shanghai time.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { DATA_DIR } from '../config';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
const SEARCH_URL = 'https://searchapi.eastmoney.com/api/suggest/get';
const SEARCH_TOKEN = 'D43BF722C8E33BDC906FB84D85E326E8';
const EM_BASE = 'https://push2his.eastmoney.com/api/qt/stock/kline/get';
const TX_BASE = 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get';
const SINA_BASE =
  'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData';
const CACHE_DIR = path.join(DATA_DIR, 'raw', 'equity-daily');
const WINDOW_SESSIONS = 1300;
const FRESH_MS = 10 * 60 * 1000;
const SESSION_CLOSE_MINUTES = 15 * 60 + 30;

export interface EquityMatch {
  code: string;
  name: string;
  secid: string;
  market: string;
  securityType: string;
  classify: string;
}

export interface EquityDailyBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  amount: number;
  amplitude: number;
}

export type EquityProvider = 'eastmoney' | 'tencent' | 'sina';

export interface EquityDailyPayload {
  query: string;
  code: string;
  name: string;
  secid: string;
  adjust: 'none' | 'qfq' | 'hfq';
  fqt: 0 | 1 | 2;
  volumeUnit: '手';
  provider: EquityProvider;
  /** Tencent caps daily history at roughly 640 sessions. */
  historyLimited: boolean;
  updatedAt: string;
  fetchedMs: number;
  source: 'network' | 'cache';
  rows: EquityDailyBar[];
}

interface RawMatch {
  Code?: string;
  Name?: string;
  QuoteID?: string;
  MktNum?: string;
  SecurityTypeName?: string;
  Classify?: string;
}

interface ShanghaiClock {
  date: string;
  minutes: number;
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

/** Sina / Tencent symbol from an A-share code. */
function exchangeSymbol(code: string): string {
  if (/^(60|68|9)/.test(code)) return `sh${code}`;
  if (/^(00|30|2)/.test(code)) return `sz${code}`;
  if (/^(8|4)/.test(code)) return `bj${code}`;
  return `sh${code}`;
}

/** Node fetch first, curl fallback: the local proxy blocks fetch intermittently. */
async function fetchText(url: string, referer: string): Promise<string> {
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': UA, Referer: referer },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (!text) throw new Error('empty response');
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
          '-sS', '-L', '--retry', '1', '--retry-delay', '2', '-m', '45',
          '-A', UA, '-H', `Referer: ${referer}`, '-o', temp, url,
        ],
        { timeout: 55000, stdio: 'ignore' },
      );
      const text = fs.readFileSync(temp, 'utf8');
      if (!text) throw new Error('empty response');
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

/** Resolve a code or name to A-share candidates via Eastmoney search. */
export async function searchEquity(query: string): Promise<EquityMatch[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const url =
    `${SEARCH_URL}?input=${encodeURIComponent(trimmed)}` +
    `&type=14&token=${SEARCH_TOKEN}&count=10`;
  const text = await fetchText(url, 'https://quote.eastmoney.com/');
  let payload: { QuotationCodeTable?: { Data?: RawMatch[]; Status?: number } };
  try {
    payload = JSON.parse(text) as typeof payload;
  } catch {
    throw new Error('Eastmoney search response is not JSON');
  }
  if (payload.QuotationCodeTable?.Status !== 0) {
    throw new Error('Eastmoney search returned an error status');
  }

  const matches: EquityMatch[] = [];
  for (const item of payload.QuotationCodeTable?.Data ?? []) {
    if (item.Classify !== 'AStock') continue;
    if (!item.Code || !item.Name || !item.QuoteID) continue;
    matches.push({
      code: item.Code,
      name: item.Name,
      secid: item.QuoteID,
      market: item.MktNum ?? '',
      securityType: item.SecurityTypeName ?? '',
      classify: item.Classify,
    });
  }
  return matches;
}

/** Pick the best A-share match: exact code, then exact name, then first hit. */
export async function resolveEquity(query: string): Promise<EquityMatch> {
  const trimmed = query.trim();
  if (!trimmed) throw new Error('请输入股票代码或名称');

  const matches = await searchEquity(trimmed);
  if (matches.length === 0) throw new Error(`未找到 A 股标的：${trimmed}`);
  return (
    matches.find((item) => item.code === trimmed) ??
    matches.find((item) => item.name === trimmed) ??
    matches[0]
  );
}

function finite(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** A completed trading day: today is included only after the 15:30 close. */
function isCompletedSession(date: string, clock: ShanghaiClock): boolean {
  if (date < clock.date) return true;
  if (date > clock.date) return false;
  return clock.minutes >= SESSION_CLOSE_MINUTES;
}

function normaliseBars(
  input: Array<{ date: string; open: number; close: number; high: number; low: number; volume: number; amount: number; amplitude: number }>,
  clock: ShanghaiClock,
): EquityDailyBar[] {
  const byDate = new Map<string, EquityDailyBar>();
  for (const raw of input) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.date) || !isCompletedSession(raw.date, clock)) continue;
    const open = finite(raw.open);
    const close = finite(raw.close);
    const high = finite(raw.high);
    const low = finite(raw.low);
    const volume = finite(raw.volume);
    if (open === null || close === null || high === null || low === null || volume === null) continue;
    byDate.set(raw.date, {
      date: raw.date,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume,
      amount: Number.isFinite(raw.amount) && raw.amount > 0 ? raw.amount : 0,
      amplitude: Number.isFinite(raw.amplitude) && raw.amplitude > 0 ? raw.amplitude : 0,
    });
  }
  const bars = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (bars.length === 0) throw new Error('No completed daily bars returned');
  return bars;
}

/** Eastmoney: full five-year history, all adjustment modes, volume in 手. */
async function fetchEastmoney(
  match: EquityMatch,
  fqt: 0 | 1 | 2,
  clock: ShanghaiClock,
): Promise<EquityDailyBar[]> {
  const cutoff = compactDate(shiftDays(clock.date, -(5 * 365 + 7)));
  const url =
    `${EM_BASE}?secid=${match.secid}&klt=101&fqt=${fqt}` +
    `&beg=${cutoff}&end=20500101` +
    '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58';
  const text = await fetchText(url, 'https://quote.eastmoney.com/');
  let payload: { data?: { klines?: string[] } };
  try {
    payload = JSON.parse(text) as typeof payload;
  } catch {
    throw new Error('Eastmoney daily response is not JSON');
  }
  const lines = payload.data?.klines;
  if (!Array.isArray(lines) || lines.length === 0) throw new Error('Eastmoney has no klines');
  return normaliseBars(
    lines.map((line) => {
      const f = String(line).split(',');
      return {
        date: f[0], open: Number(f[1]), close: Number(f[2]), high: Number(f[3]),
        low: Number(f[4]), volume: Number(f[5]), amount: Number(f[6]), amplitude: Number(f[7]),
      };
    }),
    clock,
  );
}

/** Tencent: adjusted series capped at ~640 sessions, volume in 手. */
async function fetchTencent(
  match: EquityMatch,
  fqt: 0 | 1 | 2,
  clock: ShanghaiClock,
): Promise<EquityDailyBar[]> {
  const symbol = exchangeSymbol(match.code);
  const mode = fqt === 1 ? 'qfq' : fqt === 2 ? 'hfq' : '';
  const url = `${TX_BASE}?param=${symbol},day,,,${WINDOW_SESSIONS},${mode}`;
  const text = await fetchText(url, 'https://gu.qq.com/');
  let payload: { data?: Record<string, Record<string, unknown>> };
  try {
    payload = JSON.parse(text) as typeof payload;
  } catch {
    throw new Error('Tencent daily response is not JSON');
  }
  const quote = payload.data?.[symbol];
  const key = fqt === 1 ? 'qfqday' : fqt === 2 ? 'hfqday' : 'day';
  const rows = quote?.[key] ?? quote?.day;
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('Tencent has no klines');
  return normaliseBars(
    rows.map((row) => {
      const f = row as string[];
      return {
        date: f[0], open: Number(f[1]), close: Number(f[2]), high: Number(f[3]),
        low: Number(f[4]), volume: Number(f[5]), amount: 0, amplitude: 0,
      };
    }),
    clock,
  );
}

/** Sina: full five-year unadjusted series, volume in shares (converted to 手). */
async function fetchSina(match: EquityMatch, clock: ShanghaiClock): Promise<EquityDailyBar[]> {
  const symbol = exchangeSymbol(match.code);
  const url = `${SINA_BASE}?symbol=${symbol}&scale=240&ma=no&datalen=${WINDOW_SESSIONS}`;
  const text = await fetchText(url, 'https://finance.sina.com.cn/');
  let rows: Array<Record<string, string>>;
  try {
    rows = JSON.parse(text) as Array<Record<string, string>>;
  } catch {
    throw new Error('Sina daily response is not JSON');
  }
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('Sina has no klines');
  return normaliseBars(
    rows.map((row) => ({
      date: row.day,
      open: Number(row.open),
      close: Number(row.close),
      high: Number(row.high),
      low: Number(row.low),
      volume: Number(row.volume) / 100,
      amount: 0,
      amplitude: 0,
    })),
    clock,
  );
}

function cachePath(code: string, fqt: 0 | 1 | 2): string {
  return path.join(CACHE_DIR, `${code}-fqt${fqt}.json`);
}

function readCache(code: string, fqt: 0 | 1 | 2): EquityDailyPayload | null {
  const file = cachePath(code, fqt);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as EquityDailyPayload;
  } catch {
    return null;
  }
}

function writeCache(payload: EquityDailyPayload): void {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cachePath(payload.code, payload.fqt), JSON.stringify(payload, null, 2), 'utf8');
}

/**
 * Query one stock's daily bars. Fresh cached results are reused for ten minutes;
 * otherwise providers are tried in order and a total failure reuses the cache.
 */
export async function queryEquityDaily(
  query: string,
  options: { fqt?: 0 | 1 | 2; refresh?: boolean } = {},
): Promise<EquityDailyPayload> {
  const fqt = options.fqt ?? 1;
  if (![0, 1, 2].includes(fqt)) throw new Error('fqt must be 0, 1 or 2');

  const match = await resolveEquity(query);
  const cached = readCache(match.code, fqt);
  if (
    !options.refresh &&
    cached &&
    Date.now() - cached.fetchedMs < FRESH_MS &&
    cached.rows.length > 0
  ) {
    return { ...cached, source: 'cache' };
  }

  const clock = shanghaiNow();
  const providers: Array<{ name: EquityProvider; load: () => Promise<EquityDailyBar[]> }> =
    fqt === 0
      ? [
          { name: 'sina', load: () => fetchSina(match, clock) },
          { name: 'eastmoney', load: () => fetchEastmoney(match, fqt, clock) },
          { name: 'tencent', load: () => fetchTencent(match, fqt, clock) },
        ]
      : [
          { name: 'eastmoney', load: () => fetchEastmoney(match, fqt, clock) },
          { name: 'tencent', load: () => fetchTencent(match, fqt, clock) },
        ];

  const failures: string[] = [];
  for (const provider of providers) {
    try {
      const rows = await provider.load();
      const fetchedMs = Date.now();
      const payload: EquityDailyPayload = {
        query: query.trim(),
        code: match.code,
        name: match.name,
        secid: match.secid,
        adjust: fqt === 0 ? 'none' : fqt === 1 ? 'qfq' : 'hfq',
        fqt,
        volumeUnit: '手',
        provider: provider.name,
        historyLimited: provider.name === 'tencent',
        updatedAt: shanghaiNow(new Date(fetchedMs)).date,
        fetchedMs,
        source: 'network',
        rows,
      };
      writeCache(payload);
      return payload;
    } catch (err) {
      failures.push(`${provider.name}: ${errorMessage(err)}`);
    }
  }

  if (cached && cached.rows.length > 0) return { ...cached, source: 'cache' };
  throw new Error(`日线数据获取失败 · ${failures.join(' | ')}`);
}
