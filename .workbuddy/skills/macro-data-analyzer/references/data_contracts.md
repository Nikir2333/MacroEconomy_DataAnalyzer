# Data Contracts

## Source report

Use the CFTC **Legacy COT** report family. It is the only one that exposes the Commercial / Noncommercial classification requested by this project.

- Base URL: `https://www.cftc.gov/files/dea/history/`
- File pattern: `deacot<YYYY>.zip`, one per year.
- The current-year archive grows every Friday.
- Release time: Friday 15:30 US Eastern, referring to the prior Tuesday's close.
- Inside each ZIP is a single comma-separated `.txt` file with a header row.

Do not switch to the Disaggregated or TFF report families without a deliberate schema change: they use Producer / Swap Dealer / Managed Money or Dealer / Asset Manager / Leveraged Money classifications instead.

## Tracked contracts

Values below must match `Market and Exchange Names` verbatim.

| Key | Category | Exact contract name |
| --- | --- | --- |
| gold | Commodity | `GOLD - COMMODITY EXCHANGE INC.` |
| silver | Commodity | `SILVER - COMMODITY EXCHANGE INC.` |
| copper | Commodity | `COPPER- #1 - COMMODITY EXCHANGE INC.` |
| wti | Commodity | `CRUDE OIL, LIGHT SWEET-WTI - ICE FUTURES EUROPE` |
| usd | Forex | `USD INDEX - ICE FUTURES U.S.` |
| eurusd | Forex | `EURO FX - CHICAGO MERCANTILE EXCHANGE` |
| gbpusd | Forex | `BRITISH POUND - CHICAGO MERCANTILE EXCHANGE` |
| usdjpy | Forex | `JAPANESE YEN - CHICAGO MERCANTILE EXCHANGE` |
| audusd | Forex | `AUSTRALIAN DOLLAR - CHICAGO MERCANTILE EXCHANGE` |
| nzdusd | Forex | `NZ DOLLAR - CHICAGO MERCANTILE EXCHANGE` |
| usdcad | Forex | `CANADIAN DOLLAR - CHICAGO MERCANTILE EXCHANGE` |

Historical aliases (CFTC renamed four contracts in February 2022, effective 2022-02-08):

| Legacy contract name | Maps to asset |
| --- | --- |
| `COPPER-GRADE #1 - COMMODITY EXCHANGE INC.` | copper |
| `BRITISH POUND STERLING - CHICAGO MERCANTILE EXCHANGE` | gbpusd |
| `NEW ZEALAND DOLLAR - CHICAGO MERCANTILE EXCHANGE` | nzdusd |
| `U.S. DOLLAR INDEX - ICE FUTURES U.S.` | usd |

Without these aliases the 2021 archive and early 2022 weeks are silently skipped.

Date column: `As of Date in Form YYYY-MM-DD`.

## Column groups

All 129 source columns are preserved. Commonly inspected groups:

- `Open Interest (All)` — total open interest.
- `Noncommercial Positions-Long (All)`, `Noncommercial Positions-Short (All)`, `Noncommercial Positions-Spreading (All)`.
- `Commercial Positions-Long (All)`, `Commercial Positions-Short (All)`.
- `Total Reportable Positions-Long (All)`, `Total Reportable Positions-Short (All)`.
- `Nonreportable Positions-Long (All)`, `Nonreportable Positions-Short (All)`.
- `Changes` variants, percentages of open interest, and trader counts.

The exporter prepends two organising columns: `asset` and `date`. Total column count is therefore 131.

## Output layout

```
output/<Category>/<category>.xlsx
output/<Category>/<category>.json
```

Workbook sheets:

- `All` — every asset in the category.
- One sheet per asset, named by `AssetMeta.sheetName`.

Rows are grouped by asset and sorted by date descending. Numeric-looking strings are emitted as numbers.

## Weekly OHLC contract

Price data is a **separate** pipeline with its own workbooks and store. It does not change the 131-column CFTC schema.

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
  columns: string[];                 // asset, date, then 129 raw columns
  assets: string[];
  rows: Array<{
    asset: string;
    date: string;                    // yyyy-mm-dd
    values: Record<string, string | number>;
  }>;
}
```

Fetch it directly from the served `output/` directory. No API or database is involved.

## Storage and window

- Local store: `data/positions-store.json`, keyed by `asset|date`.
- Rolling window: `WINDOW_DAYS = 5 * 365 + 30`, roughly 264 weekly rows per asset. Six annual archives (current year plus previous five) are scanned.
- Generated data and archives are gitignored; they are reproducible via `npm run update`.
