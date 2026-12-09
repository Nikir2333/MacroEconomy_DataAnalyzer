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
| eurusd | Forex | `EURO FX - CHICAGO MERCANTILE EXCHANGE` |
| gbpusd | Forex | `BRITISH POUND - CHICAGO MERCANTILE EXCHANGE` |
| usdjpy | Forex | `JAPANESE YEN - CHICAGO MERCANTILE EXCHANGE` |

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
- Rolling window: `WINDOW_DAYS = 2 * 365 + 30`, roughly 100 weekly rows per asset.
- Generated data and archives are gitignored; they are reproducible via `npm run update`.
