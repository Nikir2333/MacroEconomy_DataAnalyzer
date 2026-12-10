// Main chart: a full weekly line chart. The X axis is a real time axis with a
// mutually exclusive 1Y / 3Y / 5Y window; each selectable metric is a primary
// series (not a sub-chart indicator). ECharts auto-scales the Y axis to the
// maximum of the visible series so every selected line fits the plot.

import { useMemo } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import {
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsOption } from 'echarts';
import type { CategoryPayload, RangeKey } from '../types';
import { METRICS, RANGES } from '../config';

// Register only the pieces the chart uses. This keeps the production bundle far
// smaller than importing the full `echarts` package.
echarts.use([LineChart, GridComponent, TooltipComponent, DataZoomComponent, CanvasRenderer]);

interface Props {
  payload: CategoryPayload;
  asset: string;
  range: RangeKey;
  selected: string[];
  onToggleMetric: (key: string) => void;
  onRangeChange: (range: RangeKey) => void;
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
  selected,
  onToggleMetric,
  onRangeChange,
}: Props) {
  // Rows are sorted ascending and filtered to the chosen window. The window is
  // anchored on the latest report date in the asset, not the wall clock, so the
  // chart stays populated even if the collector was not run this week.
  const rows = payload.rows
    .filter((row) => row.asset === asset)
    .sort((a, b) => a.date.localeCompare(b.date));

  const latest = rows.length ? rows[rows.length - 1].date : '';
  const years = RANGES.find((item) => item.key === range)?.years ?? 1;
  const cutoff = latest ? cutoffDate(latest, years) : '';
  const visible = cutoff ? rows.filter((row) => row.date >= cutoff) : rows;

  const option = useMemo<EChartsOption>(() => {
    const series = METRICS.filter((metric) => selected.includes(metric.key)).map((metric) => ({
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
      grid: { left: 72, right: 28, top: 48, bottom: 56 },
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
  }, [visible, selected]);

  return (
    <section className="chart-panel">
      <div className="chart-toolbar">
        <div className="toolbar-block">
          <span className="toolbar-label">Time range</span>
          <div className="range-toggle" role="group" aria-label="Time range">
            {RANGES.map((item) => (
              <button
                key={item.key}
                type="button"
                className={range === item.key ? 'range-btn active' : 'range-btn'}
                onClick={() => onRangeChange(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="toolbar-block metric-block">
          <span className="toolbar-label">Series</span>
          <div className="metric-toggles">
            {METRICS.map((metric) => {
              const checked = selected.includes(metric.key);
              return (
                <label key={metric.key} className={`metric-chip${checked ? ' checked' : ''}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleMetric(metric.key)}
                  />
                  <span className="chip-swatch" style={{ backgroundColor: metric.color }} />
                  {metric.label}
                </label>
              );
            })}
          </div>
        </div>
      </div>

      <div className="chart-meta">
        {visible.length} weekly points · {visible.length ? `${visible[0].date} → ${visible[visible.length - 1].date}` : 'no data'}
      </div>

      <div className="chart-canvas">
        {visible.length > 0 && selected.length > 0 ? (
          <ReactEChartsCore
            echarts={echarts}
            option={option}
            notMerge
            lazyUpdate
            style={{ height: '100%', width: '100%' }}
          />
        ) : (
          <div className="chart-placeholder">
            {selected.length === 0 ? 'Select at least one series.' : 'No data in this window.'}
          </div>
        )}
      </div>
    </section>
  );
}
