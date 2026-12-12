'use strict';

// Dividend thermometer input collector entry point.
//   node dist/dividend.js              fetch + merge + export
//   node dist/dividend.js --export-only rebuild the workbook from the local store
//
// Designed for a once-a-weekend run: each fetcher pulls all currently
// available history in one shot and the store accumulates across runs.

import { addDays, isoDate } from './src/price-time';
import {
  DIVIDEND_INDEX_CODE,
  DIVIDEND_BENCHMARK_CODE,
  DIVIDEND_WINDOW_DAYS,
} from './config';
import {
  fetchDividendYield,
  fetchBondYield,
  fetchIndexDaily,
  fetchQvix,
  fetchPeHistory,
} from './src/dividend-fetch';
import {
  loadDividendStore,
  mergeDividendRows,
  pruneDividendRows,
  saveDividendStore,
  toSortedDividendRows,
  backfillDividendYield,
} from './src/dividend-store';
import { exportDividendExcel } from './src/dividend-export';
import { exportDividendPayload } from './src/dividend-frontend-export';
import { DividendStore } from './src/types';

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const exportOnly = args.includes('--export-only');
  // Daily inputs are complete once the session closes. For a weekend run this
  // is the just-finished Friday; running on a weekday evening also includes
  // that day. Providers that publish late simply contribute fewer recent rows.
  const asOf = isoDate(new Date());
  const cutoff = addDays(asOf, -DIVIDEND_WINDOW_DAYS);

  console.log('=== Dividend thermometer inputs ===');
  console.log(`[1/4] As of: ${asOf}; cutoff: ${cutoff}`);

  const store: DividendStore = loadDividendStore();
  const failures: string[] = [];

  if (!exportOnly) {
    console.log('[2/4] Fetching four sources...');

    // Bond curve: one request per calendar year in the rolling window.
    const thisYear = new Date().getUTCFullYear();
    const years: string[] = [];
    for (let offset = 5; offset >= 0; offset -= 1) years.push(String(thisYear - offset));

    const jobs: Array<{ name: string; run: () => Promise<void> }> = [
      {
        name: 'dividend yield (CSIndex)',
        run: async () => {
          const out = await fetchDividendYield();
          const m = mergeDividendRows(store, out.updates);
          console.log(`      dividend  ${out.updates.size} rows  +${m.added}/~${m.updated}  ${out.source}`);
        },
      },
      {
        name: 'bond yield (ChinaBond)',
        run: async () => {
          const out = await fetchBondYield(years);
          const m = mergeDividendRows(store, out.updates);
          console.log(`      bond      ${out.updates.size} rows  +${m.added}/~${m.updated}  ${out.source}`);
        },
      },
      {
        name: 'index daily (Eastmoney)',
        run: async () => {
          const tracked = await fetchIndexDaily(
            DIVIDEND_INDEX_CODE, `1.${DIVIDEND_INDEX_CODE}`, cutoff, 'amount', 'close',
          );
          const m1 = mergeDividendRows(store, tracked.updates);
          console.log(`      index     ${tracked.updates.size} rows  +${m1.added}/~${m1.updated}  ${tracked.source}`);
          const bench = await fetchIndexDaily(
            DIVIDEND_BENCHMARK_CODE, `1.${DIVIDEND_BENCHMARK_CODE}`, cutoff,
            'benchmarkAmount', 'benchmarkClose',
          );
          const m2 = mergeDividendRows(store, bench.updates);
          console.log(`      benchmark ${bench.updates.size} rows  +${m2.added}/~${m2.updated}  ${bench.source}`);
        },
      },
      {
        name: 'PE history (CSIndex perf)',
        run: async () => {
          const out = await fetchPeHistory(cutoff);
          const m = mergeDividendRows(store, out.updates);
          console.log(`      pe-ttm    ${out.updates.size} rows  +${m.added}/~${m.updated}  ${out.source}`);
        },
      },
      {
        name: 'QVIX (option forum)',
        run: async () => {
          const out = await fetchQvix();
          const m = mergeDividendRows(store, out.updates);
          console.log(`      qvix      ${out.updates.size} rows  +${m.added}/~${m.updated}  ${out.source}`);
        },
      },
    ];

    for (const job of jobs) {
      try {
        await job.run();
      } catch (err) {
        failures.push(`${job.name}: ${errorMessage(err)}`);
        console.log(`      ${job.name.padEnd(26)} FAILED (cached rows kept)`);
      }
    }

    const pruned = pruneDividendRows(store, cutoff);
    console.log(`      pruned ${pruned} rows older than cutoff`);
    const backfill = backfillDividendYield(store);
    console.log(
      `      backfilled ${backfill.filled} yields from payout ${backfill.payout.toFixed(4)}`,
    );
    saveDividendStore(store);
  } else {
    console.log('[2/4] Reading local store only...');
  }

  const rows = toSortedDividendRows(store).filter((r) => r.date >= cutoff && r.date <= asOf);
  if (rows.length === 0) {
    throw new Error('no dividend rows available; run without --export-only');
  }

  console.log('[3/4] Exporting workbook and browser payload...');
  const output = await exportDividendExcel(rows);
  console.log(`      ${output}`);
  console.log(`      ${rows.length} daily rows`);
  const payload = exportDividendPayload(rows);
  console.log(`      ${payload}`);

  if (failures.length > 0) {
    console.log(`\n${failures.length} source(s) failed or used cache:`);
    for (const failure of failures) console.log(`      ${failure}`);
  }
  console.log('Done.');
}

main().catch((err: unknown) => {
  console.error('Error:', errorMessage(err));
  process.exitCode = 1;
});
