// Main visual for the HSI / HK M2 pulse view.
// One ECharts instance with two synchronized panes:
//   1. HSI monthly close (left axis) vs HK-dollar M2 year-on-year (right axis)
//   2. M2 pulse — the 3-month change of that yoy — as a diverging bar chart
//
// Both the yoy and pulse columns are produced by the collector (point-in-time,
// with a 15-month warm-up). This component is purely presentational: it slices
// to the selected range and formats the tooltip; it never recomputes the series.

import { useMemo } from "react";
import ReactEChartsCore from "echarts-for-react/lib/core";
import * as echarts from "echarts/core";
import { BarChart, LineChart } from "echarts/charts";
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
import { RANGES } from "@/config";
import { cutoffDate } from "@/lib/date";
import type { HkM2RowPayload, RangeKey } from "@/types";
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
  BarChart,
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
  AxisPointerComponent,
  MarkLineComponent,
  CanvasRenderer,
]);

interface Props {
  rows: HkM2RowPayload[];
  range: RangeKey;
  onRangeChange: (range: RangeKey) => void;
}

// HSI is the price backdrop (dark, heavier); M2 yoy is the liquidity read.
// Pulse bars use red for acceleration and blue for deceleration, matching the
// heat/cold palette of the dividend page.
const HSI_COLOR = "#111827";
const YOY_COLOR = "#e11d48";
const PULSE_UP_COLOR = "#dc2626";
const PULSE_DOWN_COLOR = "#2563eb";

const f2 = (value: number | null, digits = 2): string =>
  value === null || !Number.isFinite(value) ? "—" : value.toFixed(digits);

interface Detail {
  close: number | null;
  m2Yoy: number | null;
  m2Pulse: number | null;
  m2Hkd: number | null;
}

function detailLine(
  label: string,
  value: number | null,
  suffix: string,
  color: string,
): string {
  if (value === null || !Number.isFinite(value)) return "";
  return (
    '<div style="display:flex;justify-content:space-between;gap:18px;line-height:1.7">' +
    `<span style="color:#64748b">${label}</span>` +
    `<span style="font-family:ui-monospace,monospace;color:${color}">${f2(
      value,
    )}${suffix}</span>` +
    "</div>"
  );
}

/** Cut a yyyy-mm month key back by `years`, returning yyyy-mm. */
function cutoffMonth(latestMonth: string, years: number): string {
  return cutoffDate(`${latestMonth}-01`, years).slice(0, 7);
}

