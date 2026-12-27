'use strict';

import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import {
  RAW_DIR,
  DISAGG_FILES,
  TFF_FILES,
  WINDOW_DAYS,
  CFTC_REPORT_DATE_COL,
  CFTC_REPORT_NAME_COL,
  DISAGG_NAME_TO_ASSET,
  TFF_NAME_TO_ASSET,
} from '../config';
import { parse } from './csv';
import { Category, ParseResult, PositionRecord } from './types';

/** Date string (UTC) N days before today. */
function daysAgo(days: number): Date {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date;
}

interface FamilySpec {
  category: Category;
  files: string[];
  nameToAsset: Record<string, string>;
}

const FAMILIES: FamilySpec[] = [
  { category: 'Commodity', files: DISAGG_FILES, nameToAsset: DISAGG_NAME_TO_ASSET },
  { category: 'Forex', files: TFF_FILES, nameToAsset: TFF_NAME_TO_ASSET },
];

/** Read both report families, keep only tracked contracts inside the rolling window. */
export function parseAll(): ParseResult {
  const cutoff = daysAgo(WINDOW_DAYS).toISOString().slice(0, 10);
  const byKey = new Map<string, PositionRecord>();
  const headers: Partial<Record<Category, string[]>> = {};
  let scanned = 0;

  for (const family of FAMILIES) {
    let header: string[] | null = null;

    for (const file of family.files) {
      const full = path.join(RAW_DIR, file);
      if (!fs.existsSync(full)) throw new Error(`missing archive: ${full}`);

      const zip = new AdmZip(full);
      const entry = zip.getEntries().find((candidate) => /\.(txt|csv)$/i.test(candidate.entryName));
      if (!entry) throw new Error(`no text data inside ${file}`);

      const parsed = parse(zip.readAsText(entry, 'utf8'));
      if (!header) header = parsed.header;
      scanned += parsed.rows.length;

      for (const row of parsed.rows) {
        const asset = family.nameToAsset[row[CFTC_REPORT_NAME_COL]];
        if (!asset) continue;

        const date = (row[CFTC_REPORT_DATE_COL] || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        if (date < cutoff) continue;

        // Later files (the current year) win when the same week appears twice.
        byKey.set(`${asset}|${date}`, { asset, date, data: row });
      }
    }

    if (!header) throw new Error(`no header parsed from ${family.category} archives`);
    headers[family.category] = header;
  }

  const records = Array.from(byKey.values()).sort((a, b) => {
    if (a.asset !== b.asset) return a.asset.localeCompare(b.asset);
    return b.date.localeCompare(a.date); // most recent first
  });

  return { headers, records, cutoff, scanned };
}
