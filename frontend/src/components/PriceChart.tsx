// Lower chart: weekly OHLC rendered as either a close-price line or candlesticks,
// plus zero to three selectable subchart panes. Colours follow the international
// convention (up = green, down = red). Indicator selection is kept per asset in
// the persisted zustand store, so it survives reloads.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
} from "lightweight-charts";
import type { ISeriesApi, MouseEventParams } from "lightweight-charts";
import { ChartBar, ChartCandlestick, ChartNoAxesCombined } from "lucide-react";
import { ASSETS, RANGES } from "@/config";
import { cutoffDate } from "@/lib/date";
import {
  computeCftcPriceMove,
  type CftcPriceMovePoint,
} from "@/lib/cftc-price-move";
import { computeIndicator, toPoints } from "@/lib/indicators";
import { cn } from "@/lib/utils";
import {
  INDICATOR_CATALOG,
  MAX_SUBCHARTS,
  usePriceChartStore,
} from "@/store/price-chart";
import type { CategoryPayload, IndicatorId, PricePayload } from "@/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

interface Props {
  payload: PricePayload;
  positionPayload: CategoryPayload;
  asset: string;
}

interface HoverState {
  x: number;
  y: number;
  point: CftcPriceMovePoint;
}

const UP = "#16a34a";
const DOWN = "#ef4444";
const EMPTY_SELECTION: IndicatorId[] = [];

const SERIES_COLORS: Record<string, string> = {
  rsi: "#7c3aed",
  macd: "#2563eb",
  signal: "#f59e0b",
  histogram: "#94a3b8",
  atr: "#0891b2",
  k: "#2563eb",
  d: "#f59e0b",
  adx: "#7c3aed",
};

const fmtContracts = (value: number) =>
  `${value >= 0 ? "+" : ""}${value.toLocaleString("en-US", {
    maximumFractionDigits: 0,
  })}`;
