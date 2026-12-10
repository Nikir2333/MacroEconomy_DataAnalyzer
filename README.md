# MacroEconomy DataAnalyzer

A minimal, reproducible pipeline for **weekly CFTC positioning data**, written in TypeScript on Node.js. It downloads the official CFTC Legacy COT archives, extracts the contracts relevant to commodities and foreign exchange, keeps a rolling five-year window, and exports one Excel workbook per asset category together with a JSON payload consumed by the bundled React frontend.

This repository is the baseline macro data layer plus a static chart frontend: no database, no API server, no third-party market-data vendor.

## Data coverage

| Category | Assets | CFTC report |
| --- | --- | --- |
| Commodity | gold, silver, copper, WTI crude | Legacy COT (Commercial / Noncommercial) |
| Forex | USD, EUR, GBP, JPY, NZD, AUD, CAD | Legacy COT (Commercial / Noncommercial) |
| Stock | *reserved* | no source configured yet |
| Crypto | *reserved* | no source configured yet |

- **Source**: official CFTC annual archives at `https://www.cftc.gov/files/dea/history/deacot<year>.zip`
- **Frequency**: weekly (CFTC publishes Friday 15:30 ET, report date is the prior Tuesday)
- **Window**: five rolling years (264 weekly observations per asset, 2021-11-16 onward as of this build). Six archives are scanned — the current year plus the previous five — so the cutoff never starves the earliest year.
- **Contract renames**: CFTC renamed copper, GBP futures, NZD futures and the USD index in February 2022. Historical aliases are mapped in `config.ts` so the earlier weeks are not lost.
- **Fields**: all 129 original columns are preserved verbatim, including `Open Interest (All)`, `Noncommercial Positions-Long/Short (All)`, `Commercial Positions-Long/Short (All)` and trader counts. Two organising keys (`asset`, `date`) are prepended.

## Quick start

This repository contains **two separate npm projects**, each with its own `package.json`:

| Directory | Role | Start command |
| --- | --- | --- |
| repo root (`DataAnalyzer/`) | Node/TS data collector | `npm run update` |
| `frontend/` | React chart view | `npm run dev` |

> **Important:** there is **no `dev` script at the repo root**. Running `npm run dev` in `D:\Developer\DataAnalyzer` fails with `Missing script: dev`. The dev server must be started from inside `frontend/`.

### Stage 1 — generate the data (repo root)

```bash
npm install
npm run update          # use local cache if present, then rebuild all outputs
```

To force a network refresh of the annual ZIPs:

```bash
npm run refresh
```

Other collector commands:

| Command | Purpose |
| --- | --- |
| `npm run build` | Compile TypeScript into `dist/` |
| `npm run update` | Build, download/parse, merge, export |
| `npm run refresh` | Same as `update` but forces archive re-download |
| `npm run fetch` | Download archives only |
| `npm run export` | Rebuild workbooks from the local store without network access |

### Stage 2 — start the chart view (`frontend/`)

```bash
cd frontend
npm install
npm run dev             # http://127.0.0.1:5173
```

**Prerequisite:** Stage 1 must have produced `output/*/*.json` at least once. `npm run dev` only copies those files into `frontend/public/data/`; it does not download or parse CFTC data. On a fresh clone, skip Stage 1 and the payloads will be missing — sync prints `[skip]` for each category and the page shows `payload not found`. Once the JSON exists, `npm run dev` alone is enough for every later session.

Requires Node.js 18+ and npm. No Python required.

## Project layout

```
.
├── index.ts              # pipeline entry point
├── config.ts             # contract mapping, categories, paths, rolling window
├── src/
│   ├── types.ts          # shared types (also importable from a React app)
│   ├── csv.ts            # RFC 4180 parser for CFTC .txt files
│   ├── fetch.ts          # download with ZIP validation and cache fallback
│   ├── parse.ts          # contract filtering and date-window selection
│   ├── store.ts          # incremental merge keyed by asset + report date
│   └── export.ts         # per-category workbook and JSON generation
├── .workbuddy/skills/    # companion WorkBuddy skill (see below)
├── frontend/             # React 18 + TypeScript + Vite chart view
│   ├── src/
│   │   ├── config.ts     # FICC asset tree and the seven chart series
│   │   ├── api/payload.ts# static JSON loader (no API layer)
│   │   ├── components/   # sidebar + ECharts positioning chart
│   │   └── pages/        # per-asset page
│   └── scripts/sync-data.mjs # copies output/*.json into public/data
├── data/                 # generated locally, ignored by git
└── output/               # generated locally, ignored by git
```

## Frontend

The chart view is a separate Vite app under `frontend/` (see **Stage 2** above to start it). It reads the collector's JSON payloads as static files after `sync-data.mjs` copies them into `frontend/public/data/`.

Layout and behaviour:

- **Sidebar**: FICC root -> Commodity / Forex / Stock / Crypto -> asset links. FX links use trading codes (USD, EUR, GBP, JPY, NZD, AUD, CAD) with the CFTC contract name as a sublabel. Stock and Crypto render an empty state until a source is configured.
- **One page per asset** routed by hash URL (e.g. `#/Commodity/copper`), so the build deploys as plain static files with no rewrite rules.
- **Main chart**: a full weekly line chart. The X axis is a real time axis with a mutually exclusive **1Y / 3Y / 5Y** window, anchored on the latest report date. Seven selectable primary series — Commercial Short/Long, Noncommercial Short/Long, Noncommercial Total, Commercial Total, Open Interest — are toggled by checkboxes. The two "total" series are derived by summing their parts; ECharts auto-scales the Y axis to the visible series.
- **Lower panel**: reserved for a future daily/weekly K-line view (Lightweight Charts) and statistical sub-charts, kept separate from the positioning chart.

| Command | Purpose |
| --- | --- |
| `npm run sync` | Copy `output/*/*.json` into `public/data` |
| `npm run dev` | Dev server (runs sync first) |
| `npm run typecheck` | TypeScript check only |
| `npm run build` | Typecheck + production build into `frontend/dist` |

ECharts is imported through `echarts/core` with only the line chart and required components registered, keeping the bundle moderate.

## Output format

```
output/
  Commodity/
    commodity.xlsx        # sheets: All, gold, silver, copper, wti (264 rows each)
    commodity.json
  Forex/
    forex.xlsx            # sheets: All, usd, eurusd, gbpusd, usdjpy, nzdusd, audusd, usdcad (264 rows each)
    forex.json
  Stock/.gitkeep
  Crypto/.gitkeep
```

- Rows are grouped by asset and sorted by date **descending** (latest first).
- Plain numeric columns are converted from CFTC's text representation to real numbers so Excel can sort and calculate; values themselves are unchanged.
- Each `.json` file is a static `CategoryPayload` containing `category`, `updatedAt`, `columns`, `assets`, and `rows`. A React chart view can fetch it directly with no API layer.

## Companion Skill

A project-level WorkBuddy Skill lives in `.workbuddy/skills/macro-data-analyzer/`. It documents the data contract, the update workflow, and the pitfalls (CFTC 403 responses, duplicate weeks, cross-zero percentage changes). See `SKILL.md` in that directory.

## Notes

- CFTC's server intermittently blocks automated downloads. The collector validates the ZIP magic bytes and an internal `.txt` entry, writes to a temporary file, and only replaces the cached archive after validation. A failed refresh keeps the previous valid copy.
- The store is keyed by `asset|date`; new rows overwrite old ones because CFTC revises past reports.
- `Stock` and `Crypto` folders exist as placeholders for future data sources.

## License

MIT — see [LICENSE](LICENSE).
