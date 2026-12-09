'use strict';

// Minimal RFC-4180 CSV parser that handles quoted fields, embedded commas,
// doubled quotes and CRLF. CFTC legacy files are comma-separated .txt files.

export interface CsvTable {
  header: string[];
  rows: Record<string, string>[];
}

/** Split one physical CSV line into its raw fields. */
export function parseLine(line: string): string[] {
  const out: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      // A doubled quote inside a quoted field represents a literal quote.
      if (inQuotes && line[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(field);
      field = '';
    } else {
      field += ch;
    }
  }
  out.push(field);
  return out;
}

/** Parse a whole CSV document into a typed header plus row objects. */
export function parse(text: string): CsvTable {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.length > 0);
  if (lines.length === 0) return { header: [], rows: [] };

  const header = parseLine(lines[0]).map((name) => name.trim());
  const rows: Record<string, string>[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cells = parseLine(lines[i]);
    if (cells.length === 1 && cells[0].trim() === '') continue;

    const row: Record<string, string> = {};
    for (let j = 0; j < header.length; j += 1) {
      row[header[j]] = cells[j] !== undefined ? cells[j].trim() : '';
    }
    rows.push(row);
  }
  return { header, rows };
}
