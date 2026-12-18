<!-- https://github.com/Nikir2333/MacroEconomy_DataAnalyzer.git GIT项目开源地址 -->

---

name: macro-data-analyzer
description: This skill should be used when updating weekly CFTC positioning, weekly OHLC, dividend thermometer inputs, the monthly HSI / Hong Kong M2 pulse, on-demand A-share daily bars, the Value–Volume momentum engine, the weekly hot-search attention snapshots, or the floating watchlist in the MacroEconomy DataAnalyzer repository; adding assets or categories; validating generated Excel/JSON outputs; wiring them into the React chart frontend; or pushing changes to GitHub. It provides the data contracts, update workflows, CFTC Move / dividend heat / HSI-HKD pulse / hot-search fever conventions, and known pitfalls (CFTC 403s, provider history caps, local proxy 502s, credential hygiene).
agent_created: true

---

# Macro Data Analyzer

## Overview

Maintain several independent collectors in the `MacroEconomy_DataAnalyzer` repository, all TypeScript on Node.js. The CFTC collector downloads official Legacy COT annual ZIPs; the price collector retrieves weekly OHLC bars; the dividend, HSI/HK M2 and VV pipelines are Stock-specific. Most write an Excel workbook plus a static JSON payload under `output/`; A-share daily bars are the exception — they are fetched on demand into a gitignored cache and served to the frontend by a local dev shim.

**Current state:** Commodity (gold, silver, copper, wti) and Forex (usd, eurusd, gbpusd, usdjpy, audusd, nzdusd, usdcad) are complete end to end. Stock contains the **中国红利热度 / CDHI** daily reconstructed-signal page, the monthly **HSI-HKD脉冲** dataset (`#/Stock/hsi_hkd_pulse`), the on-demand **A股日线** page with a floating watchlist (`#/Stock/cn_equity_daily`), and a weekly **热搜关注度** page (`#/Stock/hot_search`) scoring investor concepts across public hot-search boards. A **Value–Volume momentum** chart is rendered below the A股日线 daily price panel by reusing the same `src/vv-momentum.ts` engine (`npm run vv`, `npm run vv:demo` also export it to Excel/JSON); real 同花顺筹码分布 is still the stage-2 hand-off — a dormant, unreferenced hook scaffold lives at `frontend/src/store/useChipDistribution.ts` for when higher-precision data arrives. Only the US equity pipeline is pending; `Crypto` is untouched.

## When to Use This Skill

- Refresh weekly positioning data or recover from a failed download.
- Refresh weekly OHLC data, including the five-year window and weekend cutoff.
- Refresh the monthly HSI / Hong Kong M2 pulse dataset or recover from a failed HKMA/Eastmoney fetch.
- Run the Value–Volume momentum engine on a real A-share or in deterministic `--demo` mode.
- Fetch an A-share daily series, debug a symbol lookup, or diagnose provider fallbacks/cache staleness.
- Maintain the A股日线 chart's 加入收藏 button or the floating watchlist's groups/rows.
- Add a new contract, a new category folder, or a new output field.
- Verify that generated workbooks and JSON payloads are complete and correctly ordered.
- Build a React chart view on top of static payloads, or use the local `/api/equity/*` dev shim.
- Plan the remaining US equity sub-market; CN A-share daily is already live.
- Commit and push safely: redact credentials, update `.gitignore`, and bypass a broken local proxy.
- Diagnose empty folders, duplicate weeks, or suspicious percentage swings.

## Core Workflow

### 1. Update the data

Run commands from the repository root. Prefer the npm scripts so TypeScript is rebuilt first:

```bash
npm run update    # reuse validated local ZIP cache
npm run refresh   # force a network refresh of the annual archives
npm run export    # rebuild workbooks from the local store, no download
```

Interpret the console output as follows:

- `cached` means the local ZIP was reused; `refreshed` or `downloaded` means new data arrived.
- `added` / `revised` / `pruned` describe incremental store changes.
- A failed refresh is non-fatal: the previous valid archive stays in place. Report that cached data was used.

