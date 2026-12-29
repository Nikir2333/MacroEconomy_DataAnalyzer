// Modal pairing the stock price chart (candlestick + volume, Chinese red-up /
// green-down convention) with the custom vv% and turnover panes. All panes
// share one time axis and the same visible window as the main chart.

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
} from 'lightweight-charts';
import type { MouseEventParams } from 'lightweight-charts';
import { ChartCandlestick, X } from 'lucide-react';
import type { PVRow } from '../../../src/price-volume-regime';
import { RANGES } from '@/config';
import { cutoffDate } from '@/lib/date';
import { cn } from '@/lib/utils';
import { useEquityChartStore } from '@/store/equity-chart';
import type { EquityDailyPayload } from '@/types';
import { Badge } from '@/components/ui/badge';

interface Props {
  payload: EquityDailyPayload;
  analysis: PVRow[];
  showMa: boolean;
  onClose: () => void;
}

interface HoverState {
  x: number;
  y: number;
  row: PVRow;
}

const UP = '#ef4444'; // 中国习惯：红涨
const DOWN = '#16a34a'; // 中国习惯：绿跌
const BLUE = '#2563eb';
const AMBER = '#d97706';
const CYAN = '#06b6d4';
const GREEN = '#16a34a';
const GRAY = '#94a3b8';

const fmt = (value: number | null, digits = 2) =>
  value === null || !Number.isFinite(value) ? '—' : value.toFixed(digits);
const sig4 = (value: number | null) =>
  value === null || !Number.isFinite(value)
    ? '—'
    : Number(value.toPrecision(4)).toString();

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}

function linePoints(rows: PVRow[], get: (row: PVRow) => number | null) {
  const out: { time: string; value: number }[] = [];
  for (const row of rows) {
    const value = get(row);
    if (value !== null && Number.isFinite(value)) out.push({ time: row.date, value });
  }
  return out;
}

