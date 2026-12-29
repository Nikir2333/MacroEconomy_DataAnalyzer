'use strict';

// Retained Legacy COT pipeline. Runs beside the Disaggregated / TFF collector
// and writes separate *_legacy.xlsx / *_legacy.json outputs so the frontend can
// offer both report families on every asset page without mixing their columns.

import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import ExcelJS from 'exceljs';
import {
  RAW_DIR,
  DATA_DIR,
  OUTPUT_DIR,
  CATEGORIES,
  CATEGORY_FILES,
  CATEGORY_JSON_FILES,
  LEGACY_FILES,
  DATE_COL,
  NAME_COL,
  NAME_TO_ASSET,
  BTC_CONTRACT_NAMES,
  ASSET_META,
  BTC_ASSET_META,
  WINDOW_DAYS,
} from '../config';
import { parse } from './csv';
import { Category, CategoryPayload, PositionRecord } from './types';

const STORE_FILE = path.join(DATA_DIR, 'legacy-positions-store.json');
const HEADERS = ['asset', 'date'];
const SOURCE_REPORT = 'CFTC Legacy COT (futures only, retained)';
const ALL_ASSET_META = { ...ASSET_META, ...BTC_ASSET_META };
const LEGACY_NAME_TO_ASSET = { ...NAME_TO_ASSET, ...BTC_CONTRACT_NAMES };

export interface LegacyParseResult {
  header: string[];
  records: PositionRecord[];
  cutoff: string;
  scanned: number;
}

interface LegacyStore {
  header: string[];
  records: Record<string, Record<string, string>>;
}

/** Date string (UTC) N days before today. */
function daysAgo(days: number): Date {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date;
}

/** CFTC stores every field as text; promote plain numeric fields to real numbers. */
function cellValue(value: unknown): string | number {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number') return value;
  const text = String(value).trim();
  if (/^-?\d+$/.test(text) || /^-?\d+\.\d+$/.test(text)) return Number(text);
  return text;
}

function rowValues(rec: PositionRecord, header: string[]): Array<string | number> {
  return [rec.asset, rec.date, ...header.map((name) => cellValue(rec.data[name] ?? ''))];
}

function styleHeader(ws: ExcelJS.Worksheet): void {
  const row = ws.getRow(1);
  row.font = { bold: true };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDE4D3' } };
  row.alignment = { vertical: 'middle' };
  row.height = 20;
}

/** Read the retained Legacy COT annual archives inside the rolling window. */
export function parseLegacy(): LegacyParseResult {
  const cutoff = daysAgo(WINDOW_DAYS).toISOString().slice(0, 10);
  const byKey = new Map<string, PositionRecord>();
  let header: string[] = [];
  let scanned = 0;

  for (const file of LEGACY_FILES) {
    const full = path.join(RAW_DIR, file);
    if (!fs.existsSync(full)) throw new Error(`missing archive: ${full}`);

    const zip = new AdmZip(full);
    const entry = zip.getEntries().find((candidate) => /\.(txt|csv)$/i.test(candidate.entryName));
    if (!entry) throw new Error(`no text data inside ${file}`);

    const parsed = parse(zip.readAsText(entry, 'utf8'));
    if (!header.length) header = parsed.header;
    scanned += parsed.rows.length;

    for (const row of parsed.rows) {
      const asset = LEGACY_NAME_TO_ASSET[row[NAME_COL]];
      if (!asset) continue;

      const date = (row[DATE_COL] || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < cutoff) continue;

      // Later files (the current year) win when the same week appears twice.
      byKey.set(`${asset}|${date}`, { asset, date, data: row });
    }
  }

  if (!header.length) throw new Error('no header parsed from Legacy COT archives');
  const records = Array.from(byKey.values()).sort((a, b) => {
    if (a.asset !== b.asset) return a.asset.localeCompare(b.asset);
    return b.date.localeCompare(a.date);
  });

  return { header, records, cutoff, scanned };
}

export function loadLegacyStore(): LegacyStore {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_FILE)) return { header: [], records: {} };
  try {
    const obj = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as LegacyStore;
    return { header: obj.header || [], records: obj.records || {} };
  } catch {
    return { header: [], records: {} };
  }
}