### 2. Verify the output

Run the bundled validator after any update:

```bash
node .workbuddy/skills/macro-data-analyzer/scripts/verify_output.js
```

The validator checks workbook names, sheet layout, row counts, descending date order, numeric cell types, and JSON/Excel consistency. Fix any reported mismatch before publishing data.

### 2b. Update weekly prices

Run from the repository root. The price pipeline is intentionally separate from the CFTC workbooks:

```bash
npm run prices        # fetch weekly OHLC, merge, export *_prices.xlsx / *.json
npm run prices:export # rebuild from data/price-store.json, no network
npm run all           # CFTC update followed by the price update
node .workbuddy/skills/macro-data-analyzer/scripts/verify_prices.js
```

Eastmoney's weekly K-line endpoint (`klt=102`) is the primary source. Sina daily bars are aggregated to Friday-ending weeks as a fallback for commodities and FX pairs; the USD index has no Sina fallback. A Friday bar is only accepted from the following Saturday onward, so the in-progress week is excluded. Never add OHLC columns to the CFTC workbooks.

### 2c. Update dividend thermometer inputs

A separate, weekend-updated pipeline. It now exports both the Excel table and the browser payload consumed by the Stock dividend page. **All dividend outputs live under `output/Stock/`** (never at the output root): `dividend_temperature.xlsx`, `dividend.json`, and `dividend_backtest_report.txt`. `DIVIDEND_OUTPUT_DIR` in `config.ts` defines this folder; keep `sync-data.mjs`, `verify_dividend.js` and this doc pointing at it. Run from the repository root:

```bash
npm run dividend          # fetch, merge, back-fill, export workbook + dividend.json
npm run dividend:export   # rebuild both from data/dividend-store.json, no network
npm run dividend:backtest # run the reconstructed-signal validation report
node .workbuddy/skills/macro-data-analyzer/scripts/verify_dividend.js
```

Four inputs, merged by `${indexCode}|${date}` into one daily row: CSIndex dividend yield (D/P2 field, not D/P1) and PE2 from a legacy `.xls` that only publishes the latest ~20 trading days; ChinaBond 10Y treasury yield from a per-year HTML table; Eastmoney daily close/amount for CSI Dividend (000922) and CSI 800 (000906); and 300ETF QVIX from the option-forum CSV. The CSIndex history is short on first run and **accumulates across weekly runs** — do not expect five years of dividend yield on day one. QVIX publishes with a lag; missing values stay null. See `references/data_contracts.md` for exact URLs and fields.

### 2d. Update the HSI / Hong Kong M2 pulse (monthly)

A separate **monthly, long-cycle** dataset under `Stock`, updated on the same weekend cadence. It is a raw-data join with two appended derived columns — not a CFTC page and not a reconstructed signal. The frontend page `#/Stock/hsi_hkd_pulse` (`HSI-HKD脉冲`) reads `public/data/hk_m2.json`, which `npm run sync` copies from `output/Stock/`; the two derived columns are displayed as-is, never recomputed in the browser. Run from the repository root:

```bash
npm run hk-m2          # fetch HKMA + Eastmoney, join, derive, export
npm run hk-m2:export   # rebuild from data/hk-m2-store.json, no network
node .workbuddy/skills/macro-data-analyzer/scripts/verify_hk_m2.js
```

Two sources merged by month key `yyyy-mm`: HKMA `supply-unadjusted-fc` money supply (`segment=new` 2018-07 onward plus `segment=old` back to 1994, paged 100 at a time, deduped by `end_of_month`) and Eastmoney monthly HSI K-lines (`secid=100.HSI`, `klt=103`). Raw HSI OHLC and HKMA `m1_*`/`m2_*`/`m3_*` (HK$ million) are preserved verbatim. Two derived columns are appended point-in-time: `m2_yoy = (m2_hkd[t] / m2_hkd[t-12] - 1) * 100` and `m2_pulse = m2_yoy[t] - m2_yoy[t-3]` (one-quarter acceleration). The store keeps a 15-month warm-up beyond the five-year export window so the t-12/t-15 bases survive for the oldest exported row; warm-up is trimmed at export (~63 rows). Latest HKMA months are null by design — money supply publishes with a lag; never impute them. Raw responses are cached under `data/raw/hk-m2/` and reused on a failed fetch, matching the CFTC resilience pattern. See `references/data_contracts.md` for exact fields and column layout.

