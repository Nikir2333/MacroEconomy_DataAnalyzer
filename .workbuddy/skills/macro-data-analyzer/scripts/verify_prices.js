'use strict';

// Deterministic validator for the separate weekly OHLC workbooks.
// Run from the repository root:
//   node .workbuddy/skills/macro-data-analyzer/scripts/verify_prices.js

const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const EXPECTED = {
  Commodity: ['copper', 'gold', 'silver', 'wti'],
  Forex: ['audusd', 'eurusd', 'gbpusd', 'nzdusd', 'usd', 'usdcad', 'usdjpy'],
  Stock: [],
  Crypto: [],
};

const BASE = {
  Commodity: 'commodity_prices',
  Forex: 'forex_prices',
  Stock: 'stock_prices',
  Crypto: 'crypto_prices',
};

const failures = [];

function check(condition, message) {
  if (condition) console.log(`  PASS  ${message}`);
  else {
    console.log(`  FAIL  ${message}`);
    failures.push(message);
  }
}

function isFriday(value) {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 5;
}

function descending(dates) {
  for (let i = 1; i < dates.length; i += 1) {
    if (dates[i] >= dates[i - 1]) return false;
  }
  return true;
}

async function verifyCategory(category) {
  const folder = path.join(process.cwd(), 'output', category);
  const assets = EXPECTED[category];
  console.log(`\n[${category} prices]`);
  check(fs.existsSync(folder), 'output folder exists');
  if (!fs.existsSync(folder)) return;

  if (assets.length === 0) {
    check(!fs.existsSync(path.join(folder, `${BASE[category]}.xlsx`)), 'no placeholder price workbook');
    return;
  }

  const xlsx = path.join(folder, `${BASE[category]}.xlsx`);
  const json = path.join(folder, `${BASE[category]}.json`);
  check(fs.existsSync(xlsx), 'price workbook exists');
  check(fs.existsSync(json), 'price JSON exists');
  if (!fs.existsSync(xlsx) || !fs.existsSync(json)) return;

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(xlsx);
  const sheetNames = wb.worksheets.map((ws) => ws.name);
  check(sheetNames.includes('All'), 'workbook contains All sheet');
  for (const asset of assets) check(sheetNames.includes(asset), `workbook contains sheet ${asset}`);

  const header = ['asset', 'date', 'open', 'high', 'low', 'close'];
  let totalRows = 0;
  for (const asset of assets) {
    const ws = wb.getWorksheet(asset);
    if (!ws) continue;
    totalRows += ws.rowCount - 1;

    const actualHeader = [];
    for (let c = 1; c <= 6; c += 1) {
      actualHeader.push(String(ws.getRow(1).getCell(c).value || ''));
    }
    check(actualHeader.join(',') === header.join(','), `${asset} header is asset/date/open/high/low/close`);
    check(ws.rowCount >= 250, `${asset} has at least 250 weekly bars (${ws.rowCount - 1})`);

    const dates = [];
    let numeric = true;
    let coherent = true;
    let assetMatches = true;
    for (let r = 2; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const values = [1, 2, 3, 4, 5, 6].map((c) => row.getCell(c).value);
      if (String(values[0]) !== asset) assetMatches = false;
      dates.push(String(values[1]));
      const [open, high, low, close] = [3, 4, 5, 6].map((c) => Number(row.getCell(c).value));
      if (![open, high, low, close].every(Number.isFinite)) numeric = false;
      if (!(high >= Math.max(open, close) && low <= Math.min(open, close))) coherent = false;
    }
    check(assetMatches, `${asset} rows carry the correct asset key`);
    check(numeric, `${asset} OHLC cells are numeric`);
    check(coherent, `${asset} high/low bracket open and close`);
    check(descending(dates), `${asset} rows sorted by date descending`);
    check(dates.every(isFriday), `${asset} every bar ends on a Friday`);
    check(new Set(dates).size === dates.length, `${asset} has no duplicate weeks`);
  }

  const all = wb.getWorksheet('All');
  check(Boolean(all), 'All worksheet readable');
  if (all) check(all.rowCount - 1 === totalRows, 'All row count equals sum of asset sheets');

  const payload = JSON.parse(fs.readFileSync(json, 'utf8'));
  check(payload.category === category, 'JSON category matches folder');
  check(payload.columns.join(',') === header.join(','), 'JSON columns match workbook');
  check(payload.rows.length === totalRows, 'JSON row count matches workbook');
  check(
    payload.assets.slice().sort().join(',') === assets.slice().sort().join(','),
    'JSON asset list matches expectation',
  );
  const sample = payload.rows[0];
  check(
    sample && [sample.open, sample.high, sample.low, sample.close].every((v) => typeof v === 'number'),
    'JSON OHLC values are numbers',
  );
}

async function main() {
  console.log('Verifying generated weekly OHLC output...');
  for (const category of Object.keys(EXPECTED)) await verifyCategory(category);

  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log('\nAll price checks passed.');
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
