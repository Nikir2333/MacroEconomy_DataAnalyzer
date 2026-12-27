'use strict';

import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import {
  OUTPUT_DIR,
  CATEGORIES,
  CATEGORY_FILES,
  CATEGORY_JSON_FILES,
  ASSET_META,
} from '../config';
import { Category, CategoryPayload, PositionRecord } from './types';

const HEADERS = ['asset', 'date'];

/** CFTC stores every field as text; promote plain numeric fields to real numbers. */
function cellValue(value: unknown): string | number {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number') return value;
  const text = String(value).trim();
  if (/^-?\d+$/.test(text) || /^-?\d+\.\d+$/.test(text)) return Number(text);
  return text;
}

/** Build a typed row, with the two organising keys in front of the raw columns. */
function rowValues(rec: PositionRecord, header: string[]): Array<string | number> {
  return [
    rec.asset,
    rec.date,
    ...header.map((name) => cellValue(rec.data[name] ?? '')),
  ];
}

/** Apply a consistent header style to a worksheet. */
function styleHeader(ws: ExcelJS.Worksheet): void {
  const row = ws.getRow(1);
  row.font = { bold: true };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
  row.alignment = { vertical: 'middle' };
  row.height = 20;
}

const SOURCE_REPORTS: Partial<Record<Category, string>> = {
  Commodity: 'CFTC Disaggregated COT (futures only)',
  Forex: 'CFTC Traders in Financial Futures (TFF, futures only)',
};

/**
 * Create one workbook per category folder plus a JSON payload for the frontend.
 * Each category keeps all original columns of its own report family verbatim;
 * only 'asset' and 'date' are added. Rows are ordered with the latest first.
 */
export async function exportExcel(
  headers: Partial<Record<Category, string[]>>,
  records: PositionRecord[],
): Promise<string[]> {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const written: string[] = [];

  for (const category of CATEGORIES) {
    const folder = path.join(OUTPUT_DIR, category);
    fs.mkdirSync(folder, { recursive: true });

    const header = headers[category] ?? [];
    const columns = [...HEADERS, ...header];
    const inCategory = records.filter(
      (rec) => ASSET_META[rec.asset]?.category === category,
    );

    // Keep placeholder folders (Stock / Crypto) present even before data exists.
    if (inCategory.length === 0 || header.length === 0) {
      const keeper = path.join(folder, '.gitkeep');
      if (!fs.existsSync(keeper)) fs.writeFileSync(keeper, '');
      continue;
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = 'DataAnalyzer';
    wb.created = new Date();

    // Sheet 1: every asset in this category combined.
    const all = wb.addWorksheet('All', { views: [{ state: 'frozen', ySplit: 1 }] });
    all.addRow(columns);
    for (const rec of inCategory) all.addRow(rowValues(rec, header));
    styleHeader(all);

    // One additional sheet per asset, using English sheet names only.
    const assets = Array.from(new Set(inCategory.map((rec) => rec.asset)));
    for (const asset of assets) {
      const sheetName = ASSET_META[asset]?.sheetName ?? asset;
      const ws = wb.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });
      ws.addRow(columns);
      for (const rec of inCategory) {
        if (rec.asset !== asset) continue;
        ws.addRow(rowValues(rec, header));
      }
      styleHeader(ws);
      ws.autoFilter = { from: 'A1', to: { row: 1, column: columns.length } };
    }

    const xlsxPath = path.join(folder, CATEGORY_FILES[category as Category]);
    await wb.xlsx.writeFile(xlsxPath);
    written.push(xlsxPath);

    // Static JSON file: the React frontend can fetch it directly, no API needed.
    const payload: CategoryPayload = {
      category,
      updatedAt: new Date().toISOString(),
      sourceReport: SOURCE_REPORTS[category],
      columns,
      assets,
      rows: inCategory.map((rec) => {
        const values: Record<string, string | number> = { asset: rec.asset, date: rec.date };
        for (const name of header) values[name] = cellValue(rec.data[name] ?? '');
        return { asset: rec.asset, date: rec.date, values };
      }),
    };
    const jsonPath = path.join(folder, CATEGORY_JSON_FILES[category as Category]);
    fs.writeFileSync(jsonPath, JSON.stringify(payload));
    written.push(jsonPath);
  }

  return written;
}