### 2e. Run the Value–Volume momentum engine

A descriptive layer ported from the early `ValueVolume_analyse.py` idea. It is **not** a trading signal: no backtest, no return prediction, and no 同花顺 chip-distribution data yet. The same engine is imported by `frontend/src/components/ValueVolumeChart.tsx` and drawn below the A股日线 chart — four panes (pushEff, ranks with 0.4/0.6 bands, score with 40/55/70 lines, quadrant strip) sharing the main chart's 1Y/3Y/5Y window.

```bash
npm run vv:demo                            # 480 synthetic bars, deterministic
npm run vv -- 600519                       # real A-share, cached/fetched bars
npm run vv -- 000001 --fqt=0 --refresh      # unadjusted, force network
npm run vv -- --file=data/raw/equity-daily/600519-fqt1.json --recent=20
```

The engine computes `valuePct`, `vvUnit` (old口径), `pushEff = valuePct * 10000 / volume`, `closePos`, then point-in-time z-scores and percentiles from **only the prior 60 sessions**. States are `volume_driven_move / locked_float_push / churning / illiquid_stall / transition / insufficient`; `direction` is separate so a strong-push down day is never called a rally. Score weights are push 40% / closePos 30% / 5-day-return percentile 20% / direction-confirmed amplitude 10%. There is no `verify_vv_momentum.js` yet: validate with the demo run plus a JSON check for finite numbers, descending dates and plausible state counts. `volRatio` is display-only; never rank it — that would double-relative the liquidity state. The A-share collector exposes `turnoverRate`, so liquidity ranking uses it (`liqBasis: 'turnover_rate'`).

### 2f-b. Capture weekly hot-search attention

A weekly, observation-only collector — not a trading signal. It is part of the Saturday refresh but can be run on its own.

```bash
npm run hot-search           # fetch this week's boards + rebuild payload
npm run hot-search:export    # rebuild from stored snapshots, no network
```

The source is the MIT-licensed `solarhell/hot-search-crawler` JSON on GitHub Pages (`https://solarhell.github.io/hot-search-crawler/latest.json`), which unifies Weibo / Douyin / Xiaohongshu into `{ rank, title, url, hot, tag }`. One snapshot per ISO week at `data/raw/hot-search/<yyyy-Www>.json`; re-running in the same week replaces that week. A failed platform is stored `ok:false` with zero items (Xiaohongshu rate-limits often) — never drop it. Network failure falls back to stored snapshots. The editable concept dictionary is `src/hot-search-concepts.ts` (黄金/白银/英伟达/AI/芯片/机器人/加密/稀土/新能源车/原油/房地产/创新药); CJK keywords are substring-matched, ASCII are whole-word. Rank weight is `(21-rank)/20` (rank 1 = 1.0), summed across matches, divided by the number of platforms that matched — so cross-platform共振 scores higher. `feverIndex = min(100, Σ speculative concept scores)`. Output `output/Stock/hot_search.json` feeds `#/Stock/hot_search`; there is no Excel workbook. Treat it as an attention-crowding gauge: high readings mean narrative saturation, not a price-direction forecast.

### 2f. Fetch A-share daily bars

Query-driven collector; it writes no workbook and is not part of `npm run all`.

```bash
npm run equity -- 600519                    # 前复权, uses cache first
npm run equity -- 000001 --fqt=0 --refresh   # unadjusted, force network
npm run equity:app                           # start the frontend dev server
```

