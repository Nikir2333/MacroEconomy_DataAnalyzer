'use strict';

// Fetch the public hot-search envelope published by solarhell/hot-search-crawler.
// The source is a static JSON file on GitHub Pages (MIT), aggregating Weibo,
// Douyin and Xiaohongshu boards into one schema. No login or API key needed.
//
// Network is best-effort: on failure the caller falls back to existing weekly
// snapshots, so an offline run never destroys accumulated history.

import { execFileSync } from 'child_process';

export const HOT_SEARCH_URL = 'https://solarhell.github.io/hot-search-crawler/latest.json';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';

/** Fetch with Node first, then curl (the local proxy sometimes breaks fetch). */
export async function fetchHotSearch(url = HOT_SEARCH_URL): Promise<unknown> {
  let text = '';
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    text = await res.text();
  } catch {
    text = execFileSync(
      'curl',
      ['-sS', '-L', '--fail', '-m', '30', '-A', UA, url],
      { encoding: 'utf8', timeout: 35000 },
    );
  }
  const trimmed = text.trim();
  if (!trimmed.startsWith('{')) {
    throw new Error('Hot-search response is not JSON (proxy error page?)');
  }
  const json = JSON.parse(trimmed) as { boards?: unknown; schema_version?: number };
  if (!Array.isArray(json.boards)) {
    throw new Error('Hot-search response has no boards array');
  }
  return json;
}
