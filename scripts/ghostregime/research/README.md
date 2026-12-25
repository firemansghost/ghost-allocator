# GhostRegime R7 allocation-research harness

Research-only machinery for the preregistered R7 allocation study.

This directory does **not** write production state, call market-data providers, refresh GhostRegime, or change 60/30/10.

## Frozen-data requirement

R7B1/R7C consume a private frozen snapshot, not live feeds.

- Snapshot ID: `r7b0-20260902-210842Z`
- Location (untracked): `.local/ghostregime-r7/r7b0-20260902-210842Z/`
- Manifest SHA-256: `bb68cdfbbfa854bfa7edeed226e42d2e5a1328e201bc821efcb43a274a63ca00`

Private CSVs, `MANIFEST.json`, `HASHES.sha256`, and raw provider files must stay untracked.

## Signal vs return separation

- **Signal panel**: raw close / VIX index level only. Feeds votes, inflation tie-break, VAMS, and allocations.
- **Return panel**: adjusted/TR ETF closes plus Coinbase session-aligned BTC marks. Feeds portfolio returns only.
- Never feed adjusted closes into GhostRegime vote/VAMS functions.
- Never use raw BIL as the primary cash/performance series.

## Production cutover vs research adapter

`computeGhostRegime()` rejects dates at or before `CUTOVER_DATE_UTC` (`2025-11-28`). R7 history begins in 2016.

R7 therefore uses a **research-only** adapter in `model-state.ts` that orchestrates existing production pures:

1. `computeOptionBVotes`
2. `DefaultSatelliteDataProvider` + `ACTIVE_SATELLITE_CONFIGS` + `resolveSatelliteData` / `processSatellites`
3. inflation PDBC TR21 tie-break (`getDataForSymbol`, `getLastNObservations`, `TR_21`, `TIEBREAK_RULE`)
4. `classifyRegime` / `mapToRiskRegime` / `applyStressOverride`
5. `computeAllVamsStates` / `computeAllocations`

It does not mutate the production cutover, add a bypass flag, or change `engine.ts`.

Post-cutover parity (every eligible SPY session after `2025-11-28` through `2026-09-01`) compares the adapter to production `computeGhostRegime()` on the frozen signal panel. Expected: zero allocation-relevant mismatches.

## T / T+1 / T+2 execution

1. After close T, compute published target `A_T` and queue it.
2. Interval T → T+1: previously executed holdings earn the interval return. `A_T` does **not** earn T → T+1.
3. At close T+1: apply the interval return, compute drifted pre-trade weights, execute pending `A_T` only if the published target changed, charge cost, then queue `A_{T+1}`.
4. First eligible return interval for `A_T` is T+1 → T+2.

## Self-financing drift

`w_pre_i = w_held_i * (1 + r_i) / (1 + marketReturn)`

If there is no rebalance, next held weights are `w_pre`.

A missing return for any economically held asset is a hard error (`MISSING_HELD_ASSET_RETURN`). Held returns are never defaulted to zero.

## Market return vs net return

- `marketReturn = Σ held_i × asset_return_i`
- `NAV_after_market = NAV_before × (1 + marketReturn)`
- `NAV_after_cost = NAV_after_market × (1 - costFraction)`
- `netPortfolioReturn = NAV_after_cost / NAV_before - 1`

All reported performance metrics use after-cost daily portfolio returns (`netPortfolioReturn`) for the selected cost scenario. At 0 bps, `netPortfolioReturn == marketReturn`. At 5/10 bps, `netPortfolioReturn` includes the NAV haircut.

## Panel alignment

Ordinary ETF signal series (SPY, GLD, HYG, IEF, EEM, PDBC, TIP, TLT, UUP) and every return series (SPY, GLD, IEF, BIL, BTC-USD) must match the frozen XNYS session calendar exactly. BTC signal remains calendar-daily. VIX preserves its documented extra source observations.

## Event-driven GhostRegime rebalance

Dynamic strategies rebalance only when

`max_i |published_target_new_i - last_executed_published_target_i| > ALLOCATION_TOLERANCE`

Market drift alone does not trigger a rebalance.

## Static annual benchmark rebalance

Primary static benchmarks rebalance on the first eligible XNYS session close of each calendar year. Monthly first-session rebalance is a later sensitivity and is not run on the real panel in R7B1. `SPY_100` has no scheduled rebalance.

## Cost definition

- `delta_i = target_i - pretrade_i` over all investable sleeves, including BIL
- `gross_two_sided = Σ |delta_i|`
- `one_way_turnover = 0.5 * gross_two_sided`
- `cost_fraction = (cost_bps / 10000) * gross_two_sided`
- `NAV_after_cost = NAV_after_market * (1 - cost_fraction)`
- No extra cash transaction leg after BIL is included
- Primary study cost is 0 bps; 5 and 10 bps are later sensitivities

