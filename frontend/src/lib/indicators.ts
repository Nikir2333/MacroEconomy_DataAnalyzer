// Pure weekly-bar indicator calculations for the subchart panes.
// No state, no chart library: each function returns arrays aligned to the
// input rows so the caller can slice the visible window without recomputing.
// All defaults match the catalogue in the zustand store.

import type { IndicatorId, PriceBar } from '../types';

export type IndicatorSeries = Record<string, Array<number | null>>;

const DEFAULT_PARAMS: Record<IndicatorId, Record<string, number>> = {
  rsi: { period: 14 },
  macd: { fast: 12, slow: 26, signal: 9 },
  atr: { period: 14 },
  stochastic: { k: 14, d: 3 },
  adx: { period: 14 },
  cftcPriceMove: {},
};

const filled = (length: number): Array<number | null> => Array(length).fill(null);

/** Wilder's RSI. The first `period` bars are intentionally null. */
function rsi(closes: number[], period: number): Array<number | null> {
  const result = filled(closes.length);
  if (closes.length <= period) return result;

  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i += 1) {
    const change = closes[i] - closes[i - 1];
    gain += Math.max(change, 0);
    loss += Math.max(-change, 0);
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i += 1) {
    const change = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(change, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-change, 0)) / period;
    result[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return result;
}

/** EMA seeded with the first value; early bars are approximate by design. */
function ema(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const multiplier = 2 / (period + 1);
  const out = [values[0]];
  for (let i = 1; i < values.length; i += 1) {
    out.push(values[i] * multiplier + out[i - 1] * (1 - multiplier));
  }
  return out;
}

function macdSeries(
  closes: number[],
  fast: number,
  slow: number,
  signalPeriod: number,
): IndicatorSeries {
  const fastEma = ema(closes, fast);
  const slowEma = ema(closes, slow);
  const line = closes.map((_, i) => fastEma[i] - slowEma[i]);
  const signal = ema(line, signalPeriod);
  return {
    macd: line,
    signal,
    histogram: line.map((value, i) => value - signal[i]),
  };
}

/** Wilder true range averaged over `period` weeks. */
function atrSeries(rows: PriceBar[], period: number): Array<number | null> {
  const result = filled(rows.length);
  if (rows.length === 0) return result;
  const ranges: number[] = [rows[0].high - rows[0].low];
  for (let i = 1; i < rows.length; i += 1) {
    const previousClose = rows[i - 1].close;
    ranges.push(
      Math.max(
        rows[i].high - rows[i].low,
        Math.abs(rows[i].high - previousClose),
        Math.abs(rows[i].low - previousClose),
      ),
    );
  }
  if (rows.length < period) return result;
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += ranges[i];
  let average = sum / period;
  result[period - 1] = average;
  for (let i = period; i < rows.length; i += 1) {
    average = (average * (period - 1) + ranges[i]) / period;
    result[i] = average;
  }
  return result;
}

/** Stochastic %K / %D. %D is a simple average of the last `d` %K values. */
function stochasticSeries(
  rows: PriceBar[],
  kPeriod: number,
  dPeriod: number,
): IndicatorSeries {
  const k = filled(rows.length);
  const d = filled(rows.length);
  for (let i = kPeriod - 1; i < rows.length; i += 1) {
    const window = rows.slice(i - kPeriod + 1, i + 1);
    const highest = Math.max(...window.map((bar) => bar.high));
    const lowest = Math.min(...window.map((bar) => bar.low));
    k[i] = highest === lowest ? 50 : ((rows[i].close - lowest) / (highest - lowest)) * 100;
    if (i >= kPeriod + dPeriod - 2) {
      let sum = 0;
      for (let j = dPeriod - 1; j >= 0; j -= 1) sum += k[i - j] ?? 0;
      d[i] = sum / dPeriod;
    }
  }
  return { k, d };
}

/** Wilder ADX from weekly directional movement. Only the ADX line is drawn. */
function adxSeries(rows: PriceBar[], period: number): Array<number | null> {
  const result = filled(rows.length);
  if (rows.length < period * 2) return result;

  const tr: number[] = [];
  const plusDm: number[] = [];
  const minusDm: number[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    if (i === 0) {
      tr.push(rows[0].high - rows[0].low);
      plusDm.push(0);
      minusDm.push(0);
      continue;
    }
    const upMove = rows[i].high - rows[i - 1].high;
    const downMove = rows[i - 1].low - rows[i].low;
    tr.push(
      Math.max(
        rows[i].high - rows[i].low,
        Math.abs(rows[i].high - rows[i - 1].close),
        Math.abs(rows[i].low - rows[i - 1].close),
      ),
    );
    plusDm.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDm.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }

  const smooth = (values: number[], start: number): number[] => {
    const out = values.slice();
    let sum = 0;
    for (let i = 1; i <= period; i += 1) sum += values[i];
    out[start] = sum;
    for (let i = start + 1; i < values.length; i += 1) {
      out[i] = out[i - 1] - out[i - 1] / period + values[i];
    }
    return out;
  };

  const smoothTr = smooth(tr, period);
  const smoothPlus = smooth(plusDm, period);
  const smoothMinus = smooth(minusDm, period);
  const dx = filled(rows.length);
  for (let i = period; i < rows.length; i += 1) {
    const total = smoothTr[i];
    dx[i] =
      total === 0
        ? 0
        : (100 * Math.abs(smoothPlus[i] - smoothMinus[i])) / total;
  }

  let adx = 0;
  for (let i = period; i < period * 2; i += 1) adx += dx[i] ?? 0;
  adx /= period;
  result[period * 2 - 1] = adx;
  for (let i = period * 2; i < rows.length; i += 1) {
    adx = (adx * (period - 1) + (dx[i] ?? 0)) / period;
    result[i] = adx;
  }
  return result;
}

/** Compute one indicator from the full bar history (not just the visible window). */
export function computeIndicator(
  id: IndicatorId,
  rows: PriceBar[],
  params?: Record<string, number>,
): IndicatorSeries {
  const p = { ...DEFAULT_PARAMS[id], ...(params ?? {}) };
  switch (id) {
    case 'rsi':
      return { rsi: rsi(rows.map((bar) => bar.close), p.period) };
    case 'macd':
      return macdSeries(rows.map((bar) => bar.close), p.fast, p.slow, p.signal);
    case 'atr':
      return { atr: atrSeries(rows, p.period) };
    case 'stochastic':
      return stochasticSeries(rows, p.k, p.d);
    case 'adx':
      return { adx: adxSeries(rows, p.period) };
    default:
      return {};
  }
}

/** Wrap a value array into chart points, skipping warm-up nulls. */
export function toPoints(
  dates: string[],
  values: Array<number | null>,
): Array<{ time: string; value: number }> {
  const points: Array<{ time: string; value: number }> = [];
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (value !== null && Number.isFinite(value)) points.push({ time: dates[i], value });
  }
  return points;
}
