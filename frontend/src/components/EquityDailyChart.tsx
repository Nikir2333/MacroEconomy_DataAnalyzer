// A-share daily chart. Layout and controls mirror the FICC lower price panel:
// line / K-line toggle, 1Y / 3Y / 5Y ranges, and up to three subchart panes.
// CFTC Move is replaced by Volume; the remaining indicators are unchanged.

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
} from 'lightweight-charts';
import type { MouseEventParams } from 'lightweight-charts';
import { ChartBar, ChartCandlestick, ChartNoAxesCombined, Star } from 'lucide-react';
import { RANGES } from '@/config';
import { cutoffDate } from '@/lib/date';
import { computeIndicator, toPoints } from '@/lib/indicators';
import { cn } from '@/lib/utils';
import {
  EQUITY_INDICATORS,
  EQUITY_MAX_SUBCHARTS,
  useEquityChartStore,
  type EquityIndicatorId,
} from '@/store/equity-chart';
import { useWatchlistStore } from '@/store/watchlist';
import type {
  EquityDailyBar,
  EquityDailyPayload,
  IndicatorId,
  PriceBar,
  RangeKey,
} from '@/types';
import PriceVolumePairModal from '@/components/PriceVolumePairModal';
import { buildPriceVolumeRegime } from '../../../src/price-volume-regime';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

interface Props {
  payload: EquityDailyPayload;
}

interface HoverState {
  x: number;
  y: number;
  bar: EquityDailyBar;
}

const UP = '#16a34a';
const DOWN = '#ef4444';
const SERIES_COLORS: Record<string, string> = {
  rsi: '#7c3aed',
  macd: '#2563eb',
  signal: '#f59e0b',
  histogram: '#94a3b8',
  atr: '#0891b2',
  k: '#2563eb',
  d: '#f59e0b',
  adx: '#7c3aed',
};

const fmtVolume = (value: number) =>
  Math.round(value).toLocaleString('en-US');
const fmtTurnover = (value: number) =>
  value > 0 ? `${value.toFixed(2)}%` : '—';

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}