## Initial allocation

First valid model signal is S0. The first executable close is the next XNYS session S1. The initial target is established at S1 with turnover = 0 and transaction cost = 0. Inception is portfolio establishment, not a model rebalance (`inception = true`, `rebalanced = false`). The first portfolio return is S1 → S2. All primary comparisons share that inception. Longer standalone benchmark histories may be labeled separately later.

## Time under water

`TUW_maxDD` and `TUW_longest` are reported in **calendar days** (`tuwMaxDdCalendarDays`, `tuwLongestCalendarDays`). Do not later label them trading days.

## Candidate preregistration

Frozen primary candidates: `P0_CURRENT` … `P6_HOUSE_601525`. No BTC-zero entry in the primary ranking. No-BTC remains a later sensitivity.

Ablations: `STATIC_601030`, `REGIME_ONLY`, `VAMS_ONLY`, `COMBINED`, `SPY_100`.

Holdout is frozen before outcomes: calendar `2024-09-01` → `2026-09-01`; first eligible session `2024-09-03`.

## R7B1 does not run the real candidate study

Validate-only mode may use the real snapshot for:

- manifest / hash / schema / calendar checks
- VIX extra-date audit
- BTC stale-mark validation
- post-cutover model-state parity

It must not compute real-panel CAGR, drawdown, Sharpe, or P0–P6 rankings. Portfolio/metrics code is unit-tested on synthetic fixtures only. R7C is the first real performance run.

## R7C real study

R7C executes the preregistered frozen study once against the private snapshot. The runner must be sealed (committed) before the first real run. Results are written only under untracked `tmp/ghostregime-r7/r7c-<UTCSTAMP>/`.

Plan-only reports snapshot identity, the study matrix, and known data warnings. It does not compute candidate NAV, CAGR, drawdown, Sharpe, Sortino, or rankings.

```bash
npm run ghostregime:r7:validate -- --snapshot .local/ghostregime-r7/r7b0-20260902-210842Z
npm run ghostregime:r7:study -- --snapshot .local/ghostregime-r7/r7b0-20260902-210842Z --plan-only
npm run ghostregime:r7:study -- --snapshot .local/ghostregime-r7/r7b0-20260902-210842Z
```

The real study command is one-shot. Do not rerun it under this authorization. R7C does not change production 60/30/10 or authorize an R7D product decision.

## Offline provider study (GR2-3E/F)

Use `compareProviderPanels(target, { yahoo, marketstack, kraken, controls })` for one
US equity session. Supply normalized MarketDataPoint arrays. Yahoo covers the
eight Marketstack ETFs plus BTC-USD. Supply the same ETFs from Marketstack,
BTC-USD from Kraken, and one fixed VIX and PDBC history in controls.
Use the last 400 US sessions for each equity series and 400 calendar days
for BTC, inclusive of target, oldest first, dated at UTC midnight. Exclude
the forming BTC candle before selecting the window. The caller must separately
establish identity, raw USD close basis, corporate actions, completed interval
semantics and a common information cutoff. Never splice providers or fill gaps.

Returns are rebuilt per series. TR126 and TR252 use production observation
counts, and 63-return volatility uses the production annualization even for
BTC. Inspect candidate minus Yahoo relative close gaps in basis points, paired
metrics, individual core votes, tie breaks, regime, VAMS states and actual
weights. Compare the two single substitutions and their combination to Yahoo.
The existing research adapter runs with empty satellite observations. This
isolates provider sensitivity and cannot reconstruct a historical deployment.
Keep all real inputs and derived reports private. Matching output for one
session cannot establish parity over time.

Use `simulateV2Batch` on one reconciled, inclusive usage snapshot before
considering a batch. Discard the whole plan on failure. The simulation
cannot reserve across invocations, processes or other clients. A future live
runner needs shared durable reservation before sending, serialized attempts,
no retries or redirects, stop on first anomaly, and reconciliation including
ambiguous attempts. The simulated guard is independent of production settings.

For prospective research, record each complete response receipt in UTC at
retrieval. Use `assessV2Observation` with an independently fixed next-day
cutoff (canonical ISO UTC including milliseconds). Evaluate evening and
morning cutoffs separately, including Saturdays. An invalid page throws.
An absent poll is unknown. A late success cannot establish a prior outage
or timely delivery. Track revisions separately. No scheduling or collection
is included. The focused tests use synthetic prices only.

### Replay a capture offline

