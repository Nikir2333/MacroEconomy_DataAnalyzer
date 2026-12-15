'use strict';

// Export the VV momentum analysis into:
//   output/Stock/vv_momentum.xlsx  sheets: All / signals / baseline / legend
//   output/Stock/vv_momentum.json  static payload for the future frontend view
// Rows are date-descending (latest first), matching every other workbook in this repo.
// All derived values are computed by the Node engine; the browser only renders them.

import fs from 'fs';
import ExcelJS from 'exceljs';
import { VV_XLSX_FILE, VV_JSON_FILE, VV_OUTPUT_DIR } from '../config';
import {
  QUADRANT_LEGEND,
  VV_COLUMNS,
  VVAnalysis,
  VVRow,
} from './vv-momentum';

export interface VVPayload {
  title: string;
  updatedAt: string;
  source: string;
  params: VVAnalysis['params'];
  columns: readonly string[];
  rows: VVRow[];
  baseline: VVAnalysis['baseline'];
  stateCounts: VVAnalysis['stateCounts'];
  signalCounts: VVAnalysis['signalCounts'];
  legend: typeof QUADRANT_LEGEND;
}

function cellValue(row: VVRow, col: string): string | number | null {
  const value = (row as unknown as Record<string, unknown>)[col];
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  return typeof value === 'number' || typeof value === 'string' ? value : String(value);
}

/** Add a styled worksheet with a frozen header row and an auto-filter. */
function addSheet(
  wb: ExcelJS.Workbook,
  name: string,
  columns: readonly string[],
  rows: Array<Array<string | number | null>>,
): void {
  const ws = wb.addWorksheet(name);
  ws.addRow([...columns]);
  for (const row of rows) ws.addRow(row);
  const header = ws.getRow(1);
  header.font = { bold: true };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
  header.height = 20;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: 'A1', to: { row: 1, column: columns.length } };
}

function formatNumber(value: number | null, digits = 4): string {
  return value === null ? '-' : value.toFixed(digits);
}

