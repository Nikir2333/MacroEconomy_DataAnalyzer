// Stock / China Dividend Heat Index.
//
// Dedicated page because this signal is daily and weight-driven, unlike the
// weekly CFTC positioning pages. Raw inputs come from public/data/dividend.json;
// the three-factor score is rebuilt here whenever the user moves a weight.

import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Clock3, Gauge, Info } from 'lucide-react';
import { loadDividendPayload } from '@/api/payload';
import {
  buildDividendSignal,
  DEFAULT_CONFIG,
  DEFAULT_WEIGHTS,
  forwardReturns,
  normalizedWeights,
  WEIGHT_PRESETS,
  type SignalConfig,
} from '@/lib/dividend-signal';
import DividendChart from '@/components/DividendChart';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import type { DividendPayload, ForwardHorizon, RangeKey } from '@/types';

type Weights = SignalConfig['weights'];

const WEIGHT_FIELDS: Array<{
  key: keyof Weights;
  label: string;
  hint: string;
  color: string;
}> = [
  {
    key: 'valuation',
    label: '估值 · 股债性价比',
    hint: 'ERP = 股息率 − 10Y 国债收益率；薄利差 → 高温',
    color: '#ef4444',
  },
  {
    key: 'crowding',
    label: '拥挤度 · 成交额占比',
    hint: '20 日中证红利成交额 / 中证800 成交额，取 250 日分位',
    color: '#f59e0b',
  },
  {
    key: 'sentiment',
    label: '情绪 · QVIX + 动量',
    hint: 'QVIX 分位 × 0.5 + 60 日价格动量分位 × 0.5',
    color: '#7c3aed',
  },
];

function WeightSlider({
  label,
  hint,
  color,
  value,
  normalized,
  onChange,
}: {
  label: string;
  hint: string;
  color: string;
  value: number;
  normalized: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: color }} />
          {label}
        </div>
        <div className="flex items-baseline gap-2 font-mono text-[11px] text-muted-foreground">
          <span>raw {value}</span>
          <span className="font-semibold text-foreground">{(normalized * 100).toFixed(0)}%</span>
        </div>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
        className="h-1.5 w-full cursor-pointer accent-blue-600"
      />
      <p className="text-[10px] leading-tight text-muted-foreground">{hint}</p>
    </div>
  );
}