export default function EquityDailyChart({ payload }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<HoverState | null>(null);
  const [justAdded, setJustAdded] = useState(false);
  const [pairOpen, setPairOpen] = useState(false);
  const addStock = useWatchlistStore((state) => state.addStock);
  const isFavorite = useWatchlistStore((state) =>
    state.groups.some((group) => group.items.some((item) => item.code === payload.code)),
  );
  const chartType = useEquityChartStore((state) => state.chartType);
  const range = useEquityChartStore((state) => state.range);
  const selected = useEquityChartStore((state) => state.indicators);
  const setChartType = useEquityChartStore((state) => state.setChartType);
  const setRange = useEquityChartStore((state) => state.setRange);
  const setIndicators = useEquityChartStore((state) => state.setIndicators);
  const clearIndicators = useEquityChartStore((state) => state.clearIndicators);
  const showMa = useEquityChartStore((state) => state.showMa);

  const rows = useMemo(
    () => [...payload.rows].sort((a, b) => a.date.localeCompare(b.date)),
    [payload.rows],
  );
  const analysis = useMemo(
    () => (rows.length > 0 ? buildPriceVolumeRegime(rows) : []),
    [rows],
  );
  const latestBar = rows.length ? rows[rows.length - 1] : null;

  useEffect(() => {
    setJustAdded(false);
  }, [payload.code]);

  useEffect(() => {
    if (!justAdded) return;
    const timer = window.setTimeout(() => setJustAdded(false), 2000);
    return () => window.clearTimeout(timer);
  }, [justAdded]);

  const handleFavorite = () => {
    const ok = addStock({
      code: payload.code,
      name: payload.name,
      price: latestBar?.close ?? null,
      volume: latestBar?.volume ?? null,
      turnoverRate: latestBar?.turnoverRate ?? null,
      date: latestBar?.date ?? null,
    });
    if (ok) setJustAdded(true);
  };
  const indicatorRows = useMemo<PriceBar[]>(
    () => rows.map((bar) => ({ ...bar, asset: payload.code })),
    [rows, payload.code],
  );

  const years = RANGES.find((item) => item.key === range)?.years ?? 3;
  const visible = useMemo(() => {
    const latest = rows.length ? rows[rows.length - 1].date : '';
    const cutoff = latest ? cutoffDate(latest, years) : '';
    return cutoff ? rows.filter((bar) => bar.date >= cutoff) : rows;
  }, [rows, years]);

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

    const precision = rows.some((bar) => bar.close < 10) ? 4 : 2;
    const priceFormat = {
      type: 'price' as const,
      precision,
      minMove: 1 / 10 ** precision,
    };
    const volumeFormat = { type: 'price' as const, precision: 0, minMove: 1 };
    const oscillatorFormat = { type: 'price' as const, precision: 1, minMove: 0.1 };

    if (chartType === 'candlestick') {
      const series = chart.addSeries(CandlestickSeries, {
        upColor: UP,
        downColor: DOWN,
        borderVisible: false,
        wickUpColor: UP,
        wickDownColor: DOWN,
        priceFormat,
      });
      series.setData(
        visible.map((bar) => ({
          time: bar.date,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
        })),
      );
    } else {
      const series = chart.addSeries(LineSeries, {
        color: '#2563eb',
        lineWidth: 2,
        priceFormat,
        crosshairMarkerRadius: 3,
      });
      series.setData(visible.map((bar) => ({ time: bar.date, value: bar.close })));
    }

    const dates = visible.map((bar) => bar.date);
    const startIndex = rows.length - visible.length;
    let paneCursor = 1;

    for (const id of selected) {
      const paneIndex = paneCursor;
      paneCursor += 1;

      if (id === 'volume') {
        const series = chart.addSeries(
          HistogramSeries,
          { color: '#94a3b8', priceFormat: volumeFormat },
          paneIndex,
        );
        series.setData(
          visible.map((bar) => ({
            time: bar.date,
            value: bar.volume,
            color: bar.close >= bar.open ? UP : DOWN,
          })),
        );
        continue;
      }

      const definition = EQUITY_INDICATORS.find((item) => item.id === id);
      if (!definition) continue;
      const computed = computeIndicator(id as IndicatorId, indicatorRows, definition.params);
      for (const [key, values] of Object.entries(computed)) {
        const points = toPoints(dates, values.slice(startIndex));
        if (points.length === 0) continue;
        const isOscillator = ['rsi', 'stochastic', 'adx'].includes(id);
        const format = isOscillator ? oscillatorFormat : priceFormat;
        const color = SERIES_COLORS[key] ?? '#64748b';

        if (id === 'macd' && key === 'histogram') {
          const series = chart.addSeries(
            HistogramSeries,
            { color: SERIES_COLORS.histogram, priceFormat: format },
            paneIndex,
          );
          series.setData(
            points.map((point) => ({
              ...point,
              color: point.value >= 0 ? UP : DOWN,
            })),
          );
        } else {
          const series = chart.addSeries(
            LineSeries,
            { color, lineWidth: 2, priceFormat: format },
            paneIndex,
          );
          series.setData(points);
        }
      }
    }

    const barByDate = new Map(visible.map((bar) => [bar.date, bar]));
    const handleCrosshair = (param: MouseEventParams) => {
      if (!param.point || typeof param.time !== 'string') {
        setHover(null);
        return;
      }
      const bar = barByDate.get(param.time);
      setHover(bar ? { x: param.point.x, y: param.point.y, bar } : null);
    };
    chart.subscribeCrosshairMove(handleCrosshair);

    chart
      .panes()
      .forEach((pane, index) => pane.setHeight(index === 0 ? 320 : 120));
    chart.timeScale().fitContent();

    return () => {
      chart.unsubscribeCrosshairMove(handleCrosshair);
      setHover(null);
      chart.remove();
    };
  }, [chartType, rows, indicatorRows, visible, selected]);

  const chartHeight = 380 + selected.length * 130;
  const tooltipWidth = 250;
  const tooltipHeight = 210;
  const tooltipLeft = hover
    ? Math.max(
        8,
        hover.x > (containerRef.current?.clientWidth ?? 600) - tooltipWidth - 16
          ? hover.x - tooltipWidth - 12
          : hover.x + 12,
      )
    : 0;
  const tooltipTop = hover
    ? Math.max(
        8,
        hover.y > (containerRef.current?.clientHeight ?? 400) - tooltipHeight - 16
          ? hover.y - tooltipHeight - 12
          : hover.y + 12,
      )
    : 0;

  return (
    <>
    <Card className="overflow-hidden">
      <CardHeader className="gap-4 border-b pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <ChartBar className="h-4 w-4 text-primary" />
              Daily Price
            </CardTitle>
            <CardDescription>
              {payload.name} · {payload.code} · {payload.adjust}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="font-mono text-[10px]">
              DAILY
            </Badge>
            <Badge
              variant="outline"
              className="font-mono text-[10px] font-normal text-muted-foreground"
            >
              {visible.length} bars
            </Badge>
            <Button
              type="button"
              size="sm"
              variant={isFavorite ? 'secondary' : 'default'}
              disabled={isFavorite || !latestBar}
              onClick={handleFavorite}
              title="将当前标的加入自选股票池的默认分组"
              aria-label="加入收藏"
              className="h-8 text-xs"
            >
              <Star className={cn('mr-1.5 h-3.5 w-3.5', isFavorite && 'fill-current')} />
              {justAdded ? '已加入自选池' : isFavorite ? '已收藏' : '加入收藏'}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Chart
            </div>
            <ToggleGroup
              type="single"
              value={chartType}
              onValueChange={(value) => {
                if (value === 'line' || value === 'candlestick') setChartType(value);
              }}
              variant="outline"
              size="sm"
              className="justify-start"
            >
              <ToggleGroupItem value="line" aria-label="Close price line" className="px-3 text-xs">
                <ChartNoAxesCombined className="h-3.5 w-3.5" />
                Line
              </ToggleGroupItem>
              <ToggleGroupItem
                value="candlestick"
                aria-label="Candlestick chart"
                className="px-3 text-xs"
              >
                <ChartCandlestick className="h-3.5 w-3.5" />
                K-Line
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          <Separator orientation="vertical" className="hidden h-14 lg:block" />

          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Time range
            </div>
            <ToggleGroup
              type="single"
              value={range}
              onValueChange={(value) => {
                const next = RANGES.find((item) => item.key === value);
                if (next) setRange(next.key as RangeKey);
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

          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Subcharts
              </span>
              <span className="font-mono text-[10px] text-muted-foreground">
                {selected.length}/{EQUITY_MAX_SUBCHARTS}
              </span>
              {selected.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-5 px-1.5 text-[10px]"
                  onClick={clearIndicators}
                >
                  Clear
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ToggleGroup
                type="multiple"
                value={selected}
                onValueChange={(values) => {
                  const valid = values
                    .filter((value): value is EquityIndicatorId =>
                      EQUITY_INDICATORS.some((item) => item.id === value),
                    )
                    .slice(0, EQUITY_MAX_SUBCHARTS);
                  setIndicators(valid);
                }}
                variant="outline"
                size="sm"
                className="justify-start"
              >
                {EQUITY_INDICATORS.map((item) => (
                  <ToggleGroupItem
                    key={item.id}
                    value={item.id}
                    title={item.rationale}
                    disabled={selected.length >= EQUITY_MAX_SUBCHARTS && !selected.includes(item.id)}
                    className="px-2.5 text-[11px]"
                  >
                    {item.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPairOpen(true)}
                title="弹窗查看股价 K 线与 vv%、换手率配对图"
                className="h-8 px-2.5 text-[11px]"
              >
                <ChartCandlestick className="mr-1.5 h-3.5 w-3.5" />
                配对当前股票价量
              </Button>
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent className="px-5 pb-5 pt-4">
        <div className="mb-3 flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground">
            {payload.name} ({payload.code})
          </span>
          <span className="mr-auto">
            {visible.length ? `${visible[0].date} → ${visible[visible.length - 1].date}` : 'no data'}
          </span>
          <span>up green / down red · daily bars only</span>
        </div>
        <div className="relative w-full" style={{ height: chartHeight }}>
          {visible.length > 0 ? (
            <div ref={containerRef} className="h-full w-full" />
          ) : (
            <div className="grid h-full place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">
              No daily bars in this window.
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
                <span className="font-medium">{hover.bar.date}</span>
                <span className="text-muted-foreground">{payload.adjust}</span>
              </div>
              <DetailRow label="开盘" value={hover.bar.open.toFixed(2)} />
              <DetailRow label="最高" value={hover.bar.high.toFixed(2)} />
              <DetailRow label="最低" value={hover.bar.low.toFixed(2)} />
              <DetailRow label="收盘" value={hover.bar.close.toFixed(2)} />
              <div className="my-1.5 border-t" />
              <DetailRow label={`成交量 (${payload.volumeUnit})`} value={fmtVolume(hover.bar.volume)} />
              <DetailRow label="换手率" value={fmtTurnover(hover.bar.turnoverRate)} />
            </div>
          )}
        </div>
      </CardContent>
    </Card>
    {pairOpen && (
      <PriceVolumePairModal
        payload={payload}
        analysis={analysis}
        showMa={showMa}
        onClose={() => setPairOpen(false)}
      />
    )}
    </>
  );
}
