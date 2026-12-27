'use strict';

// Weekly Xiaohongshu keyword-heat snapshot store + derivation layer.
//
// - One snapshot per ISO week at data/raw/xhs-heat/<yyyy-Www>.json. Re-running
//   in the same week replaces that week (latest wins).
// - Raw DataXAPI response fields are kept verbatim in the snapshot; every
//   derived value (cleaned sums, ln components, index) is recomputed at build
//   time so changing the window or formula never needs a re-fetch.
// - A failed/empty source is stored ok:false with zero rows — never invented.
//   A failed run keeps the last good snapshots intact (the CLI falls back to
//   `--export` behaviour instead of restamping capturedAt on fake data).

import fs from 'fs';
import path from 'path';
import {
  OUTPUT_DIR,
  XHS_KEYWORDS,
  XHS_SORT,
  XHS_WINDOW_DAYS,
  XHS_RAW_DIR,
  XHS_JSON_FILE,
} from '../config';
import { isoWeek } from './hot-search-store';
import type {
  XhsKeywordSnapshot,
  XhsNote,
  XhsPayload,
  XhsPoint,
  XhsSeries,
  XhsSnapshot,
} from './types';

// The export folder is derived from OUTPUT_DIR/Stock directly: XHS_JSON_FILE
// is authoritative for the payload path, while this keeps the directory in
// sync with every other Stock dataset.
const OUTPUT_STOCK_DIR = path.join(OUTPUT_DIR, 'Stock');

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

function snapshotFile(week: string): string {
  return path.join(XHS_RAW_DIR, `${week}.json`);
}

export function loadSnapshots(): XhsSnapshot[] {
  ensureDir(XHS_RAW_DIR);
  return fs
    .readdirSync(XHS_RAW_DIR)
    .filter((f) => /^\d{4}-W\d{2}\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(XHS_RAW_DIR, f), 'utf8')) as XhsSnapshot)
    .filter((s) => s && s.week && Array.isArray(s.keywords));
}

export function saveSnapshot(snapshot: XhsSnapshot): string {
  ensureDir(XHS_RAW_DIR);
  const file = snapshotFile(snapshot.week);
  fs.writeFileSync(file, JSON.stringify(snapshot, null, 2));
  return file;
}

export function buildSnapshot(
  keywords: XhsKeywordSnapshot[],
  capturedAt: string,
): XhsSnapshot {
  return {
    week: isoWeek(new Date(capturedAt)),
    capturedAt,
    source: 'DataXAPI',
    sort: XHS_SORT,
    windowDays: XHS_WINDOW_DAYS,
    keywords,
  };
}

/** Beijing calendar date (yyyy-mm-dd) of an ISO timestamp or a UTC-midnight day. */
function beijingDate(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Subtract whole days from a yyyy-mm-dd string. */
function shiftDays(day: string, days: number): string {
  const ms = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + days * 86400000).toISOString().slice(0, 10);
}

/**
 * Clean one keyword's raw cards and publish history, then compute the index.
 *
 * 发文 = sum of `points[].notes` over the fixed window. DataXAPI documents
 * this as "这一天和这个词有关的内容数" and explicitly warns it is NOT the count
 * of newly published notes (one note can be counted on several days). It is a
 * real, time-varying platform-side figure — not the fixed ~20 page-one cards —
 * so the original 0.4 weight stays meaningful. The payload note says so.
 *
 * 赞/藏/评 = sums over the fixed first-page sample after dropping promoted
 * notes, de-duplicating by note id and keeping only notes published inside the
 * window. `sort=latest` keeps the sample fresh so cumulative interaction counts
 * are comparable week to week.
 */
