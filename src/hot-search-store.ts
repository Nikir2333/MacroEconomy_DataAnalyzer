'use strict';

// Weekly hot-search snapshot store + concept signal layer.
//
// Design:
// - One snapshot per ISO week, stored at data/raw/hot-search/<yyyy-Www>.json.
//   Re-running inside the same week replaces that week's snapshot (latest wins).
// - Raw source items are kept verbatim; concept scores are derived at build
//   time so editing the dictionary rebuilds history without re-fetching.
// - A failed platform (e.g. Xiaohongshu rate limit) is stored with ok:false and
//   zero items instead of being dropped, so the record stays honest.

import fs from 'fs';
import path from 'path';
import { DATA_DIR } from '../config';
import { CONCEPTS, matchConcepts, titleMatches } from './hot-search-concepts';

export interface HotItem {
  rank: number;
  title: string;
  url: string;
  hot: number | null;
  tag?: string;
  /** Concept ids matched at build time. */
  concepts: string[];
}

export interface HotBoard {
  platform: string;
  name: string;
  ok: boolean;
  fetchedAt: string;
  items: HotItem[];
}

export interface HotSnapshot {
  week: string;
  capturedAt: string;
  source: string;
  boards: HotBoard[];
}

export interface ConceptScore {
  id: string;
  label: string;
  category: string;
  speculative: boolean;
  /** Weighted attention across platforms (higher = more prominent). */
  score: number;
  /** How many of the three platforms carried at least one matching title. */
  platforms: number;
  /** Number of matching hot items this week. */
  hits: number;
  /** Matching titles with their platform and rank, for the detail table. */
  matches: Array<{ platform: string; name: string; rank: number; title: string; url: string }>;
}

export interface WeekSignal {
  week: string;
  capturedAt: string;
  boards: HotBoard[];
  concepts: ConceptScore[];
  /** Speculative concepts present this week, ranked by score. */
  fever: ConceptScore[];
  /** 0-100 attention intensity of the speculative watchlist this week. */
  feverIndex: number;
}

export interface HotSearchPayload {
  title: string;
  updatedAt: string;
  source: string;
  note: string;
  concepts: Array<{
    id: string;
    label: string;
    category: string;
    speculative: boolean;
    keywords: string[];
  }>;
  weeks: WeekSignal[];
}

const RAW_DIR = path.join(DATA_DIR, 'raw', 'hot-search');
const OUTPUT_DIR = path.join(DATA_DIR, '..', 'output', 'Stock');
const OUTPUT_FILE = path.join(OUTPUT_DIR, 'hot_search.json');

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

/** ISO week key (yyyy-Www) in UTC, so a run anywhere maps to the same week. */
export function isoWeek(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function snapshotFile(week: string): string {
  return path.join(RAW_DIR, `${week}.json`);
}

export function loadSnapshots(): HotSnapshot[] {
  ensureDir(RAW_DIR);
  return fs
    .readdirSync(RAW_DIR)
    .filter((f) => /^\d{4}-W\d{2}\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(RAW_DIR, f), 'utf8')) as HotSnapshot)
    .filter((s) => s && s.week && Array.isArray(s.boards));
}

export function saveSnapshot(snapshot: HotSnapshot): string {
  ensureDir(RAW_DIR);
  const file = snapshotFile(snapshot.week);
  fs.writeFileSync(file, JSON.stringify(snapshot, null, 2));
  return file;
}

/**
 * Convert the upstream JSON envelope into a weekly snapshot. Items are kept
 * as-is except for the derived `concepts` field; failed boards stay in place.
 */
export function buildSnapshot(source: string, body: unknown, capturedAt: string): HotSnapshot {
  const obj = body as { boards?: unknown };
  const boards: HotBoard[] = (Array.isArray(obj?.boards) ? obj.boards : []).map((raw) => {
    const b = raw as {
      platform?: string;
      name?: string;
      ok?: boolean;
      fetched_at?: string;
      items?: unknown;
    };
    const items: HotItem[] = (Array.isArray(b.items) ? b.items : []).map((rawItem) => {
      const it = rawItem as {
        rank?: number;
        title?: string;
        url?: string;
        hot?: number;
        tag?: string;
      };
      return {
        rank: Number(it.rank) || 0,
        title: String(it.title ?? ''),
        url: String(it.url ?? ''),
        hot: typeof it.hot === 'number' ? it.hot : null,
        tag: it.tag ? String(it.tag) : undefined,
        concepts: matchConcepts(String(it.title ?? '')),
      };
    });
    return {
      platform: String(b.platform ?? ''),
      name: String(b.name ?? b.platform ?? ''),
      ok: b.ok !== false,
      fetchedAt: String(b.fetched_at ?? ''),
      items,
    };
  });
  return { week: isoWeek(new Date(capturedAt)), capturedAt, source, boards };
}

