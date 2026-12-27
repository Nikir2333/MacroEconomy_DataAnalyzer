// BTC-only analytics sub-charts, rendered below the shared CFTC positioning
// chart. Two views:
//   1) Long/short ratios + net-position-as-%-of-OI (the "多空比例" statistics).
//   2) Trader concentration (top-4 / top-8) as a share of open interest —
//      rising = chips concentrating at the top, falling = dispersing.
// No power-law account-count extrapolation is shown: CFTC only publishes the
// top-4/top-8 anchors, so any "accounts to reach X%" would be a guess.
//
// Both reuse the same ECharts core registration pattern as PositioningChart so
// the visual language (axis colours, tooltip, 1Y/3Y/5Y window) stays identical.

import { useMemo, useState } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import {
  DataZoomComponent,
  GridComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsOption } from 'echarts';
import { ChartNoAxesCombined, Layers3 } from 'lucide-react';
import { ASSETS, RANGES } from '@/config';
import { cutoffDate } from '@/lib/date';
import type { CategoryPayload, RangeKey } from '@/types';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

echarts.use([
  LineChart,
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
  MarkLineComponent,
  CanvasRenderer,
]);

interface Props {
  payload: CategoryPayload;
  asset: string;
}

type RatioKey =
  | 'dealerLongShortRatio'
  | 'assetMgrLongShortRatio'
  | 'levMoneyLongShortRatio'
  | 'reportableLongShortRatio'
  | 'dealerNetPctOi'
  | 'levMoneyNetPctOi';

interface SeriesDef {
  key: RatioKey;
  label: string;
  color: string;
  /** 0 = ratio left axis, 1 = percent right axis. */
  axis: 0 | 1;
}

const RATIO_SERIES: SeriesDef[] = [
  { key: 'dealerLongShortRatio', label: '交易商多空比', color: '#3b82f6', axis: 0 },
  { key: 'assetMgrLongShortRatio', label: '资管多空比', color: '#2e9e7b', axis: 0 },
  { key: 'levMoneyLongShortRatio', label: '杠杆基金多空比', color: '#8b5cf6', axis: 0 },
  { key: 'reportableLongShortRatio', label: '报告持仓多空比', color: '#f59e0b', axis: 0 },
  { key: 'dealerNetPctOi', label: '交易商净头寸/OI%', color: '#0ea5e9', axis: 1 },
  { key: 'levMoneyNetPctOi', label: '杠杆基金净头寸/OI%', color: '#ef6c6c', axis: 1 },
];
const DEFAULT_RATIOS: RatioKey[] = [
  'dealerLongShortRatio',
  'assetMgrLongShortRatio',
  'levMoneyLongShortRatio',
];

type ConcKey =
  | 'concGross4Long'
  | 'concGross8Long'
  | 'concGross4Short'
  | 'concGross8Short';

const CONC_SERIES: Array<{ key: ConcKey; label: string; color: string }> = [
  { key: 'concGross4Long', label: '前4大·多头', color: '#2e9e7b' },
  { key: 'concGross8Long', label: '前8大·多头', color: '#3b82f6' },
  { key: 'concGross4Short', label: '前4大·空头', color: '#ef6c6c' },
  { key: 'concGross8Short', label: '前8大·空头', color: '#f59e0b' },
];
const DEFAULT_CONC: ConcKey[] = ['concGross4Long', 'concGross8Long'];

/** Rows for one asset, ascending, clipped to the chosen window (anchored on latest report). */
function useWindowRows(payload: CategoryPayload, asset: string, range: RangeKey) {
  return useMemo(() => {
    const rows = payload.rows
      .filter((row) => row.asset === asset)
      .sort((a, b) => a.date.localeCompare(b.date));
    const years = RANGES.find((item) => item.key === range)?.years ?? 3;
    const latest = rows.length ? rows[rows.length - 1].date : '';
    const cutoff = latest ? cutoffDate(latest, years) : '';
    return cutoff ? rows.filter((row) => row.date >= cutoff) : rows;
  }, [payload.rows, asset, range]);
}

