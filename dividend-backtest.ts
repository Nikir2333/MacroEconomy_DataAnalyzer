'use strict';

// Validation harness for the reconstructed dividend temperature signal.
//
//   node dist/dividend-backtest.js
//
// It answers one question: does the composite actually separate future returns?
// Tests performed:
//   1. Rank IC of each factor vs forward returns at 3 / 6 / 12 months.
//   2. Five-layer backtest on the composite (monotonicity + long-short spread).
//   3. Sign check on the sentiment factor, especially the QVIX direction.
//   4. Look-ahead guard: a signal on date T must use only rows up to T.
//   5. Sample-size / overlap disclosure (forward windows overlap heavily).
//
// The report is printed to stdout and written to the path defined in config
// (always output/Stock/dividend_backtest_report.txt). No shell redirect needed.

import fs from 'fs';
import path from 'path';
import { DIVIDEND_BACKTEST_REPORT_FILE } from './config';
import { loadDividendStore, toSortedDividendRows } from './src/dividend-store';
import { buildSignal, DEFAULT_CONFIG, SignalConfig, SignalRow } from './src/dividend-signal';
import { DividendRow } from './src/types';
import { icSignificance } from './src/dividend-stats';

// Mirror every console.log line into a buffer so the exact same text that is
// shown on screen is persisted to Stock/, regardless of how the script is run.
const reportLines: string[] = [];
const stdoutLog = console.log.bind(console);
console.log = (...args: unknown[]) => {
  reportLines.push(args.map((value) => String(value)).join(' '));
  stdoutLog(...args);
};

const TRADING_DAYS: Record<string, number> = { '3M': 63, '6M': 126, '12M': 252 };

interface Scored extends SignalRow {
  close: number;
  qvix: number | null;
}

function spearman(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 3) return NaN;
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

