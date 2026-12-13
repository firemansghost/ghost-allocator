# GR2-2B · Which data can GhostRegime use?

**December 13, 2026 · Documentation review only · Base 0033727.** Instrument definitions can proceed to offline fixtures. Hold acquisition and public reuse pending rights and entitlement evidence. No market endpoints were queried, no credentials inspected and no paid access activated. See [data contract](GHOSTDATA_CONTRACT.md) and [research gates](RESEARCH_GATES.md).

## Instrument identity

The following are US-listed USD share or trust products. Links point to primary sponsor documents accessed December 13. Dates are document vintages or as-of dates when available. Fees describe the cited materials, not the fee history. A held-fund return normally already reflects fund expenses. Verify that convention before adding costs.

| Series and source | Inception | Annual expense | Role and comparison |
|---|---|---|---|
| [SPY · Sep 2026](https://www.ssga.com/library-content/products/factsheets/etfs/us/factsheet-us-en-spy.pdf) | 1993-01-22 | 0.0945% gross | S&P 500, US equity signal and holding comparator |
| [VT · Sep 2026](https://fund-docs.vanguard.com/F3141.pdf) | 2008-06-24 | 0.06% | FTSE Global All Cap, global holding. Keep SPY signals fixed first. |
| [GLD · Sep 2026](https://www.ssga.com/library-content/products/factsheets/etfs/us/factsheet-us-en-gld.pdf) | 2004-11-18 | 0.40% gross | Gold trust comparator |
| [GLDM · Sep 2026](https://www.ssga.com/library-content/products/factsheets/etfs/us/factsheet-us-en-gldm.pdf) | 2018-06-25 | 0.10% gross | Gold trust challenger. Both cite LBMA Gold Price PM. Use share returns for implementation. |
| [FBTC · Fidelity overview](https://institutional.fidelity.com/app/proxy/content?literatureURL=%2F9911444.PDF) | 2024-01-10 | 0.25% contractual | Spot bitcoin ETP, Fidelity Bitcoin Reference Rate. [Launch announcement](https://newsroom.fidelity.com/pressreleases/fidelity-investments--launches-spot-bitcoin-exchange-traded-product--fidelity--wise-origin--bitcoin-/s/02f9b68a-de40-41c5-baab-584ef8510471) dated January 11, 2024. |
| [BIL · Sep 2026](https://www.ssga.com/library-content/products/factsheets/etfs/us/factsheet-us-en-bil.pdf) | 2007-05-25 | 0.1353% gross | Short Treasury bills, distribution-inclusive reserve comparator |
| [USFR · Dec 11, 2026](https://www.wisdomtree.com/us/products/fixed-income/usfr) | 2014-02-04 | 0.15% | Floating-rate US Treasuries. Rate reset and distribution behavior differ from bills. |

BTC-USD spot is a venue-specific mark with no fund inception or fund expense ratio. Record venue, spread and custody assumptions separately. The actual common sample starts at the latest first validated tradable close across all holdings, after required signal warm-up. FBTC limits that sample to 2024 or later. Preserve a separate longer proxy study if approved. Do not splice spot returns onto the front of the FBTC record.

## Rights and costs

This is a screening decision. Signed terms, entitlement tier, permitted retention, public display of derived states, historical redistribution and commercial use remain unverified. Public API access or an educational purpose alone cannot clear those checks.

- [Alpha Vantage daily documentation](https://www.alphavantage.co/documentation/#dailyadj) describes raw and adjusted closes and corporate actions together on a premium endpoint. The [support page](https://www.alphavantage.co/support/api-key/) describes a general 25-request daily free allowance for most datasets. It does not establish adjusted access. [Platform terms](https://www.alphavantage.co/terms_of_service/) distinguish private individual use from wider uses requiring agreement. Actual tier, remaining quota and applicable price are unknown. Do not subscribe or assume a free entitlement. The existing [PDBC adapter](../../lib/ghostregime/marketData.ts) requests raw daily data. Review its existing use rights separately before extending that path. No finding of breach.
- [Coinbase terms dated August 7, 2026](https://www.coinbase.com/legal/market_data) restrict external application use and distribution of derived works. Block this candidate for GhostRegime absent applicable written permission, including any research intended to support the public app. [Exchange API rate guidance](https://docs.cdp.coinbase.com/exchange/rest-api/rate-limits) gives 10 public requests per second per IP. This is a technical ceiling only.
- Existing Yahoo, Stooq, CBOE, CoinGecko and Marketstack access does not establish rights for a new historical panel. Keep current routing unchanged. No alternate vendor automatically inherits another source's status. No plan-specific price or license is assumed.

**Evidence required before any sample.** Obtain a provider agreement or written clarification covering the actual user or entity, automation, storage duration, point-in-time revisions, public historical explanations and derived scores. Record document version and review date privately. Confirm the account covers each symbol and exchange, quota remaining after routine operations and zero incremental cost. If rights cannot be confirmed, return a revised source proposal. Never send credentials or private contracts to public Git.

## Proposed request manifest · blocked

The [NYSE calendar](https://www.nyse.com/trade/hours-calendars) and [repository calendar](../../lib/ghostregime/usEquityCalendar.ts) give 30 core sessions from October 30 through December 11, 2026 inclusive. Exclude November 26. Use 18:00 UTC on November 27, 20:00 UTC on October 30 and 21:00 UTC on other regular dates in the sample. The window spans the daylight saving transition. It contains 43 UTC calendar days. Thirty equity closes produce only 29 within-sample returns.

| ID | Exact proposed GET template and parameters | Decision |
|---|---|---|
| E1–E7 | `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY_ADJUSTED&symbol={symbol}&outputsize=compact&datatype=json&apikey={runtime_secret}` once each in order SPY, VT, GLD, GLDM, FBTC, BIL, USFR | Blocked. Only with pre-existing approved entitlement and rights. Compact is the latest 100 points. If the fixed window ages out, stop and rescope. Never log the URL. |
| B1 | `https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400&start=2026-10-30T00:00:00Z&end=2026-12-12T00:00:00Z` | Blocked. Native-day timing diagnostic only. Require exact UTC buckets and exclude any bar starting at the end bound. |
| B2 | Same Coinbase path with `granularity=3600&start=2026-11-27T17:00:00Z&end=2026-11-27T18:00:00Z` | Blocked. If separately allowed, compare the last trade in the completed early-close hour with daily timing. Same vendor, so this cannot satisfy independent source validation. |
| R1 | No API request. Compare USFR event dates and amounts privately with the sponsor's Recent Distributions table linked above. | The sponsor lists ordinary income ex November 24, payable November 27, and capital gains ex December 9, payable December 11. Confirm both event types and adjustment treatment. |

Nine proposed HTTP attempts at most, one at a time. Leave the tenth unused. Currently authorized attempts **zero**. Abort on a denied entitlement, any charge, redirect, throttle, timeout, unexpected schema, incomplete window or ambiguous timestamp. No retries, pagination or fallback. Apply 15 seconds per attempt, five minutes overall, zero incremental spend and the lower applicable quota. Keep secret substitution inside an authorized private runner. Return only counts, eligibility, timing, adjustment discrepancies and rights status.

### Why the sample cannot validate execution yet

[Coinbase candle documentation](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles) caps a request at 300 buckets and warns of missing intervals and extra earlier bars. A continuous 43-day hourly pull requires at least four requests for 1,032 buckets. Seven fund calls plus four hourly calls exceed the ten-attempt ceiling even before independent checks. A six-hour candle does not consistently end at the equity close. A daily BTC close cannot stand in for an earlier executable mark. FBTC's normal NAV pricing time also cannot substitute for its exchange close.

**Recommendation.** Seek an authorized source offering exchange-close-aligned BTC marks or a bulk file with explicit timestamp and derived-use rights. Require a separate independent mark for overlap. Keep the ten-request ceiling. The sample above can probe calendars and adjustments only. Until those rights and marks are available, use synthetic fixtures for normal and early closes, DST, null targets, out-of-order bars, dividend and capital-gain events, and missing sessions. Do not run a performance study.
