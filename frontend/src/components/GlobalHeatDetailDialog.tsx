// Expanded detail chart for a single overseas-heat sparkline.
// Clicking a mini sparkline in GlobalHeatPanel opens this modal with the full
// rolling series (Google Trends 30d / Reddit 7d), axes, hover tooltip and
// summary stats. Purely presentational — reads the same static payload.

import { useEffect, useMemo } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import {
  AxisPointerComponent,
  GridComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsOption } from 'echarts';
import { AlertTriangle, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { GlobalHeatPoint, GlobalHeatSeries, GlobalHeatSource } from '@/types';

echarts.use([
  LineChart,
  GridComponent,
  TooltipComponent,
  AxisPointerComponent,
  MarkLineComponent,
  CanvasRenderer,
]);

export interface GlobalHeatDetailSelection {
  keyword: string;
  source: GlobalHeatSource;
  query: string;
  series: GlobalHeatSeries;
  windowDays: number;
}

const SOURCE_COLOR: Record<GlobalHeatSource, string> = {
  google_trends: '#2563eb',
  reddit: '#ea580c',
};

function formatValue(value: number, source: GlobalHeatSource): string {
  return source === 'reddit' ? `${Math.round(value)} 帖` : value.toFixed(1);
}

export default function GlobalHeatDetailDialog({
  selection,
  onClose,
}: {
  selection: GlobalHeatDetailSelection | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!selection) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selection, onClose]);

  const stats = useMemo(() => {
    const points: GlobalHeatPoint[] = selection?.series.points ?? [];
    if (points.length === 0) return null;
    const values = points.map((p) => p.value);
    const first = values[0];
    const last = values[values.length - 1];
    const min = Math.min(...values);
    const max = Math.max(...values);
    const avg = values.reduce((sum, v) => sum + v, 0) / values.length;
    const delta = first > 0 ? ((last - first) / first) * 100 : null;
    return { first, last, min, max, avg, delta };
  }, [selection]);

  if (!selection) return null;

  const { keyword, source, query, series, windowDays } = selection;
  const points = series.points;
  const color = SOURCE_COLOR[source];
  const sourceLabel = source === 'google_trends' ? 'Google Trends · 0–100 相对热度' : 'Reddit · 匹配帖数';
  const deltaColor =
    stats?.delta === null || stats?.delta === undefined || Math.abs(stats.delta) < 0.05
      ? 'text-muted-foreground'
      : stats.delta > 0
        ? 'text-red-600 dark:text-red-400'
        : 'text-green-600 dark:text-green-400';

  const option: EChartsOption = {
    animation: false,
    grid: { left: 48, right: 22, top: 24, bottom: 36 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#0f172a',
      borderWidth: 0,
      textStyle: { color: '#f8fafc', fontSize: 12 },
      axisPointer: { type: 'line', lineStyle: { color: '#94a3b8', type: 'dashed' } },
      formatter: (params: unknown) => {
        const list = Array.isArray(params) ? params : [params];
        const item = list[0] as { dataIndex?: number } | undefined;
        const point = points[item?.dataIndex ?? -1];
        if (!point) return '';
        return `<div style="font-weight:600">${point.date}</div><div>${sourceLabel}：<b>${formatValue(point.value, source)}</b></div>`;
      },
    },
    xAxis: {
      type: 'category',
      data: points.map((p) => p.date),
      axisLabel: {
        formatter: (value: string) => value.slice(5),
        color: '#64748b',
        fontSize: 10,
        hideOverlap: true,
      },
      axisLine: { lineStyle: { color: '#cbd5e1' } },
      axisTick: { show: false },
      boundaryGap: false,
    },
    yAxis: {
      type: 'value',
      name: source === 'reddit' ? '帖数' : '相对热度',
      nameTextStyle: { color: '#64748b', fontSize: 10, align: 'right' },
      axisLabel: { color: '#64748b', fontSize: 10 },
      splitLine: { lineStyle: { color: '#e2e8f0', type: 'dashed' } },
      scale: source !== 'reddit',
    },
    series: [
      {
        type: 'line',
        name: sourceLabel,
        data: points.map((p) => p.value),
        smooth: false,
        symbol: 'circle',
        symbolSize: points.length > 14 ? 4 : 6,
        lineStyle: { color, width: 2 },
        itemStyle: { color },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: source === 'google_trends' ? 'rgba(37,99,235,0.20)' : 'rgba(234,88,12,0.20)' },
            { offset: 1, color: 'rgba(255,255,255,0)' },
          ]),
        },
        markLine: stats
          ? {
              silent: true,
              symbol: 'none',
              label: {
                formatter: `均值 ${formatValue(stats.avg, source)}`,
                position: 'insideEndTop',
                color: '#64748b',
                fontSize: 10,
              },
              lineStyle: { color: '#94a3b8', type: 'dashed', width: 1 },
              data: [{ yAxis: stats.avg }],
            }
          : undefined,
      },
    ],
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${keyword} ${sourceLabel} 近 ${windowDays} 天详情`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl rounded-lg border bg-background shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold">{keyword}</h3>
              <Badge variant="secondary" className="text-[10px]">
                {sourceLabel}
              </Badge>
              <Badge variant="outline" className="text-[10px]">
                近 {windowDays} 天
              </Badge>
            </div>
            <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
              {query} · 共 {points.length} 个完整自然日（UTC，截至昨日）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭详情"
            className="rounded p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 py-4">
          {stats && (
            <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-[11px]">
              <div>
                <span className="text-muted-foreground">最新 </span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatValue(stats.last, source)}
                </span>
                <span className="ml-1 text-muted-foreground">({points.at(-1)?.date})</span>
              </div>
              <div>
                <span className="text-muted-foreground">区间变化 </span>
                {stats.delta !== null && (
                  <span className={`font-mono font-semibold tabular-nums ${deltaColor}`}>
                    {stats.delta > 0 ? '+' : ''}
                    {stats.delta.toFixed(1)}%
                  </span>
                )}
              </div>
              <div>
                <span className="text-muted-foreground">最高 / 最低 </span>
                <span className="font-mono tabular-nums">
                  {formatValue(stats.max, source)} / {formatValue(stats.min, source)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">均值 </span>
                <span className="font-mono tabular-nums">{formatValue(stats.avg, source)}</span>
              </div>
            </div>
          )}

          <ReactEChartsCore
            echarts={echarts}
            option={option}
            notMerge
            style={{ height: 340, width: '100%' }}
          />

          {series.error && (
            <p className="mt-2 flex items-start gap-1.5 rounded bg-amber-500/10 px-2 py-1.5 text-[10px] text-amber-700 dark:text-amber-300">
              <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
              <span>{series.error}</span>
            </p>
          )}
          <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
            说明：{source === 'google_trends'
              ? 'Google Trends 为美国区 0–100 相对热度，每次请求按所选窗口重新归一化，不同词之间不宜直接比较绝对值；'
              : 'Reddit 为指定财经版块近 7 天标题匹配帖数，按 UTC 自然日分桶；'}
            仅本地滚动保留，不做 Excel 或长期归档。
          </p>
        </div>
      </div>
    </div>
  );
}
