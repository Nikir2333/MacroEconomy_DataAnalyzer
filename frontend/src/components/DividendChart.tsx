// Main visual for the China Dividend Heat Index.
// One ECharts instance with three synchronized panes:
//   1. CSI Dividend close (left axis) + reconstructed temperature (right axis)
//   2. Forward return, aligned to the BUY date (default 6 months)
//   3. 300ETF QVIX on its own axis, so option-implied fear is not buried
//      inside the sentiment score.
//
// Temperature is recomputed in the parent from the current weights, so this
// component is purely presentational.

import { useMemo } from "react";
import ReactEChartsCore from "echarts-for-react/lib/core";
import * as echarts from "echarts/core";
import { LineChart } from "echarts/charts";
import {
  AxisPointerComponent,
  DataZoomComponent,
  GridComponent,
  MarkLineComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsOption } from "echarts";
import { ChartNoAxesCombined } from "lucide-react";
import { DIVIDEND_HORIZONS, RANGES } from "@/config";
import { cutoffDate } from "@/lib/date";
import type { SignalRow } from "@/lib/dividend-signal";
import type { DividendRowPayload, ForwardHorizon, RangeKey } from "@/types";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

echarts.use([
  LineChart,
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
  AxisPointerComponent,
  MarkLineComponent,
  CanvasRenderer,
]);

interface Props {
  rows: DividendRowPayload[];
  signal: SignalRow[];
  forward: Map<string, number>;
  horizon: ForwardHorizon;
  range: RangeKey;
  onHorizonChange: (horizon: ForwardHorizon) => void;
  onRangeChange: (range: RangeKey) => void;
}

// Index is the price backdrop, so it stays black and visually heavier.
// Heat uses the dividend red; the two threshold lines match their labels.
const INDEX_COLOR = "#111827";
const HEAT_COLOR = "#e11d48";
const FWD_COLOR = "#64748b";
const QVIX_COLOR = "#7c3aed";
const OVERHEAT_COLOR = "#dc2626";
const OVERCOLD_COLOR = "#2563eb";

const f2 = (value: number | null, digits = 2): string =>
  value === null || !Number.isFinite(value) ? "—" : value.toFixed(digits);

interface Detail {
  close: number | null;
  temperature: number | null;
  forward: number | null;
  qvix: number | null;
}

function detailLine(
  label: string,
  value: number | null,
  suffix: string,
  color: string
): string {
  if (value === null || !Number.isFinite(value)) return "";
  return (
    '<div style="display:flex;justify-content:space-between;gap:18px;line-height:1.7">' +
    `<span style="color:#64748b">${label}</span>` +
    `<span style="font-family:ui-monospace,monospace;color:${color}">${f2(
      value
    )}${suffix}</span>` +
    "</div>"
  );
}

