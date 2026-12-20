// BTC on-chain address distribution panel. Renders the published balance-band
// table and the derived "top N addresses hold X% of supply" figures. All values
// come from the collector payload — no interpolation or power-law fitting.

import { useMemo } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsOption } from 'echarts';
import { Info, Wallet } from 'lucide-react';
import type { BtcDistributionPayload } from '@/api/payload';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

echarts.use([BarChart, LineChart, GridComponent, TooltipComponent, CanvasRenderer]);

const fmt = (value: number) => value.toLocaleString('en-US');
const fmtBtc = (value: number) =>
  value >= 1_000_000
    ? `${(value / 1_000_000).toFixed(2)}M`
    : value >= 1_000
      ? `${(value / 1_000).toFixed(1)}K`
      : fmt(value);

export default function BtcDistributionPanel({ data }: { data: BtcDistributionPayload }) {
  const { latest, thresholds, cumulative } = data;
  const headline = useMemo(
    () => thresholds.filter((t) => t.targetPct === 60 || t.targetPct === 80),
    [thresholds],
  );

  const option = useMemo<EChartsOption>(() => {
    const rows = [...cumulative].reverse(); // smallest balance first for the bar chart
    return {
      animation: false,
      backgroundColor: 'transparent',
      grid: { left: 56, right: 56, top: 28, bottom: 72 },
      legend: { show: false },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
      },
      xAxis: {
        type: 'category',
        data: rows.map((row) => (row.minBtc >= 1000 ? `${fmtBtc(row.minBtc)}+` : `${fmt(row.minBtc)}+`)),
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: '#64748b', interval: 0, rotate: 30, fontSize: 10 },
      },
      yAxis: [
        {
          type: 'value',
          name: '累计持币占比 %',
          min: 0,
          max: 100,
          nameTextStyle: { color: '#64748b', padding: [0, 0, 6, 0] },
          axisLabel: { color: '#64748b', formatter: (v: number) => `${v}%` },
          splitLine: { lineStyle: { color: '#eef2f7' } },
        },
        {
          type: 'value',
          name: '地址数',
          position: 'right',
          axisLabel: { color: '#64748b', formatter: (v: number) => fmtBtc(v) },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: '累计持币占比',
          type: 'bar',
          barWidth: '46%',
          data: rows.map((row) => row.cumulativePct),
          itemStyle: { color: '#3b82f6', borderRadius: [3, 3, 0, 0] },
        },
        {
          name: '地址数',
          type: 'line',
          yAxisIndex: 1,
          data: rows.map((row) => row.addresses),
          smooth: false,
          showSymbol: true,
          symbolSize: 5,
          lineStyle: { color: '#f59e0b', width: 1.6 },
          itemStyle: { color: '#f59e0b' },
        },
      ],
    };
  }, [cumulative]);

  if (!latest) {
    return (
      <Card className="border-dashed bg-muted/30">
        <CardHeader>
          <CardTitle className="text-sm">链上地址分布 — 暂无数据</CardTitle>
          <CardDescription>运行 `npm run btc:distribution` 采集公开分布快照。</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-4 border-b pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <Wallet className="h-4 w-4 text-primary" />
              链上地址分布 · 集中度
            </CardTitle>
            <CardDescription>
              公开富榜按余额分档的地址数与持币占比 · 数据快照标注日期 {latest.sourceDate}
            </CardDescription>
          </div>
          <Badge variant="outline" className="font-normal text-muted-foreground">
            {fmt(latest.totalFundedAddresses)} 个有余额地址 · ~{fmtBtc(latest.totalBtc)} BTC
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-5 px-5 pb-5 pt-4">
        {/* Headline answer: how many addresses hold 60% / 80% of supply */}
        <div className="grid gap-3 sm:grid-cols-2">
          {headline.map((row) => (
            <div key={row.targetPct} className="rounded-lg border bg-muted/20 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                持有 {row.targetPct}% BTC 供给
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-semibold">{fmt(row.addresses)}</span>
                <span className="text-xs text-muted-foreground">个地址</span>
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                余额 ≥ {fmt(row.minBtc)} BTC 的地址合计持有 {row.cumulativePct}% 供给
                {!row.exact && '（达到该档边界即超过目标，非精确值）'}
              </div>
            </div>
          ))}
        </div>

        {/* Cumulative chart */}
        <div className="h-[300px] w-full">
          <ReactEChartsCore
            echarts={echarts}
            option={option}
            notMerge
            lazyUpdate
            style={{ height: '100%', width: '100%' }}
          />
        </div>

        {/* Published band table */}
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b bg-muted/40 text-[10px] uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2 text-left font-medium">余额区间 (BTC)</th>
                <th className="px-3 py-2 text-right font-medium">地址数</th>
                <th className="px-3 py-2 text-right font-medium">持有 BTC</th>
                <th className="px-3 py-2 text-right font-medium">占供给</th>
                <th className="px-3 py-2 text-right font-medium">累计地址</th>
                <th className="px-3 py-2 text-right font-medium">累计占比</th>
              </tr>
            </thead>
            <tbody>
              {latest.bands.map((band) => {
                const cum = cumulative.find((row) => row.minBtc === band.minBtc);
                return (
                  <tr key={band.label} className="border-b last:border-0">
                    <td className="px-3 py-2 font-medium">{band.label}</td>
                    <td className="px-3 py-2 text-right font-mono">{fmt(band.addresses)}</td>
                    <td className="px-3 py-2 text-right font-mono">{fmtBtc(band.btc)}</td>
                    <td className="px-3 py-2 text-right font-mono">{band.supplyPct}%</td>
                    <td className="px-3 py-2 text-right font-mono text-muted-foreground">
                      {cum ? fmt(cum.addresses) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-muted-foreground">
                      {cum ? `${cum.cumulativePct}%` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex items-start gap-2 text-[10px] leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            来源：{data.source}。这是带明确「截至日期」的公开快照，不是实时链上扫描。
            「前 N 个地址」由公开分档自上而下累加直接得出，未做任何插值或幂律拟合；达到目标占比的档位只公布到边界，故为保守估计。
            地址不等于人 —— 交易所冷钱包和 ETF 托管地址代表成千上万用户。仅为描述性观察，非交易信号。
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
