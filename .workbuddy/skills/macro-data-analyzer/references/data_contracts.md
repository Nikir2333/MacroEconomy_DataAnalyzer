# Data Contracts

## Source reports (active + retained Legacy)

The active pipeline uses two disjoint CFTC futures-only report families, and additionally retains the original **Legacy COT** family across all three categories so every asset page can show both classifications. Legacy lumps Swap Dealers into "Commercial", so a "commercial short" mixes physical hedgers with banks hedging OTC swaps; it is therefore labelled as a legacy view (`*_legacy`, its own separate chart below the active one) and never mixed with the active series on one plot.

| Family | Category | Annual archive | Columns (incl. asset + date) | Trader classes |
| --- | --- | --- | --- | --- |
| Disaggregated COT | Commodity | `fut_disagg_txt<YYYY>.zip` | 193 (191 + 2) | `Prod_Merc`, `Swap`, `M_Money`, `Other_Rept` |
| TFF | Forex, Crypto | `fut_fin_txt<YYYY>.zip` | 89 (87 + 2) | `Dealer`, `Asset_Mgr`, `Lev_Money`, `Other_Rept` |
| Legacy COT (retained) | Commodity, Forex, Crypto | `deacot<YYYY>.zip` | 131 (129 + 2) | `Commercial`, `Noncommercial` |

- Base URL: `https://www.cftc.gov/files/dea/history/`
- One archive per year; the current-year archive grows weekly. Release time: Friday 15:30 US Eastern, normally referring to the prior Tuesday's close (some 2026 reports use Monday/Wednesday report dates).
- Inside each ZIP is a single comma-separated `.txt` file with a header row.
- Date column: `Report_Date_as_YYYY-MM-DD`; contract column: `Market_and_Exchange_Names` for the active families. Legacy uses `As of Date in Form YYYY-MM-DD` and `Market and Exchange Names`.
- Gross identity in Disaggregated: `Commercial Long/Short = Prod_Merc + Swap + Swap spreading` (spread counted on both sides and cancels in net), `Non-commercial = M_Money + Other_Rept` (exact to 0 contracts against the Legacy archive across all 1,064 commodity rows). TFF is a **reclassification by firm type**, not an exact sum of the Legacy buckets — never splice Legacy and TFF series as if comparable.

## Tracked contracts

Values below must match `Market_and_Exchange_Names` verbatim. `DISAGG_NAME_TO_ASSET` and `TFF_NAME_TO_ASSET` in `config.ts` keep the two families disjoint.

| Key | Category | Family | Exact contract name |
| --- | --- | --- | --- |
| gold | Commodity | Disaggregated | `GOLD - COMMODITY EXCHANGE INC.` |
| silver | Commodity | Disaggregated | `SILVER - COMMODITY EXCHANGE INC.` |
| copper | Commodity | Disaggregated | `COPPER- #1 - COMMODITY EXCHANGE INC.` |
| wti | Commodity | Disaggregated | `CRUDE OIL, LIGHT SWEET-WTI - ICE FUTURES EUROPE` |
| usd | Forex | TFF | `USD INDEX - ICE FUTURES U.S.` |
| eurusd | Forex | TFF | `EURO FX - CHICAGO MERCANTILE EXCHANGE` |
| gbpusd | Forex | TFF | `BRITISH POUND - CHICAGO MERCANTILE EXCHANGE` |
| usdjpy | Forex | TFF | `JAPANESE YEN - CHICAGO MERCANTILE EXCHANGE` |
| audusd | Forex | TFF | `AUSTRALIAN DOLLAR - CHICAGO MERCANTILE EXCHANGE` |
| nzdusd | Forex | TFF | `NZ DOLLAR - CHICAGO MERCANTILE EXCHANGE` |
| usdcad | Forex | TFF | `CANADIAN DOLLAR - CHICAGO MERCANTILE EXCHANGE` |
| btc | Crypto | TFF | `BITCOIN - CHICAGO MERCANTILE EXCHANGE` |
| btcmicro | Crypto | TFF | `MICRO BITCOIN - CHICAGO MERCANTILE EXCHANGE` |

Historical aliases (CFTC renamed four contracts in February 2022, effective 2022-02-08), mapped per family:

| Historical contract name | Family | Maps to asset |
| --- | --- | --- |
| `COPPER-GRADE #1 - COMMODITY EXCHANGE INC.` | Disaggregated | copper |
| `BRITISH POUND STERLING - CHICAGO MERCANTILE EXCHANGE` | TFF | gbpusd |
| `NEW ZEALAND DOLLAR - CHICAGO MERCANTILE EXCHANGE` | TFF | nzdusd |
| `U.S. DOLLAR INDEX - ICE FUTURES U.S.` | TFF | usd |

Without these aliases the 2021 archive and early 2022 weeks are silently skipped.

## Column groups

All source columns of each family are preserved verbatim. Commonly inspected groups:

- Disaggregated: `Open_Interest_All`, `Prod_Merc_Positions_Long_All` / `..._Short_All`, `Swap_Positions_Long_All` / `Swap__Positions_Short_All` / `Swap__Positions_Spread_All` (**double underscore** on the latter two), `M_Money_Positions_Long/Short/Spread_All`, `Other_Rept_Positions_Long/Short/Spread_All`.
- TFF: `Open_Interest_All`, `Dealer_Positions_Long/Short/Spread_All`, `Asset_Mgr_Positions_Long/Short/Spread_All`, `Lev_Money_Positions_Long/Short/Spread_All`, `Other_Rept_Positions_Long/Short/Spread_All`.
- Both: `Tot_Rept_Positions_Long/Short_All`, `NonRept_Positions_Long/Short_All`, `Change_in_*`, `Pct_of_OI_*`, `Traders_*`, `Conc_Gross_LE_4/8_TDR_*`, `Conc_Net_LE_4/8_TDR_*`.
- Legacy (retained): `Open Interest (All)`, `Commercial Positions-Long/Short (All)`, `Noncommercial Positions-Long/Short/Spreading (All)`, `Total Reportable Positions-Long/Short (All)`, `Nonreportable Positions-Long/Short (All)`, plus `Concentration-*` and `Traders-*`.

The exporter prepends two organising columns: `asset` and `date`. Total column count is 193 (Commodity active), 89 (Forex active) or 131 (Legacy across Commodity/Forex/Crypto). Active and Legacy outputs are separate files; the frontend merges them by `asset` + `date` under disjoint column names.

## Output layout

