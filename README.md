# MacroEconomy DataAnalyzer

A reproducible TypeScript/Node.js market-data workbench. It downloads official CFTC **Disaggregated COT** archives for physical commodities and **Traders in Financial Futures (TFF)** archives for financial contracts (FX and CME Bitcoin), and additionally retains the original **Legacy COT** archive alongside them, so every asset page can show both classifications. It keeps a rolling five-year window and exports one active Excel workbook/JSON payload plus one `_legacy` pair per category for the bundled React frontend. It also carries independent Stock pipelines: a daily dividend thermometer, a monthly HSI / Hong Kong M2 join, an on-demand A-share daily collector, and a Value–Volume momentum engine.

This repository is a file-based data layer plus a static chart frontend: no database and no hosted API. The A-share page uses a tiny local dev-only HTTP shim (`frontend/scripts/equity-server.mjs`) to call public market-data endpoints on demand; every other payload is a static file.

**Stage status:** Commodity and Forex are complete end to end (CFTC positioning + weekly price + frontend charts). `Stock` now contains a daily **China Dividend Heat Index (中国红利热度)** page, a monthly **HSI / Hong Kong M2 pulse** dataset, an on-demand **A股日线** page with a persisted floating watchlist and a **Value–Volume momentum** chart below the daily price panel (browser reuses the Node engine), and a weekly **热搜关注度** page that scores investor concepts across public hot-search boards as an observation-only retail-attention signal. Only the US equity pipeline is still pending; `Crypto` remains a placeholder. See [Current status and next steps](#current-status-and-next-steps).

## Data coverage

| Category | Assets | CFTC report |
| --- | --- | --- |
| Commodity | gold, silver, copper, WTI crude | **Disaggregated COT** (Producer/Merchant, Swap Dealers, Managed Money, Other Reportables) |
| Forex | USD, EUR, GBP, JPY, NZD, AUD, CAD | **TFF** (Dealer/Intermediary, Asset Manager/Institutional, Leveraged Funds, Other Reportables) |
| Stock | **中国红利热度 / China Dividend Heat Index (000922)** · **HSI / HK M2 pulse** (monthly) · **A股日线** (on-demand, with VV chart) · **热搜关注度** (weekly) · US pending | reconstructed signal + HKMA money supply + A-share OHLCV + price-derived push efficiency + public hot-search attention, not CFTC |
| Crypto | CME Bitcoin futures (`BITCOIN`, `MICRO BITCOIN`) | **TFF** (same four financial trader categories), plus auxiliary exchange snapshots |

- **Why both report families**: Legacy puts Swap Dealers inside "Commercial", so a "commercial short" reading mixes physical hedgers with banks hedging OTC swaps / index exposure. Disaggregated and TFF are therefore the **default active** series, while Legacy COT is **retained as an additional, clearly labelled legacy view** in a separate chart below the active one (distinct `*_legacy` files) — nothing from the original dataset was dropped. In Disaggregated, gross `Commercial Long/Short = Producer/Merchant + Swap Dealers + Swap spreading` and `Non-commercial = Managed Money + Other Reportables` hold exactly (verified to 0 contracts against the Legacy archive across all 1,064 commodity weekly rows). TFF is a reclassification by firm type, not an exact sum of the Legacy buckets — do not splice Legacy and TFF series as if they were identical.
- **Sources**: official CFTC annual futures-only archives at `https://www.cftc.gov/files/dea/history/` — `fut_disagg_txt<year>.zip` (191 columns) for Commodity, `fut_fin_txt<year>.zip` (87 columns) for Forex / Crypto, and `deacot<year>.zip` (129 columns) for the retained Legacy view across all three categories.
- **Xiaohongshu keyword heat**: a separate weekly Stock observation uses DataXAPI (key-gated); see [Xiaohongshu keyword heat](#xiaohongshu-keyword-heat-weekly-dataxapi) below.
- **Frequency**: weekly (CFTC publishes Friday 15:30 ET; report dates are normally Tuesdays, though recent 2026 reports include Monday/Wednesday dates).
- **Window**: five rolling years (266 weekly observations per asset, 2021-11-28 onward as of this build). Six archives per family are scanned — the current year plus the previous five — so the cutoff never starves the earliest year.
- **Contract renames**: CFTC renamed copper, GBP futures, NZD futures and the USD index in February 2022. Historical aliases are mapped in `config.ts` per report family so the earlier weeks are not lost.
- **Fields**: all original source columns are preserved verbatim — 191 for Disaggregated, 87 for TFF, 129 for Legacy — each with two organising keys (`asset`, `date`) prepended (193 / 89 / 131 columns total). The active and legacy files are separate; the frontend merges them by `asset` + `date` under disjoint column names so the two charts stay on the same report dates without mixing their series. Note the CFTC double underscore in `Swap__Positions_Short_All` / `Swap__Positions_Spread_All`; date column is `Report_Date_as_YYYY-MM-DD` and contract column is `Market_and_Exchange_Names` in the active families (`As of Date in Form YYYY-MM-DD` / `Market and Exchange Names` in Legacy).

## Weekly price data

The lower chart panel uses a **separate** weekly OHLC pipeline. It never adds columns to the CFTC workbooks.

- **Assets**: the same 11 Commodity/Forex keys as the positioning data.
- **Source**: Eastmoney weekly K-line (`klt=102`) is primary; Sina daily bars are aggregated into weekly bars as a fallback. The USD index has no working Sina fallback and uses Eastmoney only.
- **Window**: five years ending on the latest **completed** Friday. A Friday bar is only included from the following Saturday onward, so an in-progress week never leaks into the output.
- **Fields**: `asset`, `date`, `open`, `high`, `low`, `close`. `date` is the week-ending Friday; holiday weeks whose last trading day was Thursday are normalised to the Friday key.
- **Files**: `output/Commodity/commodity_prices.xlsx` and `output/Forex/forex_prices.xlsx`, with matching `*_prices.json` payloads for the chart view. A-share daily bars are fetched on demand (see below); `Crypto` remains a placeholder.
- **Schedule**: intended to run every weekend together with the CFTC refresh.

## HSI / Hong Kong M2 pulse (monthly)

A separate **monthly, long-cycle** dataset under `Stock`, built to watch turning points in HSI against USD–HKD liquidity conditions. It is a raw-data join with two appended derived columns — not a CFTC page and not a reconstructed signal.

- **Sources**: HKMA money supply `supply-unadjusted-fc` (`segment=new` and `segment=old`, merged by `end_of_month`) for M1/M2/M3 by currency; Eastmoney monthly HSI K-line (`secid=100.HSI`, `klt=103`) for OHLC.
- **Window**: five rolling years of months (63 rows in the current build including a small margin), month keys descending. The store keeps an extra 15-month warm-up so the earliest exported rows still have their t-12 and t-15 bases; warm-up months are trimmed at export.
- **Columns**: raw HSI `open/high/low/close` and HKMA `m1_*`, `m2_*`, `m3_*` are kept verbatim (HK$ million); two derived columns are appended: `m2_yoy = (m2_hkd[t] / m2_hkd[t-12] - 1) x 100` and `m2_pulse = m2_yoy[t] - m2_yoy[t-3]` (one-quarter acceleration). Latest `m2_hkd` months may be null — HKMA publishes with a lag; these stay null, never imputed.
- **Files**: a single workbook `output/Stock/hk_m2.xlsx` (sheets `All` / `hsi` / `m2`) plus `output/Stock/hk_m2.json`. Local store `data/hk-m2-store.json`, raw responses cached under `data/raw/hk-m2/`.
- **Validation**: `node .workbuddy/skills/macro-data-analyzer/scripts/verify_hk_m2.js` checks sheets, month-descending order, numeric types, JSON/Excel consistency, and the derived-column identities.

## Value–Volume momentum (stock, stage 1 — legacy CLI export)

A point-in-time calculation engine for the "chip distribution + incomplete liquidity equilibrium" framework, ported from an early `ValueVolume_analyse.py` idea. It measures how much price movement a given amount of money can push, then classifies each session into a chip/liquidity state. It is **descriptive, not a trading signal**: there is no backtest, no return prediction, and no real chip-distribution data yet. Stage 2 (同花顺筹码分布: 获利比例 / 平均成本 / 90% 集中度) is deliberately not wired in. The engine runs in Node for Excel/JSON export only; the browser's 价量分析 chart uses the simplified `src/price-volume-regime.ts` engine documented below.

### Formulas and decision rules

| Layer | Field | Definition | Reading |
| --- | --- | --- | --- |
| L1 | `valuePct` | `(high - low) / close` | Realised intraday range per unit price — the range-based volatility proxy used by the original script. |
| L1 | `vvUnit` | `volume / valuePct / 10000` | Old口径: lots (万手) needed per unit of range. Kept only for reconciliation with the old workbook. |
| L1 | `pushEff` | `valuePct * 10000 / volume` | **Core**: range pushed per 10k lots. Higher = less money needed to move price = lighter float / stronger momentum. It is the inverse of `vvUnit`. |
| L1 | `closePos` | `(close - low) / (high - low)` | Daily-level proxy for intraday buy/sell skew. Close near 1 = buyers controlled the session; near 0 = sellers did. `0.5` for a zero-range bar. |
| L2 | `ampZ` | `(valuePct - mean60) / std60` | All statistics use **the 60 sessions before t only** (sample std, n-1). `|z| > 1` marks an abnormal bar, matching the original note about "收盘落在一倍标准差以内为常态日K". No full-sample statistic is ever used for a judgement. |
| L2 | `volRatio` | `volume / median60(volume)` | Displayed liquidity ratio. It is **not** used for state judgement. |
| L3 | `pushRank` / `liqRank` | percentile of today's value within the prior 60 values, `>=0.6` high / `<=0.4` low | Percentiles are computed on a single, consistent unit: `pushEff`, and either `turnoverRate` (when present) or raw `volume` (手). |
| L3 | `quadrant` | `push × liquidity` | `volume_driven_move` (strong+active), `locked_float_push` (strong+quiet), `churning` (weak+active), `illiquid_stall` (weak+quiet), `transition`, `insufficient`. `direction` (`up`/`down`/`flat`) is a separate field: a strong-push down day is still `volume_driven_move`, never mislabelled as a rally. |
| L4 | `momentumScore` | weighted 0–100 | `push 40% + closePos 30% + 5d-return percentile 20% + direction-confirmed amplitude 10%`. Missing inputs score `0.5` (neutral). The amplitude term is `0.5 + clamp(ampZ × (2×closePos−1), −1, 1) × 0.5`, so a high-range **down** day scores low instead of being mistaken for a breakout. `signal`: `>=70` strong (requires push ≠ weak), `>=55` watch, `>=40` neutral, else weak. |

Defaults: `--window=60 --min-periods=20 --z=1 --ret-window=5`; weights are configurable in `src/vv-momentum.ts` and printed into the workbook's `legend` sheet.

**Source note:** the A-share daily collector (`src/equity-daily.ts`) now exposes `turnoverRate`, so `liqBasis` is `turnover_rate` for its caches; older caches without that field still fall back to `volume` (手). `volRatio` remains in the output for eyeballing but is intentionally excluded from percentile ranking — ranking a ratio that is already relative to history makes the state drift. All windows degrade gracefully via `minPeriods`.

### Run

```bash
npm run vv:demo                              # deterministic synthetic bars, no network
npm run vv -- 600519                         # use cached/fetched A-share daily bars
npm run vv -- 000001 --fqt=0 --refresh        # unadjusted, force network refresh
npm run vv -- --file=data/raw/equity-daily/600519-fqt1.json --recent=20
npm run vv -- 301071 --window=120 --z=1.5
```

### Output

- `output/Stock/vv_momentum.xlsx` — sheets `All` (all rows, newest first), `signals` (non-transition states), `baseline` (full-sample describe for reference only), `legend` (quadrant meanings, weights, thresholds).
- `output/Stock/vv_momentum.json` — static payload `{ title, updatedAt, source, params, columns, rows, baseline, stateCounts, signalCounts, legend }`. Rows are date-descending; every derived value is computed in Node. The browser chart does **not** read this file — `frontend/src/components/ValueVolumeChart.tsx` now uses `src/price-volume-regime.ts` on the queried daily bars instead.

## A股日线 (Stock, on-demand)

A lightweight daily OHLCV collector for individual A-shares. Unlike the pipelines above it is **query-driven**: no workbook is written, nothing is added to `npm run all`, and it powers `#/Stock/cn_equity_daily` through a local dev-only shim.

- **Input**: a 6-digit A-share code only. The Eastmoney secid is derived locally (`1.<code>` for Shanghai 60/68/9, `0.<code>` for Shenzhen / Beijing); there is **no symbol-search API**. The stock name is read from the K-line response itself, so nothing else needs to resolve.
- **Daily bars**: a single source — Eastmoney `push2his.eastmoney.com/api/qt/stock/kline/get` (`klt=101`, `fqt=0|1|2`), about five years of history. The default is **前复权 (`--fqt=1`)**. Invalid codes return `data: null` and fail fast.
- **Fields**: exactly `date, open, high, low, close, volume, turnoverRate`. `volume` is in **手**; `turnoverRate` is a percentage (f61, e.g. `1.26` = 1.26%). There is no `amount` / `amplitude` column — the VV engine now uses the real `turnoverRate` for liquidity ranking (`liqBasis: 'turnover_rate'`) instead of falling back to raw volume.
- **Window/cache**: ~5 years; cached under `data/raw/equity-daily/<code>-fqt<n>.json` (gitignored) and reused for 10 minutes unless `--refresh` is passed. Cache reads validate the schema (a `turnoverRate` field must be present), so files written by the old amount/amplitude format expire automatically.
- **Payload**: `{ code, name, adjust, fqt, volumeUnit: '手', updatedAt, fetchedMs, source, rows }`, rows date-ascending.
- **Fetch hardening**: Node `fetch` first with curl fallback; both paths reject non-JSON bodies before parsing, so a proxy error page can no longer surface as an "is not JSON" error.

```bash
npm run equity -- 600519                      # 前复权，优先读缓存
npm run equity -- 000001 --fqt=0 --refresh     # 不复权，强制联网
npm run equity:app                             # 直接启动前端 dev server
```

`0` = 不复权, `1` = 前复权, `2` = 后复权.

The frontend shim exposes `/api/equity/daily?code=<6-digit>&fqt=...`; it is **local-development only**. Production pages should pre-generate static payloads instead. The chart header's **加入收藏** button stores the latest completed bar into the watchlist (`localStorage`, `ficc-watchlist-v1`, schema v2); the floating panel groups are snapshot-based and deliberately exclude real-time change, change % and YTD.

### 价量分析图表（vv% 与换手率）

`frontend/src/components/ValueVolumeChart.tsx` renders only two indicators below the Daily Price panel, computed point-in-time by `src/price-volume-regime.ts` (`buildPriceVolumeRegime`) directly from the queried daily bars:

- `value% = (high − low) / close` — 当日事实波动率（小数，`high`/`low` 先与开收价取极值）。
- `vv% = round4Sig(volume / valuePct / 10000)` — 成交万手数 ÷ 事实波动率，四舍五入取四位有效数字。数值越小 = 越少成交即可推动同样波动 = 资金推动效率越高、利于收集筹码；数值越大 = 推动同样波动需要更多成交、利于散播筹码。与旧引擎的 `vvUnit` 同尺度，等于 `pushEff` 的倒数（取整前）。
- 灰色虚线为截至前一日、最长 750 个有效交易日的历史均值（point-in-time，无前视）；`vv%` 另可切换青色 30MA / 绿色 60MA 虚线（含当日滚动均值，`showMa` 持久化在 `ficc-equity-chart-v1`）。第二格为换手率及其历史均值。
- Daily Price 工具栏 Subcharts 行（ADX 右侧）的 **配对当前股票价量** 按钮打开 `frontend/src/components/PriceVolumePairModal.tsx`：股价 K 线（红涨绿跌）、成交量、vv%、换手率四窗格共享时间轴，与主图 `range` 同步。

## BTC weekly positioning observation (Crypto)

A separate weekly observation for CME Bitcoin futures, built on the CFTC **TFF (Traders in Financial Futures)** archive the main pipeline already downloads. It is deliberately **observation-only**: no trading signal, no backtest.

- **Contracts**: standard `BITCOIN - CHICAGO MERCANTILE EXCHANGE` (`btc`) and `MICRO BITCOIN - CHICAGO MERCANTILE EXCHANGE` (`btcmicro`). Both are present in the TFF archive; neither is in the main 11-asset `ASSETS` list, so this pipeline never touches the Commodity / Forex workbooks.
- **Why CFTC TFF**: official weekly positioning with top-4/8 trader concentration and firm-type long-short positions (`Dealer/Intermediary`, `Asset Manager/Institutional`, `Leveraged Funds`, `Other Reportables`), reachable from this environment. Legacy COT is additionally retained for BTC via `Crypto/crypto_legacy.json` so the BTC page can also display the original Commercial / Noncommercial series. Crypto exchange APIs (Binance / OKX) are blocked by the local proxy; they are captured only as an auxiliary snapshot when reachable.
- **Core fields**: open interest and its change, dealer / asset-manager / leveraged-fund / other-reportable / reportable / nonreportable long-short-spreading, trader count, and eight CFTC concentration columns (gross/net × top-4/top-8 × long/short). Derived ratios: `dealerLongShortRatio`, `assetMgrLongShortRatio`, `levMoneyLongShortRatio`, `reportableLongShortRatio`, and net-long as % of open interest (`dealerNetPctOi` / `assetMgrNetPctOi` / `levMoneyNetPctOi` / `reportableNetPctOi`). Net % of OI is used instead of week-over-week percentage change of a net position, which can cross zero.
- **Exchange auxiliary**: one best-effort snapshot per ISO week at `data/raw/btc-positioning/<yyyy-Www>.json`, from Gate.io `BTC_USDT` (`long_users / short_users / position_size / funding_rate`), Binance top-trader position ratio and OKX long/short ratio. Each source is attempted independently with a 6-second cap; a blocked source is stored `ok:false` with no guessed values and never fails the run. Snapshots attach to reports in the same ISO week or the most recent earlier week — never a future one.
- **Window / store**: rolling five years (`BTC_WINDOW_DAYS = WINDOW_DAYS`), keyed by `asset|date` in `data/btc-positioning-store.json`. Raw CFTC values are stored; ratios are derived at export.
- **Files**: `output/Crypto/btc_positioning.xlsx` (sheets `All` / `btc` / `btcmicro` / `exchange` / `legend`) and `output/Crypto/btc_positioning.json` (`{ title, updatedAt, windowDays, source, note, columns, assets, rows, snapshots, exchangeSources }`).
- **Validation**: `node .workbuddy/skills/macro-data-analyzer/scripts/verify_btc_positioning.js` checks sheets, date-descending order, numeric cell types, JSON/Excel consistency, ratio identities, concentration bounds and snapshot honesty.

```bash
npm run btc                 # cached archives + best-effort exchange snapshot, rebuild outputs
npm run btc -- --refresh    # force a fresh exchange snapshot (archives stay cached)
npm run btc:export          # rebuild from the local store only, no network
```

### BTC on-chain address distribution (weekly, free public source)

A separate observation answers "how many addresses hold 60% / 80% of all BTC". It uses a free public page (`bitcoin.rich/rich-list`) that publishes the balance-band distribution sourced from the public BitInfoCharts rich list — no API key, no live chain scan. One snapshot per ISO week is stored at `data/raw/btc-distribution/<yyyy-Www>.json`; a failed fetch reuses the last good snapshot so the export never loses data.

- **No invented numbers**: the "top N addresses hold X% of supply" figures are accumulated directly from the published bands from largest to smallest. No interpolation or power-law fitting. When a target is crossed inside a band, the reported address count is the band boundary (a conservative upper bound) and is marked `exact:false`.
- **Address-count time series (convergence/expansion)**: a second, real series from the Coin Metrics Community API (free, no key) supplies daily `AdrBalCnt` (funded addresses) and `SplyCur` (circulating supply), resampled to weekly (last observation per ISO week, 5-year window). It is cached at `data/raw/btc-address-trend.json`; a failed fetch reuses the cached raw response.
- **Grouped median (replaces the per-address average)**: no free source publishes an exact median-holding time series. Bitview's keyless daily address-balance bands (`data/raw/btc-balance-bands.json`) are used with the standard grouped-median formula `L + (N/2 - C_before)/f × (U - L)` — a published-count-derived **estimate** (uniform within band), never a fitted or invented value. The frontend "地址数演变" chart plots funded addresses and `medianBtc` over 1Y/3Y/5Y and reads direction: addresses down + median up = 收敛/收筹码; addresses up + median down = 扩张/派筹码. The rich-list snapshot above is **not rendered** in the UI because its source date is only quarterly; it remains in the workbook for reference.
- **Caveats in the output**: addresses are not people (an exchange cold wallet or ETF custodian represents many users); the source is a dated snapshot, not a live scan; descriptive observation only, not a trading signal.
- **Files**: `output/Crypto/btc_distribution.xlsx` (sheets `bands` / `cumulative` / `thresholds` / `history` / `address_trend` / `legend`) and `output/Crypto/btc_distribution.json` (`{ title, updatedAt, source, sourceUrl, note, latest, cumulative, thresholds, snapshots, addressTrend, addressTrendSource, addressTrendCached }`).
- **Validation**: `node .workbuddy/skills/macro-data-analyzer/scripts/verify_btc_distribution.js` checks provenance, band totals against the published funded-address count, cumulative monotonicity, threshold traceability to published bands, median/band fields and strictly increasing dates, and workbook sheets.

```bash
npm run btc:distribution             # fetch this week's published snapshot, rebuild outputs
npm run btc:distribution -- --refresh # force a fresh fetch this week
npm run btc:distribution:export       # rebuild from stored snapshots only, no network
```

## Xiaohongshu keyword heat (weekly, DataXAPI)

A separate weekly Stock observation that tracks how much a specific investment keyword (黄金 / 白银 / BTC / 半导体 / 英伟达) is being discussed on Xiaohongshu. Descriptive only — not a trading signal, not comparable across keywords, not part of `npm run all` or the Saturday automation.

- **Source**: DataXAPI, two calls per keyword, no pagination. `xiaohongshu.notes.search` (one fixed-sort first page, $0.02) supplies per-note likes / saves / comments and the sponsored flag; `xiaohongshu.pgy.keywords.history` ($0.04) supplies the platform's daily related-content count so 发文 is a real, time-varying figure rather than the fixed page-one note count. About $0.30/week for 5 keywords.
- **Formula**: `X = ln(发文+1)×0.4 + ln(赞+1)×0.2 + ln(藏+1)×0.2 + ln(评+1)×0.2`, `index = round(X²×10)` (中科网联, unchanged).
- **Fixed sample**: `sort=latest`, 30-day window, promoted notes dropped, cards deduped by note id. The payload note records the caveat that PGY `notes` is related-content count (one note may be counted on several days), not newly published posts. One self-contained series per keyword; no cross-keyword ranking.
- **Key**: set `DATAXAPI_API_KEY` in the environment or in a local gitignored `.env` file (the collector reads `.env` automatically when the variable is unset). Never commit it. Without a key the CLI skips the fetch and rebuilds from stored snapshots only. See `docs/xhs-heat-data-source.md` for the full data-source, trial/billing and statistical framework.
- **Files**: snapshots `data/raw/xhs-heat/<yyyy-Www>.json` (gitignored), output `output/Stock/xhs_heat.json`, synced to `public/data/xhs_heat.json` by `npm run sync`. No Excel workbook. Frontend page `#/Stock/xhs_heat` (`frontend/src/pages/XhsHeatPage.tsx`) renders the weekly index trend, weighted ln-component breakdown and latest-week detail table.

```bash
npm run xhs-heat                       # fetch + rebuild (needs the key)
npm run xhs-heat:export                # offline rebuild from snapshots
node .workbuddy/skills/macro-data-analyzer/scripts/verify_xhs_heat.js
```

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
| `npm run prices` | Fetch weekly OHLC and export the separate price workbooks |
| `npm run prices:export` | Rebuild price workbooks from the local price store |
| `npm run dividend` | Fetch dividend thermometer inputs, back-fill yield history, export `output/Stock/dividend_temperature.xlsx` and `output/Stock/dividend.json` |
| `npm run dividend:export` | Rebuild the dividend workbook and browser payload from the local store without network access |
| `npm run dividend:backtest` | Validate the reconstructed temperature signal; writes `output/Stock/dividend_backtest_report.txt` |
| `npm run hk-m2` | Fetch HKMA money supply + Eastmoney HSI monthly bars, join and export `output/Stock/hk_m2.xlsx` / `hk_m2.json` |
| `npm run hk-m2:export` | Rebuild the HSI/HK M2 workbook from the local store without network access |
| `npm run hot-search` | Capture this week's Weibo/Douyin/Xiaohongshu hot-search snapshot, score investor concepts, export `output/Stock/hot_search.json` |
| `npm run hot-search:export` | Rebuild the hot-search payload from stored weekly snapshots without network access |
| `npm run equity -- <code-or-name>` | Fetch one A-share daily OHLCV series (default 前复权); cached for 10 minutes, `--refresh` forces network |
| `npm run equity:app` | Start the frontend dev server directly from the repo root |
| `npm run all` | Run the CFTC, weekly price, dividend, HSI/HK M2, BTC positioning, and BTC on-chain distribution updates in sequence (A-share daily and hot-search are on-demand and not included) |
| `npm run vv` / `npm run vv:demo` | Run the Value–Volume momentum engine on one A-share (or offline synthetic bars); see the dedicated section above |
| `npm run btc` | Fetch BTC CME positioning from the CFTC archives plus an auxiliary exchange snapshot, export `output/Crypto/btc_positioning.xlsx` / `.json` |
| `npm run btc:export` | Rebuild the BTC positioning workbook and payload from the local store without network access |
| `npm run btc:distribution` | Fetch the free public BTC address-distribution snapshot plus Coin Metrics / Bitview address series, derive top-N-vs-supply figures and grouped median, export `output/Crypto/btc_distribution.xlsx` / `.json` |
| `npm run btc:distribution:export` | Rebuild the BTC distribution workbook and payload from stored snapshots without network access |
| `npm run xhs-heat` | Fetch each keyword's first-page notes + 30-day publish counts via DataXAPI (needs `DATAXAPI_API_KEY`), rebuild `output/Stock/xhs_heat.json` |
| `npm run xhs-heat:export` | Rebuild the Xiaohongshu heat payload from stored snapshots without network access or a key |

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
├── index.ts              # CFTC pipeline entry point
├── prices.ts             # weekly OHLC pipeline entry point
├── hk-m2.ts              # HSI / HK M2 monthly pipeline entry point
├── equity-daily.ts       # A-share daily OHLCV CLI entry point
├── vv-momentum.ts        # Value–Volume momentum CLI entry point
├── config.ts             # contract mapping, price symbols, categories, paths
├── src/
│   ├── types.ts          # shared types (also importable from a React app)
│   ├── csv.ts            # RFC 4180 parser for CFTC .txt files
│   ├── fetch.ts          # CFTC download with ZIP validation and cache fallback
│   ├── parse.ts          # contract filtering and date-window selection
│   ├── store.ts          # CFTC incremental merge keyed by asset + report date
│   ├── export.ts         # CFTC workbook and JSON generation
│   ├── price-fetch.ts    # Eastmoney/Sina weekly OHLC retrieval
│   ├── price-time.ts     # week-ending Friday helpers
│   ├── price-store.ts    # OHLC merge and five-year pruning
│   ├── price-export.ts   # separate price workbook and JSON generation
│   ├── hk-m2-fetch.ts    # HKMA money supply + Eastmoney HSI monthly bars
│   ├── hk-m2-store.ts    # monthly join, warm-up, m2_yoy / m2_pulse derivation
│   ├── hk-m2-export.ts   # hk_m2.xlsx / hk_m2.json generation
│   ├── equity-daily.ts   # A-share symbol lookup + multi-provider daily bars
│   ├── vv-momentum.ts    # point-in-time VV engine (metrics, states, score)
│   └── vv-momentum-export.ts # vv_momentum.xlsx / .json generation
├── .workbuddy/skills/    # companion WorkBuddy skill (see below)
├── frontend/             # React 18 + TypeScript + Vite + shadcn/ui chart view
│   ├── src/
│   │   ├── config.ts     # FICC asset tree and chart series
│   │   ├── api/
│   │   │   ├── payload.ts   # static JSON loader
│   │   │   └── equity.ts    # on-demand /api/equity/* client
│   │   ├── components/
│   │   │   ├── EquityDailyChart.tsx  # A-share chart + 加入收藏 button
│   │   │   ├── WatchlistWidget.tsx   # floating watchlist panel
│   │   │   ├── DividendChart.tsx / HkM2Chart.tsx / PriceChart.tsx / PositioningChart.tsx
│   │   │   ├── Sidebar.tsx
│   │   │   └── ui/          # shadcn/ui primitives
│   │   ├── lib/          # date helper, indicators, CFTC price-move pairing, cn()
│   │   ├── store/        # persisted zustand state: price-chart, equity-chart, watchlist
│   │   └── pages/        # per-asset + Stock signal pages
│   ├── components.json   # shadcn CLI config
│   └── scripts/
│       ├── sync-data.mjs     # copies output/*.json into public/data
│       └── equity-server.mjs # local dev API shim for /api/equity/*
├── data/                 # generated locally, ignored by git
└── output/               # generated locally, ignored by git
```

## Frontend

The chart view is a separate Vite app under `frontend/` (see **Stage 2** above to start it). It reads the collector's JSON payloads as static files after `sync-data.mjs` copies them into `frontend/public/data/`. The UI uses **shadcn/ui** primitives (New York style, slate base) with Tailwind CSS; components can be extended with `npx shadcn@latest add <component>` from `frontend/`.

Layout and behaviour:

- **Sidebar**: shadcn `Badge`/`Button`/`ScrollArea`/`Separator` composition. FICC root -> Commodity / Forex / Stock / Crypto -> asset links. Each category header collapses independently. FX links use trading codes (USD, EUR, GBP, JPY, NZD, AUD, CAD) with the CFTC contract name as a sublabel. Stock lists four dedicated pages (中国红利热度, HSI-HKD脉冲, A股日线, 热搜关注度); Crypto renders an empty state until a source is configured.
- **One page per asset** routed by hash URL (e.g. `#/Commodity/copper`), so the build deploys as plain static files with no rewrite rules.
- **Main chart + retained Legacy chart**: two separate shadcn `Card` ECharts line charts per asset page, so the two taxonomies never share one plot. The primary chart (`METRICS_BY_CATEGORY` in `frontend/src/config.ts`) offers the active family — Commodity (Disaggregated): Swap Dealers Short/Long/Total, Managed Money Short/Long/Total, Producer/Merchant Short/Long, Open Interest; Forex and Crypto (TFF): Dealer Short/Long/Total, Leveraged Funds Short/Long/Total, Asset Manager Short/Long, Open Interest — with default selection of the four long/short series. Directly below it, **CFTC Legacy COT (Retained)** offers six Commercial / Noncommercial series (`LEGACY_METRICS`, default Commercial Short/Long + Noncommercial Long/Short) in its own card with its own checkboxes, following the same **1Y / 3Y / 5Y** window (`ToggleGroup`, anchored on the latest report date). The "total" series are derived by summing long + short + spreading; ECharts auto-scales each chart's Y axis to its visible series.
- **Lower panel**: a second shadcn `Card` with a weekly-only **line or candlestick** chart on **Lightweight Charts v5**. One bar per completed Friday week, mutually exclusive **1Y / 3Y / 5Y** window, no K-line settings menu. Colours follow the international convention: **up green / down red**. It reads the independent `*_prices.json` payload; Stock / Crypto show a reserved state until a price source exists.
- **Subchart indicators**: the catalogue is fixed at **RSI, MACD, ATR, Stochastic, ADX, CFTC Move**. Each asset can enable **zero to three** of them; each selected indicator gets its own pane, computed from weekly bars and re-sliced to the active 1Y / 3Y / 5Y window. `src/store/price-chart.ts` is a **zustand** store persisted to `localStorage` (`ficc-price-chart-v1`, version 3): chart type, range, and `indicatorsByAsset` are saved per contract, so returning to an asset restores its subcharts without reconfiguration.
- **CFTC Move**: descriptive pairing only — no regression, no explained/residual decomposition. Each CFTC report date is mapped to the **preceding Friday's** weekly close (e.g. report `2026-12-01` pairs with the `2026-11-27` bar). The pane plots that week's close-to-close change as a bar (up green / down red) plus the weekly high-low range. Hovering reveals the original report date, week-over-week return, weekly range, and family-specific deltas: Managed Money vs Producer/Merchant + Swap Dealers for Commodity, Leveraged Funds vs Dealer for Forex, plus reportable long/short total deltas. Values are displayed as-is; no model is fitted.
- **Stock / HSI-HKD脉冲** (`#/Stock/hsi_hkd_pulse`, English: **HSI / HKD Liquidity Pulse**): a dedicated monthly long-cycle page reading `public/data/hk_m2.json`. A two-pane ECharts view plots HSI monthly close vs HK-dollar M2 year-on-year (dual axes) on top, and the M2 pulse (quarterly change of yoy, red acceleration / blue deceleration bars with a zero line) below; 1Y/3Y/5Y range toggle, shared tooltip. Both derived columns come from the collector, not recomputed in the browser. A methodology panel documents the formulas, USD-HKD liquidity framing, sources, and caveats.
- **Stock / 中国红利热度** (`#/Stock/cn_dividend_heat`, English: **China Dividend Heat Index / CDHI**): a dedicated daily page reading `public/data/dividend.json`. A three-pane ECharts view shows CSI Dividend 000922 close vs reconstructed temperature (dual axes, 0–100 ℃ with 20/80 thresholds), forward price return aligned to the buy date (**3M / 6M / 12M**, default **6M**), and 300ETF QVIX in its own pane. Three-factor weights (valuation / crowding / sentiment) are sliders with **默认 40/30/30** and **推荐 60/20/20** presets; the score is recomputed in the browser by `frontend/src/lib/dividend-signal.ts`, an exact port of the Node engine. The page also embeds the IC/NW-t validation table and the caveats.
- **Stock / A股日线** (`#/Stock/cn_equity_daily`): on-demand A-share daily OHLCV via `/api/equity/*`, with the same line/K-line, 1Y/3Y/5Y and up-to-three-subchart controls as the FICC price panel. The chart header's **加入收藏** button stores a daily-bar snapshot (`price` / volume / amount / date) into the default watchlist group. A bottom-right circular button expands into a z-index-top floating watchlist: create/rename/delete groups and move or remove rows inside the panel only; table columns are 名称·代码 / 最新收盘 / 成交量(手) / 成交额 / 日期 / 操作 — deliberately no real-time change, change % or YTD. Empty groups show **请新增数据**. State is persisted in `localStorage` under `ficc-watchlist-v1` (`src/store/watchlist.ts`).

| Command | Purpose |
| --- | --- |
| `npm run sync` | Copy `output/*/*.json` into `public/data` |
| `npm run dev` | Dev server (runs sync first) |
| `npm run typecheck` | TypeScript check only |
| `npm run build` | Typecheck + production build into `frontend/dist` |

ECharts is imported through `echarts/core` with only the line chart and required components registered. Vite emits separate chunks for the app shell, React vendor, Lightweight Charts and ECharts; the ECharts chunk is ~556 KB (190 KB gzip) and the build notice threshold is set to 600 KB accordingly.

## Output format

```
output/
  Commodity/
    commodity.xlsx         # CFTC: All, gold, silver, copper, wti (264 rows each)
    commodity.json
    commodity_prices.xlsx  # OHLC: All, gold, silver, copper, wti (262 rows each)
    commodity_prices.json
  Forex/
    forex.xlsx             # CFTC: All, usd, eurusd, gbpusd, usdjpy, nzdusd, audusd, usdcad
    forex.json
    forex_prices.xlsx      # OHLC: same asset sheets
    forex_prices.json
  Stock/
    dividend_temperature.xlsx  # daily dividend inputs, sheets All / dividend_yield / bond_yield / index_daily / qvix
    dividend.json              # browser payload for the CDHI page
    dividend_backtest_report.txt # signal validation report
    hk_m2.xlsx                 # HSI + HK M2 monthly, sheets All / hsi / m2
    hk_m2.json                 # monthly payload for the HSI-HKD脉冲 page
    vv_momentum.xlsx           # VV momentum, sheets All / signals / baseline / legend
    vv_momentum.json           # VV momentum payload for a future frontend page
    xhs_heat.json              # Xiaohongshu keyword-heat series (one series per keyword)
  Crypto/
    btc_positioning.xlsx    # BTC CME weekly: All, btc, btcmicro, exchange, legend
    btc_positioning.json    # browser-ready payload + weekly exchange snapshots
```

- Rows are grouped by asset and sorted by date **descending** (latest first).
- Plain numeric columns are converted from CFTC's text representation to real numbers so Excel can sort and calculate; values themselves are unchanged.
- Each `.json` file is a static `CategoryPayload` containing `category`, `updatedAt`, `sourceReport`, `columns`, `assets`, and `rows`. `sourceReport` identifies the CFTC report family behind the payload so paths are never silently compared across taxonomies; the merged browser payload additionally carries `legacySourceReport` when a `*_legacy.json` file was loaded. A React chart view can fetch it directly with no API layer.

## Companion Skill

A project-level WorkBuddy Skill lives in `.workbuddy/skills/macro-data-analyzer/`. It documents all data contracts (CFTC, weekly OHLC, dividend, HSI/HK M2, A-share daily, VV momentum, watchlist), the update workflows, and the pitfalls (CFTC 403 responses, duplicate weeks, holiday-shortened price weeks, cross-zero percentage changes, provider history caps, local proxy 502s). See `SKILL.md` and `references/data_contracts.md` in that directory.

## Current status and next steps

### Completed

- **Commodity** and **Forex**: 11 assets total (gold, silver, copper, WTI; USD, EUR, GBP, JPY, NZD, AUD, CAD), each with a five-year CFTC positioning workbook and a separate weekly OHLC workbook.
- **Frontend**: one page per asset; upper ECharts CFTC line chart and lower Lightweight Charts weekly line/K-line chart with 0–3 persisted subchart indicators.
- **Dividend thermometer inputs**: a separate weekend-updated pipeline fetches inputs (CSI Dividend D/P2 + PE, CSIndex PE-TTM for yield back-fill, ChinaBond 10Y yield, index and CSI 800 turnover from Eastmoney, and 300ETF QVIX) into `output/Stock/dividend_temperature.xlsx` and `output/Stock/dividend.json`. The reconstructed signal is validated in `src/dividend-signal.ts` / `dividend-backtest.ts` (`npm run dividend:backtest`, report at `output/Stock/dividend_backtest_report.txt`) and rendered under Stock in the frontend with adjustable weights. Run `npm run dividend`; re-export offline with `npm run dividend:export`.
- **HSI / HK M2 pulse**: a separate monthly collector joins HKMA M1/M2/M3 money supply with Eastmoney HSI monthly OHLC into one five-year workbook `output/Stock/hk_m2.xlsx` / `hk_m2.json`, with appended `m2_yoy` and `m2_pulse` derived columns. Store keeps a 15-month warm-up trimmed at export; validator `verify_hk_m2.js`. Run `npm run hk-m2`; re-export offline with `npm run hk-m2:export`. Rendered under Stock as **HSI-HKD脉冲** (monthly, 1Y/3Y/5Y).
- **Value–Volume momentum**: `src/vv-momentum.ts` implements the point-in-time range/volume efficiency engine (L1 metrics → L2 rolling baseline → L3 four quadrants → L4 score); `vv-momentum.ts` is the CLI, with a deterministic `--demo` mode. Outputs `output/Stock/vv_momentum.xlsx` / `.json`. `frontend/src/components/ValueVolumeChart.tsx` imports the same engine and renders push efficiency, rank bands, momentum score and quadrant state below the A股日线 chart. Real 同花顺 chip data is still a stage-2 contract, not wired in.
- **A股日线 + 自选股票池**: `src/equity-daily.ts` resolves A-share codes and fetches multi-provider daily OHLCV (volume normalised to 手, default 前复权) with a 10-minute local cache; `npm run equity` is the CLI and `frontend/scripts/equity-server.mjs` exposes it to the chart. `#/Stock/cn_equity_daily` adds a **加入收藏** button and a collapsible `z-[100]` watchlist persisted in `localStorage` (`ficc-watchlist-v1`), with groups managed only inside the panel and no real-time change/涨跌幅/YTD columns.
- **Frontend sync**: `sync-data.mjs` now also copies `output/Stock/hk_m2.json` into `frontend/public/data/hk_m2.json` alongside `dividend.json`, so both Stock pages read static payloads.
- **Hot-search attention (weekly)**: `src/hot-search.ts` + `src/hot-search-store.ts` capture the three public hot-search boards (Weibo / Douyin / Xiaohongshu) from the MIT-licensed `solarhell/hot-search-crawler` JSON on GitHub Pages. One snapshot per ISO week under `data/raw/hot-search/<yyyy-Www>.json` (re-running replaces that week); `src/hot-search-concepts.ts` holds the editable investor-concept dictionary (黄金/白银/英伟达/AI/芯片/机器人/加密/稀土/新能源车/原油/房地产/创新药). Rank-weighted concept scores, platform counts, match details and a 0–100 `feverIndex` are exported to `output/Stock/hot_search.json` and rendered at `#/Stock/hot_search`. A failed platform is stored as `ok:false` (Xiaohongshu often rate-limits); network failure falls back to stored snapshots. Observation only — it measures attention crowding, not a trade signal. Run `npm run hot-search`; offline rebuild with `npm run hot-search:export`.
- **Xiaohongshu keyword heat (weekly, key-gated)**: `src/xhs-heat-fetch.ts` + `src/xhs-heat-store.ts` + `xhs-heat.ts` fetch two DataXAPI calls per keyword (fixed-sort first-page note cards + 30-day PGY related-content counts) and write `output/Stock/xhs_heat.json` with one index series per keyword. The original 中科网联 formula is unchanged; the fixed sample and 30-day window prevent the three known biases. Key from `DATAXAPI_API_KEY`; without it the CLI only rebuilds from snapshots. `verify_xhs_heat.js` checks provenance, snapshot honesty, index identity and constant window/sort. Not in `npm run all` or Saturday automation until a key is configured.
- **Automation**: Saturday 09:00 refresh runs CFTC → prices → dividend → HSI/HK M2 → hot-search → JSON sync → all validators plus the hot-search payload check.
- All current work is committed and pushed to `origin/main`; local and remote are in sync.

### Next milestone: US equity data (CN A-share daily is live)

The dividend heat page is a reconstructed signal under `Stock`. The CN A-share daily pipeline (`npm run equity`, page `#/Stock/cn_equity_daily`) is now live with a floating watchlist; the US equity/index pipeline is still to be built. The remaining sub-market is:

| Sub-market | Scope | Data source (to be confirmed) |
| --- | --- | --- |
| US | US equities and/or indices | US daily/weekly K-line source; must be validated before coding |

When the US source is chosen, decide and record:

1. Whether US equities use CFTC positioning at all (individual equities do not appear in TFF; index futures do, under different contract names) or stay **price-only**, matching the CN collector and the weekly OHLC pipeline.
2. The exact US symbol mapping, plus the provider and endpoint that actually works from this environment. CN daily bars come from a single Eastmoney K-line endpoint keyed by a locally derived secid (`src/equity-daily.ts`).
3. How US maps into the existing category model — either `Stock` with a `market` key (`CN` / `US`), or a separate category. Keep all paths, folder names and sheet names ASCII.
4. Whether US reuses `src/equity-daily.ts` with a market dimension, or gets its own collector. Prefer reuse if the row shape stays `date / open / high / low / close / volume / amount`.
5. Add a validator equivalent to the CN flow (five-year window, date-descending order, numeric types, JSON/Excel consistency). The current CN bars are cache/API-driven and have no workbook validator yet.

Update `config.ts`, `frontend/src/config.ts`, `.workbuddy/skills/macro-data-analyzer/references/data_contracts.md`, and this README whenever the US source is chosen. Do not commit placeholder Stock data.

## Notes

- CFTC's server intermittently blocks automated downloads. The collector validates the ZIP magic bytes and an internal `.txt` entry, writes to a temporary file, and only replaces the cached archive after validation. A failed refresh keeps the previous valid copy.
- The store is keyed by `asset|date`; new rows overwrite old ones because CFTC revises past reports.
- `Stock` holds the dividend heat view, the HSI/HK M2 monthly dataset, the on-demand A股日线 view, the VV calculation layer and the weekly hot-search attention view; `Crypto` now holds the weekly BTC CME positioning observation and the US equity pipeline is still a placeholder. A-share daily bars live only in the gitignored `data/raw/equity-daily/` cache, not in `output/`. Hot-search fever is a retail-attention observation, not a price-direction forecast.
- BTC positioning is descriptive: CFTC CME futures are the official weekly core, exchange snapshots are best-effort auxiliaries whose failed sources stay `ok:false` with no imputed values. Ratios use long/short levels and net % of open interest (never a percentage change of a net position that can cross zero).
- HK M2 is a descriptive long-cycle join, not a trading signal: `m2_yoy` is the 12-month change of HK-dollar M2 and `m2_pulse` its 3-month acceleration. The latest HKMA months are intentionally null because money-supply data publishes with a lag; do not back-fill them.
- Calendar alignment: CFTC report dates are Tuesdays; weekly price bars end on Friday. The **CFTC Move** subchart pairs a Tuesday report with the **preceding** Friday bar (for example report `2026-12-01` with the `2026-11-27` price week), because that is the price move the snapshot can have responded to. It is descriptive only — no regression or residual model is fitted. The tooltip shows the report date, week-over-week return, weekly range, and the raw CFTC deltas.

## License

MIT — see [LICENSE](LICENSE).
