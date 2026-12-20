'use strict';

// Fetch layer for the BTC funded-address time series.
//
// Source: Coin Metrics Community API (free, no key, CC-licensed) for AdrBalCnt
// (funded addresses) and SplyCur (circulating supply), plus Bitview's published
// daily address-balance bands for the grouped median. Both are network-wide
// on-chain aggregates — NOT top-holder concentration from a rich list.
//
// The raw API response is cached to disk. On any failure the last good raw
// response is reused so the weekly export never loses the series. Daily points
// are resampled to weekly (last observation per ISO week) for a compact chart.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  COINMETRICS_COMMUNITY_URL,
  BTC_ADDRESS_TREND_CACHE,
  BTC_ADDRESS_TREND_YEARS,
} from '../config';
import { BtcAddressTrendPoint } from './types';
import { isoWeek } from './btc-distribution-fetch';
import { MedianPoint } from './btc-median-fetch';

const FETCH_TIMEOUT_MS = 20000;
const MAX_RETRIES = 3;

interface RawDaily {
  time: string;
  AdrBalCnt?: number | string;
  SplyCur?: number | string;
}

const num = (v: unknown): number | null => {
  const parsed = typeof v === 'number' ? v : Number(v);
  return v !== undefined && v !== null && Number.isFinite(parsed) ? parsed : null;
};

/** Build the Coin Metrics community URL for the rolling window. */
export function buildUrl(years = BTC_ADDRESS_TREND_YEARS): string {
  const start = new Date();
  start.setUTCFullYear(start.getUTCFullYear() - years);
  const params = new URLSearchParams({
    assets: 'btc',
    metrics: 'AdrBalCnt,SplyCur',
    frequency: '1d',
    page_size: '3000',
    start_time: start.toISOString().slice(0, 10),
  });
  return `${COINMETRICS_COMMUNITY_URL}?${params.toString()}`;
}

/** Fetch text with Node fetch first, curl fallback (the proxy blocks Node often). */
async function fetchText(url: string): Promise<string> {
  const urls = [url];
  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (err) {
      lastError = err;
    }
  }
  // curl fallback (proxy may allow curl when Node fetch is blocked).
  try {
    return execFileSync(
      'curl',
      ['-sS', '-L', '--max-time', String(FETCH_TIMEOUT_MS / 1000),
        '-A', 'Mozilla/5.0', urls[0]],
      { encoding: 'utf8', timeout: FETCH_TIMEOUT_MS + 2000 },
    );
  } catch {
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }
}

/** Load the cached raw daily rows, if any (public for offline rebuild). */
export function loadCachedSeries(): RawDaily[] | null {
  if (!fs.existsSync(BTC_ADDRESS_TREND_CACHE)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(BTC_ADDRESS_TREND_CACHE, 'utf8'));
    return Array.isArray(parsed) ? (parsed as RawDaily[]) : null;
  } catch {
    return null;
  }
}

/**
 * Fetch and cache the raw daily series. Returns { rows, cached } so the caller
 * can report whether live data was used. On failure reuses the cached raw rows.
 */
export async function fetchAddressSeries(): Promise<{ rows: RawDaily[]; cached: boolean }> {
  const cached = loadCachedSeries();
  try {
    const text = await fetchText(buildUrl());
    const json = JSON.parse(text);
    if (json.error) throw new Error(`Coin Metrics error: ${json.error.message ?? json.error.type}`);
    const rows = Array.isArray(json.data) ? (json.data as RawDaily[]) : [];
    if (!rows.some((r) => num(r.AdrBalCnt) !== null)) throw new Error('no AdrBalCnt values in response');
    fs.mkdirSync(path.dirname(BTC_ADDRESS_TREND_CACHE), { recursive: true });
    fs.writeFileSync(BTC_ADDRESS_TREND_CACHE, JSON.stringify(rows) + '\n', 'utf8');
    return { rows, cached: false };
  } catch (err) {
    if (cached && cached.some((r) => num(r.AdrBalCnt) !== null)) {
      console.warn(
        `[btc-address-trend] fetch failed (${err instanceof Error ? err.message : String(err)}); ` +
          `reusing ${cached.length} cached daily rows`,
      );
      return { rows: cached, cached: true };
    }
    throw err;
  }
}

/** Nearest published median at or before the given date (sorted input). */
function medianAt(medianPoints: MedianPoint[], date: string): MedianPoint | null {
  let found: MedianPoint | null = null;
  for (const point of medianPoints) {
    if (point.date > date) break;
    found = point;
  }
  return found;
}

/**
 * Resample daily rows to weekly (last observation per ISO week) and attach the
 * grouped median from published balance bands. Sorted ascending by date.
 */
export function buildWeeklyTrend(
  rows: RawDaily[],
  medianPoints: MedianPoint[] = [],
): BtcAddressTrendPoint[] {
  const byWeek = new Map<string, { date: string; funded: number; supply: number }>();
  for (const row of rows) {
    const funded = num(row.AdrBalCnt);
    const supply = num(row.SplyCur);
    if (funded === null || funded <= 0 || supply === null) continue;
    const date = String(row.time).slice(0, 10);
    const week = isoWeek(new Date(`${date}T00:00:00Z`));
    const prev = byWeek.get(week);
    // Keep the last daily observation within each week.
    if (!prev || date > prev.date) {
      byWeek.set(week, { date, funded, supply });
    }
  }
  const weeks = Array.from(byWeek.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  const sortedMedian = [...medianPoints].sort((a, b) => a.date.localeCompare(b.date));
  return weeks.map(([week, v], i) => {
    const prev = i > 0 ? weeks[i - 1][1].funded : null;
    const changePct = prev && prev > 0 ? Math.round(((v.funded - prev) / prev) * 10000) / 100 : null;
    const median = medianAt(sortedMedian, v.date);
    return {
      week,
      date: v.date,
      fundedAddresses: v.funded,
      circulatingBtc: Math.round(v.supply),
      medianBtc: median?.medianBtc ?? null,
      medianBand: median?.medianBand ?? null,
      addressChangePct: changePct,
    };
  });
}
