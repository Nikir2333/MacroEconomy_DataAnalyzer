'use strict';

// Deterministic validator for the Xiaohongshu keyword-heat output.
// Checks provenance, snapshot honesty, per-week point order, the exact
// round(X²×10) index identity, constant window/sort, and finite non-negative
// values. No network; safe to run before any live data has been collected.

const fs = require('fs');
const path = require('path');

const JSON_PATH = path.join(process.cwd(), 'output', 'Stock', 'xhs_heat.json');
const RAW_DIR = path.join(process.cwd(), 'data', 'raw', 'xhs-heat');

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`  PASS  ${label}`);
  } else {
    console.log(`  FAIL  ${label}`);
    failures += 1;
  }
}

function finiteNonNegative(n) {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

function dateOk(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
}

function main() {
  console.log('=== Xiaohongshu keyword-heat output validation ===');
  check('json exists', fs.existsSync(JSON_PATH));
  if (!fs.existsSync(JSON_PATH)) process.exit(1);

  const payload = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));
  check('source is DataXAPI', typeof payload.source === 'string' && payload.source.includes('DataXAPI'));
  check('sourceUrl present', typeof payload.sourceUrl === 'string' && payload.sourceUrl.length > 0);
  check('note explains observation-only caveat', typeof payload.note === 'string' && payload.note.includes('非交易信号'));
  check('formula is recorded', typeof payload.formula === 'string' && payload.formula.includes('round(X^2*10)'));
  check('windowDays is a positive integer', Number.isInteger(payload.windowDays) && payload.windowDays > 0);
  check('sort is a non-empty string', typeof payload.sort === 'string' && payload.sort.length > 0);
  check('updatedAt is an ISO timestamp', typeof payload.updatedAt === 'string' && !Number.isNaN(Date.parse(payload.updatedAt)));

  const expectedLabels = ['黄金', '白银', 'BTC', '半导体', '英伟达'];
  check('keywords is an array', Array.isArray(payload.keywords));
  if (!Array.isArray(payload.keywords)) process.exit(1);
  const labels = payload.keywords.map((k) => k.label);
  check('all configured keywords present', expectedLabels.every((l) => labels.includes(l)));
  check('no duplicate keyword labels', new Set(labels).size === labels.length);

  let totalPoints = 0;
  for (const series of payload.keywords) {
    const tag = series.label;
    check(`${tag}: has query`, typeof series.query === 'string' && series.query.length > 0);
    check(`${tag}: ok is boolean`, typeof series.ok === 'boolean');
    check(`${tag}: points is an array`, Array.isArray(series.points));
    if (!Array.isArray(series.points)) continue;
    check(`${tag}: no cross-keyword ranking field`, !('rank' in series));

    let ascending = true;
    let uniqueWeeks = true;
    const weeks = new Set();
    for (let i = 0; i < series.points.length; i += 1) {
      const p = series.points[i];
      if (i > 0 && !(series.points[i - 1].date < p.date)) ascending = false;
      if (weeks.has(p.week)) uniqueWeeks = false;
      weeks.add(p.week);
      if (!/^\d{4}-W\d{2}$/.test(p.week)) ascending = false;
      if (!dateOk(p.date)) ascending = false;
      if (!dateOk(p.publishWindow.from) || !dateOk(p.publishWindow.to)) ascending = false;
      if (daysBetween(p.publishWindow.from, p.publishWindow.to) !== payload.windowDays) ascending = false;
      if (p.publishWindow.to !== p.date) ascending = false;
      if (typeof p.sampleSize !== 'number' || p.sampleSize < 0 || p.sampleSize > 100) ascending = false;
      if (typeof p.publishDays !== 'number' || p.publishDays < 0 || p.publishDays > payload.windowDays) ascending = false;

      for (const field of ['index', 'publishCount', 'likes', 'saves', 'comments', 'sampleSize', 'publishDays', 'lnPublish', 'lnLikes', 'lnSaves', 'lnComments']) {
        if (!finiteNonNegative(p[field])) ascending = false;
      }

      // Recompute the index identity from the stored ln components.
      const x = p.lnPublish * 0.4 + p.lnLikes * 0.2 + p.lnSaves * 0.2 + p.lnComments * 0.2;
      if (Math.round(x * x * 10) !== p.index) ascending = false;
      // The ln components must be consistent with the summed source values.
      if (Math.abs(p.lnPublish - Math.log(p.publishCount + 1)) > 1e-9) ascending = false;
      if (Math.abs(p.lnLikes - Math.log(p.likes + 1)) > 1e-9) ascending = false;
      if (Math.abs(p.lnSaves - Math.log(p.saves + 1)) > 1e-9) ascending = false;
      if (Math.abs(p.lnComments - Math.log(p.comments + 1)) > 1e-9) ascending = false;
      if (Date.parse(`${p.date}T00:00:00Z`) > Date.parse(payload.updatedAt)) ascending = false;
    }
    check(`${tag}: points date-ascending with valid weeks/dates/windows`, ascending);
    check(`${tag}: weeks unique`, uniqueWeeks);
    check(`${tag}: ok matches data availability`, series.ok === series.points.length > 0);
    totalPoints += series.points.length;
  }

  // Snapshot honesty: a failed/empty source must not carry invented rows, and
  // every successful snapshot must carry both sources with the recorded sort
  // and window. Re-running a week replaces it, so duplicates are impossible.
  const files = fs.existsSync(RAW_DIR)
    ? fs.readdirSync(RAW_DIR).filter((f) => /^\d{4}-W\d{2}\.json$/.test(f)).sort()
    : [];
  let snapshotsHonest = true;
  for (const file of files) {
    const s = JSON.parse(fs.readFileSync(path.join(RAW_DIR, file), 'utf8'));
    if (!s.week || !s.capturedAt || s.source !== 'DataXAPI') snapshotsHonest = false;
    if (s.sort !== payload.sort || s.windowDays !== payload.windowDays) snapshotsHonest = false;
    if (!Array.isArray(s.keywords)) snapshotsHonest = false;
    for (const kw of s.keywords || []) {
      if (typeof kw.ok !== 'boolean') snapshotsHonest = false;
      if (!Array.isArray(kw.notes) || !kw.publish || !Array.isArray(kw.publish.points)) snapshotsHonest = false;
      if (!kw.ok && (kw.notes.length > 0 || kw.publish.points.length > 0)) snapshotsHonest = false;
      if (kw.ok && !(kw.notes.length > 0 && kw.publish.points.length > 0)) snapshotsHonest = false;
      for (const n of kw.notes || []) {
        if (!finiteNonNegative(n.likes) || !finiteNonNegative(n.saves) || !finiteNonNegative(n.comments)) snapshotsHonest = false;
        if (typeof n.isPromoted !== 'boolean') snapshotsHonest = false;
      }
      for (const pt of kw.publish.points || []) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(pt.date) || !finiteNonNegative(pt.notes)) snapshotsHonest = false;
      }
      for (const cost of [kw.billing.notes, kw.billing.publish]) {
        if (!finiteNonNegative(cost)) snapshotsHonest = false;
      }
    }
  }
  check(`snapshots honest (${files.length} weekly files)`, snapshotsHonest);
  check('no fabricated data before first collection', totalPoints === 0 || files.length > 0);

  console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