```
output/<Category>/<category>.xlsx              # active family (Disaggregated / TFF)
output/<Category>/<category>.json
output/<Category>/<category>_legacy.xlsx       # retained Legacy COT (same schema for all categories)
output/<Category>/<category>_legacy.json
```

`_legacy` files are emitted for Commodity, Forex and Crypto. The persistent stores are `data/positions-store.json` (active) and `data/legacy-positions-store.json` (retained), managed by `src/store.ts` and `src/legacy.ts` respectively.

Workbook sheets:

- `All` — every asset in the category.
- One sheet per asset, named by `AssetMeta.sheetName`.

Rows are grouped by asset and sorted by date descending. Numeric-looking strings are emitted as numbers.

## Weekly OHLC contract

Price data is a **separate** pipeline with its own workbooks and store. It does not change the active CFTC schemas (193 / 89 columns) or the retained Legacy schema (131 columns).

- Primary source: `https://push2his.eastmoney.com/api/qt/stock/kline/get` with `klt=102` (weekly), `fqt=0`.
- Fallback source: Sina daily K-lines, aggregated into weekly bars:
  - futures: `https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20t=/GlobalFuturesService.getGlobalFuturesDailyKLine?symbol=<SYMBOL>`
  - forex: `http://vip.stock.finance.sina.com.cn/forex/api/jsonp.php/var%20_=/NewForexService.getDayKLine?symbol=<SYMBOL>`
  - Sina forex row order is `date,open,low,high,close`; futures rows are JSON objects with explicit names.
- USD index has no working Sina fallback; it uses Eastmoney secid `100.UDI` only.

| Key | Eastmoney secid | Sina fallback |
| --- | --- | --- |
| gold | `101.GC00Y` | `GC` (futures) |
| silver | `101.SI00Y` | `SI` (futures) |
| copper | `101.HG00Y` | `HG` (futures) |
| wti | `102.CL00Y` | `CL` (futures) |
| usd | `100.UDI` | none |
| eurusd | `119.EURUSD` | `eurusd` (forex) |
| gbpusd | `119.GBPUSD` | `gbpusd` (forex) |
| usdjpy | `119.USDJPY` | `usdjpy` (forex) |
| audusd | `119.AUDUSD` | `audusd` (forex) |
| nzdusd | `119.NZDUSD` | `nzdusd` (forex) |
| usdcad | `119.USDCAD` | `usdcad` (forex) |

Eastmoney weekly fields are `date, open, close, high, low, ...`. Output columns are `asset, date, open, high, low, close`, all numbers except the two keys. `date` is the week-ending Friday; holiday weeks with a Thursday last-trading-day are normalised to Friday. A bar is included only when its week is complete (from Saturday onward) and within `PRICE_WINDOW_DAYS = 5 * 365 + 7`. Workbooks are `output/<Category>/<category>_prices.xlsx` with matching `*_prices.json`; the local store is `data/price-store.json`.

## JSON payload schema

```ts
interface CategoryPayload {
  category: 'Commodity' | 'Forex' | 'Stock' | 'Crypto';
  updatedAt: string;                 // ISO 8601 timestamp
  sourceReport?: string;             // CFTC report family behind this payload
  legacySourceReport?: string;       // set in browser when *_legacy.json is merged in
  columns: string[];                 // active columns, plus retained Legacy columns after merge
  assets: string[];
  rows: Array<{
    asset: string;
    date: string;                    // yyyy-mm-dd
    values: Record<string, string | number>;
  }>;
}
```

Fetch it directly from the served `output/` directory (or its `public/data/` copy). No API or database is involved for these static datasets. The **only** runtime API is the local dev shim behind `#/Stock/cn_equity_daily`, documented below.

## Storage and window

- Local store: `data/positions-store.json`, keyed by `asset|date`.
- Rolling window: `WINDOW_DAYS = 5 * 365 + 30`, roughly 264 weekly rows per asset. Six annual archives (current year plus previous five) are scanned.
- Generated data and archives are gitignored; they are reproducible via `npm run update`.

## Stock and Crypto (current)

`Stock` is **price/signal-only**; individual equities do not appear in TFF. It currently carries three independent datasets plus one on-demand collector:

1. Dividend thermometer inputs and the reconstructed CDHI signal (below).
2. HSI / Hong Kong M2 monthly long-cycle join (below).
3. A-share daily OHLCV, query-driven and API-served (below).
4. Price–volume regime (`vv%` + `换手率`), a point-in-time derivation from A-share daily bars rendered below the A股日线 panel (below), plus the legacy Value–Volume momentum CLI export engine (below).

The **US equity** sub-market is the remaining milestone. No US source, symbol map or collector exists yet; do not assume the CFTC schema applies. Decide the category model (`Stock` with a `market` key vs. a separate category) and validate a working endpoint before touching `config.ts`. `Crypto` remains an empty placeholder.

## Dividend thermometer inputs (separate, weekend-updated pipeline)

A fourth, independent collector stores the raw inputs for a dividend temperature signal. It does **not** touch the CFTC 131-column schema or the weekly OHLC workbooks. Its JSON payload is consumed by the `Stock / 中国红利热度` frontend page; the score is recomputed there from user-adjusted weights.

- Tracked index: CSI Dividend `000922`; crowding denominator: CSI 800 `000906`. Keep both configurable in `config.ts`.
- Entry point: `npm run dividend` (fetch + merge + export), `npm run dividend:export` (rebuild workbook from the local store, offline).
- Local store: `data/dividend-store.json`, keyed by `${indexCode}|${date}`, one observation per trading day.
- Rolling window: `DIVIDEND_WINDOW_DAYS = 5 * 365 + 7`. Rows older than the cutoff are pruned on each fetch.
- Output folder: `output/Stock/` — dividend is a Stock-category dataset; do not write these files to the output root. `DIVIDEND_OUTPUT_DIR` in `config.ts` is the single source of truth.
- Workbook: `output/Stock/dividend_temperature.xlsx`, sheets `All`, `dividend_yield`, `bond_yield`, `index_daily`, `qvix`. All sheets share the same 13 columns, date descending, frozen header, ASCII-only names.
- Validation report: `output/Stock/dividend_backtest_report.txt` (`npm run dividend:backtest`).
- Browser payload: `output/Stock/dividend.json`, copied by `npm run sync` to `frontend/public/data/dividend.json`. Shape: `{ category: 'Stock', updatedAt, indexCode, benchmarkCode, columns, rows }`, rows are date-ascending and use the same 13 fields as the workbook. It contains **raw inputs only** — no frozen temperature — because the frontend recomputes the score from the current weights.
- Frontend engine: `frontend/src/lib/dividend-signal.ts` is an exact port of `src/dividend-signal.ts`; a weight change in the UI must produce the same number as the backtest report. Verified by direct row-by-row comparison (1253 rows, zero differences).

