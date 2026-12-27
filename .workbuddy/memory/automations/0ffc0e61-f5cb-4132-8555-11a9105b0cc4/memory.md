# Weekly Data Refresh — Execution Log

## 2026-12-12 09:04 GMT+8
- All four steps completed successfully, no command errors.
- CFTC: six annual archives (2021–2026) all refreshed via network; no cached fallback.
- CFTC merge: added 11 / revised 2904 / pruned 0; total 2915 rows (1060 Commodity + 1855 Forex); latest report date 2026-12-08.
- Prices: latest completed week 2026-12-11, 262 bars per asset across 11 assets (2882 total); all from Eastmoney network, no provider fallback or failure.
- Frontend sync: 5 payloads copied; stock/crypto skipped as not generated.
- Validators: verify_output.js and verify_prices.js — all checks passed.
- Note: gold price series showed 1 new / ~261 revised / 11 removed bars (data revision, not provider failure).

## 2026-12-26 09:34 GMT+8
- Steps 1–9 all completed with exit code 0; no command errors.
- CFTC: 6/6 archives (2021–2026) refreshed; added 11 / revised 2915 / pruned 11; 2926 rows; latest report date 2026-12-21.
- Prices: latest completed week 2026-12-25, 262 bars x 11 assets (2882), all Eastmoney network.
- Dividend: 1253 daily rows through 2026-12-25, all 7 sources network; QVIX ends 2026-11-18 (null gaps by design).
- HK M2: 63 months, newest 2026-12 (m2_yoy/m2_pulse null by design); 8 source pages fetched.
- Hot-search: 2026-W52, 3/3 boards ok (60 items), feverIndex 1.7, concepts AI/大模型 + 芯片/半导体.
- BTC positioning: 534 rows, latest 2026-12-21, Gate.io only (Binance/OKX timed out), CFTC cached archives reused.
- BTC distribution: source as of 2026-08-30, 59,260,654 funded addresses; address trend 262 weeks (2021-12-26 → 2026-12-24), fetched fresh (cached=false).
- Frontend sync: 11 payloads copied (4 stock/crypto placeholders skipped); all 6 core validators + hot-search payload check passed.
