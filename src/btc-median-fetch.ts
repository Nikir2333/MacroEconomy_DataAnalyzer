'use strict';

// Median-holdings layer for the BTC address trend.
//
// No free source publishes an exact median-balance time series. Bitview does
// publish a complete, daily, keyless set of address-balance bands (sats and
// BTC), so we compute the grouped median from those counts:
//
//   median = L + (N/2 - C_before) / f * (U - L)
//
// L/U are the published band boundaries, f is that band's address count and
// C_before is the cumulative count of all smaller bands. This assumes a
// uniform distribution inside the band; it is an estimate, never a published
// exact median, and is labelled that way in the workbook and the UI.
//
// Raw daily band counts are cached. On failure the last good cache is reused.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  BITVIEW_API_URL,
  BTC_MEDIAN_BANDS_CACHE,
  BTC_ADDRESS_TREND_YEARS,
} from '../config';
import { isoWeek } from './btc-distribution-fetch';

const FETCH_TIMEOUT_MS = 20000;
const MAX_RETRIES = 3;
const SATS_PER_BTC = 100_000_000;
// Bitview's day1 index counts days from 2009-01-01 (verified against the API).
const INDEX_EPOCH = Date.UTC(2009, 0, 1);
const DAY_MS = 86_400_000;

export interface BalanceBandSeries {
  key: string;
  label: string;
  minSats: number;
  maxSats: number | null;
}

/** Complete ladder of published address-balance bands, smallest first. */
export const BALANCE_BANDS: BalanceBandSeries[] = [
  { key: 'balance_1_to_10_sats_address_count', label: '1–10 sats', minSats: 1, maxSats: 10 },
  { key: 'balance_10_to_100_sats_address_count', label: '10–100 sats', minSats: 10, maxSats: 100 },
  { key: 'balance_100_to_1k_sats_address_count', label: '100–1k sats', minSats: 100, maxSats: 1_000 },
  { key: 'balance_1k_to_10k_sats_address_count', label: '1k–10k sats', minSats: 1_000, maxSats: 10_000 },
  { key: 'balance_10k_to_100k_sats_address_count', label: '10k–100k sats', minSats: 10_000, maxSats: 100_000 },
  { key: 'balance_100k_to_1m_sats_address_count', label: '100k–1m sats', minSats: 100_000, maxSats: 1_000_000 },
  { key: 'balance_1m_to_10m_sats_address_count', label: '1m–10m sats', minSats: 1_000_000, maxSats: 10_000_000 },
  { key: 'balance_10m_to_100m_sats_address_count', label: '10m–100m sats', minSats: 10_000_000, maxSats: 100_000_000 },
  { key: 'balance_1_to_10_btc_address_count', label: '1–10 BTC', minSats: 100_000_000, maxSats: 1_000_000_000 },
  { key: 'balance_10_to_100_btc_address_count', label: '10–100 BTC', minSats: 1_000_000_000, maxSats: 10_000_000_000 },
  { key: 'balance_100_to_1k_btc_address_count', label: '100–1k BTC', minSats: 10_000_000_000, maxSats: 100_000_000_000 },
  { key: 'balance_1k_to_10k_btc_address_count', label: '1k–10k BTC', minSats: 100_000_000_000, maxSats: 1_000_000_000_000 },
  { key: 'balance_10k_to_100k_btc_address_count', label: '10k–100k BTC', minSats: 1_000_000_000_000, maxSats: 100_000_000_000_000 },
  { key: 'balance_over_100k_btc_address_count', label: '100k+ BTC', minSats: 100_000_000_000_000, maxSats: null },
];

interface RawSeries {
  startIndex: number;
  values: Array<number | null>;
}

export interface BandCache {
  fetchedAt: string;
  series: Record<string, RawSeries>;
}

export interface MedianPoint {
  date: string;
  medianBtc: number;
  medianBand: string;
  totalAddresses: number;
}

export interface WeeklyMedian extends MedianPoint {
  week: string;
}

const num = (v: unknown): number | null => {
  const parsed = typeof v === 'number' ? v : Number(v);
  return v !== undefined && v !== null && Number.isFinite(parsed) ? parsed : null;
};

const dateFromIndex = (index: number): string =>
  new Date(INDEX_EPOCH + index * DAY_MS).toISOString().slice(0, 10);

/** URL for one published daily band series. */
export function buildBandUrl(key: string, startDate: string): string {
  return `${BITVIEW_API_URL}/series/${key}/day1?start=${startDate}`;
}

