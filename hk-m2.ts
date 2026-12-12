'use strict';

// Entry point for the HSI / Hong Kong M2 long-cycle pipeline.
//
//   node dist/hk-m2.js            fetch + merge + export
//   node dist/hk-m2.js --export   rebuild from the local store only
//
// All output lives in output/Stock/hk_m2.xlsx and hk_m2.json.

import { fetchHkM2 } from './src/hk-m2-fetch';
import { loadHkM2Store, mergeHkM2Store, buildHkM2Rows, exportCutoffMonth, trimHkM2Rows } from './src/hk-m2-store';
import { exportHkM2 } from './src/hk-m2-export';

async function main(): Promise<void> {
  const exportOnly = process.argv.includes('--export');

  if (exportOnly) {
    const store = loadHkM2Store();
    const rows = trimHkM2Rows(buildHkM2Rows(store), exportCutoffMonth());
    console.log(`[hk-m2] offline export: ${rows.length} months from local store`);
    const files = await exportHkM2(rows);
    files.forEach((f) => console.log(`[hk-m2] wrote ${f}`));
    return;
  }

  const { rows: fetched, sources } = await fetchHkM2();
  console.log(`[hk-m2] fetched ${fetched.length} months from ${sources.length} source pages`);
  const { added, revised, pruned } = mergeHkM2Store(fetched);
  console.log(`[hk-m2] store: +${added} added, ${revised} revised, ${pruned} pruned`);

  const store = loadHkM2Store();
  const rows = trimHkM2Rows(buildHkM2Rows(store), exportCutoffMonth());
  console.log(`[hk-m2] export: ${rows.length} months, newest ${rows[0]?.month ?? '-'}, oldest ${rows[rows.length - 1]?.month ?? '-'}`);
  const files = await exportHkM2(rows);
  files.forEach((f) => console.log(`[hk-m2] wrote ${f}`));
}

main().catch((error) => {
  console.error(`[hk-m2] failed: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
