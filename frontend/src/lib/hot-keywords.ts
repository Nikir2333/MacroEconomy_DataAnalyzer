// Client-side rescoring of weekly hot-search snapshots against the user's
// editable keyword shortlist. Mirrors `scoreSnapshot` in src/hot-search-store.ts
// so the browser reproduces the server's numbers for the default dictionary,
// while also supporting arbitrary custom keywords.

import type { HotConceptDef, HotConceptScore, HotWeekSignal } from '@/types';

export interface ResolvedKeyword {
  id: string;
  label: string;
  keywords: string[];
  category: string;
  speculative: boolean;
}

/** Map a selected label to its dictionary definition, or treat it as a custom keyword. */
export function resolveKeywords(selected: string[], concepts: HotConceptDef[]): ResolvedKeyword[] {
  return selected.map((label) => {
    const def = concepts.find((c) => c.label.toLowerCase() === label.toLowerCase());
    if (def) {
      return {
        id: def.id,
        label: def.label,
        keywords: def.keywords,
        category: def.category,
        speculative: def.speculative,
      };
    }
    return {
      id: `custom:${label}`,
      label,
      keywords: [label],
      category: '自定义',
      speculative: true,
    };
  });
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Case-insensitive whole-word match for ASCII, substring match for CJK. */
export function titleMatches(title: string, keyword: string): boolean {
  if (!title || !keyword) return false;
  const isAscii = /^[\x20-\x7e]+$/.test(keyword);
  if (isAscii) {
    return new RegExp(`(^|[^a-z0-9])${escapeRegExp(keyword)}([^a-z0-9]|$)`, 'i').test(title);
  }
  return title.includes(keyword);
}

export function matchedKeywordIds(title: string, defs: ResolvedKeyword[]): string[] {
  return defs.filter((def) => def.keywords.some((k) => titleMatches(title, k))).map((def) => def.id);
}

/** Recompute concept scores, fever index and per-item badges for one week. */
export function scoreWeekKeywords(week: HotWeekSignal, defs: ResolvedKeyword[]): HotWeekSignal {
  const matchesByConcept = new Map<string, HotConceptScore['matches']>();
  const platformSets = new Map<string, Set<string>>();

  const boards = week.boards.map((board) => ({
    ...board,
    items: board.items.map((item) => {
      const ids = matchedKeywordIds(item.title, defs);
      for (const id of ids) {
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
      return { ...item, concepts: ids };
    }),
  }));

  const concepts: HotConceptScore[] = defs
    .map((def) => {
      const matches = (matchesByConcept.get(def.id) ?? []).sort((a, b) => a.rank - b.rank);
      const raw = matches.reduce((sum, m) => sum + Math.max(0, (21 - m.rank) / 20), 0);
      const divisor = Math.max(1, platformSets.get(def.id)?.size ?? 0);
      return {
        id: def.id,
        label: def.label,
        category: def.category,
        speculative: def.speculative,
        score: Math.round((raw / divisor) * 100) / 100,
        platforms: platformSets.get(def.id)?.size ?? 0,
        hits: matches.length,
        matches,
      };
    })
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));

  const fever = concepts.filter((c) => c.speculative && c.hits > 0);
  const feverIndex = Math.min(100, Math.round(fever.reduce((s, c) => s + c.score, 0) * 10) / 10);

  return { ...week, boards, concepts, fever, feverIndex };
}