/** Build scored rows joined to the closing price. */
function scoredRows(): Scored[] {
  const store = loadDividendStore();
  const dividends = toSortedDividendRows(store);
  const signals = buildSignal(dividends, DEFAULT_CONFIG);
  const byDate = new Map(signals.map((s) => [s.date, s]));
  const out: Scored[] = [];
  for (const d of dividends) {
    const s = byDate.get(d.date);
    if (s && d.close !== null) out.push({ ...s, close: d.close, qvix: d.qvix });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Forward total return in fraction, using close-to-close (dividends excluded). */
function forwardReturns(rows: Scored[], horizon: number): Map<string, number> {
  const result = new Map<string, number>();
  for (let i = 0; i + horizon < rows.length; i += 1) {
    const future = rows[i + horizon].close;
    result.set(rows[i].date, future / rows[i].close - 1);
  }
  return result;
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
}

function stdev(xs: number[]): number {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

function pct(x: number): string {
  return Number.isFinite(x) ? `${(x * 100).toFixed(2)}%` : 'n/a';
}

function num(x: number, d = 3): string {
  return Number.isFinite(x) ? x.toFixed(d) : 'n/a';
}

function lookAheadGuard(rows: Scored[]): { passed: boolean; detail: string } {
  // Rebuild using only the first k rows and compare the last signal to the
  // full-history signal for that same date. They must match, proving no future
  // rows leaked into the calculation.
  const store = loadDividendStore();
  const dividends = toSortedDividendRows(store);
  if (dividends.length < 300) return { passed: false, detail: 'too few rows' };
  const k = Math.floor(dividends.length * 0.6);
  const partial = buildSignal(dividends.slice(0, k), DEFAULT_CONFIG);
  const full = buildSignal(dividends, DEFAULT_CONFIG);
  const targetDate = partial[partial.length - 1].date;
  const fullRow = full.find((s) => s.date === targetDate);
  const a = partial[partial.length - 1];
  if (!fullRow) return { passed: false, detail: 'target date missing' };
  const same = a.temperature === fullRow.temperature
    && a.crowding === fullRow.crowding;
  return {
    passed: same,
    detail: `date ${targetDate}: partial=${num(a.temperature ?? NaN)} full=${num(fullRow.temperature ?? NaN)}`,
  };
}

function main(): void {
  const rows = scoredRows();
  console.log('=== Dividend temperature signal validation ===');
  console.log(`sample: ${rows.length} trading days, ${rows[0]?.date} -> ${rows[rows.length - 1]?.date}`);
  console.log(`config: weights ${JSON.stringify(DEFAULT_CONFIG.weights)}, lookback ${DEFAULT_CONFIG.lookback}, spread ${DEFAULT_CONFIG.spreadLow}-${DEFAULT_CONFIG.spreadHigh}pp`);

  const guard = lookAheadGuard(rows as unknown as Scored[]);
  console.log(`\n[0] Look-ahead guard: ${guard.passed ? 'PASS' : 'FAIL'} (${guard.detail})`);

  const factors: Array<{ key: keyof SignalRow; label: string }> = [
    { key: 'valuation', label: 'valuation (spread)' },
    { key: 'crowding', label: 'crowding (turnover share)' },
    { key: 'sentiment', label: 'sentiment (QVIX + momentum)' },
    { key: 'temperature', label: 'composite temperature' },
  ];

  for (const [name, horizon] of Object.entries(TRADING_DAYS)) {
    const fwd = forwardReturns(rows, horizon);
    console.log(`\n=== Horizon ${name} (${horizon} trading days, ${fwd.size} overlapping observations) ===`);

    for (const f of factors) {
      const pairs = rows
        .filter((r) => r[f.key] !== null && fwd.has(r.date))
        .map((r) => ({ x: r[f.key] as number, y: fwd.get(r.date) as number }));
      if (pairs.length < 30) {
        console.log(`  ${f.label.padEnd(30)} insufficient data (${pairs.length})`);
        continue;
      }
      const ic = spearman(pairs.map((p) => p.x), pairs.map((p) => p.y));
      const sig = icSignificance(pairs, horizon);
      // Expected sign: hotter -> lower future return -> IC should be negative.
      const verdict = ic < -0.05 ? 'SUPPORTS (hot -> weak)' : ic > 0.05 ? 'CONTRADICTS (hot -> strong)' : 'weak / no signal';
      console.log(`  ${f.label.padEnd(30)} IC=${num(ic)}  NW-t=${num(sig.t, 2)}  n=${pairs.length}  ${verdict}`);
    }

    // Five-layer backtest on composite temperature.
    const tempPairs = rows
      .filter((r) => r.temperature !== null && fwd.has(r.date))
      .map((r) => ({ date: r.date, t: r.temperature as number, y: fwd.get(r.date) as number }))
      .sort((a, b) => a.t - b.t);
    if (tempPairs.length >= 50) {
      console.log('  -- composite layers (cold -> hot) --');
      const k = 5;
      const layerSize = Math.floor(tempPairs.length / k);
      const layerMeans: number[] = [];
      for (let L = 0; L < k; L += 1) {
        const slice = tempPairs.slice(L * layerSize, (L + 1) * layerSize);
        const rets = slice.map((p) => p.y);
        const avg = mean(rets);
        const win = rets.filter((r) => r > 0).length / rets.length;
        layerMeans.push(avg);
        console.log(`     L${L + 1}  avg=${pct(avg)}  win=${pct(win)}  n=${slice.length}  temp ${num(slice[0].t, 1)}..${num(slice[slice.length - 1].t, 1)}`);
      }
      const spread = layerMeans[4] - layerMeans[0];
      console.log(`     cold-minus-hot spread = ${pct(-spread)}  (positive means cold outperforms)`);
      const layerIC = spearman(layerMeans.map((_, i) => i + 1), layerMeans);
      console.log(`     layer monotonicity IC = ${num(layerIC)} (expect negative: higher layer -> lower return)`);
    }
  }

  // Sentiment sign check: correlate QVIX alone with forward returns.
  console.log('\n=== Sentiment sign check (QVIX alone) ===');
  for (const [name, horizon] of Object.entries(TRADING_DAYS)) {
    const fwd = forwardReturns(rows, horizon);
    const pairs = rows
      .filter((r) => r.qvix !== null && fwd.has(r.date))
      .map((r) => ({ x: r.qvix as number, y: fwd.get(r.date) as number }));
    if (pairs.length < 30) {
      console.log(`  ${name}: insufficient QVIX-forward overlap (${pairs.length})`);
      continue;
    }
    const ic = spearman(pairs.map((p) => p.x), pairs.map((p) => p.y));
    const sig = icSignificance(pairs, horizon);
    console.log(`  ${name}: IC(QVIX, fwd) = ${num(ic)}  NW-t=${num(sig.t, 2)}  n=${pairs.length}  ${ic < 0 ? 'fear -> higher return (contrarian)' : 'fear -> lower return'}`);
  }

  console.log('\n=== Caveats ===');
  console.log('  - Forward windows overlap: 126-day horizon on daily data yields ~10 independent samples over 5 years, not 1000.');
  console.log('  - IC values here are descriptive. Significance requires Newey-West adjusted standard errors.');
  console.log('  - Dividend yield before late 2026 is back-filled from payout/PE and assumes a stable payout ratio.');
  console.log('  - Price returns exclude dividends; a full total-return comparison needs an index total-return series.');
  console.log('  - QVIX covers only ~223 days; sentiment rows outside that window fall back to 2 dimensions.');
}

main();

// Persist the deterministic report to the Stock folder. Creating the directory
// defensively means this works from a clean checkout with no manual setup.
fs.mkdirSync(path.dirname(DIVIDEND_BACKTEST_REPORT_FILE), { recursive: true });
fs.writeFileSync(DIVIDEND_BACKTEST_REPORT_FILE, `${reportLines.join('\n')}\n`, 'utf8');
