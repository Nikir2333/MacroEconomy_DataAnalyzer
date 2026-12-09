'use strict';

// CFTC weekly positioning data collector - Node.js entry point.
//   node dist/index.js              full run: fetch + parse + merge + export
//   node dist/index.js --fetch-only download the annual archives only
//   node dist/index.js --export-only rebuild workbooks from the local store
//   node dist/index.js --refresh    force a network refresh before parsing

import { fetchAll } from './src/fetch';
import { parseAll } from './src/parse';
import { loadStore, mergeStore, toSortedRecords } from './src/store';
import { exportExcel } from './src/export';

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

  let header: string[];
  let records;

  if (exportOnly) {
    console.log('[2/4] Reading local store...');
    const store = loadStore();
    header = store.header || [];
    records = toSortedRecords(store);
    if (!header.length || records.length === 0) {
      throw new Error('local store is empty; run a full update first');
    }
  } else {
    console.log('[2/4] Parsing and filtering target contracts...');
    const parsed = parseAll();
    header = parsed.header;
    console.log(
      `      scanned ${parsed.scanned} rows, matched ${parsed.records.length} ` +
      `(after ${parsed.cutoff})`,
    );

    console.log('[3/4] Merging into local store...');
    const { added, updated, pruned } = mergeStore(parsed);
    console.log(`      added ${added}, revised ${updated}, pruned ${pruned}`);
    records = toSortedRecords(loadStore());
  }

  console.log('[4/4] Exporting category workbooks...');
  const outputs = await exportExcel(header, records);
  for (const file of outputs) console.log(`      ${file}`);
  console.log(`      ${records.length} rows x ${header.length + 2} columns total`);
  console.log('Done.');
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('Error:', message);
  process.exitCode = 1;
});