export default function DividendChart({
  rows,
  signal,
  forward,
  horizon,
  range,
  onHorizonChange,
  onRangeChange,
}: Props) {
  const signalByDate = useMemo(
    () => new Map(signal.map((item) => [item.date, item])),
    [signal]
  );

  const { visible, dates } = useMemo(() => {
    const latest = rows.length ? rows[rows.length - 1].date : "";
    const years = RANGES.find((item) => item.key === range)?.years ?? 5;
    const cutoff = latest ? cutoffDate(latest, years) : "";
    const picked = cutoff ? rows.filter((row) => row.date >= cutoff) : rows;
    return { visible: picked, dates: picked.map((row) => row.date) };
  }, [rows, range]);

  const closeData = useMemo(() => visible.map((row) => row.close), [visible]);
  const tempData = useMemo(
    () => visible.map((row) => signalByDate.get(row.date)?.temperature ?? null),
    [visible, signalByDate]
  );
  const forwardData = useMemo(
    () =>
      visible.map((row) => {
        const value = forward.get(row.date);
        return value === undefined ? null : Number((value * 100).toFixed(2));
      }),
    [visible, forward]
  );
  const qvixData = useMemo(() => visible.map((row) => row.qvix), [visible]);

  const detailByDate = useMemo(
    () =>
      new Map<string, Detail>(
        dates.map((date, i) => [
          date,
          {
            close: closeData[i],
            temperature: tempData[i],
            forward: forwardData[i],
            qvix: qvixData[i],
          },
        ])
      ),
    [dates, closeData, tempData, forwardData, qvixData]
  );

  const option = useMemo<EChartsOption>(() => {
    const horizonLabel =
      DIVIDEND_HORIZONS.find((item) => item.key === horizon)?.label ?? "6M";
    const commonXAxis = (gridIndex: number, showLabel: boolean) => ({
      type: "category" as const,
      gridIndex,
      data: dates,
      boundaryGap: false,
      axisLine: { lineStyle: { color: "#cbd5e1" } },
      axisTick: { show: false },
      axisLabel: {
        show: showLabel,
        color: "#64748b",
        hideOverlap: true,
        fontSize: 10,
      },
      splitLine: { show: false },
    });

    return {
      animation: false,
      backgroundColor: "transparent",
      grid: [
        { left: 66, right: 66, top: 46, height: 292 },
        { left: 66, right: 66, top: 382, height: 116 },
        { left: 66, right: 66, top: 538, height: 116 },
      ],
      tooltip: {
        trigger: "axis",
        axisPointer: {
          type: "line",
          lineStyle: { color: "#94a3b8", type: "dashed" },
          link: [{ xAxisIndex: "all" }],
        },
        backgroundColor: "rgba(255,255,255,0.98)",
        borderColor: "#e2e8f0",
        textStyle: { color: "#0f172a", fontSize: 11 },
        extraCssText:
          "box-shadow:0 8px 24px rgba(15,23,42,0.12);border-radius:8px;",
        formatter: (raw: unknown) => {
          const params = Array.isArray(raw) ? raw : [raw];
          const first = params[0] as
            | { axisValue?: string | number }
            | undefined;
          const date = String(first?.axisValue ?? "");
          const detail = detailByDate.get(date);
          if (!detail) return "";
          return (
            `<div style="min-width:205px;font-size:11px">` +
            `<div style="font-weight:600;margin-bottom:6px">${date}</div>` +
            detailLine("中证红利收盘", detail.close, "", INDEX_COLOR) +
            detailLine("红利热度", detail.temperature, " ℃", HEAT_COLOR) +
            detailLine(
              `未来${horizonLabel}收益`,
              detail.forward,
              "%",
              FWD_COLOR
            ) +
            detailLine("QVIX", detail.qvix, "", QVIX_COLOR) +
            "</div>"
          );
        },
      },
      xAxis: [
        commonXAxis(0, false),
        commonXAxis(1, false),
        commonXAxis(2, true),
      ],
      yAxis: [
        {
          gridIndex: 0,
          type: "value",
          name: "指数点位",
          scale: true,
          nameTextStyle: { color: "#64748b", fontSize: 10 },
          axisLabel: { color: "#64748b", fontSize: 10 },
          splitLine: { lineStyle: { color: "#eef2f7" } },
        },
        {
          gridIndex: 0,
          type: "value",
          name: "温度 ℃",
          min: 0,
          max: 100,
          interval: 20,
          position: "right",
          nameTextStyle: { color: "#64748b", fontSize: 10 },
          axisLabel: { color: "#94a3b8", fontSize: 10 },
          splitLine: { show: false },
        },
        {
          gridIndex: 1,
          type: "value",
          name: `未来${horizonLabel}收益( 历史前瞻 )`,
          nameTextStyle: { color: "#64748b", fontSize: 10 },
          axisLabel: {
            color: "#64748b",
            fontSize: 10,
            formatter: (value: number) => `${value}%`,
          },
          splitLine: { lineStyle: { color: "#eef2f7" } },
        },
        {
          gridIndex: 2,
          type: "value",
          name: "QVIX",
          scale: true,
          nameTextStyle: { color: "#64748b", fontSize: 10 },
          axisLabel: { color: "#64748b", fontSize: 10 },
          splitLine: { lineStyle: { color: "#eef2f7" } },
        },
      ],
      dataZoom: [
        {
          type: "inside",
          xAxisIndex: [0, 1, 2],
          filterMode: "none",
        },
      ],
      series: [
        {
          name: "中证红利",
          type: "line",
          xAxisIndex: 0,
          yAxisIndex: 0,
          showSymbol: false,
          sampling: "lttb",
          data: closeData,
          lineStyle: { color: INDEX_COLOR, width: 2.4 },
          itemStyle: { color: INDEX_COLOR },
        },
        {
          name: "红利热度",
          type: "line",
          xAxisIndex: 0,
          yAxisIndex: 1,
          showSymbol: false,
          smooth: true,
          sampling: "lttb",
          data: tempData,
          lineStyle: { color: HEAT_COLOR, width: 2 },
          itemStyle: { color: HEAT_COLOR },
          markLine: {
            silent: true,
            symbol: "none",
            label: { show: false },
            data: [
              {
                yAxis: 80,
                name: "过热",
                lineStyle: { color: OVERHEAT_COLOR, type: "dashed", width: 1 },
                label: {
                  show: true,
                  formatter: "过热",
                  position: "insideEndTop",
                  color: OVERHEAT_COLOR,
                  fontSize: 10,
                  fontWeight: 600,
                  rotate: 0,
                  distance: 4,
                  offset: [-8, 0],
                  align: "right",
                  verticalAlign: "bottom",
                },
              },
              {
                yAxis: 20,
                name: "过冷",
                lineStyle: { color: OVERCOLD_COLOR, type: "dashed", width: 1 },
                label: {
                  show: true,
                  formatter: "过冷",
                  position: "insideEndBottom",
                  color: OVERCOLD_COLOR,
                  fontSize: 10,
                  fontWeight: 600,
                  rotate: 0,
                  distance: 4,
                  offset: [-8, 0],
                  align: "right",
                  verticalAlign: "top",
                },
              },
            ],
          },
        },
        {
          name: `未来${horizonLabel}收益`,
          type: "line",
          xAxisIndex: 1,
          yAxisIndex: 2,
          showSymbol: false,
          sampling: "lttb",
          data: forwardData,
          lineStyle: { color: FWD_COLOR, width: 1.3 },
          itemStyle: { color: FWD_COLOR },
          areaStyle: { color: "rgba(100,116,139,0.10)" },
        },
        {
          name: "QVIX",
          type: "line",
          xAxisIndex: 2,
          yAxisIndex: 3,
          showSymbol: false,
          sampling: "lttb",
          data: qvixData,
          lineStyle: { color: QVIX_COLOR, width: 1.4 },
          itemStyle: { color: QVIX_COLOR },
        },
      ],
    };
  }, [
    dates,
    closeData,
    tempData,
    forwardData,
    qvixData,
    detailByDate,
    horizon,
  ]);

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-4 border-b pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <ChartNoAxesCombined className="h-4 w-4 text-primary" />
              中国红利热度 · China Dividend Heat Index
            </CardTitle>
            <CardDescription>
              中证红利（000922）收盘 vs 重构温度 · 前视收益按买入日对齐 · QVIX
              独立副图
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="font-mono text-[10px]">
              CSI 000922
            </Badge>
            <Badge
              variant="outline"
              className="font-mono text-[10px] font-normal text-muted-foreground"
            >
              {visible.length} trading days
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Forward horizon
            </div>
            <ToggleGroup
              type="single"
              value={horizon}
              onValueChange={(value) => {
                const next = DIVIDEND_HORIZONS.find(
                  (item) => item.key === value
                );
                if (next) onHorizonChange(next.key);
              }}
              variant="outline"
              size="sm"
              className="justify-start"
            >
              {DIVIDEND_HORIZONS.map((item) => (
                <ToggleGroupItem
                  key={item.key}
                  value={item.key}
                  aria-label={`${item.days} trading day forward return`}
                  className="px-3 font-mono text-xs"
                >
                  {item.key}
                </ToggleGroupItem>
              ))}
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
        </div>
      </CardHeader>

      <CardContent className="px-5 pb-5 pt-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground">中国红利热度 · 000922</span>
          <span className="mr-auto">
            {dates.length
              ? `${dates[0]} → ${dates[dates.length - 1]}`
              : "no data"}
          </span>
          <span className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1">
              <i className="h-0.5 w-3" style={{ background: INDEX_COLOR }} />
              指数
            </span>
            <span className="flex items-center gap-1">
              <i className="h-0.5 w-3" style={{ background: HEAT_COLOR }} />
              热度
            </span>
            <span className="flex items-center gap-1">
              <i className="h-0.5 w-3" style={{ background: FWD_COLOR }} />
              前视收益
            </span>
            <span className="flex items-center gap-1">
              <i className="h-0.5 w-3" style={{ background: QVIX_COLOR }} />
              QVIX
            </span>
          </span>
        </div>
        <div className="w-full" style={{ height: 700 }}>
          {dates.length > 0 ? (
            <ReactEChartsCore
              echarts={echarts}
              option={option}
              notMerge
              lazyUpdate
              style={{ height: "100%", width: "100%" }}
            />
          ) : (
            <div className="grid h-full place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">
              No dividend data in this window.
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
