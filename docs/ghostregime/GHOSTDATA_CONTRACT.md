# GhostData · minimum research contract

**GR2-2A · 2026-12-13 · Design only.** Keep production v1.0.4, its existing provider order and its publication checks intact. Use a versioned research manifest and pure adapters within the current repository. No new service, database or writer is required.

## Boundaries

| Role | Series under consideration | Permitted use |
|---|---|---|
| Market evidence | SPY, HYG, IEF, EEM, VIX, PDBC, TIP, TLT, UUP | Raw close or index level, aligned ratio legs, documented votes and overrides |
| Sleeve signal | SPY, GLD, BTC-USD | Price trend and volatility using an explicit clock |
| Implementation return | SPY, GLD and session-aligned BTC marks for the comparator. VT, GLDM and FBTC as challengers | Investable returns after execution, distributions and instrument costs |
| Reserve return | BIL comparator, USFR challenger, zero-yield sensitivity | Return on the actual residual position |

One instrument can have multiple roles. A raw signal close and a dividend-inclusive performance series need distinct IDs. Never substitute one for the other. Separate macroeconomic releases and other product gauges remain outside the model.

## Minimum records

Store common metadata once in a private manifest. Reference it by immutable ID from observations and decisions. Names below describe a proposed contract.

| Record | Fields and meaning |
|---|---|
| Series | `series_id` identifies one immutable definition. `role`, `instrument_id`, `provider`, `provider_symbol`, `venue`, `currency`, `units`, `calendar_id`, `timezone`, `bar_interval` define identity. `price_basis` distinguishes raw, split-adjusted, total return, index level and spot mark. `adjustment_policy` documents splits, distributions and embedded fees. |
| Source vintage | `vintage_id`, canonical source URL without credentials, access method, request window, retrieval UTC, content hash, adapter version, rights reference, cache expiry and revision policy. Superseding data gets a new vintage. Preserve prior bytes only where permitted. |
| Observation | Unique key of series, vintage and native bar end. Record native session date, bar start/end UTC, raw timestamp convention, value, provider publication UTC if supplied, first observed UTC if captured, finality evidence and validation status. For a point mark use its actual instant and mark convention. |
| Decision | Model and rule versions, equity target session, information cutoff UTC, input vintage IDs, availability basis, missing reasons, vote and override receipts, computed UTC, observed publication UTC, target weights and earliest executable instant. Keep null where unknown. |

Dates use YYYY-MM-DD. Instants use ISO 8601 UTC. Prices and levels must be finite and positive. Weights and returns are decimal fractions. Derived records retain source IDs, formula version and units. A missing timestamp never defaults to midnight or the retrieval time. A newly downloaded history only proves availability at retrieval. Historical availability requires contemporaneous evidence or a separately labelled lag assumption.

## Validation order

1. Establish source rights, symbol, venue, basis, currency, timestamp semantics, expected cadence and coverage before parsing. Unknown semantics block qualification. Detect unequal arrays, invalid timestamps, duplicates and nulls before filtering. Sort validated points before computing returns.
2. Resolve the target with the versioned [equity calendar](../../lib/ghostregime/usEquityCalendar.ts). Retain the production floor of the later of close plus 180 minutes and next UTC midnight for the comparator. That floor alone cannot prove source finality. Use each series' native calendar, including BTC weekends and documented VIX extras.
3. Require a unique, finalized target mark and complete required windows. Validate both legs of a ratio on the same ordered dates before choosing endpoints. A later bar cannot replace a missing target. Record excluded future bars, reject leakage and fail on unexplained interior gaps. Count sufficiency alone cannot qualify a provider.
4. Require each observation to have been available by the decision cutoff. In observed mode use documented final availability and actual retrieval evidence. In reconstructed mode label assumed delays, test longer delays and exclude unknowns from live-equivalent claims. Late evidence moves execution forward. Never revise a past decision in place.
5. Retain distinct outcomes for valid positive, negative or neutral evidence, aggregate tie, missing, malformed, provisional and late. Missing mandatory evidence blocks the candidate. Keep the last valid observation visible with its original date. A missing close or undefined volatility cannot cast a neutral vote.
6. Use one qualified series per required window. A new vendor requires independent overlap and corporate-action checks. A proxy requires a distinct ID, rationale and sensitivity study. No silent splicing, forward fills, proxy relabeling or partial next-day bars.

## Reuse and limits

Reuse [session checks](../../lib/ghostregime/targetSession.ts), [provider diagnostics](../../lib/ghostregime/diagnostics.ts), [snapshot validation](../../scripts/ghostregime/research/validate-snapshot.ts) and [research execution](../../scripts/ghostregime/research/execution.ts) where their semantics match. Preserve the [legacy windows](../../lib/ghostregime/dataWindows.ts) as a comparator. They select N prices for N−1 intervals and can substitute zero for missing returns. The [Yahoo parser](../../lib/ghostregime/yahooChart.ts) pairs arrays up to their shorter length, skips null closes and computes returns before sorting. Protect research inputs against those ambiguities without changing production parsing here.

| Existing path | Qualification still required |
|---|---|
| Stooq ETF → Yahoo → paid Marketstack | Diagnose repeated 403s through authorized evidence. Compare split, distribution, timestamp and revision behavior. A fallback needs equivalent rights and complete history. Keep paid access off. |
| Yahoo BTC → Stooq → recent CoinGecko | 400 observations can end the search before target validation. The current 360-day public path cannot bootstrap 400 daily observations. Record timestamp present, close valid and parsed target separately if captured in future. |
| Alpha Vantage PDBC → Stooq DBC | DBC is a different instrument. Record proxy episodes separately and exclude them from native-only comparisons. |
| CBOE VIX | Preserve the index level and distinguish non-equity-session observations from required equity closes. |

