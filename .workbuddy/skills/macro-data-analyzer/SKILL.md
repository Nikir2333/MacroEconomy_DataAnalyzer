<!-- https://github.com/Nikir2333/MacroEconomy_DataAnalyzer.git GIT项目开源地址 -->

---

name: macro-data-analyzer
description: This skill should be used when updating weekly CFTC positioning, weekly OHLC, dividend thermometer inputs, the monthly HSI / Hong Kong M2 pulse, on-demand A-share daily bars, the legacy Value–Volume momentum export engine, the live vv% / turnover price–volume chart and paired price-volume modal, the weekly hot-search attention snapshots, the weekly BTC positioning / on-chain distribution observations, the weekly Xiaohongshu keyword-heat index via DataXAPI, or the floating watchlist in the MacroEconomy DataAnalyzer repository; adding assets or categories; validating generated Excel/JSON outputs; wiring them into the React chart frontend; or pushing changes to GitHub. It provides the data contracts, update workflows, CFTC Move / dividend heat / HSI-HKD pulse / hot-search fever / Xiaohongshu heat-index / vv% conventions, and known pitfalls (CFTC 403s, provider history caps, local proxy 502s, credential hygiene).
agent_created: true

---

# Macro Data Analyzer

## Overview

Maintain several independent collectors in the `MacroEconomy_DataAnalyzer` repository, all TypeScript on Node.js. The CFTC collector downloads official **Disaggregated COT** annual ZIPs (`fut_disagg_txt<year>.zip`) for physical commodities and **TFF** annual ZIPs (`fut_fin_txt<year>.zip`) for FX and CME Bitcoin as the active families, and additionally retains **Legacy COT** (`deacot<year>.zip`) across Commodity, Forex and Crypto so every asset page can show both classifications. Legacy mixes Swap Dealers into "Commercial", so it is kept as a clearly labelled legacy view (`*_legacy` outputs, dashed chart series) rather than silently merged with the active classes. The price collector retrieves weekly OHLC bars; the dividend, HSI/HK M2 and VV pipelines are Stock-specific. Most write an Excel workbook plus a static JSON payload under `output/`; A-share daily bars are the exception — they are fetched on demand into a gitignored cache and served to the frontend by a local dev shim.

**Current state:** Commodity (gold, silver, copper, wti) and Forex (usd, eurusd, gbpusd, usdjpy, audusd, nzdusd, usdcad) are complete end to end. Stock contains the **中国红利热度 / CDHI** daily reconstructed-signal page, the monthly **HSI-HKD脉冲** dataset (`#/Stock/hsi_hkd_pulse`), the on-demand **A股日线** page with a floating watchlist (`#/Stock/cn_equity_daily`), and a weekly **热搜关注度** page (`#/Stock/hot_search`) scoring investor concepts across public hot-search boards. Below the Daily Price panel, the **价量分析 · vv% 与换手率** chart (`frontend/src/components/ValueVolumeChart.tsx`) is driven by `src/price-volume-regime.ts` — **only two indicators** (`vv% = volume / valuePct / 10000`, four significant digits, and `turnoverRate`), each with a point-in-time historical mean dashed line, plus optional cyan 30MA / green 60MA dashed lines on `vv%`. The Daily Price Subcharts toolbar has a **配对当前股票价量** button (right of ADX) opening `frontend/src/components/PriceVolumePairModal.tsx` — four time-aligned panes (K-line, volume, vv%, turnover). The older `src/vv-momentum.ts` engine (`pushEff`, quadrants, momentum score) is retained for CLI Excel/JSON export (`npm run vv`, `npm run vv:demo`) but **no longer drives the browser chart**. Real 同花顺筹码分布 is still the stage-2 hand-off — a dormant, unreferenced hook scaffold lives at `frontend/src/store/useChipDistribution.ts` for when higher-precision data arrives. Only the US equity pipeline is pending; `Crypto` has BTC-only positioning/distribution observations.

## When to Use This Skill

