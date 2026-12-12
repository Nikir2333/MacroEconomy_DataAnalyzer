'use strict';

// Dividend temperature composite signal.
//
// DESIGN NOTE — this is a RECONSTRUCTION, not the official algorithm.
// Southern Fund never published exact weights. The structure follows public
// investor-education material (three dimensions) plus a broker research note:
//   - Valuation : dividend yield minus 10Y bond yield (the "equity-bond spread")
//   - Crowding  : index turnover share of CSI 800, relative to its own history
//   - Sentiment : implied volatility (QVIX) and price momentum, relative to own history
//
// Every sub-score is bounded [0, 100] where HIGHER = HOTTER = less attractive.
// The module is pure and point-in-time: a score for date T uses only data up to
// and including T. No future information is read. That is essential for the
// backtest in dividend-backtest.ts to be free of look-ahead bias.

import { DividendRow } from './types';

export interface SignalConfig {
  /** Rolling window, in trading days, for crowding / sentiment normalization. */
  lookback: number;
  /** Turnover-share rolling window in trading days. */
  shareWindow: number;
  /** Weights of the three dimensions; need not sum to 1 (normalized here). */
  weights: { valuation: number; crowding: number; sentiment: number };
  /**
   * Spread anchors in percentage points, ascending. Maps a spread to a score:
   * spread <= low  -> 0 (very cold / cheap)
   * spread >= high -> 100 (very hot / expensive)
   * linear in between. Mirrors the public "0pp=100, 2.7pp=60, 4.2pp=20" scale
   * (that scale is inverted here so high = hot; see scoreValuation).
   */
  spreadLow: number;
  spreadHigh: number;
}

export const DEFAULT_CONFIG: SignalConfig = {
  lookback: 250,
  shareWindow: 20,
  weights: { valuation: 0.4, crowding: 0.3, sentiment: 0.3 },
  spreadLow: 0,
  spreadHigh: 6,
};

export interface SignalRow {
  date: string;
  spread: number | null;
  valuation: number | null;
  crowding: number | null;
  sentiment: number | null;
  temperature: number | null;
  /** Count of dimensions that contributed; < 3 means partial data. */
  coverage: number;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

/** Percentile rank of `value` within `window` (0..1), strictly historical. */
function percentileRank(value: number, window: number[]): number | null {
  if (window.length === 0) return null;
  let below = 0;
  for (const v of window) {
    if (v < value) below += 1;
    else if (v === value) below += 0.5;
  }
  return below / window.length;
}

/**
 * Valuation score from the equity-bond spread.
 * The public scale maps a THIN spread to a HIGH score (0pp=100, 4.2pp=20).
 * We keep that direction: thin spread / high price = hot.
 *   score = clamp( (high - spread) / (high - low) * 100, 0, 100 )
 */
export function scoreValuation(
  spread: number,
  cfg: SignalConfig = DEFAULT_CONFIG,
): number {
  return clamp(((cfg.spreadHigh - spread) / (cfg.spreadHigh - cfg.spreadLow)) * 100, 0, 100);
}

/**
 * Build the signal over a date-ascending series. For each date T:
 *   spread[T]   = dividendYield(T) - bondYield10y(T)
 *   valuation[T] = scoreValuation(spread[T])
 *   share[T]     = sum(amount, T-shareWindow+1..T) / sum(benchmarkAmount, same)
 *   crowding[T]  = percentile of share[T] within the trailing `lookback` shares
 *   momentum[T]  = close[T] / close[T-60] - 1  (60 trading days)
 *   sentiment[T] = 0.5 * pct(QVIX[T] in trailing window)
 *                + 0.5 * pct(momentum[T] in trailing window)
 * QVIX is treated as a heat indicator here; the backtest checks whether that
 * sign is empirically justified (a fear gauge could plausibly invert it).
 */
export function buildSignal(
  rows: DividendRow[],
  cfg: SignalConfig = DEFAULT_CONFIG,
): SignalRow[] {
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const n = sorted.length;
  const out: SignalRow[] = [];

  // Precompute the turnover share with a bounded rolling sum.
  const share: Array<number | null> = new Array(n).fill(null);
  let sumA = 0;
  let sumB = 0;
  const queueA: number[] = [];
  const queueB: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const r = sorted[i];
    if (r.amount !== null && r.benchmarkAmount !== null && r.benchmarkAmount > 0) {
      queueA.push(r.amount);
      queueB.push(r.benchmarkAmount);
      sumA += r.amount;
      sumB += r.benchmarkAmount;
      if (queueA.length > cfg.shareWindow) {
        sumA -= queueA.shift() as number;
        sumB -= queueB.shift() as number;
      }
      if (queueA.length === cfg.shareWindow && sumB > 0) share[i] = sumA / sumB;
    }
  }

  // Momentum over 60 trading days.
  const momentum: Array<number | null> = new Array(n).fill(null);
  for (let i = 60; i < n; i += 1) {
    const prev = sorted[i - 60].close;
    const cur = sorted[i].close;
    if (prev !== null && prev > 0 && cur !== null) momentum[i] = cur / prev - 1;
  }

  for (let i = 0; i < n; i += 1) {
    const r = sorted[i];
    // Yield: prefer the official recent value, fall back to the back-fill.
    const yieldPct = r.dividendYield2 ?? r.estimatedYield;
    const spread = yieldPct !== null && r.bondYield10y !== null
      ? yieldPct - r.bondYield10y
      : null;
    const valuation = spread !== null ? scoreValuation(spread, cfg) : null;

    const from = Math.max(0, i - cfg.lookback);
    const windowShares = share.slice(from, i).filter((v): v is number => v !== null);
    const crowding = share[i] !== null ? percentileRank(share[i] as number, windowShares) : null;
    const crowdScore = crowding !== null ? crowding * 100 : null;

    const windowQvix: number[] = [];
    const windowMom: number[] = [];
    for (let j = from; j < i; j += 1) {
      if (sorted[j].qvix !== null) windowQvix.push(sorted[j].qvix as number);
      if (momentum[j] !== null) windowMom.push(momentum[j] as number);
    }
    let sentimentScore: number | null = null;
    if (r.qvix !== null && momentum[i] !== null) {
      const qRank = percentileRank(r.qvix, windowQvix);
      const mRank = percentileRank(momentum[i] as number, windowMom);
      if (qRank !== null && mRank !== null) {
        sentimentScore = (0.5 * qRank + 0.5 * mRank) * 100;
      }
    }

    const parts: Array<[number, number]> = [];
    if (valuation !== null) parts.push([valuation, cfg.weights.valuation]);
    if (crowdScore !== null) parts.push([crowdScore, cfg.weights.crowding]);
    if (sentimentScore !== null) parts.push([sentimentScore, cfg.weights.sentiment]);
    let temperature: number | null = null;
    if (parts.length > 0) {
      const wsum = parts.reduce((s, p) => s + p[1], 0);
      temperature = parts.reduce((s, p) => s + p[0] * p[1], 0) / wsum;
    }

    out.push({
      date: r.date,
      spread,
      valuation,
      crowding: crowdScore,
      sentiment: sentimentScore,
      temperature,
      coverage: parts.length,
    });
  }
  return out;
}
