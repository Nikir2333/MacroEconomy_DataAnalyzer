// Minimal vv% + turnover chart for the A-share daily page.
// The calculation is imported from the Node engine so the browser view shares
// exactly the same point-in-time logic. Two stacked panes share one time axis:
// vv% (with its historical mean) and turnover rate (with its historical mean).

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  createChart,
} from "lightweight-charts";
import type { MouseEventParams } from "lightweight-charts";
import { ChartNoAxesCombined } from "lucide-react";
import {
  buildPriceVolumeRegime,
  type PVRow,
} from "../../../src/price-volume-regime";
import { RANGES } from "@/config";
import { cutoffDate } from "@/lib/date";
import { cn } from "@/lib/utils";
import { useEquityChartStore } from "@/store/equity-chart";
import type { EquityDailyPayload } from "@/types";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface Props {
  payload: EquityDailyPayload;
}

interface HoverState {
  x: number;
  y: number;
  row: PVRow;
}

const BLUE = "#2563eb";
const AMBER = "#d97706";
const GRAY = "#94a3b8";

const fmt = (value: number | null, digits = 2) =>
  value === null || !Number.isFinite(value) ? "—" : value.toFixed(digits);
const sig4 = (value: number | null) =>
  value === null || !Number.isFinite(value)
    ? "—"
    : Number(value.toPrecision(4)).toString();

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}

function linePoints(
  rows: PVRow[],
  get: (row: PVRow) => number | null
): { time: string; value: number }[] {
  const out: { time: string; value: number }[] = [];
  for (const row of rows) {
    const value = get(row);
    if (value !== null && Number.isFinite(value))
      out.push({ time: row.date, value });
  }
  return out;
}