export default function HkM2Chart({ rows, range, onRangeChange }: Props) {
  // Incoming rows are month-descending; the chart reads oldest -> newest.
  const ordered = useMemo(() => [...rows].sort((a, b) => a.month.localeCompare(b.month)), [rows]);

  const { visible, months } = useMemo(() => {
    const latest = ordered.length ? ordered[ordered.length - 1].month : "";
    const years = RANGES.find((item) => item.key === range)?.years ?? 5;
    const cutoff = latest ? cutoffMonth(latest, years) : "";
    const picked = cutoff ? ordered.filter((row) => row.month >= cutoff) : ordered;
    return { visible: picked, months: picked.map((row) => row.month) };
  }, [ordered, range]);

  const closeData = useMemo(() => visible.map((row) => row.close), [visible]);
  const yoyData = useMemo(() => visible.map((row) => row.m2_yoy), [visible]);
  const pulseData = useMemo(
    () =>
      visible.map((row) => {
        if (row.m2_pulse === null || !Number.isFinite(row.m2_pulse)) return null;
        return {
          value: Number(row.m2_pulse.toFixed(2)),
          itemStyle: {
            color: row.m2_pulse >= 0 ? PULSE_UP_COLOR : PULSE_DOWN_COLOR,
          },
        };
      }),
    [visible],
  );

  const detailByMonth = useMemo(
    () =>
      new Map<string, Detail>(
        visible.map((row, i) => [
          row.month,
          {
            close: closeData[i],
            m2Yoy: yoyData[i],
            m2Pulse: row.m2_pulse,
            m2Hkd: row.m2_hkd,
          },
        ]),
      ),
    [visible, closeData, yoyData],
  );

  const option = useMemo<EChartsOption>(() => {
    const commonXAxis = (gridIndex: number, showLabel: boolean) => ({
      type: "category" as const,
      gridIndex,
      data: months,
      boundaryGap: true,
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
        { left: 66, right: 66, top: 46, height: 300 },
        { left: 66, right: 66, top: 390, height: 150 },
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
          const month = String(first?.axisValue ?? "");
          const detail = detailByMonth.get(month);
          if (!detail) return "";
          return (
            `<div style="min-width:215px;font-size:11px">` +
            `<div style="font-weight:600;margin-bottom:6px">${month}</div>` +
            detailLine("恒生指数收盘", detail.close, "", HSI_COLOR) +
            detailLine("港币 M2 同比", detail.m2Yoy, "%", YOY_COLOR) +
            detailLine("M2 脉冲（季度变化）", detail.m2Pulse, "pp", PULSE_UP_COLOR) +
            detailLine("港币 M2", detail.m2Hkd, "百万港元", "#64748b") +
            "</div>"
          );
        },
      },
      xAxis: [commonXAxis(0, false), commonXAxis(1, true)],
      yAxis: [
        {
          gridIndex: 0,
          type: "value",
          name: "HSI 点位",
          scale: true,
          nameTextStyle: { color: "#64748b", fontSize: 10 },
          axisLabel: { color: "#64748b", fontSize: 10 },
          splitLine: { lineStyle: { color: "#eef2f7" } },
        },
        {
          gridIndex: 0,
          type: "value",
          name: "M2 同比 %",
          position: "right",
          scale: true,
          nameTextStyle: { color: "#64748b", fontSize: 10 },
          axisLabel: {
            color: "#94a3b8",
            fontSize: 10,
            formatter: (value: number) => `${value}%`,
          },
          splitLine: { show: false },
        },
        {
          gridIndex: 1,
          type: "value",
          name: "脉冲 pp",
          scale: true,
          nameTextStyle: { color: "#64748b", fontSize: 10 },
          axisLabel: {
            color: "#64748b",
            fontSize: 10,
            formatter: (value: number) => `${value}`,
          },
          splitLine: { lineStyle: { color: "#eef2f7" } },
        },
      ],
      dataZoom: [
        {
          type: "inside",
          xAxisIndex: [0, 1],
          filterMode: "none",
        },
      ],
      series: [
        {
          name: "恒生指数",
          type: "line",
          xAxisIndex: 0,
          yAxisIndex: 0,
          showSymbol: false,
          data: closeData,
          lineStyle: { color: HSI_COLOR, width: 2.4 },
          itemStyle: { color: HSI_COLOR },
        },
        {
          name: "港币 M2 同比",
          type: "line",
          xAxisIndex: 0,
          yAxisIndex: 1,
          showSymbol: false,
          smooth: true,
          data: yoyData,
          lineStyle: { color: YOY_COLOR, width: 2, type: "dashed" },
          itemStyle: { color: YOY_COLOR },
        },
        {
          name: "M2 脉冲",
          type: "bar",
          xAxisIndex: 1,
          yAxisIndex: 2,
          barMaxWidth: 14,
          data: pulseData,
          markLine: {
            silent: true,
            symbol: "none",
            label: { show: false },
            data: [{ yAxis: 0, lineStyle: { color: "#94a3b8", type: "solid", width: 1 } }],
          },
        },
      ],
    };
  }, [months, closeData, yoyData, pulseData, detailByMonth]);

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-4 border-b pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <ChartNoAxesCombined className="h-4 w-4 text-primary" />
              HSI × 港币 M2 脉冲 · 长周期拐点
            </CardTitle>
            <CardDescription>
              恒生指数月线收盘 vs 港币 M2 同比 · 脉冲为同比的季度变化 · 观察 USD-HKD 流动性下的估值拐点
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="font-mono text-[10px]">
              100.HSI · HKMA M2
            </Badge>
            <Badge
              variant="outline"
              className="font-mono text-[10px] font-normal text-muted-foreground"
            >
              {visible.length} months
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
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
          <Separator orientation="vertical" className="hidden h-12 lg:block" />
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Definition
            </div>
            <div className="flex items-center gap-3 pt-1 font-mono text-[10px] text-muted-foreground">
              <span>M2 同比 = M2[t]/M2[t-12] − 1</span>
              <span className="text-foreground">·</span>
              <span>脉冲 = 同比[t] − 同比[t-3]</span>
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent className="px-5 pb-5 pt-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground">HSI-HKD脉冲 · 100.HSI</span>
          <span className="mr-auto">
            {months.length ? `${months[0]} → ${months[months.length - 1]}` : "no data"}
          </span>
          <span className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1">
              <i className="h-0.5 w-3" style={{ background: HSI_COLOR }} />
              HSI
            </span>
            <span className="flex items-center gap-1">
              <i className="h-0.5 w-3" style={{ background: YOY_COLOR }} />
              M2 同比
            </span>
            <span className="flex items-center gap-1">
              <i className="h-2 w-2" style={{ background: PULSE_UP_COLOR }} />
              脉冲↑
            </span>
            <span className="flex items-center gap-1">
              <i className="h-2 w-2" style={{ background: PULSE_DOWN_COLOR }} />
              脉冲↓
            </span>
          </span>
        </div>
        <div className="w-full" style={{ height: 600 }}>
          {months.length > 0 ? (
            <ReactEChartsCore
              echarts={echarts}
              option={option}
              notMerge
              lazyUpdate
              style={{ height: "100%", width: "100%" }}
            />
          ) : (
            <div className="grid h-full place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">
              No HK M2 data in this window.
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