- Refresh weekly positioning data or recover from a failed download.
- Refresh weekly OHLC data, including the five-year window and weekend cutoff.
- Refresh the monthly HSI / Hong Kong M2 pulse dataset or recover from a failed HKMA/Eastmoney fetch.
- Run the legacy Value–Volume momentum export engine on a real A-share or in deterministic `--demo` mode.
- Maintain the live vv% / turnover chart, its 30MA / 60MA toggle, or the paired price-volume modal on the A股日线 page.
- Fetch an A-share daily series, debug a symbol lookup, or diagnose provider fallbacks/cache staleness.
- Maintain the A股日线 chart's 加入收藏 button or the floating watchlist's groups/rows.
- Update the weekly Xiaohongshu keyword-heat index (黄金 / 白银 / BTC / 半导体 / 英伟达 etc.) via DataXAPI, or rebuild it offline from snapshots — read the methodology and source contract before touching the collector.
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

The validator checks workbook names, sheet layout, row counts, descending date order, numeric cell types, and JSON/Excel consistency for both the active and `*_legacy` outputs, and verifies the gross Commodity identity (`Legacy Commercial = Prod_Merc + Swap + Swap spreading`, 0-contract tolerance). Fix any reported mismatch before publishing data.

### 2b. Update weekly prices

Run from the repository root. The price pipeline is intentionally separate from the CFTC workbooks:

```bash
npm run prices        # fetch weekly OHLC, merge, export *_prices.xlsx / *.json
npm run prices:export # rebuild from data/price-store.json, no network
npm run all           # CFTC, weekly price, dividend, HK M2, BTC positioning, then BTC on-chain distribution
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

### 2e. Price–volume analysis (live vv% chart + legacy CLI export)

Two **different** engines coexist. Do not confuse their metric names:

#### Live browser chart — `src/price-volume-regime.ts` (source of truth for `ValueVolumeChart.tsx`)

Derived directly from the A-share daily bars, no new data source, no static JSON. Descriptive only — **not** a trading signal, **not** a regression, and deliberately reduced to two indicators:

- `value% = (high − low) / close` — the day's realised volatility (小数). `validBars()` first clamps `high = max(h, o, c)` and `low = min(l, o, c)`.
- **`vv% = round4Sig(volume / valuePct / 10000)`** — 成交万手数 ÷ 事实波动率, rounded to **four significant digits**; `null` when the range is zero. This equals `vvUnit` in the legacy engine and `1 / pushEff` (before rounding). **Smaller `vv%` = less volume needed to move price = higher push efficiency / easier chip accumulation; larger `vv%` = more volume needed for the same range / distribution pressure.** Do not describe it as an amplitude rate.
- `turnoverRate` (%) from the daily bar; `ma30` / `ma60` are rolling `vv%` means **including** the current day (up to 30 / 60 valid sessions).
- `vvHistMean` / `turnoverHistMean` are point-in-time means over **up to `histDays = 750` valid sessions strictly before `t`** (no look-ahead). Default: `DEFAULT_PV_PARAMS = { histDays: 750 }`.

`PVRow = { date, close, volume, valuePct, vvPct, ma30, ma60, turnoverRate, vvHistMean, turnoverHistMean }`.

Frontend contract:
- `frontend/src/components/ValueVolumeChart.tsx` renders two panes sharing one time axis and the main chart's `range` (1Y/3Y/5Y): pane 0 `vv%` (blue) + gray dashed historical mean + optional cyan `#06b6d4` dashed 30MA and green `#16a34a` dashed 60MA; pane 1 `turnoverRate` (amber) + gray dashed historical mean. Below the chart is the 「理解说明 · 价量与筹码逻辑」 block; keep its wording when making unrelated UI edits.
- The 30MA/60MA toggle button sits in the chart header's top-right; `showMa` is persisted in `useEquityChartStore` (`ficc-equity-chart-v1`) so the paired modal follows it. When off, the button swatches and legend turn gray and both MA series are hidden.
- `frontend/src/components/PriceVolumePairModal.tsx` is opened from the **配对当前股票价量** button in `EquityDailyChart.tsx`'s Subcharts toolbar (right after ADX), not from the vv% chart. It renders four time-aligned panes with the same visible window as the main chart:股价 K 线 (red-up / green-down, 中国习惯, with latest-price dotted line), 成交量 (red/green bars, latest-volume dotted line), `vv%` (+ hist mean + linked 30MA/60MA), 换手率 (+ hist mean). Closes on Escape or backdrop click. Note `EquityDailyChart` itself uses green-up / red-down (`up green / down red · daily bars only`) — this asymmetry is intentional.

