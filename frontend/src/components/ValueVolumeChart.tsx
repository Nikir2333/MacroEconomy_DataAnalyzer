// Value–Volume momentum chart for the A-share daily page. The calculation is
// imported from the Node engine so the browser view and the Excel/JSON output
// share exactly the same point-in-time logic. Four stacked panes share one
// time axis: push efficiency, percentiles, momentum score and quadrant state.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
} from 'lightweight-charts';
import type { MouseEventParams } from 'lightweight-charts';
import { ChartNoAxesCombined } from 'lucide-react';
import {
  buildVVAnalysis,
  QUADRANT_LEGEND,
  type Quadrant,
  type VVRow,
} from '../../../src/vv-momentum';
import { RANGES } from '@/config';
import { cutoffDate } from '@/lib/date';
import { cn } from '@/lib/utils';
import { useEquityChartStore } from '@/store/equity-chart';
import type { EquityDailyPayload } from '@/types';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

interface Props {
  payload: EquityDailyPayload;
}

interface HoverState {
  x: number;
  y: number;
  row: VVRow;
}

const UP = '#16a34a';
const DOWN = '#ef4444';
const BLUE = '#2563eb';
const AMBER = '#d97706';
const PURPLE = '#7c3aed';
const GRAY = '#94a3b8';

const STATE_COLORS: Record<Quadrant, string> = {
  volume_driven_move: BLUE,
  locked_float_push: UP,
  churning: AMBER,
  illiquid_stall: DOWN,
  transition: GRAY,
  insufficient: '#cbd5e1',
};

const SIGNAL_LABELS = {
  strong: '强',
  watch: '观察',
  neutral: '中性',
  weak: '弱',
} as const;

const fmt = (value: number | null, digits = 2) =>
  value === null || !Number.isFinite(value) ? '—' : value.toFixed(digits);
const fmtTurnover = (value: number | null) =>
  value === null || !Number.isFinite(value) ? '—' : `${value.toFixed(2)}%`;

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}

function LogicCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border bg-muted/20 p-3">
      <div className="mb-1 text-[11px] font-medium text-foreground">{title}</div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">{children}</p>
    </div>
  );
}