function WeightPanel({
  weights,
  presetId,
  onPreset,
  onChange,
}: {
  weights: Weights;
  presetId: string;
  onPreset: (id: string) => void;
  onChange: (key: keyof Weights, value: number) => void;
}) {
  const normalized = normalizedWeights(weights);
  const active = WEIGHT_PRESETS.find((preset) => preset.id === presetId);

  return (
    <Card>
      <CardHeader className="gap-3 border-b pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <Gauge className="h-4 w-4 text-primary" />
              三因子权重
            </CardTitle>
            <CardDescription>
              权重无需归一，内部按总和归一；拖动滑块即时重算上方温度曲线
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            {WEIGHT_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                type="button"
                size="sm"
                variant={presetId === preset.id ? 'default' : 'outline'}
                className="h-7 px-2.5 text-[11px]"
                onClick={() => onPreset(preset.id)}
              >
                {preset.label}
                <span className="ml-1.5 font-mono opacity-80">
                  {Math.round(preset.weights.valuation * 100)}/
                  {Math.round(preset.weights.crowding * 100)}/
                  {Math.round(preset.weights.sentiment * 100)}
                </span>
              </Button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 pt-4">
        <div className="grid gap-5 md:grid-cols-3">
          {WEIGHT_FIELDS.map((field) => (
            <WeightSlider
              key={field.key}
              label={field.label}
              hint={field.hint}
              color={field.color}
              value={Math.round(weights[field.key] * 100)}
              normalized={normalized[field.key]}
              onChange={(value) => onChange(field.key, value)}
            />
          ))}
        </div>
        <Separator />
        <div className="rounded-lg bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
          <span className="font-semibold text-foreground">
            {active ? active.label : '自定义权重'}
          </span>
          {' — '}
          {active
            ? active.rationale
            : `当前归一化权重 ${(normalized.valuation * 100).toFixed(0)} / ${(normalized.crowding * 100).toFixed(0)} / ${(normalized.sentiment * 100).toFixed(0)}。点击预设可回到可复现的基准组合。`}
        </div>
      </CardContent>
    </Card>
  );
}

const VALIDATION_ROWS = [
  { horizon: '3M', ic: '-0.149', t: '-1.00', spread: '2.16%', verdict: '不显著' },
  { horizon: '6M', ic: '-0.225', t: '-2.02', spread: '3.09%', verdict: '边缘显著 · 默认' },
  { horizon: '12M', ic: '-0.069', t: '-1.09', spread: '0.65%', verdict: '不显著' },
];

function MethodologyPanel() {
  return (
    <Card>
      <CardHeader className="border-b pb-4">
        <CardTitle className="flex items-center gap-2 text-base">
          <Info className="h-4 w-4 text-primary" />
          研究方法与验证结果
        </CardTitle>
        <CardDescription>
          重构算法，非南方基金官方口径。统计基于 2021-12-06 至 2026-12-11 的 1217 个交易日。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 pt-4 text-[11px] leading-relaxed">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              构造方式
            </div>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
              <li>估值分：股债利差映射到 0–100，利差越薄温度越高（0pp→100，6pp→0 的线性刻度）。</li>
              <li>拥挤分：20 日指数成交额占中证800 比重，在自身过去 250 日中的分位。</li>
              <li>情绪分：QVIX 分位与 60 日动量分位各占一半；QVIX 覆盖约 223 天，其余日退化为两因子。</li>
              <li>合成温度：三因子按当前权重加权（自动归一），0–100，20 以下过冷、80 以上过热。</li>
            </ul>
          </div>
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              前视收益验证（Spearman IC / Newey-West t）
            </div>
            <table className="w-full border-collapse font-mono">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-1 font-normal">期限</th>
                  <th className="py-1 font-normal">合成 IC</th>
                  <th className="py-1 font-normal">NW-t</th>
                  <th className="py-1 font-normal">冷−热价差</th>
                  <th className="py-1 font-normal">判定</th>
                </tr>
              </thead>
              <tbody>
                {VALIDATION_ROWS.map((row) => (
                  <tr
                    key={row.horizon}
                    className={`border-b last:border-0 ${row.horizon === '6M' ? 'font-semibold text-foreground' : ''}`}
                  >
                    <td className="py-1.5">{row.horizon}</td>
                    <td className="py-1.5">{row.ic}</td>
                    <td className="py-1.5">{row.t}</td>
                    <td className="py-1.5">{row.spread}</td>
                    <td className="py-1.5 font-sans">{row.verdict}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-muted-foreground">
              6M 是唯一 |NW-t| 接近 2 的期限，且与原文“6 个月最佳”一致，因此作为默认前视口径。
            </p>
          </div>
        </div>

        <Separator />

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              因子证据与权重含义
            </div>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
              <li>估值：6M IC −0.334 / NW-t −1.88，三个期限符号一致，是最稳的一腿 → 推荐权重上调至 60%。</li>
              <li>拥挤度：6M IC −0.109 / NW-t −0.72，12M 反号 → 只保留 20%。</li>
              <li>情绪：6M IC −0.209 / NW-t −0.82，但有效样本仅约 178 天 → 保留 20% 并单独展示 QVIX。</li>
              <li>QVIX 单独对 6M 收益 IC = −0.171：恐慌越高、后续收益越高，把它当“热度”方向存疑，故从合成里降权、在图里单独看。</li>
            </ul>
          </div>
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              数据源与局限
            </div>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
              <li>中证指数（D/P2、PE-TTM）、中债 10Y、东方财富日线成交额、300ETF QVIX；每周末一次性补齐。</li>
              <li>历史股息率由稳定支付率约 0.465 除以 PE-TTM 反推，非官方公布值。</li>
              <li>前视窗口重叠：6M 口径五年内仅约 10 个独立样本，IC 仅作描述性证据。</li>
              <li>收益为价格收益，不含分红；未计交易成本，不等于可交易策略。</li>
            </ul>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function DividendPage() {
  const [payload, setPayload] = useState<DividendPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [weights, setWeights] = useState<Weights>({ ...DEFAULT_WEIGHTS });
  const [presetId, setPresetId] = useState('default');
  const [range, setRange] = useState<RangeKey>('5Y');
  const [horizon, setHorizon] = useState<ForwardHorizon>('6M');

  useEffect(() => {
    let active = true;
    setPayload(null);
    setError(null);
    loadDividendPayload()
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

  const rows = useMemo(
    () => [...(payload?.rows ?? [])].sort((a, b) => a.date.localeCompare(b.date)),
    [payload],
  );

  const signal = useMemo(
    () => buildDividendSignal(rows, { ...DEFAULT_CONFIG, weights }),
    [rows, weights],
  );

  const forward = useMemo(() => {
    const days = horizon === '3M' ? 63 : horizon === '6M' ? 126 : 252;
    return forwardReturns(rows, days);
  }, [rows, horizon]);

  const stateCard = (title: string, description?: string) => (
    <Card className="mx-auto max-w-lg">
      <CardHeader className="text-center">
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
    </Card>
  );

  if (error) return stateCard('无法加载红利数据', error);
  if (!payload || rows.length === 0) {
    return stateCard('正在读取红利数据…', '读取 public/data/dividend.json');
  }

  const onPreset = (id: string) => {
    const preset = WEIGHT_PRESETS.find((item) => item.id === id);
    if (!preset) return;
    setPresetId(id);
    setWeights({ ...preset.weights });
  };

  const onChange = (key: keyof Weights, value: number) => {
    setPresetId('custom');
    setWeights((current) => ({ ...current, [key]: value / 100 }));
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <span>FICC</span>
            <ChevronRight className="h-3 w-3" />
            <span>Stock</span>
            <ChevronRight className="h-3 w-3" />
            <span className="font-medium text-foreground">中国红利热度</span>
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">中国红利热度</h1>
            <p className="mt-1 text-xs text-muted-foreground">
              China Dividend Heat Index (CDHI) · 三因子重构 · {rows.length} daily observations
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="gap-1.5">
            <Gauge className="h-3 w-3" />
            DAILY
          </Badge>
          <Badge variant="outline" className="gap-1.5 font-normal text-muted-foreground">
            <Clock3 className="h-3 w-3" />
            Payload updated {payload.updatedAt.slice(0, 10)}
          </Badge>
        </div>
      </header>

      <DividendChart
        rows={rows}
        signal={signal}
        forward={forward}
        horizon={horizon}
        range={range}
        onHorizonChange={setHorizon}
        onRangeChange={setRange}
      />

      <WeightPanel
        weights={weights}
        presetId={presetId}
        onPreset={onPreset}
        onChange={onChange}
      />

      <MethodologyPanel />
    </div>
  );
}