export default function ValueVolumeChart({ payload }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<HoverState | null>(null);
  const range = useEquityChartStore((state) => state.range);

  const rows = useMemo(
    () => [...payload.rows].sort((a, b) => a.date.localeCompare(b.date)),
    [payload.rows]
  );

  const analysis = useMemo(
    () => (rows.length > 0 ? buildPriceVolumeRegime(rows) : []),
    [rows]
  );

  const years = RANGES.find((item) => item.key === range)?.years ?? 3;
  const visible = useMemo(() => {
    if (!analysis.length) return [];
    const latest = rows.length ? rows[rows.length - 1].date : "";
    const cutoff = latest ? cutoffDate(latest, years) : "";
    const startIndex = cutoff ? rows.findIndex((bar) => bar.date >= cutoff) : 0;
    const from = startIndex < 0 ? rows.length : startIndex;
    return analysis.slice(from);
  }, [analysis, rows, years]);

  const latest = visible.length ? visible[visible.length - 1] : null;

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

    const priceFormat = { type: "price" as const, precision: 2, minMove: 0.01 };

    // Pane 0: vv% 与历史均值
    const vvSeries = chart.addSeries(
      LineSeries,
      { color: BLUE, lineWidth: 2, priceFormat, crosshairMarkerRadius: 3 },
      0
    );
    vvSeries.setData(linePoints(visible, (r) => r.vvPct));
    const vvMeanSeries = chart.addSeries(
      LineSeries,
      {
        color: GRAY,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceFormat,
        crosshairMarkerRadius: 2,
      },
      0
    );
    vvMeanSeries.setData(linePoints(visible, (r) => r.vvHistMean));

    // Pane 1: 换手率(%) 与历史均值
    const turnSeries = chart.addSeries(
      LineSeries,
      { color: AMBER, lineWidth: 2, priceFormat, crosshairMarkerRadius: 3 },
      1
    );
    turnSeries.setData(linePoints(visible, (r) => r.turnoverRate));
    const turnMeanSeries = chart.addSeries(
      LineSeries,
      {
        color: GRAY,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceFormat,
        crosshairMarkerRadius: 2,
      },
      1
    );
    turnMeanSeries.setData(linePoints(visible, (r) => r.turnoverHistMean));

    const rowByDate = new Map(visible.map((row) => [row.date, row]));
    const handleCrosshair = (param: MouseEventParams) => {
      if (!param.point || typeof param.time !== "string") {
        setHover(null);
        return;
      }
      const row = rowByDate.get(param.time);
      setHover(row ? { x: param.point.x, y: param.point.y, row } : null);
    };
    chart.subscribeCrosshairMove(handleCrosshair);

    chart
      .panes()
      .forEach((pane, index) => pane.setStretchFactor(index === 0 ? 2 : 1));
    chart.timeScale().fitContent();

    return () => {
      chart.unsubscribeCrosshairMove(handleCrosshair);
      setHover(null);
      chart.remove();
    };
  }, [visible]);

  const tooltipHeight = 170;
  const tooltipWidth = 240;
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
          (containerRef.current?.clientHeight ?? 500) - tooltipHeight - 16
          ? hover.y - tooltipHeight - 12
          : hover.y + 12
      )
    : 0;

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-3 border-b pb-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <ChartNoAxesCombined className="h-4 w-4 text-primary" />
              价量分析 · vv% 与换手率
            </CardTitle>
            <CardDescription>
              {payload.name} · {payload.code} · {payload.adjust} · 与主图同步的{" "}
              {range} 窗口
            </CardDescription>
          </div>
          {latest && (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="font-mono text-[10px]">
                vv% {sig4(latest.vvPct)}
              </Badge>
              <Badge variant="outline" className="font-mono text-[10px]">
                换手率 {fmt(latest.turnoverRate)}%
              </Badge>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-muted-foreground">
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
          <span>{visible.length} bars · point-in-time · vv% = 万手/value%</span>
        </div>
      </CardHeader>

      <CardContent className="px-5 pb-5 pt-4">
        <div className="relative w-full" style={{ height: 380 }}>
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
                "pointer-events-none absolute z-20 rounded-lg border bg-popover p-3",
                "text-[11px] text-popover-foreground shadow-md"
              )}
              style={{
                left: tooltipLeft,
                top: tooltipTop,
                width: tooltipWidth,
              }}
            >
              <div className="mb-2 flex items-center justify-between border-b pb-1.5">
                <span className="font-medium">{hover.row.date}</span>
                <span className="text-muted-foreground">
                  value%{" "}
                  {fmt(
                    hover.row.valuePct === null
                      ? null
                      : hover.row.valuePct * 100,
                    2
                  )}
                  %
                </span>
              </div>
              <DetailRow
                label="成交手数"
                value={hover.row.volume.toLocaleString()}
              />
              <DetailRow label="vv%" value={sig4(hover.row.vvPct)} />
              <DetailRow
                label="vv% 历史均值"
                value={sig4(hover.row.vvHistMean)}
              />
              <div className="my-1.5 border-t" />
              <DetailRow label="换手率" value={fmt(hover.row.turnoverRate)} />
              <DetailRow
                label="换手率历史均值"
                value={fmt(hover.row.turnoverHistMean)}
              />
            </div>
          )}
        </div>

        <div className="mt-4 rounded-lg border bg-muted/20 p-3">
          <div className="mb-2 text-[11px] font-medium text-foreground">
            理解说明 · 价量与筹码逻辑
          </div>
          <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2">
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">指标定义：</span>
              value% = (最高价 − 最低价) ÷
              收盘价，为当日价量博弈完成的事实波动率； vv% = 成交手数 ÷ 10000 ÷
              value%，即每推动 1
              单位振幅所需的万手成交量，四舍五入取四位有效数字。
              数值越小，说明每手资金对价格波动的推动能力越强、效率越高，同时利于收集筹码；数值越大，则推动同样波动需要更多成交，利于散播筹码。
            </p>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">动量很大时：</span>
              积极看涨几乎无卖盘、少量成交跳拉续涨；悲观看跌几乎无买盘、少量成交下压恐跳。
              两者共同表现为「量小、波大」，即 vv% 明显低于历史均值。
            </p>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">动量较小时：</span>
              价格盘整波动，振幅与成交量同步收敛，vv%
              向长期历史均值回归；指标中的「回归」指长期均值回归。长期统计入场时动量低于历史均值胜率较高。
            </p>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">
                一般场景理解：
              </span>
              高位换手筹码集中、动能较低 →
              小额恐慌抛售测试跌幅，vv%维持低位，容易收筹码 →
              浮筹锁定后少量资金小幅拉升、效率上升（vv% 走高或走平）→
              高位放量派发（vv% 大幅拉升）。
            </p>
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">
            灰色虚线为截至前一日的长期历史均值，point-in-time，无前视。
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
