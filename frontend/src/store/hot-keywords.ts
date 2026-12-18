// Browser-side editable watchlist of hot-search keywords.
//
// The weekly payload ships a fixed concept dictionary built on the server.
// This store lets the user keep their own shortlist of attention keywords
// (e.g. 黄金 / 比特币 / 白银), persisted in localStorage. The hot-search page
// resolves each selected label against the payload's concept dictionary, or
// treats it as a free-form custom keyword, then recomputes scores from the
// raw weekly board titles — no re-fetch required.

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export const MAX_HOT_KEYWORDS = 40;
const MAX_KEYWORD_LENGTH = 24;

export interface HotKeywordsState {
  /** Selected keyword labels, in display order. */
  keywords: string[];
  /** True once defaults have been seeded from the loaded payload. */
  initialized: boolean;
  initDefaults: (defaults: string[]) => void;
  addKeyword: (keyword: string) => boolean;
  removeKeyword: (keyword: string) => void;
  resetKeywords: (defaults: string[]) => void;
}

const normalize = (value: string): string => value.trim().slice(0, MAX_KEYWORD_LENGTH);
const sameKeyword = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

function dedupe(values: string[]): string[] {
  const out: string[] = [];
  for (const raw of values) {
    const value = normalize(raw);
    if (value && !out.some((existing) => sameKeyword(existing, value))) out.push(value);
  }
  return out.slice(0, MAX_HOT_KEYWORDS);
}

export const useHotKeywordsStore = create<HotKeywordsState>()(
  persist(
    (set, get) => ({
      keywords: [],
      initialized: false,

      initDefaults: (defaults) => {
        // Only seed on first visit; an intentionally emptied list stays empty.
        if (get().initialized) return;
        set({ keywords: dedupe(defaults), initialized: true });
      },

      addKeyword: (keyword) => {
        const value = normalize(keyword);
        if (!value) return false;
        const current = get().keywords;
        if (current.some((existing) => sameKeyword(existing, value)) || current.length >= MAX_HOT_KEYWORDS) {
          return false;
        }
        set({ keywords: [...current, value] });
        return true;
      },

      removeKeyword: (keyword) => {
        set((state) => ({ keywords: state.keywords.filter((k) => !sameKeyword(k, keyword)) }));
      },

      resetKeywords: (defaults) => set({ keywords: dedupe(defaults), initialized: true }),
    }),
    {
      name: 'ficc-hot-keywords-v1',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ keywords: state.keywords, initialized: state.initialized }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<HotKeywordsState>;
        return {
          ...current,
          keywords: Array.isArray(saved.keywords)
            ? dedupe(saved.keywords.filter((k): k is string => typeof k === 'string'))
            : [],
          initialized: Boolean(saved.initialized),
        };
      },
    },
  ),
);