Columns: `date, index_code, dividend_yield2, dividend_yield1, pe2, pe_ttm, estimated_yield, bond_yield_10y, close, amount, benchmark_amount, benchmark_close, qvix`. `pe_ttm` (CSIndex perf `peg`) and `estimated_yield` (payout / PE-TTM) are separate from the official `pe2` / `dividend_yield2` and must never overwrite them. Empty cells mean that source did not publish a value for that day; they are left null, never imputed.

Sources and the exact fields used:

| Input | Source | Field / method |
| --- | --- | --- |
| Dividend yield + PE | CSIndex legacy `.xls` at `oss-ch.csindex.com.cn/.../indicator/{code}indicator.xls` | `股息率2（计算用股本）D/P2` and `市盈率2 P/E2` — the correct fields for dividend-weighted indices. The sheet only publishes the most recent ~20 trading days, so the store **accumulates across weekly runs**; do not expect full history on day one. |
| 10Y bond yield | ChinaBond `https://yield.chinabond.com.cn/cbweb-pbc-web/pbc/historyQuery` | HTML table, `中债国债收益率曲线` row, 10-year column (7th number after the date). One request per calendar year because the endpoint rejects spans ≥ 1 year. |
| Index close / turnover | Eastmoney daily K-line `klt=101`, `fqt=0`, secid `1.000922` | kline fields: `date, open, close, high, low, volume, amount, amplitude`. `amount` is the crowding numerator. |
| Benchmark close / turnover | Same endpoint, secid `1.000906` | Mapped to `benchmark_amount` / `benchmark_close`; the denominator for the 20-day turnover-share ratio. |
| Implied volatility | Option forum `http://1.optbbs.com/d/csv/d/k.csv` | 300ETF QVIX block columns 9–12, close is column 12. GBK source but the used fields are ASCII. Values may lag by a few days; `#VALUE!` / blank placeholders are skipped, not stored. |

Fetcher behavior: Node `fetch` first, `curl` fallback, then the last validated raw copy in `data/raw/dividend/` if both fail. A failed source keeps previously stored rows and is reported at the end of the run; it never deletes cached data. Raw downloads are gitignored.

Known limits: the official dividend-yield history is short (~20 days), so a back-filled series is stored alongside it; QVIX does not cover the full window; the pipeline stores raw inputs, not the temperature itself.

### Back-filled dividend yield

`estimated_yield` is derived from the stable payout ratio observed in the official snapshot: payout = D/P2 x P/E2, whose median was ~0.465 over the first 20 days (range 0.463-0.466). For every day with a PE-TTM from the CSIndex perf endpoint, `estimated_yield = payout / pe_ttm x 100`. This assumes a constant payout ratio and is an **estimate**, not an official value. Always prefer `dividend_yield2` when present.

### Reconstructed temperature signal (validation + frontend rendering)

`src/dividend-signal.ts` and `dividend-backtest.ts` implement a **reconstruction**, not the official algorithm. Weights are a starting hypothesis (valuation 0.4 / crowding 0.3 / sentiment 0.3), not published values. All sub-scores are bounded [0,100], higher = hotter, and computed point-in-time with no look-ahead. Validation is run with `npm run dividend:backtest` and reported in `output/Stock/dividend_backtest_report.txt`. Key findings as of 2026-12-11: the 6-month horizon is the only one where composite IC is marginally significant after Newey-West adjustment (IC -0.225, t -2.02); 3M and 12M are not significant. QVIX alone shows a **contrarian** sign (higher fear -> higher forward return), so treating it as a "heat" factor is empirically questionable. Treat all results as descriptive: forward windows overlap heavily and price returns exclude dividends.

### Frontend display contract (Stock / 中国红利热度)

- Route: `#/Stock/cn_dividend_heat`; English name **China Dividend Heat Index (CDHI)**. Asset key stays ASCII.
- Main pane: CSI Dividend close on the left axis, temperature 0–100 ℃ on the right axis, dashed 20 / 80 threshold lines.
- Forward pane: `forward[i] = close[i+h] / close[i] - 1`, aligned to the **buy date** `i`; `h = 63 / 126 / 252` trading days for 3M / 6M / 12M. Default **6M** because it is the only marginally significant horizon (IC -0.225, NW-t -2.02). The last `h` rows have no forward value and must stay empty, not be back-filled.
- QVIX pane: 300ETF QVIX alone, never merged into the temperature line. High QVIX is empirically associated with higher forward returns (contrarian), so it is displayed separately and downweighted rather than treated as a clean heat proxy.
- Weight presets: **默认 40/30/30** (public three-factor framing) and **推荐 60/20/20** (valuation is the only factor with a consistent sign and the strongest 6M IC; crowding flips sign at 12M; sentiment has ~178 usable days and a questionable QVIX direction). Sliders are raw 0–100 integers and are normalized by their sum before weighting.
- Coverage: when QVIX or momentum is missing the sentiment leg drops out and the temperature is normalized over the remaining dimensions. The latest row has `coverage = 2`; this is expected, not a bug.

## CFTC Move subchart (frontend-only, descriptive)

This is a display-layer pairing, **not** a stored dataset and **not** a regression:

- `previousFriday(reportDate)` maps a CFTC Tuesday report to the Friday bar of the **previous** week (`2026-12-01` → `2026-11-27`).
- The four CFTC deltas are `current report values − previous report values` for noncommercial long/short and commercial long/short.
- Reportable long/short total deltas use `Total Reportable Positions-Long/Short (All)`; noncommercial total adds spreading; commercial total is long + short.
- Because deltas need two reports, the most recent price week has no paired CFTC report and shows no CFTC Move bar.
- The hover popup is restricted to the indicator's own pane via `MouseEventParams.paneIndex`.

## HSI / Hong Kong M2 monthly contract (Stock, long-cycle)

A fifth, independent collector. It is a raw-data join with two appended derived columns for watching long-cycle turning points in the Hang Seng Index against HKD liquidity conditions. It is neither the CFTC 131-column schema, the weekly OHLC workbooks, nor the dividend signal. The JSON is consumed by the frontend page `#/Stock/hsi_hkd_pulse` (see below).

