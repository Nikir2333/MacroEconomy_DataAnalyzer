// Rolling overseas attention panel (Google Trends 30d + Reddit 7d).
//
// Each watched Chinese keyword is shown with its English query and two
// independent sparklines. The numbers come from static JSON written by
// `npm run global-heat` (Node.js collector) and copied by `npm run sync`.
// Only the last 30 (Google) / 7 (Reddit) completed UTC days live in that
// payload — no long-term archive. Google Trends is a 0-100 relative index;
// Reddit is a post count. The two are not comparable with each other or with
// WeChat Index: use each column only to read one keyword's own trend.

import { useMemo, useState } from 'react';
import { AlertTriangle, Globe2 } from 'lucide-react';
import GlobalHeatDetailDialog, { type GlobalHeatDetailSelection } from '@/components/GlobalHeatDetailDialog';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type {
  GlobalHeatPayload,
  GlobalHeatPoint,
  GlobalHeatSeries,
  GlobalHeatSource,
} from '@/types';

const SOURCE_META: Record<GlobalHeatSource, { label: string; color: string }> = {
  google_trends: { label: 'Google Trends', color: '#2563eb' },
  reddit: { label: 'Reddit', color: '#ea580c' },
};

function formatValue(value: number, source: GlobalHeatSource): string {
  return source === 'reddit' ? `${Math.round(value)} 帖` : value.toFixed(1);
}

function deltaPercent(points: GlobalHeatPoint[]): number | null {
  if (points.length < 2 || points[0].value <= 0) return null;
  return ((points[points.length - 1].value - points[0].value) / points[0].value) * 100;
}

function SparklineCell({
  series,
  source,
  windowDays,
  onOpen,
}: {
  series: GlobalHeatSeries | undefined;
  source: GlobalHeatSource;
  windowDays: number;
  onOpen: () => void;
}) {
  const points = series?.points ?? [];
  const delta = deltaPercent(points);
  const meta = SOURCE_META[source];
  const latest = points.at(-1);

  if (points.length < 2) {
    const hint =
      series?.status === 'unconfigured'
        ? source === 'reddit'
          ? '待配置 Reddit OAuth'
          : '待采集'
        : series?.status === 'error'
          ? '获取失败'
          : '—';
    return (
      <div
        className="text-[10px] text-muted-foreground"
        title={series?.error ?? (source === 'reddit' ? '运行采集器前需设置 REDDIT_CLIENT_ID / SECRET' : undefined)}
      >
        {hint}
      </div>
    );
  }

  const width = 128;
  const height = 28;
  const pad = 3;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const coords = points.map((p, i) => ({
    x: pad + (i / (points.length - 1)) * (width - 2 * pad),
    y: height - pad - ((p.value - min) / span) * (height - 2 * pad),
    ...p,
  }));
  const path = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ');
  const deltaColor =
    delta === null || Math.abs(delta) < 0.05
      ? 'text-muted-foreground'
      : delta > 0
        ? 'text-red-600 dark:text-red-400'
        : 'text-green-600 dark:text-green-400';
  const tooltip = [
    `${meta.label} · ${series?.query ?? ''}`,
    ...points.map((p) => `${p.date}: ${formatValue(p.value, source)}`),
    series?.calibratedDaily && source === 'google_trends'
      ? `锚点估算约 ${Math.round(series.calibratedDaily).toLocaleString('en-US')} 次/日（非实测）`
      : '',
    series?.error ?? '',
  ]
    .filter(Boolean)
    .concat(`点击查看近 ${windowDays} 天大图`)
    .join('\n');

  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left transition-colors hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
      title={tooltip}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[28px] w-[128px] shrink-0 overflow-visible"
        aria-label={`${meta.label} 近 ${points.length} 天走势（窗口 ${windowDays} 天）`}
      >
        <path d={path} fill="none" stroke={meta.color} strokeWidth="1.5" strokeLinecap="round" />
        {coords.map((c) => (
          <circle
            key={c.date}
            cx={c.x}
            cy={c.y}
            r={points.length > 14 ? 1.1 : 1.8}
            fill={meta.color}
          />
        ))}
      </svg>
      <div className="flex min-w-[66px] flex-col leading-tight">
        <span className="font-mono text-[10px] font-medium tabular-nums">
          {latest ? formatValue(latest.value, source) : '—'}
        </span>
        {delta !== null && (
          <span
            className={`font-mono text-[9px] tabular-nums ${deltaColor}`}
            title={`区间首尾变化（近 ${points.length} 天，涨红跌绿）`}
          >
            {delta > 0 ? '+' : ''}
            {delta.toFixed(1)}%
          </span>
        )}
      </div>
      {series?.status === 'error' && (
        <AlertTriangle className="h-3 w-3 shrink-0 text-amber-500" />
      )}
    </button>
  );
}