/** Range toggle shared by both sub-charts. */
function RangeToggle({ value, onChange }: { value: RangeKey; onChange: (r: RangeKey) => void }) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(next) => {
        const found = RANGES.find((item) => item.key === next);
        if (found) onChange(found.key);
      }}
      variant="outline"
      size="sm"
      className="justify-start"
    >
      {RANGES.map((item) => (
        <ToggleGroupItem
          key={item.key}
          value={item.key}
          aria-label={`${item.years} year window`}
          className="px-3 font-mono text-xs"
        >
          {item.key}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

function RatioSubChart({ payload, asset }: Props) {
  const assetLabel = ASSETS.find((item) => item.key === asset)?.label ?? asset;
  const [range, setRange] = useState<RangeKey>('3Y');
  const [selected, setSelected] = useState<RatioKey[]>(DEFAULT_RATIOS);
  const rows = useWindowRows(payload, asset, range);

  const latest = rows.length ? rows[rows.length - 1] : null;
  const exchangeRatio = latest ? num(latest.values.exchangeUserLongShortRatio) : NaN;
  const exchangeSource = latest ? String(latest.values.exchangeSource ?? '') : '';

  const option = useMemo<EChartsOption>(() => {
    const chosen = RATIO_SERIES.filter((s) => selected.includes(s.key));
    const series = chosen.map((s) => ({
      name: s.label,
      type: 'line' as const,
      yAxisIndex: s.axis,
      showSymbol: false,
      symbol: 'circle',
      symbolSize: 6,
      sampling: 'lttb' as const,
      lineStyle: { width: 1.6, color: s.color },
      itemStyle: { color: s.color },
      emphasis: { focus: 'series' as const },
      data: rows.map((row) => [row.date, num(row.values[s.key])]),
      ...(s.key === 'dealerLongShortRatio'
        ? {
            markLine: {
              silent: true,
              symbol: 'none' as const,
              label: { formatter: '平衡 1.0', color: '#94a3b8', fontSize: 10 },
              lineStyle: { color: '#cbd5e1', type: 'dashed' as const, width: 1 },
              data: [{ yAxis: 1 }],
            },
          }
        : {}),
    }));
    return {
      animation: false,
      backgroundColor: 'transparent',
      grid: { left: 56, right: 56, top: 28, bottom: 52 },
      legend: { show: false },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross', label: { show: true } },
        valueFormatter: (value) => Number(value).toFixed(2),
      },
      xAxis: {
        type: 'time',
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: '#64748b', hideOverlap: true },
        splitLine: { show: false },
      },
      yAxis: [
        {
          type: 'value',
          name: '多空比',
          scale: true,
          nameTextStyle: { color: '#64748b', padding: [0, 0, 6, 0] },
          axisLabel: { color: '#64748b', formatter: (v: number) => v.toFixed(1) },
          splitLine: { lineStyle: { color: '#eef2f7' } },
        },
        {
          type: 'value',
          name: '净头寸/OI %',
          position: 'right',
          nameTextStyle: { color: '#64748b', padding: [0, 0, 6, 0] },
          axisLabel: { color: '#64748b', formatter: (v: number) => `${v.toFixed(0)}%` },
          splitLine: { show: false },
        },
      ],
      dataZoom: [{ type: 'inside', filterMode: 'none' }],
      series,
    };
  }, [rows, selected]);

  const toggle = (key: RatioKey) =>
    setSelected((current) =>
      current.includes(key) ? current.filter((k) => k !== key) : [...current, key],
    );

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-4 border-b pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <ChartNoAxesCombined className="h-4 w-4 text-primary" />
              多空比例统计
            </CardTitle>
            <CardDescription>每期 CFTC 报告的多空比与净头寸占比 · 一条虚线为多空平衡 1.0</CardDescription>
          </div>
          <Badge variant="secondary" className="font-mono text-[10px]">
            {rows.length} points
          </Badge>
        </div>
        <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Time range
            </div>
            <RangeToggle value={range} onChange={setRange} />
          </div>
          <Separator orientation="vertical" className="hidden h-14 lg:block" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Series
            </div>
            <div className="flex flex-wrap gap-2">
              {RATIO_SERIES.map((s) => (
                <div key={s.key} className="flex items-center space-x-2">
                  <Checkbox
                    id={`ratio-${s.key}`}
                    checked={selected.includes(s.key)}
                    onCheckedChange={() => toggle(s.key)}
                  />
                  <Label
                    htmlFor={`ratio-${s.key}`}
                    className="flex cursor-pointer items-center gap-1.5 text-xs font-normal text-muted-foreground"
                  >
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: s.color }} />
                    {s.label}
                  </Label>
                </div>
              ))}
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent className="px-5 pb-5 pt-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground">{assetLabel}</span>
          <span className="mr-auto">
            {rows.length ? `${rows[0].date} → ${rows[rows.length - 1].date}` : 'no data'}
          </span>
          {Number.isFinite(exchangeRatio) && (
            <Badge variant="outline" className="font-normal">
              交易所辅助 · {exchangeSource} 用户多空比 {exchangeRatio.toFixed(2)}
            </Badge>
          )}
        </div>
        <div className="h-[340px] w-full">
          {rows.length > 0 && selected.length > 0 ? (
            <ReactEChartsCore
              echarts={echarts}
              option={option}
              notMerge
              lazyUpdate
              style={{ height: '100%', width: '100%' }}
            />
          ) : (
            <div className="grid h-full place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">
              {selected.length === 0 ? 'Select at least one series.' : 'No data in this window.'}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function ConcentrationSubChart({ payload, asset }: Props) {
  const assetLabel = ASSETS.find((item) => item.key === asset)?.label ?? asset;
  const [range, setRange] = useState<RangeKey>('3Y');
  const [selected, setSelected] = useState<ConcKey[]>(DEFAULT_CONC);
  const rows = useWindowRows(payload, asset, range);

  const latest = rows.length ? rows[rows.length - 1] : null;
  const tradersTotal = latest ? num(latest.values.tradersTotal) : NaN;

  const option = useMemo<EChartsOption>(() => {
    const series = CONC_SERIES.filter((s) => selected.includes(s.key)).map((s) => ({
      name: s.label,
      type: 'line' as const,
      showSymbol: false,
      symbol: 'circle',
      symbolSize: 6,
      sampling: 'lttb' as const,
      lineStyle: { width: 1.6, color: s.color },
      itemStyle: { color: s.color },
      emphasis: { focus: 'series' as const },
      data: rows.map((row) => [row.date, num(row.values[s.key])]),
    }));
    return {
      animation: false,
      backgroundColor: 'transparent',
      grid: { left: 56, right: 28, top: 28, bottom: 52 },
      legend: { show: false },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross', label: { show: true } },
        valueFormatter: (value) => `${Number(value).toFixed(1)}%`,
      },
      xAxis: {
        type: 'time',
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: '#64748b', hideOverlap: true },
        splitLine: { show: false },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: 100,
        name: '占 OI %',
        nameTextStyle: { color: '#64748b', padding: [0, 0, 6, 0] },
        axisLabel: { color: '#64748b', formatter: (v: number) => `${v}%` },
        splitLine: { lineStyle: { color: '#eef2f7' } },
      },
      dataZoom: [{ type: 'inside', filterMode: 'none' }],
      series,
    };
  }, [rows, selected]);

  const toggle = (key: ConcKey) =>
    setSelected((current) =>
      current.includes(key) ? current.filter((k) => k !== key) : [...current, key],
    );

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-4 border-b pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers3 className="h-4 w-4 text-primary" />
              持仓集中度
            </CardTitle>
            <CardDescription>
              前 4 / 前 8 大交易者持仓占未平仓合约（OI）比例 · 占比上升＝筹码向头部集中，下降＝趋于分散
            </CardDescription>
          </div>
          <Badge variant="secondary" className="font-mono text-[10px]">
            {rows.length} points
          </Badge>
        </div>
        <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Time range
            </div>
            <RangeToggle value={range} onChange={setRange} />
          </div>
          <Separator orientation="vertical" className="hidden h-14 lg:block" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Series
            </div>
            <div className="flex flex-wrap gap-2">
              {CONC_SERIES.map((s) => (
                <div key={s.key} className="flex items-center space-x-2">
                  <Checkbox
                    id={`conc-${s.key}`}
                    checked={selected.includes(s.key)}
                    onCheckedChange={() => toggle(s.key)}
                  />
                  <Label
                    htmlFor={`conc-${s.key}`}
                    className="flex cursor-pointer items-center gap-1.5 text-xs font-normal text-muted-foreground"
                  >
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: s.color }} />
                    {s.label}
                  </Label>
                </div>
              ))}
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5 px-5 pb-5 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground">{assetLabel}</span>
          <span className="mr-auto">
            {rows.length ? `${rows[0].date} → ${rows[rows.length - 1].date}` : 'no data'}
          </span>
          {Number.isFinite(tradersTotal) && (
            <Badge variant="outline" className="font-normal">
              报告交易者总数 {Math.round(tradersTotal)}
            </Badge>
          )}
        </div>

        <div className="h-[300px] w-full">
          {rows.length > 0 && selected.length > 0 ? (
            <ReactEChartsCore
              echarts={echarts}
              option={option}
              notMerge
              lazyUpdate
              style={{ height: '100%', width: '100%' }}
            />
          ) : (
            <div className="grid h-full place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">
              {selected.length === 0 ? 'Select at least one series.' : 'No data in this window.'}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default function BtcAnalytics(props: Props) {
  return (
    <div className="space-y-5">
      <RatioSubChart {...props} />
      <ConcentrationSubChart {...props} />
    </div>
  );
}
