'use strict';

// CFTC weekly positioning data collector - Node.js entry point.
//   node dist/index.js              full run: fetch + parse + merge + export
//   node dist/index.js --fetch-only download the annual archives only
//   node dist/index.js --export-only rebuild workbooks from the local store
//   node dist/index.js --refresh    force a network refresh before parsing
//
// Writes two report families side by side:
//   Disaggregated COT (Commodity) / TFF (Forex), plus the retained Legacy COT
//   (*_legacy.xlsx / *_legacy.json) for every category including Crypto.

import { fetchAll } from './src/fetch';
import { parseAll } from './src/parse';
import { loadStore, mergeStore, toSortedRecords } from './src/store';
import {
  exportLegacy,
  loadLegacyStore,
  mergeLegacyStore,
  parseLegacy,
  toLegacySortedRecords,
} from './src/legacy';
import { exportExcel } from './src/export';
import { Category } from './src/types';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const fetchOnly = args.includes('--fetch-only');
  const exportOnly = args.includes('--export-only');
  const forceRefresh = args.includes('--refresh');

  console.log('=== CFTC weekly positioning update ===');

  if (!exportOnly) {
    console.log('[1/4] Fetching source archives...');
    const files = await fetchAll(forceRefresh);
    for (const file of files) {
      console.log(`      ${file.file}  ${(file.bytes / 1024).toFixed(0)} KB  (${file.source})`);
    }
  }

  if (fetchOnly) {
    console.log('Done (fetch only).');
    return;
  }

  let headers: Partial<Record<Category, string[]>>;
  let records;
  let legacyHeader: string[];
  let legacyRecords;

  if (exportOnly) {
    console.log('[2/4] Reading local stores...');
    const store = loadStore();
    const legacyStore = loadLegacyStore();
    headers = store.headers;
    records = toSortedRecords(store);
    legacyHeader = legacyStore.header;
    legacyRecords = toLegacySortedRecords(legacyStore);
    if (!Object.keys(headers).length || records.length === 0) {
      throw new Error('local store is empty; run a full update first');
    }
  } else {
    console.log('[2/4] Parsing Disaggregated, TFF and Legacy COT archives...');
    const parsed = parseAll();
    const legacy = parseLegacy();
    headers = parsed.headers;
    legacyHeader = legacy.header;
    console.log(
      `      active: scanned ${parsed.scanned} rows, matched ${parsed.records.length} ` +
      `(after ${parsed.cutoff})`,
    );
    console.log(
      `      legacy: scanned ${legacy.scanned} rows, matched ${legacy.records.length} ` +
      `(after ${legacy.cutoff})`,
    );

    console.log('[3/4] Merging into local stores...');
    const { added, updated, pruned } = mergeStore(parsed);
    const legacyStats = mergeLegacyStore(legacy);
    console.log(`      active: added ${added}, revised ${updated}, pruned ${pruned}`);
    console.log(
      `      legacy: added ${legacyStats.added}, revised ${legacyStats.updated}, ` +
      `pruned ${legacyStats.pruned}`,
    );
    records = toSortedRecords(loadStore());
    legacyRecords = toLegacySortedRecords(loadLegacyStore());
  }

  console.log('[4/4] Exporting category workbooks and JSON payloads...');
  const outputs = await exportExcel(headers, records);
  outputs.push(...(await exportLegacy(legacyHeader, legacyRecords)));
  for (const file of outputs) console.log(`      ${file}`);
  const columnTotal = Object.values(headers).reduce((sum, h) => sum + (h?.length ?? 0) + 2, 0);
  console.log(
    `      active ${records.length} rows (${columnTotal} columns across category schemas); ` +
    `legacy ${legacyRecords.length} rows (${legacyHeader.length + 2} columns)`,
  );
  console.log('Done.');
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('Error:', message);
  process.exitCode = 1;
});