#### Legacy CLI export — `src/vv-momentum.ts` (Excel/JSON only)

Ported from the early `ValueVolume_analyse.py` idea; **not** a trading signal: no backtest, no return prediction, and no 同花顺 chip-distribution data yet. It is no longer imported by `ValueVolumeChart.tsx`.

```bash
npm run vv:demo                            # 480 synthetic bars, deterministic
npm run vv -- 600519                       # real A-share, cached/fetched bars
npm run vv -- 000001 --fqt=0 --refresh      # unadjusted, force network
npm run vv -- --file=data/raw/equity-daily/600519-fqt1.json --recent=20
```

The engine computes `valuePct`, `vvUnit` (the old vv% scale), `pushEff = valuePct * 10000 / volume`, `closePos`, then point-in-time z-scores and percentiles from **only the prior 60 sessions**. States are `volume_driven_move / locked_float_push / churning / illiquid_stall / transition / insufficient`; `direction` is separate so a strong-push down day is never called a rally. Score weights are push 40% / closePos 30% / 5-day-return percentile 20% / direction-confirmed amplitude 10%. There is no `verify_vv_momentum.js` yet: validate with the demo run plus a JSON check for finite numbers, descending dates and plausible state counts. `volRatio` is display-only; never rank it — that would double-relative the liquidity state. The A-share collector exposes `turnoverRate`, so liquidity ranking uses it (`liqBasis: 'turnover_rate'`).

### 2f-b. Capture weekly hot-search attention

A weekly, observation-only collector — not a trading signal. It is part of the Saturday refresh but can be run on its own. **Do not confuse this with the Xiaohongshu keyword-heat index in §2g** — this collector only reads the public boards' rank/title/hot envelope and scores a concept dictionary; it does not fetch per-note likes/saves/comments.

```bash
npm run hot-search           # fetch this week's boards + rebuild payload
npm run hot-search:export    # rebuild from stored snapshots, no network
```

The source is the MIT-licensed `solarhell/hot-search-crawler` JSON on GitHub Pages (`https://solarhell.github.io/hot-search-crawler/latest.json`), which unifies Weibo / Douyin / Xiaohongshu into `{ rank, title, url, hot, tag }`. One snapshot per ISO week at `data/raw/hot-search/<yyyy-Www>.json`; re-running in the same week replaces that week. A failed platform is stored `ok:false` with zero items (Xiaohongshu rate-limits often) — never drop it. Network failure falls back to stored snapshots. The editable concept dictionary is `src/hot-search-concepts.ts` (黄金/白银/英伟达/AI/芯片/机器人/加密/稀土/新能源车/原油/房地产/创新药); CJK keywords are substring-matched, ASCII are whole-word. Rank weight is `(21-rank)/20` (rank 1 = 1.0), summed across matches, divided by the number of platforms that matched — so cross-platform共振 scores higher. `feverIndex = min(100, Σ speculative concept scores)`. Output `output/Stock/hot_search.json` feeds `#/Stock/hot_search`; there is no Excel workbook. Treat it as an attention-crowding gauge: high readings mean narrative saturation, not a price-direction forecast.

### 2f-a. Capture weekly BTC positioning (Crypto)

A weekly observation of CME Bitcoin futures concentration and long/short positioning. Descriptive only — no signal, no backtest. CFTC **TFF** (Traders in Financial Futures) is the official core; exchange endpoints are auxiliary and best-effort.

```bash
npm run btc                   # cached archives + fresh exchange snapshot attempt
npm run btc -- --refresh      # force a new exchange snapshot
npm run btc:export            # rebuild from local store, no network
node .workbuddy/skills/macro-data-analyzer/scripts/verify_btc_positioning.js
```

