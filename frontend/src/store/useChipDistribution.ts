// RESERVED / NOT REFERENCED.
//
// Chip-distribution (CYQ / 筹码分布) hook scaffold. This file is intentionally
// not imported by any page or component. It exists only to fix the data
// contract before better inputs are available.
//
// Why it is dormant:
// - A real chip distribution needs 分价表 / 逐笔成交 or at least intraday
//   trade-level data. The current collector only publishes daily OHLCV plus
//   `turnoverRate` (东财 f61), which is enough for a crude triangular CYQ
//   estimate but not enough to reproduce 同花顺's numbers.
// - 同花顺's index-level chip distribution is a synthetic, black-box
//   aggregation of constituent stocks; it cannot be 1:1 replicated from
//   public daily bars alone.
//
// Upgrade path when higher-precision data lands:
// 1. Replace the daily-bar input with tick / price-level trade data and fill
//    in `buildChipBins` below.
// 2. For an index, either weight constituent chips by free-float market cap
//    (同花顺-style) or map index levels onto a market-wide cost histogram
//    (通达信-style). Keep the output shape below unchanged.
// 3. Only then import this hook into a page. Until then, returning `null` is
//    deliberate so an accidental reference fails loudly instead of showing
//    a misleading chart.

import { useMemo } from 'react';
import type { EquityDailyBar } from '@/types';

/** Tunable inputs of the CYQ model. Values are placeholders, not calibrated. */
export interface ChipParams {
  /** Number of price buckets in the cost histogram. */
  bins: number;
  /** Turnover decay coefficient; 通达信 ~1.0, 同花顺 ~1.3, academic λ ~0.9–0.95. */
  decay: number;
  /** Number of recent sessions fed into the model. */
  lookbackSessions: number;
  /** First session is forced to 100% turnover under the CYQ assumption. */
  firstSessionFullTurnover: boolean;
}

export const DEFAULT_CHIP_PARAMS: ChipParams = {
  bins: 100,
  decay: 1.0,
  lookbackSessions: 250,
  firstSessionFullTurnover: true,
};

/** One price bucket of the estimated cost distribution. */
export interface ChipBin {
  /** Bucket centre price. */
  price: number;
  /** Normalised share of total outstanding chips in this bucket, 0–1. */
  weight: number;
}

/** Derived metrics, all expressed on the same price scale as the input bars. */
export interface ChipDistributionResult {
  code: string;
  asOf: string | null;
  bins: ChipBin[];
  /** Share of chips with cost at or below the latest close, 0–1. */
  profitRatio: number | null;
  /** Turnover-weighted average cost. */
  avgCost: number | null;
  /** Price range holding the middle 90% of chips. */
  range90: [number, number] | null;
  /** Price range holding the middle 70% of chips. */
  range70: [number, number] | null;
  /** (upper - lower) / (upper + lower) of the 90% range. */
  concentration90: number | null;
  /** Always flagged until a higher-precision source replaces daily bars. */
  precision: 'daily-cyq-estimate' | 'intraday' | 'tick';
}

/**
 * TODO(higher precision): build the cost histogram here.
 *
 * Daily-bar sketch (do not ship as "同花顺筹码"):
 *   for each session in ascending date order:
 *     - distribute that session's volume over [low, high] as a triangle
 *       peaking at the average price, with height 2 / (high - low)
 *     - t = min(turnoverRate * decay, 1) (first session t = 1)
 *     - bins = bins * (1 - t) + triangle * t
 *   then derive profitRatio / avgCost / 90%-70% ranges from the final bins.
 *
 * Replace this whole function when 分价表 or trade-level data is available;
 * keep the ChipDistributionResult shape so the future chart needs no rewrite.
 */
function buildChipBins(
  _rows: EquityDailyBar[],
  _params: ChipParams,
): ChipBin[] {
  return [];
}

/**
 * Reserved hook. Returns `null` until a sufficient data source is wired in.
 * Deliberately has no side effects and no consumers.
 */
export function useChipDistribution(
  rows: EquityDailyBar[],
  code: string,
  params: ChipParams = DEFAULT_CHIP_PARAMS,
): ChipDistributionResult | null {
  return useMemo(() => {
    // Guard: daily bars alone cannot support a trustworthy distribution.
    // Once buildChipBins is implemented against a real source, replace this
    // early return with the derived metrics below.
    void rows;
    void code;
    void params;
    void buildChipBins;
    return null;
  }, [rows, code, params]);
}
