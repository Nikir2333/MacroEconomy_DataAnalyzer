'use strict';

// Weekly BTC on-chain address-distribution observation — CLI entry point.
//
//   npm run btc:distribution            fetch published snapshot for this week, rebuild outputs
//   npm run btc:distribution -- --refresh   force a fresh fetch this week
//   npm run btc:distribution:export      rebuild from stored snapshots only (no network)

import {
  fetchDistributionSnapshot,
  loadSnapshots,
} from './src/btc-distribution-fetch';
import {
  buildCumulative,
  buildThresholds,
} from './src/btc-distribution-store';
import {
  fetchAddressSeries,
  loadCachedSeries,
  buildWeeklyTrend,
} from './src/btc-address-trend-fetch';
import {
  fetchBalanceBands,
  loadCachedBands,
  deriveDailyMedian,
} from './src/btc-median-fetch';
import { exportBtcDistribution } from './src/btc-distribution-export';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const exportOnly = args.includes('--export-only');
  const force = args.includes('--refresh');
  console.log('=== BTC on-chain address distribution observation ===');

  if (!exportOnly) {
    console.log('[1/4] Fetching published distribution snapshot...');
    const snapshot = await fetchDistributionSnapshot(force);
    console.log(`      week ${snapshot.week}, source as of ${snapshot.sourceDate || 'unknown'}`);
    console.log(`      ${snapshot.bands.length} bands, ${snapshot.totalFundedAddresses.toLocaleString('en-US')} funded addresses`);
  }

  const snapshots = loadSnapshots();
  if (snapshots.length === 0) {
    throw new Error('no stored distribution snapshot; run without --export-only first');
  }
  const latest = snapshots[0];
  console.log('[2/4] Deriving cumulative top-address bands and thresholds...');
  const cumulative = buildCumulative(latest);
  const thresholds = buildThresholds(cumulative);
  for (const row of thresholds) {
    console.log(
      `      top ${row.addresses.toLocaleString('en-US')} addresses (>= ${row.minBtc} BTC) hold ${row.cumulativePct}% (target ${row.targetPct}%)`,
    );
  }

  console.log('[3/4] Fetching address series and published balance bands...');
  let addressTrend: ReturnType<typeof buildWeeklyTrend> = [];
  let addressTrendCached = false;
  let medianCached = false;
  let medianPoints: ReturnType<typeof deriveDailyMedian> = [];
  if (exportOnly) {
    // Offline rebuild: read only the cached raw responses, never touch network.
    const cached = loadCachedSeries();
    const cachedBands = loadCachedBands();
    if (cached) {
      addressTrendCached = true;
    } else {
      console.warn('      no cached address series available; address_trend will be empty');
    }
    if (cachedBands) {
      medianPoints = deriveDailyMedian(cachedBands);
      medianCached = true;
    } else {
      console.warn('      no cached balance bands available; median will be empty');
    }
    if (cached) addressTrend = buildWeeklyTrend(cached, medianPoints);
  } else {
    try {
      const series = await fetchAddressSeries();
      addressTrendCached = series.cached;
      try {
        const bands = await fetchBalanceBands();
        medianCached = bands.cached;
        medianPoints = deriveDailyMedian(bands.cache);
      } catch (err) {
        console.warn(`      balance bands unavailable: ${err instanceof Error ? err.message : String(err)}`);
      }
      addressTrend = buildWeeklyTrend(series.rows, medianPoints);
    } catch (err) {
      console.warn(`      address series unavailable: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  console.log(
    `      ${addressTrend.length} weekly points` +
      (addressTrend.length ? ` (${addressTrend[0].date} → ${addressTrend[addressTrend.length - 1].date})` : '') +
      (addressTrendCached ? ' [coin metrics cached]' : '') +
      (medianCached ? ' [bands cached]' : ''),
  );
  const withMedian = addressTrend.filter((r) => r.medianBtc !== null);
  if (withMedian.length) {
    const last = withMedian[withMedian.length - 1];
    console.log(
      `      grouped median ${last.medianBtc} BTC (${last.medianBand}) at ${last.date}`,
    );
  }

  console.log('[4/4] Exporting workbook and JSON...');
  const outputs = await exportBtcDistribution(
    snapshots, cumulative, thresholds, addressTrend, addressTrendCached,
  );
  for (const file of outputs) console.log(`      ${file}`);
  console.log('Done.');
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('Error:', message);
  process.exitCode = 1;
});
