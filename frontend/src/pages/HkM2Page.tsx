// Stock / HSI-HKD脉冲 (HK M2 pulse).
//
// A monthly, long-cycle view: HSI monthly close against Hong Kong-dollar M2
// growth and its quarterly acceleration. Raw inputs come from
// public/data/hk_m2.json. Unlike the dividend page this is a raw-data join —
// the two derived columns are computed by the collector, not in the browser.

import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Clock3, Info, Waves } from 'lucide-react';
import { loadHkM2Payload } from '@/api/payload';
import HkM2Chart from '@/components/HkM2Chart';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import type { HkM2Payload, RangeKey } from '@/types';

function MethodologyPanel({ updatedAt, months }: { updatedAt: string; months: number }) {
  return (
    <Card>
      <CardHeader className="border-b pb-4">
        <CardTitle className="flex items-center gap-2 text-base">
          <Info className="h-4 w-4 text-primary" />
          方法与数据来源
        </CardTitle>
        <CardDescription>
          描述性长周期观察，非交易信号 · {months} 个月度观测 · 负载更新 {updatedAt.slice(0, 10)}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 pt-4 text-[11px] leading-relaxed">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              指标构造
            </div>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
              <li>
                <span className="font-mono text-foreground">m2_yoy = M2[t] / M2[t−12] − 1</span>
                ，以百分数表示，取港币 M2（不含外币），避免汇率口径混入。
              </li>
              <li>
                <span className="font-mono text-foreground">m2_pulse = m2_yoy[t] − m2_yoy[t−3]</span>
                ，即同比增速的季度变化（百分点），正值=流动性加速，负值=减速。
              </li>
              <li>两列均由采集端按点计算，原始 M1/M2/M3 各币种列原样保留，不被覆盖。</li>
              <li>主图 HSI 用月线末个交易日收盘；脉冲柱状图以零轴分色（红加速 / 蓝减速）。</li>
            </ul>
          </div>
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              宏观含义
            </div>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
              <li>联系汇率下，港币 M2 的扩张与美元流动性、资金流入高度相关。</li>
              <li>恒生指数常被视为 USD-HKD 流动性的价格表达；脉冲拐点用于观察估值切换的节奏。</li>
              <li>本页仅做同步展示，不做回归、不做残差分解，也不给出买卖结论。</li>
              <li>2022 年 HKMA 口径调整已由季度 M2 修订项处理；跨年比较仍需注意制度差异。</li>
            </ul>
          </div>
        </div>

        <Separator />

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              数据源与口径
            </div>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
              <li>恒生指数：东方财富月线，secid 100.HSI，klt=103，取每月末交易日 OHLC。</li>
              <li>
                货币供应：HKMA <span className="font-mono">supply-unadjusted-fc</span>，合并 new / old
                两段，按月末对齐，单位百万港元。
              </li>
              <li>滚动五年窗口；store 额外保留 15 个月 warm-up 供最早月份找到 t-12 / t-15 基期，导出时裁掉。</li>
              <li>本地原始响应缓存于 data/raw/hk-m2/，取数失败时回退缓存，不删除已存数据。</li>
            </ul>
          </div>
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              已知局限
            </div>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
              <li>HKMA 货币供应公布有滞后，最新数月 M2 为空属正常，保持 null 不回填。</li>
              <li>同比 / 脉冲对基期敏感，个别月份修订会改变历史读数；以最新一版为准。</li>
              <li>月度频率、五年样本内的拐点有限，描述性强于统计推断。</li>
              <li>数据由每周六自动化统一刷新；本页不触发取数。</li>
            </ul>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function HkM2Page() {
  const [payload, setPayload] = useState<HkM2Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<RangeKey>('5Y');

  useEffect(() => {
    let active = true;
    setPayload(null);
    setError(null);
    loadHkM2Payload()
      .then((data) => {
        if (active) setPayload(data);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, []);

  const rows = useMemo(() => payload?.rows ?? [], [payload]);

  const stateCard = (title: string, description?: string) => (
    <Card className="mx-auto max-w-lg">
      <CardHeader className="text-center">
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
    </Card>
  );

  if (error) return stateCard('无法加载 HK M2 数据', error);
  if (!payload || rows.length === 0) {
    return stateCard('正在读取 HK M2 数据…', '读取 public/data/hk_m2.json');
  }

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <span>FICC</span>
            <ChevronRight className="h-3 w-3" />
            <span>Stock</span>
            <ChevronRight className="h-3 w-3" />
            <span className="font-medium text-foreground">HSI-HKD脉冲</span>
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">HSI-HKD脉冲</h1>
            <p className="mt-1 text-xs text-muted-foreground">
              HSI / HKD Liquidity Pulse · 月行长周期 · {rows.length} monthly observations
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="gap-1.5">
            <Waves className="h-3 w-3" />
            MONTHLY
          </Badge>
          <Badge variant="outline" className="gap-1.5 font-normal text-muted-foreground">
            <Clock3 className="h-3 w-3" />
            Payload updated {payload.updatedAt.slice(0, 10)}
          </Badge>
        </div>
      </header>

      <HkM2Chart rows={rows} range={range} onRangeChange={setRange} />

      <MethodologyPanel updatedAt={payload.updatedAt} months={rows.length} />
    </div>
  );
}
