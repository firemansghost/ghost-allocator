# GhostRegime research gates

**2026-12-13 · GR2-2A.** This document proposes a sequence of decisions. It authorizes no acquisition, performance run, R7 rerun, R8 launch, allocation change, backfill or release. R7 remains closed with KEEP CURRENT and moderate confidence. Keep v1.0.4 as the comparator.

## 1. Qualify evidence before buying history

Apply the [data contract](GHOSTDATA_CONTRACT.md) and [history audit](HISTORICAL_INTEGRITY_AUDIT.md). Start with existing approved metadata and sponsor or exchange documentation. Record canonical URL, publication and observation dates, share class, inception, trading calendar, fee schedule, distributions, benchmark, source revision behavior and access method. Obtain terms covering automated retrieval, historical storage, derived signals, attribution and public display separately. A public download does not establish redistribution rights. Leave unsupported claims unknown.

| Comparison | Decision needed before inclusion |
|---|---|
| SPY vs VT | Quantify US signal/global holding mismatch separately from a change in equity signal. Check currency, foreign-market closing times and distributions. |
| GLD vs GLDM | Verify actual overlap, sponsor costs, tracking deviations and split history. Avoid invented pre-inception prices. |
| BTC-USD vs FBTC | Define venue, custody or fund costs, 24/7 close, ETF hours, weekend gaps, premium/discount and executable mark. A spot proxy stays labelled spot. |
| BIL vs USFR | Compare dividend-inclusive reserve returns, rate exposure, distribution timing and implementation costs. Keep zero-yield cash as a sensitivity. |

### Proposed GR2-2B sample budget, subject to separate approval

First prepare an exact request manifest for owner review. Until provider, entitlement and endpoint are confirmed the authorized market-data budget is zero. Prefer existing licensed evidence.

- At most eight series requests, one per listed instrument across the four pairs, plus up to two preselected independent overlap checks. Maximum ten HTTP attempts, one at a time, no automatic retries, redirects, paging or paid fallback. Maximum incremental spend USD 0. Stop at the lower of this cap or documented quota. Use a 15-second timeout per request and five-minute total limit.
- Freeze one common 30-completed-equity-session sample ending 2026-12-11, with corresponding BTC native dates. Require an exact venue and timestamp definition before retrieving. Select overlap checks in advance for BTC timing and reserve adjustments. If an endpoint requires separate price and distribution calls, reduce coverage or rescope first.
- Prefer sponsor or exchange evidence for fund terms and qualified licensed sources for historical prices. No scraping around access restrictions. Stop on 403, 429, charge risk, changed schema or uncertain rights. Report remaining gaps. Keep a private receipt and retain raw material only where authorized.
- Return a coverage and qualification table, request count, documented quota and price, observed timing, missing rows, adjustment differences, rights restrictions and PASS / BLOCKED per role. Reconcile each disagreement to its source convention. This small sample cannot establish historical point-in-time availability, annual coverage or a provider SLA. A full panel requires a separately costed proposal.

## 2. Freeze the comparator and prove timing

Read the existing [research harness](../../scripts/ghostregime/research/README.md) and reuse its separation of signals and performance, drift, changed-target execution and cost accounting. Preserve private R7 files, hashes and runner. Build future fixtures around the public pure functions. Do not change the production cutover or import the legacy replay as simulated truth.

For the comparator retain price returns over 126 and 252 observations, weights 0.6 and 0.4, population volatility over 63 returns annualized with √252, thresholds ±0.5 and existing scaling. N observations span N−1 return intervals. Daily BTC and equity-session windows span different elapsed time. Keep the following alternatives distinct and register exact definitions before evaluation.

1. Current observation clock and annualization for all three sleeves.
2. Comparable calendar horizons using explicitly defined calendar anchors and previous eligible native marks, with native daily volatility factors such as √365 for daily BTC and √252 for trading sessions.
3. One equity-session clock for all sleeves with BTC marks available at a fixed cutoff and √252 annualization. Weekend exposure must remain in the next interval.

