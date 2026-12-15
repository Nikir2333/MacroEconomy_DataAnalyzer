'use strict';

// CLI for the Value–Volume momentum engine.
//
//   npm run vv:demo                       synthetic bars, no network — validates the engine
//   npm run vv -- 301071                  use the existing A-share daily collector (cached/refresh)
//   npm run vv -- 贵州茅台 --fqt=0         unadjusted bars
//   npm run vv -- --file=data/bars.csv    local CSV/JSON input
//   npm run vv -- 301071 --window=120 --recent=20
//
// Output: output/Stock/vv_momentum.xlsx + vv_momentum.json (see src/vv-momentum-export.ts).
// Frontend wiring is intentionally deferred; the JSON payload is the stable contract.

import fs from 'fs';
import { queryEquityDaily } from './src/equity-daily';
import { parse as parseCsv } from './src/csv';
import { buildVVAnalysis, VVBar, VVParams } from './src/vv-momentum';
import { exportVVAnalysis, printSummary } from './src/vv-momentum-export';

interface Args {
  query: string;
  file: string;
  demo: boolean;
  refresh: boolean;
  fqt: 0 | 1 | 2;
  window: number;
  minPeriods: number;
  z: number;
  retWindow: number;
  recent: number;
}

function numberArg(argv: string[], flag: string, fallback: number): number {
  const hit = argv.find((a) => a.startsWith(`--${flag}=`));
  if (!hit) return fallback;
  const value = Number(hit.slice(flag.length + 3));
  if (!Number.isFinite(value)) throw new Error(`--${flag} must be a number`);
  return value;
}

function readArgs(argv: string[]): Args {
  const fqt = numberArg(argv, 'fqt', 1);
  if (fqt !== 0 && fqt !== 1 && fqt !== 2) throw new Error('--fqt must be 0, 1 or 2');
  const file = argv.find((a) => a.startsWith('--file='))?.slice('--file='.length) ?? '';
  const query = argv.find((a) => !a.startsWith('--') && a !== '--demo') ?? '';
  const demo = argv.includes('--demo');
  if (!demo && !file && !query) {
    throw new Error(
      'Usage: node dist/vv-momentum.js <code-or-name> [--fqt=0|1|2] [--window=60] [--min-periods=20] ' +
      '[--z=1] [--ret-window=5] [--recent=10] [--refresh] | --demo | --file=path',
    );
  }
  return {
    query,
    file,
    demo,
    refresh: argv.includes('--refresh'),
    fqt: fqt as 0 | 1 | 2,
    window: Math.round(numberArg(argv, 'window', 60)),
    minPeriods: Math.round(numberArg(argv, 'min-periods', 20)),
    z: numberArg(argv, 'z', 1),
    retWindow: Math.round(numberArg(argv, 'ret-window', 5)),
    recent: Math.round(numberArg(argv, 'recent', 10)),
  };
}

/** Load bars from a local JSON (array or {rows:[...]}) or CSV file. */
function loadBarsFromFile(file: string): VVBar[] {
  const text = fs.readFileSync(file, 'utf8');
  let raw: unknown;
  if (file.toLowerCase().endsWith('.csv')) {
    raw = parseCsv(text).rows;
  } else {
    const parsed = JSON.parse(text) as unknown;
    raw = Array.isArray(parsed) ? parsed : (parsed as { rows?: unknown }).rows;
  }
  if (!Array.isArray(raw)) throw new Error('Input file must contain an array of daily bars');
  return raw as VVBar[];
}

/**
 * Deterministic synthetic bars for an offline smoke test.
 * Regimes are chosen so all four quadrants appear: a normal baseline, a volume-driven
 * rally (amplitude grows faster than volume), a high-turnover churn (volume grows,
 * amplitude stalls), a locked-float push, and an illiquid stall.
 */
function makeDemoBars(): VVBar[] {
  let seed = 20231214;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const regimes = [
    { name: 'normal', amp: 1, vol: 1, drift: 0.0002, pos: 0.50 },
    { name: 'rally', amp: 2.8, vol: 1.6, drift: 0.0025, pos: 0.72 },
    { name: 'normal', amp: 1, vol: 1, drift: -0.0002, pos: 0.50 },
    { name: 'churn', amp: 0.6, vol: 2.2, drift: 0.0001, pos: 0.48 },
    { name: 'locked', amp: 1.9, vol: 0.55, drift: 0.0015, pos: 0.68 },
    { name: 'stall', amp: 0.5, vol: 0.6, drift: -0.0006, pos: 0.34 },
    { name: 'rally', amp: 2.5, vol: 1.5, drift: 0.0020, pos: 0.70 },
    { name: 'locked', amp: 1.8, vol: 0.5, drift: 0.0012, pos: 0.66 },
  ];
  const bars: VVBar[] = [];
  const cursor = new Date(Date.UTC(2023, 0, 2));
  let close = 18;
  for (const regime of regimes) {
    for (let k = 0; k < 60; k += 1) {
      let day = cursor.getUTCDay();
      while (day === 0 || day === 6) {
        cursor.setUTCDate(cursor.getUTCDate() + 1);
        day = cursor.getUTCDay();
      }
      const date = cursor.toISOString().slice(0, 10);
      cursor.setUTCDate(cursor.getUTCDate() + 1);

      const ret = regime.drift + (rand() - 0.5) * 0.014;
      close = Math.max(2, close * (1 + ret));
      const noise = 0.75 + rand() * 0.5;
      const range = close * 0.024 * regime.amp * noise;
      const pos = Math.min(0.95, Math.max(0.05, regime.pos + (rand() - 0.5) * 0.22));
      const low = close - range * pos;
      const high = close + range * (1 - pos);
      const open = low + range * (0.3 + rand() * 0.4);
      const volume = Math.round(90000 * regime.vol * (0.7 + rand() * 0.6));
      bars.push({ date, open, high, low, close, volume, amount: volume * close * 100, turnoverRate: null });
    }
  }
  return bars;
}

async function main(): Promise<void> {
  const args = readArgs(process.argv.slice(2));
  console.log('=== Value–Volume momentum ===');

  let bars: VVBar[];
  let source: string;
  if (args.demo) {
    bars = makeDemoBars();
    source = 'demo:synthetic-regimes';
    console.log(`      source      ${source} (${bars.length} bars, deterministic)`);
  } else if (args.file) {
    bars = loadBarsFromFile(args.file);
    source = `file:${args.file}`;
    console.log(`      source      ${source} (${bars.length} raw bars)`);
  } else {
    const payload = await queryEquityDaily(args.query, { fqt: args.fqt, refresh: args.refresh });
    bars = payload.rows;
    source = `${payload.code}:${payload.name}:fqt${args.fqt}`;
    console.log(`      source      ${source} · ${payload.provider} · ${payload.source}`);
  }

  const options: Partial<VVParams> = {
    window: args.window,
    minPeriods: args.minPeriods,
    zThreshold: args.z,
    retWindow: args.retWindow,
  };
  const analysis = buildVVAnalysis(bars, source, options);
  printSummary(analysis, args.recent);

  const files = await exportVVAnalysis(analysis);
  files.forEach((file) => console.log(`      wrote       ${file}`));
}

main().catch((err: unknown) => {
  console.error(`[vv] failed: ${err instanceof Error ? err.stack : String(err)}`);
  process.exitCode = 1;
});
