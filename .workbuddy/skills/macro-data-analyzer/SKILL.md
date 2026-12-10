---
name: macro-data-analyzer
description: This skill should be used when updating weekly CFTC positioning data or weekly OHLC price data, adding assets or categories to the MacroEconomy DataAnalyzer repository, validating generated Excel/JSON outputs, or wiring those outputs into a React chart frontend. It provides both data contracts, update workflows, and known pitfalls of the TypeScript/Node.js collectors.
agent_created: true
---

# Macro Data Analyzer

## Overview

Maintain two independent weekly pipelines in the `MacroEconomy_DataAnalyzer` repository, both TypeScript on Node.js. The CFTC collector downloads official Legacy COT annual ZIPs and extracts positioning fields. The price collector retrieves weekly OHLC bars from market-data providers and writes separate `*_prices.xlsx` workbooks. Each keeps a rolling five-year window and writes one Excel workbook plus one static JSON payload per category.

## When to Use This Skill

- Refresh weekly positioning data or recover from a failed download.
- Refresh weekly OHLC data, including the five-year window and weekend cutoff.
- Add a new contract, a new category folder, or a new output field.
- Verify that generated workbooks and JSON payloads are complete and correctly ordered.
- Build a React chart view on top of the generated JSON without an API layer.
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
const res = await fetch('/output/Commodity/commodity.json');
const payload = await res.json();
```

Use `payload.rows`, where each row contains `asset`, `date`, and a `values` object keyed by the original CFTC column names. Import the shared interfaces from `src/types.ts` when the frontend is in the same TypeScript project.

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