export default function GlobalHeatPanel({
  keywords,
  payload,
}: {
  keywords: string[];
  payload: GlobalHeatPayload | null;
}) {
  const googleDays = payload?.sourceWindows?.google_trends ?? 30;
  const redditDays = payload?.sourceWindows?.reddit ?? 7;
  const gridCols = 'grid-cols-[minmax(115px,1fr)_minmax(215px,1.4fr)_minmax(215px,1.4fr)]';
  const [detail, setDetail] = useState<GlobalHeatDetailSelection | null>(null);

  const lookup = useMemo(() => {
    const byLabel = new Map<string, GlobalHeatSeries>();
    for (const s of payload?.series ?? []) {
      const key = `${s.source}:${s.keyword.toLowerCase()}`;
      byLabel.set(key, s);
    }
    const mappings = new Map<string, GlobalHeatPayload['mappings'][number]>();
    for (const m of payload?.mappings ?? []) mappings.set(m.label.toLowerCase(), m);
    return { byLabel, mappings };
  }, [payload]);

  return (
    <Card>
      <CardHeader className="border-b pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Globe2 className="h-4 w-4 text-primary" />
              海外热度 · 近 30 天
              <Badge variant="secondary" className="text-[10px]">
                Google Trends {googleDays}d + Reddit {redditDays}d
              </Badge>
            </CardTitle>
            <CardDescription>
              英文词查询 · Google 最近 {googleDays} 个完整自然日、Reddit 最近 {redditDays} 个（UTC，截至昨日）· 仅滚动保留
            </CardDescription>
          </div>
          <span className="text-[10px] text-muted-foreground">
            {payload ? `更新于 ${payload.updatedAt.slice(0, 16).replace('T', ' ')} UTC` : '未采集'} · 涨红跌绿
          </span>
        </div>
      </CardHeader>
      <CardContent className="pt-2">
        {keywords.length === 0 ? (
          <p className="py-3 text-[11px] text-muted-foreground">请先在上方添加热度关键词</p>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[540px]">
              <div
                className={`grid ${gridCols} items-center gap-2 border-b pb-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground`}
              >
                <span>关键词 / 英文词</span>
                <span>Google Trends · 0–100 · 近 {googleDays} 天</span>
                <span>Reddit · 匹配帖数 · 近 {redditDays} 天</span>
              </div>
              <div className="max-h-[360px] overflow-y-auto">
                {keywords.map((keyword) => {
                  const key = keyword.toLowerCase();
                  const mapping = lookup.mappings.get(key);
                  return (
                    <div
                      key={keyword}
                      className={`grid ${gridCols} items-center gap-2 border-b border-border/50 py-1.5 last:border-b-0`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-medium">{keyword}</div>
                        <div
                          className="truncate font-mono text-[9px] text-muted-foreground"
                          title={
                            mapping
                              ? `Google: ${mapping.googleQuery} · Reddit: ${mapping.redditTerms.join(' / ')}`
                              : '未配置英文映射，可在 src/global-heat-dictionary.ts 添加'
                          }
                        >
                          {mapping?.googleQuery ?? '未配置英文映射'}
                        </div>
                      </div>
                      <SparklineCell
                        source="google_trends"
                        windowDays={googleDays}
                        series={lookup.byLabel.get(`google_trends:${key}`)}
                        onOpen={() => {
                          const s = lookup.byLabel.get(`google_trends:${key}`);
                          if (s && s.points.length >= 2) {
                            setDetail({
                              keyword,
                              source: 'google_trends',
                              query: s.query,
                              series: s,
                              windowDays: googleDays,
                            });
                          }
                        }}
                      />
                      <SparklineCell
                        source="reddit"
                        windowDays={redditDays}
                        series={lookup.byLabel.get(`reddit:${key}`)}
                        onOpen={() => {
                          const s = lookup.byLabel.get(`reddit:${key}`);
                          if (s && s.points.length >= 2) {
                            setDetail({
                              keyword,
                              source: 'reddit',
                              query: s.query,
                              series: s,
                              windowDays: redditDays,
                            });
                          }
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
        {payload && (
          <p className="mt-2 flex items-start gap-1 text-[10px] leading-relaxed text-muted-foreground">
            <span className="shrink-0">说明：</span>
            <span>{payload.note}</span>
          </p>
        )}
      </CardContent>
      <GlobalHeatDetailDialog selection={detail} onClose={() => setDetail(null)} />
    </Card>
  );
}
