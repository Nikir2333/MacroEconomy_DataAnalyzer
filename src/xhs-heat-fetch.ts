'use strict';

// DataXAPI adapter for the Xiaohongshu keyword-heat collector.
//
// Two calls per keyword, no pagination (budget by calls, not by assumed
// 20-note pages):
//   1. xiaohongshu.notes.search   -> one fixed-sort first page of note cards
//   2. xiaohongshu.pgy.keywords.history -> real daily related-content counts
//
// Contract (verified 2026-12-22 from dataxapi.com/agents.md + endpoint docs):
//   GET https://api.dataxapi.com/v1/<capability with dots as slashes>
//   Authorization: Bearer $DATAXAPI_API_KEY   (key read from env, never stored)
//   Idempotency-Key: <uuid>   (new value per new call; reuse only to retry the
//                             same request whose answer was not received)
//   X-Max-Price: <usd>        (refuse a call that could cost more, before run)
//   Errors: read `retry` / `retry_after_seconds`; `charged: null` means check
//   /v1/calls/{request_id}; 402 insufficient_balance is final and exposes
//   top_up_url; failed calls are not charged.

import { execFileSync } from 'child_process';
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  XHS_KEYWORDS,
  XHS_SEARCH_ENDPOINT,
  XHS_KEYWORD_HISTORY_ENDPOINT,
  XHS_SORT,
  XHS_VIEW,
  XHS_PAGE_LIMIT,
} from '../config';
import type { XhsKeywordSnapshot, XhsNote, XhsPublishPoint } from './types';

const KEY_ENV = 'DATAXAPI_API_KEY';

/**
 * Load DATAXAPI_API_KEY from a local, gitignored `.env` when it is not already
 * in the process environment. Only this one variable is read; the value is
 * never logged. Tolerates spaces around `=` and optional surrounding quotes.
 */
function loadLocalKey(): void {
  if (process.env[KEY_ENV]) return;
  const envFile = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envFile)) return;
  for (const raw of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0 || line.slice(0, eq).trim() !== KEY_ENV) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (value) process.env[KEY_ENV] = value;
    break;
  }
}
loadLocalKey();

// One page of notes.search is $0.02; one keywords.history is $0.04. Cap each
// call slightly above its documented price so a price change cannot overspend.
const MAX_PRICE_SEARCH = '0.03';
const MAX_PRICE_HISTORY = '0.05';
const CALL_TIMEOUT_MS = 20000;
// Free trial allows 1 request/second; paid accounts are faster. Sequential
// calls with this gap keep us inside the free-trial limit without extra config.
const INTER_CALL_DELAY_MS = 1200;

export class DataXapiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retry: string;
  readonly retryAfterSeconds: number;
  readonly charged: number | null;
  readonly requestId: string;
  readonly topUpUrl: string | null;

  constructor(body: Record<string, unknown>, status: number) {
    const code = String(body.code ?? 'unknown');
    super(`DataXAPI error: ${code}${status ? ` (HTTP ${status})` : ''}`);
    this.name = 'DataXapiError';
    this.status = status;
    this.code = code;
    this.retry = String(body.retry ?? 'no');
    this.retryAfterSeconds = Number(body.retry_after_seconds) || 0;
    this.charged = typeof body.charged === 'number' ? body.charged : null;
    this.requestId = String(body.request_id ?? '');
    this.topUpUrl = typeof body.top_up_url === 'string' ? body.top_up_url : null;
  }
}

