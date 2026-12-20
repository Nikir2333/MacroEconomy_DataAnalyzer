// BTC funded-address time series — the "chip convergence vs expansion" view.
//
// Data: Coin Metrics Community (free, no key) for funded addresses (AdrBalCnt),
// and Bitview's published daily balance-band counts for a grouped median.
// No free source publishes an exact median-holding series, so medianBtc is an
// estimate from published band counts (uniform-within-band assumption), and is
// labelled as such in the UI. Nothing is fitted over time.
//
// Reading:
//   fundedAddresses = network-wide count of addresses holding a non-zero balance.
//   medianBtc       = median holding per address. It RISES when the typical
//                     address accumulates coins and FALLS when it reduces them.
//   addresses down + median up -> 收敛 / 收筹码
//   addresses up   + median down -> 扩张 / 派筹码

import { useMemo, useState } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import {
  DataZoomComponent,
  GridComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsOption } from 'echarts';
import { Activity, Info } from 'lucide-react';
import { RANGES } from '@/config';
import { cutoffDate } from '@/lib/date';
import type { BtcAddressTrendView } from '@/api/payload';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

echarts.use([
  LineChart,
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
  MarkLineComponent,
  CanvasRenderer,
]);

type RangeKey = '1Y' | '3Y' | '5Y';

const fmt = (v: number) => Math.round(v).toLocaleString('en-US');
const fmtBtc = (v: number) =>
  v >= 1_000_000 ? `${(v / 1_000_000).toFixed(2)}M` : v >= 1_000 ? `${(v / 1_000).toFixed(1)}K` : fmt(v);

interface Reading {
  label: string;
  tone: 'up' | 'down' | 'flat';
  addressDelta: number;
  medianDelta: number;
}

/** Derive a convergence/expansion reading by comparing the window endpoints. */
function deriveReading(rows: BtcAddressTrendView[]): Reading | null {
  if (rows.length < 2) return null;
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first.medianBtc === null || last.medianBtc === null) return null;
  const addressDelta = ((last.fundedAddresses - first.fundedAddresses) / first.fundedAddresses) * 100;
  const medianDelta = ((last.medianBtc - first.medianBtc) / first.medianBtc) * 100;
  // Falling address count + rising median holding = chips concentrating.
  if (addressDelta < -0.5 && medianDelta > 0.5) {
    return { label: '收敛 · 收筹码', tone: 'up', addressDelta, medianDelta };
  }
  if (addressDelta > 0.5 && medianDelta < -0.5) {
    return { label: '扩张 · 派筹码', tone: 'down', addressDelta, medianDelta };
  }
  return { label: '震荡 · 无明显方向', tone: 'flat', addressDelta, medianDelta };
}