Use a private cache keyed by provider, instrument, interval, basis, window and vintage. Reuse a matching valid receipt within rights and expiry. Count every actual HTTP attempt against the proposed budget, including redirects and retries. Log only known codes, counts and dates. Never commit raw downloads, private manifests, credentials or provider messages.

See [historical integrity](HISTORICAL_INTEGRITY_AUDIT.md) and [research gates](RESEARCH_GATES.md) before approving acquisition.

## Offline validation foundation · GR2-2C

[Research helper](../../scripts/ghostregime/research/ghost-data.ts) and [synthetic cases](../../lib/ghostregime/__tests__/ghostData.test.ts) cover a narrow, normalized subset of this contract. No runtime imports the helper. No adapter, downloader, study or writer is included. Run the focused tests from the repository root with installed dependencies.

```powershell
node --import tsx lib/ghostregime/__tests__/ghostData.test.ts
```

- `sessionMarks` uses the existing US equity calendar. Inputs are inclusive civil dates and an explicit next-day UTC deadline (HH:mm). The deadline is a research assumption. It establishes neither actual publication nor an executable fill. Unsupported calendar dates fail closed.
- `validateWindow` accepts one complete normalized vintage. Series identity fixes provider, instrument, venue, vintage and lane. Times are UTC with millisecond precision. The caller must provide actual final publication and first observation times for each version. Never backdate a correction. This helper does not reconstruct revisions from a current download. Unknown availability remains ineligible.
- For the two fund lanes, supply exactly one close per equity session. For BTC-USD, supply one complete UTC hour per native bucket, labelled by its **end**. Include the final bucket ending at midnight after the last date. Input order is immaterial. The native coverage check is retrospective. Only the hour ending exactly at the equity close is returned and tested against that session's information deadline. Never use the presence of later hours as a live selection rule. The raw, total-return and hourly lanes are independent.
- `reconcileFundInterval` compares two adjacent sessions' raw closes and total-return levels using an explicit ex-date event, cash per original share and new shares per original share. Treat a no-event day as confirmed zero distributions and split ratio one. Require a predeclared absolute tolerance in decimal return units. Vendor rounding, tax, foreign currency and differing reinvestment conventions need separate review. A discrepancy stops the comparison. The function does not overwrite a vendor value.
- Synthetic prices, timestamps and events exercise arithmetic and rejection paths only. They establish no provider entitlement, historical accuracy, strategy performance or production readiness. The single-vintage helper excludes manifest loading, revision selection, native daily BTC signals, ratio joins and comparator execution. Preserve those gates separately.

### Observed raw closes and ratios

Use `selectRawAsOf` for one historical decision at a time. Supply an explicit target equity session, the next-day UTC deadline, and the complete set of distinct releases for closes in the requested window. The expected definition pins the instrument, provider, venue and raw lane. Vintage IDs belong to individual releases. The caller must establish common units, currency, basis and reliable version-specific publication and first-observation evidence before use. A fresh download alone cannot supply this evidence.

- The target deadline applies to every close in the lookback. A correction seen exactly at the cutoff qualifies. One seen a millisecond later is excluded. A subsequent decision can use that correction. Preserve the original decision separately.
- Validate identity, chronology, unique vintage per close and exact session times across the supplied archive. Structural faults block the archive. Out-of-window bars are errors. The count of late releases is retrospective audit information only. Never use it as a signal.
- Among eligible releases, choose the most recently published version even if delivery order differed. A tie at the latest publication, a provisional winner or an invalid winning price blocks the decision. Never fall back to a superseded value.
- `rawRatioAsOf` applies the same calendar grid and deadline to two distinct raw instruments. Require at least two sessions. Retain both receipts for every point. The decimal return is the last numerator-to-denominator ratio divided by the first ratio, minus one. Missing interior sessions fail even when both endpoints exist.

These synthetic checks do not qualify a source, establish archive completeness, model revisions to distributions or implement a trading simulation.

### Synthetic decision record

`syntheticDecision` produces a JSON-compatible `synthetic-raw-ratio-v1` record for one evidence decision. The [fixture](../../lib/ghostregime/__tests__/ghostData.test.ts) supplies synthetic decision, publication and receipt times in that order. The decision cannot precede the information cutoff. Each point records the selected source, vintage, close, finality, value and availability of both legs. Later revisions and retrospective exclusion counts stay outside the record.

Following the [research gates](RESEARCH_GATES.md), the earliest eligible close is a trading session strictly after the target. For this simulation, receipt must precede that session's close minus an explicit whole-minute lead (1–209 minutes, inside the shortest supported session). Equality misses the deadline. Skipped trading sessions remain visible. Holidays and weekends are excluded. Calendar exhaustion blocks the record. The lead and strict boundary are research assumptions with no broker-specific validation.

In the synthetic example, the November 25, 2026 target uses a November 26 cutoff of 12:30 UTC. A correction first observed exactly then qualifies. The decision occurs at 12:31 UTC and publication at 12:32 UTC. With a 15-minute lead, receipt one millisecond before 17:45 UTC on November 27 qualifies for the 18:00 UTC early close. Receipt exactly at 17:45 UTC defers eligibility until November 30 at 21:00 UTC.

The [portfolio execution queue](../../scripts/ghostregime/research/execution.ts) works with session dates and published weights. This timestamp check stops before that queue. It generates no weights, orders, fills, portfolio performance or production writes. The ratio change describes synthetic evidence only.
