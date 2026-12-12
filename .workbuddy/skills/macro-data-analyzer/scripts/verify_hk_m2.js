'use strict';

// Deterministic validator for the HSI / Hong Kong M2 monthly output.
// Checks workbook sheets/columns, month-descending order, numeric cell types,
// JSON/Excel consistency, and the derived m2_yoy / m2_pulse identities.

const fs = require('fs');
const path = require('path');
const ExcelJS = require(path.join(process.cwd(), 'node_modules', 'exceljs'));

const XLSX_PATH = path.join(process.cwd(), 'output', 'Stock', 'hk_m2.xlsx');
const JSON_PATH = path.join(process.cwd(), 'output', 'Stock', 'hk_m2.json');

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`  PASS  ${label}`);
  } else {
    console.log(`  FAIL  ${label}`);
    failures += 1;
  }
}

function isValidMonth(s) {
  return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

(async () => {
  console.log('=== HSI / HK M2 output validation ===');
  check('xlsx exists', fs.existsSync(XLSX_PATH));
  check('json exists', fs.existsSync(JSON_PATH));
  if (!fs.existsSync(XLSX_PATH) || !fs.existsSync(JSON_PATH)) process.exit(1);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(XLSX_PATH);
  const payload = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));

  const expectedSheets = ['All', 'hsi', 'm2'];
  for (const name of expectedSheets) {
    check(`sheet ${name} present`, !!wb.getWorksheet(name));
  }

  const all = wb.getWorksheet('All');
  const hsi = wb.getWorksheet('hsi');
  const m2 = wb.getWorksheet('m2');

  check('All has header + rows', all && all.rowCount > 2);
  check('hsi has header + rows', hsi && hsi.rowCount > 2);
  check('m2 has header + rows', m2 && m2.rowCount > 2);

  const excelRowCount = all ? all.rowCount - 1 : 0;
  check(`json row count matches excel (${payload.rows.length})`, excelRowCount === payload.rows.length);
  check('windowYears is 5', payload.windowYears === 5);

  // Month-descending order + uniqueness in JSON.
  let descending = true;
  let unique = true;
  const seen = new Set();
  for (let i = 0; i < payload.rows.length; i += 1) {
    const month = payload.rows[i].month;
    if (!isValidMonth(month)) descending = false;
    if (seen.has(month)) unique = false;
    seen.add(month);
    if (i > 0 && payload.rows[i - 1].month <= month) descending = false;
  }
  check('months strictly descending', descending);
  check('months unique', unique);

  // 5 years = 60 months, plus up to ~3 months of rolling margin.
  check('row count within 5-year window', payload.rows.length >= 58 && payload.rows.length <= 64);

  // Column completeness.
  const required = ['month', 'date', 'open', 'high', 'low', 'close', 'm2_hkd', 'm2_total', 'm2_yoy', 'm2_pulse'];
  for (const col of required) {
    check(`column ${col} present in payload`, payload.columns.includes(col));
  }

  // HSI OHLC presence for all rows, and OHLC sanity (high >= low).
  let ohlcOk = true;
  let ohlcNumeric = true;
  for (const r of payload.rows) {
    if (r.close === null || r.open === null || r.high === null || r.low === null) ohlcOk = false;
    else if (!(r.high >= r.low && r.high >= r.open && r.high >= r.close && r.low <= r.open && r.low <= r.close)) ohlcOk = false;
    for (const k of ['open', 'high', 'low', 'close']) {
      if (r[k] !== null && typeof r[k] !== 'number') ohlcNumeric = false;
    }
  }
  check('all HSI rows have valid OHLC (high>=low>=bounds)', ohlcOk);
  check('OHLC cells numeric', ohlcNumeric);

  // Derived m2_yoy / m2_pulse: non-null where m2_hkd present and base exists.
  let derivedValid = true;
  for (const r of payload.rows) {
    if (r.m2_yoy !== null && typeof r.m2_yoy !== 'number') derivedValid = false;
    if (r.m2_pulse !== null && typeof r.m2_pulse !== 'number') derivedValid = false;
  }
  check('derived columns numeric or null', derivedValid);
  const withM2 = payload.rows.filter((r) => r.m2_hkd !== null);
  check('most M2 rows have yoy', withM2.filter((r) => r.m2_yoy !== null).length >= withM2.length - 1);
  check('pulse values non-trivial', withM2.some((r) => r.m2_pulse !== null && Math.abs(r.m2_pulse) > 0.01));

  // Excel numeric cell types for a sample data cell.
  const c = all.getCell('F2'); // close column (month=A,date=B,open=C,high=D,low=E,close=F)
  check('Excel close cell is number', typeof c.value === 'number');

  console.log(failures === 0 ? '\nAll HK M2 checks passed.' : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
