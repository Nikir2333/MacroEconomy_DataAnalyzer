'use strict';

// Export the HSI / HK M2 monthly view into one workbook under Stock/:
//   sheet "All"  - full joined view (date desc)
//   sheet "hsi"  - HSI monthly OHLC only
//   sheet "m2"   - HKMA money-supply originals + derived columns only
// A matching JSON payload is written beside it for a future frontend view.

import fs from 'fs';
import ExcelJS from 'exceljs';
import { HSI_M2_XLSX_FILE, HSI_M2_JSON_FILE, HSI_M2_OUTPUT_DIR, WINDOW_YEARS } from '../config';
import { HkM2Row } from './types';

const ALL_COLUMNS = [
  'month', 'date',
  'open', 'high', 'low', 'close',
  'm1_hkd', 'm1_fc', 'm1_total',
  'm2_hkd', 'm2_fc', 'm2_total',
  'm3_hkd', 'm3_fc', 'm3_total',
  'm2_yoy', 'm2_pulse',
] as const;
const HSI_COLUMNS = ['month', 'date', 'open', 'high', 'low', 'close'] as const;
const M2_COLUMNS = [
  'month', 'm1_hkd', 'm1_fc', 'm1_total',
  'm2_hkd', 'm2_fc', 'm2_total',
  'm3_hkd', 'm3_fc', 'm3_total',
  'm2_yoy', 'm2_pulse',
] as const;

interface HkM2Payload {
  title: string;
  updatedAt: string;
  windowYears: number;
  columns: string[];
  rows: HkM2Row[];
}

function addSheet(wb: ExcelJS.Workbook, name: string, columns: readonly string[], rows: HkM2Row[]): void {
  const ws = wb.addWorksheet(name);
  ws.addRow([...columns]);
  for (const row of rows) {
    ws.addRow(columns.map((col) => (row as unknown as Record<string, unknown>)[col] ?? null));
  }
  const header = ws.getRow(1);
  header.font = { bold: true };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
  header.height = 20;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: 'A1', to: { row: 1, column: columns.length } };
}

export async function exportHkM2(rows: HkM2Row[]): Promise<string[]> {
  fs.mkdirSync(HSI_M2_OUTPUT_DIR, { recursive: true });

  const wb = new ExcelJS.Workbook();
  wb.creator = 'DataAnalyzer';
  wb.created = new Date();
  addSheet(wb, 'All', ALL_COLUMNS, rows);
  addSheet(wb, 'hsi', HSI_COLUMNS, rows);
  addSheet(wb, 'm2', M2_COLUMNS, rows);
  await wb.xlsx.writeFile(HSI_M2_XLSX_FILE);

  const payload: HkM2Payload = {
    title: 'HSI vs Hong Kong M2 (monthly, long-cycle turning points)',
    updatedAt: new Date().toISOString(),
    windowYears: WINDOW_YEARS,
    columns: [...ALL_COLUMNS],
    rows,
  };
  fs.writeFileSync(HSI_M2_JSON_FILE, JSON.stringify(payload));

  return [HSI_M2_XLSX_FILE, HSI_M2_JSON_FILE];
}
