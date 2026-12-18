// Stock / 热搜 · 散户关注度周度快照.
//
// An observation layer, not a trading signal. Each weekly snapshot captures
// three public hot-search boards (Weibo / Douyin / Xiaohongshu) and scores how
// prominently investor-relevant concepts appear. The idea: when a speculative
// theme (gold, silver, Nvidia, ...) jumps onto several boards at once, retail
// attention is crowded — often a late-stage euphoria clue.
//
// All data is static: public/data/hot_search.json written by `npm run hot-search`.

import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Clock3, Flame, Info, TrendingUp } from "lucide-react";
import { loadGlobalHeatPayload, loadHotSearchPayload } from "@/api/payload";
import GlobalHeatPanel from "@/components/GlobalHeatPanel";
import HotKeywordEditor from "@/components/HotKeywordEditor";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  resolveKeywords,
  scoreWeekKeywords,
  type ResolvedKeyword,
} from "@/lib/hot-keywords";
import { useHotKeywordsStore } from "@/store/hot-keywords";
import type {
  GlobalHeatPayload,
  HotConceptScore,
  HotSearchBoard,
  HotSearchPayload,
  HotWeekSignal,
} from "@/types";

const PLATFORM_COLORS: Record<string, string> = {
  weibo: "#e11d48",
  douyin: "#0f172a",
  xiaohongshu: "#f43f5e",
};

const categoryLabel = (category: string): string =>
  ({
    "precious-metal": "贵金属",
    tech: "科技",
    energy: "能源",
    macro: "宏观",
    consumer: "消费",
    自定义: "自定义",
  }[category] ?? category);

const fmtHot = (hot: number | null): string => {
  if (hot === null || !Number.isFinite(hot)) return "—";
  if (hot >= 1e8) return `${(hot / 1e8).toFixed(1)}亿`;
  if (hot >= 1e4) return `${(hot / 1e4).toFixed(1)}万`;
  return String(hot);
};

const feverTone = (
  index: number
): { label: string; className: string; bar: string } => {
  if (index >= 60)
    return {
      label: "过热",
      className: "bg-red-600 text-white",
      bar: "#dc2626",
    };
  if (index >= 30)
    return {
      label: "升温",
      className: "bg-orange-500 text-white",
      bar: "#f97316",
    };
  if (index > 0)
    return {
      label: "平静",
      className: "bg-slate-500 text-white",
      bar: "#64748b",
    };
  return {
    label: "无信号",
    className: "bg-muted text-muted-foreground",
    bar: "#94a3b8",
  };
};