export default function ValueVolumeChart({ payload }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<HoverState | null>(null);
  const range = useEquityChartStore((state) => state.range);

  const rows = useMemo(
    () => [...payload.rows].sort((a, b) => a.date.localeCompare(b.date)),
    [payload.rows],
  );

  const analysis = useMemo(
    () => (rows.length > 0 ? buildVVAnalysis(rows, payload.code) : null),
    [rows, payload.code],
  );

  const years = RANGES.find((item) => item.key === range)?.years ?? 3;
  const visible = useMemo(() => {
    if (!analysis) return [];
    const latest = rows.length ? rows[rows.length - 1].date : '';
    const cutoff = latest ? cutoffDate(latest, years) : '';
    const startIndex = cutoff ? rows.findIndex((bar) => bar.date >= cutoff) : 0;
    const from = startIndex < 0 ? rows.length : startIndex;
    return analysis.rows.slice(from);
  }, [analysis, rows, years]);

  const latest = visible.length ? visible[visible.length - 1] : null;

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
      timeScale: { borderColor: '#e2e8f0', timeVisible: false, secondsVisible: false },
      crosshair: { mode: CrosshairMode.Normal },
    });

    const priceFormat = { type: 'price' as const, precision: 2, minMove: 0.01 };
    const rankFormat = { type: 'price' as const, precision: 2, minMove: 0.01 };
    const scoreFormat = { type: 'price' as const, precision: 0, minMove: 1 };

    const pushSeries = chart.addSeries(
      LineSeries,
      { color: BLUE, lineWidth: 2, priceFormat, crosshairMarkerRadius: 3 },
      0,
    );
    pushSeries.setData(
      visible.map((row) => ({
        time: row.date,
        value: row.pushEff ?? 0,
      })),
    );
    const pushRankSeries = chart.addSeries(
      LineSeries,
      { color: BLUE, lineWidth: 2, priceFormat: rankFormat },
      1,
    );
    pushRankSeries.setData(
      visible.map((row) => ({ time: row.date, value: row.pushRank ?? 0 })),
    );
    const liqRankSeries = chart.addSeries(
      LineSeries,
      { color: AMBER, lineWidth: 2, priceFormat: rankFormat },
      1,
    );
    liqRankSeries.setData(
      visible.map((row) => ({ time: row.date, value: row.liqRank ?? 0 })),
    );
    for (const level of [0.4, 0.6]) {
      const options = {
        price: level,
        color: GRAY,
        lineWidth: 1 as const,
        axisLabelVisible: true,
        title: '',
      };
      pushRankSeries.createPriceLine(options);
      liqRankSeries.createPriceLine(options);
    }

    const scoreSeries = chart.addSeries(
      LineSeries,
      { color: PURPLE, lineWidth: 2, priceFormat: scoreFormat },
      2,
    );
    scoreSeries.setData(visible.map((row) => ({ time: row.date, value: row.momentumScore })));
    for (const level of [40, 55, 70]) {
      scoreSeries.createPriceLine({
        price: level,
        color: GRAY,
        lineWidth: 1,
        axisLabelVisible: true,
        title: '',
      });
    }

    const stateSeries = chart.addSeries(
      HistogramSeries,
      { color: GRAY, priceFormat: { type: 'custom', formatter: () => '' } },
      3,
    );
    stateSeries.setData(
      visible.map((row) => ({
        time: row.date,
        value: 1,
        color: STATE_COLORS[row.quadrant],
      })),
    );
    // NOTE: do not call priceScale('right', 3).applyOptions({ visible: false }).
    // Hiding a single pane's price scale nulls out its axis widget while the
    // chart-level right axis stays visible, which makes adjustSizeImpl throw
    // "Value is null" and aborts drawing of every pane after the first.

    const rowByDate = new Map(visible.map((row) => [row.date, row]));
    const handleCrosshair = (param: MouseEventParams) => {
      if (!param.point || typeof param.time !== 'string') {
        setHover(null);
        return;
      }
      const row = rowByDate.get(param.time);
      setHover(row ? { x: param.point.x, y: param.point.y, row } : null);
    };
    chart.subscribeCrosshairMove(handleCrosshair);

    // setHeight() borrows pixels from the other panes on every call, so calling
    // it sequentially collapses the later panes to the 30px minimum. Stretch
    // factors distribute the available height proportionally instead.
    const paneWeights = [8, 4, 4, 1]; // pushEff / ranks / score / state band
    chart.panes().forEach((pane, index) => {
      pane.setStretchFactor(paneWeights[index] ?? 4);
    });
    chart.timeScale().fitContent();

    return () => {
      chart.unsubscribeCrosshairMove(handleCrosshair);
      setHover(null);
      chart.remove();
    };
  }, [visible]);

  const tooltipHeight = 260;
  const tooltipWidth = 270;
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
        hover.y > (containerRef.current?.clientHeight ?? 500) - tooltipHeight - 16
          ? hover.y - tooltipHeight - 12
          : hover.y + 12,
      )
    : 0;

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-3 border-b pb-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <ChartNoAxesCombined className="h-4 w-4 text-primary" />
              价量分析 · Value–Volume
            </CardTitle>
            <CardDescription>
              {payload.name} · {payload.code} · {payload.adjust} · 与主图同步的 {range} 窗口
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {latest && (
              <>
                <Badge variant="secondary" className="font-mono text-[10px]">
                  score {latest.momentumScore.toFixed(1)}
                </Badge>
                <Badge variant="outline" className="text-[10px] font-normal">
                  {SIGNAL_LABELS[latest.signal]}
                </Badge>
                <Badge variant="outline" className="text-[10px] font-normal">
                  {QUADRANT_LEGEND[latest.quadrant].label}
                </Badge>
              </>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4" style={{ background: BLUE }} /> pushEff / pushRank
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4" style={{ background: AMBER }} /> liqRank
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4" style={{ background: PURPLE }} /> momentumScore
          </span>
          <span>{visible.length} bars · point-in-time, no look-ahead</span>
        </div>
      </CardHeader>

      <CardContent className="px-5 pb-5 pt-4">
        <div className="relative w-full" style={{ height: 468 }}>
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
                'pointer-events-none absolute z-20 rounded-lg border bg-popover p-3',
                'text-[11px] text-popover-foreground shadow-md',
              )}
              style={{ left: tooltipLeft, top: tooltipTop, width: tooltipWidth }}
            >
              <div className="mb-2 flex items-center justify-between border-b pb-1.5">
                <span className="font-medium">{hover.row.date}</span>
                <span className="text-muted-foreground">{hover.row.direction}</span>
              </div>
              <DetailRow label="收盘" value={fmt(hover.row.close)} />
              <DetailRow label="换手率" value={fmtTurnover(hover.row.turnoverRate)} />
              <div className="my-1.5 border-t" />
              <DetailRow label="推动效率" value={fmt(hover.row.pushEff, 4)} />
              <DetailRow label="推力分位" value={fmt(hover.row.pushRank, 3)} />
              <DetailRow label="活跃分位" value={fmt(hover.row.liqRank, 3)} />
              <DetailRow
                label="活跃口径"
                value={hover.row.liqBasis === 'turnover_rate' ? '换手率' : '成交量'}
              />
              <DetailRow label="振幅 z" value={fmt(hover.row.ampZ)} />
              <div className="my-1.5 border-t" />
              <DetailRow label="状态" value={QUADRANT_LEGEND[hover.row.quadrant].label} />
              <DetailRow label="动量分" value={hover.row.momentumScore.toFixed(1)} />
              <DetailRow label="信号" value={SIGNAL_LABELS[hover.row.signal]} />
            </div>
          )}
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <LogicCard title="推动效率 pushEff">
            振幅率 × 10000 ÷ 成交量（手）：每万手推动多少振幅。越高说明抛压越轻、浮筹越少；它是旧口径 vv 的倒数。
          </LogicCard>
          <LogicCard title="分位 0.4 / 0.6">
            pushRank 与 liqRank 都只和过去 60 日同量纲数据比较。≥0.6 为强推/活跃，≤0.4 为弱推/清淡，中间为过渡。
          </LogicCard>
          <LogicCard title="四象限">
            强推×活跃=放量推动，强推×清淡=锁仓轻推，弱推×活跃=换手滞涨，弱推×清淡=流动性枯竭。强推下跌仍是放量推动，不代表上涨。
          </LogicCard>
          <LogicCard title="动量评分">
            40% 推力分位 + 30% 收盘位置 + 20% 五日收益分位 + 10% 方向确认振幅。≥70 强、≥55 观察、≥40 中性，否则弱。仅描述状态，不是买卖信号。
          </LogicCard>
        </div>
      </CardContent>
    </Card>
  );
}
