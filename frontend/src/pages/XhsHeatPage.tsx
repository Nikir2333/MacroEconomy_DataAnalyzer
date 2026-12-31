// Stock / 小红书热度 · 投资关键词的周度关注度观察.
//
// Data: output/Stock/xhs_heat.json written by `npm run xhs-heat` (DataXAPI),
// synced to public/data/xhs_heat.json by `npm run sync`. One self-contained
// weekly series per keyword — descriptive only, not comparable across keywords,
// not a trading signal. See docs/xhs-heat-data-source.md for the full contract.

import { useEffect, useMemo, useState } from "react";
import ReactEChartsCore from "echarts-for-react/lib/core";
import * as echarts from "echarts/core";
import { BarChart, LineChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsOption } from "echarts";
import { Clock3, Info, TrendingUp } from "lucide-react";
import { loadXhsHeatPayload } from "@/api/payload";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import type { XhsPayload, XhsPoint, XhsSeries } from "@/types";

echarts.use([
  LineChart,
  BarChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  CanvasRenderer,
]);

const SERIES_COLORS: Record<string, string> = {
  黄金: "#eab308",
  白银: "#64748b",
  BTC: "#f97316",
  半导体: "#3b82f6",
  英伟达: "#16a34a",
};
const FALLBACK_COLORS = [
  "#8b5cf6",
  "#06b6d4",
  "#ec4899",
  "#84cc16",
  "#f59e0b",
];
const colorFor = (label: string, index: number): string =>
  SERIES_COLORS[label] ?? FALLBACK_COLORS[index % FALLBACK_COLORS.length];

const COMPONENTS = [
  { key: "lnPublish", label: "发文量 · 40%", weight: 0.4, color: "#3b82f6" },
  { key: "lnLikes", label: "点赞 · 20%", weight: 0.2, color: "#f43f5e" },
  { key: "lnSaves", label: "收藏 · 20%", weight: 0.2, color: "#eab308" },
  { key: "lnComments", label: "评论 · 20%", weight: 0.2, color: "#16a34a" },
] as const;

