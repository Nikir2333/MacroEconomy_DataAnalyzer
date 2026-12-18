'use strict';

// Weekly hot-search collector entry point.
//
//   node dist/hot-search.js                 fetch this week + rebuild payload
//   node dist/hot-search.js --export        rebuild payload from local snapshots only
//
// Run once a week (e.g. Monday). Each run captures a snapshot of the three
// public boards (Weibo / Douyin / Xiaohongshu) and scores investor-relevant
// concepts. Output: output/Stock/hot_search.json for the frontend.

import { fetchHotSearch } from './src/hot-search-fetch';
import {
  buildSnapshot,
  saveSnapshot,
  rebuildPayload,
  countMatches,
} from './src/hot-search-store';

async function main(): Promise<void> {
  const exportOnly = process.argv.includes('--export');

  if (!exportOnly) {
    try {
      const body = await fetchHotSearch();
      const capturedAt = new Date().toISOString();
      const snapshot = buildSnapshot('solarhell/hot-search-crawler', body, capturedAt);
      const file = saveSnapshot(snapshot);
      const okBoards = snapshot.boards.filter((b) => b.ok);
      const items = okBoards.reduce((sum, b) => sum + b.items.length, 0);
      const hits = okBoards
        .flatMap((b) => b.items)
        .filter((it) => countMatches(it.title) > 0);
      console.log(
        `[hot-search] ${snapshot.week}: ${okBoards.length}/${snapshot.boards.length} boards ok, ` +
          `${items} items, ${hits.length} concept hits`,
      );
      for (const h of hits.slice(0, 8)) {
        console.log(`  · ${h.title}`);
      }
      console.log(`[hot-search] wrote ${file}`);
    } catch (error) {
      console.warn(
        `[hot-search] fetch failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      console.warn('[hot-search] falling back to stored snapshots');
    }
  }

  const { payload, file } = rebuildPayload();
  const latest = payload.weeks[0];
  console.log(
    `[hot-search] payload: ${payload.weeks.length} weeks, newest ${latest?.week ?? '-'}, ` +
      `feverIndex ${latest?.feverIndex ?? 0}`,
  );
  if (latest && latest.fever.length > 0) {
    console.log(
      '[hot-search] speculative concepts: ' +
        latest.fever.map((c) => `${c.label}(${c.score}, ${c.platforms}平台)`).join(' · '),
    );
  }
  console.log(`[hot-search] wrote ${file}`);
}

main().catch((error) => {
  console.error(`[hot-search] failed: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
