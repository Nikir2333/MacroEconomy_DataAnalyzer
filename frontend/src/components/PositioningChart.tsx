// Weekly CFTC line chart built with ECharts and wrapped in shadcn/ui surface and
// controls. Used twice per asset page: once for the active report family and
// once for the retained Legacy COT, each with its own series selection so the
// two taxonomies are never mixed on one chart.

import { useMemo } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, DataZoomComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsOption } from 'echarts';
import { LineChart as LineChartIcon } from 'lucide-react';
import type { CategoryPayload, MetricDef, RangeKey } from '@/types';
import { ASSETS, RANGES } from '@/config';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

// Register only the pieces the chart uses to keep the bundle small.
echarts.use([LineChart, GridComponent, TooltipComponent, DataZoomComponent, CanvasRenderer]);

interface Props {
  payload: CategoryPayload;
  asset: string;
  range: RangeKey;
  metrics: MetricDef[];
  selected: string[];
  onToggleMetric: (key: string) => void;
  /** Only the primary chart exposes the range control; the secondary chart follows it. */
  onRangeChange?: (range: RangeKey) => void;
  title: string;
  description: string;
  height?: number;
}

/** Return the date `years` before `iso`, keeping ISO yyyy-mm-dd form. */
function cutoffDate(iso: string, years: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date.toISOString().slice(0, 10);
}

export default function PositioningChart({
  payload,
  asset,
  range,
  metrics,
  selected,
  onToggleMetric,
  onRangeChange,
  title,
  description,
  height = 460,
}: Props) {
  const assetLabel = ASSETS.find((item) => item.key === asset)?.label ?? asset;

  // Rows are sorted ascending and filtered to the chosen window. The window is
  // anchored on the latest report date in the asset, not the wall clock.
  const rows = useMemo(
    () =>
      payload.rows
        .filter((row) => row.asset === asset)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [payload.rows, asset],
  );

  const latest = rows.length ? rows[rows.length - 1].date : '';
  const years = RANGES.find((item) => item.key === range)?.years ?? 1;
  const cutoff = latest ? cutoffDate(latest, years) : '';
  const visible = cutoff ? rows.filter((row) => row.date >= cutoff) : rows;

  const option = useMemo<EChartsOption>(() => {
    const series = metrics.filter((metric) => selected.includes(metric.key)).map((metric) => ({
      name: metric.label,
      type: 'line' as const,
      showSymbol: false,
      symbol: 'circle',
      symbolSize: 6,
      sampling: 'lttb' as const,
      lineStyle: { width: 1.6, color: metric.color },
      itemStyle: { color: metric.color },
      emphasis: { focus: 'series' as const },
      data: visible.map((row) => [row.date, metric.resolve(row.values)]),
    }));

    return {
      animation: false,
      backgroundColor: 'transparent',
      grid: { left: 72, right: 28, top: 28, bottom: 52 },
      legend: { show: false },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross', label: { show: true } },
        valueFormatter: (value) => Number(value).toLocaleString('en-US'),
      },
      xAxis: {
        type: 'time',
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: '#64748b', hideOverlap: true },
        splitLine: { show: false },
      },
      yAxis: {
        type: 'value',
        scale: false,
        name: 'Contracts',
        nameTextStyle: { color: '#64748b', padding: [0, 0, 6, 0] },
        axisLabel: {
          color: '#64748b',
          formatter: (value: number) => value.toLocaleString('en-US'),
        },
        splitLine: { lineStyle: { color: '#eef2f7' } },
      },
      dataZoom: [{ type: 'inside', filterMode: 'none' }],
      series,
    };
  }, [visible, selected, metrics]);

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-4 border-b pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <LineChartIcon className="h-4 w-4 text-primary" />
              {title}
            </CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
          <Badge variant="secondary" className="font-mono text-[10px]">
            {visible.length} points
          </Badge>
        </div>

        <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
          {onRangeChange && (
            <>
              <div className="space-y-2">
                <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Time range
                </div>
                <ToggleGroup
                  type="single"
                  value={range}
                  onValueChange={(value) => {
                    const next = RANGES.find((item) => item.key === value);
                    if (next) onRangeChange(next.key);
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
              </div>
              <Separator orientation="vertical" className="hidden h-14 lg:block" />
            </>
          )}

          <div className="min-w-0 flex-1 space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Series
            </div>
            <div className="flex flex-wrap gap-2">
              {metrics.map((metric) => {
                const id = `metric-${title.replace(/\s+/g, '-').toLowerCase()}-${metric.key}`;
                const checked = selected.includes(metric.key);
                return (
                  <div key={metric.key} className="flex items-center space-x-2">
                    <Checkbox
                      id={id}
                      checked={checked}
                      onCheckedChange={() => onToggleMetric(metric.key)}
                    />
                    <Label
                      htmlFor={id}
                      className="flex cursor-pointer items-center gap-1.5 text-xs font-normal text-muted-foreground"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-[3px]"
                        style={{ backgroundColor: metric.color }}
                      />
                      {metric.label}
                    </Label>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent className="px-5 pb-5 pt-4">
        <div className="mb-3 flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground">{assetLabel}</span>
          <span className="mr-auto">
            {visible.length ? `${visible[0].date} → ${visible[visible.length - 1].date}` : 'no data'}
          </span>
          <span>{selected.filter((key) => metrics.some((m) => m.key === key)).length} series visible</span>
        </div>

        <div className="w-full" style={{ height }}>
          {visible.length > 0 && selected.length > 0 ? (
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