Test calendar changes and annualization separately before attributing differences to trend rules. Under the same daily volatility, √365/√252 is about 1.20. That arithmetic gives no evidence of improved returns.

A target decided after session T can first execute at T+1 close under the existing study convention. Previously held positions earn T to T+1. New positions first earn T+1 to T+2. If a receipt misses the order cutoff, delay until the next executable close. Freeze treatment of superseded orders and unfilled sessions. Retain drift between trades, model both sides of switches consistently and avoid double-counting expenses already included in fund returns.

**Fixture gate.** Require deterministic agreement with the comparator on complete fixtures, plus expected failures for incomplete ratio intersections, duplicate timestamps, reordered bars, null targets with later rows, unfinalized marks, stale vintages and unavailable calendars. Include zero scores, tie and stress overrides, no-change drift, split and distribution dates, weekend BTC moves, early closes, DST, delayed publication and interrupted history. No live requests. Resolve all unexplained mismatches before performance work.

## 3. Preregister a small study

Freeze a versioned protocol and input hashes before viewing results. Record the economic hypothesis, candidate count, exact horizons, trend and volatility rules by asset, signs, thresholds, confirmation periods, tie and missing policy, instruments, execution, cost model, primary metric and benchmark. Specify exact split dates, warm-up, walk-forward folds, final holdout, sample exclusions and numerical acceptance margins before unsealing. These choices remain open pending data qualification. No outcome run while blank.

- Use chronological development and expanding validation windows. Prevent overlap of evaluation returns with training or tuning. Respect publication lags and point-in-time universes. Identify survivorship, revised data and proxy periods. Keep an untouched future window or forward shadow if no credible unseen sample remains. The viewed R7 holdout is already known.
- Start with static 60/30/10, a single moving-average rule, momentum only, regime only, unchanged v1.0.4 and a reduced-turnover comparator. Test a small declared set of alternatives. Record rejected variants and multiple comparisons. Avoid choosing the best isolated parameter.
- For momentum, compare directional trend alone with separate trend and volatility evidence. Test the sign of volatility by asset. For the matrix compare equal votes with equal economic families. Examine common denominators, rolling correlation, stress overrides, leave-one-family-out effects and participation. Publish counts and margins without probability claims. Keep slower economic context outside sizing.
- Lock one asset panel, sample, lag, reserve and costs for the four cells below. Estimate the two standalone changes versus baseline and the interaction D − B − C + A for each prespecified scalar metric. Check whether the joint improvement survives matched periods. Evaluate holdings in a separate experiment.

| Regime / momentum | Existing momentum | Candidate momentum |
|---|---|---|
| Existing regime | A · frozen comparator | B · momentum effect |
| Candidate matrix | C · matrix effect | D · combined |

## 4. Decide before shadow or release

Report net CAGR, volatility, Sharpe with explicit risk-free series, Sortino, Calmar, drawdown depth and recovery duration, downside capture, tail loss, turnover and holding periods. Include one-way turnover convention, cost ladder including 0/5/10 bps and a separately justified executable stress case. Test no-BTC-to-reserve, reserve sensitivity, regime and subperiod dependence, neighboring parameters, delayed fills and missed signals. Report sample sizes and uncertainty using a preregistered dependence-aware method.

**KEEP** if evidence is ambiguous, depends on one exceptional period or fails any predeclared drawdown, cost, robustness or implementation limit. **MODIFY** only for a documented, testable weakness with new validation evidence reserved. **REDESIGN** if core assumptions fail. An improvement must exceed the preregistered practical margin after costs, survive the independent window and justify any extra turnover versus the simplest adequate rule.

An accepted research result still requires separate approval for isolated shadow operation. Record dated inputs, eligibility, actual publication, signals, target deltas, missed sessions and simulated fills. No second production writer. Require separate approval for any release, historical reconstruction or change to instruments, rules or weights. Educational research only.