Run `node --import tsx lib/ghostregime/__tests__/providerBatch.test.ts` for the
synthetic exercise. The reusable entry point is `offlineBatch(usage, cycle,
vintage)(packets)`. Pass prior commitments including earlier attempts against
the same target. Even one prior Marketstack symbol blocks a second full batch.
The reservation is simulated in memory. A new instance has no shared lock.

Supply one ordered fixture per instrument, common vintage and elapsed integer
milliseconds from batch start. Order is Yahoo ETFs (fallback set order), VIX,
PDBC, BTC-USD, then Kraken BTC-USD and Marketstack ETFs in the same ETF order.
Only pass normalized, completed bars. The upstream adapter must separately
establish listing, currency, corporate actions, interval boundaries, Kraken
trade counts and provisional-tail exclusion. The runner validates the complete
calendar before slicing the ten rolling targets. No network transport exists.

The receipt counts simulated attempts separately from the full planned
reservation. Failures return no partial model output. Keep derived reports
private. Use only the receipt for operational logging. Changed fields flag
model disagreements against Yahoo, while differences retain continuous
metrics including absolute distance to the nearest VAMS boundary.

### Calculation-window integrity (offline)

Run `node --import tsx lib/ghostregime/__tests__/calculationWindows.test.ts`.
Call `inspectCalculationWindows(marketData, target, vixSessions)` with one
normalized panel, a US session key and optionally the 21 independent VIX
session keys ending at target, oldest first. Never derive those keys from
the rows under test. Fixtures exercise calendar handling only.

The existing scheduled input validator runs first. A blocked result means
a required check failed. A review result means no blocking finding but
unresolved evidence. Neither a review nor a clean result authorizes a write.
Dates use UTC keys. The report contains no raw price or return values.

- Require 400 observations for each VAMS driver, including at least 400
  recognized equity sessions for SPY and GLD. Check exact continuity of
  the active 252 (calendar days for BTC) and all 63 changes from the last
  64 closes. Absolute return tolerance is 1e-12. Flag zero volatility for review.
- Within the expected 400-date calendar, flag older gaps for review if
  enough valid observations remain. Baseline duplicate and price checks
  still apply. Insufficient calendar coverage blocks the inspection.
- Check the other ETF windows against 63 expected sessions. Compare
  the actual last 63 dates in each ratio pair as well. A shared gap can
  pass a pairwise comparison while failing the calendar check.
- Preserve the existing VIX minimum and test its 21-observation window
  separately. Without independent VIX dates, report review.

This diagnostic does not change production validation or the strict complete
panel requirement for the separate provider comparison.

### GR2-4Y · Offline recovery triage

[planRecovery](./recovery-plan.ts) accepts synthetic classifications for exactly
one target and vintage, one per mandatory symbol. It cannot verify a caller's
claims. Use `complete` only for independently checked identity, coverage and
active windows, including the completed UTC Bitcoin day. A count or a successful
HTTP response is insufficient. Unverified evidence is `unknown`. Malformed,
duplicate or ambiguous data is `invalid`. Use `interior_gap` for an active gap
even if the target is also absent. Only a clean target-only absence qualifies
as `missing_target`.

BTC, VIX and PDBC must be complete before ETF planning. Each missing ETF
requires both free routes exhausted, a separately verified exchange and
affirmative rights and isolation evidence. A disposable v2 simulation checks
the entire proposed batch against the supplied cycle, counters, reservations
and explicit simulated flags. Calendar coverage must support 400 sessions.
`budget_blocked` includes inability to construct this window. No partial plans.

`attempts` counts hypothetical whole histories, never actual calls. A study
candidate grants no authority to fetch, substitute, publish or reserve quota.
There is no runtime wiring. A future candidate still needs independent
missing-date verification, price-basis, pair, panel and model comparisons.

```powershell
node --import tsx lib/ghostregime/__tests__/recoveryPlan.test.ts
```

### GR2-5A · Bitcoin input integrity

Use studyBtcRecovery with one synthetic Yahoo chart, the panel for the same
vintage and an explicit UTC evaluation time in epoch seconds. The fixture
contract assumes daily UTC start labels and a completed US session's UTC
day. It cannot authenticate origin, vintage or the provider's actual cutoff.
Every row must have a unique valid midnight label and positive finite close.
Later labels up to the evaluation time are excluded before counting.
A null is invalid. A genuinely absent date is distinct from a malformed row.

Require 400 eligible days, the latest 252 consecutive calendar days including
weekends, finite momentum returns and finite volatility derived from the last
63 daily changes. Older omissions and zero volatility produce warnings.
The wrapper replaces the supplied BTC state for simulation only. Other lanes
remain caller assertions. No recovery, source switching or publication.
Run the recoveryPlan test with node --import tsx from the repository root.
