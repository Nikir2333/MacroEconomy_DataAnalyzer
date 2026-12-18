// Auto-sync hook reserved for a future WeChat Index data source.
//
// With ACTIVE_WECHAT_INDEX_SOURCE_ID === 'manual' this hook is a no-op:
// no fetch, no timer, no credentials. When a future adapter is registered in
// `wechat-index-source.ts`, this hook pulls the latest 7-day series for every
// selected keyword and writes it into the local rolling store via `setPoint`.
// Failed keywords are skipped with a warning so manual entry still works.

import { useEffect } from 'react';
import { getActiveWechatIndexSource, WECHAT_INDEX_WINDOW_DAYS } from '@/lib/wechat-index-source';
import { useWechatIndexStore } from '@/store/wechat-index';

export function useWechatIndexAutoSync(keywords: string[]): void {
  useEffect(() => {
    const source = getActiveWechatIndexSource();
    if (source.id === 'manual' || !source.isConfigured() || keywords.length === 0) return;

    let cancelled = false;
    const { setPoint } = useWechatIndexStore.getState();

    void (async () => {
      for (const keyword of keywords) {
        try {
          const points = await source.fetchSeries(keyword, WECHAT_INDEX_WINDOW_DAYS);
          if (cancelled) return;
          for (const point of points) setPoint(keyword, point.date, point.value);
        } catch (error) {
          // TODO(future): show a non-blocking sync status in HotKeywordEditor.
          console.warn(`[wechat-index] ${source.label} 获取「${keyword}」失败`, error);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [keywords]);
}
