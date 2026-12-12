'use strict';

// Deterministic validator for the dividend thermometer input workbook.
// Run from the repository root:
//   node .workbuddy/skills/macro-data-analyzer/scripts/verify_dividend.js

const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const XLSX_PATH = path.join(process.cwd(), 'output', 'Stock', 'dividend_temperature.xlsx');
const STORE_PATH = path.join(process.cwd(), 'data', 'dividend-store.json');
const HEADER = [
  'date', 'index_code', 'dividend_yield2', 'dividend_yield1', 'pe2',
  'pe_ttm', 'estimated_yield', 'bond_yield_10y', 'close', 'amount',
  'benchmark_amount', 'benchmark_close', 'qvix',
];
const SHEETS = ['All', 'dividend_yield', 'bond_yield', 'index_daily', 'qvix'];

const failures = [];

function check(condition, message) {
  if (condition) console.log(`  PASS  ${message}`);
  else {
    console.log(`  FAIL  ${message}`);
    failures.push(message);
  }
}

function descending(dates) {
  for (let i = 1; i < dates.length; i += 1) {
    if (dates[i] >= dates[i - 1]) return false;
  }
  return true;
}

async function main() {
  console.log('Verifying dividend thermometer output...');
  check(fs.existsSync(XLSX_PATH), 'dividend workbook exists');
  check(fs.existsSync(STORE_PATH), 'dividend store exists');
  if (!fs.existsSync(XLSX_PATH)) {
    failures.push('workbook missing');
    console.error(`\n${failures.length} check(s) failed.`);
    process.exitCode = 1;
    return;
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(XLSX_PATH);
  const sheetNames = wb.worksheets.map((ws) => ws.name);
  for (const name of SHEETS) check(sheetNames.includes(name), `workbook contains sheet ${name}`);

  const all = wb.getWorksheet('All');
  check(Boolean(all), 'All worksheet readable');
  if (!all) {
    process.exitCode = 1;
    return;
  }

  const actualHeader = [];
  for (let c = 1; c <= HEADER.length; c += 1) {
    actualHeader.push(String(all.getRow(1).getCell(c).value || ''));
  }
  check(actualHeader.join(',') === HEADER.join(','), 'header matches the 11-column contract');
  check(all.rowCount > 1000, `All has a long daily history (${all.rowCount - 1} rows)`);

  const dates = [];
  let codeMatches = true;
  let numericWherePresent = true;
  const counts = Object.fromEntries(HEADER.map((h) => [h, 0]));
  for (let r = 2; r <= all.rowCount; r += 1) {
    const row = all.getRow(r);
    if (String(row.getCell(2).value) !== '000922') codeMatches = false;
    dates.push(String(row.getCell(1).value));
    for (let c = 3; c <= HEADER.length; c += 1) {
      const raw = row.getCell(c).value;
      if (raw === null || raw === undefined || raw === '') continue;
      counts[HEADER[c - 1]] += 1;
      if (!Number.isFinite(Number(raw))) numericWherePresent = false;
    }
  }
  check(codeMatches, 'every row carries the tracked index code 000922');
  check(descending(dates), 'rows sorted by date descending');
  check(new Set(dates).size === dates.length, 'no duplicate dates');
  check(numericWherePresent, 'all non-empty data cells are numeric');
  check(counts['bond_yield_10y'] >= dates.length - 5, `10Y bond yield covers most rows (${counts['bond_yield_10y']}/${dates.length})`);
  check(counts['dividend_yield2'] >= 10, `CSIndex dividend yield present (${counts.dividend_yield2} rows)`);
  check(counts['pe_ttm'] > 1000, `PE-TTM history present (${counts['pe_ttm']} rows)`);
  check(counts['estimated_yield'] > 1000, `back-filled yield present (${counts['estimated_yield']} rows)`);
  check(counts.close > 1000, `index close present on most rows (${counts.close})`);
  check(counts.qvix > 100, `QVIX history present (${counts.qvix} rows)`);

  if (fs.existsSync(STORE_PATH)) {
    const store = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    check(store && typeof store.rows === 'object', 'store has a rows map');
    check(typeof store.updatedAt === 'string' && store.updatedAt.length > 0, 'store has updatedAt timestamp');
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log('\nAll dividend checks passed.');
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