export function mergeLegacyStore(parsed: LegacyParseResult): {
  added: number;
  updated: number;
  pruned: number;
} {
  const store = loadLegacyStore();
  store.header = parsed.header;

  let added = 0;
  let updated = 0;
  for (const rec of parsed.records) {
    const key = `${rec.asset}|${rec.date}`;
    if (store.records[key]) updated += 1;
    else added += 1;
    store.records[key] = rec.data;
  }

  const validKeys = new Set(parsed.records.map((rec) => `${rec.asset}|${rec.date}`));
  let pruned = 0;
  for (const key of Object.keys(store.records)) {
    if (!validKeys.has(key)) {
      delete store.records[key];
      pruned += 1;
    }
  }

  fs.writeFileSync(STORE_FILE, JSON.stringify(store));
  return { added, updated, pruned };
}

export function toLegacySortedRecords(store: LegacyStore): PositionRecord[] {
  return Object.keys(store.records)
    .map((key) => {
      const [asset, date] = key.split('|');
      return { asset, date, data: store.records[key] };
    })
    .sort((a, b) => {
      if (a.asset !== b.asset) return a.asset.localeCompare(b.asset);
      return b.date.localeCompare(a.date);
    });
}

/**
 * Write one Legacy workbook and JSON payload per category (Commodity, Forex,
 * Crypto) with a `_legacy` suffix. Columns are the original 129 Legacy headers
 * plus asset/date; they never overwrite the Disaggregated / TFF outputs.
 */
export async function exportLegacy(
  header: string[],
  records: PositionRecord[],
): Promise<string[]> {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const written: string[] = [];
  const columns = [...HEADERS, ...header];

  for (const category of CATEGORIES) {
    const folder = path.join(OUTPUT_DIR, category);
    fs.mkdirSync(folder, { recursive: true });

    const inCategory = records.filter(
      (rec) => ALL_ASSET_META[rec.asset]?.category === category,
    );
    if (inCategory.length === 0 || header.length === 0) continue;

    const wb = new ExcelJS.Workbook();
    wb.creator = 'DataAnalyzer';
    wb.created = new Date();

    const all = wb.addWorksheet('All', { views: [{ state: 'frozen', ySplit: 1 }] });
    all.addRow(columns);
    for (const rec of inCategory) all.addRow(rowValues(rec, header));
    styleHeader(all);

    const assets = Array.from(new Set(inCategory.map((rec) => rec.asset)));
    for (const asset of assets) {
      const sheetName = ALL_ASSET_META[asset]?.sheetName ?? asset;
      const ws = wb.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });
      ws.addRow(columns);
      for (const rec of inCategory) {
        if (rec.asset !== asset) continue;
        ws.addRow(rowValues(rec, header));
      }
      styleHeader(ws);
      ws.autoFilter = { from: 'A1', to: { row: 1, column: columns.length } };
    }

    const xlsxPath = path.join(
      folder,
      CATEGORY_FILES[category].replace(/\.xlsx$/, '_legacy.xlsx'),
    );
    await wb.xlsx.writeFile(xlsxPath);
    written.push(xlsxPath);

    const payload: CategoryPayload = {
      category,
      updatedAt: new Date().toISOString(),
      sourceReport: SOURCE_REPORT,
      columns,
      assets,
      rows: inCategory.map((rec) => {
        const values: Record<string, string | number> = { asset: rec.asset, date: rec.date };
        for (const name of header) values[name] = cellValue(rec.data[name] ?? '');
        return { asset: rec.asset, date: rec.date, values };
      }),
    };
    const jsonPath = path.join(
      folder,
      CATEGORY_JSON_FILES[category].replace(/\.json$/, '_legacy.json'),
    );
    fs.writeFileSync(jsonPath, JSON.stringify(payload));
    written.push(jsonPath);
  }

  return written;
}

export { STORE_FILE as LEGACY_STORE_FILE, SOURCE_REPORT as LEGACY_SOURCE_REPORT };
