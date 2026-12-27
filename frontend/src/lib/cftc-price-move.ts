// CFTC price move: pair each COT snapshot with the PRIOR Friday's weekly price
// bar, then display position changes beside that week's move. No regression,
// no explained/residual decomposition — purely descriptive.
//
// Trader groups depend on the report family:
//   - Commodity (Disaggregated): Managed Money vs Producer/Merchant + Swap Dealers
//   - Forex (TFF): Leveraged Funds vs Dealer/Intermediary

import { previousFriday } from './date';
import type { CategoryPayload, PricePayload } from '../types';

export interface CftcPriceMoveDeltas {
  specLong: number;
  specShort: number;
  hedgeLong: number;
  hedgeShort: number;
  totalLong: number;
  totalShort: number;
  specTotal: number;
  hedgeTotal: number;
}

export interface CftcPriceMovePoint {
  /** Weekly bar date (the Friday BEFORE the CFTC report date). */
  date: string;
  /** Original CFTC report date, kept for traceability. */
  reportDate: string;
  /** Week-over-week close change in percent. */
  returnPct: number;
  /** Weekly high-low range over the prior close, in percent. */
  rangePct: number;
  /** Family-specific Chinese labels for the delta rows. */
  labels: {
    specLong: string;
    specShort: string;
    hedgeLong: string;
    hedgeShort: string;
    specTotal: string;
    hedgeTotal: string;
  };
  deltas: CftcPriceMoveDeltas;
}

const num = (values: Record<string, string | number>, key: string): number => {
  const raw = values[key];
  if (raw === undefined || raw === null || raw === '') return 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
};

interface FamilyColumns {
  specLong: string;
  specShort: string;
  specSpread: string;
  hedgeLong: string | [string, string];
  hedgeShort: string | [string, string];
  totalLong: string;
  totalShort: string;
  labels: CftcPriceMovePoint['labels'];
}

const DISAGG_COLUMNS: FamilyColumns = {
  specLong: 'M_Money_Positions_Long_All',
  specShort: 'M_Money_Positions_Short_All',
  specSpread: 'M_Money_Positions_Spread_All',
  hedgeLong: ['Prod_Merc_Positions_Long_All', 'Swap_Positions_Long_All'],
  hedgeShort: ['Prod_Merc_Positions_Short_All', 'Swap__Positions_Short_All'],
  totalLong: 'Tot_Rept_Positions_Long_All',
  totalShort: 'Tot_Rept_Positions_Short_All',
  labels: {
    specLong: '管理基金多头 Δ',
    specShort: '管理基金空头 Δ',
    hedgeLong: '实体+互换多头 Δ',
    hedgeShort: '实体+互换空头 Δ',
    specTotal: '管理基金总持仓 Δ',
    hedgeTotal: '实体+互换总持仓 Δ',
  },
};

const TFF_COLUMNS: FamilyColumns = {
  specLong: 'Lev_Money_Positions_Long_All',
  specShort: 'Lev_Money_Positions_Short_All',
  specSpread: 'Lev_Money_Positions_Spread_All',
  hedgeLong: 'Dealer_Positions_Long_All',
  hedgeShort: 'Dealer_Positions_Short_All',
  totalLong: 'Tot_Rept_Positions_Long_All',
  totalShort: 'Tot_Rept_Positions_Short_All',
  labels: {
    specLong: '杠杆基金多头 Δ',
    specShort: '杠杆基金空头 Δ',
    hedgeLong: '交易商多头 Δ',
    hedgeShort: '交易商空头 Δ',
    specTotal: '杠杆基金总持仓 Δ',
    hedgeTotal: '交易商总持仓 Δ',
  },
};

const read = (
  values: Record<string, string | number>,
  key: string | [string, string],
): number =>
  Array.isArray(key)
    ? key.reduce((sum, item) => sum + num(values, item), 0)
    : num(values, key);

/**
 * Build one descriptive point per paired (CFTC report, prior Friday bar).
 * Returns an empty array when either payload has no rows for the asset.
 */
export function computeCftcPriceMove(
  positionPayload: CategoryPayload,
  pricePayload: PricePayload,
  asset: string,
): CftcPriceMovePoint[] {
  const columns = positionPayload.category === 'Commodity' ? DISAGG_COLUMNS : TFF_COLUMNS;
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
    const specLong = read(v, columns.specLong) - read(p, columns.specLong);
    const specShort = read(v, columns.specShort) - read(p, columns.specShort);
    const specSpread = num(v, columns.specSpread) - num(p, columns.specSpread);
    const hedgeLong = read(v, columns.hedgeLong) - read(p, columns.hedgeLong);
    const hedgeShort = read(v, columns.hedgeShort) - read(p, columns.hedgeShort);
    const totalLong = num(v, columns.totalLong) - num(p, columns.totalLong);
    const totalShort = num(v, columns.totalShort) - num(p, columns.totalShort);

    output.push({
      date: bar.date,
      reportDate: current.date,
      returnPct: ((bar.close / priorBar.close) - 1) * 100,
      rangePct: ((bar.high - bar.low) / priorBar.close) * 100,
      labels: columns.labels,
      deltas: {
        specLong,
        specShort,
        hedgeLong,
        hedgeShort,
        totalLong,
        totalShort,
        specTotal: specLong + specShort + specSpread,
        hedgeTotal: hedgeLong + hedgeShort,
      },
    });
  }

  return output;
}