const fmtInt = (v: number): string => Math.round(v).toLocaleString("en-US");
const fmtCompact = (v: number): string => {
  if (v >= 1e8) return `${(v / 1e8).toFixed(2)}亿`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(1)}万`;
  return fmtInt(v);
};

function Delta({ value }: { value: number | null }) {
  if (value === null || !Number.isFinite(value)) {
    return <span className="font-mono text-[10px] text-muted-foreground">—</span>;
  }
  const tone =
    Math.abs(value) < 0.05
      ? "text-muted-foreground"
      : value > 0
        ? "text-red-600 dark:text-red-400"
        : "text-green-600 dark:text-green-400";
  return (
    <span className={`font-mono text-[10px] tabular-nums ${tone}`}>
      {value > 0 ? "+" : ""}
      {value.toFixed(1)}%
    </span>
  );
}

function IndexTrendChart({
  payload,
  visibleLabels,
}: {
  payload: XhsPayload;
  visibleLabels: string[];
}) {
  const weeks = useMemo(() => {
    const set = new Set<string>();
    for (const s of payload.keywords)
      for (const p of s.points) set.add(p.week);
    return Array.from(set).sort();
  }, [payload]);

  const byLabelWeek = useMemo(() => {
    const map = new Map<string, Map<string, XhsPoint>>();
    for (const s of payload.keywords) {
      map.set(s.label, new Map(s.points.map((p) => [p.week, p])));
    }
    return map;
  }, [payload]);

  const option = useMemo<EChartsOption>(() => {
    const active = payload.keywords.filter((s) => visibleLabels.includes(s.label));
    return {
      animation: false,
      grid: { left: 56, right: 24, top: 48, bottom: 36 },
      legend: {
        top: 4,
        type: "scroll",
        textStyle: { color: "#475569", fontSize: 11 },
      },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#ffffff",
        borderColor: "#e2e8f0",
        textStyle: { color: "#0f172a", fontSize: 11 },
        formatter: (raw: unknown) => {
          const params = Array.isArray(raw) ? raw : [];
          if (!params.length) return "";
          const week = String(
            (params[0] as { axisValue?: string }).axisValue ?? ""
          );
          const lines = [`<b>${week}</b>`];
          for (const item of params as Array<{
            seriesName?: string;
            marker?: string;
          }>) {
            const label = item.seriesName ?? "";
            const point = byLabelWeek.get(label)?.get(week);
            if (!point) continue;
            lines.push(
              `${item.marker ?? ""} ${label}：<b>${point.index}</b> · 发文 ${fmtCompact(point.publishCount)} · 赞 ${fmtInt(point.likes)} / 藏 ${fmtInt(point.saves)} / 评 ${fmtInt(point.comments)} · 样本 ${point.sampleSize}`,
            );
          }
          return lines.join("<br/>");
        },
      },
      xAxis: {
        type: "category",
        data: weeks,
        boundaryGap: weeks.length < 3,
        axisLabel: { color: "#64748b", fontSize: 10 },
        axisLine: { lineStyle: { color: "#cbd5e1" } },
      },
      yAxis: {
        type: "value",
        name: "热度指数",
        nameTextStyle: { color: "#64748b", fontSize: 10 },
        axisLabel: { color: "#64748b", fontSize: 10 },
        splitLine: { lineStyle: { color: "#eef2f7" } },
      },
      series: active.map((s, i) => ({
        name: s.label,
        type: "line" as const,
        connectNulls: false,
        symbol: "circle",
        symbolSize: 8,
        showSymbol: true,
        lineStyle: { width: 2.2, color: colorFor(s.label, i) },
        itemStyle: { color: colorFor(s.label, i) },
        emphasis: { focus: "series" as const },
        data: weeks.map((w) => byLabelWeek.get(s.label)?.get(w)?.index ?? null),
      })),
    };
  }, [payload, visibleLabels, weeks, byLabelWeek]);

  return (
    <div className="h-[320px] w-full">
      <ReactEChartsCore
        echarts={echarts}
        option={option}
        notMerge
        lazyUpdate
        style={{ height: "100%", width: "100%" }}
      />
    </div>
  );
}

function ContributionChart({ series }: { series: XhsSeries }) {
  const points = series.points;
  const option = useMemo<EChartsOption>(() => {
    const optionLocal: EChartsOption = {
      animation: false,
      grid: { left: 48, right: 16, top: 48, bottom: 32 },
      legend: {
        top: 4,
        type: "scroll",
        textStyle: { color: "#475569", fontSize: 10 },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: "#ffffff",
        borderColor: "#e2e8f0",
        textStyle: { color: "#0f172a", fontSize: 11 },
        formatter: (raw: unknown) => {
          const params = Array.isArray(raw) ? raw : [];
          if (!params.length) return "";
          const week = String(
            (params[0] as { axisValue?: string }).axisValue ?? ""
          );
          const pt = points.find((p) => p.week === week);
          if (!pt) return "";
          const x = pt.lnPublish * 0.4 + pt.lnLikes * 0.2 + pt.lnSaves * 0.2 + pt.lnComments * 0.2;
          return [
            `<b>${series.label} · ${week}</b>`,
            `X = ${x.toFixed(3)} → 指数 <b>${pt.index}</b>`,
            `发文 ln×0.4 = ${(pt.lnPublish * 0.4).toFixed(3)}`,
            `点赞 ln×0.2 = ${(pt.lnLikes * 0.2).toFixed(3)}`,
            `收藏 ln×0.2 = ${(pt.lnSaves * 0.2).toFixed(3)}`,
            `评论 ln×0.2 = ${(pt.lnComments * 0.2).toFixed(3)}`,
          ].join("<br/>");
        },
      },
      xAxis: {
        type: "category",
        data: points.map((p) => p.week),
        axisLabel: { color: "#64748b", fontSize: 10 },
        axisLine: { lineStyle: { color: "#cbd5e1" } },
      },
      yAxis: {
        type: "value",
        name: "加权 ln 分量 (X)",
        nameTextStyle: { color: "#64748b", fontSize: 10 },
        axisLabel: { color: "#64748b", fontSize: 10 },
        splitLine: { lineStyle: { color: "#eef2f7" } },
      },
      series: COMPONENTS.map((c) => ({
        name: c.label,
        type: "bar" as const,
        stack: "x",
        barMaxWidth: 44,
        itemStyle: { color: c.color },
        emphasis: { focus: "series" as const },
        data: points.map((p) => Number((p[c.key] * c.weight).toFixed(4))),
      })),
    };
    return optionLocal;
  }, [series, points]);

  return (
    <div className="h-[260px] w-full">
      <ReactEChartsCore
        echarts={echarts}
        option={option}
        notMerge
        lazyUpdate
        style={{ height: "100%", width: "100%" }}
      />
    </div>
  );
}

export default function XhsHeatPage() {
  const [payload, setPayload] = useState<XhsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [visibleLabels, setVisibleLabels] = useState<string[]>([]);
  const [focusLabel, setFocusLabel] = useState<string | null>(null);

  useEffect(() => {
    loadXhsHeatPayload()
      .then((data) => {
        setPayload(data);
        const withData = data.keywords.filter((k) => k.points.length > 0);
        setVisibleLabels(withData.map((k) => k.label));
        setFocusLabel(withData[0]?.label ?? data.keywords[0]?.label ?? null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  if (error) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">小红书 · 关键词热度</h1>
        <Card>
          <CardContent className="pt-6 text-sm text-destructive">{error}</CardContent>
        </Card>
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">小红书 · 关键词热度</h1>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Clock3 className="h-4 w-4 animate-pulse" /> 加载周度快照…
        </p>
      </div>
    );
  }

  const usable = payload.keywords.filter((k) => k.points.length > 0);
  const allWeeks = Array.from(
    new Set(usable.flatMap((k) => k.points.map((p) => p.week)))
  ).sort();
  const latestWeek = allWeeks.at(-1) ?? "—";
  const focusSeries =
    payload.keywords.find((k) => k.label === focusLabel) ?? usable[0] ?? null;
  const latestRows = payload.keywords.map((series) => {
    const points = series.points;
    const last = points.at(-1) ?? null;
    const prev = points.length >= 2 ? points[points.length - 2] : null;
    return {
      series,
      last,
      delta: last && prev && prev.index > 0
        ? ((last.index - prev.index) / prev.index) * 100
        : null,
    };
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">小红书 · 关键词热度</h1>
          <p className="text-xs text-muted-foreground">
            周度快照 · 固定口径头部样本 · 描述性观察，非交易信号
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary" className="font-mono text-[10px]">
            最新 {latestWeek}
          </Badge>
          <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
            {usable.length}/{payload.keywords.length} 关键词有数据
          </Badge>
        </div>
      </div>

      {usable.length === 0 ? (
        <Card className="border-dashed bg-muted/30">
          <CardHeader>
            <CardTitle className="text-sm">暂无采集数据</CardTitle>
            <CardDescription>
              配置 DATAXAPI_API_KEY 后运行 <code className="font-mono">npm run xhs-heat</code> 采集首个周度快照，再运行 <code className="font-mono">npm --prefix frontend run sync</code> 同步至页面。
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader className="border-b pb-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <TrendingUp className="h-4 w-4 text-primary" />
                    周度热度指数
                  </CardTitle>
                  <CardDescription>
                    index = round(X²×10)，X = 0.4·ln(发文+1) + 0.2·ln(赞+1) +
                    0.2·ln(藏+1) + 0.2·ln(评+1)
                  </CardDescription>
                </div>
                <span className="text-[10px] text-muted-foreground">
                  仅用于同一关键词的纵向趋势，不做跨词排名
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {payload.keywords.map((series, i) => {
                  const active = visibleLabels.includes(series.label);
                  const hasData = series.points.length > 0;
                  return (
                    <button
                      key={series.label}
                      type="button"
                      disabled={!hasData}
                      onClick={() =>
                        setVisibleLabels((current) =>
                          current.includes(series.label)
                            ? current.length > 1
                              ? current.filter((l) => l !== series.label)
                              : current
                            : [...current, series.label]
                        )
                      }
                      className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors disabled:opacity-40 ${
                        active && hasData
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-border text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ background: colorFor(series.label, i) }}
                      />
                      {series.label}
                    </button>
                  );
                })}
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              <IndexTrendChart payload={payload} visibleLabels={visibleLabels} />
              <div className="mt-2 flex items-start gap-2 text-[10px] leading-relaxed text-muted-foreground">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  30 天滚动窗口使相邻周样本高度重叠，指数是平滑趋势而非单周突变；首发周只有 1 个点，满 2 周后可观察周环比。
                </span>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="border-b pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">指数构成拆解</CardTitle>
                    <CardDescription>
                      四项加权 ln 分量之和 = X，决定指数大小
                    </CardDescription>
                  </div>
                  <select
                    value={focusSeries?.label ?? ""}
                    onChange={(e) => setFocusLabel(e.target.value)}
                    className="rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground"
                    aria-label="选择拆解关键词"
                  >
                    {usable.map((s) => (
                      <option key={s.label} value={s.label}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </CardHeader>
              <CardContent className="pt-4">
                {focusSeries && focusSeries.points.length > 0 ? (
                  <>
                    <ContributionChart series={focusSeries} />
                    <div className="mt-2 text-[10px] text-muted-foreground">
                      {focusSeries.label}（查询词「{focusSeries.query}」）· 由「发文量」主导还是「互动」主导，可直接从堆叠结构判断。
                    </div>
                  </>
                ) : (
                  <p className="py-8 text-center text-[11px] text-muted-foreground">
                    该关键词暂无数据
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b pb-4">
                <CardTitle className="text-base">最新一周明细 · {latestWeek}</CardTitle>
                <CardDescription>
                  原始量、样本质量与周环比 · 点击行可切换左侧拆解关键词
                </CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto pt-2">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead>
                    <tr className="border-b text-[10px] text-muted-foreground">
                      <th className="py-2 pr-2 font-medium">关键词</th>
                      <th className="py-2 pr-2 text-right font-medium">指数</th>
                      <th className="py-2 pr-2 text-right font-medium">环比</th>
                      <th className="py-2 pr-2 text-right font-medium">发文</th>
                      <th className="py-2 pr-2 text-right font-medium">赞/藏/评</th>
                      <th className="py-2 text-right font-medium">样本</th>
                    </tr>
                  </thead>
                  <tbody>
                    {latestRows.map(({ series, last, delta }) => (
                      <tr
                        key={series.label}
                        onClick={() => last && setFocusLabel(series.label)}
                        className={`border-b last:border-0 ${
                          focusSeries?.label === series.label
                            ? "bg-primary/5"
                            : "hover:bg-muted/60"
                        } ${last ? "cursor-pointer" : ""}`}
                      >
                        <td className="py-2 pr-2 font-medium">{series.label}</td>
                        <td className="py-2 pr-2 text-right font-mono font-semibold tabular-nums">
                          {last ? last.index : "—"}
                        </td>
                        <td className="py-2 pr-2 text-right">
                          <Delta value={delta} />
                        </td>
                        <td
                          className="py-2 pr-2 text-right font-mono tabular-nums"
                          title={last ? `${last.publishDays} 个有效日 / ${last.publishWindow.from} ~ ${last.publishWindow.to}` : ""}
                        >
                          {last ? fmtCompact(last.publishCount) : "—"}
                        </td>
                        <td className="py-2 pr-2 text-right font-mono tabular-nums text-muted-foreground">
                          {last
                            ? `${fmtInt(last.likes)}/${fmtInt(last.saves)}/${fmtInt(last.comments)}`
                            : "—"}
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums text-muted-foreground">
                          {last ? `${last.sampleSize}/${payload.windowDays}` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <Separator />

      <Card>
        <CardHeader className="border-b pb-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <Info className="h-4 w-4 text-primary" />
            口径与局限
          </CardTitle>
          <CardDescription>
            数据来源：{payload.source} · 更新于 {payload.updatedAt.slice(0, 16).replace("T", " ")} UTC
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 pt-4 text-[11px] leading-relaxed text-muted-foreground">
          <p>{payload.note}</p>
          <ul className="list-disc space-y-1 pl-4">
            <li>
              固定参数：窗口 {payload.windowDays} 天、排序 <code className="font-mono">{payload.sort}</code>、每词取搜索结果第一页（最多 20 篇），剔除 sponsored 并按 id 去重。
              公式：<code className="font-mono">{payload.formula}</code>。
            </li>
            <li>
              赞 / 藏 / 评是笔记的累计互动数，因 <code className="font-mono">sort=latest</code> 固定取最新笔记且仅保留窗口内发布的，首发样本多为当天新笔记，互动合计偏小属预期行为；随周数累积只会重算当周窗口，不会回补历史。
            </li>
            <li>
              「发文」为蒲公英逐日「和该词有关的内容数」之和，同一笔记可被多日计入，<b>不是去重新增笔记数</b>；它提供 0.4 权重的平台侧量级，而首页卡片只提供互动样本。
            </li>
            <li>
              每条曲线只用于该关键词自身的时间趋势，<b>不可跨关键词比较绝对值或排名</b>；描述性观察，不构成交易信号。
            </li>
            <li>
              完整数据源说明、成本与校验规则见{" "}
              <a
                href={payload.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:underline"
              >
                DataXAPI 接口目录
              </a>{" "}
              与项目内 <code className="font-mono">docs/xhs-heat-data-source.md</code>。
            </li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
