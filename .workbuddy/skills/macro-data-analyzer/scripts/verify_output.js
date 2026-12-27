'use strict';

// Deterministic validator for generated CFTC workbooks and JSON payloads.
// Run from the repository root:
//   node .workbuddy/skills/macro-data-analyzer/scripts/verify_output.js
//
// Update EXPECTED when assets are added or removed in config.ts.

const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const EXPECTED = {
  Commodity: ['copper', 'gold', 'silver', 'wti'],
  Forex: ['audusd', 'eurusd', 'gbpusd', 'nzdusd', 'usd', 'usdcad', 'usdjpy'],
  Stock: [],
  Crypto: [],
};

const FILE_NAMES = {
  Commodity: 'commodity',
  Forex: 'forex',
  Stock: 'stock',
  Crypto: 'crypto',
};

// Per-category CFTC futures-only report contract.
const SCHEMAS = {
  Commodity: {
    columns: 193, // 191 Disaggregated + asset + date
    sourceReport: 'CFTC Disaggregated COT (futures only)',
    oi: 'Open_Interest_All',
    keys: ['Prod_Merc_Positions_Long_All', 'Swap_Positions_Long_All',
      'Swap__Positions_Short_All', 'M_Money_Positions_Long_All', 'Other_Rept_Positions_Long_All'],
  },
  Forex: {
    columns: 89, // 87 TFF + asset + date
    sourceReport: 'CFTC Traders in Financial Futures (TFF, futures only)',
    oi: 'Open_Interest_All',
    keys: ['Dealer_Positions_Long_All', 'Asset_Mgr_Positions_Long_All',
      'Lev_Money_Positions_Long_All', 'Other_Rept_Positions_Long_All'],
  },
};

const failures = [];

function check(condition, message) {
  if (condition) {
    console.log(`  PASS  ${message}`);
  } else {
    console.log(`  FAIL  ${message}`);
    failures.push(message);
  }
}

function descending(dates) {
  for (let i = 1; i < dates.length; i += 1) {
    if (dates[i] > dates[i - 1]) return false;
  }
  return true;
}

async function verifyCategory(category) {
  const folder = path.join(process.cwd(), 'output', category);
  const assets = EXPECTED[category];
  console.log(`\n[${category}]`);
  check(fs.existsSync(folder), 'output folder exists');
  if (!fs.existsSync(folder)) return;

  if (assets.length === 0) {
    check(fs.existsSync(path.join(folder, '.gitkeep')), 'placeholder .gitkeep present');
    return;
  }

  const base = FILE_NAMES[category];
  const xlsx = path.join(folder, `${base}.xlsx`);
  const json = path.join(folder, `${base}.json`);
  check(fs.existsSync(xlsx), 'Excel workbook exists');
  check(fs.existsSync(json), 'JSON payload exists');
  if (!fs.existsSync(xlsx) || !fs.existsSync(json)) return;

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(xlsx);
  const sheetNames = wb.worksheets.map((ws) => ws.name);
  check(sheetNames.includes('All'), 'workbook contains an All sheet');
  for (const asset of assets) {
    check(sheetNames.includes(asset), `workbook contains sheet ${asset}`);
  }

  const schema = SCHEMAS[category];
  let totalRows = 0;
  for (const asset of assets) {
    const ws = wb.getWorksheet(asset);
    if (!ws) continue;
    totalRows += ws.rowCount - 1;

    const dates = [];
    for (let r = 2; r <= ws.rowCount; r += 1) {
      const cell = ws.getRow(r).getCell(2).value;
      dates.push(cell === null || cell === undefined ? '' : String(cell));
    }
    check(descending(dates), `${asset} rows sorted by date descending`);

    const header = [];
    for (let c = 1; c <= ws.columnCount; c += 1) {
      header.push(String(ws.getRow(1).getCell(c).value || ''));
    }
    const oiIndex = header.indexOf(schema.oi) + 1;
    check(oiIndex > 0, `${asset} has ${schema.oi}`);
    const oiCell = ws.getRow(2).getCell(oiIndex).value;
    check(typeof oiCell === 'number', `${asset} open interest stored as number`);
    for (const key of schema.keys) {
      check(header.includes(key), `${asset} has ${key}`);
    }
  }

  const all = wb.getWorksheet('All');
  check(Boolean(all), 'All worksheet readable');
  if (all) check(all.rowCount - 1 === totalRows, 'All sheet row count equals sum of asset sheets');
  check(all.columnCount === schema.columns, `workbook has ${schema.columns} columns`);

  const payload = JSON.parse(fs.readFileSync(json, 'utf8'));
  check(payload.category === category, 'JSON category matches folder');
  check(payload.sourceReport === schema.sourceReport, 'JSON sourceReport matches report family');
  check(payload.rows.length === totalRows, 'JSON row count matches workbook');
  check(
    payload.assets.slice().sort().join(',') === assets.slice().sort().join(','),
    'JSON asset list matches expectation',
  );
  const sample = payload.rows[0];
  check(
    sample && typeof sample.values[schema.oi] === 'number',
    'JSON open interest stored as number',
  );
}

async function main() {
  console.log('Verifying generated CFTC output...');
  for (const category of Object.keys(EXPECTED)) await verifyCategory(category);

  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log('\nAll checks passed.');
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
