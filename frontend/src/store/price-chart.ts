// Global state for the lower price chart and its subchart indicators.
// zustand persist writes the serialisable slice to localStorage, so chart
// preferences and each asset's selected indicators survive a reload.

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { IndicatorId, PriceChartType, RangeKey } from '@/types';

/** The closed five-indicator catalogue. No additional indicators are planned. */
export const INDICATOR_CATALOG: Array<{
  id: IndicatorId;
  label: string;
  pane: 'oscillator' | 'overlay';
  params: Record<string, number>;
  rationale: string;
}> = [
  {
    id: 'rsi',
    label: 'RSI',
    pane: 'oscillator',
    params: { period: 14 },
    rationale: 'Momentum and mean-reversion; 14 weeks is the weekly equivalent.',
  },
  {
    id: 'macd',
    label: 'MACD',
    pane: 'oscillator',
    params: { fast: 12, slow: 26, signal: 9 },
    rationale: 'Trend-following momentum with a fast/slow EMA spread.',
  },
  {
    id: 'atr',
    label: 'ATR',
    pane: 'oscillator',
    params: { period: 14 },
    rationale: 'Absolute volatility from the weekly high-low range.',
  },
  {
    id: 'stochastic',
    label: 'Stochastic',
    pane: 'oscillator',
    params: { k: 14, d: 3 },
    rationale: 'Closing position inside the recent weekly range.',
  },
  {
    id: 'adx',
    label: 'ADX',
    pane: 'oscillator',
    params: { period: 14 },
    rationale: 'Trend strength; useful beside MACD to filter choppy weeks.',
  },
  {
    id: 'cftcPriceMove',
    label: 'CFTC Move',
    pane: 'oscillator',
    params: {},
    rationale: 'CFTC Tuesday report paired with the prior Friday weekly move — descriptive, no regression.',
  },
];

/** Reserved positioning-attribution metric — kept out of the enabled set. */
export const RESERVED_ATTRIBUTION_METRIC = {
  id: 'positioning-attribution',
  label: 'Positioning Attribution',
  status: 'planned' as const,
  rationale: 'Decompose weekly price changes into commercial / noncommercial position shifts.',
};

export const MAX_SUBCHARTS = 3;

interface PriceChartState {
  chartType: PriceChartType;
  range: RangeKey;
  /** Per-asset selection: 0 to 3 indicator IDs, keyed by the asset key. */
  indicatorsByAsset: Record<string, IndicatorId[]>;
  setChartType: (chartType: PriceChartType) => void;
  setRange: (range: RangeKey) => void;
  toggleIndicator: (asset: string, id: IndicatorId) => void;
  setIndicatorsForAsset: (asset: string, ids: IndicatorId[]) => void;
  clearIndicators: (asset: string) => void;
  reset: () => void;
}

const defaultState = () => ({
  chartType: 'candlestick' as PriceChartType,
  range: '3Y' as RangeKey,
  indicatorsByAsset: {} as Record<string, IndicatorId[]>,
});

const knownIds = new Set<string>(INDICATOR_CATALOG.map((item) => item.id));
/** Old residual id is retained so saved selections migrate instead of vanishing. */
const LEGACY_IDS: Record<string, IndicatorId> = { cftcResidual: 'cftcPriceMove' };

const sanitise = (value: unknown): Record<string, IndicatorId[]> => {
  const output: Record<string, IndicatorId[]> = {};
  if (!value || typeof value !== 'object') return output;
  for (const [asset, ids] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(ids)) continue;
    const mapped = ids.map((id) => LEGACY_IDS[String(id)] ?? String(id));
    const unique = [...new Set(mapped.filter((id): id is IndicatorId => knownIds.has(id)))];
    output[asset] = unique.slice(0, MAX_SUBCHARTS);
  }
  return output;
};

export const usePriceChartStore = create<PriceChartState>()(
  persist(
    (set) => ({
      ...defaultState(),
      setChartType: (chartType) => set({ chartType }),
      setRange: (range) => set({ range }),
      toggleIndicator: (asset, id) =>
        set((state) => {
          const current = state.indicatorsByAsset[asset] ?? [];
          const next = current.includes(id)
            ? current.filter((item) => item !== id)
            : current.length >= MAX_SUBCHARTS
              ? current
              : [...current, id];
          return { indicatorsByAsset: { ...state.indicatorsByAsset, [asset]: next } };
        }),
      setIndicatorsForAsset: (asset, ids) =>
        set((state) => ({
          indicatorsByAsset: {
            ...state.indicatorsByAsset,
            [asset]: [...new Set(ids)].slice(0, MAX_SUBCHARTS),
          },
        })),
      clearIndicators: (asset) =>
        set((state) => ({
          indicatorsByAsset: { ...state.indicatorsByAsset, [asset]: [] },
        })),
      reset: () => set(defaultState()),
    }),
    {
      name: 'ficc-price-chart-v1',
      version: 3,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        chartType: state.chartType,
        range: state.range,
        indicatorsByAsset: state.indicatorsByAsset,
      }),
      // v1 held a single non-per-asset enabled map; the old selection cannot be
      // mapped to a contract, so start with an empty per-asset selection.
      migrate: (persisted, version) => {
        const saved = (persisted ?? {}) as Record<string, unknown>;
        return {
          ...defaultState(),
          chartType: (saved.chartType as PriceChartType) ?? 'candlestick',
          range: (saved.range as RangeKey) ?? '3Y',
          indicatorsByAsset: version >= 2 ? sanitise(saved.indicatorsByAsset) : {},
        };
      },
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<PriceChartState>;
        return {
          ...current,
          chartType: saved.chartType ?? current.chartType,
          range: saved.range ?? current.range,
          indicatorsByAsset: sanitise(saved.indicatorsByAsset),
        };
      },
    },
  ),
);