const fmtPct = (value: number) =>
  `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;

function DetailRow({
  label,
  value,
  emphasis,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("font-mono", emphasis && "font-medium")}>
        {value}
      </span>
    </div>
  );
}

export default function PriceChart({ payload, positionPayload, asset }: Props) {
  const assetLabel = ASSETS.find((item) => item.key === asset)?.label ?? asset;
  const containerRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<HoverState | null>(null);
  const chartType = usePriceChartStore((state) => state.chartType);
  const range = usePriceChartStore((state) => state.range);
  const selected = usePriceChartStore(
    (state) => state.indicatorsByAsset[asset] ?? EMPTY_SELECTION
  );
  const setChartType = usePriceChartStore((state) => state.setChartType);
  const setRange = usePriceChartStore((state) => state.setRange);
  const setIndicatorsForAsset = usePriceChartStore(
    (state) => state.setIndicatorsForAsset
  );
  const clearIndicators = usePriceChartStore((state) => state.clearIndicators);

  const rows = useMemo(
    () =>
      payload.rows
        .filter((row) => row.asset === asset)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [payload.rows, asset]
  );

  const years = RANGES.find((item) => item.key === range)?.years ?? 3;
  const visible = useMemo(() => {
    const latest = rows.length ? rows[rows.length - 1].date : "";
    const cutoff = latest ? cutoffDate(latest, years) : "";
    return cutoff ? rows.filter((row) => row.date >= cutoff) : rows;
  }, [rows, years]);

  const movePoints = useMemo(
    () => computeCftcPriceMove(positionPayload, payload, asset),
    [positionPayload, payload, asset]
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container || visible.length === 0) return;

    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "#ffffff" },
        textColor: "#64748b",
        fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
      },
      grid: {
        vertLines: { color: "#eef2f7" },
        horzLines: { color: "#eef2f7" },
      },
      rightPriceScale: { borderColor: "#e2e8f0" },
      timeScale: {
        borderColor: "#e2e8f0",
        timeVisible: false,
        secondsVisible: false,
      },
      crosshair: { mode: CrosshairMode.Normal },
    });

    const pricePrecision = rows.some((row) => row.close < 10) ? 4 : 2;
    const priceFormat = {
      type: "price" as const,
      precision: pricePrecision,
      minMove: 1 / 10 ** pricePrecision,
    };
    const percentFormat = {
      type: "price" as const,
      precision: 2,
      minMove: 0.01,
    };
    const oscillatorFormat = {
      type: "price" as const,
      precision: 1,
      minMove: 0.1,
    };

    if (chartType === "candlestick") {
      const series = chart.addSeries(CandlestickSeries, {
        upColor: UP,
        downColor: DOWN,
        borderVisible: false,
        wickUpColor: UP,
        wickDownColor: DOWN,
        priceFormat,
      });
      series.setData(
        visible.map((row) => ({
          time: row.date,
          open: row.open,
          high: row.high,
          low: row.low,
          close: row.close,
        }))
      );
    } else {
      const series = chart.addSeries(LineSeries, {
        color: "#2563eb",
        lineWidth: 2,
        priceFormat,
        crosshairMarkerRadius: 3,
      });
      series.setData(
        visible.map((row) => ({ time: row.date, value: row.close }))
      );
    }

    const dates = visible.map((row) => row.date);
    const startIndex = rows.length - visible.length;
    let paneCursor = 1;
    let moveApi: ISeriesApi<"Histogram"> | null = null;
    let movePaneIndex: number | null = null;
    let moveByDate = new Map<string, CftcPriceMovePoint>();

    for (const id of selected) {
      const paneIndex = paneCursor;
      paneCursor += 1;
      const definition = INDICATOR_CATALOG.find((item) => item.id === id);
      if (!definition) continue;

      if (id === "cftcPriceMove") {
        const points = movePoints.filter((point) => point.date >= dates[0]);
        moveByDate = new Map(points.map((point) => [point.date, point]));
        if (points.length === 0) continue;

        moveApi = chart.addSeries(
          HistogramSeries,
          { color: "#94a3b8", priceFormat: percentFormat },
          paneIndex
        );
        movePaneIndex = paneIndex;
        moveApi.setData(
          points.map((point) => ({
            time: point.date,
            value: point.returnPct,
            color: point.returnPct >= 0 ? UP : DOWN,
          }))
        );
        continue;
      }

      const computed = computeIndicator(id, rows, definition.params);
      for (const [key, values] of Object.entries(computed)) {
        const points = toPoints(dates, values.slice(startIndex));
        if (points.length === 0) continue;
        const isOscillator = ["rsi", "stochastic", "adx"].includes(id);
        const format = isOscillator ? oscillatorFormat : priceFormat;
        const color = SERIES_COLORS[key] ?? "#64748b";

        if (id === "macd" && key === "histogram") {
          const series = chart.addSeries(
            HistogramSeries,
            { color: SERIES_COLORS.histogram, priceFormat: format },
            paneIndex
          );
          series.setData(
            points.map((point) => ({
              ...point,
              color: point.value >= 0 ? UP : DOWN,
            }))
          );
        } else {
          const series = chart.addSeries(
            LineSeries,
            { color, lineWidth: 2, priceFormat: format },
            paneIndex
          );
          series.setData(points);
        }
      }
    }

    const handleCrosshair = (param: MouseEventParams) => {
      // Only show the CFTC tooltip while the cursor is inside its own pane.
      if (
        !moveApi ||
        movePaneIndex === null ||
        param.paneIndex !== movePaneIndex ||
        !param.point ||
        !param.seriesData
      ) {
        setHover(null);
        return;
      }
      const datum = param.seriesData.get(moveApi) as
        | { time?: string | number }
        | undefined;
      const time = datum?.time;
      const point = typeof time === "string" ? moveByDate.get(time) : undefined;
      if (!point) {
        setHover(null);
        return;
      }
      setHover({ x: param.point.x, y: param.point.y, point });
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
  }, [chartType, rows, visible, selected, movePoints]);

  const chartHeight = 380 + selected.length * 130;
  const tooltipWidth = 292;
  const tooltipHeight = 320;
  const tooltipLeft = hover
    ? Math.max(
        8,
        hover.x > (containerRef.current?.clientWidth ?? 600) - tooltipWidth - 16
          ? hover.x - tooltipWidth - 12
          : hover.x + 12
      )
    : 0;
  const tooltipTop = hover
    ? Math.max(
        8,
        hover.y >
          (containerRef.current?.clientHeight ?? 400) - tooltipHeight - 16
          ? hover.y - tooltipHeight - 12
          : hover.y + 12
      )
    : 0;

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-4 border-b pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <ChartBar className="h-4 w-4 text-primary" />
              Weekly Price
            </CardTitle>
            <CardDescription>
              Independent OHLC payload · one bar per completed week
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="font-mono text-[10px]">
              WEEKLY
            </Badge>
            <Badge
              variant="outline"
              className="font-mono text-[10px] font-normal text-muted-foreground"
            >
              {visible.length} bars
            </Badge>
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
                if (value === "line" || value === "candlestick")
                  setChartType(value);
              }}
              variant="outline"
              size="sm"
              className="justify-start"
            >
              <ToggleGroupItem
                value="line"
                aria-label="Close price line"
                className="px-3 text-xs"
              >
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
                if (next) setRange(next.key);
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
                {selected.length}/{MAX_SUBCHARTS}
              </span>
              {selected.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-5 px-1.5 text-[10px]"
                  onClick={() => clearIndicators(asset)}
                >
                  Clear
                </Button>
              )}
            </div>
            <ToggleGroup
              type="multiple"
              value={selected}
              onValueChange={(values) => {
                const valid = values
                  .filter((value): value is IndicatorId =>
                    INDICATOR_CATALOG.some((item) => item.id === value)
                  )
                  .slice(0, MAX_SUBCHARTS);
                setIndicatorsForAsset(asset, valid);
              }}
              variant="outline"
              size="sm"
              className="justify-start"
            >
              {INDICATOR_CATALOG.map((item) => (
                <ToggleGroupItem
                  key={item.id}
                  value={item.id}
                  title={item.rationale}
                  disabled={
                    selected.length >= MAX_SUBCHARTS &&
                    !selected.includes(item.id)
                  }
                  className="px-2.5 text-[11px]"
                >
                  {item.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </div>
      </CardHeader>

      <CardContent className="px-5 pb-5 pt-4">
        <div className="mb-3 flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground">{assetLabel}</span>
          <span className="mr-auto">
            {visible.length
              ? `${visible[0].date} → ${visible[visible.length - 1].date}`
              : "no data"}
          </span>
          <span>up green / down red · weekly bars only</span>
        </div>
        <div className="relative w-full" style={{ height: chartHeight }}>
          {visible.length > 0 ? (
            <div ref={containerRef} className="h-full w-full" />
          ) : (
            <div className="grid h-full place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">
              No weekly price data in this window.
            </div>
          )}
          {hover && (
            <div
              className="pointer-events-none absolute z-20 rounded-lg border bg-popover p-3 text-[11px] text-popover-foreground shadow-md"
              style={{
                left: tooltipLeft,
                top: tooltipTop,
                width: tooltipWidth,
              }}
            >
              <div className="mb-2 flex items-center justify-between border-b pb-1.5">
                <span className="font-medium">{hover.point.date}</span>
                <span className="text-muted-foreground">CFTC Move</span>
              </div>
              <DetailRow label="CFTC 报告日" value={hover.point.reportDate} />
              <DetailRow
                label="周环比"
                value={fmtPct(hover.point.returnPct)}
                emphasis
              />
              <DetailRow
                label="周内振幅"
                value={fmtPct(hover.point.rangePct)}
              />
              <div className="my-1.5 border-t" />
              <DetailRow
                label={hover.point.labels.specLong}
                value={fmtContracts(hover.point.deltas.specLong)}
              />
              <DetailRow
                label={hover.point.labels.specShort}
                value={fmtContracts(hover.point.deltas.specShort)}
              />
              <DetailRow
                label={hover.point.labels.hedgeLong}
                value={fmtContracts(hover.point.deltas.hedgeLong)}
              />
              <DetailRow
                label={hover.point.labels.hedgeShort}
                value={fmtContracts(hover.point.deltas.hedgeShort)}
              />
              <div className="my-1.5 border-t" />
              <DetailRow
                label="多头总持仓 Δ"
                value={fmtContracts(hover.point.deltas.totalLong)}
              />
              <DetailRow
                label="空头总持仓 Δ"
                value={fmtContracts(hover.point.deltas.totalShort)}
              />
              <DetailRow
                label={hover.point.labels.specTotal}
                value={fmtContracts(hover.point.deltas.specTotal)}
              />
              <DetailRow
                label={hover.point.labels.hedgeTotal}
                value={fmtContracts(hover.point.deltas.hedgeTotal)}
              />
              <div className="mt-2 space-y-0.5 text-[10px] leading-tight text-muted-foreground">
                <div>1. 价格取报告日前一个周五收盘的周线；CFTC 数据取每周二持仓快照。</div>
                <div>2. 基期为本周二 CFTC 对上周五 Price 收盘周线。</div>
                <div>3. 持仓 Δ 为本期 CFTC 报告对上一期，故最新一期 PriceChart 没有数据，作描述性统计。</div>
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
