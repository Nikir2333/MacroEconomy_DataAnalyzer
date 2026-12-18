// Watchlist persistence for the on-demand A-share page.
//
// Design notes:
// - A stock is added from the chart only into the default group. Group creation,
//   renaming, moving and removal happen exclusively inside the floating widget.
// - The stored row is a snapshot of the latest completed daily bar: no live quotes,
//   no intraday change, no YTD return. Those columns are intentionally absent.
// - Keyed by code so re-fetching a stock updates its snapshot instead of duplicating it.

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export const DEFAULT_GROUP_ID = 'default';

export interface WatchlistItem {
  code: string;
  name: string;
  /** Latest completed session close. */
  price: number | null;
  /** Latest completed session volume, in 手. */
  volume: number | null;
  /** Latest completed session turnover rate, in percent. */
  turnoverRate: number | null;
  /** Date of that session, yyyy-mm-dd. */
  date: string | null;
  addedAt: number;
}

export interface WatchlistGroup {
  id: string;
  name: string;
  items: WatchlistItem[];
}

export interface WatchlistInput {
  code: string;
  name: string;
  price?: number | null;
  volume?: number | null;
  turnoverRate?: number | null;
  date?: string | null;
}

interface WatchlistState {
  groups: WatchlistGroup[];
  activeGroupId: string;
  isOpen: boolean;
  openPanel: () => void;
  closePanel: () => void;
  togglePanel: () => void;
  setActiveGroup: (id: string) => void;
  addGroup: (name: string) => boolean;
  renameGroup: (id: string, name: string) => void;
  removeGroup: (id: string) => void;
  /** Adds/updates a stock in the default group. Returns false when it already exists. */
  addStock: (input: WatchlistInput) => boolean;
  moveStock: (code: string, toGroupId: string) => void;
  removeStock: (code: string, groupId: string) => void;
}

function defaultGroups(): WatchlistGroup[] {
  return [{ id: DEFAULT_GROUP_ID, name: '自选股', items: [] }];
}

function newGroupId(): string {
  return `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export const useWatchlistStore = create<WatchlistState>()(
  persist(
    (set, get) => ({
      groups: defaultGroups(),
      activeGroupId: DEFAULT_GROUP_ID,
      isOpen: false,

      openPanel: () => set({ isOpen: true }),
      closePanel: () => set({ isOpen: false }),
      togglePanel: () => set((state) => ({ isOpen: !state.isOpen })),
      setActiveGroup: (id) => {
        if (get().groups.some((group) => group.id === id)) set({ activeGroupId: id });
      },

      addGroup: (name) => {
        const trimmed = name.trim();
        if (!trimmed || get().groups.some((group) => group.name === trimmed)) return false;
        const id = newGroupId();
        set((state) => ({
          groups: [...state.groups, { id, name: trimmed, items: [] }],
          activeGroupId: id,
        }));
        return true;
      },

      renameGroup: (id, name) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        set((state) => ({
          groups: state.groups.map((group) =>
            group.id === id && group.id !== DEFAULT_GROUP_ID
              ? { ...group, name: trimmed }
              : group,
          ),
        }));
      },

      removeGroup: (id) => {
        if (id === DEFAULT_GROUP_ID) return;
        set((state) => {
          if (state.groups.length <= 1) return state;
          const groups = state.groups.filter((group) => group.id !== id);
          return {
            groups,
            activeGroupId:
              state.activeGroupId === id ? (groups[0]?.id ?? DEFAULT_GROUP_ID) : state.activeGroupId,
          };
        });
      },

      addStock: (input) => {
        const code = input.code.trim();
        if (!code) return false;
        const exists = get().groups.some((group) => group.items.some((item) => item.code === code));
        if (exists) return false;

        const item: WatchlistItem = {
          code,
          name: input.name.trim() || code,
          price: input.price ?? null,
          volume: input.volume ?? null,
          turnoverRate: input.turnoverRate ?? null,
          date: input.date ?? null,
          addedAt: Date.now(),
        };
        set((state) => {
          const hasDefault = state.groups.some((group) => group.id === DEFAULT_GROUP_ID);
          const groups = hasDefault
            ? state.groups.map((group) =>
                group.id === DEFAULT_GROUP_ID ? { ...group, items: [item, ...group.items] } : group,
              )
            : [...defaultGroups().map((group) => ({ ...group, items: [item] })), ...state.groups];
          return { groups, activeGroupId: DEFAULT_GROUP_ID };
        });
        return true;
      },

      moveStock: (code, toGroupId) => {
        set((state) => {
          if (!state.groups.some((group) => group.id === toGroupId)) return state;
          let moved: WatchlistItem | undefined;
          const stripped = state.groups.map((group) => {
            const found = group.items.find((item) => item.code === code);
            if (found) moved = found;
            return { ...group, items: group.items.filter((item) => item.code !== code) };
          });
          if (!moved) return state;
          return {
            groups: stripped.map((group) =>
              group.id === toGroupId ? { ...group, items: [moved as WatchlistItem, ...group.items] } : group,
            ),
          };
        });
      },

      removeStock: (code, groupId) => {
        set((state) => ({
          groups: state.groups.map((group) =>
            group.id === groupId
              ? { ...group, items: group.items.filter((item) => item.code !== code) }
              : group,
          ),
        }));
      },
    }),
    {
      name: 'ficc-watchlist-v1',
      version: 2,
      storage: createJSONStorage(() => localStorage),
      migrate: (persisted) => persisted,
      partialize: (state) => ({
        groups: state.groups,
        activeGroupId: state.activeGroupId,
        isOpen: state.isOpen,
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<WatchlistState>;
        const groups = Array.isArray(saved.groups)
          ? saved.groups
              .filter(
                (group): group is WatchlistGroup =>
                  !!group && typeof group.id === 'string' && typeof group.name === 'string' && Array.isArray(group.items),
              )
              .map((group) => ({
                ...group,
                // Drop the old secid/amount snapshot fields; turnoverRate was added in v2.
                items: group.items.map((item) => ({
                  code: item.code,
                  name: item.name,
                  price: item.price ?? null,
                  volume: item.volume ?? null,
                  turnoverRate:
                    typeof item.turnoverRate === 'number' ? item.turnoverRate : null,
                  date: item.date ?? null,
                  addedAt: item.addedAt ?? Date.now(),
                })),
              }))
          : [];
        const safeGroups = groups.length > 0 ? groups : defaultGroups();
        return {
          ...current,
          groups: safeGroups,
          activeGroupId: safeGroups.some((group) => group.id === saved.activeGroupId)
            ? (saved.activeGroupId as string)
            : (safeGroups[0]?.id ?? DEFAULT_GROUP_ID),
          isOpen: Boolean(saved.isOpen),
        };
      },
    },
  ),
);

/** Total number of stocks across all groups — used by the collapsed circle badge. */
export function selectWatchlistCount(state: WatchlistState): number {
  return state.groups.reduce((sum, group) => sum + group.items.length, 0);
}
