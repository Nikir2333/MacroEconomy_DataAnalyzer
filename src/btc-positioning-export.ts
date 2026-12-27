'use strict';

// Export the weekly BTC positioning observation into one workbook under
// Crypto/ plus a static JSON payload for the frontend. Sheets are grouped by
// contract, with an "All" view, an exchange snapshot history and a legend.

import fs from 'fs';
import ExcelJS from 'exceljs';
import {
  BTC_XLSX_FILE,
  BTC_JSON_FILE,
  BTC_OUTPUT_DIR,
  BTC_WINDOW_DAYS,
  BTC_EXCHANGE_SOURCES,
} from '../config';
import { BtcExchangeSnapshot, BtcPositionRow } from './types';

const COLUMNS = [
  'asset', 'date',
  'oi', 'oiChange',
  'dealerLong', 'dealerShort', 'dealerSpreading',
  'assetMgrLong', 'assetMgrShort', 'assetMgrSpreading',
  'levMoneyLong', 'levMoneyShort', 'levMoneySpreading',
  'otherReptLong', 'otherReptShort', 'otherReptSpreading',
  'reportableLong', 'reportableShort',
  'nonreportableLong', 'nonreportableShort',
  'tradersTotal',
  'concGross4Long', 'concGross4Short', 'concGross8Long', 'concGross8Short',
  'concNet4Long', 'concNet4Short', 'concNet8Long', 'concNet8Short',
  'dealerLongShortRatio', 'assetMgrLongShortRatio', 'levMoneyLongShortRatio',
  'reportableLongShortRatio',
  'dealerNetPctOi', 'assetMgrNetPctOi', 'levMoneyNetPctOi', 'reportableNetPctOi',
  'exchangeCapturedAt', 'exchangeSource',
  'exchangeLongUsers', 'exchangeShortUsers', 'exchangeUserLongShortRatio',
  'exchangePositionSize', 'exchangeFundingRate',
] as const;

interface BtcPayload {
  title: string;
  updatedAt: string;
  windowDays: number;
  source: string;
  note: string;
  columns: string[];
  assets: string[];
  rows: BtcPositionRow[];
  snapshots: BtcExchangeSnapshot[];
  exchangeSources: Array<{ id: string; label: string; url: string }>;
}

function addSheet(
  wb: ExcelJS.Workbook,
  name: string,
  columns: readonly string[],
  rows: BtcPositionRow[],
): void {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow([...columns]);
  for (const row of rows) {
    ws.addRow(columns.map((col) => (row as unknown as Record<string, unknown>)[col] ?? null));
  }
  const header = ws.getRow(1);
  header.font = { bold: true };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
  header.height = 20;
  ws.autoFilter = { from: 'A1', to: { row: 1, column: columns.length } };
}