- Join key: month `yyyy-mm`. One row per month, ordered month-descending.
- Entry point: `npm run hk-m2` (fetch + merge + derive + export), `npm run hk-m2:export` (rebuild from the local store, offline).
- Local store: `data/hk-m2-store.json`, keyed by `yyyy-mm`, holding raw source columns only. Incoming rows overwrite old ones for the same month.
- Rolling window: `HSI_M2_WINDOW_DAYS = 5 * 365 + 40`. The store keeps an extra **15-month warm-up** beyond the export window so the t-12 (yoy) and t-15 (pulse base) months survive for the oldest exported row; warm-up is trimmed only at export. Current build exports ~63 months.
- Output folder: `output/Stock/`. Workbook `output/Stock/hk_m2.xlsx` with sheets `All` (full joined view), `hsi` (monthly OHLC only), `m2` (HKMA originals + derived columns only). Header is bold/frozen with an autofilter; all sheet and column names are ASCII.
- Browser payload: `output/Stock/hk_m2.json`. Shape: `{ title, updatedAt, windowYears: 5, columns, rows }`, rows are month-descending and use the same 17 columns as the `All` sheet. It contains raw values plus the two derived columns — no frozen signal.
- Validation: `node .workbuddy/skills/macro-data-analyzer/scripts/verify_hk_m2.js` checks the three sheets, month-descending order and uniqueness, 5-year row count, column completeness, OHLC sanity and numeric cell types, JSON/Excel row-count match, and that derived columns are numeric-or-null with non-trivial pulse values.

Columns (17, in order): `month, date, open, high, low, close, m1_hkd, m1_fc, m1_total, m2_hkd, m2_fc, m2_total, m3_hkd, m3_fc, m3_total, m2_yoy, m2_pulse`. `date` is the month-end trading date of the HSI bar (fallback `${month}-01` when HKMA has data but HSI does not). `m*_hkd` are Hong Kong-dollar components, `m*_fc` foreign-currency components, `m*_total` the totals, all in HK$ million and stored verbatim from the API.

Sources and the exact fields used:

| Input | Source | Field / method |
| --- | --- | --- |
| HSI monthly OHLC | Eastmoney `https://push2his.eastmoney.com/api/qt/stock/kline/get` with `secid=100.HSI`, `klt=103`, `fqt=0` | klines `f51..f55` = `date, close, open, high, low` (note the close-before-open order); keyed by `date.slice(0,7)`. |
| HKMA money supply | `https://api.hkma.gov.hk/public/market-data-and-statistics/monthly-statistical-bulletin/money/supply-unadjusted-fc` | Query `?segment=new|old&offset=<n>`, paged 100 at a time. `segment=old` reaches back to 1994, `segment=new` covers 2018-07 onward; deduped by `end_of_month`. Use `supply-unadjusted-fc` — the `monetary-statistics` endpoint mixes in `yyyy-00` annual rows. Fields: `m1_hkd, m1_fc, m1_total, m2_hkd, m2_fc, m2_total, m3_hkd, m3_fc, m3_total`. |

Fetcher behavior: Node `fetch` first, `curl` fallback, then the last validated raw response in `data/raw/hk-m2/` if both fail. A failed source keeps previously stored rows and is reported at the end of the run; it never deletes cached data. Raw downloads are gitignored.

### Derived columns

Computed point-in-time from raw `m2_hkd` only, never written back into the store, and appended at export:

- `m2_yoy[t] = (m2_hkd[t] / m2_hkd[t-12] - 1) * 100` — 12-month growth of HK-dollar M2.
- `m2_pulse[t] = m2_yoy[t] - m2_yoy[t-3]` — change of that growth rate over one quarter (acceleration).

Both are null when the required base month is missing. The most recent `m2_hkd` months are intentionally null because HKMA publishes money supply with a lag; these rows still carry HSI OHLC and are never back-filled. Treat the dataset as descriptive: `m2_yoy` / `m2_pulse` are long-cycle context for HSI, not a trading signal or a regression/residual model.

### Frontend display contract (Stock / HSI-HKD脉冲)

- Route: `#/Stock/hsi_hkd_pulse`; English name **HSI / HKD Liquidity Pulse**. Asset key stays ASCII. Sidebar label stays Chinese as requested.
- Payload: `public/data/hk_m2.json`, copied from `output/Stock/hk_m2.json` by `npm run sync` in the same Stock block as `dividend.json`. Loader `loadHkM2Payload()` caches the request.
- Main pane: HSI monthly close (left value axis) + `m2_yoy` (right value axis, dashed line), dual axes, month category X axis. Sub pane: `m2_pulse` diverging bars, red for ≥ 0 (acceleration) and blue for < 0 (deceleration), with a zero markLine.
- Range: **1Y / 3Y / 5Y** mutually exclusive, default **5Y**; implemented by slicing the month key against a cutoff derived from the latest month. It does **not** recompute the derived columns — those depend on 15 warm-up months not present in the payload.
- Tooltip: axis-triggered, linked across both X axes; shows month, HSI close, `m2_yoy` (%), `m2_pulse` (pp), and raw `m2_hkd` (HK$ million). Null HKMA values render as `—`, never imputed.
- The 15-month warm-up exists only in the collector store; the payload and page show the five-year export window. Latest `m2_hkd` / `m2_yoy` / `m2_pulse` may be null — this is a publishing lag, not a bug.

## A-share daily contract (Stock, on-demand)

A sixth, query-driven collector. It writes **no workbook** and is not part of `npm run all`; it fetches individual A-share daily bars and feeds `#/Stock/cn_equity_daily` through a local dev shim.

