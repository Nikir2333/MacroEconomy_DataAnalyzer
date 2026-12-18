'use strict';

// Rolling overseas attention collector — pure Node.js / TypeScript.
//
//   npm run global-heat               fetch Google Trends + Reddit (if configured)
//   node dist/global-heat.js --only=google_trends
//   node dist/global-heat.js --only=reddit
//   node dist/global-heat.js --from-cache --only=google_trends   (offline rebuild)
//   node dist/global-heat.js --dry-run
//
// Sources (both Node.js, no Python required):
//   1. Google Trends via `google-trends-for-agent` (MIT, TypeScript, Node 20+):
//      unofficial web endpoint, US / today 1-m (last 30 days, daily 0-100
//      relative interest; earlier now 7-d hourly snapshots are aggregated to
//      daily averages). No key required, but may be rate limited (429).
//      Official Google Trends API (alpha) can replace this adapter later.
//   2. Reddit official Data API via native fetch + app-only OAuth:
//      set REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET (and optional
//      REDDIT_USER_AGENT with your /u/ handle). Free tier: 100 QPM,
//      non-commercial use requires Reddit's approval. Counts matching posts
//      from the past week (t=week) across finance subreddits, bucketed by UTC date.
//
// Retention: Google keeps the most recent 30 completed UTC days, Reddit keeps 7,
// in output/Stock/global_heat.json — no Excel, no long-term archive. Both
// sources write into the same rolling series structure; a failed source
// preserves any previously stored points instead of wiping them.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OUTPUT_DIR } from './config';
import { GLOBAL_HEAT_MAPPINGS, type GlobalHeatMapping } from './src/global-heat-dictionary';

const GOOGLE_WINDOW_DAYS = 30;
const REDDIT_WINDOW_DAYS = 7;
const GOOGLE_TIME_RANGE = 'today 1-m';
const OUTPUT_FILE = path.join(OUTPUT_DIR, 'Stock', 'global_heat.json');
// gtfa's snapshot cache is an intermediate artifact, not project data. Keep it
// in the OS temp dir (overridable via GLOBAL_HEAT_CACHE_DIR) so running the
// collector never litters the repo with dozens of UUID-named JSON files.
const CACHE_ROOT = process.env.GLOBAL_HEAT_CACHE_DIR || path.join(os.tmpdir(), 'data-analyzer-gtfa');
const GTFA_CACHE_DIR = path.join(CACHE_ROOT, 'snapshots');
const GOOGLE_GEO = process.env.GLOBAL_HEAT_GEO || 'US';
const USER_AGENT =
  process.env.REDDIT_USER_AGENT || 'ficc-positioning-observation/1.0 (by /u/data-analyzer)';

type HeatSource = 'google_trends' | 'reddit';
type SeriesStatus = 'ok' | 'unconfigured' | 'error';

export interface GlobalHeatPoint {
  /** UTC calendar date, yyyy-mm-dd. */
  date: string;
  /** 0-100 relative interest (Google) or matched post count (Reddit). */
  value: number;
}

export interface GlobalHeatSeries {
  keyword: string;
  query: string;
  source: HeatSource;
  unit: string;
  status: SeriesStatus;
  points: GlobalHeatPoint[];
  /** Anchor-calibrated daily search estimate, when available (not measured volume). */
  calibratedDaily?: number | null;
  error?: string;
}