function addSnapshotsSheet(wb: ExcelJS.Workbook, snapshots: BtcExchangeSnapshot[]): void {
  const columns = [
    'week', 'capturedAt', 'sourceId', 'sourceLabel', 'ok', 'error',
    'longUsers', 'shortUsers', 'userLongShortRatio', 'positionSize', 'fundingRate',
  ];
  const ws = wb.addWorksheet('exchange', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow(columns);
  for (const snapshot of snapshots) {
    for (const source of snapshot.sources) {
      ws.addRow([
        snapshot.week, snapshot.capturedAt, source.id, source.label, source.ok, source.error ?? null,
        source.longUsers, source.shortUsers, source.userLongShortRatio,
        source.positionSize, source.fundingRate,
      ]);
    }
  }
  const header = ws.getRow(1);
  header.font = { bold: true };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
  ws.autoFilter = { from: 'A1', to: { row: 1, column: columns.length } };
}

function addLegendSheet(wb: ExcelJS.Workbook): void {
  const ws = wb.addWorksheet('legend');
  ws.addRow(['field', 'meaning']);
  const entries: Array<[string, string]> = [
    ['date', 'CFTC report date, ISO yyyy-mm-dd'],
    ['oi / oiChange', 'Open interest and its weekly change, all reportable categories'],
    ['dealer*', 'TFF Dealer / Intermediary long, short and spreading positions'],
    ['assetMgr*', 'TFF Asset Manager / Institutional long, short and spreading positions'],
    ['levMoney*', 'TFF Leveraged Funds long, short and spreading positions'],
    ['otherRept*', 'TFF Other Reportables long, short and spreading positions'],
    ['reportable* / nonreportable*', 'Total reportable and nonreportable long/short positions'],
    ['concGross4/8*', 'Top 4 / 8 traders concentration, gross long/short, % of OI'],
    ['concNet4/8*', 'Top 4 / 8 traders concentration, net long/short, % of OI'],
    ['dealerLongShortRatio', 'Dealer long / short; null when short is zero'],
    ['assetMgrLongShortRatio', 'Asset Manager long / short; null when short is zero'],
    ['levMoneyLongShortRatio', 'Leveraged Funds long / short; null when short is zero'],
    ['reportableLongShortRatio', 'Total reportable long / short; null when short is zero'],
    ['dealerNetPctOi', '(Dealer long - short) / open interest x 100, cross-zero safe'],
    ['assetMgrNetPctOi', '(Asset Manager long - short) / open interest x 100, cross-zero safe'],
    ['levMoneyNetPctOi', '(Leveraged Funds long - short) / open interest x 100, cross-zero safe'],
    ['reportableNetPctOi', '(Reportable long - short) / open interest x 100, cross-zero safe'],
    ['exchange*', 'Weekly auxiliary snapshot; ratio meaning depends on exchangeSource'],
    ['exchangeUserLongShortRatio', 'Gate.io long_users/short_users; Binance/OKX report position ratio'],
    ['exchangePositionSize', 'Gate.io open position size (contracts), not CFTC OI'],
    ['note', 'Descriptive observation only; CFTC is official weekly, exchanges are auxiliary'],
  ];
  for (const [field, meaning] of entries) ws.addRow([field, meaning]);
  const header = ws.getRow(1);
  header.font = { bold: true };
}

export async function exportBtcPositioning(
  rows: BtcPositionRow[],
  snapshots: BtcExchangeSnapshot[],
): Promise<string[]> {
  fs.mkdirSync(BTC_OUTPUT_DIR, { recursive: true });

  const wb = new ExcelJS.Workbook();
  wb.creator = 'DataAnalyzer';
  wb.created = new Date();
  addSheet(wb, 'All', COLUMNS, rows);
  const assets = [...new Set(rows.map((r) => r.asset))].sort();
  for (const asset of assets) {
    addSheet(wb, asset, COLUMNS, rows.filter((r) => r.asset === asset));
  }
  addSnapshotsSheet(wb, snapshots);
  addLegendSheet(wb);
  await wb.xlsx.writeFile(BTC_XLSX_FILE);

  const payload: BtcPayload = {
    title: 'BTC weekly positioning: TFF trader categories and concentration',
    updatedAt: new Date().toISOString(),
    windowDays: BTC_WINDOW_DAYS,
    source: 'CFTC Traders in Financial Futures (TFF, CME Bitcoin futures), weekly; exchange snapshots auxiliary',
    note:
      'CFTC TFF classifies reportable traders by firm type (Dealer / Asset Manager / Leveraged Funds / ' +
      'Other Reportables); it is a reclassification, not an exact sum of Legacy Commercial / Non-commercial. ' +
      'Exchange snapshots are best-effort weekly captures whose ratio definition varies by source. ' +
      'Descriptive observation only, not a trading signal. Blocked sources are stored as ok:false and never filled with guesses.',
    columns: [...COLUMNS],
    assets,
    rows,
    snapshots,
    exchangeSources: BTC_EXCHANGE_SOURCES.map(({ id, label, url }) => ({ id, label, url })),
  };
  fs.writeFileSync(BTC_JSON_FILE, JSON.stringify(payload, null, 2) + '\n', 'utf8');

  return [BTC_XLSX_FILE, BTC_JSON_FILE];
}