/** Baseline sheet: one row per statistic, one column per metric (transposed for readability). */
function addBaselineSheet(wb: ExcelJS.Workbook, analysis: VVAnalysis): void {
  const keys = Object.keys(analysis.baseline) as Array<keyof VVAnalysis['baseline']>;
  const stats = ['count', 'mean', 'std', 'min', 'p25', 'p50', 'p75', 'max'] as const;
  const ws = wb.addWorksheet('baseline');
  ws.addRow(['statistic', ...keys]);
  for (const stat of stats) {
    ws.addRow([
      stat,
      ...keys.map((key) => {
        const v = analysis.baseline[key][stat];
        return v === null ? null : Number(v.toFixed(6));
      }),
    ]);
  }
  const header = ws.getRow(1);
  header.font = { bold: true };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

/** Legend sheet documents the four quadrants and the scoring weights in the workbook itself. */
function addLegendSheet(wb: ExcelJS.Workbook, analysis: VVAnalysis): void {
  const ws = wb.addWorksheet('legend');
  ws.addRow(['quadrant', 'label', 'meaning']);
  for (const [key, item] of Object.entries(QUADRANT_LEGEND)) {
    ws.addRow([key, item.label, item.meaning]);
  }
  ws.addRow([]);
  ws.addRow(['scoring weights', 'value', 'note']);
  const w = analysis.params.weights;
  ws.addRow(['push', w.push, 'pushEff historical percentile']);
  ws.addRow(['closePos', w.closePos, '(close-low)/(high-low)']);
  ws.addRow(['ret', w.ret, `${analysis.params.retWindow}-day cumulative return percentile`]);
  ws.addRow(['amplitude', w.amplitude, 'z * (2*closePos-1), direction-confirmed']);
  ws.addRow([]);
  ws.addRow(['thresholds', 'value', 'note']);
  ws.addRow(['window', analysis.params.window, 'rolling sessions (point-in-time)']);
  ws.addRow(['minPeriods', analysis.params.minPeriods, 'minimum history before judging']);
  ws.addRow(['zThreshold', analysis.params.zThreshold, '|z| beyond this is abnormal']);
  ws.addRow(['pushHigh / pushLow', `${analysis.params.pushHigh} / ${analysis.params.pushLow}`, 'strong / weak push percentile']);
  ws.addRow(['liqHigh / liqLow', `${analysis.params.liqHigh} / ${analysis.params.liqLow}`, 'active / quiet liquidity percentile']);
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

/** Export all rows, a focused signal view, baseline stats and a legend to Excel + JSON. */
export async function exportVVAnalysis(
  analysis: VVAnalysis,
  options: { signalRows?: number } = {},
): Promise<string[]> {
  fs.mkdirSync(VV_OUTPUT_DIR, { recursive: true });

  // Both workbooks and payloads use newest-first ordering.
  const rows = [...analysis.rows].reverse();
  const signalLimit = options.signalRows ?? 120;
  const focused = rows
    .filter((row) => row.quadrant !== 'transition' && row.quadrant !== 'insufficient')
    .slice(0, signalLimit);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'DataAnalyzer';
  wb.created = new Date();
  addSheet(wb, 'All', VV_COLUMNS, rows.map((row) => VV_COLUMNS.map((col) => cellValue(row, col))));
  addSheet(wb, 'signals', VV_COLUMNS, focused.map((row) => VV_COLUMNS.map((col) => cellValue(row, col))));
  addBaselineSheet(wb, analysis);
  addLegendSheet(wb, analysis);
  await wb.xlsx.writeFile(VV_XLSX_FILE);

  const payload: VVPayload = {
    title: 'Value–Volume momentum (chip-lock / liquidity imbalance)',
    updatedAt: new Date().toISOString(),
    source: analysis.source,
    params: analysis.params,
    columns: VV_COLUMNS,
    rows,
    baseline: analysis.baseline,
    stateCounts: analysis.stateCounts,
    signalCounts: analysis.signalCounts,
    legend: QUADRANT_LEGEND,
  };
  fs.writeFileSync(VV_JSON_FILE, JSON.stringify(payload), 'utf8');

  return [VV_XLSX_FILE, VV_JSON_FILE];
}

/** Compact console summary so a CLI run is auditable without opening Excel. */
export function printSummary(analysis: VVAnalysis, recent: number): void {
  const first = analysis.rows[0];
  const last = analysis.latest;
  console.log(`      bars        ${analysis.rows.length}  ${first?.date ?? '-'} → ${last?.date ?? '-'}`);
  console.log(`      params      window=${analysis.params.window} min=${analysis.params.minPeriods} z=${analysis.params.zThreshold} ret=${analysis.params.retWindow}`);
  console.log(`      weights     push=${analysis.params.weights.push} close=${analysis.params.weights.closePos} ret=${analysis.params.weights.ret} amp=${analysis.params.weights.amplitude}`);
  const b = analysis.baseline;
  console.log(`      baseline    valuePct mean ${formatNumber(b.valuePct.mean)} std ${formatNumber(b.valuePct.std)}`);
  console.log(`      baseline    vvUnit mean ${formatNumber(b.vvUnit.mean, 2)} pushEff mean ${formatNumber(b.pushEff.mean)}`);
  console.log(`      baseline    closePos mean ${formatNumber(b.closePos.mean)} turnover mean ${formatNumber(b.turnoverRate.mean)}`);
  console.log('      quadrants   ' + Object.entries(analysis.stateCounts).map(([k, v]) => `${k}=${v}`).join(' '));
  console.log('      signals     ' + Object.entries(analysis.signalCounts).map(([k, v]) => `${k}=${v}`).join(' '));
  if (last) {
    console.log(`      latest      ${last.date}  score=${last.momentumScore} ${last.signal} / ${last.quadrant} (${QUADRANT_LEGEND[last.quadrant].label})`);
    console.log(`                  valuePct=${formatNumber(last.valuePct)} ampZ=${formatNumber(last.ampZ)} pushRank=${formatNumber(last.pushRank)} liqRank=${formatNumber(last.liqRank)} closePos=${formatNumber(last.closePos)}`);
  }

  const tail = analysis.rows.slice(-Math.max(1, recent)).reverse();
  console.log(`      recent ${tail.length} rows (newest first):`);
  console.log('      date        close    valuePct  pushEff   ampZ   push/liq        quadrant              dir  score signal');
  for (const r of tail) {
    console.log(
      `      ${r.date}  ${r.close.toFixed(2).padStart(8)}  ` +
      `${formatNumber(r.valuePct).padStart(8)}  ${formatNumber(r.pushEff).padStart(8)}  ` +
      `${formatNumber(r.ampZ, 2).padStart(5)}  ` +
      `${r.pushState.padEnd(9)} / ${r.liqState.padEnd(9)}  ` +
      `${r.quadrant.padEnd(20)}  ` +
      `${r.direction.padEnd(4)}  ` +
      `${String(r.momentumScore).padStart(5)}  ${r.signal}`,
    );
  }
}