export interface GlobalHeatPayload {
  title: string;
  updatedAt: string;
  /** Legacy max rolling window (now equals GOOGLE_WINDOW_DAYS). */
  windowDays: number;
  /** Per-source rolling window in completed UTC days. */
  sourceWindows: Record<HeatSource, number>;
  geo: string;
  subreddits: string[];
  mappings: GlobalHeatMapping[];
  series: GlobalHeatSeries[];
  note: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function utcDate(offsetDays = 0): string {
  return new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

/** Last N *completed* UTC days (yesterday and the N-1 before it), so neither
 *  source is distorted by a partial current day. */
function cutoffDate(windowDays: number): string {
  return utcDate(-windowDays);
}

function lastCompletedDate(): string {
  return utcDate(-1);
}

function windowFor(source: HeatSource): number {
  return source === 'google_trends' ? GOOGLE_WINDOW_DAYS : REDDIT_WINDOW_DAYS;
}

/** Keep at most `windowDays` completed UTC calendar days, one value per date, ascending. */
function prune(points: GlobalHeatPoint[], windowDays: number): GlobalHeatPoint[] {
  const cutoff = cutoffDate(windowDays);
  const last = lastCompletedDate();
  const byDate = new Map<string, number>();
  for (const p of points) {
    if (DATE_RE.test(p.date) && p.date >= cutoff && p.date <= last && Number.isFinite(p.value)) {
      byDate.set(p.date, p.value);
    }
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-windowDays)
    .map(([date, value]) => ({ date, value: Math.round(value * 10) / 10 }));
}

function readExisting(): GlobalHeatPayload | null {
  if (!fs.existsSync(OUTPUT_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(OUTPUT_FILE, 'utf8')) as GlobalHeatPayload;
  } catch {
    return null;
  }
}

function mergeSeries(
  existing: GlobalHeatSeries | undefined,
  fresh: Omit<GlobalHeatSeries, 'points'> & { points: GlobalHeatPoint[]; replace?: boolean },
): GlobalHeatSeries {
  const oldPoints = existing?.points ?? [];
  const windowDays = windowFor(fresh.source);
  const points = fresh.replace
    ? prune(fresh.points, windowDays)
    : prune([...oldPoints, ...fresh.points], windowDays);
  return {
    keyword: fresh.keyword,
    query: fresh.query,
    source: fresh.source,
    unit: fresh.unit,
    status: fresh.status,
    points,
    ...(fresh.calibratedDaily !== undefined ? { calibratedDaily: fresh.calibratedDaily } : {}),
    ...(fresh.error ? { error: fresh.error } : {}),
  };
}

class UnconfiguredError extends Error {}

// ---- Google Trends adapter (Node.js via google-trends-for-agent) ----

interface GtfaInterestPoint {
  time: string;
  value: number;
  hasData?: boolean;
}
interface GtfaSnapshot {
  status: string;
  error?: { message?: string };
  interest: { points: GtfaInterestPoint[] };
}
interface GtfaAskResult {
  snapshot: GtfaSnapshot;
}
type AskTerm = (
  term: string,
  opts: {
    filter: { geo: string; time: string };
    refresh: 'always';
    store: unknown;
  },
) => Promise<GtfaAskResult>;

/** Aggregate gtfa's points into completed-day values (daily for `today 1-m`,
 *  hourly averages for `now 7-d` cache snapshots). */
function aggregateGooglePoints(raw: GtfaInterestPoint[]): GlobalHeatPoint[] {
  const buckets = new Map<string, { sum: number; count: number }>();
  for (const point of raw) {
    if (point.hasData === false || !Number.isFinite(point.value)) continue;
    const date = String(point.time).slice(0, 10);
    if (!DATE_RE.test(date)) continue;
    const bucket = buckets.get(date) ?? { sum: 0, count: 0 };
    bucket.sum += point.value;
    bucket.count += 1;
    buckets.set(date, bucket);
  }
  const hourly = [...buckets.values()].some((b) => b.count >= 12);
  const last = lastCompletedDate();
  return [...buckets.entries()]
    // Drop the in-progress UTC day (partial hourly samples / half-built daily point).
    .filter(([date, b]) => date <= last && (hourly ? b.count >= 12 : b.count >= 1))
    .map(([date, b]) => ({ date, value: b.sum / b.count }))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-GOOGLE_WINDOW_DAYS);
}

async function fetchGoogleTrends(
  mapping: GlobalHeatMapping,
): Promise<{ points: GlobalHeatPoint[]; calibratedDaily: number | null }> {
  // Dynamic import keeps the root TypeScript build CommonJS-compatible while
  // loading the ESM-only google-trends-for-agent package.
  const moduleName = 'google-trends-for-agent';
  const mod = (await import(moduleName)) as unknown as {
    askTerm: AskTerm;
    SnapshotStore: new (dir: string) => unknown;
  };
  // askTerm performs a single request for the primary window (unlike
  // fetchTrafficSnapshot, which also fetches an extra now 7-d comparison and
  // doubles both the quota usage and the number of cache files).
  const result = await mod.askTerm(mapping.googleQuery, {
    filter: { geo: GOOGLE_GEO, time: GOOGLE_TIME_RANGE },
    refresh: 'always',
    store: new mod.SnapshotStore(GTFA_CACHE_DIR),
  });
  const snap = result.snapshot;
  if (snap.status === 'error' || snap.status === 'blocked') {
    throw new Error(snap.error?.message ?? `Google Trends ${snap.status}`);
  }
  const points = aggregateGooglePoints(snap.interest.points);
  if (points.length === 0) throw new Error('Google Trends 近 30 天无足够日度样本');
  return { points, calibratedDaily: null };
}

/** Offline rebuild from gtfa's local snapshot cache (no network, no new quota).
 *  Only reuse snapshots from the same time range so 0-100 scales are not mixed. */
function readCachedGooglePoints(term: string): GlobalHeatPoint[] {
  if (!fs.existsSync(GTFA_CACHE_DIR)) return [];
  const key = term.trim().toLowerCase();
  for (const dir of fs.readdirSync(GTFA_CACHE_DIR)) {
    const dirPath = path.join(GTFA_CACHE_DIR, dir);
    if (!fs.statSync(dirPath).isDirectory()) continue;
    const files = fs.readdirSync(dirPath).sort().reverse();
    for (const file of files) {
      try {
        const snap = JSON.parse(fs.readFileSync(path.join(dirPath, file), 'utf8')) as {
          term?: string;
          filter?: { time?: string };
          interest?: { points?: GtfaInterestPoint[] };
        };
        if ((snap.term ?? '').trim().toLowerCase() !== key) continue;
        if (snap.filter?.time && snap.filter.time !== GOOGLE_TIME_RANGE) continue;
        const points = aggregateGooglePoints(snap.interest?.points ?? []);
        if (points.length > 0) return points;
      } catch {
        // Ignore malformed cache files.
      }
    }
  }
  return [];
}

/** Keep at most one recent snapshot per keyword (plus 30-day cutoff) so the
 *  temp cache never accumulates hundreds of files. */
function pruneGtfaCache(): void {
  if (!fs.existsSync(GTFA_CACHE_DIR)) return;
  const cutoff = cutoffDate(GOOGLE_WINDOW_DAYS);
  for (const dir of fs.readdirSync(GTFA_CACHE_DIR)) {
    const dirPath = path.join(GTFA_CACHE_DIR, dir);
    if (!fs.statSync(dirPath).isDirectory()) continue;
    const files = fs
      .readdirSync(dirPath)
      .filter((file) => !DATE_RE.test(file.slice(0, 10)) || file.slice(0, 10) >= cutoff)
      .sort()
      .reverse();
    for (const file of fs.readdirSync(dirPath)) {
      if (!files.includes(file)) fs.rmSync(path.join(dirPath, file), { force: true });
    }
    // Keep the two newest snapshots per term (fallback if the latest failed);
    // the 30-day series itself is persisted in global_heat.json.
    for (const file of files.slice(2)) {
      fs.rmSync(path.join(dirPath, file), { force: true });
    }
  }
}

// ---- Reddit official Data API adapter (Node.js native fetch) ----

async function redditAccessToken(): Promise<string> {
  const id = process.env.REDDIT_CLIENT_ID;
  const secret = process.env.REDDIT_CLIENT_SECRET;
  if (!id || !secret) {
    throw new UnconfiguredError('未配置 REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET');
  }
  let response: Response;
  try {
    response = await fetch('https://www.reddit.com/api/v1/access_token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': USER_AGENT,
      },
      body: 'grant_type=client_credentials',
    });
  } catch (error) {
    throw new Error(
      `Reddit 官方 API 不可达（需可访问 oauth.reddit.com）: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!response.ok) {
    throw new Error(`Reddit OAuth ${response.status}: ${(await response.text()).slice(0, 140)}`);
  }
  const data = (await response.json()) as { access_token?: string };
  if (!data.access_token) throw new Error('Reddit OAuth 未返回 access_token');
  return data.access_token;
}

interface RedditListingChild {
  data?: { id?: string; title?: string; created_utc?: number };
}

async function fetchRedditPosts(
  mapping: GlobalHeatMapping,
  token: string,
): Promise<GlobalHeatPoint[]> {
  const term = mapping.redditTerms[0] ?? mapping.label;
  const patterns = mapping.redditTerms.map(
    (t) => new RegExp(`(^|[^a-z0-9])${escapeRegExp(t)}([^a-z0-9]|$)`, 'i'),
  );
  const seen = new Map<string, string>(); // post id -> UTC date
  const headers = { Authorization: `Bearer ${token}`, 'User-Agent': USER_AGENT };

  for (const sub of mapping.subreddits) {
    const url =
      `https://oauth.reddit.com/r/${encodeURIComponent(sub)}/search` +
      `?q=${encodeURIComponent(term)}&restrict_sr=1&sort=new&t=week&limit=100`;
    const response = await fetch(url, { headers });
    if (response.status === 429) {
      await sleep(1500);
      continue;
    }
    if (!response.ok) throw new Error(`r/${sub} 返回 ${response.status}`);
    const body = (await response.json()) as { data?: { children?: RedditListingChild[] } };
    for (const child of body.data?.children ?? []) {
      const post = child.data;
      if (!post?.id || !post.title || !post.created_utc) continue;
      const title = post.title;
      if (!patterns.some((re) => re.test(title))) continue;
      const date = new Date(post.created_utc * 1000).toISOString().slice(0, 10);
      if (!seen.has(post.id)) seen.set(post.id, date);
    }
    await sleep(120); // stay well under the 100 QPM free limit
  }

  const counts = new Map<string, number>();
  for (const date of seen.values()) {
    if (date >= cutoffDate(REDDIT_WINDOW_DAYS) && date <= lastCompletedDate()) {
      counts.set(date, (counts.get(date) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-REDDIT_WINDOW_DAYS)
    .map(([date, value]) => ({ date, value }));
}

// ---- Main ----

async function main(): Promise<void> {
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? new Set(onlyArg.slice('--only='.length).split(',')) : null;
  const dryRun = process.argv.includes('--dry-run');
  const fromCache = process.argv.includes('--from-cache');
  const force = process.argv.includes('--force');
  const runGoogle = !only || only.has('google_trends');
  const runReddit = !only || only.has('reddit');

  const existing = readExisting();
  const byKey = new Map<string, GlobalHeatSeries>();
  for (const s of existing?.series ?? []) byKey.set(`${s.source}:${s.keyword}`, s);

  // Resolve Reddit OAuth once for the whole run.
  let redditToken: string | null = null;
  let redditConfigError: string | null = null;
  if (runReddit) {
    try {
      redditToken = await redditAccessToken();
    } catch (error) {
      redditConfigError = error instanceof Error ? error.message : String(error);
    }
  }

  let googleBlockedMessage: string | null = null;
  let consecutiveGoogleBlocks = 0;

  mappingsLoop: for (const mapping of GLOBAL_HEAT_MAPPINGS) {
    if (runGoogle) {
      const key = `google_trends:${mapping.label}`;
      try {
        // Circuit-break only after several consecutive throttles, so a single
        // flaky keyword cannot block the rest of the batch.
        if (googleBlockedMessage) throw new Error(googleBlockedMessage);
        if (dryRun) throw new Error('dry-run');
        // Incremental backfill: don't re-hit Google for keywords that already
        // have a full 30-day window, so rate-limit budget goes to missing ones.
        const prev = byKey.get(key);
        if (
          !force &&
          !fromCache &&
          prev?.status === 'ok' &&
          prev.points.length >= GOOGLE_WINDOW_DAYS
        ) {
          console.log(`[global-heat] Google/${mapping.label}: already complete (${prev.points.length}d), skipped`);
          await sleep(80);
          continue mappingsLoop;
        }
        const { points, calibratedDaily } = fromCache
          ? { points: readCachedGooglePoints(mapping.googleQuery), calibratedDaily: null }
          : await fetchGoogleTrends(mapping);
        if (points.length === 0) throw new Error('无可用 Google Trends 近 30 天缓存（需先联网采集一次 today 1-m）');
        byKey.set(
          key,
          mergeSeries(byKey.get(key), {
            keyword: mapping.label,
            query: mapping.googleQuery,
            source: 'google_trends',
            unit: '0-100 相对热度',
            status: 'ok',
            points,
            calibratedDaily,
            replace: true,
          }),
        );
        consecutiveGoogleBlocks = 0;
        console.log(
          `[global-heat] Google/${mapping.label} (${mapping.googleQuery}): ` +
            `${points.length}d, latest ${points.at(-1)?.value ?? '-'}` +
            (calibratedDaily ? `, ~${Math.round(calibratedDaily).toLocaleString('en-US')}/day(est)` : ''),
        );
        await sleep(400); // be gentle with the unofficial endpoint
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // Only circuit-break after repeated explicit throttling; transient
        // network errors or one flaky term should not block the whole batch.
        if (/challenge|CAPTCHA|BLOCKED|RATE_LIMITED|unusual traffic/i.test(message)) {
          consecutiveGoogleBlocks += 1;
          if (consecutiveGoogleBlocks >= 3) {
            googleBlockedMessage = 'Google Trends 上游连续受限，本轮剩余关键词已跳过，请稍后或换代理重试';
          }
        } else {
          consecutiveGoogleBlocks = 0;
        }
        const prev = byKey.get(key);
        byKey.set(
          key,
          mergeSeries(prev, {
            keyword: mapping.label,
            query: mapping.googleQuery,
            source: 'google_trends',
            unit: '0-100 相对热度',
            status: dryRun ? 'unconfigured' : 'error',
            points: [],
            error:
              prev?.points?.length
                ? `${message}（当前保留上次采集的 ${prev.points.length} 天数据，待网络恢复后重采 30 天）`
                : message,
          }),
        );
        console.warn(`[global-heat] Google/${mapping.label} skipped: ${message}`);
      }
    }

    if (runReddit) {
      const key = `reddit:${mapping.label}`;
      try {
        if (redditConfigError) throw new UnconfiguredError(redditConfigError);
        const points = await fetchRedditPosts(mapping, redditToken!);
        byKey.set(
          key,
          mergeSeries(byKey.get(key), {
            keyword: mapping.label,
            query: mapping.redditTerms[0],
            source: 'reddit',
            unit: '近 7 天匹配帖数',
            status: 'ok',
            points,
            replace: true,
          }),
        );
        console.log(
          `[global-heat] Reddit/${mapping.label} (${mapping.redditTerms[0]}): ` +
            `${points.length}d, total ${points.reduce((s, p) => s + p.value, 0)} posts`,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const prev = byKey.get(key);
        byKey.set(
          key,
          mergeSeries(prev, {
            keyword: mapping.label,
            query: mapping.redditTerms[0],
            source: 'reddit',
            unit: '近 7 天匹配帖数',
            status: error instanceof UnconfiguredError ? 'unconfigured' : 'error',
            points: [],
            error: message,
          }),
        );
        console.warn(`[global-heat] Reddit/${mapping.label} skipped: ${message}`);
      }
    }
  }

  const payload: GlobalHeatPayload = {
    title: '海外热度 · Google 近 30 天 / Reddit 近 7 天',
    updatedAt: new Date().toISOString(),
    windowDays: GOOGLE_WINDOW_DAYS,
    sourceWindows: { google_trends: GOOGLE_WINDOW_DAYS, reddit: REDDIT_WINDOW_DAYS },
    geo: GOOGLE_GEO,
    subreddits: GLOBAL_HEAT_MAPPINGS[0].subreddits,
    mappings: GLOBAL_HEAT_MAPPINGS,
    series: [...byKey.values()].sort(
      (a, b) =>
        a.keyword.localeCompare(b.keyword, 'zh-CN') || a.source.localeCompare(b.source),
    ),
    note:
      '本地滚动保留：Google Trends 最近 30 个完整自然日、Reddit 最近 7 个完整自然日（UTC，截至昨日），' +
      '不做 Excel 或长期归档。Google Trends 为美国区 0–100 相对热度（每次请求按该窗口重新归一化，锚点校准仅为估算）；' +
      'Reddit 为指定财经版块近 7 天标题匹配帖数，需配置官方 OAuth 凭证。' +
      '两列口径与窗口均不同，不可跨平台比较或相加，仅供单词自身趋势观察。',
  };

  pruneGtfaCache();
  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(
    `[global-heat] wrote ${OUTPUT_FILE} (${payload.series.length} series, ` +
      `google=${GOOGLE_WINDOW_DAYS}d, reddit=${REDDIT_WINDOW_DAYS}d)`,
  );
}

main().catch((error) => {
  console.error(`[global-heat] failed: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
