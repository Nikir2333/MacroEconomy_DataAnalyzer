'use strict';

// Fetch layer for the BTC on-chain address-distribution observation.
//
// Source: bitcoin.rich/rich-list, a free public page publishing the balance-band
// distribution table sourced from the public BitInfoCharts rich list. It is a
// *published snapshot* with an explicit "figures as of" date, not a live chain
// scan. No API key is required. One snapshot is stored per ISO week; a failed
// fetch falls back to the last good snapshot so the export never loses data.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  BTC_DISTRIBUTION_URL,
  BTC_DISTRIBUTION_RAW_DIR,
} from '../config';
import { BtcDistributionBand, BtcDistributionSnapshot } from './types';

const FETCH_TIMEOUT_MS = 12000;

/** ISO week key (yyyy-Www) for a UTC date, matching the positioning collector. */
export function isoWeek(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Fetch text with Node fetch first, curl fallback (the proxy blocks Node often). */
async function fetchText(url: string): Promise<string> {
  try {
    const response = await fetch(url, {
      headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } catch (fetchError) {
    try {
      return execFileSync(
        'curl',
        ['-sS', '-L', '--max-time', String(FETCH_TIMEOUT_MS / 1000),
          '-A', 'Mozilla/5.0', url],
        { encoding: 'utf8', timeout: FETCH_TIMEOUT_MS + 2000 },
      );
    } catch {
      throw fetchError instanceof Error ? fetchError : new Error(String(fetchError));
    }
  }
}

const stripHtml = (value: string): string =>
  value.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();

const toNumber = (value: string): number => {
  const cleaned = value.replace(/[~,\s%]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Convert a published band label to a numeric BTC lower bound. */
function bandMin(label: string): number {
  const cleaned = label.trim();
  if (cleaned.startsWith('0 -')) return 0;
  const plus = cleaned.match(/^([\d,]+)\+$/);
  if (plus) return toNumber(plus[1]);
  const range = cleaned.match(/^([\d,]+)\s*-\s*([\d,]+)$/);
  if (range) return toNumber(range[1]);
  return 0;
}

function bandMax(label: string): number | null {
  const range = label.trim().match(/^([\d,]+)\s*-\s*([\d,]+)$/);
  return range ? toNumber(range[2]) : null;
}

/** Parse the "Figures as of 30 August 2026" style date into ISO yyyy-mm-dd. */
function parseSourceDate(html: string): string {
  const match = html.match(/Figures as of\s+(\d{1,2}\s+\w+\s+\d{4})/i);
  if (!match) return '';
  const parsed = new Date(`${match[1]} UTC`);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
}

/** Parse the distribution table and publisher totals out of the page HTML. */
export function parseDistribution(html: string): {
  bands: BtcDistributionBand[];
  totalFundedAddresses: number;
  totalBtc: number;
  sourceDate: string;
} {
  const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
  const bands: BtcDistributionBand[] = [];
  for (const row of rows) {
    const cells = Array.from(row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map((m) => stripHtml(m[1]));
    if (cells.length < 4) continue;
    const label = cells[0];
    if (!/\d/.test(label)) continue;
    bands.push({
      label,
      minBtc: bandMin(label),
      maxBtc: bandMax(label),
      addresses: toNumber(cells[1]),
      btc: toNumber(cells[2]),
      supplyPct: toNumber(cells[3]),
    });
  }
  if (bands.length < 5) throw new Error('distribution table not found or too few bands');

  const funded = html.match(/([\d,]+)\s+funded addresses/i);
  const totalBtc = html.match(/~\s*([\d.]+)M\s+BTC\s+total/i);
  return {
    bands: bands.sort((a, b) => b.minBtc - a.minBtc),
    totalFundedAddresses: funded ? toNumber(funded[1]) : 0,
    totalBtc: totalBtc ? toNumber(totalBtc[1]) * 1_000_000 : 0,
    sourceDate: parseSourceDate(html),
  };
}

export function loadLatestSnapshot(): BtcDistributionSnapshot | null {
  if (!fs.existsSync(BTC_DISTRIBUTION_RAW_DIR)) return null;
  const files = fs.readdirSync(BTC_DISTRIBUTION_RAW_DIR)
    .filter((f) => /^\d{4}-W\d{2}\.json$/.test(f)).sort();
  if (!files.length) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(BTC_DISTRIBUTION_RAW_DIR, files[files.length - 1]), 'utf8')) as BtcDistributionSnapshot;
  } catch {
    return null;
  }
}

/** Load all stored snapshots (newest first) for the JSON payload. */
export function loadSnapshots(): BtcDistributionSnapshot[] {
  if (!fs.existsSync(BTC_DISTRIBUTION_RAW_DIR)) return [];
  return fs.readdirSync(BTC_DISTRIBUTION_RAW_DIR)
    .filter((f) => /^\d{4}-W\d{2}\.json$/.test(f))
    .sort()
    .reverse()
    .flatMap((file) => {
      try {
        return [JSON.parse(fs.readFileSync(path.join(BTC_DISTRIBUTION_RAW_DIR, file), 'utf8')) as BtcDistributionSnapshot];
      } catch {
        return [];
      }
    });
}

/**
 * Capture one snapshot per ISO week. Re-running in the same week replaces it.
 * On any failure the last stored snapshot is written for the current week with
 * a fresh capturedAt but a note that the source figures were reused, so the
 * export keeps working offline without inventing values.
 */
export async function fetchDistributionSnapshot(force = false): Promise<BtcDistributionSnapshot> {
  const week = isoWeek(new Date());
  const dest = path.join(BTC_DISTRIBUTION_RAW_DIR, `${week}.json`);
  if (!force && fs.existsSync(dest)) {
    try {
      return JSON.parse(fs.readFileSync(dest, 'utf8')) as BtcDistributionSnapshot;
    } catch {
      // fall through to refetch
    }
  }

  let parsed: ReturnType<typeof parseDistribution> | null = null;
  let error = '';
  try {
    parsed = parseDistribution(await fetchText(BTC_DISTRIBUTION_URL));
  } catch (err) {
    error = err instanceof Error ? err.message.slice(0, 160) : String(err).slice(0, 160);
  }

  const previous = loadLatestSnapshot();
  if (!parsed && previous) {
    const snapshot: BtcDistributionSnapshot = {
      week,
      capturedAt: new Date().toISOString(),
      sourceDate: previous.sourceDate,
      totalFundedAddresses: previous.totalFundedAddresses,
      totalBtc: previous.totalBtc,
      bands: previous.bands,
    };
    fs.mkdirSync(BTC_DISTRIBUTION_RAW_DIR, { recursive: true });
    fs.writeFileSync(dest, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
    console.warn(`[btc-distribution] fetch failed (${error}); reused last snapshot ${previous.week}`);
    return snapshot;
  }
  if (!parsed) throw new Error(`unable to fetch distribution: ${error}`);

  const snapshot: BtcDistributionSnapshot = {
    week,
    capturedAt: new Date().toISOString(),
    sourceDate: parsed.sourceDate,
    totalFundedAddresses: parsed.totalFundedAddresses,
    totalBtc: parsed.totalBtc,
    bands: parsed.bands,
  };
  fs.mkdirSync(BTC_DISTRIBUTION_RAW_DIR, { recursive: true });
  fs.writeFileSync(dest, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  return snapshot;
}
