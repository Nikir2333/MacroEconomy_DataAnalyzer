// Rolling 7-day local store for manually entered WeChat Index values.
//
// WeChat Index has no official public API or export. Values are read from the
// official WeChat Index mini-program (free, human-facing) and entered here,
// either one day at a time or by pasting a 7-day series. Only the most recent
// 7 calendar days (Asia/Shanghai) are kept — no long-term / Excel archive.
// Future automated fetch adapters are wired via src/lib/wechat-index-source.ts
// and src/hooks/useWechatIndexAutoSync.ts; both call `setPoint`, so the same
// 7-day rolling window applies regardless of where the numbers come from.

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export const WECHAT_INDEX_WINDOW_DAYS = 7;

export interface WechatIndexPoint {
  /** Calendar date in Asia/Shanghai, yyyy-mm-dd. */
  date: string;
  /** WeChat Index composite heat score (not a search count). */
  value: number;
}

export interface WechatIndexState {
  series: Record<string, WechatIndexPoint[]>;
  setPoint: (keyword: string, date: string, value: number) => void;
  removePoint: (keyword: string, date: string) => void;
  /** Parse pasted CSV/TSV/space-separated lines or a JSON object. */
  importText: (text: string) => { keywords: number; points: number; error?: string };
  clear: () => void;
}

/** yyyy-mm-dd in UTC+8, shifted by `offsetDays` (0 = today, -1 = yesterday). */
export function shanghaiDate(offsetDays = 0): string {
  return new Date(Date.now() + (8 * 60 + offsetDays * 1440) * 60_000)
    .toISOString()
    .slice(0, 10);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function prune(points: WechatIndexPoint[]): WechatIndexPoint[] {
  const cutoff = shanghaiDate(-(WECHAT_INDEX_WINDOW_DAYS - 1));
  const byDate = new Map<string, number>();
  for (const p of points) {
    if (DATE_RE.test(p.date) && p.date >= cutoff && Number.isFinite(p.value) && p.value > 0) {
      byDate.set(p.date, p.value);
    }
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-WECHAT_INDEX_WINDOW_DAYS)
    .map(([date, value]) => ({ date, value }));
}

/** Parse a number with optional 万 / 亿 suffix. */
function parseValue(raw: string): number | null {
  const match = raw.trim().replace(/,/g, '').match(/^(\d+(?:\.\d+)?)(万|亿)?$/);
  if (!match) return null;
  const factor = match[2] === '亿' ? 1e8 : match[2] === '万' ? 1e4 : 1;
  const value = Number(match[1]) * factor;
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

interface ParsedRow {
  keyword: string;
  date: string;
  value: number;
}

function parseImport(text: string): ParsedRow[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const rows: ParsedRow[] = [];
  const yesterday = shanghaiDate(-1);

  // JSON: { "黄金": [{"date":"2026-12-16","value":12345}] }
  //    or { "黄金": { "2026-12-16": 12345 } }
  //    or [{ "keyword": "黄金", "date": "2026-12-16", "value": 12345 }]
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        const o = item as Record<string, unknown>;
        const keyword = String(o?.keyword ?? o?.label ?? '').trim();
        const date = String(o?.date ?? yesterday).trim();
        const value = typeof o?.value === 'number' ? o.value : parseValue(String(o?.value ?? ''));
        if (keyword && DATE_RE.test(date) && value) rows.push({ keyword, date, value });
      }
    } else if (parsed && typeof parsed === 'object') {
      for (const [keyword, entry] of Object.entries(parsed as Record<string, unknown>)) {
        if (Array.isArray(entry)) {
          for (const item of entry) {
            const o = item as Record<string, unknown>;
            const date = String(o?.date ?? yesterday).trim();
            const value = typeof o?.value === 'number' ? o.value : parseValue(String(o?.value ?? ''));
            if (DATE_RE.test(date) && value) rows.push({ keyword: keyword.trim(), date, value });
          }
        } else if (entry && typeof entry === 'object') {
          for (const [date, raw] of Object.entries(entry as Record<string, unknown>)) {
            const value = typeof raw === 'number' ? raw : parseValue(String(raw ?? ''));
            if (DATE_RE.test(date) && value) rows.push({ keyword: keyword.trim(), date, value });
          }
        }
      }
    }
    return rows;
  }

  // Plain text: "关键词 日期 数值" or "关键词,日期,数值" or "关键词 数值" (defaults to yesterday)
  for (const line of trimmed.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split(/[,，\t\s]+/).filter(Boolean);
    if (parts.length < 2) continue;
    let date = yesterday;
    let valueRaw = parts[parts.length - 1];
    if (parts.length >= 3 && DATE_RE.test(parts[1])) {
      date = parts[1];
    } else if (parts.length >= 3 && DATE_RE.test(parts[parts.length - 2])) {
      date = parts[parts.length - 2];
    }
    const value = parseValue(valueRaw);
    if (!value) continue;
    rows.push({ keyword: parts[0], date, value });
  }
  return rows;
}

export const useWechatIndexStore = create<WechatIndexState>()(
  persist(
    (set, get) => ({
      series: {},

      setPoint: (keyword, date, value) => {
        const name = keyword.trim();
        if (!name || !DATE_RE.test(date) || !Number.isFinite(value) || value <= 0) return;
        set((state) => ({
          series: {
            ...state.series,
            [name]: prune([...(state.series[name] ?? []), { date, value }]),
          },
        }));
      },

      removePoint: (keyword, date) => {
        set((state) => {
          const existing = state.series[keyword];
          if (!existing) return state;
          const next = prune(existing.filter((p) => p.date !== date));
          const series = { ...state.series };
          if (next.length) series[keyword] = next;
          else delete series[keyword];
          return { series };
        });
      },

      importText: (text) => {
        let rows: ParsedRow[];
        try {
          rows = parseImport(text);
        } catch {
          return { keywords: 0, points: 0, error: '格式无法解析，请检查 JSON 或逐行「关键词 日期 数值」' };
        }
        if (rows.length === 0) {
          return { keywords: 0, points: 0, error: '未识别到有效数据，每行需包含关键词和数值' };
        }
        const merged = { ...get().series };
        const touched = new Set<string>();
        for (const row of rows) {
          touched.add(row.keyword);
          merged[row.keyword] = prune([...(merged[row.keyword] ?? []), row]);
        }
        set({ series: merged });
        return { keywords: touched.size, points: rows.length };
      },

      clear: () => set({ series: {} }),
    }),
    {
      name: 'ficc-wechat-index-7d-v1',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<WechatIndexState>;
        const raw = saved.series && typeof saved.series === 'object' ? saved.series : {};
        const series: Record<string, WechatIndexPoint[]> = {};
        for (const [keyword, points] of Object.entries(raw)) {
          if (Array.isArray(points)) {
            const clean = prune(
              points
                .filter((p): p is WechatIndexPoint => !!p && typeof p.date === 'string' && typeof p.value === 'number')
                .map((p) => ({ date: p.date, value: p.value })),
            );
            if (clean.length) series[keyword] = clean;
          }
        }
        return { ...current, series };
      },
    },
  ),
);