/** Fetch text with Node first, curl fallback (some proxies block Node fetch). */
async function fetchText(url: string): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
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
  try {
    return execFileSync('curl', ['-sS', '-L', '--max-time', String(FETCH_TIMEOUT_MS / 1000), url], {
      encoding: 'utf8',
      timeout: FETCH_TIMEOUT_MS + 2000,
    });
  } catch {
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }
}

/** Load the cached raw band response (public for offline rebuild). */
export function loadCachedBands(): BandCache | null {
  if (!fs.existsSync(BTC_MEDIAN_BANDS_CACHE)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(BTC_MEDIAN_BANDS_CACHE, 'utf8'));
    return parsed && typeof parsed === 'object' && parsed.series ? (parsed as BandCache) : null;
  } catch {
    return null;
  }
}

/** Fetch all published daily bands and cache them. Falls back to the cache. */
export async function fetchBalanceBands(): Promise<{ cache: BandCache; cached: boolean }> {
  const cached = loadCachedBands();
  const start = new Date();
  start.setUTCFullYear(start.getUTCFullYear() - BTC_ADDRESS_TREND_YEARS);
  const startDate = start.toISOString().slice(0, 10);

  try {
    const series: Record<string, RawSeries> = {};
    for (const band of BALANCE_BANDS) {
      const text = await fetchText(buildBandUrl(band.key, startDate));
      const json = JSON.parse(text);
      if (!json || !Array.isArray(json.data) || !Number.isInteger(json.start)) {
        throw new Error(`bad response for ${band.key}`);
      }
      series[band.key] = {
        startIndex: Number(json.start),
        values: json.data.map((v: unknown) => num(v)),
      };
      if (!series[band.key].values.some((v) => v !== null && v > 0)) {
        throw new Error(`no values for ${band.key}`);
      }
    }
    const cache: BandCache = { fetchedAt: new Date().toISOString(), series };
    fs.mkdirSync(path.dirname(BTC_MEDIAN_BANDS_CACHE), { recursive: true });
    fs.writeFileSync(BTC_MEDIAN_BANDS_CACHE, JSON.stringify(cache) + '\n', 'utf8');
    return { cache, cached: false };
  } catch (err) {
    if (cached) {
      console.warn(
        `[btc-median] fetch failed (${err instanceof Error ? err.message : String(err)}); ` +
          `reusing cached band counts from ${cached.fetchedAt}`,
      );
      return { cache: cached, cached: true };
    }
    throw err;
  }
}

/** Compute a grouped median for every date where all bands are published. */
export function deriveDailyMedian(cache: BandCache): MedianPoint[] {
  const dates = new Set<string>();
  for (const band of BALANCE_BANDS) {
    const raw = cache.series[band.key];
    if (!raw) return [];
    raw.values.forEach((value, i) => {
      if (value !== null && value >= 0) dates.add(dateFromIndex(raw.startIndex + i));
    });
  }
  const out: MedianPoint[] = [];
  for (const date of Array.from(dates.keys()).sort()) {
    const counts = BALANCE_BANDS.map((band) => {
      const raw = cache.series[band.key];
      const index = Math.round((Date.parse(`${date}T00:00:00Z`) - INDEX_EPOCH) / DAY_MS) - raw.startIndex;
      return index >= 0 && index < raw.values.length ? raw.values[index] : null;
    });
    if (counts.some((v) => v === null)) continue;
    const values = counts as number[];
    const total = values.reduce((sum, v) => sum + v, 0);
    if (total <= 0) continue;
    const half = total / 2;
    let cumulative = 0;
    let median: MedianPoint | null = null;
    for (let i = 0; i < BALANCE_BANDS.length; i += 1) {
      const band = BALANCE_BANDS[i];
      const count = counts[i] ?? 0;
      const before = cumulative;
      cumulative += count;
      if (count <= 0 || cumulative < half) continue;
      const upper = band.maxSats ?? band.minSats;
      const medianSats = band.minSats + ((half - before) / count) * (upper - band.minSats);
      median = {
        date,
        medianBtc: Math.round((medianSats / SATS_PER_BTC) * 1e8) / 1e8,
        medianBand: band.label,
        totalAddresses: total,
      };
      break;
    }
    if (median) out.push(median);
  }
  return out;
}

/** Weekly last-observation resample of the daily grouped medians. */
export function buildWeeklyMedian(cache: BandCache): WeeklyMedian[] {
  const byWeek = new Map<string, WeeklyMedian>();
  for (const point of deriveDailyMedian(cache)) {
    const week = isoWeek(new Date(`${point.date}T00:00:00Z`));
    const prev = byWeek.get(week);
    if (!prev || point.date > prev.date) byWeek.set(week, { ...point, week });
  }
  return Array.from(byWeek.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([, point]) => point);
}
