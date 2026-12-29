'use strict';

// ============================================================================
// Price–Volume indicators —— 「价量模型的基本理论」的价量指标
// ----------------------------------------------------------------------------
// value% = (high - low) / close         每天价量博弈完成的事实波动率（小数）
// vv%    = volume / value% / 10000      当日成交万手数 / 事实波动率，
//                                       四舍五入保留四位有效数字（非回归式）
//                                       数值越小 = 越少成交即可推动越大波动 = 推动效率越高
// 仅保留 vv% 与换手率两个指标，各配一条截至前一日的长期历史均值作为参照。
// 所有统计均为 point-in-time，无前视。
// ============================================================================

/** 一根日线输入。volume 单位为成交手数；turnoverRate 单位为 %。 */
export interface PVBar {
  date: string;                       // yyyy-mm-dd
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;                     // 成交手数
  turnoverRate?: number | null;       // 换手率（%）
}

export interface PVParams {
  /** 历史均值回溯上限（交易日），约 3 年；实际取截至前一日的所有有效样本。 */
  histDays: number;
}

export const DEFAULT_PV_PARAMS: PVParams = { histDays: 750 };

export interface PVRow {
  date: string;
  close: number;
  volume: number;
  valuePct: number | null;            // (high - low) / close，小数（value%）
  vvPct: number | null;               // volume / valuePct / 10000，四位有效数字
  ma30: number | null;                // vv% 30 日均线（含当日）
  ma60: number | null;                // vv% 60 日均线（含当日）
  turnoverRate: number | null;        // %
  vvHistMean: number | null;          // 截至前一日 vv% 历史均值
  turnoverHistMean: number | null;    // 截至前一日换手率历史均值
}

/** 四舍五入保留四位有效数字。 */
export function round4Sig(x: number): number {
  if (!Number.isFinite(x) || x === 0) return x;
  const mag = Math.floor(Math.log10(Math.abs(x)));
  const factor = 10 ** (3 - mag);
  return Math.round(x * factor) / factor;
}

function validBars(bars: PVBar[]): PVBar[] {
  const byDate = new Map<string, PVBar>();
  for (const b of bars) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date)) continue;
    const o = Number(b.open), h = Number(b.high), l = Number(b.low), c = Number(b.close);
    const v = Number(b.volume);
    if (![o, h, l, c, v].every(Number.isFinite) || c <= 0 || v < 0) continue;
    byDate.set(b.date, {
      ...b,
      open: o,
      high: Math.max(h, o, c),
      low: Math.min(l, o, c),
      close: c,
      volume: v,
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** 前缀和，sum(array[from..to-1]) = prefix[to] - prefix[from]。 */
function prefixSum(xs: number[]): number[] {
  const p = new Array<number>(xs.length + 1).fill(0);
  for (let i = 0; i < xs.length; i += 1) p[i + 1] = p[i] + xs[i];
  return p;
}

/** 截至前一日、最多 histDays 个有效样本的历史均值。 */
function priorMean(
  values: number[], count: number[], i: number, histDays: number,
): number | null {
  const from = Math.max(0, i - histDays);
  const lo = count[from];
  const hi = count[i];
  const n = hi - lo;
  if (n === 0) return null;
  return (values[hi] - values[lo]) / n;
}

/** 含当日、最多 window 个有效样本的滚动均值。 */
function rollingMean(
  values: number[], count: number[], i: number, window: number,
): number | null {
  const from = Math.max(0, i - window + 1);
  const lo = count[from];
  const hi = count[i + 1];
  const n = hi - lo;
  if (n === 0) return null;
  return (values[hi] - values[lo]) / n;
}

/**
 * 计算逐日 vv% 与换手率及各自历史均值。输入按日期升序或乱序均可，输出按日期升序。
 * 历史均值仅使用当日之前的样本，不含当日及以后，无前视。
 */
export function buildPriceVolumeRegime(
  bars: PVBar[],
  options: Partial<PVParams> = {},
): PVRow[] {
  const params: PVParams = { ...DEFAULT_PV_PARAMS, ...options };
  if (params.histDays < 5) throw new Error('Invalid PV histDays');

  const clean = validBars(bars);
  if (clean.length === 0) return [];

  const valuePcts: Array<number | null> = clean.map((b) => {
    const range = b.high - b.low;
    return range > 0 ? range / b.close : null;
  });
  const vvPcts: Array<number | null> = clean.map((b, i) => {
    const value = valuePcts[i];
    return value !== null ? round4Sig(b.volume / value / 10000) : null;
  });
  const turnovers: Array<number | null> = clean.map((b) =>
    b.turnoverRate != null && Number.isFinite(b.turnoverRate) && b.turnoverRate > 0
      ? b.turnoverRate
      : null,
  );

  const sumVv = prefixSum(vvPcts.map((v) => v ?? 0));
  const cntVv = prefixSum(vvPcts.map((v) => (v === null ? 0 : 1)));
  const sumTurn = prefixSum(turnovers.map((v) => v ?? 0));
  const cntTurn = prefixSum(turnovers.map((v) => (v === null ? 0 : 1)));

  return clean.map((b, i) => ({
    date: b.date,
    close: b.close,
    volume: b.volume,
    valuePct: valuePcts[i],
    vvPct: vvPcts[i],
    ma30: rollingMean(sumVv, cntVv, i, 30),
    ma60: rollingMean(sumVv, cntVv, i, 60),
    turnoverRate: turnovers[i],
    vvHistMean: priorMean(sumVv, cntVv, i, params.histDays),
    turnoverHistMean: priorMean(sumTurn, cntTurn, i, params.histDays),
  }));
}
