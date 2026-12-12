<!-- https://github.com/Nikir2333/MacroEconomy_DataAnalyzer.git GIT项目开源地址 -->

---

name: macro-data-analyzer
description: This skill should be used when updating weekly CFTC positioning data, weekly OHLC price data, dividend thermometer inputs, or the monthly HSI / Hong Kong M2 pulse dataset, adding assets or categories to the MacroEconomy DataAnalyzer repository (including the Stock dividend heat page and the upcoming Stock CN / Stock US price split), validating generated Excel/JSON outputs, or wiring those outputs into a React chart frontend. It provides the data contracts, update workflows, the CFTC Move and dividend heat subchart conventions, and known pitfalls of the TypeScript/Node.js collectors.
agent_created: true

---

# Macro Data Analyzer

## Overview

Maintain two independent weekly pipelines in the `MacroEconomy_DataAnalyzer` repository, both TypeScript on Node.js. The CFTC collector downloads official Legacy COT annual ZIPs and extracts positioning fields. The price collector retrieves weekly OHLC bars from market-data providers and writes separate `*_prices.xlsx` workbooks. Each keeps a rolling five-year window and writes one Excel workbook plus one static JSON payload per category.

**Current state:** Commodity (gold, silver, copper, wti) and Forex (usd, eurusd, gbpusd, usdjpy, audusd, nzdusd, usdcad) are complete end to end. A separate dividend-thermometer pipeline stores daily inputs in `output/Stock/dividend_temperature.xlsx` and `output/Stock/dividend.json`, and the reconstructed signal is rendered under `Stock` as **中国红利热度 / China Dividend Heat Index (CDHI)** with adjustable weights, a 6M default forward-return pane and a separate QVIX pane. A monthly **HSI / Hong Kong M2 pulse** dataset joins HKMA money supply with HSI OHLC into `output/Stock/hk_m2.xlsx` / `hk_m2.json`, rendered under Stock as **HSI-HKD脉冲** (`#/Stock/hsi_hkd_pulse`, 1Y/3Y/5Y). The CN/US equity price collector is still pending; `Crypto` is untouched. Local changes are not yet committed/pushed.

## When to Use This Skill

- Refresh weekly positioning data or recover from a failed download.
- Refresh weekly OHLC data, including the five-year window and weekend cutoff.
- Refresh the monthly HSI / Hong Kong M2 pulse dataset or recover from a failed HKMA/Eastmoney fetch.
- Add a new contract, a new category folder, or a new output field.
- Verify that generated workbooks and JSON payloads are complete and correctly ordered.
- Build a React chart view on top of the generated JSON without an API layer.
- Plan or implement the `Stock` category, including the CN (domestic) and US sub-markets.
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

Fetch the static payload directly from the served `output/` folder. No API server is required:

```js
const res = await fetch("/output/Commodity/commodity.json");
const payload = await res.json();
```

Use `payload.rows`, where each row contains `asset`, `date`, and a `values` object keyed by the original CFTC column names. Import the shared interfaces from `src/types.ts` when the frontend is in the same TypeScript project.

In the bundled frontend (`frontend/`), JSON payloads are copied into `public/data/` by `npm run sync`; no API server is involved. The lower chart uses Lightweight Charts v5 with zustand-persisted per-asset indicator selection (`ficc-price-chart-v1`, version 3, 0–3 subcharts).

### 6. Understand the CFTC Move subchart

`frontend/src/lib/cftc-price-move.ts` is **descriptive only** — do not reintroduce a regression or residual model. A CFTC report date (normally Tuesday) is mapped to the **preceding** Friday's weekly close via `previousFriday()` in `src/lib/date.ts` (for example `2026-12-01` → `2026-11-27`). The pane plots that week's close-to-close change; the tooltip shows the report date, weekly return, weekly high-low range, the four CFTC long/short deltas, reportable long/short total deltas, and noncommercial / commercial total deltas. The tooltip text must state: the price is the prior Friday's weekly bar and CFTC is a Tuesday snapshot; the base period is this Tuesday CFTC vs last Friday Price; deltas are this report versus the previous one, so the latest week has no paired price bar; the figures are descriptive statistics. The hover popup is shown only when the cursor is inside the CFTC Move pane — guard with `MouseEventParams.paneIndex === movePaneIndex`.

### 7. Maintain the Stock dividend heat page

