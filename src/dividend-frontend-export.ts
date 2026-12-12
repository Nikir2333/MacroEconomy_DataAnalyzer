'use strict';

// Browser-facing dividend payload.
//
// Only the raw daily inputs are exported. The composite temperature is a
// function of three user-adjustable weights, so it is recomputed in the
// browser (frontend/src/lib/dividend-signal.ts) instead of being frozen here.
// This keeps the React sliders instant and avoids a collector rebuild every
// time the user changes a weight.

import fs from 'fs';
import path from 'path';
import {
  DIVIDEND_BENCHMARK_CODE,
  DIVIDEND_INDEX_CODE,
  DIVIDEND_JSON_FILE,
} from '../config';
import { DividendRow } from './types';

export interface DividendFrontendPayload {
  category: 'Stock';
  updatedAt: string;
  /** Tracked dividend index, e.g. 000922 (CSI Dividend). */
  indexCode: string;
  /** Crowding denominator, e.g. 000906 (CSI 800). */
  benchmarkCode: string;
  columns: string[];
  /** Date-ascending to let the chart consume rows directly. */
  rows: DividendRow[];
}

export const DIVIDEND_PAYLOAD_COLUMNS = [
  'date', 'index_code', 'dividend_yield2', 'dividend_yield1', 'pe2',
  'pe_ttm', 'estimated_yield', 'bond_yield_10y', 'close', 'amount',
  'benchmark_amount', 'benchmark_close', 'qvix',
] as const;

/** Write the payload consumed by `frontend/src/api/payload.ts`. */
export function exportDividendPayload(rows: DividendRow[]): string {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const payload: DividendFrontendPayload = {
    category: 'Stock',
    updatedAt: new Date().toISOString(),
    indexCode: DIVIDEND_INDEX_CODE,
    benchmarkCode: DIVIDEND_BENCHMARK_CODE,
    columns: [...DIVIDEND_PAYLOAD_COLUMNS],
    rows: sorted,
  };

  fs.mkdirSync(path.dirname(DIVIDEND_JSON_FILE), { recursive: true });
  fs.writeFileSync(DIVIDEND_JSON_FILE, JSON.stringify(payload));
  return DIVIDEND_JSON_FILE;
}