Input is a 6-digit code only — no name search and no `--search` flag. The secid is derived locally (`1.<code>` for 60/68/9, otherwise `0.<code>`) and the name comes from the K-line response. A single Eastmoney daily K-line endpoint (`klt=101`, `fqt` 0/1/2, `fields2=f51..f58,f61`) supplies ~5 years of bars; `volume` is in **手** and `turnoverRate` (f61) is a percentage. There are no provider fallbacks; Node `fetch` falls back to curl and both reject non-JSON bodies. Rows are date-ascending. The cache lives at `data/raw/equity-daily/<code>-fqt<n>.json` and is gitignored; freshness is 10 minutes unless `--refresh`, and cache reads validate the `turnoverRate` schema so old-format files expire. The frontend dev shim `frontend/scripts/equity-server.mjs` exposes only `/api/equity/daily`; it is local-development only.

### 3. Add a contract

Edit `config.ts` and append an entry to the `ASSETS` array:

- `key`: short lowercase identifier.
- `contractName`: exact CFTC `Market and Exchange Names` value, copied verbatim.
- `category`: one of `Commodity`, `Forex`, `Stock`, `Crypto`.
- `sheetName`: English-only Excel sheet name.

Confirm the exact contract name by inspecting the annual archive rather than guessing. Existing conventions are documented in `references/data_contracts.md`.

### 4. Add a category

Add the category to `CATEGORIES` in `config.ts`, then add file names to `CATEGORY_FILES` and `CATEGORY_JSON_FILES`. The exporter creates the folder automatically and writes a `.gitkeep` when the category has no assets yet.

### 5. Build a React view

For CFTC/price/dividend/HK-M2 data, fetch the static payload directly from the served `output/` folder — no API server is required:

```js
const res = await fetch("/output/Commodity/commodity.json");
const payload = await res.json();
```

Use `payload.rows`, where each row contains `asset`, `date`, and a `values` object keyed by the original CFTC column names. Import the shared interfaces from `src/types.ts` when the frontend is in the same TypeScript project.

In the bundled frontend (`frontend/`), JSON payloads are copied into `public/data/` by `npm run sync`; no backend is involved. The lower chart uses Lightweight Charts v5 with zustand-persisted per-asset indicator selection (`ficc-price-chart-v1`, version 3, 0–3 subcharts). The **only** exception is `#/Stock/cn_equity_daily`, which calls the local dev shim `/api/equity/*` because A-share bars are query-driven; do not add more API routes for static datasets.

### 6. Understand the CFTC Move subchart

`frontend/src/lib/cftc-price-move.ts` is **descriptive only** — do not reintroduce a regression or residual model. A CFTC report date (normally Tuesday) is mapped to the **preceding** Friday's weekly close via `previousFriday()` in `src/lib/date.ts` (for example `2026-12-01` → `2026-11-27`). The pane plots that week's close-to-close change; the tooltip shows the report date, weekly return, weekly high-low range, the four CFTC long/short deltas, reportable long/short total deltas, and noncommercial / commercial total deltas. The tooltip text must state: the price is the prior Friday's weekly bar and CFTC is a Tuesday snapshot; the base period is this Tuesday CFTC vs last Friday Price; deltas are this report versus the previous one, so the latest week has no paired price bar; the figures are descriptive statistics. The hover popup is shown only when the cursor is inside the CFTC Move pane — guard with `MouseEventParams.paneIndex === movePaneIndex`.

### 7. Maintain the Stock dividend heat page

`#/Stock/cn_dividend_heat` (**中国红利热度 / China Dividend Heat Index, CDHI**) is a daily reconstructed-signal view, not a CFTC page. `frontend/src/lib/dividend-signal.ts` must stay numerically identical to `src/dividend-signal.ts` (verified row-by-row after changes). The score is never stored: sliders change the three weights and the parent recomputes the temperature. Keep **默认 40/30/30** and **推荐 60/20/20** presets and their documented rationale; default forward horizon is **6M** (only marginally significant, IC -0.225 / NW-t -2.02); QVIX stays in its own pane and is not treated as a clean heat proxy. `output/Stock/dividend.json` is synced by `npm run sync`; never add a temperature column to that payload.

### 7b. Maintain the Stock HSI-HKD pulse page

