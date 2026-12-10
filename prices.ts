'use strict';

// Weekly OHLC collector entry point.
//   node dist/prices.js              fetch + merge + export
//   node dist/prices.js --export-only rebuild workbooks from the local store

import { PRICE_ASSETS, PRICE_WINDOW_DAYS } from './config';
import { fetchWeeklyBars } from './src/price-fetch';
import { addDays, lastCompletedFriday } from './src/price-time';
import { loadPriceStore, mergePriceBars, savePriceStore, toSortedPriceBars } from './src/price-store';
import { exportPriceExcel } from './src/price-export';
import { PriceBar } from './src/types';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const exportOnly = args.includes('--export-only');
  const completeFriday = lastCompletedFriday();
  const cutoff = addDays(completeFriday, -PRICE_WINDOW_DAYS);

  console.log('=== Weekly OHLC update ===');
  console.log(`[1/3] Latest completed week: ${completeFriday}; cutoff: ${cutoff}`);

  const store = loadPriceStore();
  let successes = 0;
  const failures: string[] = [];

  if (!exportOnly) {
    for (const asset of PRICE_ASSETS) {
      try {
        const { bars, source } = await fetchWeeklyBars(asset, completeFriday);
        const { added, updated, pruned } = mergePriceBars(store, bars, cutoff);
        successes += 1;
        const latest = bars.reduce(
          (max, bar) => (bar.date > max ? bar.date : max),
          '',
        );
        console.log(
          `      ${asset.key.padEnd(7)} ${String(bars.length).padStart(3)} weeks  ` +
          `latest ${latest}  +${added}/~${updated}/-${pruned}  ${source}`,
        );
      } catch (err) {
        failures.push(`${asset.key}: ${err instanceof Error ? err.message : String(err)}`);
        console.log(`      ${asset.key.padEnd(7)} FAILED (cached rows kept)`);
      }
    }
    if (successes > 0) savePriceStore(store);
  } else {
    console.log('[2/3] Reading local store only...');
  }

  const bars: PriceBar[] = toSortedPriceBars(store).filter(
    (bar) => bar.date >= cutoff && bar.date <= completeFriday,
  );
  if (bars.length === 0) {
    throw new Error('no weekly bars available; run without --export-only');
  }

  console.log('[3/3] Exporting separate price workbooks...');
  const outputs = await exportPriceExcel(bars);
  for (const file of outputs) console.log(`      ${file}`);
  console.log(`      ${bars.length} bars across ${new Set(bars.map((b) => b.asset)).size} assets`);

  if (failures.length > 0) {
    console.log(`\n${failures.length} asset(s) used cached data or failed:`);
    for (const failure of failures) console.log(`      ${failure}`);
  }
  console.log('Done.');
}

main().catch((err: unknown) => {
  console.error('Error:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