Two CME contracts (`BITCOIN - CHICAGO MERCANTILE EXCHANGE`, `MICRO BITCOIN - CHICAGO MERCANTILE EXCHANGE`) are parsed from the same six TFF archives the main pipeline uses; they are not in the main `ASSETS` list, so Commodity/Forex workbooks stay untouched. Trader categories are `dealer*` / `assetMgr*` / `levMoney*` / `otherRept*`; derived ratios are `dealerLongShortRatio` / `assetMgrLongShortRatio` / `levMoneyLongShortRatio` / `reportableLongShortRatio` and the matching `*NetPctOi` fields. Store is `data/btc-positioning-store.json` keyed by `asset|date` with raw values; ratios and net % of OI are derived at export. Exchange snapshots (one per ISO week under `data/raw/btc-positioning/`) cover Gate.io `BTC_USDT` (snake_case `long_users` / `short_users` / `position_size` / `funding_rate`), Binance top-trader position ratio and OKX long/short ratio. Each source is attempted independently with a 6-second cap; a blocked source is stored `ok:false` with null values, never guessed. Most crypto exchange APIs are blocked by the local proxy — Gate.io is intermittently reachable; treat an all-unavailable week as normal. Output: `output/Crypto/btc_positioning.xlsx` (`All` / `btc` / `btcmicro` / `exchange` / `legend`) and `output/Crypto/btc_positioning.json`. The main CFTC collector also writes `output/Crypto/crypto_legacy.xlsx` / `crypto_legacy.json` from `deacot<year>.zip`, which the frontend merges into the BTC page as the retained Legacy Commercial / Noncommercial series. The frontend `#/Crypto/btc` page reuses `AssetPage` + `PositioningChart` (single `btc` asset) plus two analytics sub-charts (long/short ratios, top-4/8 concentration).

### 2f-b. Capture weekly BTC on-chain address distribution (Crypto)

A weekly observation answering "how many addresses hold 60% / 80% of all BTC". It uses the free public page `https://bitcoin.rich/rich-list`, which publishes the balance-band distribution sourced from the public BitInfoCharts rich list — **no API key, no live chain scan**. Blockchair's `/addresses` aggregation is the canonical API but its keyless IP is rate-limited/blacklisted (HTTP 430) from this environment; Coin Metrics' free tier no longer exposes the balance-band metrics; BitInfoCharts itself is Cloudflare-gated for scripts. `bitcoin.rich` is script-accessible and carries an explicit "figures as of" date, so it is the chosen source.

```bash
npm run btc:distribution             # fetch this week's published snapshot, rebuild outputs
npm run btc:distribution -- --refresh # force a fresh fetch this week
npm run btc:distribution:export       # rebuild from stored snapshots only, no network
node .workbuddy/skills/macro-data-analyzer/scripts/verify_btc_distribution.js
```

One snapshot per ISO week under `data/raw/btc-distribution/<yyyy-Www>.json`; a failed fetch reuses the last good snapshot with a fresh `capturedAt` but the old `sourceDate`, never inventing values. The "top N addresses hold X% of supply" figures are accumulated directly from published bands from largest to smallest — **no interpolation, no power-law fit**. If a target is crossed inside a band, the reported address count is the band boundary (conservative upper bound) and `exact:false`.

A second, real time series answers "convergence vs expansion": the Coin Metrics Community API (free, no key) supplies daily `AdrBalCnt` (funded addresses) + `SplyCur` (circulating supply), resampled to weekly (last observation per ISO week, 5-year window) and cached at `data/raw/btc-address-trend.json`. On fetch failure the cached raw rows are reused. The per-address average was removed: no free source publishes an exact median-holding time series, so Bitview's keyless daily balance-band counts (`data/raw/btc-balance-bands.json`) are used with the standard grouped-median formula `L + (N/2 − C_before)/f × (U − L)` (uniform within band). Always label `medianBtc` as an **estimate from published bands**, never as a published exact median; no cross-time fitting. The frontend "地址数演变" chart plots funded addresses and `medianBtc`, reading: addresses down + median up = 收敛/收筹码; addresses up + median down = 扩张/派筹码. The low-frequency rich-list panel is **not rendered** (its source date is only quarterly) but its data stays in the workbook. No CFTC top-4/top-8 power-law account-count extrapolation is shown anywhere — CFTC only publishes two anchors, so any "accounts to reach X%" would be a guess.