/** True when a key is present in the environment (no value is ever logged). */
export function hasApiKey(): boolean {
  return typeof process.env[KEY_ENV] === 'string' && process.env[KEY_ENV]!.length > 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * One HTTP call. Node fetch first, curl fallback for the local proxy's
 * intermittent CONNECT failures. The key is passed as a header argument (never
 * in a URL) and is never printed in an error message.
 */
async function requestText(url: URL, maxPrice: string): Promise<{ text: string; status: number }> {
  const key = process.env[KEY_ENV];
  if (!key) throw new Error(`${KEY_ENV} is not set`);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    'Idempotency-Key': randomUUID(),
    'X-Max-Price': maxPrice,
    Accept: 'application/json',
    'User-Agent': 'DataAnalyzer-xhs-heat/1.0',
  };

  let text = '';
  let status = 200;
  try {
    const res = await fetch(url.toString(), {
      headers,
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch {
    // The local proxy sometimes breaks Node fetch; curl still works. Reuse the
    // same Idempotency-Key so a retried call cannot be charged twice.
    const args = [
      '-sS', '-L', '--fail-with-body', '-m', '30',
      '-H', `Authorization: Bearer ${key}`,
      '-H', `Idempotency-Key: ${headers['Idempotency-Key']}`,
      '-H', `X-Max-Price: ${maxPrice}`,
      '-H', 'Accept: application/json',
      url.toString(),
    ];
    try {
      text = execFileSync('curl', args, { encoding: 'utf8', timeout: 35000 });
    } catch (err) {
      const e = err as { stdout?: string; message?: string };
      // curl prints the response body to stdout even on HTTP errors.
      text = typeof e.stdout === 'string' ? e.stdout : '';
      if (!text.trim()) throw new Error(`DataXAPI request failed: ${e.message ?? 'curl error'}`);
    }
    status = status === 200 ? 200 : status;
  }
  return { text, status };
}

/**
 * Call a DataXAPI capability and return its `data` plus billing metadata.
 * Retries once when the response explicitly says `retry: yes/once/same_key`;
 * a 402 balance error is final and surfaces the top-up URL for the caller.
 */
async function callCapability(
  endpoint: string,
  params: Record<string, string>,
  maxPrice: string,
): Promise<{ data: Record<string, unknown>; meta: Record<string, unknown> }> {
  const url = new URL(endpoint);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { text, status } = await requestText(url, maxPrice);
    const trimmed = text.trim();
    if (!trimmed.startsWith('{')) {
      throw new Error('DataXAPI response is not JSON (proxy error page?)');
    }
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      throw new Error('DataXAPI response is not valid JSON');
    }
    if (status >= 200 && status < 300 && body.code === 'ok') {
      return { data: asRecord(body.data), meta: asRecord(body.meta) };
    }

    const err = new DataXapiError(body, status);
    // 402 insufficient_balance: stop, do not retry in a loop.
    if (status === 402) {
      const hint = err.topUpUrl ? ` Top up: ${err.topUpUrl}` : '';
      throw new Error(`DataXAPI insufficient balance.${hint}`);
    }
    if (err.code === 'not_found') throw err; // final answer, no retry
    const canRetry = attempt === 0 && ['yes', 'once', 'same_key'].includes(err.retry);
    if (canRetry) {
      await sleep(Math.max(0, err.retryAfterSeconds) * 1000 + 500);
      continue;
    }
    throw err;
  }
  throw new Error('DataXAPI call exhausted retries');
}

function billedAmount(meta: Record<string, unknown>): number {
  return num(asRecord(meta.billing).amount);
}

/** Normalise one DataXAPI note card into the snapshot's flat shape. */
export function parseNote(raw: unknown): XhsNote {
  const item = asRecord(raw);
  const metrics = asRecord(item.metrics);
  const ext = asRecord(item.ext);
  return {
    id: String(item.id ?? ''),
    title: String(item.title ?? ''),
    url: String(item.url ?? ''),
    publishedAt: String(item.published_at ?? ''),
    likes: num(metrics.likes),
    saves: num(metrics.favorites),
    comments: num(metrics.comments),
    isPromoted: ext.is_sponsored === true,
  };
}

/** Normalise one PGY keyword-history daily point. */
export function parsePublishPoint(raw: unknown): XhsPublishPoint | null {
  const p = asRecord(raw);
  const date = String(p.date ?? '');
  // points[].date is a China-time calendar day written as that day's UTC
  // midnight, so the ISO date prefix is already the Beijing yyyy-mm-dd.
  const day = date.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return {
    date: day,
    notes: num(p.notes),
    searchIndex: num(p.search_index),
    impressions: num(p.impressions),
    views: num(p.views),
    engagements: num(p.engagements),
  };
}

/**
 * Fetch both sources for every configured keyword, sequentially and with a
 * small inter-call delay to respect the free-trial rate limit.
 *
 * A failing source is recorded as ok:false with zero rows and a `charged` value
 * of 0 — never invented. An insufficient-balance error is fatal and aborts the
 * whole run (all remaining keywords keep their last good snapshot on rebuild).
 */
export async function fetchKeywordSnapshots(): Promise<{
  keywords: XhsKeywordSnapshot[];
  capturedAt: string;
}> {
  if (!hasApiKey()) throw new Error(`${KEY_ENV} is not set`);
  const keywords: XhsKeywordSnapshot[] = [];

  for (let i = 0; i < XHS_KEYWORDS.length; i += 1) {
    const def = XHS_KEYWORDS[i];
    if (i > 0) await sleep(INTER_CALL_DELAY_MS);

    const snap: XhsKeywordSnapshot = {
      label: def.label,
      query: def.query,
      ok: false,
      notes: [],
      publish: { ok: false, points: [] },
      billing: { notes: 0, publish: 0 },
    };
    const errors: string[] = [];

    // Source 1: first-page note cards (likes / saves / comments).
    try {
      const { data, meta } = await callCapability(
        XHS_SEARCH_ENDPOINT,
        { query: def.query, sort: XHS_SORT, view: XHS_VIEW, limit: String(XHS_PAGE_LIMIT) },
        MAX_PRICE_SEARCH,
      );
      snap.billing.notes = billedAmount(meta);
      const items = Array.isArray(data.items) ? data.items : [];
      // Keep the cards verbatim; cleaning (dedupe / promoted / window) happens
      // in the store so editing the window never needs a re-fetch.
      snap.notes = items.map(parseNote);
      if (snap.notes.length === 0) errors.push('notes.search returned 0 notes');
    } catch (error) {
      errors.push(`notes.search: ${error instanceof Error ? error.message : String(error)}`);
      if (/insufficient balance/i.test(errors[errors.length - 1])) throw new Error(errors[errors.length - 1]);
    }

    await sleep(INTER_CALL_DELAY_MS);

    // Source 2: real platform-side daily related-content counts for 发文.
    try {
      const { data, meta } = await callCapability(
        XHS_KEYWORD_HISTORY_ENDPOINT,
        { keyword: def.query },
        MAX_PRICE_HISTORY,
      );
      snap.billing.publish = billedAmount(meta);
      const item = asRecord(data.item);
      const points = Array.isArray(item.points) ? item.points : [];
      snap.publish.points = points
        .map(parsePublishPoint)
        .filter((p): p is XhsPublishPoint => p !== null);
      if (snap.publish.points.length === 0) errors.push('keywords.history returned 0 points');
    } catch (error) {
      errors.push(`keywords.history: ${error instanceof Error ? error.message : String(error)}`);
      if (/insufficient balance/i.test(errors[errors.length - 1])) throw new Error(errors[errors.length - 1]);
    }

    snap.ok = snap.notes.length > 0 && snap.publish.points.length > 0;
    if (errors.length > 0) snap.error = errors.join('; ');
    keywords.push(snap);
    console.log(
      `[xhs-heat] ${def.label}: notes=${snap.notes.length}, ` +
        `publishPoints=${snap.publish.points.length}, ok=${snap.ok}, ` +
        `billed=$${(snap.billing.notes + snap.billing.publish).toFixed(2)}`,
    );
  }

  return { keywords, capturedAt: new Date().toISOString() };
}
