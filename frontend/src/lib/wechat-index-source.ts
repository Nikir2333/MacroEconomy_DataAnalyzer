// Pluggable data-source hook for the 7-day WeChat Index column.
//
// Status (2026-12):
// - WeChat Index has NO official public API or export. The official community
//   states "目前微信指数暂不支持任何形式的数据拉取/导出"; the mini-program is
//   free for humans only, and its internal endpoints require short-lived
//   captured credentials plus a request signature (X-Request-Sign).
// - Today the observation is parked: the UI shows only the editable keyword
//   shortlist, with this source interface, the rolling store and the sync hook
//   left in place. Only the latest 7 calendar days (UTC+8) live in localStorage;
//   there is no Excel file and no long-term archive.
//
// To switch on automation later (without touching the UI or storage):
//   1. Implement a `WechatIndexSource` adapter, e.g. a build-time collector or
//      server-side proxy calling FeedMCP / DataXAPI:
//        GET https://api.feedmcp.com/v1/wechat/index/history?keyword=<词>
//      (billed ~$0.10 per keyword per call, returns ~30 daily points).
//      Keep API keys on the server — never put them in VITE_* frontend env vars.
//      Alternative: an official WeChat open API, if one is ever released.
//   2. Register the adapter in WECHAT_INDEX_SOURCES and set
//      ACTIVE_WECHAT_INDEX_SOURCE_ID to its id.
//   3. `useWechatIndexAutoSync` will fetch each selected keyword's series and
//      write it via `setPoint`, which enforces the rolling 7-day prune.
//   4. Add the 7-day index column / manual fallback in HotKeywordEditor only
//      once a source is available; keep the 7-day rolling window by default.

import { WECHAT_INDEX_WINDOW_DAYS, type WechatIndexPoint } from '@/store/wechat-index';

export interface WechatIndexSource {
  id: string;
  label: string;
  /** Whether credentials / upstream configuration are available. */
  isConfigured: () => boolean;
  /** Return at most the most recent `days` daily points for one keyword. */
  fetchSeries: (keyword: string, days?: number) => Promise<WechatIndexPoint[]>;
}

export const WECHAT_INDEX_SOURCES: WechatIndexSource[] = [
  {
    id: 'manual',
    label: '人工读数（微信指数小程序）',
    isConfigured: () => true,
    // Manual mode never makes a network request; values come from user input.
    fetchSeries: async () => [],
  },
  // TODO(future): register server-side API adapter here, e.g.
  // { id: 'feedmcp', label: 'FeedMCP', isConfigured: ..., fetchSeries: ... }
];

/** Flip this to a registered adapter's id when a reliable source is available. */
export const ACTIVE_WECHAT_INDEX_SOURCE_ID = 'manual';

export function getActiveWechatIndexSource(): WechatIndexSource {
  return (
    WECHAT_INDEX_SOURCES.find((s) => s.id === ACTIVE_WECHAT_INDEX_SOURCE_ID) ??
    WECHAT_INDEX_SOURCES[0]
  );
}

export { WECHAT_INDEX_WINDOW_DAYS };