export function derivePoint(snapshot: XhsSnapshot, keyword: XhsKeywordSnapshot): XhsPoint | null {
  if (!keyword.ok || keyword.notes.length === 0 || keyword.publish.points.length === 0) return null;

  const to = beijingDate(snapshot.capturedAt);
  if (!to) return null;
  // Inclusive window: capture day and the 29 days before it (30 days total).
  const from = shiftDays(to, -(XHS_WINDOW_DAYS - 1));

  const seen = new Set<string>();
  let likes = 0;
  let saves = 0;
  let comments = 0;
  let sampleSize = 0;
  for (const note of keyword.notes) {
    if (note.isPromoted || !note.id || seen.has(note.id)) continue;
    const publishedDay = beijingDate(note.publishedAt);
    if (!publishedDay || publishedDay < from || publishedDay > to) continue;
    seen.add(note.id);
    likes += note.likes;
    saves += note.saves;
    comments += note.comments;
    sampleSize += 1;
  }

  let publishCount = 0;
  let publishDays = 0;
  for (const point of keyword.publish.points) {
    if (point.date >= from && point.date <= to) {
      publishCount += point.notes;
      publishDays += 1;
    }
  }

  // Original 中科网联 formula, unchanged. `ln` compresses viral outliers; the
  // square spreads the scale; index is an integer by design.
  const lnPublish = Math.log(publishCount + 1);
  const lnLikes = Math.log(likes + 1);
  const lnSaves = Math.log(saves + 1);
  const lnComments = Math.log(comments + 1);
  const x = lnPublish * 0.4 + lnLikes * 0.2 + lnSaves * 0.2 + lnComments * 0.2;
  const index = Math.round(x * x * 10);

  return {
    week: snapshot.week,
    date: to,
    index,
    publishCount,
    likes,
    saves,
    comments,
    sampleSize,
    publishDays,
    lnPublish,
    lnLikes,
    lnSaves,
    lnComments,
    publishWindow: { from, to },
  };
}

const NOTE =
  '观察类指标，非交易信号。发文=近30天每日「关键词相关内容数」之和（蒲公英平台口径，' +
  '同一笔记可被多日计入，不是去重新增笔记数）；赞/藏/评=固定 latest 排序首页样本在窗口内的合计。' +
  '指数沿用中科网联 X=ln(发文+1)×0.4+ln(赞+1)×0.2+ln(藏+1)×0.2+ln(评+1)×0.2，指数=round(X²×10)。' +
  '每条曲线只用于该关键词自身的时间趋势，不可跨关键词比较绝对值。';

export function buildPayload(): XhsPayload {
  const snapshots = loadSnapshots();
  const byLabel = new Map<string, XhsPoint[]>();

  for (const def of XHS_KEYWORDS) byLabel.set(def.label, []);
  for (const snapshot of [...snapshots].sort((a, b) => a.week.localeCompare(b.week))) {
    for (const keyword of snapshot.keywords) {
      if (!byLabel.has(keyword.label)) byLabel.set(keyword.label, []);
      const point = derivePoint(snapshot, keyword);
      if (point) byLabel.get(keyword.label)!.push(point);
    }
  }

  const keywords: XhsSeries[] = Array.from(byLabel.entries()).map(([label, points]) => {
    const config = XHS_KEYWORDS.find((k) => k.label === label);
    return {
      label,
      query: config?.query ?? label,
      ok: points.length > 0,
      // De-dupe by week (a replacement snapshot in the same week must not
      // create two points), then keep dates strictly ascending.
      points: Array.from(new Map(points.map((p) => [p.week, p])).values()).sort((a, b) =>
        a.date.localeCompare(b.date),
      ),
    };
  });

  // updatedAt is the newest capturedAt across all snapshots (not a point's
  // derived date), so the record is honest even when a keyword's call failed.
  const updatedAt = snapshots.reduce(
    (max, s) => (s.capturedAt > max ? s.capturedAt : max),
    '1970-01-01T00:00:00.000Z',
  );

  return {
    title: '小红书关键词热度 · 固定口径头部样本',
    updatedAt,
    source: 'DataXAPI (xiaohongshu.notes.search + xiaohongshu.pgy.keywords.history)',
    sourceUrl: 'https://dataxapi.com/zh/apis/xiaohongshu',
    note: NOTE,
    windowDays: XHS_WINDOW_DAYS,
    sort: XHS_SORT,
    formula: 'X=ln(发文+1)*0.4+ln(赞+1)*0.2+ln(藏+1)*0.2+ln(评+1)*0.2; index=round(X^2*10)',
    keywords,
  };
}

export function exportPayload(payload: XhsPayload): string {
  ensureDir(OUTPUT_STOCK_DIR);
  fs.writeFileSync(XHS_JSON_FILE, JSON.stringify(payload, null, 2));
  return XHS_JSON_FILE;
}

/** Rebuild the payload from stored snapshots without network access. */
export function rebuildPayload(): { payload: XhsPayload; file: string } {
  const payload = buildPayload();
  return { payload, file: exportPayload(payload) };
}

/** Expose paths for the CLI summary (kept in sync with config.ts). */
export const XHS_PATHS = { rawDir: XHS_RAW_DIR, outputDir: OUTPUT_STOCK_DIR, jsonFile: XHS_JSON_FILE };
