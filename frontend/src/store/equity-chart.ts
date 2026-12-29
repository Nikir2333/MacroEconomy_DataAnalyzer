// Persistence for the on-demand A-share daily chart. Separate from the FICC
// weekly store because the subchart catalogue swaps CFTC Move for Volume.

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { PriceChartType, RangeKey } from '@/types';

export type EquityIndicatorId =
  | 'volume'
  | 'rsi'
  | 'macd'
  | 'atr'
  | 'stochastic'
  | 'adx';

export const EQUITY_INDICATORS: Array<{
  id: EquityIndicatorId;
  label: string;
  params: Record<string, number>;
  rationale: string;
}> = [
  {
    id: 'volume',
    label: 'Volume',
    params: {},
    rationale: 'Daily traded lots, coloured by up / down close.',
  },
  {
    id: 'rsi',
    label: 'RSI',
    params: { period: 14 },
    rationale: '14-session momentum and mean reversion.',
  },
  {
    id: 'macd',
    label: 'MACD',
    params: { fast: 12, slow: 26, signal: 9 },
    rationale: 'Fast / slow EMA spread with signal and histogram.',
  },
  {
    id: 'atr',
    label: 'ATR',
    params: { period: 14 },
    rationale: 'Absolute volatility from the daily high-low range.',
  },
  {
    id: 'stochastic',
    label: 'Stochastic',
    params: { k: 14, d: 3 },
    rationale: 'Closing position inside the recent 14-session range.',
  },
  {
    id: 'adx',
    label: 'ADX',
    params: { period: 14 },
    rationale: 'Trend strength; useful beside MACD.',
  },
];

export const EQUITY_MAX_SUBCHARTS = 3;
const knownIds = new Set<string>(EQUITY_INDICATORS.map((item) => item.id));

interface EquityChartState {
  chartType: PriceChartType;
  range: RangeKey;
  indicators: EquityIndicatorId[];
  showMa: boolean;
  setChartType: (value: PriceChartType) => void;
  setRange: (value: RangeKey) => void;
  setIndicators: (ids: EquityIndicatorId[]) => void;
  clearIndicators: () => void;
  setShowMa: (value: boolean) => void;
}

const defaultState = () => ({
  chartType: 'candlestick' as PriceChartType,
  range: '3Y' as RangeKey,
  indicators: [] as EquityIndicatorId[],
  showMa: true,
});

const sanitise = (value: unknown): EquityIndicatorId[] => {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(String).filter((id) => knownIds.has(id)))]
    .slice(0, EQUITY_MAX_SUBCHARTS) as EquityIndicatorId[];
};

export const useEquityChartStore = create<EquityChartState>()(
  persist(
    (set) => ({
      ...defaultState(),
      setChartType: (chartType) => set({ chartType }),
      setRange: (range) => set({ range }),
      setIndicators: (ids) => set({ indicators: sanitise(ids) }),
      clearIndicators: () => set({ indicators: [] }),
      setShowMa: (showMa) => set({ showMa }),
    }),
    {
      name: 'ficc-equity-chart-v1',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        chartType: state.chartType,
        range: state.range,
        indicators: state.indicators,
        showMa: state.showMa,
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<EquityChartState>;
        return {
          ...current,
          chartType: saved.chartType ?? current.chartType,
          range: saved.range ?? current.range,
          indicators: sanitise(saved.indicators),
          showMa: saved.showMa ?? current.showMa,
        };
      },
    },
  ),
);
