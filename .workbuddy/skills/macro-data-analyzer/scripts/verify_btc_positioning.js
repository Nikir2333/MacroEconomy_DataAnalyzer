'use strict';

// Deterministic validator for the weekly BTC positioning output.
// Checks workbook sheets/columns, date-descending order, numeric cell types,
// JSON/Excel consistency, derived long/short identities and snapshot honesty.

const fs = require('fs');
const path = require('path');
const ExcelJS = require(path.join(process.cwd(), 'node_modules', 'exceljs'));

const XLSX_PATH = path.join(process.cwd(), 'output', 'Crypto', 'btc_positioning.xlsx');
const JSON_PATH = path.join(process.cwd(), 'output', 'Crypto', 'btc_positioning.json');

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`  PASS  ${label}`);
  } else {
    console.log(`  FAIL  ${label}`);
    failures += 1;
  }
}

const near = (a, b) => Math.abs(a - b) < 0.02;

(async () => {
  console.log('=== BTC weekly positioning validation ===');
  check('xlsx exists', fs.existsSync(XLSX_PATH));
  check('json exists', fs.existsSync(JSON_PATH));
  if (!fs.existsSync(XLSX_PATH) || !fs.existsSync(JSON_PATH)) process.exit(1);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(XLSX_PATH);
  const payload = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));

  check('All sheet present', !!wb.getWorksheet('All'));
  check('btc sheet present', !!wb.getWorksheet('btc'));
  check('btcmicro sheet present', !!wb.getWorksheet('btcmicro'));
  check('exchange sheet present', !!wb.getWorksheet('exchange'));
  check('legend sheet present', !!wb.getWorksheet('legend'));

  const all = wb.getWorksheet('All');
  const excelRowCount = all ? all.rowCount - 1 : 0;
  check(`json rows match excel (${payload.rows.length})`, excelRowCount === payload.rows.length);
  check('row count non-trivial', payload.rows.length > 20);
  check('windowDays is 5y', payload.windowDays === 5 * 365 + 30);

  const required = [
    'asset', 'date', 'oi',
    'dealerLong', 'dealerShort', 'assetMgrLong', 'assetMgrShort',
    'levMoneyLong', 'levMoneyShort', 'otherReptLong', 'otherReptShort',
    'concGross4Long', 'concNet4Long', 'dealerLongShortRatio', 'dealerNetPctOi',
    'exchangeCapturedAt', 'exchangeSource',
  ];
  check('source is TFF', String(payload.source).includes('TFF'));
  for (const col of required) {
    check(`column ${col} present`, payload.columns.includes(col));
  }

  // Date-descending per asset and unique keys.
  let descending = true;
  const seen = new Set();
  for (let i = 0; i < payload.rows.length; i += 1) {
    const r = payload.rows[i];
    const key = `${r.asset}|${r.date}`;
    if (seen.has(key)) descending = false;
    seen.add(key);
    if (i > 0 && payload.rows[i - 1].asset === r.asset && payload.rows[i - 1].date <= r.date) {
      descending = false;
    }
  }
  check('rows strictly date-descending per asset', descending);

  let assetsOk = true;
  for (const r of payload.rows) {
    if (!['btc', 'btcmicro'].includes(r.asset)) assetsOk = false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) assetsOk = false;
  }
  check('assets and dates valid', assetsOk);

  // Derived ratio identities where the inputs are present.
  let ratioOk = true;
  let netOk = true;
  let ratioCount = 0;
  const GROUPS = [
    ['dealerLong', 'dealerShort', 'dealerLongShortRatio', 'dealerNetPctOi'],
    ['assetMgrLong', 'assetMgrShort', 'assetMgrLongShortRatio', 'assetMgrNetPctOi'],
    ['levMoneyLong', 'levMoneyShort', 'levMoneyLongShortRatio', 'levMoneyNetPctOi'],
  ];
  for (const r of payload.rows) {
    for (const [longKey, shortKey, ratioKey, netKey] of GROUPS) {
      if (r[longKey] !== null && r[shortKey] && r[ratioKey] !== null) {
        ratioCount += 1;
        if (!near(r[ratioKey], r[longKey] / r[shortKey])) ratioOk = false;
      }
      if (r.oi && r[longKey] !== null && r[shortKey] !== null && r[netKey] !== null) {
        if (!near(r[netKey], ((r[longKey] - r[shortKey]) / r.oi) * 100)) netOk = false;
      }
    }
  }
  check('long/short ratios match inputs', ratioOk && ratioCount > 10);
  check('net % of OI matches inputs', netOk);

  let nonZero = true;
  for (const r of payload.rows) {
    for (const k of ['dealerLongShortRatio', 'assetMgrLongShortRatio', 'levMoneyLongShortRatio',
      'reportableLongShortRatio', 'dealerNetPctOi', 'assetMgrNetPctOi',
      'levMoneyNetPctOi', 'reportableNetPctOi']) {
      if (r[k] !== null && typeof r[k] !== 'number') nonZero = false;
      if (r[k] !== null && !Number.isFinite(r[k])) nonZero = false;
    }
  }
  check('derived fields numeric or null', nonZero);

  let concentrationOk = true;
  for (const r of payload.rows) {
    for (const k of ['concGross4Long', 'concGross4Short', 'concGross8Long', 'concGross8Short',
      'concNet4Long', 'concNet4Short', 'concNet8Long', 'concNet8Short']) {
      if (r[k] !== null && (typeof r[k] !== 'number' || r[k] < 0 || r[k] > 100)) concentrationOk = false;
    }
  }
  check('concentration fields are 0-100 percentages', concentrationOk);

  // Exchange snapshots: blocked sources must be honest ok:false with no values.
  check('snapshots array present', Array.isArray(payload.snapshots));
  let snapshotOk = true;
  for (const snapshot of payload.snapshots) {
    if (!/^\d{4}-W\d{2}$/.test(snapshot.week)) snapshotOk = false;
    for (const source of snapshot.sources) {
      if (!source.ok) {
        if (source.longUsers !== null || source.shortUsers !== null || source.userLongShortRatio !== null) {
          snapshotOk = false;
        }
      }
    }
  }
  check('snapshot weeks and ok:false honesty', snapshotOk);

  // Excel numeric cell type for the OI column (A=asset,B=date,C=oi).
  const c = all.getCell('C2');
  check('Excel oi cell is number', typeof c.value === 'number');

  console.log(failures === 0 ? '\nAll BTC positioning checks passed.' : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