`#/Stock/hsi_hkd_pulse` (**HSI-HKD脉冲** / HSI / HKD Liquidity Pulse) is a monthly long-cycle view, not a CFTC or signal page. `frontend/src/components/HkM2Chart.tsx` is a two-pane ECharts chart: HSI monthly close (left axis) vs HK-dollar M2 yoy (right axis), plus a diverging bar pane for `m2_pulse` (red acceleration / blue deceleration, zero line). The 1Y/3Y/5Y `ToggleGroup` re-slices month keys only; it never recomputes yoy/pulse — those arrive from the collector and depend on 15 warm-up months absent from the payload. The shared tooltip reads a `detailByMonth` map and shows `—` for null HKMA values. `frontend/src/pages/HkM2Page.tsx` loads the payload via `loadHkM2Payload()` and embeds methodology/source/caveat panels. `sync-data.mjs` copies `output/Stock/hk_m2.json` into `public/data/hk_m2.json` in the same Stock block as `dividend.json`. Do not claim this is a trading signal; the latest HKMA months are null by design (publishing lag).

### 8. Maintain the A股日线 page and floating watchlist

`#/Stock/cn_equity_daily` is the live CN price view. It is **not** a CFTC page and writes no workbook.

- `frontend/src/api/equity.ts` calls the local `/api/equity/daily` shim with a 6-digit `code`; `frontend/src/store/equity-chart.ts` persists chart type, range and 0–3 subcharts in `localStorage` (`ficc-equity-chart-v1`).
- `frontend/src/components/EquityDailyChart.tsx` renders daily OHLCV + turnover with a **加入收藏** button in the header. It stores a **snapshot of the latest completed bar** (`price / volume / turnoverRate / date`) into the watchlist's default group; it never stores a live quote.
- `frontend/src/components/WatchlistWidget.tsx` is a bottom-right circle that expands into a `z-[100]` panel. Group create/rename/delete, row move and removal happen **only inside the panel**. Table columns are 名称·代码 / 最新收盘 / 成交量(手) / 换手率 / 日期 / 操作 — deliberately **no real-time change, change % or YTD**. Empty groups show **请新增数据**.
- `frontend/src/store/watchlist.ts` persists to `localStorage` (`ficc-watchlist-v1`, schema v2), dedupes by stock code, migrates old `secid`/`amount` rows on load, and protects the default group and the last remaining group from deletion.
- Do not commit `data/raw/equity-daily/` — it is a 10-minute cache, not a dataset. Do not add watchlist rows from the chart into a non-default group; group assignment is a panel-only action.

### 9. Plan the US equity sub-market

CN is live; US is the remaining milestone. Before writing code, settle and document:

- Whether US equities use CFTC positioning at all. Individual equities do not appear in Legacy COT; index futures do but under different contract names. If there is no positioning source, keep US **price-only**, matching the CN collector.
- The exact US instrument list and symbol mapping, plus an endpoint that actually works from this environment. Validate it before adding to `config.ts`.
- The category model: one `Stock` category with a `market` key (`CN` / `US`), or two separate categories. Keep all folder/file/sheet names ASCII.
- Whether US reuses `src/equity-daily.ts` with a market dimension or gets its own collector. Prefer reuse if the row shape stays `date / open / high / low / close / volume / amount`.
- Add a validator equivalent to the CN flow (date-descending order, numeric types, cache/JSON consistency). The CN bars currently have no workbook validator.

Update `config.ts`, `frontend/src/config.ts`, `references/data_contracts.md`, the root README and this skill whenever the US source is chosen. Do not commit placeholder Stock data.

## Data Quality Rules