function FeverHeader({
  week,
  keywordCount,
}: {
  week: HotWeekSignal;
  keywordCount: number;
}) {
  const tone = feverTone(week.feverIndex);
  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Flame className="h-4 w-4 text-orange-500" />
              投机情绪温度 · {week.week}
            </CardTitle>
            <CardDescription>
              快照时间 {week.capturedAt.slice(0, 16).replace("T", " ")} UTC ·{" "}
              {week.boards.filter((b) => b.ok).length}/{week.boards.length}{" "}
              平台可用 · 基于 {keywordCount} 个已选关键词
            </CardDescription>
          </div>
          <Badge className={tone.className}>{tone.label}</Badge>
        </div>
      </CardHeader>
      <CardContent className="pt-5">
        <div className="flex items-end gap-4">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              狂热指数
            </div>
            <div className="font-mono text-4xl font-semibold tabular-nums">
              {week.feverIndex}
            </div>
            <div className="text-[10px] text-muted-foreground">
              0–100 · 投机概念关注度合计
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.min(100, week.feverIndex)}%`,
                  background: tone.bar,
                }}
              />
            </div>
            <div className="mt-2 flex justify-between text-[10px] text-muted-foreground">
              <span>0 冷清</span>
              <span>30 升温</span>
              <span>60 过热</span>
              <span>100 极端</span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function ConceptScoreRow({
  concept,
  max,
}: {
  concept: HotConceptScore;
  max: number;
}) {
  const width = max > 0 ? Math.max(2, (concept.score / max) * 100) : 0;
  return (
    <div className="grid grid-cols-[130px_1fr_64px] items-center gap-3 py-1.5 text-[11px]">
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-medium">{concept.label}</span>
        <span className="shrink-0 text-[9px] text-muted-foreground">
          {categoryLabel(concept.category)}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded bg-muted">
        <div
          className="h-full rounded"
          style={{
            width: `${width}%`,
            background: concept.speculative ? "#f97316" : "#64748b",
          }}
        />
      </div>
      <div className="text-right font-mono tabular-nums text-muted-foreground">
        {concept.score.toFixed(2)}
      </div>
    </div>
  );
}

function ConceptPanel({ week }: { week: HotWeekSignal }) {
  const active = week.concepts.filter((c) => c.hits > 0);
  const max = active[0]?.score ?? 1;
  return (
    <Card>
      <CardHeader className="border-b pb-4">
        <CardTitle className="flex items-center gap-2 text-base">
          <TrendingUp className="h-4 w-4 text-primary" />
          概念命中 · 本周
        </CardTitle>
        <CardDescription>
          {active.length} / {week.concepts.length} 个已选热度关键词被提及 ·
          橙色为投机观察项
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-3">
        {active.length === 0 ? (
          <p className="py-6 text-center text-[11px] text-muted-foreground">
            本周三平台热榜未命中任何已选热度关键词
          </p>
        ) : (
          <>
            {active.map((c) => (
              <ConceptScoreRow key={c.id} concept={c} max={max} />
            ))}
            <Separator className="my-3" />
            <div className="space-y-3">
              {active.slice(0, 6).map((c) => (
                <div key={c.id}>
                  <div className="mb-1 text-[10px] font-semibold text-foreground">
                    {c.label}
                  </div>
                  <div className="space-y-0.5">
                    {c.matches.slice(0, 5).map((m, i) => (
                      <div
                        key={`${m.platform}-${m.rank}-${i}`}
                        className="flex items-start gap-2 text-[10px] text-muted-foreground"
                      >
                        <span
                          className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{
                            background:
                              PLATFORM_COLORS[m.platform] ?? "#64748b",
                          }}
                        />
                        <span className="shrink-0 font-mono">#{m.rank}</span>
                        <a
                          href={m.url}
                          target="_blank"
                          rel="noreferrer"
                          className="truncate hover:text-foreground hover:underline"
                        >
                          {m.title}
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function BoardList({
  board,
  conceptLabels,
}: {
  board: HotSearchBoard;
  conceptLabels: Record<string, string>;
}) {
  return (
    <Card>
      <CardHeader className="border-b pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-sm">
            <span
              className="h-2 w-2 rounded-full"
              style={{
                background: PLATFORM_COLORS[board.platform] ?? "#64748b",
              }}
            />
            {board.name}
          </CardTitle>
          {board.ok ? (
            <Badge variant="secondary" className="text-[9px]">
              {board.items.length} 条
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="text-[9px] text-muted-foreground"
            >
              不可用
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="pt-2">
        {!board.ok || board.items.length === 0 ? (
          <p className="py-4 text-center text-[10px] text-muted-foreground">
            本周该平台未取到数据（可能限流）
          </p>
        ) : (
          <ol className="space-y-1">
            {board.items.map((item) => (
              <li
                key={`${item.rank}-${item.title}`}
                className="flex items-start gap-2 py-0.5 text-[11px]"
              >
                <span
                  className={`w-5 shrink-0 text-right font-mono tabular-nums ${
                    item.rank <= 3
                      ? "font-semibold text-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  {item.rank}
                </span>
                <div className="min-w-0 flex-1">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="line-clamp-1 hover:text-primary hover:underline"
                    title={item.title}
                  >
                    {item.title}
                  </a>
                  {item.concepts.length > 0 && (
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {item.concepts.map((id) => (
                        <span
                          key={id}
                          className="rounded bg-orange-500/15 px-1 py-px text-[9px] text-orange-700 dark:text-orange-300"
                        >
                          {conceptLabels[id] ?? id}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                  {fmtHot(item.hot)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

function WeekTrend({
  weeks,
  activeWeek,
  defs,
}: {
  weeks: HotWeekSignal[];
  activeWeek: string;
  defs: ResolvedKeyword[];
}) {
  const ordered = [...weeks].reverse(); // oldest first
  if (ordered.length < 2) return null;
  const scored = ordered.map((w) => scoreWeekKeywords(w, defs));
  const speculative = defs.filter((d) => d.speculative);
  const maxIndex = Math.max(10, ...scored.map((w) => w.feverIndex));
  return (
    <Card>
      <CardHeader className="border-b pb-4">
        <CardTitle className="text-base">投机概念 · 周度轨迹</CardTitle>
        <CardDescription>狂热指数与各投机概念得分随时间的演变</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-4">
        <div>
          <div className="mb-1.5 flex items-center justify-between text-[10px]">
            <span className="font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              狂热指数
            </span>
            <span className="font-mono text-muted-foreground">
              0 – {maxIndex}
            </span>
          </div>
          <div className="flex items-end gap-2">
            {scored.map((w) => {
              const tone = feverTone(w.feverIndex);
              return (
                <div
                  key={w.week}
                  className="flex min-w-0 flex-1 flex-col items-center gap-1"
                >
                  <span className="font-mono text-[9px] text-muted-foreground">
                    {w.feverIndex}
                  </span>
                  <div
                    className={`w-full rounded-t transition-all ${
                      w.week === activeWeek ? "ring-1 ring-primary" : ""
                    }`}
                    style={{
                      height: `${Math.max(
                        4,
                        (w.feverIndex / maxIndex) * 70
                      )}px`,
                      background: tone.bar,
                    }}
                  />
                  <span className="text-[8px] text-muted-foreground">
                    {w.week.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        <Separator />
        <div className="grid gap-2 sm:grid-cols-2">
          {speculative.map((def) => {
            const series = scored.map(
              (w) => w.concepts.find((c) => c.id === def.id)?.score ?? 0
            );
            const max = Math.max(0.1, ...series);
            return (
              <div key={def.id}>
                <div className="mb-1 text-[10px] font-medium">{def.label}</div>
                <div className="flex items-end gap-px">
                  {series.map((v, i) => (
                    <div
                      key={i}
                      className="flex-1 rounded-t bg-orange-500/70"
                      style={{ height: `${Math.max(2, (v / max) * 24)}px` }}
                      title={`${scored[i].week}: ${v}`}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function MethodologyPanel({ payload }: { payload: HotSearchPayload }) {
  return (
    <Card>
      <CardHeader className="border-b pb-4">
        <CardTitle className="flex items-center gap-2 text-base">
          <Info className="h-4 w-4 text-primary" />
          方法与局限
        </CardTitle>
        <CardDescription>
          描述性观察 · 非交易信号 · 数据来自 {payload.source}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 pt-4 text-[11px] leading-relaxed text-muted-foreground">
        <p>{payload.note}</p>
        <ul className="list-disc space-y-1 pl-4">
          <li>
            顶部「热度关键词」可自由增删（保存到浏览器本地）；命中按所选关键词与标题匹配，
            单条排名越靠前权重越高（第 1 名 = 1.0，第 20 名 =
            0.05），跨平台共振得分更高。
            修改关键词后本页各指标会基于已保存的周度原始榜单即时重算，无需重新抓取。
          </li>
          <li>
            狂热指数为所有已选投机关键词周度得分之和（上限 100）。它衡量的是
            <b>关注度</b>，
            不预测价格；高读数只说明情绪拥挤，拐点需自行结合价格与估值判断。
          </li>
          <li>
            数据源为公开聚合的微博 / 抖音 /
            小红书热榜，小红书常因限流返回空榜（标记"不可用"），
            三平台口径与热度数值不可直接比较，本页只比较排名与命中结构。
          </li>
          <li>
            每周快照覆盖该周最新一次抓取；历史数据在每周一自动追加，本页不触发取数。
          </li>
          <li>
            「海外热度 · 近 30 天」由纯 Node.js 采集器（
            <code className="font-mono">npm run global-heat</code>）
            生成：中文关键词经{" "}
            <code className="font-mono">src/global-heat-dictionary.ts</code>{" "}
            映射为英文词， Google Trends 取美国区最近 30 个完整自然日的 0–100
            相对热度（每次请求按该窗口重新归一化）， Reddit 取官方 Data API
            指定版块近 7 天标题匹配帖数 （需配置{" "}
            <code className="font-mono">REDDIT_CLIENT_ID / SECRET</code>
            ）。两列口径与窗口均不同，
            不可与其他平台数值横向比较或相加；本地仅滚动保留 Google 30 天 /
            Reddit 7 天（UTC，截至昨日）， 不做 Excel 或长期归档。
          </li>
          <li>
            微信指数观察暂未上线（官方无公开 API /
            导出）：代码中已预留数据源适配器与同步 hook （
            <code className="font-mono">src/lib/wechat-index-source.ts</code>
            ）， 日后接入时同样只本地滚动保留最近 7 天。
          </li>
        </ul>
      </CardContent>
    </Card>
  );
}

// 默认热度关键词（直接改这里即可，例如只留 ['黄金', '比特币', '白银']）。
// 改完代码后在页面上点一次「恢复默认」，或清除浏览器 localStorage 的
// ficc-hot-keywords-v1，否则会继续沿用上次保存的列表。
// 注意：新增的词若要在下方「海外热度」显示 Google/Reddit 列，需在
// src/global-heat-dictionary.ts 的 GLOBAL_HEAT_MAPPINGS 中补齐英文映射。
const DEFAULT_HOT_KEYWORDS: string[] = [
  "黄金",
  "白银",
  "英伟达",
  "AI / 大模型",
  "芯片 / 半导体",
  "加密货币",
];

export default function HotSearchPage() {
  const [payload, setPayload] = useState<HotSearchPayload | null>(null);
  const [globalHeat, setGlobalHeat] = useState<GlobalHeatPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeWeek, setActiveWeek] = useState<string | null>(null);
  const keywords = useHotKeywordsStore((state) => state.keywords);

  useEffect(() => {
    loadHotSearchPayload()
      .then((data) => {
        setPayload(data);
        setActiveWeek(data.weeks[0]?.week ?? null);
      })
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : String(e))
      );
    loadGlobalHeatPayload()
      .then(setGlobalHeat)
      .catch(() => setGlobalHeat(null));
  }, []);

  const defaults = DEFAULT_HOT_KEYWORDS;

  useEffect(() => {
    if (defaults.length > 0)
      useHotKeywordsStore.getState().initDefaults(defaults);
  }, [defaults]);

  const defs = useMemo(
    () => resolveKeywords(keywords, payload?.concepts ?? []),
    [keywords, payload]
  );
  const conceptLabels = useMemo(
    () => Object.fromEntries(defs.map((d) => [d.id, d.label])),
    [defs]
  );
  const week = useMemo(
    () =>
      payload?.weeks.find((w) => w.week === activeWeek) ??
      payload?.weeks[0] ??
      null,
    [payload, activeWeek]
  );
  const scoredWeek = useMemo(
    () => (week ? scoreWeekKeywords(week, defs) : null),
    [week, defs]
  );

  if (error) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          热搜 · 散户关注度
        </h1>
        <Card>
          <CardContent className="pt-6 text-sm text-destructive">
            {error}
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!payload || !scoredWeek) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          热搜 · 散户关注度
        </h1>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Clock3 className="h-4 w-4 animate-pulse" /> 加载周度快照…
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            热搜 · 散户关注度
          </h1>
          <p className="text-xs text-muted-foreground">
            三平台周度快照 · 投机概念拥挤度观察 · 非交易信号
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {payload.weeks.map((w) => (
            <button
              key={w.week}
              type="button"
              onClick={() => setActiveWeek(w.week)}
              className={`rounded-md border px-2 py-1 font-mono text-[10px] transition-colors ${
                w.week === scoredWeek.week
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:bg-muted"
              }`}
            >
              {w.week}
            </button>
          ))}
        </div>
      </div>

      <HotKeywordEditor concepts={payload.concepts} defaults={defaults} />

      <GlobalHeatPanel keywords={keywords} payload={globalHeat} />

      <FeverHeader week={scoredWeek} keywordCount={keywords.length} />

      <div className="grid gap-4 lg:grid-cols-2">
        <ConceptPanel week={scoredWeek} />
        <WeekTrend
          weeks={payload.weeks}
          activeWeek={scoredWeek.week}
          defs={defs}
        />
      </div>

      <div>
        <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          <ChevronRight className="h-3.5 w-3.5" />
          本周三平台热榜
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {scoredWeek.boards.map((b) => (
            <BoardList
              key={b.platform}
              board={b}
              conceptLabels={conceptLabels}
            />
          ))}
        </div>
      </div>

      <MethodologyPanel payload={payload} />
    </div>
  );
}
