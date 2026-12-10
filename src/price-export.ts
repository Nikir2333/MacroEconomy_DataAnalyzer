'use strict';

// Export weekly OHLC bars into workbooks that are completely separate from
// the CFTC positioning workbooks. No positioning columns are touched.

import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import {
  OUTPUT_DIR,
  CATEGORIES,
  PRICE_CATEGORY_FILES,
  PRICE_CATEGORY_JSON_FILES,
  PRICE_ASSET_META,
} from '../config';
import { Category, PriceBar } from './types';

const COLUMNS = ['asset', 'date', 'open', 'high', 'low', 'close'] as const;

interface PricePayload {
  category: Category;
  updatedAt: string;
  columns: string[];
  assets: string[];
  rows: PriceBar[];
}

function addRows(ws: ExcelJS.Worksheet, bars: PriceBar[]): void {
  ws.addRow([...COLUMNS]);
  for (const bar of bars) {
    ws.addRow([bar.asset, bar.date, bar.open, bar.high, bar.low, bar.close]);
  }
  const header = ws.getRow(1);
  header.font = { bold: true };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
  header.height = 20;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: 'A1', to: { row: 1, column: COLUMNS.length } };
}

export async function exportPriceExcel(bars: PriceBar[]): Promise<string[]> {
  const written: string[] = [];

  for (const category of CATEGORIES) {
    const inCategory = bars.filter((bar) => PRICE_ASSET_META[bar.asset]?.category === category);
    const folder = path.join(OUTPUT_DIR, category);
    fs.mkdirSync(folder, { recursive: true });

    if (inCategory.length === 0) {
      const keeper = path.join(folder, '.gitkeep');
      if (!fs.existsSync(keeper)) fs.writeFileSync(keeper, '');
      continue;
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = 'DataAnalyzer';
    wb.created = new Date();

    addRows(wb.addWorksheet('All'), inCategory);

    const assets = Array.from(new Set(inCategory.map((bar) => bar.asset)));
    for (const asset of assets) {
      const sheetName = PRICE_ASSET_META[asset]?.sheetName ?? asset;
      addRows(
        wb.addWorksheet(sheetName),
        inCategory.filter((bar) => bar.asset === asset),
      );
    }

    const xlsxPath = path.join(folder, PRICE_CATEGORY_FILES[category]);
    await wb.xlsx.writeFile(xlsxPath);
    written.push(xlsxPath);

    const payload: PricePayload = {
      category,
      updatedAt: new Date().toISOString(),
      columns: [...COLUMNS],
      assets,
      rows: inCategory,
    };
    const jsonPath = path.join(folder, PRICE_CATEGORY_JSON_FILES[category]);
    fs.writeFileSync(jsonPath, JSON.stringify(payload));
    written.push(jsonPath);
  }

  return written;
}
