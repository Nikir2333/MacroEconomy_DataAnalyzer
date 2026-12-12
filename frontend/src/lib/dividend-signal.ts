// Browser port of src/dividend-signal.ts (the Node validation engine).
//
// The math is deliberately identical so a weight chosen in the UI produces
// the same temperature as the backtest report. Only the weights are exposed
// to the user; lookback / spread anchors stay fixed and are documented in the
// methodology panel. Every sub-score is 0..100 with HIGHER = HOTTER.

import type { DividendRowPayload } from '@/types';

export interface SignalConfig {
  lookback: number;
  shareWindow: number;
  weights: { valuation: number; crowding: number; sentiment: number };
  spreadLow: number;
  spreadHigh: number;
}

export interface SignalRow {
  date: string;
  spread: number | null;
  valuation: number | null;
  crowding: number | null;
  sentiment: number | null;
  temperature: number | null;
  /** Number of dimensions that contributed; < 3 means partial data. */
  coverage: number;
}

/** Weights reconstructed from the public three-dimension framing. */
export const DEFAULT_WEIGHTS = { valuation: 0.4, crowding: 0.3, sentiment: 0.3 };

/**
 * Evidence-weighted preset. At the 6-month horizon the valuation score has
 * the strongest and most persistent rank IC (-0.334, NW-t -1.88) while
 * crowding (-0.109) and sentiment (-0.209, only ~178 usable days) are much
 * noisier. QVIX alone is contrarian (IC -0.171), so the QVIX-heavy sentiment
 * leg is deliberately downweighted and shown as its own subchart instead.
 */
export const RECOMMENDED_WEIGHTS = { valuation: 0.6, crowding: 0.2, sentiment: 0.2 };

export interface WeightPreset {
  id: string;
  label: string;
  weights: SignalConfig['weights'];
  rationale: string;
}

export const WEIGHT_PRESETS: WeightPreset[] = [
  {
    id: 'default',
    label: '默认权重',
    weights: DEFAULT_WEIGHTS,
    rationale: '40 / 30 / 30 — 按公开的三因子框架等权倾向设定，不预设哪一个维度更重要。对应回测报告中的基准合成温度。',
  },
  {
    id: 'recommended',
    label: '推荐权重',
    weights: RECOMMENDED_WEIGHTS,
    rationale: '60 / 20 / 20 — 6 个月口径下估值因子 IC 最强（-0.334）且三个期限符号一致；拥挤度与情绪噪声更大，且 QVIX 单独呈反向，故降权。',
  },
];

export const DEFAULT_CONFIG: SignalConfig = {
  lookback: 250,
  shareWindow: 20,
  weights: DEFAULT_WEIGHTS,
  spreadLow: 0,
  spreadHigh: 6,
};

const clamp = (value: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, value));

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

export function scoreValuation(spread: number, cfg: SignalConfig): number {
  return clamp(((cfg.spreadHigh - spread) / (cfg.spreadHigh - cfg.spreadLow)) * 100, 0, 100);
}

/** Build the point-in-time signal over a date-ascending series. */
export function buildDividendSignal(
  rows: DividendRowPayload[],
  cfg: SignalConfig = DEFAULT_CONFIG,
): SignalRow[] {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const n = sorted.length;
  const out: SignalRow[] = [];

  // 20-day turnover share of the benchmark (crowding proxy).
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

  // 60-trading-day price momentum.
  const momentum: Array<number | null> = new Array(n).fill(null);
  for (let i = 60; i < n; i += 1) {
    const prev = sorted[i - 60].close;
    const cur = sorted[i].close;
    if (prev !== null && prev > 0 && cur !== null) momentum[i] = cur / prev - 1;
  }

  for (let i = 0; i < n; i += 1) {
    const r = sorted[i];
    // Official D/P2 where available, otherwise the payout/PE back-fill.
    const yieldPct = r.dividendYield2 ?? r.estimatedYield;
    const spread =
      yieldPct !== null && r.bondYield10y !== null
        ? yieldPct - r.bondYield10y
        : null;
    const valuation = spread !== null ? scoreValuation(spread, cfg) : null;

    const from = Math.max(0, i - cfg.lookback);
    const windowShares = share.slice(from, i).filter((v): v is number => v !== null);
    const crowdingRank = share[i] !== null
      ? percentileRank(share[i] as number, windowShares)
      : null;
    const crowding = crowdingRank !== null ? crowdingRank * 100 : null;

    const windowQvix: number[] = [];
    const windowMom: number[] = [];
    for (let j = from; j < i; j += 1) {
      if (sorted[j].qvix !== null) windowQvix.push(sorted[j].qvix as number);
      if (momentum[j] !== null) windowMom.push(momentum[j] as number);
    }
    let sentiment: number | null = null;
    if (r.qvix !== null && momentum[i] !== null) {
      const qRank = percentileRank(r.qvix, windowQvix);
      const mRank = percentileRank(momentum[i] as number, windowMom);
      if (qRank !== null && mRank !== null) {
        sentiment = (0.5 * qRank + 0.5 * mRank) * 100;
      }
    }

    const parts: Array<[number, number]> = [];
    if (valuation !== null) parts.push([valuation, cfg.weights.valuation]);
    if (crowding !== null) parts.push([crowding, cfg.weights.crowding]);
    if (sentiment !== null) parts.push([sentiment, cfg.weights.sentiment]);
    let temperature: number | null = null;
    if (parts.length > 0) {
      const wsum = parts.reduce((s, p) => s + p[1], 0);
      temperature = parts.reduce((s, p) => s + p[0] * p[1], 0) / wsum;
    }

    out.push({ date: r.date, spread, valuation, crowding, sentiment, temperature, coverage: parts.length });
  }
  return out;
}

/** Forward price return aligned to the buy date: close[t+h] / close[t] - 1. */
export function forwardReturns(
  rows: DividendRowPayload[],
  horizonDays: number,
): Map<string, number> {
  const result = new Map<string, number>();
  const n = rows.length;
  for (let i = 0; i + horizonDays < n; i += 1) {
    const from = rows[i].close;
    const to = rows[i + horizonDays].close;
    if (from !== null && from > 0 && to !== null) result.set(rows[i].date, to / from - 1);
  }
  return result;
}

/** Preserve the raw slider values but display their normalized share. */
export function normalizedWeights(weights: SignalConfig['weights']): SignalConfig['weights'] {
  const total = weights.valuation + weights.crowding + weights.sentiment;
  if (total <= 0) return { valuation: 1 / 3, crowding: 1 / 3, sentiment: 1 / 3 };
  return {
    valuation: weights.valuation / total,
    crowding: weights.crowding / total,
    sentiment: weights.sentiment / total,
  };
}
