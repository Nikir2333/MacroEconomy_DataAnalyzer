'use strict';

// Export dividend thermometer inputs into one multi-sheet workbook.
// Column order is fixed and English-only, matching the other project workbooks.

import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { DIVIDEND_OUTPUT_FILE } from '../config';
import { DividendRow } from './types';

const COLUMNS = [
  'date', 'index_code', 'dividend_yield2', 'dividend_yield1', 'pe2',
  'pe_ttm', 'estimated_yield', 'bond_yield_10y', 'close', 'amount',
  'benchmark_amount', 'benchmark_close', 'qvix',
] as const;

function values(row: DividendRow): Array<string | number | null> {
  return [
    row.date,
    row.indexCode,
    row.dividendYield2,
    row.dividendYield1,
    row.pe2,
    row.peTtm,
    row.estimatedYield,
    row.bondYield10y,
    row.close,
    row.amount,
    row.benchmarkAmount,
    row.benchmarkClose,
    row.qvix,
  ];
}

function addSheet(wb: ExcelJS.Workbook, name: string, rows: DividendRow[]): void {
  const ws = wb.addWorksheet(name);
  ws.addRow([...COLUMNS]);
  for (const row of rows) ws.addRow(values(row));
  const header = ws.getRow(1);
  header.font = { bold: true };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
  header.height = 20;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: 'A1', to: { row: 1, column: COLUMNS.length } };
}

/**
 * Build the workbook with an All sheet plus focused views. The focused sheets
 * are convenient when checking one input, e.g. dividend_yield near the cutoff.
 */
export async function exportDividendExcel(rows: DividendRow[]): Promise<string> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DataAnalyzer';
  wb.created = new Date();

  addSheet(wb, 'All', rows);
  addSheet(wb, 'dividend_yield', rows.filter((r) => r.dividendYield2 !== null));
  addSheet(wb, 'bond_yield', rows.filter((r) => r.bondYield10y !== null));
  addSheet(wb, 'index_daily', rows.filter((r) => r.close !== null || r.amount !== null));
  addSheet(wb, 'qvix', rows.filter((r) => r.qvix !== null));

  fs.mkdirSync(path.dirname(DIVIDEND_OUTPUT_FILE), { recursive: true });
  await wb.xlsx.writeFile(DIVIDEND_OUTPUT_FILE);
  return DIVIDEND_OUTPUT_FILE;
}