Output: `output/Crypto/btc_distribution.xlsx` (`bands` / `cumulative` / `thresholds` / `history` / `address_trend` / `legend`) and `output/Crypto/btc_distribution.json` (adds `addressTrend`, `addressTrendSource`, `addressTrendCached`); the frontend renders the address-trend panel under the BTC analytics charts (the rich-list panel is intentionally hidden). Always state the source's "as of" date and the caveat that addresses are not people (exchange/ETF custodians concentrate many users). Descriptive observation only, not a trading signal.

### 2g. Xiaohongshu keyword-heat index (weekly, DataXAPI)

A per-keyword attention observation (黄金 / 白银 / BTC / 半导体 / 英伟达 …), distinct from §2f-b hot-search: it measures how much a *specific keyword* is being discussed on Xiaohongshu over time, not which concepts appear across three platforms' boards. Descriptive only — not a trading signal. The collector, validator and frontend page (`#/Stock/xhs_heat`, `frontend/src/pages/XhsHeatPage.tsx`) exist; the API key is read from `DATAXAPI_API_KEY` (or a gitignored local `.env`) and is NOT part of `npm run all` or the Saturday automation (a step is added only once a key is configured). Full data-source / trial / billing / metric framework: `docs/xhs-heat-data-source.md`.

```bash
npm run xhs-heat           # fetch this week's two DataXAPI calls per keyword + rebuild payload
npm run xhs-heat:export    # rebuild from stored snapshots only, no network / no key
node .workbuddy/skills/macro-data-analyzer/scripts/verify_xhs_heat.js
```

**Data source — DataXAPI, two calls per keyword, no pagination.** `GET https://api.dataxapi.com/v1/xiaohongshu/notes/search` (one fixed-sort first page, $0.02) supplies the note cards' `metrics.likes / favorites / comments` and `ext.is_sponsored` (the `full` view is required for the sponsored flag). `GET https://api.dataxapi.com/v1/xiaohongshu/pgy.keywords.history` ($0.04) supplies a real platform-side daily related-content count (`data.item.points[].notes`, ~3 months, China-time days). At 5 keywords × 2 calls × weekly ≈ $0.30/week. The search endpoint has **no total-result-count field** — its `page` only has `returned` / `has_more` / `next_cursor`; a total must come from the PGY history endpoint, not from page-one note count. Auth is `Authorization: Bearer $DATAXAPI_API_KEY`; every call carries a fresh `Idempotency-Key` plus `X-Max-Price` (0.03 / 0.05). A 402 balance error is final and surfaces the top-up URL; failed calls are not charged. Node `fetch` is tried first, curl is the fallback for the local proxy. Key from env var, gitignored, never committed.

**Chosen formula — 中科网联, unchanged, per keyword on a fixed sample.**
```
X     = ln(publishCount+1)×0.4 + ln(likes+1)×0.2 + ln(saves+1)×0.2 + ln(comments+1)×0.2
index = round(X² × 10)
```
`ln` compresses viral outliers; the 0.4/0.2/0.2/0.2 split puts volume above the three interaction types; the square spreads the scale. Use it for **one keyword's own trend over time**, never to rank 黄金 vs 英伟达 by absolute score (their note bases differ by orders of magnitude).

**Three mandatory bias corrections (implemented).** (1) `publishCount` is the sum of the PGY daily `notes` field over a fixed 30-day window — **not** the fixed ~20 page-one cards, which would freeze the 0.4 term. DataXAPI documents this field as "这一天和这个词有关的内容数" and warns it is NOT newly published notes (one note may be counted on several days): the payload note says so, and the index is labelled a fixed-calibre head sample, never 全量. (2) Likes/saves/comments are cumulative — the sample is fixed to `sort=latest` and notes are kept only inside the same 30-day window. (3) The sort is fixed in `config.ts` (`XHS_SORT='latest'`), the capture time is recorded, promoted notes are dropped (`ext.is_sponsored`), cards are de-duplicated by note id, and `sampleSize` is recorded. The window, sort and formula are constant across runs.

