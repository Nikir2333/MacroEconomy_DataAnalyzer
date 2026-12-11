// CFTC price move: pair each Tuesday COT snapshot with the PRIOR Friday's
// weekly price bar, then display position changes beside that week's move.
// No regression, no explained/residual decomposition — purely descriptive.

import { previousFriday } from './date';
import type { CategoryPayload, PricePayload } from '../types';

export interface CftcPriceMoveDeltas {
  ncLong: number;
  ncShort: number;
  cLong: number;
  cShort: number;
  totalLong: number;
  totalShort: number;
  ncTotal: number;
  cTotal: number;
}

export interface CftcPriceMovePoint {
  /** Weekly bar date (the Friday BEFORE the CFTC report date). */
  date: string;
  /** Original CFTC report date (Tuesday), kept for traceability. */
  reportDate: string;
  /** Week-over-week close change in percent. */
  returnPct: number;
  /** Weekly high-low range over the prior close, in percent. */
  rangePct: number;
  deltas: CftcPriceMoveDeltas;
}

const COLUMNS = {
  oi: 'Open Interest (All)',
  ncLong: 'Noncommercial Positions-Long (All)',
  ncShort: 'Noncommercial Positions-Short (All)',
  ncSpread: 'Noncommercial Positions-Spreading (All)',
  cLong: 'Commercial Positions-Long (All)',
  cShort: 'Commercial Positions-Short (All)',
  totalLong: 'Total Reportable Positions-Long (All)',
  totalShort: 'Total Reportable Positions-Short (All)',
};

const num = (values: Record<string, string | number>, key: string): number => {
  const raw = values[key];
  if (raw === undefined || raw === null || raw === '') return 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Build one descriptive point per paired (CFTC report, prior Friday bar).
 * Returns an empty array when either payload has no rows for the asset.
 */
export function computeCftcPriceMove(
  positionPayload: CategoryPayload,
  pricePayload: PricePayload,
  asset: string,
): CftcPriceMovePoint[] {
  const cftcRows = positionPayload.rows
    .filter((row) => row.asset === asset)
    .sort((a, b) => a.date.localeCompare(b.date));
  const priceRows = pricePayload.rows
    .filter((row) => row.asset === asset)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (cftcRows.length < 2 || priceRows.length < 2) return [];

  const priceByDate = new Map(priceRows.map((row, index) => [row.date, index]));
  const output: CftcPriceMovePoint[] = [];

  for (let i = 1; i < cftcRows.length; i += 1) {
    const current = cftcRows[i];
    const previous = cftcRows[i - 1];
    const friday = previousFriday(current.date);
    const barIndex = priceByDate.get(friday);
    if (barIndex === undefined || barIndex === 0) continue;

    const bar = priceRows[barIndex];
    const priorBar = priceRows[barIndex - 1];
    if (priorBar.close <= 0) continue;

    const v = current.values;
    const p = previous.values;
    const deltas: CftcPriceMoveDeltas = {
      ncLong: num(v, COLUMNS.ncLong) - num(p, COLUMNS.ncLong),
      ncShort: num(v, COLUMNS.ncShort) - num(p, COLUMNS.ncShort),
      cLong: num(v, COLUMNS.cLong) - num(p, COLUMNS.cLong),
      cShort: num(v, COLUMNS.cShort) - num(p, COLUMNS.cShort),
      totalLong: num(v, COLUMNS.totalLong) - num(p, COLUMNS.totalLong),
      totalShort: num(v, COLUMNS.totalShort) - num(p, COLUMNS.totalShort),
      ncTotal:
        num(v, COLUMNS.ncLong) -
        num(p, COLUMNS.ncLong) +
        num(v, COLUMNS.ncShort) -
        num(p, COLUMNS.ncShort) +
        num(v, COLUMNS.ncSpread) -
        num(p, COLUMNS.ncSpread),
      cTotal:
        num(v, COLUMNS.cLong) -
        num(p, COLUMNS.cLong) +
        num(v, COLUMNS.cShort) -
        num(p, COLUMNS.cShort),
    };

    output.push({
      date: bar.date,
      reportDate: current.date,
      returnPct: ((bar.close / priorBar.close) - 1) * 100,
      rangePct: ((bar.high - bar.low) / priorBar.close) * 100,
      deltas,
    });
  }

  return output;
}