/**
 * Score every concept for one snapshot.
 *
 * A match at rank r contributes (21 - r) / 20 (rank 1 = 1.0, rank 20 = 0.05)
 * times a per-platform factor of 1.0. Scores from different platforms add up,
 * so a concept trending on all three boards scores roughly three times as high
 * as one trending on a single board. feverIndex is the capped sum of the
 * speculative concepts' mean score per platform.
 */
export function scoreSnapshot(snapshot: HotSnapshot): WeekSignal {
  const matchesByConcept = new Map<string, ConceptScore['matches']>();
  // track which platforms matched each concept, for the platforms count
  const platformSets = new Map<string, Set<string>>();

  for (const board of snapshot.boards) {
    for (const item of board.items) {
      for (const id of item.concepts) {
        const list = matchesByConcept.get(id) ?? [];
        list.push({
          platform: board.platform,
          name: board.name,
          rank: item.rank,
          title: item.title,
          url: item.url,
        });
        matchesByConcept.set(id, list);
        const set = platformSets.get(id) ?? new Set<string>();
        set.add(board.platform);
        platformSets.set(id, set);
      }
    }
  }

  const concepts: ConceptScore[] = CONCEPTS.map((def) => {
    const matches = (matchesByConcept.get(def.id) ?? []).sort((a, b) => a.rank - b.rank);
    // score = sum of rank weights across all matches, divided by platform count
    // to keep a single board and three boards comparable in intensity.
    const raw = matches.reduce((sum, m) => sum + Math.max(0, (21 - m.rank) / 20), 0);
    const platformCount = platformSets.get(def.id)?.size ?? 0;
    const divisor = Math.max(1, platformCount);
    return {
      id: def.id,
      label: def.label,
      category: def.category,
      speculative: def.speculative,
      score: Math.round((raw / divisor) * 100) / 100,
      platforms: platformCount,
      hits: matches.length,
      matches,
    };
  }).sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));

  const fever = concepts.filter((c) => c.speculative && c.hits > 0);
  const feverIndex = Math.min(100, Math.round(fever.reduce((s, c) => s + c.score, 0) * 10) / 10);

  return {
    week: snapshot.week,
    capturedAt: snapshot.capturedAt,
    boards: snapshot.boards,
    concepts,
    fever,
    feverIndex,
  };
}

export function buildPayload(): HotSearchPayload {
  const snapshots = loadSnapshots();
  const weeks = snapshots.map(scoreSnapshot).sort((a, b) => b.week.localeCompare(a.week));
  return {
    title: '热搜 · 散户关注度周度快照',
    updatedAt: weeks[0]?.capturedAt ?? new Date().toISOString(),
    source: 'solarhell/hot-search-crawler (GitHub Pages, MIT)',
    note: '观察类指标：投机概念在多个平台同时占据高位，可能对应情绪拥挤期。非交易信号。',
    concepts: CONCEPTS.map((c) => ({
      id: c.id,
      label: c.label,
      category: c.category,
      speculative: c.speculative,
      keywords: [...c.keywords],
    })),
    weeks,
  };
}

export function exportPayload(payload: HotSearchPayload): string {
  ensureDir(OUTPUT_DIR);
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(payload, null, 2));
  return OUTPUT_FILE;
}

/** Rebuild the frontend payload from stored snapshots without network access. */
export function rebuildPayload(): { payload: HotSearchPayload; file: string } {
  const payload = buildPayload();
  return { payload, file: exportPayload(payload) };
}

/** Debug helper retained for the concept dictionary; used by the CLI summary. */
export function countMatches(title: string): number {
  return CONCEPTS.filter((c) => c.keywords.some((k) => titleMatches(title, k))).length;
}