`#/Stock/cn_dividend_heat` (**中国红利热度 / China Dividend Heat Index, CDHI**) is a daily reconstructed-signal view, not a CFTC page. `frontend/src/lib/dividend-signal.ts` must stay numerically identical to `src/dividend-signal.ts` (verified row-by-row after changes). The score is never stored: sliders change the three weights and the parent recomputes the temperature. Keep **默认 40/30/30** and **推荐 60/20/20** presets and their documented rationale; default forward horizon is **6M** (only marginally significant, IC -0.225 / NW-t -2.02); QVIX stays in its own pane and is not treated as a clean heat proxy. `output/Stock/dividend.json` is synced by `npm run sync`; never add a temperature column to that payload.

### 7b. Maintain the Stock HSI-HKD pulse page

`#/Stock/hsi_hkd_pulse` (**HSI-HKD脉冲** / HSI / HKD Liquidity Pulse) is a monthly long-cycle view, not a CFTC or signal page. `frontend/src/components/HkM2Chart.tsx` is a two-pane ECharts chart: HSI monthly close (left axis) vs HK-dollar M2 yoy (right axis), plus a diverging bar pane for `m2_pulse` (red acceleration / blue deceleration, zero line). The 1Y/3Y/5Y `ToggleGroup` re-slices month keys only; it never recomputes yoy/pulse — those arrive from the collector and depend on 15 warm-up months absent from the payload. The shared tooltip reads a `detailByMonth` map and shows `—` for null HKMA values. `frontend/src/pages/HkM2Page.tsx` loads the payload via `loadHkM2Payload()` and embeds methodology/source/caveat panels. `sync-data.mjs` copies `output/Stock/hk_m2.json` into `public/data/hk_m2.json` in the same Stock block as `dividend.json`. Do not claim this is a trading signal; the latest HKMA months are null by design (publishing lag).

### 8. Plan the Stock price category (CN + US)

The equity/index price pipeline is the next milestone and is **not implemented**. It must be split into domestic China (CN) and US equity sub-markets. Before writing any code, settle and document:

- Whether Stock carries CFTC positioning at all. Individual equities do not appear in Legacy COT; index futures do but under different contract names. If there is no positioning source, make Stock **price-only** and reuse the OHLC schema.
- The exact instrument list and symbol mapping for CN and US, plus a market-data endpoint that actually works from this environment. Validate the endpoint before adding it to `config.ts`.
- The category model: one `Stock` category with a `market` key (`CN` / `US`), or two separate categories. Keep all folder/file/sheet names ASCII.
- Whether Stock reuses `src/price-fetch.ts` / `price-store.ts` / `price-export.ts` with an added market dimension, or gets its own collector. Prefer reuse if the row shape stays `asset / date / open / high / low / close`.
- Validation: extend `verify_prices.js` or add `verify_stock.js` with the same checks — five-year window, Friday week-end keys, date-descending order, numeric types, JSON/Excel consistency.

Update `config.ts`, `frontend/src/config.ts`, `references/data_contracts.md`, and the README when a Stock source is chosen. Do not commit placeholder Stock data.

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
- CFTC and price dates are **different by design**: a report dated Tuesday refers to a Tuesday snapshot, while a price bar ends on that week's Friday. The automation runs Saturday 09:00 so both sources are complete before refresh. Do not "fix" this by rewriting one date to the other; mappings belong in the display layer only.

## Pitfalls

- **CFTC blocking**: some annual ZIPs intermittently return 403 or time out. Always download to a `.tmp` file, validate the `PK` header and an internal `.txt` entry, then replace the cached file. Never delete a valid cache on a failed refresh.
- **Duplicate weeks**: the current-year archive can overlap the previous-year archive. The parser deliberately lets the later file win.
- **Cross-zero percentages**: avoid week-over-week percentage changes on net positions that can cross zero; use net change divided by open interest instead.
- **Chinese labels**: file names, folder names, and sheet names must stay ASCII so the output can be served as static assets.
- **Numeric columns**: CFTC writes all fields as text. Skip conversion and Excel sorting/aggregation breaks.

## Resources

### references/

- `data_contracts.md` — exact contract names, report timing, field groups, and output payload schema.

### scripts/

- `verify_output.js` — deterministic validator for CFTC Excel and JSON files.
- `verify_prices.js` — deterministic validator for weekly OHLC Excel and JSON files.
- `verify_dividend.js` — deterministic validator for the dividend thermometer input workbook and store.
- `verify_hk_m2.js` — deterministic validator for the monthly HSI/HK M2 workbook (sheets, month order, numeric types, derived `m2_yoy`/`m2_pulse`).
