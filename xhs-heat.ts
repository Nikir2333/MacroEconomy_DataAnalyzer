'use strict';

// Weekly Xiaohongshu keyword-heat collector entry point.
//
//   node dist/xhs-heat.js          fetch this week + rebuild payload
//   node dist/xhs-heat.js --export rebuild payload from stored snapshots only
//
// Two DataXAPI calls per keyword (first-page note cards + real daily publish
// counts). A failed run never destroys accumulated history: the CLI catches the
// error, keeps the last good snapshots and still rebuilds the payload.

import { hasApiKey, fetchKeywordSnapshots } from './src/xhs-heat-fetch';
import { buildSnapshot, saveSnapshot, rebuildPayload } from './src/xhs-heat-store';

async function main(): Promise<void> {
  const exportOnly = process.argv.includes('--export');

  if (!exportOnly) {
    if (!hasApiKey()) {
      console.warn('[xhs-heat] DATAXAPI_API_KEY is not set — skipping fetch, rebuilding from snapshots');
      console.warn('[xhs-heat] set DATAXAPI_API_KEY in the environment to enable live collection');
    } else {
      try {
        const { keywords, capturedAt } = await fetchKeywordSnapshots();
        const snapshot = buildSnapshot(keywords, capturedAt);
        const file = saveSnapshot(snapshot);
        const ok = keywords.filter((k) => k.ok).length;
        console.log(
          `[xhs-heat] ${snapshot.week}: ${ok}/${keywords.length} keywords ok, ` +
            `capturedAt ${capturedAt}`,
        );
        console.log(`[xhs-heat] wrote ${file}`);
      } catch (error) {
        console.warn(
          `[xhs-heat] fetch failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        console.warn('[xhs-heat] keeping stored snapshots; rebuilding payload from cache');
      }
    }
  }

  const { payload, file } = rebuildPayload();
  const usable = payload.keywords.filter((k) => k.ok);
  const totalPoints = usable.reduce((sum, k) => sum + k.points.length, 0);
  console.log(
    `[xhs-heat] payload: ${usable.length}/${payload.keywords.length} keywords with data, ` +
      `${totalPoints} weekly points, window=${payload.windowDays}d, sort=${payload.sort}`,
  );
  for (const series of usable) {
    const last = series.points[series.points.length - 1];
    console.log(
      `  · ${series.label}: index=${last.index}, 发文=${last.publishCount}, ` +
        `赞=${last.likes}, 藏=${last.saves}, 评=${last.comments}`,
    );
  }
  console.log(`[xhs-heat] wrote ${file}`);
}

main().catch((error) => {
  console.error(`[xhs-heat] failed: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
