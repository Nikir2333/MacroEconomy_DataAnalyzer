'use strict';

// Validate the BTC on-chain address-distribution output.
// Checks: payload shape, source provenance, band structure, published-total
// consistency, cumulative monotonicity, and threshold figures tracing back to
// published bands. No network; reads the JSON payload and the Excel workbook.

const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const JSON_FILE = path.join(ROOT, 'output', 'Crypto', 'btc_distribution.json');
const XLSX_FILE = path.join(ROOT, 'output', 'Crypto', 'btc_distribution.xlsx');

const fail = (message) => {
  console.error('FAIL:', message);
  process.exit(1);
};

async function main() {
  if (!fs.existsSync(JSON_FILE)) fail('missing btc_distribution.json');
  if (!fs.existsSync(XLSX_FILE)) fail('missing btc_distribution.xlsx');
  const payload = JSON.parse(fs.readFileSync(JSON_FILE, 'utf8'));

  if (!payload.sourceUrl || !payload.sourceUrl.includes('bitcoin.rich')) fail('source provenance missing');
  if (!payload.latest) fail('no latest snapshot');
  const latest = payload.latest;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(latest.sourceDate)) fail('sourceDate not ISO');
  if (!Array.isArray(latest.bands) || latest.bands.length < 5) fail('too few bands');

  let pctSum = 0;
  let addrSum = 0;
  for (const band of latest.bands) {
    if (typeof band.label !== 'string' || !/\d/.test(band.label)) fail('bad band label');
    if (!Number.isFinite(band.minBtc) || band.minBtc < 0) fail('bad minBtc');
    if (!Number.isFinite(band.addresses) || band.addresses < 0) fail('bad addresses');
    if (!Number.isFinite(band.btc) || band.btc < 0) fail('bad btc');
    if (!Number.isFinite(band.supplyPct) || band.supplyPct < 0 || band.supplyPct > 100) fail('bad supplyPct');
    pctSum += band.supplyPct;
    addrSum += band.addresses;
  }
  if (pctSum < 98 || pctSum > 101) fail(`band supply shares out of range: ${pctSum}`);
  if (addrSum !== latest.totalFundedAddresses) {
    fail(`band address sum ${addrSum} != published total ${latest.totalFundedAddresses}`);
  }

  if (!Array.isArray(payload.cumulative) || payload.cumulative.length !== latest.bands.length) {
    fail('cumulative row count mismatch');
  }
  for (let i = 1; i < payload.cumulative.length; i += 1) {
    if (payload.cumulative[i].cumulativePct < payload.cumulative[i - 1].cumulativePct) {
      fail('cumulative share not monotonic');
    }
    if (payload.cumulative[i].addresses < payload.cumulative[i - 1].addresses) {
      fail('cumulative addresses not monotonic');
    }
  }

  if (!Array.isArray(payload.thresholds) || payload.thresholds.length === 0) fail('no thresholds');
  for (const row of payload.thresholds) {
    if (![50, 60, 80, 90].includes(row.targetPct)) fail(`unexpected target ${row.targetPct}`);
    if (!Number.isFinite(row.addresses) || row.addresses <= 0) fail('bad threshold addresses');
    if (!(row.cumulativePct >= row.targetPct)) fail('threshold share below target');
    // Must match a published cumulative band boundary exactly (no fitting).
    const match = payload.cumulative.find(
      (c) => c.minBtc === row.minBtc && c.addresses === row.addresses && c.cumulativePct === row.cumulativePct,
    );
    if (!match) fail(`threshold ${row.targetPct}% does not trace to a published band`);
  }

  // Address-count time series (Coin Metrics) — real weekly points, no fitting.
  if (!Array.isArray(payload.addressTrend) || payload.addressTrend.length < 2) {
    fail('addressTrend missing or too short');
  }
  if (!payload.addressTrendSource || !payload.addressTrendSource.includes('Coin Metrics') ||
      !payload.addressTrendSource.includes('Bitview')) {
    fail('addressTrend source provenance missing');
  }
  for (let i = 0; i < payload.addressTrend.length; i += 1) {
    const row = payload.addressTrend[i];
    if (!/^\d{4}-W\d{2}$/.test(row.week)) fail('bad addressTrend week');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) fail('bad addressTrend date');
    if (!Number.isFinite(row.fundedAddresses) || row.fundedAddresses <= 0) fail('bad fundedAddresses');
    if (!Number.isFinite(row.circulatingBtc) || row.circulatingBtc <= 0) fail('bad circulatingBtc');
    if (row.medianBtc !== null) {
      if (!Number.isFinite(row.medianBtc) || row.medianBtc <= 0) fail('bad medianBtc');
      if (typeof row.medianBand !== 'string' || !row.medianBand) fail('bad medianBand');
    }
    if (i > 0 && row.date <= payload.addressTrend[i - 1].date) fail('addressTrend not strictly increasing');
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(XLSX_FILE);
  const required = ['bands', 'cumulative', 'thresholds', 'history', 'address_trend', 'legend'];
  for (const name of required) {
    if (!wb.getWorksheet(name)) fail(`missing sheet ${name}`);
  }
  const bandSheet = wb.getWorksheet('bands');
  if (bandSheet.rowCount !== latest.bands.length + 1) fail('bands sheet row count mismatch');
  const trendSheet = wb.getWorksheet('address_trend');
  if (trendSheet.rowCount !== payload.addressTrend.length + 1) fail('address_trend sheet row count mismatch');

  const trend = payload.addressTrend;
  console.log(`btc_distribution OK: ${latest.bands.length} bands, source as of ${latest.sourceDate}`);
  console.log(`  supply share sum ${pctSum.toFixed(2)}%, ${addrSum.toLocaleString('en-US')} funded addresses`);
  console.log(`  thresholds: ${payload.thresholds.map((t) => `${t.targetPct}%=${t.addresses.toLocaleString('en-US')}`).join('  ')}`);
  const lastMedian = trend.filter((r) => r.medianBtc !== null).pop();
  console.log(`  addressTrend: ${trend.length} weeks (${trend[0].date} → ${trend[trend.length - 1].date})` +
    `${payload.addressTrendCached ? ' [cached]' : ''}` +
    (lastMedian ? `, grouped median ${lastMedian.medianBtc} BTC (${lastMedian.medianBand})` : ''));
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
