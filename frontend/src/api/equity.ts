// On-demand equity API client. Only the A-share daily page uses this; every
// other chart continues to read static JSON from public/data.

import type { EquityDailyPayload, EquityMatch } from '../types';

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // Keep the HTTP status as the fallback message.
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

/** Search A-share codes / names. Kept separate so the UI can add hints later. */
export function searchEquity(query: string): Promise<EquityMatch[]> {
  return getJson<{ matches: EquityMatch[] }>(
    `/api/equity/search?q=${encodeURIComponent(query)}`,
  ).then((body) => body.matches);
}

/** Fetch completed daily OHLCV bars for one A-share. */
export function loadEquityDaily(
  query: string,
  options: { fqt?: 0 | 1 | 2; refresh?: boolean } = {},
): Promise<EquityDailyPayload> {
  const params = new URLSearchParams({ q: query });
  if (options.fqt !== undefined) params.set('fqt', String(options.fqt));
  if (options.refresh) params.set('refresh', '1');
  return getJson<EquityDailyPayload>(`/api/equity/daily?${params.toString()}`);
}