**Store and output.** One snapshot per ISO week at `data/raw/xhs-heat/<yyyy-Www>.json`: `{ week, capturedAt, source, sort, windowDays, keywords: XhsKeywordSnapshot[] }`. Each keyword snapshot keeps both sources' raw fields (`notes[]` verbatim with `id/title/url/publishedAt/likes/saves/comments/isPromoted`, `publish.points[]` with `date/searchIndex/notes/impressions/views/engagements`, per-call `billing`, and `ok`). A failed/empty source is stored `ok:false` with zero rows — never invented; a failed fetch keeps the last good snapshots intact and still rebuilds the payload. All derived values are recomputed at build time from the raw snapshot, so the window or formula can be edited without re-fetching. Output `output/Stock/xhs_heat.json` carries one self-contained series per keyword (`points` ascending, no cross-keyword ranking field), each point with `index/publishCount/likes/saves/comments/sampleSize/publishDays/lnPublish/lnLikes/lnSaves/lnComments/publishWindow`. `sync-data.mjs` copies it to `public/data/xhs_heat.json`; `#/Stock/xhs_heat` renders the weekly index trend, weighted ln-component breakdown and latest-week detail table.

See `references/data_contracts.md` ("Xiaohongshu keyword heat — DataXAPI contract") for exact field shapes.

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

- `frontend/src/api/equity.ts` calls the local `/api/equity/daily` shim with a 6-digit `code`; `frontend/src/store/equity-chart.ts` persists chart type, range, 0–3 subcharts and `showMa` (vv% 30MA/60MA toggle) in `localStorage` (`ficc-equity-chart-v1`).
- `frontend/src/components/EquityDailyChart.tsx` renders daily OHLCV + turnover with a **加入收藏** button in the header and a **配对当前股票价量** button at the end of the Subcharts toolbar row (after ADX). It stores a **snapshot of the latest completed bar** (`price / volume / turnoverRate / date`) into the watchlist's default group; it never stores a live quote.
- `frontend/src/components/WatchlistWidget.tsx` is a bottom-right circle that expands into a `z-[100]` panel. Group create/rename/delete, row move and removal happen **only inside the panel**. Table columns are 名称·代码 / 最新收盘 / 成交量(手) / 换手率 / 日期 / 操作 — deliberately **no real-time change, change % or YTD**. Empty groups show **请新增数据**.
- `frontend/src/store/watchlist.ts` persists to `localStorage` (`ficc-watchlist-v1`, schema v2), dedupes by stock code, migrates old `secid`/`amount` rows on load, and protects the default group and the last remaining group from deletion.
- Do not commit `data/raw/equity-daily/` — it is a 10-minute cache, not a dataset. Do not add watchlist rows from the chart into a non-default group; group assignment is a panel-only action.

### 9. Plan the US equity sub-market

CN is live; US is the remaining milestone. Before writing code, settle and document:

- Whether US equities use CFTC positioning at all. Individual equities do not appear in TFF; index futures do but under different contract names. If there is no positioning source, keep US **price-only**, matching the CN collector.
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
- A-share daily volume is always **手** and `turnoverRate` (f61) is a percentage. The legacy VV engine uses `turnoverRate` as its liquidity basis; only legacy caches without that field fall back to raw volume.
- `vv%` is `volume / valuePct / 10000` (万手 / 事实波动率, four significant digits), **not** `(H−L)/C × 100%` — that is `value%`. Do not reintroduce 3M/6M/1Y means, ratios, quadrants or momentum score into the live chart; the user deliberately simplified it to `vv%` + `换手率`. The "回归" in the source notes means mean reversion of `vv%` toward its long-run historical mean, not a regression equation.
- `vvHistMean` / `turnoverHistMean` must use only rows strictly before `t` (up to `histDays = 750`), while `ma30` / `ma60` include `t`. Legacy VV rolling statistics must also use only rows strictly before `t`. Never compute `ampZ`, `pushRank` or `liqRank` from the full sample — that would introduce look-ahead and invalidate the "one standard deviation = normal K" interpretation.
- Watchlist entries are daily snapshots, not live quotes. Never refresh them from `/api/equity/*` once stored, and never show 涨跌幅 / 年初至今 columns.
- CFTC and price dates are **different by design**: a report dated Tuesday refers to a Tuesday snapshot, while a price bar ends on that week's Friday. The automation runs Saturday 09:00 so both sources are complete before refresh. Do not "fix" this by rewriting one date to the other; mappings belong in the display layer only.
- BTC positioning ratios must be long/short levels or net % of open interest — never a week-over-week percentage change of a net position that can cross zero. Exchange snapshots are attached only from the same or an earlier ISO week; never attach a future snapshot to an older report.
- The CFTC `Total Reportable Positions-Long (All)` header has no leading space after CSV trimming (the Short column does). Preserve this asymmetry or `reportableLong` silently becomes null.