- Treat the raw CFTC columns as immutable; only `asset` and `date` are added.
- Store records are keyed by `asset|date`; incoming rows overwrite older ones because CFTC revises past weeks.
- Keep the rolling window defined by `WINDOW_DAYS` (five years); do not backfill decades of history unless explicitly requested.
- When a contract is renamed by CFTC, add the old `Market and Exchange Names` value to `CONTRACT_ALIASES` in `config.ts`. Four contracts were renamed in February 2022 (copper, GBP, NZD, USD index); without the aliases a five-year window silently loses twelve weeks for each. To find renames, scan all six archives for keyword variants (for example `NEW ZEALAND DOLLAR` versus `NZ DOLLAR`) and compare per-name date ranges — a name that stops in early 2022 is a rename signal, not a data gap.
- Preserve date-descending order inside every sheet.
- Convert plain numeric strings to numbers for Excel and JSON, but never alter their values.
- Price weeks always end on a Friday. Eastmoney labels holiday weeks by the last trading day (often Thursday); normalise those to the week-ending Friday.
- Price windows end on the last **completed** Friday. Do not include a bar dated in the current, unfinished week.
- Keep OHLC output in separate `*_prices.xlsx` workbooks; the CFTC workbooks remain immutable in schema.
- A-share daily volume is always **手** and `turnoverRate` (f61) is a percentage. The VV engine uses `turnoverRate` as its liquidity basis; only legacy caches without that field fall back to raw volume.
- VV rolling statistics must use only rows strictly before `t`. Never compute `ampZ`, `pushRank` or `liqRank` from the full sample — that would introduce look-ahead and invalidate the "one standard deviation = normal K" interpretation.
- Watchlist entries are daily snapshots, not live quotes. Never refresh them from `/api/equity/*` once stored, and never show 涨跌幅 / 年初至今 columns.
- CFTC and price dates are **different by design**: a report dated Tuesday refers to a Tuesday snapshot, while a price bar ends on that week's Friday. The automation runs Saturday 09:00 so both sources are complete before refresh. Do not "fix" this by rewriting one date to the other; mappings belong in the display layer only.

## Pitfalls

- **CFTC blocking**: some annual ZIPs intermittently return 403 or time out. Always download to a `.tmp` file, validate the `PK` header and an internal `.txt` entry, then replace the cached file. Never delete a valid cache on a failed refresh.
- **Duplicate weeks**: the current-year archive can overlap the previous-year archive. The parser deliberately lets the later file win.
- **Cross-zero percentages**: avoid week-over-week percentage changes on net positions that can cross zero; use net change divided by open interest instead.
- **Chinese labels**: file names, folder names, and sheet names must stay ASCII so the output can be served as static assets.
- **Numeric columns**: CFTC writes all fields as text. Skip conversion and Excel sorting/aggregation breaks.
- **A-share schema drift**: cache reads require `rows[0].turnoverRate`; old amount/amplitude files silently expire and refetch. Do not reintroduce a search API in the request path — a 6-digit code is the only accepted input.
- **Double-relative liquidity**: `volRatio` is already `volume / median60`. Taking a percentile of that ratio makes the state drift; rank raw `volume` or real `turnoverRate` instead.
- **Local proxy 502**: in this environment `HTTP_PROXY/HTTPS_PROXY=http://127.0.0.1:10017` intermittently breaks Git (`CONNECT tunnel failed 502`, schannel handshake failure) while `curl` still works. Run git network commands as `env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy git ...`.
- **Credential hygiene**: never commit `同花顺IFind_skills.txt` or any token file. Keys were redacted in place and `*IFind*skills*.txt`, `.workbuddy/memory/` and `data/raw/equity-daily/` are gitignored. Check `git diff --cached` for `eyJ...` before any push.

## Resources

### references/

- `data_contracts.md` — exact contract names, report timing, field groups, output payload schemas, A-share daily contract, VV momentum payload, hot-search weekly attention contract and watchlist state.

### scripts/

- `verify_output.js` — deterministic validator for CFTC Excel and JSON files.
- `verify_prices.js` — deterministic validator for weekly OHLC Excel and JSON files.
- `verify_dividend.js` — deterministic validator for the dividend thermometer input workbook and store.
- `verify_hk_m2.js` — deterministic validator for the monthly HSI/HK M2 workbook (sheets, month order, numeric types, derived `m2_yoy`/`m2_pulse`).