export default function PriceVolumePairModal({
  payload,
  analysis,
  showMa,
  onClose,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<HoverState | null>(null);
  const range = useEquityChartStore((state) => state.range);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const barByDate = useMemo(
    () => new Map(payload.rows.map((bar) => [bar.date, bar])),
    [payload.rows],
  );

  const years = RANGES.find((item) => item.key === range)?.years ?? 3;
  const visible = useMemo(() => {
    if (!analysis.length) return [];
    const latest = analysis[analysis.length - 1].date;
    const cutoff = cutoffDate(latest, years);
    const startIndex = analysis.findIndex((row) => row.date >= cutoff);
    return startIndex < 0 ? [] : analysis.slice(startIndex);
  }, [analysis, years]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || visible.length === 0) return;

    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#ffffff' },
        textColor: '#64748b',
        fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
      },
      grid: { vertLines: { color: '#eef2f7' }, horzLines: { color: '#eef2f7' } },
      rightPriceScale: { borderColor: '#e2e8f0' },
      timeScale: {
        borderColor: '#e2e8f0',
        timeVisible: false,
        secondsVisible: false,
      },
      crosshair: { mode: CrosshairMode.Normal },
    });

    const precision = payload.rows.some((bar) => bar.close < 10) ? 4 : 2;
    const priceFormat = {
      type: 'price' as const,
      precision,
      minMove: 1 / 10 ** precision,
    };
    const volumeFormat = { type: 'price' as const, precision: 0, minMove: 1 };
    const valueFormat = { type: 'price' as const, precision: 2, minMove: 0.01 };

    // Pane 0: 股价 K 线
    const candleSeries = chart.addSeries(
      CandlestickSeries,
      {
        upColor: UP,
        downColor: DOWN,
        borderVisible: false,
        wickUpColor: UP,
        wickDownColor: DOWN,
        priceFormat,
      },
      0,
    );
    candleSeries.setData(
      visible.map((row) => {
        const bar = barByDate.get(row.date);
        return {
          time: row.date,
          open: bar?.open ?? row.close,
          high: bar?.high ?? row.close,
          low: bar?.low ?? row.close,
          close: row.close,
        };
      }),
    );
    const lastRow = visible[visible.length - 1];
    candleSeries.createPriceLine({
      price: lastRow.close,
      color: DOWN,
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      axisLabelVisible: true,
      title: '',
    });

    // Pane 1: 成交量（保留副图表，红涨绿跌）
    const volSeries = chart.addSeries(
      HistogramSeries,
      { color: GRAY, priceFormat: volumeFormat },
      1,
    );
    volSeries.setData(
      visible.map((row) => {
        const bar = barByDate.get(row.date);
        return {
          time: row.date,
          value: row.volume,
          color: row.close >= (bar?.open ?? row.close) ? UP : DOWN,
        };
      }),
    );
    volSeries.createPriceLine({
      price: lastRow.volume,
      color: DOWN,
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      axisLabelVisible: true,
      title: '',
    });

    // Pane 2: vv% 与历史均值（可选 30MA / 60MA）
    const vvSeries = chart.addSeries(
      LineSeries,
      { color: BLUE, lineWidth: 2, priceFormat: valueFormat, crosshairMarkerRadius: 3 },
      2,
    );
    vvSeries.setData(linePoints(visible, (r) => r.vvPct));
    const vvMeanSeries = chart.addSeries(
      LineSeries,
      {
        color: GRAY,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceFormat: valueFormat,
      },
      2,
    );
    vvMeanSeries.setData(linePoints(visible, (r) => r.vvHistMean));
    if (showMa) {
      const ma30Series = chart.addSeries(
        LineSeries,
        {
          color: CYAN,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceFormat: valueFormat,
        },
        2,
      );
      ma30Series.setData(linePoints(visible, (r) => r.ma30));
      const ma60Series = chart.addSeries(
        LineSeries,
        {
          color: GREEN,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceFormat: valueFormat,
        },
        2,
      );
      ma60Series.setData(linePoints(visible, (r) => r.ma60));
    }

    // Pane 3: 换手率与历史均值
    const turnSeries = chart.addSeries(
      LineSeries,
      { color: AMBER, lineWidth: 2, priceFormat: valueFormat, crosshairMarkerRadius: 3 },
      3,
    );
    turnSeries.setData(linePoints(visible, (r) => r.turnoverRate));
    const turnMeanSeries = chart.addSeries(
      LineSeries,
      {
        color: GRAY,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceFormat: valueFormat,
      },
      3,
    );
    turnMeanSeries.setData(linePoints(visible, (r) => r.turnoverHistMean));

    const visibleByDate = new Map(visible.map((row) => [row.date, row]));
    const handleCrosshair = (param: MouseEventParams) => {
      if (!param.point || typeof param.time !== 'string') {
        setHover(null);
        return;
      }
      const row = visibleByDate.get(param.time);
      setHover(row ? { x: param.point.x, y: param.point.y, row } : null);
    };
    chart.subscribeCrosshairMove(handleCrosshair);

    const weights = [6, 2, 2.5, 2];
    chart
      .panes()
      .forEach((pane, index) => pane.setStretchFactor(weights[index] ?? 2));
    chart.timeScale().fitContent();

    return () => {
      chart.unsubscribeCrosshairMove(handleCrosshair);
      setHover(null);
      chart.remove();
    };
  }, [visible, barByDate, showMa, payload.rows]);

  const tooltipHeight = 260;
  const tooltipWidth = 250;
  const tooltipLeft = hover
    ? Math.max(
        8,
        hover.x > (containerRef.current?.clientWidth ?? 900) - tooltipWidth - 16
          ? hover.x - tooltipWidth - 12
          : hover.x + 12,
      )
    : 0;
  const tooltipTop = hover
    ? Math.max(
        8,
        hover.y > (containerRef.current?.clientHeight ?? 700) - tooltipHeight - 16
          ? hover.y - tooltipHeight - 12
          : hover.y + 12,
      )
    : 0;

  const hoverBar = hover ? barByDate.get(hover.row.date) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="配对当前股票价量"
    >
      <div
        className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border bg-background shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-base font-semibold">
              <ChartCandlestick className="h-4 w-4 text-primary" />
              配对当前股票价量
            </div>
            <div className="text-xs text-muted-foreground">
              {payload.name} · {payload.code} · {payload.adjust} · 与主图同步的 {range} 窗口
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="font-mono text-[10px]">
              {visible.length} bars
            </Badge>
            <Badge variant="outline" className="text-[10px] font-normal">
              红涨绿跌 · 时间轴对齐
            </Badge>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭弹窗"
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 flex-col overflow-auto px-5 pb-5 pt-4">
          <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-muted-foreground">
            <span>股价 K 线</span>
            <span>成交量</span>
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-4" style={{ background: BLUE }} /> vv%
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-4" style={{ background: AMBER }} /> 换手率
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className="h-0.5 w-4 border-t border-dashed"
                style={{ borderColor: GRAY }}
              />{" "}
              历史均值
            </span>
          </div>

          <div className="relative w-full" style={{ height: 680 }}>
            {visible.length > 0 ? (
              <div ref={containerRef} className="h-full w-full" />
            ) : (
              <div className="grid h-full place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">
                当前窗口无价量数据。
              </div>
            )}
            {hover && (
              <div
                className={cn(
                  'pointer-events-none absolute z-20 rounded-lg border bg-popover p-3',
                  'text-[11px] text-popover-foreground shadow-md',
                )}
                style={{ left: tooltipLeft, top: tooltipTop, width: tooltipWidth }}
              >
                <div className="mb-2 flex items-center justify-between border-b pb-1.5">
                  <span className="font-medium">{hover.row.date}</span>
                  <span className="text-muted-foreground">{payload.adjust}</span>
                </div>
                {hoverBar && (
                  <>
                    <DetailRow label="开盘" value={fmt(hoverBar.open)} />
                    <DetailRow label="最高" value={fmt(hoverBar.high)} />
                    <DetailRow label="最低" value={fmt(hoverBar.low)} />
                    <DetailRow label="收盘" value={fmt(hoverBar.close)} />
                    <div className="my-1.5 border-t" />
                    <DetailRow label="成交量" value={hover.row.volume.toLocaleString()} />
                  </>
                )}
                <div className="my-1.5 border-t" />
                <DetailRow label="value%" value={fmt(hover.row.valuePct === null ? null : hover.row.valuePct * 100)} />
                <DetailRow label="vv%" value={sig4(hover.row.vvPct)} />
                <DetailRow label="vv% 历史均值" value={sig4(hover.row.vvHistMean)} />
                {showMa && (
                  <>
                    <DetailRow label="30MA" value={sig4(hover.row.ma30)} />
                    <DetailRow label="60MA" value={sig4(hover.row.ma60)} />
                  </>
                )}
                <div className="my-1.5 border-t" />
                <DetailRow label="换手率" value={fmt(hover.row.turnoverRate)} />
                <DetailRow label="换手率历史均值" value={fmt(hover.row.turnoverHistMean)} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
