'use strict';

// Weekly BTC positioning observation — CLI entry point.
//
//   npm run btc                   fetch archives + exchange snapshots, rebuild outputs
//   npm run btc -- --refresh      force exchange snapshot refresh
//   npm run btc:export            rebuild from local store only (no network)

import { fetchAll } from './src/fetch';
import {
  fetchBtcCftcRows,
  fetchExchangeSnapshot,
  loadLatestSnapshot,
} from './src/btc-positioning-fetch';
import { mergeBtcStore, buildBtcRows, loadSnapshots, loadBtcStore } from './src/btc-positioning-store';
import { exportBtcPositioning } from './src/btc-positioning-export';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const exportOnly = args.includes('--export-only');
  const force = args.includes('--refresh');
  console.log('=== BTC weekly positioning observation ===');

  if (!exportOnly) {
    console.log('[1/4] Checking CFTC archives (cached unless missing)...');
    const files = await fetchAll(false);
    for (const file of files) {
      console.log(`      ${file.file}  ${(file.bytes / 1024).toFixed(0)} KB  (${file.source})`);
    }

    console.log('[2/4] Capturing exchange snapshots (best effort)...');
    const snapshot = await fetchExchangeSnapshot(force);
    const ok = snapshot.sources.filter((s) => s.ok).map((s) => s.id);
    const failed = snapshot.sources.filter((s) => !s.ok).map((s) => s.id);
    console.log(`      week ${snapshot.week}: ok=[${ok.join(', ')}] unavailable=[${failed.join(', ')}]`);
  }

  console.log(`${exportOnly ? '[1/3]' : '[3/4]'} Parsing BTC contracts and merging store...`);
  if (!exportOnly) {
    const fetched = fetchBtcCftcRows();
    const { added, revised, pruned } = mergeBtcStore(fetched);
    console.log(`      ${fetched.length} rows scanned, added ${added}, revised ${revised}, pruned ${pruned}`);
  }
  const store = loadBtcStore();

  // Offline rebuild still needs a snapshot; reuse the last captured one.
  const snapshots = loadSnapshots();
  if (snapshots.length === 0 && exportOnly) {
    const fallback = loadLatestSnapshot();
    if (fallback) snapshots.push(fallback);
  }

  const rows = buildBtcRows(store, snapshots);
  console.log(`${exportOnly ? '[2/3]' : '[4/4]'} Exporting workbook and JSON...`);
  const outputs = await exportBtcPositioning(rows, snapshots);
  for (const file of outputs) console.log(`      ${file}`);
  console.log(`      ${rows.length} rows x ${Object.keys(rows[0] ?? {}).length} columns`);
  console.log('Done.');
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('Error:', message);
  process.exitCode = 1;
});