- Entry point: `npm run equity -- <6-digit-code> [--fqt=0|1|2] [--refresh]`. `0` = 不复权, `1` = 前复权 (default), `2` = 后复权. Names are not accepted; no `--search` flag.
- Lookup: none. The secid is derived locally — `1.<code>` for Shanghai (60/68/9), `0.<code>` for Shenzhen / Beijing. The stock `name` comes from the K-line response's `data.name`, so no suggest API is in the request path.
- Daily bars (single source): `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=<secid>&klt=101&fqt=<n>&fields2=f51,...,f58,f61`. Supports all three adjustment modes; `f61` is turnover rate (%). Invalid codes return `data: null` and fail fast.
- No provider fallbacks. Node `fetch` first with curl fallback; both paths reject non-JSON bodies before parsing so proxy error pages cannot masquerade as API responses.
- Window: ~5 years (`beg = today - 5*365 - 7 days`); cache freshness `FRESH_MS = 10 * 60 * 1000`, bypassed by `--refresh`.
- Cache: `data/raw/equity-daily/<code>-fqt<n>.json`, **gitignored**. Reads validate that `rows[0].turnoverRate` exists, so old amount/amplitude files expire on next read. A failed network fetch falls back to the last valid cache; never delete it on failure.
- Row shape (`EquityDailyBar`): `date, open, high, low, close, volume, turnoverRate`. `date` is `yyyy-mm-dd`, ascending. `volume` is always **手**; `turnoverRate` is a percentage (`1.26` = 1.26%). There is **no `amount` or `amplitude`** field.
- Payload (`EquityDailyPayload`): `{ code, name, adjust: 'none'|'qfq'|'hfq', fqt: 0|1|2, volumeUnit: '手', updatedAt, fetchedMs, source: 'network'|'cache', rows }`.
- Frontend shim: `frontend/scripts/equity-server.mjs` exposes `GET /api/equity/daily?code=<6-digit>&fqt=...`. It is **local-development only**; do not treat it as a production API or add more routes for static datasets.

## Price–volume regime (Stock, live A股日线 chart)

A minimal, point-in-time derivation from the A-share daily bars above. It is descriptive, not a trading signal and **not** a regression; no backtest, no return prediction, and no 同花顺 chip data. The browser chart computes it directly from the queried daily payload — no static JSON file and no new data source.

- Source of truth: `src/price-volume-regime.ts`, `buildPriceVolumeRegime(bars: PVBar[], options?: Partial<PVParams>): PVRow[]`, default `DEFAULT_PV_PARAMS = { histDays: 750 }`. Inputs are `EquityDailyBar[]` (sorted/deduped by date inside `validBars()`); output is date-**ascending**.
- `PVBar`: `date, open, high, low, close, volume` (手), `turnoverRate?` (%). `validBars()` clamps `high = max(h, o, c)` and `low = min(l, o, c)`.
- `PVRow`: `{ date, close, volume, valuePct, vvPct, ma30, ma60, turnoverRate, vvHistMean, turnoverHistMean }`.
- Formulas:
  - `valuePct = (high - low) / close` (小数，事实波动率 `value%`)；`null` when `high === low`.
  - **`vvPct = round4Sig(volume / valuePct / 10000)`** — 成交万手数 ÷ 事实波动率，四舍五入保留四位有效数字 (`round4Sig`); `null` when `valuePct === null`. This is the `vv%` 折线: **smaller = fewer 万手 needed per unit of range = stronger price-push efficiency / easier chip accumulation; larger = more volume required = distribution pressure**. It equals legacy `vvUnit` and the inverse of `pushEff` (before rounding).
  - `ma30` / `ma60` = rolling mean of `vvPct` over the last 30 / 60 valid sessions **including `t`**.
  - `vvHistMean` / `turnoverHistMean` = mean of `vvPct` / `turnoverRate` over the **up to `histDays = 750` valid sessions strictly before `t`** (point-in-time, no look-ahead). Null when no prior sample exists.
  - `turnoverRate` is passed through (`>` 0 only); `null` when absent.
- Frontend contract:
  - `frontend/src/components/ValueVolumeChart.tsx` — two stacked panes sharing one time axis and the main chart's `range` (1Y/3Y/5Y): pane 0 `vv%` (blue `#2563eb`) + gray dashed `vvHistMean` + optional cyan `#06b6d4` dashed `ma30` and green `#16a34a` dashed `ma60`; pane 1 `turnoverRate` (amber `#d97706`) + gray dashed `turnoverHistMean`. Header badges show `vv%` (four significant digits) and `turnoverRate`; header toggle controls `showMa` (default on, off = gray button/legend + hidden MA series); chart height 380; below the chart is the 「理解说明 · 价量与筹码逻辑」 block.
  - `frontend/src/store/equity-chart.ts` — `showMa` and `setShowMa` are persisted in `localStorage` (`ficc-equity-chart-v1`) alongside chartType / range / indicators, so the paired modal stays in sync.
  - `frontend/src/components/PriceVolumePairModal.tsx` — mounted from the **配对当前股票价量** button at the end of `EquityDailyChart.tsx`'s Subcharts toolbar (right of ADX), not from the vv% chart. Four panes share one time axis and the visible `range` window: (0) 股价 K 线 (中国习惯 red-up `#ef4444` / green-down `#16a34a`, plus dotted latest-price line), (1) 成交量 (red/green bars, dotted latest-volume line), (2) `vv%` (+ hist mean + linked 30MA/60MA), (3) 换手率 (+ hist mean). Escape or backdrop closes it. `EquityDailyChart`'s own candles stay green-up / red-down (`up green / down red · daily bars only`).
  - Do not reintroduce 3M/6M/1Y means, ratios, prior-down intensity, quadrant strip, momentum score or a turnover overlay toggle into `ValueVolumeChart`; the user explicitly reduced it to `vv%` + `换手率`.
- Validation: `npm run build`, `npm --prefix frontend run typecheck`, `npm --prefix frontend run build`. Spot check with `data/raw/equity-daily/301100-fqt1.json` (gitignored cache): latest `vv% 23.41`, `ma30 34.51`, `ma60 40.10`, `vvHistMean 53.64`, `turnoverRate 1.11%`.

## Value–Volume momentum payload (Stock, stage 1 — legacy CLI export)

A derivation from the A-share daily bars above, retained for Excel/JSON export (`npm run vv`, `npm run vv:demo`). It is descriptive, not a trading signal; no backtest, no return prediction, and no 同花顺 chip data yet. **The browser chart no longer imports `buildVVAnalysis`** — `frontend/src/components/ValueVolumeChart.tsx` now uses `src/price-volume-regime.ts` (above).