export default function BtcAddressTrend({ data }: { data: BtcAddressTrendView[] }) {
  const [range, setRange] = useState<RangeKey>('3Y');

  const all = useMemo(() => [...data].sort((a, b) => a.date.localeCompare(b.date)), [data]);
  const rows = useMemo(() => {
    if (!all.length) return [];
    const years = RANGES.find((r) => r.key === range)?.years ?? 3;
    const cutoff = cutoffDate(all[all.length - 1].date, years);
    return all.filter((r) => r.date >= cutoff);
  }, [all, range]);

  const reading = useMemo(() => deriveReading(rows), [rows]);

  const option = useMemo<EChartsOption>(() => {
    const dates = rows.map((r) => r.date);
    return {
      animation: false,
      backgroundColor: 'transparent',
      grid: { left: 64, right: 62, top: 28, bottom: 52 },
      legend: {
        top: 0,
        right: 0,
        itemWidth: 14,
        itemHeight: 8,
        textStyle: { color: '#64748b', fontSize: 11 },
        data: ['有余额地址数', '持仓中位数 BTC (估算)'],
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross', label: { show: true } },
      },
      xAxis: {
        type: 'category',
        data: dates,
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: '#64748b', hideOverlap: true },
        splitLine: { show: false },
      },
      yAxis: [
        {
          type: 'value',
          name: '有余额地址数',
          scale: true,
          nameTextStyle: { color: '#64748b', padding: [0, 0, 6, 0] },
          axisLabel: { color: '#64748b', formatter: (v: number) => fmtBtc(v) },
          splitLine: { lineStyle: { color: '#eef2f7' } },
        },
        {
          type: 'value',
          name: '持仓中位数 BTC (估算)',
          position: 'right',
          scale: true,
          nameTextStyle: { color: '#64748b', padding: [0, 0, 6, 0] },
          axisLabel: { color: '#64748b', formatter: (v: number) => v.toFixed(6) },
          splitLine: { show: false },
        },
      ],
      dataZoom: [{ type: 'inside', filterMode: 'none' }],
      series: [
        {
          name: '有余额地址数',
          type: 'line',
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 6,
          sampling: 'lttb',
          lineStyle: { width: 1.8, color: '#3b82f6' },
          itemStyle: { color: '#3b82f6' },
          areaStyle: { color: 'rgba(59,130,246,0.08)' },
          emphasis: { focus: 'series' as const },
          data: rows.map((r) => r.fundedAddresses),
        },
        {
          name: '持仓中位数 BTC (估算)',
          type: 'line',
          yAxisIndex: 1,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 6,
          sampling: 'lttb',
          connectNulls: false,
          lineStyle: { width: 1.8, color: '#f59e0b' },
          itemStyle: { color: '#f59e0b' },
          emphasis: { focus: 'series' as const },
          data: rows.map((r) => r.medianBtc),
        },
      ],
    };
  }, [rows]);

  if (!all.length) {
    return (
      <Card className="border-dashed bg-muted/30">
        <CardHeader>
          <CardTitle className="text-sm">地址数演变 — 暂无数据</CardTitle>
          <CardDescription>运行 `npm run btc:distribution` 采集 Coin Metrics 地址时间序列。</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const toneClass =
    reading?.tone === 'up'
      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
      : reading?.tone === 'down'
        ? 'border-amber-300 bg-amber-50 text-amber-800'
        : 'border-slate-200 bg-muted/30 text-muted-foreground';

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-4 border-b pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="h-4 w-4 text-primary" />
              地址数演变 · 筹码收敛 / 扩张
            </CardTitle>
            <CardDescription>
              全网有余额地址数与持仓中位数随时间变动 · Coin Metrics + Bitview 公开分档（免费无 key，周度重采样）
            </CardDescription>
          </div>
          <Badge variant="secondary" className="font-mono text-[10px]">
            {rows.length} weeks
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Time range
            </div>
            <ToggleGroup
              type="single"
              value={range}
              onValueChange={(next) => {
                const found = RANGES.find((r) => r.key === next);
                if (found) setRange(found.key as RangeKey);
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
          {reading && (
            <div className={`rounded-lg border px-4 py-2 ${toneClass}`}>
              <div className="text-[10px] font-semibold uppercase tracking-wider opacity-70">
                窗口判读 · {range}
              </div>
              <div className="text-sm font-semibold">{reading.label}</div>
              <div className="mt-0.5 font-mono text-[10px] opacity-80">
                地址数 {reading.addressDelta >= 0 ? '+' : ''}{reading.addressDelta.toFixed(1)}% ·
                中位数 {reading.medianDelta >= 0 ? '+' : ''}{reading.medianDelta.toFixed(1)}%
              </div>
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4 px-5 pb-5 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground">BTC</span>
          <span className="mr-auto">
            {rows.length ? `${rows[0].date} → ${rows[rows.length - 1].date}` : 'no data'}
          </span>
          {rows.length > 0 && (
            <span>
              最新 {fmt(rows[rows.length - 1].fundedAddresses)} 地址
              {rows[rows.length - 1].medianBtc !== null &&
                ` · 中位 ${rows[rows.length - 1].medianBtc!.toFixed(6)} BTC (${rows[rows.length - 1].medianBand})`}
            </span>
          )}
        </div>

        <div className="h-[320px] w-full">
          {rows.length > 0 ? (
            <ReactEChartsCore
              echarts={echarts}
              option={option}
              notMerge
              lazyUpdate
              style={{ height: '100%', width: '100%' }}
            />
          ) : (
            <div className="grid h-full place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">
              No data in this window.
            </div>
          )}
        </div>

        <div className="flex items-start gap-2 text-[10px] leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            有余额地址数下降、持仓中位数上升＝典型地址在增持（收敛 / 收筹码）；反之地址数上升、中位数下降＝筹码扩散（扩张 / 派筹码）。
            中位数由 Bitview 每日公开余额分档按分组中位数公式估算（档内均匀分布假设），并非官方直接发布的中位值；地址数来自 Coin Metrics，两者均为全网口径。
            地址不等于人，交易所与 ETF 托管地址代表众多用户。仅为描述性观察，非交易信号。
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
