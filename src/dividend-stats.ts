'use strict';

// Statistical helpers for the dividend signal validation.
// Kept separate so the backtest harness stays readable.

/** Newey-West adjusted t-statistic for the slope of y on a constant (mean). */
export function neweyWestMeanT(series: number[], lag: number): { mean: number; t: number; se: number } {
  const n = series.length;
  if (n < 3) return { mean: NaN, t: NaN, se: NaN };
  const mean = series.reduce((a, b) => a + b, 0) / n;
  const e = series.map((x) => x - mean);
  let gamma0 = 0;
  for (let i = 0; i < n; i += 1) gamma0 += e[i] * e[i];
  gamma0 /= n;

  let varNw = gamma0;
  const L = Math.min(lag, n - 1);
  for (let l = 1; l <= L; l += 1) {
    let gamma = 0;
    for (let i = l; i < n; i += 1) gamma += e[i] * e[i - l];
    gamma /= n;
    const w = 1 - l / (L + 1);
    varNw += 2 * w * gamma;
  }
  if (varNw <= 0) return { mean, t: NaN, se: NaN };
  const se = Math.sqrt(varNw / n);
  return { mean, t: mean / se, se };
}

/** Rank (Spearman) correlation. */
export function spearmanCorr(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n !== ys.length || n < 3) return NaN;
  const rank = (arr: number[]): number[] => {
    const idx = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const r = new Array(n).fill(0);
    let i = 0;
    while (i < n) {
      let j = i;
      while (j + 1 < n && idx[j + 1].v === idx[i].v) j += 1;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k += 1) r[idx[k].i] = avg;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i += 1) {
    num += (rx[i] - mx) * (ry[i] - my);
    dx += (rx[i] - mx) ** 2;
    dy += (ry[i] - my) ** 2;
  }
  return dx === 0 || dy === 0 ? NaN : num / Math.sqrt(dx * dy);
}

/**
 * Rank IC with a Newey-West t-statistic that accounts for overlapping forward
 * windows. Procedure:
 *   1. Convert x and y to centered rank scores (mean 0, unit scale).
 *   2. Per-date contribution c_i = zx_i * zy_i; mean(c) equals the rank IC up to scale.
 *   3. Test mean(c) with NW lags = horizon, since overlapping windows make
 *      consecutive c_i serially correlated. With ~5y / horizon independent
 *      blocks, lags = horizon is a conservative choice.
 */
export function icSignificance(
  pairs: Array<{ x: number; y: number }>,
  nwLag: number,
): { ic: number; t: number } {
  const n = pairs.length;
  const ic = spearmanCorr(pairs.map((p) => p.x), pairs.map((p) => p.y));
  if (!Number.isFinite(ic) || n < 3) return { ic, t: NaN };

  const rank = (arr: number[]): number[] => {
    const idx = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const r = new Array(n).fill(0);
    let i = 0;
    while (i < n) {
      let j = i;
      while (j + 1 < n && idx[j + 1].v === idx[i].v) j += 1;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k += 1) r[idx[k].i] = avg;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(pairs.map((p) => p.x));
  const ry = rank(pairs.map((p) => p.y));
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  const sx = Math.sqrt(rx.reduce((s, v) => s + (v - mx) ** 2, 0) / (n - 1));
  const sy = Math.sqrt(ry.reduce((s, v) => s + (v - my) ** 2, 0) / (n - 1));
  if (sx === 0 || sy === 0) return { ic, t: NaN };
  const contrib = rx.map((v, i) => ((v - mx) / sx) * ((ry[i] - my) / sy));

  // mean(contrib) is the rank IC itself. Test whether it differs from zero,
  // using Newey-West to correct the standard error for serial correlation.
  const cMean = contrib.reduce((a, b) => a + b, 0) / n;
  const dev = contrib.map((c) => c - cMean);
  let gamma0 = 0;
  for (const d of dev) gamma0 += d * d;
  gamma0 /= n;
  let varNw = gamma0;
  const L = Math.min(nwLag, n - 1);
  for (let l = 1; l <= L; l += 1) {
    let gamma = 0;
    for (let i = l; i < n; i += 1) gamma += dev[i] * dev[i - l];
    gamma /= n;
    varNw += 2 * (1 - l / (L + 1)) * gamma;
  }
  const t = varNw > 0 ? (cMean / Math.sqrt(varNw / n)) : NaN;
  return { ic, t };
}