- Entry points: `npm run vv:demo` (deterministic 480 synthetic bars) and `npm run vv -- <6-digit-code> [--fqt=0|1|2] [--refresh] [--file=<json>] [--window=60] [--min-periods=20] [--z=1] [--ret-window=5] [--recent=N]`.
- Source of truth: `src/vv-momentum.ts` (pure engine) and `src/vv-momentum-export.ts` (Excel + JSON). `vvUnit = volume / valuePct / 10000` is the **same scale as the live `vv%`** (kept for the old Python workbook); the legacy core metric is `pushEff = valuePct * 10000 / volume = 1 / vvUnit`.
- Point-in-time rule: every statistic for row `t` is computed from rows **strictly before `t`** with `window = 60` by default. `ampZ`, `pushRank`, `liqRank` must never use the full sample. `baseline` in the payload is the full-sample `describe()` shown for reference only — it is not used for any judgement.
- Liquidity basis: `turnoverRate` when a source provides it, otherwise raw `volume` (手). `volRatio = volume / median60(volume)` is output for eyeballing but **must not** be ranked — ranking an already-relative quantity causes state drift.
- Quadrants: `volume_driven_move`, `locked_float_push`, `churning`, `illiquid_stall`, `transition`, `insufficient`. `direction` (`up` / `down` / `flat`) is a separate field so a strong-push down day is not mislabelled as a rally.
- Score: `push 40% + closePos 30% + 5-day-return percentile 20% + direction-confirmed amplitude 10%`; missing inputs score 0.5. Signals: `>=70` strong (requires push ≠ weak), `>=55` watch, `>=40` neutral, else weak.
- Workbook: `output/Stock/vv_momentum.xlsx`, sheets `All` / `signals` / `baseline` / `legend`. The `legend` sheet records the quadrant meanings, weights and thresholds actually used.
- JSON: `output/Stock/vv_momentum.json` = `{ title, updatedAt, source, params, columns, rows, baseline, stateCounts, signalCounts, legend }`. Rows are date-**descending** (newest first); every derived value is precomputed in Node. There is no dedicated validator yet — check the demo run plus finite numbers, descending dates and plausible state counts.

## Hot-search weekly attention (Stock, observation only)

A descriptive attention gauge, **not** a trading signal. Source: MIT-licensed `solarhell/hot-search-crawler` static JSON on GitHub Pages (`https://solarhell.github.io/hot-search-crawler/latest.json`); no login, no API key. Entry points: `npm run hot-search` (fetch + rebuild) and `npm run hot-search:export` (rebuild from local snapshots, no network).

- Snapshot: one file per ISO week at `data/raw/hot-search/<yyyy-Www>.json`, shape `{ week, capturedAt, source, boards: HotBoard[] }`. Re-running in the same week replaces that file. `HotBoard = { platform, name, ok, fetchedAt, items }`; `HotItem = { rank, title, url, hot: number|null, tag?, concepts: string[] }`. A failed platform stays in `boards` with `ok:false` and `items:[]` (Xiaohongshu rate-limits frequently) — never drop it. Network failure leaves stored snapshots untouched and still rebuilds the payload.
- Concept dictionary: `src/hot-search-concepts.ts`, editable. CJK keywords use substring match, ASCII use case-insensitive whole-word. Concepts: 黄金 / 白银 / 英伟达 / AI / 芯片 / 机器人 / 加密 / 稀土 / 新能源车 / 原油 / 房地产 / 创新药; each has `speculative: boolean` (the fever watchlist).
- Score: a match at rank `r` contributes `(21 - r) / 20` (rank 20 = 0.05). Per concept, sum over all matches then divide by the count of distinct platforms that matched (so one board vs three boards are comparable in intensity). `platforms` = distinct boards with ≥1 hit; `hits` = matching item count; `matches` = `{ platform, name, rank, title, url }`. `feverIndex = min(100, Σ score of speculative concepts with hits > 0)`.
- Payload: `output/Stock/hot_search.json` = `{ title, updatedAt, source, note, concepts: HotConceptDef[], weeks: HotWeekSignal[] }`. `HotWeekSignal = { week, capturedAt, boards, concepts: HotConceptScore[], fever: HotConceptScore[], feverIndex }`. Weeks are newest-first. No Excel workbook. Frontend loader `loadHotSearchPayload()` in `frontend/src/api/payload.ts`; `sync-data.mjs` copies it to `public/data/hot_search.json`; page `#/Stock/hot_search`.
- Validation: no dedicated verifier yet — check JSON parses, `weeks.length >= 1`, `concepts` is an array, board `ok` flags are honest, and feverIndex is finite in 0–100. Empty concept hits in a week are valid. Do not compare `hot` numbers across platforms (different scales); compare ranks and hit structure only.
- A dormant chip-distribution hook scaffold lives at `frontend/src/store/useChipDistribution.ts`. It is intentionally unreferenced and returns `null`; implement `buildChipBins` only when tick / 分价表 / constituent-weight data is available.

## Xiaohongshu keyword heat — DataXAPI contract (weekly, key-gated)

**State: implemented collector + validator, gated by `DATAXAPI_API_KEY`.** Entry points `npm run xhs-heat` (fetch + rebuild) and `npm run xhs-heat:export` (offline rebuild from snapshots). Without a key the CLI skips the fetch and only rebuilds from stored snapshots — it never fabricates a payload. Not in `npm run all` or the Saturday automation until a key is configured. Goal: a per-keyword attention time series (黄金 / 白银 / BTC / 半导体 / 英伟达 …), descriptive only, not comparable across keywords, not a signal.

**Methodology tiers (unchanged from design).** Official 热点榜 publishes only the structure `热度 = 搜索热度 + 传播热度 + 互动热度 + 点击率`, no weights, no public index tool. Reproducible third-party formulas: 新榜 `0.4×人气 + 0.6×创作`; 千瓜 SOV `品牌互动量/行业互动总量×1000`; 中科网联 below. Cross-provider values are not commensurable.

**Chosen formula (中科网联), per keyword:**
```
X     = ln(publishCount + 1)×0.4 + ln(likes + 1)×0.2 + ln(saves + 1)×0.2 + ln(comments + 1)×0.2
index = round(X² × 10)
```
`publishCount` is the 30-day sum of the PGY daily related-content count — **not** the fixed ~20 notes of page one (that would freeze the 0.4 term). `likes/saves/comments` are sums over cleaned notes in the window. Track all four ln components separately for audit. Use the index for one keyword's own trend; never rank keywords by absolute score.

**Data source — DataXAPI, two calls per keyword, no pagination.**
| Capability | Endpoint | Cost | Fields used |
| --- | --- | --- | --- |
| `xiaohongshu.notes.search` | `GET /v1/xiaohongshu/notes/search` | $0.02 | `data.items[].id/title/url/published_at`, `metrics.likes/favorites/comments`, `ext.is_sponsored` (full view) |
| `xiaohongshu.pgy.keywords.history` | `GET /v1/xiaohongshu/pgy/keywords/history` | $0.04 | `data.item.points[].date/search_index/notes/impressions/views/engagements` |

