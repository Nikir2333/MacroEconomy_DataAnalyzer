'use strict';

import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import {
  RAW_DIR, LEGACY_FILES, WINDOW_DAYS, DATE_COL, NAME_COL, NAME_TO_ASSET,
} from '../config';
import { parse } from './csv';
import { ParseResult, PositionRecord } from './types';

/** Date string (UTC) N days before today. */
function daysAgo(days: number): Date {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date;
}

/** Read both archives, keep only tracked contracts inside the rolling window. */
export function parseAll(): ParseResult {
  const cutoff = daysAgo(WINDOW_DAYS).toISOString().slice(0, 10);
  const byKey = new Map<string, PositionRecord>();
  let header: string[] | null = null;
  let scanned = 0;

  for (const file of LEGACY_FILES) {
    const full = path.join(RAW_DIR, file);
    if (!fs.existsSync(full)) throw new Error(`missing archive: ${full}`);

    const zip = new AdmZip(full);
    const entry = zip.getEntries().find((candidate) => /\.(txt|csv)$/i.test(candidate.entryName));
    if (!entry) throw new Error(`no text data inside ${file}`);

    const parsed = parse(zip.readAsText(entry, 'utf8'));
    if (!header) header = parsed.header;
    scanned += parsed.rows.length;

    for (const row of parsed.rows) {
      const contract = row[NAME_COL];
      const asset = NAME_TO_ASSET[contract];
      if (!asset) continue;

      const date = (row[DATE_COL] || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      if (date < cutoff) continue;

      // Later files (the current year) win when the same week appears twice.
      byKey.set(`${asset}|${date}`, { asset, date, data: row });
    }
  }

  if (!header) throw new Error('no header parsed from CFTC archives');

  const records = Array.from(byKey.values()).sort((a, b) => {
    if (a.asset !== b.asset) return a.asset.localeCompare(b.asset);
    return b.date.localeCompare(a.date); // most recent first
  });

  return { header, records, cutoff, scanned };
}
