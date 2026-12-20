'use strict';

// Export the BTC on-chain address-distribution observation: one workbook under
// Crypto/ (bands, cumulative, thresholds, history, legend) and a static JSON
// payload for the frontend. Every figure is from the published source table.

import fs from 'fs';
import ExcelJS from 'exceljs';
import {
  BTC_DISTRIBUTION_URL,
  BTC_DISTRIBUTION_XLSX_FILE,
  BTC_DISTRIBUTION_JSON_FILE,
  BTC_OUTPUT_DIR,
} from '../config';
import {
  BtcAddressTrendPoint,
  BtcDistributionSnapshot,
  BtcDistributionThreshold,
} from './types';
import { BtcDistributionCumulative } from './btc-distribution-store';

interface BtcDistributionPayload {
  title: string;
  updatedAt: string;
  source: string;
  sourceUrl: string;
  note: string;
  latest: BtcDistributionSnapshot | null;
  cumulative: BtcDistributionCumulative[];
  thresholds: BtcDistributionThreshold[];
  snapshots: BtcDistributionSnapshot[];
  addressTrend: BtcAddressTrendPoint[];
  addressTrendSource: string;
  addressTrendCached: boolean;
}

function styleHeader(ws: ExcelJS.Worksheet): void {
  const header = ws.getRow(1);
  header.font = { bold: true };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
  header.height = 20;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

export async function exportBtcDistribution(
  snapshots: BtcDistributionSnapshot[],
  cumulative: BtcDistributionCumulative[],
  thresholds: BtcDistributionThreshold[],
  addressTrend: BtcAddressTrendPoint[],
  addressTrendCached: boolean,
): Promise<string[]> {
  fs.mkdirSync(BTC_OUTPUT_DIR, { recursive: true });
  const latest = snapshots.length ? snapshots[0] : null;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DataAnalyzer';
  wb.created = new Date();

  // Bands as published.
  const bandSheet = wb.addWorksheet('bands');
  bandSheet.addRow(['sourceDate', 'label', 'minBtc', 'maxBtc', 'addresses', 'btc', 'supplyPct']);
  if (latest) {
    for (const band of latest.bands) {
      bandSheet.addRow([
        latest.sourceDate, band.label, band.minBtc, band.maxBtc,
        band.addresses, band.btc, band.supplyPct,
      ]);
    }
  }
  styleHeader(bandSheet);
  bandSheet.autoFilter = { from: 'A1', to: { row: 1, column: 7 } };

  // Cumulative from the largest bands downward.
  const cumSheet = wb.addWorksheet('cumulative');
  cumSheet.addRow([
    'minBtc', 'bandLabel', 'addressesAtOrAbove', 'btcAtOrAbove', 'cumulativeSupplyPct',
  ]);
  for (const row of cumulative) {
    cumSheet.addRow([row.minBtc, row.label, row.addresses, row.btc, row.cumulativePct]);
  }
  styleHeader(cumSheet);
  cumSheet.autoFilter = { from: 'A1', to: { row: 1, column: 5 } };

  // Threshold summary (the headline "60% / 80%" answer).
  const thresholdSheet = wb.addWorksheet('thresholds');
  thresholdSheet.addRow([
    'targetPct', 'minBtc', 'addressesAtOrAbove', 'actualCumulativePct', 'onBandBoundary',
  ]);
  for (const row of thresholds) {
    thresholdSheet.addRow([
      row.targetPct, row.minBtc, row.addresses, row.cumulativePct, row.exact,
    ]);
  }
  styleHeader(thresholdSheet);

  // Snapshot history (one per ISO week).
  const historySheet = wb.addWorksheet('history');
  historySheet.addRow([
    'week', 'capturedAt', 'sourceDate', 'totalFundedAddresses', 'totalBtc', 'bandCount',
  ]);
  for (const snapshot of snapshots) {
    historySheet.addRow([
      snapshot.week, snapshot.capturedAt, snapshot.sourceDate,
      snapshot.totalFundedAddresses, snapshot.totalBtc, snapshot.bands.length,
    ]);
  }
  styleHeader(historySheet);

  // Funded-address / grouped-median weekly time series.
  const trendSheet = wb.addWorksheet('address_trend');
  trendSheet.addRow([
    'week', 'date', 'fundedAddresses', 'circulatingBtc', 'medianBtc', 'medianBand', 'addressChangePct',
  ]);
  for (const row of addressTrend) {
    trendSheet.addRow([
      row.week, row.date, row.fundedAddresses, row.circulatingBtc,
      row.medianBtc, row.medianBand, row.addressChangePct,
    ]);
  }
  styleHeader(trendSheet);
  trendSheet.autoFilter = { from: 'A1', to: { row: 1, column: 7 } };

  // Legend and caveats.
  const legendSheet = wb.addWorksheet('legend');
  legendSheet.addRow(['field', 'meaning']);
  const entries: Array<[string, string]> = [
    ['source', 'bitcoin.rich/rich-list, a free public page; distribution sourced from BitInfoCharts rich list'],
    ['sourceDate', 'Date the source states its figures are "as of" — NOT the fetch date'],
    ['capturedAt', 'When this collector fetched the published snapshot'],
    ['label', 'Balance band in BTC as published; bands are half-open [min, max)'],
    ['addresses', 'Funded addresses whose balance falls in the band, as published'],
    ['btc', 'BTC held by the band, as published'],
    ['supplyPct', 'Share of total BTC supply held by the band, as published'],
    ['cumulative', 'Running total from the largest band downward: addresses and BTC at or above minBtc'],
    ['thresholds', 'Smallest top group whose cumulative share reaches the target; address count is the band boundary'],
    ['exact', 'True only when the target is reached exactly on a published band boundary'],
    ['address_trend', 'Weekly last-observation resample: Coin Metrics Community daily AdrBalCnt / SplyCur + Bitview daily balance-band counts (both free, no key)'],
    ['fundedAddresses', 'Network-wide count of addresses with a non-zero balance — NOT top-holder concentration'],
    ['medianBtc', 'Grouped median from published balance bands: L + (N/2 - C_before)/f * (U - L); uniform within band; ESTIMATE, not a published exact median'],
    ['medianBand', 'Published balance band containing the 50th-percentile funded address'],
    ['addressChangePct', 'Week-over-week change in funded addresses; positive = address base expanding'],
    ['caveat', 'Addresses are not people: one exchange cold wallet can hold coins for millions of users'],
    ['caveat', 'Published snapshot, not a live chain scan; no interpolation or power-law fitting is used'],
    ['caveat', 'address_trend is a network-wide series from different sources; do not mix its scale with the rich-list bands'],
    ['caveat', 'No free source publishes an exact median-holding time series; medianBtc is an estimate from published band counts'],
    ['note', 'Descriptive observation only, not a trading signal'],
  ];
  for (const [field, meaning] of entries) legendSheet.addRow([field, meaning]);
  styleHeader(legendSheet);

  await wb.xlsx.writeFile(BTC_DISTRIBUTION_XLSX_FILE);

  const payload: BtcDistributionPayload = {
    title: 'BTC on-chain address distribution: top addresses vs supply share',
    updatedAt: new Date().toISOString(),
    source: 'bitcoin.rich/rich-list (free public page; distribution sourced from BitInfoCharts rich list)',
    sourceUrl: BTC_DISTRIBUTION_URL,
    note:
      'A published snapshot with an explicit "as of" date, not a live chain scan. ' +
      'Top-N figures are accumulated directly from published balance bands with no interpolation. ' +
      'Addresses are not people — exchange cold wallets and ETF custodians concentrate many users. ' +
      'Descriptive observation only, not a trading signal.',
    latest,
    cumulative,
    thresholds,
    snapshots,
    addressTrend,
    addressTrendSource: 'Coin Metrics Community API: AdrBalCnt + SplyCur (daily, weekly resample); Bitview keyless balance-band counts: grouped median estimate',
    addressTrendCached,
  };
  fs.writeFileSync(BTC_DISTRIBUTION_JSON_FILE, JSON.stringify(payload, null, 2) + '\n', 'utf8');

  return [BTC_DISTRIBUTION_XLSX_FILE, BTC_DISTRIBUTION_JSON_FILE];
}