- Auth: `Authorization: Bearer $DATAXAPI_API_KEY`; fresh `Idempotency-Key` per call; `X-Max-Price` 0.03 / 0.05. 402 is final and surfaces `top_up_url`; `charged:null` means look up `/v1/calls/{request_id}`; `retry` / `retry_after_seconds` govern one retry. Failed calls are not charged. Node `fetch` first, curl fallback.
- `notes.search` has **no total-result-count**: `page = { next_cursor, cursor_expires_at, has_more, returned }`. A total is only available from the PGY endpoint. `points[].date` is a China-time calendar day written as that day's UTC midnight (ISO date prefix = Beijing yyyy-mm-dd). `points[].notes` is "这一天和这个词有关的内容数" and is explicitly NOT newly published notes (one note counted on several days).
- Fixed parameters in `config.ts`: `XHS_KEYWORDS` (label/query), `XHS_SORT='latest'`, `XHS_VIEW='full'`, `XHS_WINDOW_DAYS=30`, `XHS_PAGE_LIMIT=20`. Search pages may return short (9–19 notes); budget by calls, not by assumed 20-note pages.

**Three mandatory bias corrections (implemented).**
1. `publishCount` ≠ page-one note count — it is the 30-day PGY daily-content sum; caveat recorded in the payload note.
2. Likes/saves/comments are cumulative — sample fixed to `sort=latest` and notes filtered to the same 30-day window.
3. Sort order defines the sample — fixed sort and recorded capture time; output labelled "固定口径头部样本", never "全量"; promoted notes dropped, cards deduped by id, `sampleSize` recorded.

**Field shapes:**
- Snapshot `data/raw/xhs-heat/<yyyy-Www>.json`: `{ week, capturedAt, source, sort, windowDays, keywords: XhsKeywordSnapshot[] }`. `XhsKeywordSnapshot = { label, query, ok, notes: XhsNote[], publish: { ok, points: XhsPublishPoint[] }, billing: { notes, publish }, error? }`. `XhsNote = { id, title, url, publishedAt, likes, saves, comments, isPromoted }` (mapped from DataXAPI `favorites`→`saves`, `ext.is_sponsored`→`isPromoted`); `XhsPublishPoint = { date, notes, searchIndex, impressions, views, engagements }`. Failed/empty source: `ok:false`, zero rows, never invented; a failed run keeps the last good snapshots.
- Derived per keyword (recomputed at build time, not stored raw): `publishCount`, summed `likes/saves/comments`, `sampleSize`, `publishDays`, `lnPublish/lnLikes/lnSaves/lnComments`, `index`.
- Output `output/Stock/xhs_heat.json`: `{ title, updatedAt, source, sourceUrl, note, formula, windowDays, sort, keywords: XhsSeries[] }`; `XhsSeries = { label, query, ok, points: XhsPoint[] }`; `XhsPoint = { week, date, index, publishCount, likes, saves, comments, sampleSize, publishDays, lnPublish, lnLikes, lnSaves, lnComments, publishWindow }`. Points date-ascending, one self-contained series per keyword — **no cross-keyword ranking field**. `sync-data.mjs` copies to `public/data/xhs_heat.json`.

**Validation:** `node .workbuddy/skills/macro-data-analyzer/scripts/verify_xhs_heat.js` — provenance/source present, per-snapshot `ok` honesty, points date-ascending with unique weeks, `index === round(X²×10)` recomputed from stored ln components, ln-vs-sum identity, constant window/sort, finite non-negative values, and no fabricated data before the first collection.

## BTC weekly positioning (Crypto, observation only)

A weekly observation of CME Bitcoin futures concentration and long/short positioning. It is a Crypto dataset and is **descriptive only** — no signal, no backtest. Core source is the CFTC **TFF** archive already used by the main pipeline; exchange endpoints are auxiliary and best-effort.

- Entry points: `npm run btc` (cached archives + fresh snapshot attempt), `npm run btc -- --refresh` (force a new exchange snapshot), `npm run btc:export` (rebuild from store, no network).
- Contracts: `BITCOIN - CHICAGO MERCANTILE EXCHANGE` (`btc`) and `MICRO BITCOIN - CHICAGO MERCANTILE EXCHANGE` (`btcmicro`). Both are **not** in the main `ASSETS` list, so the main 11-asset workbooks are unchanged.
- Store: `data/btc-positioning-store.json`, keyed by `${asset}|${date}`, holding raw CFTC values only. Rolling `BTC_WINDOW_DAYS = WINDOW_DAYS`. Ratios are derived at export, never written back to the store.
- Snapshots: one per ISO week at `data/raw/btc-positioning/<yyyy-Www>.json`. Re-running in the same week replaces that week. Sources are `BTC_EXCHANGE_SOURCES` in `config.ts`: Gate.io `BTC_USDT` contract (snake_case `long_users` / `short_users` / `position_size` / `funding_rate`), Binance top-trader position ratio (`data[0].ratio`), OKX long/short ratio (`data[0].longShortRatio`). Each source is attempted independently with a 6-second cap; a blocked source is stored `ok:false` with all values null (never guessed/omitted). A snapshot attaches to reports in the same ISO week or the most recent earlier week — never a future snapshot.
- Output workbooks: `output/Crypto/btc_positioning.xlsx` with sheets `All` / `btc` / `btcmicro` / `exchange` / `legend`. Rows date-descending, header frozen + autofilter, ASCII names.
- Browser payload: `output/Crypto/btc_positioning.json` = `{ title, updatedAt, windowDays, source, note, columns, assets, rows, snapshots, exchangeSources }`. Frontend `#/Crypto/btc` renders only the `btc` asset (btcmicro hidden) via `loadBtcPayload`, which maps flat TFF keys onto TFF headers and passes raw numeric keys through for the ratio/concentration sub-charts.
- Columns (44): `asset`, `date`; raw `oi`, `oiChange`, TFF groups `dealerLong/Short/Spreading`, `assetMgrLong/Short/Spreading`, `levMoneyLong/Short/Spreading`, `otherReptLong/Short/Spreading`, `reportableLong`, `reportableShort`, `nonreportableLong`, `nonreportableShort`, `tradersTotal`; concentration `concGross4Long/Short`, `concGross8Long/Short`, `concNet4Long/Short`, `concNet8Long/Short` (percent, 0–100); derived `dealerLongShortRatio`, `assetMgrLongShortRatio`, `levMoneyLongShortRatio`, `reportableLongShortRatio`, `dealerNetPctOi`, `assetMgrNetPctOi`, `levMoneyNetPctOi`, `reportableNetPctOi`; exchange `exchangeCapturedAt`, `exchangeSource`, `exchangeLongUsers`, `exchangeShortUsers`, `exchangeUserLongShortRatio`, `exchangePositionSize`, `exchangeFundingRate`.
- Derived formulas: ratio = long / short (null when short is zero); net % = (long − short) / open interest × 100. The net % form is deliberate — a week-over-week percentage change of a net position can cross zero and is meaningless.
- Validation: `node .workbuddy/skills/macro-data-analyzer/scripts/verify_btc_positioning.js` checks sheets, row counts, JSON/Excel consistency, date-descending order, ratio identities, concentration bounds and `ok:false` honesty for blocked sources.