## Pitfalls

- **CFTC blocking**: some annual ZIPs intermittently return 403 or time out. Always download to a `.tmp` file, validate the `PK` header and an internal `.txt` entry, then replace the cached file. Never delete a valid cache on a failed refresh.
- **Duplicate weeks**: the current-year archive can overlap the previous-year archive. The parser deliberately lets the later file win.
- **Cross-zero percentages**: avoid week-over-week percentage changes on net positions that can cross zero; use net change divided by open interest instead.
- **Chinese labels**: file names, folder names, and sheet names must stay ASCII so the output can be served as static assets.
- **Numeric columns**: CFTC writes all fields as text. Skip conversion and Excel sorting/aggregation breaks.
- **A-share schema drift**: cache reads require `rows[0].turnoverRate`; old amount/amplitude files silently expire and refetch. Do not reintroduce a search API in the request path — a 6-digit code is the only accepted input.
- **Double-relative liquidity**: `volRatio` is already `volume / median60`. Taking a percentile of that ratio makes the state drift; rank raw `volume` or real `turnoverRate` instead.
- **vv% direction and naming**: `vv%` is a *万手 / 振幅* ratio, so **smaller = higher push efficiency**; "越大效率越高" would require the inverse (`pushEff`). Never relabel it as an amplitude rate or mix the `/1000` prototype scaling into the engine — the divisor is `10000`.
- **Two red/green conventions**: `EquityDailyChart` is green-up / red-down (`up green / down red · daily bars only`), while `PriceVolumePairModal` is red-up / green-down (中国习惯). This is deliberate; do not blindly unify them.
- **Local proxy 502**: in this environment `HTTP_PROXY/HTTPS_PROXY=http://127.0.0.1:10017` intermittently breaks Git (`CONNECT tunnel failed 502`, schannel handshake failure) while `curl` still works. Run git network commands as `env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy git ...`.
- **Credential hygiene**: never commit `同花顺IFind_skills.txt` or any token file. Keys were redacted in place and `*IFind*skills*.txt`, `.workbuddy/memory/` and `data/raw/equity-daily/` are gitignored. Check `git diff --cached` for `eyJ...` before any push. The planned Xiaohongshu data-API key must likewise be an env var and gitignored.
- **Xiaohongshu heat must not be fabricated**: §2g is live but key-gated. With no `DATAXAPI_API_KEY`, `npm run xhs-heat` skips the fetch and rebuilds from stored snapshots only; never hand-fill a payload or invent index numbers. `发文` is never the fixed page-one note count (it is the PGY 30-day daily-content sum, itself an approximate related-content measure, not new posts); likes/saves/comments are cumulative and must be window-filtered; the sort order defines the sample. Do not add the collector to `npm run all` or the Saturday automation until a key is configured.

## Resources

### references/

- `data_contracts.md` — exact contract names, report timing, field groups, output payload schemas, A-share daily contract, live vv% / turnover price–volume regime contract, legacy VV momentum payload, hot-search weekly attention contract, Xiaohongshu keyword-heat DataXAPI contract and watchlist state.

### scripts/

- `verify_output.js` — deterministic validator for CFTC Excel and JSON files.
- `verify_prices.js` — deterministic validator for weekly OHLC Excel and JSON files.
- `verify_dividend.js` — deterministic validator for the dividend thermometer input workbook and store.
- `verify_hk_m2.js` — deterministic validator for the monthly HSI/HK M2 workbook (sheets, month order, numeric types, derived `m2_yoy`/`m2_pulse`).