## BTC on-chain address distribution (Crypto, observation only)

A weekly observation answering "how many addresses hold 60% / 80% of all BTC". It is descriptive only — no signal, no backtest. Source is the free public page `https://bitcoin.rich/rich-list`, which publishes the balance-band distribution sourced from the public BitInfoCharts rich list — **no key, no live chain scan**. Blockchair's `/addresses` is the canonical API but its keyless IP returns HTTP 430 here; Coin Metrics' free tier no longer exposes balance-band metrics; BitInfoCharts is Cloudflare-gated for scripts.

- Entry points: `npm run btc:distribution` (fetch this week's snapshot), `npm run btc:distribution -- --refresh` (force fetch), `npm run btc:distribution:export` (rebuild from store, no network).
- Snapshots: one per ISO week at `data/raw/btc-distribution/<yyyy-Www>.json`. Fields: `week`, `capturedAt` (fetch time), `sourceDate` (the source's "figures as of" date, ISO), `totalFundedAddresses`, `totalBtc`, `bands[]`. A failed fetch reuses the last good snapshot with fresh `capturedAt` but old `sourceDate` — no invented values.
- Band shape: `{ label, minBtc, maxBtc, addresses, btc, supplyPct }`; bands are half-open `[min, max)`, top band has `maxBtc:null`. The ten published bands sum to ~99.98% of supply (rounding) and their addresses sum to `totalFundedAddresses`.
- Derived (at export, not stored): `cumulative[]` walks bands largest-first accumulating addresses / BTC / `cumulativePct`; `thresholds[]` for 50/60/80/90% are the smallest top group reaching each target. A target crossed inside a band reports the band boundary address count with `exact:false` — **no interpolation or power-law fitting**.
- Address-count time series (convergence/expansion): a separate real series from the Coin Metrics Community API (free, no key) — daily `AdrBalCnt` (funded addresses) + `SplyCur` (circulating supply), resampled to weekly (last observation per ISO week, 5-year window). Raw cached at `data/raw/btc-address-trend.json`; failed fetch reuses cached rows.
- Grouped median (replaces `btcPerAddress`): no free source publishes an exact median-holding series. Bitview's keyless daily balance-band counts (`data/raw/btc-balance-bands.json`) supply complete published bands (1–10 sats … 100k+ BTC). For each date the grouped-median formula `L + (N/2 − C_before)/f × (U − L)` is applied (uniform within band). Point shape: `{ week, date, fundedAddresses, circulatingBtc, medianBtc, medianBand, addressChangePct }`, strictly increasing dates. `medianBtc` is an **estimate from published band counts**, never a published exact median, and no time-series fitting is used. Frontend "地址数演变" chart reads window endpoints: addresses down + median up = 收敛/收筹码; addresses up + median down = 扩张/派筹码. The rich-list panel is not rendered because its source date is only quarterly; its data remains in the workbook.
- No CFTC power-law account-count extrapolation: the old "达到目标集中度所需账户数·估算" table (fit C(N)=a·N^b through top-4/top-8) was removed — CFTC publishes only two anchors so any such count is a guess. Concentration is shown only as the real top-4/top-8 OI shares over time.
- Output workbook: `output/Crypto/btc_distribution.xlsx` with sheets `bands` / `cumulative` / `thresholds` / `history` / `address_trend` / `legend`.
- Browser payload: `output/Crypto/btc_distribution.json` = `{ title, updatedAt, source, sourceUrl, note, latest, cumulative, thresholds, snapshots, addressTrend, addressTrendSource, addressTrendCached }`; rendered as the address-trend panel under `#/Crypto/btc` charts (rich-list panel hidden).
- Caveats to always state: addresses are not people (exchange cold wallets / ETF custodians pool many users); the rich-list side is a dated snapshot, not a live scan; `address_trend` is a network-wide series from a different source; descriptive observation only, not a trading signal.
- Validation: `node .workbuddy/skills/macro-data-analyzer/scripts/verify_btc_distribution.js` checks provenance, published-total consistency, cumulative monotonicity, threshold traceability to published bands, median/band fields with strictly increasing dates, the `address_trend` sheet row count, and workbook sheets.

## Watchlist frontend state (localStorage)

Persisted by `frontend/src/store/watchlist.ts` under key **`ficc-watchlist-v1`** (schema version 2; older `secid`/`amount` snapshot fields are dropped on merge). It is browser-only state, never a collector payload.

```ts
interface WatchlistItem {
  code: string; name: string;
  price: number | null;        // latest completed session close
  volume: number | null;       // 手
  turnoverRate: number | null; // percent
  date: string | null;         // yyyy-mm-dd of that session
  addedAt: number;
}
interface WatchlistGroup { id: string; name: string; items: WatchlistItem[] }
interface WatchlistState { groups: WatchlistGroup[]; activeGroupId: string; isOpen: boolean }
```

- The default group is `自选股`. Rows are deduped by `code` across all groups; re-querying a stock does not duplicate it.
- The chart header's **加入收藏** button writes only into the default group. Group create/rename/delete, row move and removal are **panel-only** operations in `WatchlistWidget.tsx`.
- The default group and the last remaining group cannot be deleted.
- The floating panel is `z-[100]`; collapsed state is a circle with a total-count badge. Empty groups render **请新增数据**.
- Columns are 名称·代码 / 最新收盘 (`price`) / 成交量(手) / 换手率 (`turnoverRate`) / 日期 / 操作. There are deliberately **no real-time change, change % or YTD** columns — entries are daily snapshots, not live quotes.
