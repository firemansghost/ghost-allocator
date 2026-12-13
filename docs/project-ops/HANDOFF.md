# HANDOFF

## Resume here · December 13, 2026

Use [current evidence](STATUS.md), [decisions](DECISIONS.md) and the [runbook](../ghostregime/RUNBOOK.md). Older GhostRegime tasks below are historical. PRs 200–202 are merged. Do not repeat recovery or deployment.

1. Recheck main, open PRs, exact heads and changed paths, Vercel alias and public session state. Review [#203](https://github.com/firemansghost/ghost-allocator/pull/203) and [#204](https://github.com/firemansghost/ghost-allocator/pull/204) separately. Require owner approval for merge. Workflow and Markdown-only paths qualify for [SKIP](../VERCEL_DEPLOYMENT_POLICY.md) with valid base evidence. Verify the observed result separately. A preview may build.
2. Leave the existing Tuesday–Saturday 03:30 and 12:30 UTC workflow and independent read-only monitor intact. Count eligible sessions, actual job times, publication identities, missing sessions and paid use. Four pairs observed. After ten, review morning-only operation if at least nine mornings published by 08:00 Central, all misses are accounted for, no integrity or paid-use breach occurred and holidays, early closes and recovery have been checked. Reassess earlier if a morning fails. No automatic schedule change.
3. For a missed session, check the workflow guard, actual execution, eligible session, provider outcome, today, health and exact historical row. Distinguish a valid carry-forward from a successful new publication. Stop on identity conflicts, partial writes, duplicate dates, unauthorized costs or unexpected deployments. Do not rerun the writer to resolve read lag. Recovery needs separate authorization.
4. After data-contract review, prepare GR2-2B source rights, exact endpoints and cost evidence for approval before acquisition. Keep legacy replay out of performance validation. Preserve frozen R7. No model execution or live instrument changes.
5. Track residual risks separately. Authenticated transport retries can repeat a request. Same-ref concurrency does not serialize every possible writer. Latest/history/meta writes are separate. Public readback alone cannot prove a complete history. Calendar coverage ends in 2027. Check scheduled workflow inactivity before extended maintenance gaps.

Keep other modules parked or maintenance-only. Use isolated branches and direct repository execution where available. Record any alternative test launcher and private fixture skips. No blanket permission expansion.

---

## Archived summary (2026-12-02 — GR2-1B.2 session-aware daily processing)
GR2-1A/GR2-1B.1 accepted. Live tip still **2026-12-01** / `ghostregime-v1.0.4`. GR2-1B.2 replaces four-day scheduled skip with completed US equity session eligibility, fixes zero-score schema truthiness, aligns cron to `30 3 * * 2-6`, and exposes session freshness beside calendar age. Model math unchanged. Draft PR only.

**Do not** merge, dispatch, or start GR2-1B.3 from this PR. First natural post-PR-200 scheduled run remains a separate observational checkpoint.

### Priorities at that time (superseded)
1. Independent review of GR2-1B.2 draft PR (session-aware refresh).
2. Observe first natural post-PR-200 scheduled run read-only when it occurs.
3. Keep deferred findings (backfill, Marketstack env cleanup, provider routing) out of scope until authorized.
4. GhostRegime remains **KEEP CURRENT** / `ghostregime-v1.0.4`. No R7/R8 / GhostMatrix / GhostMomentum.
5. Vercel path classification remains path-based; `lib/**`, `app/**`, `.github/workflows/**` + docs → **BUILD**.

---

## Last Session Summary (2026-09-08 — Vercel deployment verification semantics repaired)
Vercel V1 Ignored Build Step remains **WORKING AS DESIGNED**. Reporting contract repaired: expected path classification is not observed deployment.

- GitHub `Vercel: success` **alone is not** proof of a production build, READY, alias move, or serving artifact.
- After merge, verify deployment state / commit / target / production alias (and ignored-build logs when needed).
- Observed outcomes: **DEPLOYED** | **SKIPPED AS EXPECTED** | **FAIL-OPEN BUILD AS DESIGNED** | **STOP — DEPLOYMENT MISMATCH**.
- First Preview may fail-open BUILD when `VERCEL_GIT_PREVIOUS_SHA` is unavailable. Do not change the script to suppress that.
- Production serving commit may lag `main` after a docs-only skip. Exact current `main` must be verified at execution time. Historical #198 evidence (not a permanent current-state assertion): after #198, GitHub `main` was `9fc69bd…` while the production serving runtime remained `6db31a8…` (#197). That lag was correct because #198 was a docs-only SKIP.

No change to `scripts/vercel-ignore-build.sh`, allowlist, exit codes, or Vercel dashboard.

## Priority for Next Session
1. Keep current V1 allowlist and ignore-build script.
2. Always report `Vercel expected: BUILD` or `Vercel expected: SKIP`.
3. After merge, verify actual deployment state — do not equate a green Vercel check with production deployment.
4. `main` may be ahead of the serving runtime commit after a docs-only skip; do not call that stale production.
5. GhostYield remains **STABLE / OBSERVE** — do not initiate another scoring change without new evidence.
6. GhostRegime R7 remains closed / **KEEP CURRENT**.
7. GhostFlow score model remains unchanged.

---

## Last Session Summary (2026-09-06 — GhostYield headline-yield resolver complete)
**PR #197** merged as `6db31a86d8f65e26fc6bab1df9bb261ec5b680dc`. The previously open `currentYield` headline-yield Risk fallback defect is **RESOLVED**.

**Current headline-yield Risk contract**

- `currentYield` first when present.
- CEF Dist fallback when `currentYield` is absent.
- Option-income Dist fallback when `currentYield` is absent.
- No listed / structured BDC Dist or SEC fallback.
- No generic SEC fallback (cash / credit / preferred SEC-yield remains unmodeled).
- Display-yield hierarchy and Risk-yield hierarchy remain **separate**.

**Representative outputs (post-#197 snapshot, reference 2026-05-08)**

| Ticker | Risk | Notes |
|--------|------|-------|
| SGOV | 4 | unchanged |
| BXSL | 38 | BDC NAV Dist excluded |
| KIO | 92 | `currentYield` still wins |
| ARDC | 97 | CEF Dist |
| BRW | 95 | CEF Dist |
| JEPI | 34 | option Dist; Fit withheld |
| JEPQ | 60 | option Dist; Fit withheld |

Fit / Evidence presentation **unchanged from PR #195**. Static reference **2026-05-08**. No data refresh.

**Deployment:** merged to `main`; Vercel **success** for `6db31a8…`; live production `/income-factory` independently verified 2026-09-06 (scores above; JEPI/JEPQ Fit —; Evidence Clear/Qualified/Insufficient as before).

## Priority for Next Session
1. GhostYield evidence-gate architecture is **COMPLETE**.
2. Headline-yield resolver defect is **RESOLVED**.
3. GhostYield is in a **stability checkpoint** — do **not** initiate another scoring change without new evidence.
4. Possible later operational work (not this PR): consider wiring `test:ghostyield` into default CI; separate validator guardrails if warranted.
5. Future GhostYield **data** refresh remains a separate source / provenance workstream — do not combine with model changes.
6. SEC-yield fallback for cash / credit / preferred remains intentionally **not implemented and not authorized**.
7. GhostRegime R7 remains closed / **KEEP CURRENT** — do not reopen without a new gate.
8. GhostFlow score model remains untouched; do not change scores, artifacts, reference date, or Gate C casually.
9. Keep Vercel V1 allowlist conservative (`scripts/**` BUILD; unknown → BUILD). Report `Vercel expected: BUILD|SKIP` on every PR.

---

## Last Session Summary (2026-09-06 — GhostYield evidence-gate activation complete)
GhostYield semantic / model architecture sequence is **complete**:

- **PR #193** — deterministic semantic baseline characterization.
- **PR #194** — truthful snapshot / score disclosure (reference prominence; honesty about then-blended QA in Risk/Fit).
- **PR #195** — economic Risk/Fit + Evidence gate activation (merge `e05ee2e9b327d52a9e85c87237e27304d36ce2f3`).

**Current GhostYield contract**

- **Risk** = economic sleeve / investment risk only.
- **Fit** = economic model fit only (not a recommendation).
- **Evidence** = Clear / Qualified / Insufficient (deterministic from existing snapshot fields).
- **Insufficient** → Fit withheld from display; Risk remains visible with Evidence qualifier.
- **Data QA** remains separate snapshot-quality display.
- Static reference = **2026-05-08**; no live feeds; no candidate refresh in this sequence.

**Representative outputs (approved snapshot)**

| Ticker | Risk | Fit (computed) | Evidence | Display |
|--------|------|----------------|----------|---------|
| SGOV | 4 | 100 | Clear | Fit shown |
| JEPI | 28 | 100 internal | Insufficient | Fit — |
| JAAA | 30 | 94 internal | Insufficient | Fit — |
| ARDC | 85 | 64 | Qualified | Risk · Qual. |
| KIO | 92 | 64 | Qualified | Risk · Qual. |

**Deployment:** merged to `main`; Vercel **success** for `e05ee2e…`; live production `/income-factory` independently verified 2026-09-06 (Evidence column; JEPI Insufficient / Risk 28 / Fit —; reference 2026-05-08).

## Priority for Next Session
1. GhostYield evidence-gate architecture is **COMPLETE** unless a defect is found — do not reopen casually.
2. The `currentYield` headline-yield Risk fallback that was still open after #195 was later **resolved by PR #197** (see active 2026-09-06 closeout above).
3. Possible later operational work (not this PR): consider wiring `test:ghostyield` into default CI; separate validator guardrails if warranted.
4. Separate future GhostYield **data** refresh: sponsor docs / filings preferred; preserve nulls when unverified; secondary sources clearly labeled; **do not** combine with model changes.
5. GhostRegime R7 remains closed / **KEEP CURRENT** — do not reopen without a new gate.
6. GhostFlow score model remains untouched; do not change scores, artifacts, reference date, or Gate C casually.
7. Keep Vercel V1 allowlist conservative (`scripts/**` BUILD; unknown → BUILD). Report `Vercel expected: BUILD|SKIP` on every PR.

---

## Last Session Summary (2026-09-05 — docs truth cleanup Pass 2 + Vercel ACTIVE)
Documentation-only truth cleanup after:

- PR **#190** product-copy truth Pass 1 (complete)
- PR **#191** Vercel deployment hygiene (merged; Ignored Build Step **ACTIVE V1**; live SKIP/BUILD smokes passed 2026-09-05)

Pass 2 targets: GhostFlow current-state docs (**60 / 53 / 67** @ **2026-07-01**), Builder/Models sleeve docs (no active `convex_equity`), gold/commodities/USFR parity, Vercel policy activation wording, project-ops checkpoint.

GhostYield honesty / freshness-semantics that was “next” here is **closed** by PR **#193–#195** (see 2026-09-06 summary above).

**Vercel expected** reporting is required on every PR (`BUILD` or `SKIP`) per [CHECKS.md](./CHECKS.md) and [VERCEL_DEPLOYMENT_POLICY.md](../VERCEL_DEPLOYMENT_POLICY.md).

---

## Last Session Summary (2026-09-03 — GhostRegime R7D complete / KEEP CURRENT)
**R7 is closed.** Final R7D decision: **KEEP CURRENT** (confidence **MODERATE**). Production **P0_CURRENT** / **60/30/10** remains policy. Model remains `ghostregime-v1.0.4`. Existing VAMS unchanged. No allocation implementation is pending from R7D. No `MODEL_VERSION` bump. No refresh. No production write. No deployment required.

R7A → R7D complete. R7C evidence remains VALID (receipt SHA-256 `766d0c7418da5051c46538230504da09a10f09f45351eea30bbc1c6115d47af6`). Private results remain untracked. **R8 is not authorized** and was not triggered by R7.

Secondary future research only: turnover / execution efficiency; BTC dependence. Monitor only: Inflation regime; VAMS contribution; regime-target contribution. These classifications do **not** authorize implementation. Separate site-wide product-copy truth audit remains unrelated backlog.

## Priority for Next Session (GhostRegime)
1. Do **not** reopen R7 without demonstrated new evidence
2. Do **not** rerun R7C
3. Do **not** begin R8 unless a new explicit product gate is authorized
4. P0 remains production policy; model remains `ghostregime-v1.0.4`
5. No implementation is pending from R7D
6. Secondary research (turnover / BTC) and monitors (Inflation / VAMS / regime-target) remain research-only
7. Separate site-wide product-copy truth audit remains unrelated backlog
8. No model / persistence / providers / VAMS / allocation / workflow / GhostFlow changes from this checkpoint

---

## Last Session Summary (2026-09-02 — GhostRegime R7C complete / evidence reviewed)
R7C is complete. PR **#187** sealed runner `8c33c028b67b7b2bdbe97db07dc44d6781f5074b` merged as `04eff53e576d572b3e06b9c29c47173fbdf0c8a5`. The study was executed **exactly once** from that sealed commit. Result status **VALID**. Receipt SHA-256 `766d0c7418da5051c46538230504da09a10f09f45351eea30bbc1c6115d47af6`. Private results remain untracked. No result artifacts were committed.

R7C is evidence, not a product decision. Production **60/30/10** and `ghostregime-v1.0.4` are unchanged. No refresh. No production writes. No KEEP / MODIFY / REDESIGN.

## Priority for Next Session (GhostRegime)
1. Do **not** rerun R7C
2. Do **not** change candidates or methodology
3. Do **not** reopen R7A–R7C without a demonstrated defect
4. Subwindow `allocation_change_count` values are **not** window-specific and must be excluded from R7D
5. Next is **R7D** — a decision exercise using existing evidence
6. R7D does **not** require a new backtest by default
7. No production change has been authorized
8. Separate site-wide product-copy truth audit remains unrelated backlog
9. No model / persistence / providers / VAMS / allocation / workflow / GhostFlow changes from this checkpoint

---

## Last Session Summary (2026-09-02 — GhostRegime R7B1 merged / preregistration checkpoint)
R7A, R7A.1, R7B0, and R7B1 are complete. PR **#185** reviewed head `7ff4e1d5e3c3fdbb5f1b1488f8595b1b797c063a` merged as `fa139ac94507b7c86a88932023045e987b0c933a`. Research harness only. Production engine / 60/30/10 / `ghostregime-v1.0.4` unchanged. No refresh. No production writes.

**No candidate outcomes have been viewed.** No real frozen-panel CAGR, drawdown, Sharpe, Sortino, ranking, or winner exists. The study contract is preregistered before R7C.

Private snapshot `r7b0-20260902-210842Z` (manifest `bb68cdfbbfa854bfa7edeed226e42d2e5a1328e201bc821efcb43a274a63ca00`) remains gitignored. Validate-only evidence: hashes pass; 32 VIX extras preserved; BTC stale exactly `2017-02-28` / 1h; post-cutover parity **189 / 0 mismatches**; `infl_sat_score` nonzero = 0.

## Priority for Next Session (GhostRegime)
1. Do **not** reopen R7A / R7A.1 / R7B0 / R7B1 without real evidence of a defect
2. Do **not** alter the preregistered contract after viewing outcomes
3. No candidate outcomes have been viewed
4. Next substantive work is **R7C** — may run the preregistered frozen study once, when separately authorized
5. **R7C does not authorize production changes**
6. **R7D remains the explicit model/product gate**
7. Separate site-wide product-copy truth audit remains unrelated backlog
8. No model / persistence / providers / VAMS / allocation / workflow / GhostFlow changes from this checkpoint

---

## Last Session Summary (2026-09-02 — GhostRegime R6 final live closeout)
R6 is finished. R6A, R6B, and R6C are merged, deployed, and independently live-verified. Do not reopen R6A / R6B / R6C unless new evidence shows a real defect. Do not start R7 in this docs PR. Do not perform the separate site-wide product-copy truth audit here.

- **R6A** PR **#178** → `9eb143d5bdb58e3be2ade694efb4019b29a149eb` (display truth: half vs off, shared allocation formatting, Exposure / Vs 60/30/10).
- **R6B** PR **#180** → `ac76f49899e8e6aa57df5aa66cd0e1d6215de729` (evidence vs procedural resolution; Participation; evidence-only metrics; Resolved by… provenance).
- **R6C** PR **#182** → `cbf2b15ad79f022c1c47448c102e7fb4ad54c989`; residual PR **#183** → current production serving build `bac20952d43480e138de01586e2a296000d7bfdc` (Model mix / Model read / How to use this; mechanism language; final Drawdown Reality Check repair).

Model remains `ghostregime-v1.0.4`. The persisted row was **not** recomputed: `row_build_commit` is still `7e1bce227878e0901f4241a9c955e1d25bdeaf6b`. Public `/today` served the existing snapshot (`refresh_attempt = read`, `refresh_outcome = served_persisted_snapshot`, `persisted_snapshot_preserved = true`). Date `2026-09-01`, REFLATION, RISK ON, `risk_score +1`, `infl_score +1`, allocation **60/15/5 + 20 cash**, scales 1.0 / 0.5 / 0.5. Health OK and fresh (`age_days 1`). No R6 refresh.

Live evidence fixture unchanged from R6B. After PR **#183**, first SSR `/ghostregime` briefly embedded `cbf2b15…` while APIs already reported `bac20952…`; a later request converged. Observed server-rendered cache/revalidation behavior — not model staleness, not data loss, not a resolved bug, not a reason to refresh.

## Priority for Next Session (GhostRegime)
1. Next substantive GhostRegime work: **R7 — allocation research harness** (do not start it in this closeout; do not change **60/30/10** without research evidence and an explicit product/model decision)
2. Do **not** reopen R6A / R6B / R6C unless new evidence shows a real defect
3. Separate non-R6 backlog: **site-wide product-copy truth audit** (homepage / shared positioning; not a GhostRegime model defect; not this PR)
4. No model / persistence / providers / VAMS / allocation / workflow / GhostFlow changes from this closeout

---

## Last Session Summary (2026-09-02 — GhostRegime R6B live closeout)
R6B is complete: merged, deployed, and independently live-verified. PR **#180** (`fix(ghostregime): separate evidence from tie resolution`) reviewed head `8eaeb966eae5765d9005acfcb5a1cda96d4ec76f` → merge / production serving build `ac76f49899e8e6aa57df5aa66cd0e1d6215de729`. Production READY on that commit. No manual deploy. No GhostRegime refresh.

Model remains `ghostregime-v1.0.4`. The persisted row was **not** recomputed: `row_build_commit` is still `7e1bce227878e0901f4241a9c955e1d25bdeaf6b`. Public `/today` served the existing snapshot (`refresh_attempt = read`, `refresh_outcome = served_persisted_snapshot`, `persisted_snapshot_preserved = true`). Date `2026-09-01`, REFLATION, RISK ON, `risk_score +1`, `infl_score +1`.

Live UI: evidence vs procedural resolution is split. Risk Agreement 1/2, Participation 2/4, Confidence Low, Conviction 0, Evidence net 0/4, Resolved by SPY TR21 tie-break. Inflation Agreement 2/4, Participation 4/4, Confidence Medium (exact 0.65), Conviction 0, Evidence net 0/4, Resolved by PDBC TR21 tie-break. Regime Conviction 0; Primary driver Tie / both axes weak; Crowded false. Top Drivers are evidence-only; tie-breaks remain in Nerd Mode / persisted provenance. `/health` OK and fresh (`age_days 1`). Replay model-field diffs 0; no-tie parity 0. Brief SSR revalidation wrinkle: first `/ghostregime` HTML briefly embedded prior serving-build `9eb143d5…` while `/today` already reported `ac76f498…`; later request after `revalidate: 60` was correct. Not model staleness. **R6C was not implemented.**

## Priority for Next Session (GhostRegime)
1. R6C product implementation gate
2. Replace Hold now vocabulary
3. Replace Actionable read vocabulary
4. Replace What to do now vocabulary
5. Remove “should actually hold”
6. Remove unsupported train-wreck / market-timing efficacy claims
7. Align page / How It Works / glossary / share-copy terminology
8. Preserve R6A/R6B semantics
9. No model / persistence / providers / VAMS / allocations / 60/30/10 changes

---

## Last Session Summary (2026-09-02 — GhostRegime R6A live closeout)
R6A is complete: merged, deployed, and independently live-verified. PR **#178** (`fix(ghostregime): make R6A display semantics truthful`) reviewed final head `45becfdb7746a64dcd79649979085b9bed3b4ce4` → merge / production serving build `9eb143d5bdb58e3be2ade694efb4019b29a149eb`. Production READY on that commit. No manual deploy. No GhostRegime refresh.

Model remains `ghostregime-v1.0.4`. The persisted row was **not** recomputed: `row_build_commit` is still `7e1bce227878e0901f4241a9c955e1d25bdeaf6b`. Public `/today` served the existing snapshot (`refresh_attempt = read`, `refresh_outcome = served_persisted_snapshot`, `persisted_snapshot_preserved = true`). Date `2026-09-01`, REFLATION, RISK ON, targets 60/30/10, scales 1.0 / 0.5 / 0.5, actuals 60/15/5 + 20 cash.

Live UI: sleeve brake Stocks full / Gold half / BTC half; Actionable Read `BTC half → +5% cash • Gold half → +15% cash` (false `BTC off` gone); Exposure is the default allocation view; Vs 60/30/10 is the secondary full-risk toggle; mix stays coherent. `/health` OK and fresh (`age_days 1`). **R6B and R6C were not implemented.** Coverage / tie-break-as-evidence / Hold now copy remain the approved later scope.

## Priority for Next Session (GhostRegime)
1. R6B product implementation gate
2. Evidence vs procedural resolution separation
3. Rename Coverage → Participation
4. Exclude both tie-break receipts from evidence metrics
5. Retain tie-break provenance as a separate “Resolved by…” presentation
6. Update Agreement / Participation / Confidence / Conviction / Crowded / Primary Driver / Top Drivers / Compare consistently
7. No threshold retuning
8. No model / persistence / version / provider / VAMS / allocation changes
9. R6C remains later

---

## Last Session Summary (2026-09-02 — GhostRegime R5B live closeout)
R5B is fully complete and closed. PR **#176** merged as `7e1bce227878e0901f4241a9c955e1d25bdeaf6b` (reviewed head `9107a6e…`). Production is READY on that exact commit. Effective model is `ghostregime-v1.0.4`.

The new v1.0.4 namespace began empty. Immediately after deploy, `/today` and `/health` were `NOT_READY` by design (fail-closed, not data loss). The engine was already `ghostregime-v1.0.4` before seeding, so no stale Vercel model-version override was masking the repo default. Exactly one controlled first refresh: [33652482469](https://github.com/firemansghost/ghost-allocator/actions/runs/33652482469) (`computed_and_persisted`). No historical rewrite and no v1.0.3 → v1.0.4 copy.

Persisted row: `date 2026-09-01`, `run_date_utc 2026-09-02`, `regime REFLATION`, `risk_regime RISK ON`, `risk_score +1`, `infl_core_score 0`, `infl_sat_score 0`, `infl_total_score_pre_tiebreak 0`, `infl_tiebreaker_used true`, `infl_score +1`. **P1** present (`pdbc` +1). **P2** absent (no Commodity satellite receipt). **P3** fired and emitted truthful ordinary `infl_tiebreak` (`Inflation tie-breaker (PDBC TR21)`, +1, `source: PDBC TR21; rule: GTE_ZERO`). Allocations / VAMS / 60/30/10 unchanged. Flip Watch `NONE` is expected on the first v1.0.4 row. Yahoo handled the Stooq browser challenge for all eight core ETFs; Marketstack unused. Public `/today` persisted 200; `/health` OK and fresh (`age_days 1`). Immediate workflow health check was clean.

**Next: R6 — UI truth READ-ONLY PRODUCT AUDIT / DECISION GATE.** R6 implementation is **not** authorized.

## Priority for Next Session (GhostRegime)
1. R6 UI truth — READ-ONLY PRODUCT AUDIT / DECISION GATE
2. Inspect actual live UI and current `ui.ts` / page-copy / components
3. Quantify each known R6 issue before authorizing implementation
4. Separate source facts, UI semantics, model inputs, and presentation choices
5. Do not alter model, thresholds, R4, P1/P2/P3, VAMS, allocations, providers, workflows, or GhostFlow
6. Do not change 60/30/10
7. Only after Bobby explicitly approves an R6 option should implementation begin

---

## Last Session Summary (2026-09-02 — GhostRegime R5A live closeout)
R5A is fully complete and closed. PR **#174** merged as `f03c20b6707f61f7af842c28ecb01afb6f29a785`. Production is READY on that exact commit. Model remains `ghostregime-v1.0.3`. No model-version bump, no new Blob namespace, no historical rewrite, no forced refresh.

September 1 scheduled run [33488935024](https://github.com/firemansghost/ghost-allocator/actions/runs/33488935024) succeeded on the no-fetch path (`scheduled_served_persisted_no_fetch`, still-fresh `2026-08-28` snapshot). September 2 scheduled run [33606515025](https://github.com/firemansghost/ghost-allocator/actions/runs/33606515025) was the first genuine natural post-R5A recompute (`scheduled_recomputed_and_persisted`). Persisted row: `date 2026-09-01`, `run_date_utc 2026-09-02`, `regime REFLATION`, `risk_regime RISK ON`, `risk_score +1`, `infl_core_score 0`, `infl_sat_score +1`, `infl_score +1`, `row_build_commit` / `row_engine_version` = `f03c20b…` / `ghostregime-v1.0.3`.

Truthful Commodity receipt: key `satellite_commodity_nowcast_basket_(energy+metals)`, label `Commodity proxy (PDBC TR21)`, vote +1 Inflation, note includes `source: PDBC TR21`. No fake Freight alias. Yahoo handled the Stooq browser challenge for all eight core ETFs; Marketstack unused. Current public `/today` is persisted `2026-09-01` REFLATION; `/health` OK and fresh (`age_days 1`). Immediate post-write `WARN LATEST_ROW_OLD` is an observed timing/consistency wrinkle, not a production failure.

Bobby **explicitly authorized R5B**. It is already implemented locally on `model/ghostregime-r5b-remove-p2` (`75be5228c7fe60d255ecb05afb5ec57b7c080177`). **NOT pushed. NO PR. NOT deployed.** Do not describe R5B as live.

## Priority for Next Session (GhostRegime)
1. Merge this R5A docs closeout
2. Update the local R5B branch onto the new main
3. Confirm no conflict / unexpected diff
4. Rerun appropriate validation
5. Push / open the R5B PR
6. Independently review the actual GitHub diff
7. Only then consider `ghostregime-v1.0.4` rollout
8. v1.0.4 new namespace requires a controlled first refresh after deployment
9. R6 remains gated
10. 60/30/10 and VAMS remain frozen

---

## Last Session Summary (2026-08-31 — GhostRegime R5A satellite containment)
Bobby **explicitly authorized R5A only**. Implemented locally on `fix/ghostregime-r5a-satellite-containment`. **R5A AUTHORIZED / IMPLEMENTED LOCALLY — PR review pending.** Not live.

R5A is behavior-neutral satellite correctness / provenance containment: semantic fallback guard (one-hop), truthful Commodity = PDBC TR21 receipts, as-of-safe PDBC Commodity calculation. No `MODEL_VERSION` bump. No forced refresh. No new satellite sources. Historical Blob rows untouched.

**R5B — Commodity/PDBC model decision is NOT authorized.** Do not remove the PDBC TR21 Commodity satellite. Do not change satellite score math, thresholds, weights, TTL, decay, cap, or tie-break.

**Next: review / deploy / verify R5A.** Do not automatically begin R5B.

## Priority for Next Session (GhostRegime)
1. Review / deploy / verify R5A if the local commit is accepted
2. R5B remains gated and is **NOT authorized**
3. R6 remains gated
4. 60/30/10 and VAMS remain frozen
5. GhostFlow remains separate

---

## Last Session Summary (2026-08-31 — GhostRegime R4 live)
R4 Option A is complete, merged, deployed, and independently verified. PR **#172** merged as `80a09a7ef52f686d086697641da447737c3f6580`. Production is READY on that exact commit.

Flip Watch is now truthful transition telemetry. It does not delay regime or allocations. Model version stays `ghostregime-v1.0.3`; no Blob namespace reset. The current persisted row remains the prior valid R3 snapshot by design (`date 2026-08-28`, `row_build_commit c19ccdc…`, `flip_watch_status NONE`). No forced refresh. Public `/today` HTTP 200 persisted INFLATION; `/health` OK and fresh. Live methodology matches the telemetry contract. The next ordinary scheduled refresh will naturally exercise post-R4 Flip Watch status if a regime transition exists. Allocations / VAMS / satellites / providers / 60/30/10 unchanged.

**Next: R5 — satellite cleanup forensic audit.** R5 implementation is **NOT authorized**.

## Priority for Next Session (GhostRegime)
1. **R5 satellite cleanup — READ-ONLY AUDIT FIRST**
2. Do not implement R5 without Bobby authorization
3. R6 remains gated
4. 60/30/10 and VAMS remain frozen
5. GhostFlow remains separate

---

## Last Session Summary (2026-08-31, GhostRegime R4 Flip Watch telemetry truth)
Bobby **explicitly authorized R4 Option A** (keep telemetry, fix truth/logic). Baseline `main` `5dc578eddccaf6ab060eb470ba50c39a6ec27ced` (PR **#171**). Implemented locally on `fix/ghostregime-r4-telemetry-truth`. **AUTHORIZED / IMPLEMENTED LOCALLY — PR review pending.** Not live.

Flip Watch now compares the current final regime to the prior unique persisted trading snapshot and emits `NONE` / `REGIME_CHANGE` / `STRONG_FLIP`. It does not delay regime or allocations. Wall-clock `daysSinceLastFlip` and unused `shouldApplyFlip()` are gone. Legacy `BREWING` / `PENDING_CONFIRMATION` remain readable. Model version stays `ghostregime-v1.0.3`. Allocations / VAMS / satellites / 60/30/10 / R2 public-read containment unchanged.

**Next: R5 — satellite cleanup.** R5 is **NOT authorized**.

## Priority for Next Session (GhostRegime)
1. R4 PR review / merge if Bobby wants it published
2. **R5 — satellite cleanup** only if Bobby explicitly authorizes it
3. Do not implement R5/R6, and do not change 60/30/10 or VAMS
4. GhostFlow remains separate

---

## Last Session Summary (2026-08-31, GhostRegime R3 C1 live rollout)
GhostRegime R3 C1 is fully live. PR **#170** merged as `c19ccdcad4934d635fd39dc3d8b2708dc0e03ce0`. Production deployment was verified on that merge commit.

Stale Vercel `NEXT_PUBLIC_GHOSTREGIME_MODEL_VERSION = ghostregime-v1` was removed and production was redeployed. Effective live version is `ghostregime-v1.0.3`. The versioned Blob namespace initially had no latest — expected namespacing, not data loss. Old `ghostregime-v1` history was not deleted. No historical rewrite or backfill.

Manual force run [33393949114](https://github.com/firemansghost/ghost-allocator/actions/runs/33393949114) succeeded (`computed_and_persisted`). Current row: `date 2026-08-28`, `regime INFLATION`, `row_engine_version` / `engine_version = ghostregime-v1.0.3`, `row_build_commit` / `build_commit = c19ccdc…`, `data_source = persisted`. Live C1 receipts: PDBC +1, TIP/IEF −1, TLT +1 Inflation, UUP −1 Disinflation, satellite +1; core 0 / sat +1 / final +1. `/health` OK and fresh. Yahoo handled the Stooq browser challenge; Marketstack was not used. Observation: new namespace `flip_watch_status = NONE` (R4, not this closeout). Allocations / VAMS / satellites / 60/30/10 unchanged.

**Next: R4 — Flip Watch product gate.** Decide policy before code. R4 is **not** authorized for implementation.

## Priority for Next Session (GhostRegime)
1. **R4 Flip Watch product gate** — decide policy before code
2. Do not implement R4 until Bobby explicitly authorizes the chosen behavior
3. R5/R6 remain gated
4. Do not change 60/30/10 or VAMS
5. GhostFlow remains separate

---

## Last Session Summary (2026-08-30, GhostRegime R3 C1 inflation semantics)
R3 baseline: `b8b1bf6d71f5f661a91403560b728222916e9b0e`. Bobby **explicitly authorized R3 C1**. Implementation PR: **#170**. Inflation core uses one scalar convention (+1 inflationary / −1 disinflationary). TLT/UUP numeric signs are implemented; economic interpretation and thresholds are unchanged. PDBC/TIP, satellites, Flip Watch, VAMS, allocations, 60/30/10, provider routing, and R2 persisted-only public reads are unchanged. No historical backfill.

R3 implementation is complete; live activation remains pending controlled rollout. Repository default is `ghostregime-v1.0.3`. As of the PR **#170** review, live public `/api/ghostregime/today` reported `engine_version = ghostregime-v1` and `row_engine_version = ghostregime-v1` — an effective stale override older than the R3 default. The exact Vercel env value was not read from a file. Correct or remove `NEXT_PUBLIC_GHOSTREGIME_MODEL_VERSION` before the R3 force refresh, then verify the live effective version.

**Next: R3 controlled production rollout.** R4 remains separately gated and is **not** authorized.

## Priority for Next Session (GhostRegime)
1. **R3 controlled production rollout** — do not begin R4
2. Do not implement R4/R5/R6, and do not change 60/30/10 or VAMS
3. GhostFlow: ordinary source monitoring only

---

## Last Session Summary (2026-08-30, GhostRegime R2 operational containment)
R2 baseline: `49c622cbf81d86357d80b2ec25cfb97d66db71e9`. Ordinary public `/today` is persisted-only (no provider fetch). `debug` / `force` / `refresh=scheduled` remain compute-capable and share `GHOSTREGIME_CRON_SECRET`. Failed compute does not re-fetch for diagnostics. Provider routing and Marketstack guard unchanged.

Canonical suite: **29 files** via `npm run test:ghostregime`. New: `r2OperationalContainment.test.ts`.

R3 is **not** authorized by R2. R4/R5/R6 untouched. 60/30/10 frozen. Decision recorded in `DECISIONS.md` (read/compute separation). **Next: R3 — inflation semantics product gate.** Do not start R3 in this thread.

## Priority for Next Session (GhostRegime)
1. **R3** only if Bobby explicitly authorizes inflation-sign / model-version policy
2. Do not implement R4/R5/R6, and do not change 60/30/10 or VAMS
3. GhostFlow: ordinary source monitoring only

---

## Last Session Summary (2026-08-30, GhostRegime R1 test foundation)
R1 baseline: `0d8f4c90126ee8185da770f103c9a658c63d7ad4`. Canonical command: `npm run test:ghostregime` (`scripts/ghostregime/run-tests.ts`, **28 files**). `npm test` now runs the complete GhostRegime deterministic suite plus existing GhostFlow. `verify:ghostregime` is build + lint + that same suite.

New / R1-owned tests:
- **Stable:** `r1Invariants.test.ts` — classifyRegime zero behavior; 60/30/10 and INFLATION 15% / DEFLATION 30% gold policy; allocation sum; VAMS scales 0/0.5/1; live-like core 0 + sat +1; local C1 math; seed output-history-only header check.
- **R3 characterization:** current PDBC/TIP Inflation vs TLT/UUP Disinflation labels while TLT/UUP +1 still add to the scalar.
- **R4 characterization:** `detectFlipWatch` PENDING / negative days / STRONG / BREWING; `shouldApplyFlip` in isolation (not an engine-use proof); stress helper RISK ON → RISK OFF.
- **R5 characterization:** commodity vote; Freight fallback name match; Truflation fallback-name mismatch; Freight keeps Freight semantics on commodity value.
- **R6 characterization:** vote-0 receipts are a side not Neutral; coverage = non-neutral count; `formatScaleLabel` helper only.
- **R2:** no new test. Public GET / anonymous debug / error-path double-fetch deferred (no clean seam without production changes). Scheduled no-fetch remains in existing `scheduledRefreshEngine.test.ts`.

R3/R4/R5 still gated. 60/30/10 still frozen. No `DECISIONS.md` entry (test-runner choice only). **Next: R2 — operational containment.** Do not start R2 in this thread.

## Priority for Next Session (GhostRegime)
1. **R2** — operational containment
2. Do not implement R3/R4/R5/R6, and do not change 60/30/10 or VAMS
3. GhostFlow: ordinary source monitoring only

---

## Last Session Summary (2026-08-30, GhostRegime R0 forensic complete)
R0 baseline: `019aa383d595c1f775885d1db270c985f8f993d5`. No tracked R0 analysis changes. Canonical record: [R0_FORENSIC_AUDIT_2026-08-30.md](../ghostregime/R0_FORENSIC_AUDIT_2026-08-30.md). Parent audit: [AUDIT_2026-08-30.md](../ghostregime/AUDIT_2026-08-30.md).

**Evidence classification warning:** reconstructed 2017–2025 C0/C1 results are **current-code replay**, not historical production behavior. Seed-era C1 cannot be called production impact.

Main numerical results:
- Seed overlap: **769 / 1,990 = 38.6%** regime match.
- Post-cutover persisted: **130 / 133 = 97.7%** regime match (Yahoo/CBOE vintage caveat; 2026-08-28 miss is risk-axis, not C1).
- Current-code C1: **471 / 2,280 = 20.7%** regime changes; 118 episodes; longest 25 days; median 2 days.
- **295 / 471** GOLDILOCKS ↔ REFLATION (same 60/30/10); **176 / 471** INFLATION ↔ DEFLATION (gold 15% ↔ 30%). VAMS actuals differ **168 / 2,280** days; max sleeve delta gold/cash 15 pp, stocks/BTC 0 pp. Not a backtest.
- Persisted-receipt C1: **9 / 125** regime changes; **8 / 9** target-equivalent; **1** target change on **2026-02-27**. Live 2026-08-28 stays `core 0 / sat +1 / final +1`.
- Satellites: sat decides axis/regime on **166** reconstructed days; PDBC TR63+TR21 both active **1,298** (same direction **1,040**).
- Stress: **78** reconstructed triggers; **0** reconstructed or persisted RiskOn / RISK-OFF clashes.
- Flip Watch: **13** persisted PENDING; **12 / 13** already new regime/targets; `daysSinceLastFlip` replay **−3313 to 0**.

High-confidence findings: improve-in-place still justified; TLT/UUP signs inconsistent; live one-day C1 is a no-op; Flip Watch is telemetry; commodity satellite is material; no stored stress-axis incident; 60/30/10 stays frozen.

Roadmap remains intact. **Next step: R1 — canonical GhostRegime test foundation.**

R1 boundary: build `test:ghostregime` and characterization seams. Do **not** install failing tests for R2 desired behaviors, and do **not** encode those current defects as permanent invariants. R2 targets (no public-GET provider fetch; anonymous debug cannot reach paid fallback; error path performs no duplicate fetch) become authoritative in R2. Neutral receipt labels and coverage semantics are R6 product-truth items, not current R1 invariants.

Explicit later gates (unchanged):
- **R3** — inflation-sign / model-version policy; Bobby approval required
- **R4** — Flip Watch telemetry vs real confirmation; undecided
- **R5** — satellite cleanup / PDBC dual-horizon / fallback names; not a removal decision
- **R7** — allocation research; **R8** only if evidence + separate product decision

Do not modify `DECISIONS.md` for R0. The 2026-08-30 remediation-sequencing decision remains controlling.

GhostFlow three-family receipt-backed refresh remains complete and separate (summary below). Ordinary GhostFlow source monitoring is not displaced by this GhostRegime checkpoint.

## Priority for Next Session (GhostRegime)
1. **R1** — canonical complete GhostRegime test command and characterization foundation
2. Do not implement R2/R3/R4/R5/R6, and do not change 60/30/10 or VAMS
3. Keep R2 operational targets and R6 UI-truth defects as characterization / deferred tests, not fake current invariants
4. GhostFlow: ordinary source monitoring only (do not start a new architecture project)

---

## Last Session Summary (2026-08-30, GhostRegime audit checkpoint)
`main` baseline: `519092ea1a7de384df4b74d833a8c937f6210f9a`. Production was READY on that commit. Persisted GhostRegime snapshot was computed under `d9473b02a5eb28df313378dd800c3473200f74c8` with no GhostRegime code changes since. **Verdict: IMPROVE IN PLACE** — do not rebuild. Canonical record: [AUDIT_2026-08-30.md](../ghostregime/AUDIT_2026-08-30.md).

Core findings (details in the audit; do not treat this list as a fix list):
- Inflation core sums PDBC/TIP (positive = Inflation) with TLT/UUP (positive = Disinflation). Internal sign inconsistency. Observed 2026-08-28 live regime would not necessarily change from a one-day correction because satellite was `+1`. Historical impact unknown.
- Flip Watch is telemetry/status, not a transition gate (`shouldApplyFlip()` unused; allocations apply immediately; live `PENDING_CONFIRMATION` with INFLATION targets already active). `daysSinceLastFlip` is not durable flip history.
- Stress override can force RISK OFF without recomputing `riskAxis` — characterization item, not a proven historical failure.
- Satellites: commodity basket is the live production satellite; others are stubs. Satellite decided the observed inflation axis (`core 0 / sat +1 / final +1`).
- Public `/api/ghostregime/today` reads can fetch providers; scheduled refresh can skip fetch. `debug=1` is not secret-protected. Error path can fetch again. Marketstack remains ALLOW-gated; anonymous traffic could reach paid fallback during an emergency ALLOW window.
- UI truth issues: “Hold now,” `% of Max`, headline rounding, BTC half-size shown as “off,” coverage = non-neutral not availability, neutral receipts stored as a side, vocabulary overload.
- Tests are fragmented; `npm test` is not the full GhostRegime suite.
- 60/30/10 full-risk baseline is an intentional policy assumption influenced by Darius Dale / 42 Macro. GhostRegime has not independently established optimality. **Out of scope for R0–R6 unless Bobby reopens it.**

Approved roadmap: docs checkpoint (this) → **R0 forensic replay** → R1 `test:ghostregime` → R2 operational containment → R3 inflation-sign (only after R0 + Bobby approval) → R4 Flip Watch product gate (A telemetry vs B real confirmation; undecided) → R5 satellite cleanup → R6 UI truth → R7 allocation research → R8 redesign only if R7 + separate product decision.

**Immediate next step: R0 — read-only forensic GhostRegime model-impact audit.** Do not begin methodology, provider, UI, allocation, or GhostFlow work in that thread unless Bobby explicitly expands scope.

Gates: no inflation-sign production change before R0 review; no real Flip Watch confirmation without a separate decision; no satellite score expansion; no VAMS / regime-threshold / sleeve changes; no Builder / Model Portfolio / GhostFlow mixing; no score/model change hidden inside a UI or provider PR.

GhostFlow three-family receipt-backed refresh remains complete and separate (summary below). Ordinary GhostFlow source monitoring is not displaced by this GhostRegime checkpoint.

## Priority for Next Session (GhostRegime)
1. **R0** — read-only historical replay / characterization per [AUDIT_2026-08-30.md](../ghostregime/AUDIT_2026-08-30.md)
2. Do not correct inflation signs, Flip Watch, satellites, providers, UI, tests, or allocations in R0
3. Keep 60/30/10 and VAMS thresholds unchanged
4. GhostFlow: ordinary source monitoring only (do not start a new architecture project)

---

## Last Session Summary (2026-08-30, first three-family receipt-backed refresh complete)
`main` baseline: `c3310b489b7d145b67d5ca1bf842dd021f97c373` (PRs **#140–#164** merged). Phase 1 receipts are implemented **and** the first full prospective three-family receipt-backed production refresh is complete. All three candidate-enabled families now have at least one prospective receipt:
- Long-End `treasuryLongEndIncomeLens` — `asOf` **2026-08-27** (PR **#162**) + receipt
- Treasury Futures `treasuryFuturesPositioningProxy` — `asOf` **2026-08-25** (PR **#163**) + receipt
- Systematic `systematicFlowProxy` — `asOf` **2026-08-25**, Mapping-A display **83** (PR **#164**) + receipt
Research Composite Systematic remains **MOCK 62**. Scores/reference/`publicSignalCount` unchanged. Receipt = verified transition evidence, **not** approval; Git merge remains acceptance boundary. Same-date / `revision_review_required` / automation remain blocked. **Next work is ordinary source monitoring, not new architecture.**

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 SDMX transport merged (PR **#143–#144**).
- Candidate-generation architecture / mapping / mappers / generator / policy merged (PRs **#145–#149**).
- PR C1 promotion dry-run merged (PR **#150**).
- PR C2 promotion writer merged (PR **#151**).
- First production promotion merged (PR **#152**) — Long-End Board-native.
- Post-Long-End docs checkpoint merged (PR **#153**).
- Second production promotion merged (PR **#154**) — Treasury Futures automated.
- Post-Treasury Futures docs checkpoint merged (PR **#155**).
- Third production promotion merged (PR **#156**) — Systematic automated; three-family milestone complete.
- Three-family docs checkpoint merged (PR **#157**).
- Phase 1 promotion receipt policy/design authorized (PR **#158**).
- Phase 1 receipt R1 pure core merged (PR **#159**).
- Phase 1 receipt R2 writer/CLI merged (PR **#160**).
- Receipt docs/completion checkpoint merged (PR **#161**).
- First prospective receipt-backed Long-End refresh merged (PR **#162**) — `2026-08-27`.
- First prospective receipt-backed Treasury Futures refresh merged (PR **#163**) — `2026-08-25`.
- First prospective receipt-backed Systematic refresh merged (PR **#164**) — `2026-08-25` / display **83**.
- Receipt command: `npm run ghostflow:record-promotion-receipt -- --envelope <exact-path>` (dry-run); `--write` for sidecar.
- Same-date promotion blocked; automatic promotion blocked.
- Systematic score wiring / v1.0c blocked.
- Breadth / Gate C blocked; no VIX wiring.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. **Ordinary source monitoring** — wait for newer official observations; do not start another architecture project merely because this cycle completed
2. When ready: `npm run ghostflow:refresh-report` → generate/review/promote/receipt/PR per family if newer valid data exists
3. Do **not** manufacture updates; do **not** promote same-date changes
4. Same-date / `revision_review_required` promotion remains blocked (receipt history does not unlock this)
5. Automatic promotion / automatic candidate PR creation / workflow automation remain blocked
6. Systematic score wiring / v1.0c remains blocked
7. Breadth authorization remains separate and blocked; do not wire VIX or Gate C
8. Historical receipt backfill remains blocked

## Open Questions
- Same-date mapped-payload promotion policy? (still blocked; beginning of durable prospective receipt history exists, but still needs a **separate** explicit product/policy decision)
- Optional future: adapter emission of defensible CFTC/Board `sourcePublishedAt`?
- Systematic score wiring / v1.0c product approval (still blocked)?
- Breadth licensed-source path still blocked pending authorization?

---

## Archive — Phase 1 promotion receipts complete (2026-08-27)
`main` baseline: `f04c456fe1ae48d9dc9b90ac232fc4e678cfd737` (PRs **#140–#160** merged). Phase 1 **verified promotion receipts are complete**: PR **#158** policy/design; PR **#159** R1 pure core; PR **#160** R2 writer/CLI. Receipt workflow is live for future promotions. `--apply` still writes one production artifact only; receipt writer writes receipt sidecar only; receipt failures retry receipt command only. Receipt is transition evidence, **not** approval; Git merge remains acceptance boundary. Prospective only — no historical backfill; no same-date unlock; no automation. Scores/reference unchanged. **Receipt mechanism completed but not yet exercised on a live three-family refresh.**

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 SDMX transport merged (PR **#143–#144**).
- Candidate-generation architecture / mapping / mappers / generator / policy merged (PRs **#145–#149**).
- PR C1 promotion dry-run merged (PR **#150**).
- PR C2 promotion writer merged (PR **#151**).
- First production promotion merged (PR **#152**) — Long-End Board-native.
- Post-Long-End docs checkpoint merged (PR **#153**).
- Second production promotion merged (PR **#154**) — Treasury Futures automated.
- Post-Treasury Futures docs checkpoint merged (PR **#155**).
- Third production promotion merged (PR **#156**) — Systematic automated; three-family milestone complete.
- Three-family docs checkpoint merged (PR **#157**).
- Phase 1 promotion receipt policy/design authorized (PR **#158**).
- Phase 1 receipt R1 pure core merged (PR **#159**).
- Phase 1 receipt R2 writer/CLI merged (PR **#160**).
- Receipt command: `npm run ghostflow:record-promotion-receipt -- --envelope <exact-path>` (dry-run); `--write` for sidecar.
- Same-date promotion blocked; automatic promotion blocked.
- Systematic score wiring / v1.0c blocked.
- Breadth / Gate C blocked; no VIX wiring.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. Use complete receipt path on the **next legitimate newer-date production promotion** — do not manufacture a promotion merely to create a receipt
2. Do **not** unlock same-date / `revision_review_required` merely because receipt infrastructure exists (prospective Phase 1; no historical receipts for #152 / #154 / #156)
3. Automatic promotion / automatic candidate PR creation / workflow automation remain blocked
4. Systematic score wiring / v1.0c remains blocked
5. Breadth authorization remains separate and blocked; do not wire VIX or Gate C
6. Historical receipt backfill remains blocked

## Open Questions
- Same-date mapped-payload promotion policy? (still blocked; needs durable prospective receipt history before separate future decision)
- Optional future: adapter emission of defensible CFTC/Board `sourcePublishedAt`?
- Systematic score wiring / v1.0c product approval (still blocked)?
- Breadth licensed-source path still blocked pending authorization?

---

## Archive — Phase 1 promotion receipt policy (2026-08-27)
`main` baseline for this checkpoint: `e4dc0e9f043bcdd3d8987ab4f135c2780a2a92d6` (PRs **#140–#157**). Three automated candidate families remain production-live. **Next architecture milestone selected:** Phase 1 **verified promotion receipt** — policy/design authorized; implementation **not** done. Receipt is transition evidence (post-apply sidecar), **not** approval. Existing `--apply` stays one production write; future receipt command is separately retryable, deterministic (no wall-clock fields), Git-tracked in the same human data PR, prospective-only (no backfill). Same-date promotion, automation, Systematic v1.0c, breadth/Gate C/VIX remain blocked.

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 SDMX transport merged (PR **#143–#144**).
- Candidate-generation architecture / mapping / mappers / generator / policy merged (PRs **#145–#149**).
- PR C1 promotion dry-run merged (PR **#150**).
- PR C2 promotion writer merged (PR **#151**).
- First production promotion merged (PR **#152**) — Long-End Board-native.
- Post-Long-End docs checkpoint merged (PR **#153**).
- Second production promotion merged (PR **#154**) — Treasury Futures automated.
- Post-Treasury Futures docs checkpoint merged (PR **#155**).
- Third production promotion merged (PR **#156**) — Systematic automated; three-family milestone complete.
- Three-family docs checkpoint merged (PR **#157**).
- **Phase 1 promotion receipt policy/design** authorized (this checkpoint); coding not started.
- Same-date promotion blocked; automatic promotion blocked.
- Systematic score wiring / v1.0c blocked.
- Breadth / Gate C blocked; no VIX wiring.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. Implement Phase 1 receipt per [PROMOTION_RECEIPT_PHASE1_DESIGN.md](../ghostflow/PROMOTION_RECEIPT_PHASE1_DESIGN.md) (R1 then R2) — do not change `--apply` single-write semantics
2. Same-date / `revision_review_required` promotion policy remains blocked
3. Automatic promotion / automatic candidate PR creation / workflow automation remain blocked
4. Systematic score wiring / v1.0c remains blocked
5. Breadth authorization remains separate and blocked; do not wire VIX or Gate C
6. Do not invent historical receipt backfill for #152 / #154 / #156

## Open Questions
- Same-date mapped-payload promotion policy? (still blocked; needs prospective receipts first for future design)
- Optional future: adapter emission of defensible CFTC/Board `sourcePublishedAt`?
- Systematic score wiring / v1.0c product approval (still blocked)?
- Breadth licensed-source path still blocked pending authorization?

---

## Archive — three-family promotion milestone (2026-08-27)
`main` is `fdcf74d6d1ba7d9b42c3d4d23049bb1856548d38` (PRs **#140–#156** merged). All three current automated candidate families are now production-live via the human-reviewed promotion workflow:
- Long-End Board H.15: `asOf` **2026-08-25** (PR **#152**)
- Treasury Futures CFTC: `asOf` **2026-08-18** (PR **#154**)
- Systematic CFTC: `asOf` **2026-08-18**, Mapping-A display **79** (PR **#156**)
Research Composite Systematic input remains MOCK **62**. Scores / reference / `publicSignalCount` unchanged. Promotion writer remains explicit / manual / human-reviewed; no history / receipts / automation. Systematic test/date-lock hardening completed in PR **#156**. Do not automatically nominate another production artifact; remaining gates are separate product/policy decisions (Systematic v1.0c score wiring, same-date promotion, history/receipts, automatic promotion, workflow automation, breadth / Gate C / VIX).

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 SDMX transport merged (PR **#143–#144**).
- Candidate-generation architecture / mapping / mappers / generator / policy merged (PRs **#145–#149**).
- PR C1 promotion dry-run merged (PR **#150**).
- PR C2 promotion writer merged (PR **#151**).
- First production promotion merged (PR **#152**) — Long-End Board-native.
- Post-Long-End docs checkpoint merged (PR **#153**).
- Second production promotion merged (PR **#154**) — Treasury Futures automated.
- Post-Treasury Futures docs checkpoint merged (PR **#155**).
- **Third production promotion merged (PR #156)** — Systematic automated; three-family milestone complete.
- Same-date promotion blocked; history/provenance writes blocked; automatic promotion blocked.
- Systematic score wiring / v1.0c blocked.
- Breadth / Gate C blocked; no VIX wiring.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. Do **not** automatically nominate another production artifact
2. Systematic score wiring / v1.0c remains blocked
3. Same-date / `revision_review_required` promotion policy remains blocked
4. Accepted-history / provenance receipt timing remains blocked
5. Automatic promotion / automatic candidate PR creation / workflow automation remain blocked
6. Breadth authorization remains separate and blocked; do not wire VIX or Gate C

## Open Questions
- Same-date mapped-payload promotion policy?
- Accepted-history / provenance receipt timing?
- Optional future: adapter emission of defensible CFTC/Board `sourcePublishedAt`?
- Systematic score wiring / v1.0c product approval (still blocked)?
- Breadth licensed-source path still blocked pending authorization?

---

## Archive — second production promotion / Treasury Futures (2026-08-27)
`main` is `d17ec98dab241b83ddf615b117b1be10804578da` (PRs **#140–#154** merged). Long-End Board-native production remains live (PR **#152**). PR **#154** completed the second actual production promotion: `treasuryFuturesPositioningProxy` is now automated CFTC PRE TFF production (`asOf` **2026-08-18**, dataset `gpe5-46if`, `verified_automated`, no fabricated `publishedAt`, four core basket contracts, Ultra optional only, basket lev net **-32.4% OI**). Both promotions used reviewed envelope → dry-run → explicit `--apply` → validation → human PR → merge. Writer remains human-triggered; no history/receipts/automation. Scores / reference / `publicSignalCount` unchanged. Next: independently review `systematicFlowProxy` only — audit stale presentation/test assumptions before any apply. Systematic is not approved; Systematic score wiring / v1.0c remains blocked.

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 SDMX transport merged (PR **#143–#144**).
- Candidate-generation architecture / mapping / mappers / generator / policy merged (PRs **#145–#149**).
- PR C1 promotion dry-run merged (PR **#150**).
- PR C2 promotion writer merged (PR **#151**).
- First production promotion merged (PR **#152**) — Long-End Board-native.
- Post-Long-End docs checkpoint merged (PR **#153**).
- **Second production promotion merged (PR #154)** — Treasury Futures automated.
- Same-date promotion blocked; history/provenance writes blocked; automatic promotion blocked.
- Breadth / Gate C blocked; no VIX wiring.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. Independently review `systematicFlowProxy` before any additional `--apply` (not approved). Required audit points:
   - display-only / no Research Composite score merge
   - current `Weekly (manual artifact)` presentation metadata
   - `verified_automated` snapshot `dataQuality` handling
   - production-coupled tests pinned to old market values / metadata
2. Same-date / `revision_review_required` promotion policy remains blocked
3. History/provenance receipt timing remains blocked
4. Systematic score wiring / v1.0c remains blocked
5. Breadth authorization remains separate and blocked; do not wire VIX or Gate C

## Open Questions
- Same-date mapped-payload promotion policy?
- Accepted-history / provenance receipt timing?
- Optional future: adapter emission of defensible CFTC/Board `sourcePublishedAt`?
- Breadth licensed-source path still blocked pending authorization?

---

## Archive — first production promotion / Long-End (2026-08-27)
`main` is `32eb660734e01b5a77980d54c8bcbca0565eecff` (PRs **#140–#152** merged). PR **#151** delivered the promotion writer; PR **#152** completed the first actual production promotion: `treasuryLongEndIncomeLens` is now Board-native production (`asOf` **2026-08-25**, H.15 SDMX, `frb_h15_treasury_long_end_income_lens_v1`, `verified_automated`, no T10YIE/breakeven, no fabricated `publishedAt`). First end-to-end cycle succeeded: candidate → human review → dry-run → explicit `--apply` → validation → data PR → merge. Writer remains operational but human-triggered (explicit envelope / dry-run default / explicit `--apply`). No history/receipts/automation. Scores / reference / `publicSignalCount` unchanged. Next: independently review the next candidate before any additional apply.

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 SDMX transport merged (PR **#143–#144**).
- Candidate-generation architecture / mapping / mappers / generator / policy merged (PRs **#145–#149**).
- PR C1 promotion dry-run merged (PR **#150**).
- PR C2 promotion writer merged (PR **#151**).
- **First production promotion merged (PR #152)** — Long-End Board-native.
- Same-date promotion blocked; history/provenance writes blocked; automatic promotion blocked.
- Breadth / Gate C blocked; no VIX wiring.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. Independently review remaining live candidates before any additional `--apply` (not approved yet):
   1. `treasuryFuturesPositioningProxy`
   2. `systematicFlowProxy`
2. Same-date / `revision_review_required` promotion policy remains blocked
3. History/provenance receipt timing remains blocked
4. Breadth authorization remains separate and blocked; do not wire VIX or Gate C

## Open Questions
- Same-date mapped-payload promotion policy?
- Accepted-history / provenance receipt timing?
- Optional future: adapter emission of defensible CFTC/Board `sourcePublishedAt`?
- Breadth licensed-source path still blocked pending authorization?

---

## Archive — promotion C2 writer (2026-08-27)
Starting `main`: `e5db69db5ddae54a933372ee5a96e29f75d13ecd` (PRs **#140–#150** merged). Implemented promotion C2 on `feat/ghostflow-promotion-writer`: explicit `--apply`, public envelope-path-only apply API, temp-sibling prevalidation, commit-point optimistic re-lock, rename-over-existing fail-closed write, mandatory post-write verification. **No live candidate promoted at that time; actual repo production JSON unchanged until PR #152.**

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 SDMX transport merged (PR **#143–#144**).
- Candidate-generation architecture / mapping / mappers / generator / policy merged (PRs **#145–#149**).
- PR C1 promotion dry-run merged (PR **#150**).
- **PR C2 promotion writer** on `feat/ghostflow-promotion-writer` (pending merge at that checkpoint).
- Next: separately review/promote actual candidates (dry-run → `--apply` → human data PR).
- Same-date promotion blocked; history/provenance writes blocked; automatic promotion blocked.
- Breadth / Gate C blocked; no VIX wiring.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. Review live candidates and promote via separate human-reviewed production-artifact PR(s)
2. Same-date / `revision_review_required` promotion policy remains blocked
3. History/provenance receipt timing remains blocked
4. Breadth authorization remains separate and blocked; do not wire VIX or Gate C

## Open Questions
- Same-date mapped-payload promotion policy?
- Accepted-history / provenance receipt timing?
- When to promote Long-End production artifact from FRED → Board (human data PR)?
- Optional future: adapter emission of defensible CFTC/Board `sourcePublishedAt`?
- Breadth licensed-source path still blocked pending authorization?

---

## Archive — promotion C1 dry-run (2026-08-26)
Starting `main`: `cb7f45697831ba1d31e0a813ce90a1acb44f7ed9` (PRs **#140–#149** merged). Implemented promotion C1 on `feat/ghostflow-promotion-dry-run`: envelope eligibility validation, integrity reuse, current mapper replay, production optimistic lock, newer-date gate, `PromotionPlan`, and dry-run CLI. **`--apply` rejected; no production write capability; no candidate promoted.**

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 SDMX transport merged (PR **#143–#144**).
- Candidate-generation architecture design merged (PR **#145**).
- Candidate mapping policy approved + impact inventory merged (PR **#146**).
- PR A candidate mappers + provenance hardening merged (PR **#147**).
- PR B candidate generator + integrity hardening merged (PR **#148**).
- Promotion policy + impact inventory merged (PR **#149**).
- **PR C1 promotion dry-run** on `feat/ghostflow-promotion-dry-run` (pending merge).
- **PR C2 writer not implemented**; `--apply` unavailable.
- Same-date promotion blocked; history/provenance writes blocked; automatic promotion blocked.
- Breadth / Gate C blocked; no VIX wiring.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. **PR C2** — `--apply` fail-closed production writer + post-write verification
2. After C2 merges: separate human-reviewed data PRs for any actual artifact refresh
3. Same-date / `revision_review_required` promotion policy remains blocked
4. Breadth authorization remains separate and blocked; do not wire VIX or Gate C

## Open Questions
- Same-date mapped-payload promotion policy?
- Accepted-history / provenance receipt timing?
- When to promote Long-End production artifact from FRED → Board (human data PR after mechanism)?
- Optional future: adapter emission of defensible CFTC/Board `sourcePublishedAt`?
- Breadth licensed-source path still blocked pending authorization?

---

## Archive — promotion policy + PR C impact (2026-08-26)
Starting `main`: `70d8ade488a70c1f92015a8454864314d90db1d5` (PRs **#140–#148** merged). Recorded Bobby’s approved candidate-promotion policy in DECISIONS and completed read-only PR C impact inventory in [PROMOTION_POLICY_IMPACT.md](../ghostflow/PROMOTION_POLICY_IMPACT.md). **No code, no production writes, no candidate promoted.**

Policy highlights: `ready_for_review` only; explicit `--envelope`; dry-run default / `--apply` write; current mapper replay; current-production optimistic lock; newer-date gate; registry-owned destination; no network; no history; no Git automation. Recommended implementation split: **C1 dry-run**, then **C2 writer**.

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 SDMX transport merged (PR **#143–#144**).
- Candidate-generation architecture design merged (PR **#145**).
- Candidate mapping policy approved + impact inventory merged (PR **#146**).
- PR A candidate mappers + provenance hardening merged (PR **#147**).
- PR B candidate generator + integrity hardening merged (PR **#148**).
- **Promotion policy approved + impact audit** on `docs/ghostflow-promotion-policy` (pending merge).
- Promotion mechanism **not implemented**; same-date promotion blocked; history/provenance writes blocked; automatic promotion blocked.
- Breadth / Gate C blocked; no VIX wiring.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. **PR C1** — promotion validation + dry-run plan + CLI (no production writes)
2. **PR C2** — `--apply` fail-closed production writer + post-write verification
3. After mechanism merges: separate human-reviewed data PRs for any actual artifact refresh
4. Same-date / `revision_review_required` promotion policy remains blocked
5. Breadth authorization remains separate and blocked; do not wire VIX or Gate C

## Open Questions
- Same-date mapped-payload promotion policy?
- Accepted-history / provenance receipt timing?
- When to promote Long-End production artifact from FRED → Board (human data PR after mechanism)?
- Optional future: adapter emission of defensible CFTC/Board `sourcePublishedAt`?
- Breadth licensed-source path still blocked pending authorization?

---

## Archive — PR B candidate generator (2026-08-26)
Starting `main`: `ee018350a8d76737027473a62e6196ce986a7f24` (PRs **#140–#147** merged). Implemented candidate generator + review envelope on branch `feat/ghostflow-candidate-generator`: canonical JSON hashing, deterministic candidate identity, current production fingerprinting, factual structural diff, fetch→parse→normalize→mapper pipeline, collision-safe idempotent writer, and single-artifact CLI. Live smoke all three artifacts `ready_for_review`; Long-End rerun `candidate_already_exists`. **No production JSON writes, no promotion.**

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 SDMX transport merged (PR **#143–#144**).
- Candidate-generation architecture design merged (PR **#145**).
- Candidate mapping policy approved + impact inventory merged (PR **#146**).
- PR A candidate mappers + provenance hardening merged (PR **#147**).
- **PR B candidate generator implemented** on `feat/ghostflow-candidate-generator` (pending merge).
- Promotion / PR C **not implemented** — blocked pending separate DECISIONS approval.
- Same-date promotion policy still blocked.
- Breadth / Gate C blocked; no VIX wiring.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. **Promotion policy / PR C authorization gate** — DECISIONS entry + human approval before production writes
2. Same-date mapped-payload promotion policy decision (does not block review of PR B)
3. Breadth authorization remains separate and blocked; do not wire VIX or Gate C

## Open Questions
- Promotion command authorization (DECISIONS entry)?
- Same-date mapped-payload promotion policy?
- When to promote Long-End production artifact from FRED → Board (human decision)?
- Optional future: adapter emission of defensible CFTC/Board `sourcePublishedAt`?
- Breadth licensed-source path still blocked pending authorization?

---

## Archive — PR A candidate mappers (2026-08-26)
Starting `main`: `2dd7c086d8c659e2823ca36928ce7eef91c625b1` (PRs **#140–#146** merged). Implemented approved candidate production-mapping policy on branch `feat/ghostflow-candidate-mappers`: narrow type changes, fail-closed validators (including Long-End legacy FRED / Board-native transitional validation), Treasury display truth branching, three pure candidate mappers + registry, and offline tests. **No production JSON writes, no candidate generator/CLI, no promotion.**

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 investigation merged (PR **#141**).
- CSV blank-as-missing parser **1.0.1** merged (PR **#142**).
- H.15 SDMX transport decision (PR **#143**) and implementation/cutover (PR **#144**) merged to `main`.
- Candidate-generation **architecture design** on PR **#145**; implementation **blocked on mapping-policy decisions**.
- Breadth / Gate C blocked; no VIX wiring.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. **Resolve candidate production-mapping policy decisions** (Long-End `seriesDefinition` / Board source block, `dataQuality`, `publishedAt`) — DECISIONS update after Bobby approval
2. **PR A** — types + authorized validator/schema updates + pure mappers + tests (only after decision gate)
3. **PR B** — generator + diff + idempotent writer + CLI
4. Promotion (PR C) requires separate DECISIONS approval
5. Breadth authorization remains separate and blocked; do not wire VIX or Gate C

## Open Questions
- Approve proposed Long-End `seriesDefinition`: `frb_h15_treasury_long_end_income_lens_v1`?
- Board H.15 production `source` block + validator/display-copy changes?
- `dataQuality`: `verified_automated` vs retain existing enum?
- CFTC + H.15 automated `publishedAt` mapping policy?
- Same-date mapped-payload promotion policy (does not block generator)?
- Promotion command authorization (DECISIONS entry)?

---

## Archive — Candidate-generation design initial draft (2026-08-26)
Starting `main`: `ae6fbf14a25e5e898d0874358bed17b26ba28c50` (PRs **#140–#144** merged). Authored read-only candidate-generation design memo for operator-ready artifacts. Initial draft proposed PR A immediately after merge; superseded by mapping-policy gate in contract correction pass.

## Priority for Next Session (superseded)
1. ~~PR A immediately after #145~~ → mapping-policy decisions first

---

## Archive — H.15 SDMX/XML transport implemented (2026-08-26)
Starting `main`: `3f63fdf27176dc5fabb4b15c8395200d10c9c931` (PRs **#140–#143**). Implemented and cut over `treasuryLongEndIncomeLens` active transport from dual Board H.15 DDP CSV to release-level SDMX/XML ZIP (`FRB_h15_xml.zip`). New adapter `frb-h15-treasury-yields-sdmx` parser **1.0.0**; registry + operator runner updated; CSV **1.0.1** retained without automatic fallback. ZIP via narrow in-memory local-header reader + `node:zlib`; XML via deterministic SDMX compact scanner — **no new dependencies**. Live CSV/XML parity OK at `2026-08-24`. Live smokes healthy (H.15-only + full runner, exit 0). DECISIONS unchanged (PR **#143** approval already recorded). Production artifacts, scores, MOCK, reference date, and candidate generation unchanged.

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 investigation merged (PR **#141**).
- CSV blank-as-missing parser **1.0.1** merged (PR **#142**); CSV adapter retained but inactive at runtime.
- H.15 SDMX/XML transport approved (PR **#143**) and **implemented** on `feat/ghostflow-h15-sdmx`.
- Breadth / Gate C blocked; no VIX wiring.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. Human-reviewed candidate-generation design for operator-ready artifacts
2. Breadth authorization remains separate and blocked; do not wire VIX or Gate C

## Open Questions
- Candidate-generation acceptance workflow and production writer boundaries?
- Breadth licensed-source path still blocked pending authorization?
Live smoke outcomes:
- H.15-only (`2026-08-26T00:08:24.514Z`): `candidate_observation_available` (candidate `2026-08-24`); overall `ready_for_review`; `review_candidates`; exit 0; prior row-67486 failure gone
- Full runner (`2026-08-26T00:08:41.683Z`): systematic + Treasury CFTC + H.15 all `candidate_observation_available` (CFTC `2026-08-18`, H.15 `2026-08-24`); overall `ready_for_review`; `review_candidates`; exit 0; no writes

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 investigation merged (PR **#141**); blank-as-missing parser repair implemented on that branch and later merged as PR **#142**.
- Custom TIPS-30 leg remains BYP-exposed; durable Path D XML migration still required before **2026-11-09**.
- Breadth operator-packet + source-authorization block remain in force; Gate C blocked.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. Design and approve durable Board release-level SDMX/XML transport migration for `treasuryLongEndIncomeLens`
2. Only after transport migration planning is locked, resume human-reviewed candidate-generation design
3. Breadth authorization remains separate and blocked; do not wire VIX or Gate C

## Open Questions
- Record XML/SDMX transport migration in DECISIONS after Bobby review?
- Retain dual CSV briefly for provenance comparison during XML cutover?

---

## Archive — H.15 live-source investigation (2026-08-25)
Starting `main`: `51236fb96b15b73c5da095aa6b8dc7b3410148e0` (PR **#140** merged). Completed docs-only **H.15 live source and transport investigation** on branch `docs/ghostflow-h15-live-source-investigation`.

**Findings:**
- Live smoke (`npm run ghostflow:refresh-report`, `2026-08-25T22:22:19.375Z`): H.15 fails at TCM CSV row **67486** — blank value on `H15/H15/RIFLGFCY02_N.B` / `1962-01-02`
- Classification: **B — parser omission** (blank cells = missing; not schema drift)
- Custom TIPS-30 DDP package is **BYP-exposed** (custom-package mechanism; removal week of **2026-11-09**); continued arbitrary-package URL support after BYP removal not guaranteed; preformatted TCM **NOT SPECIFIED** post-November
- Release SDMX/XML ZIP verified: all five contract series present at `https://www.federalreserve.gov/releases/h15/data/FRB_h15_xml.zip`
- Memo: [H15_LIVE_SOURCE_AND_TRANSPORT_INVESTIGATION.md](../ghostflow/H15_LIVE_SOURCE_AND_TRANSPORT_INVESTIGATION.md)
- **Recommended:** durable Path D (release XML); smallest next PR = parser **1.0.1** blank-as-missing CSV fix
- **No** adapter, registry, transport, or production changes in this investigation

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner merged (PR **#140**).
- H.15 investigation complete; live parse still blocked until approved implementation.
- CFTC adapters healthy in prior smoke; H.15 transport durability concern confirmed (BYP + blank CSV).
- Breadth operator-packet + source-authorization block remain in force; Gate C blocked.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. Bobby review investigation memo; approve parser 1.0.1 fix and/or SDMX migration path
2. Implement approved H.15 fix(es) before **2026-11-09** BYP removal
3. Breadth authorization remains separate and blocked; do not wire VIX or Gate C

## Open Questions
- Approve interim CSV 1.0.1 fix only, or proceed directly to SDMX adapter?
- Record transport migration in DECISIONS after review?
- Any requirement to retain dual CSV for provenance comparison during XML cutover?

---

## Archive — Report-only operator runner (2026-08-25)
Starting `main`: `0cf02b922baf0f5a6ade38f700dee886f307e4d7` (PR **#139** Board H.15 adapter merged). PR **#140** implements manual **report-only operator runner** (`npm run ghostflow:refresh-report`) for three non-score-fed adapters: systematic CFTC, Treasury CFTC, and Board H.15 long-end.

Live smoke (2026-08-25T21:54:54.950Z):
- CFTC systematic and Treasury sources returned newer candidate observation dates (2026-08-18)
- H.15 long-end live execution failed closed: `source_failed` with `h15_csv_invalid_value` at source CSV row 67486
- Overall report: `partial_with_blocks`; exit code 2
- No production, candidate, or history write occurred
- Runner behavior is correct; H.15 adapter/source investigation is the immediate next task

**Federal Reserve DDP announcement (2026-07-16):**
On [2026-07-16](https://www.federalreserve.gov/datadownload/Choose.aspx?rel=H15), the Board announced **Build Your Package (BYP)** removal planned for the week of **2026-11-09**, in preparation for eventual DDP retirement. Users are directed toward FRED or release-level XML downloads. The current H.15 adapter uses a custom DDP package for the required 30Y inflation-indexed series (`RIFLGFCY30_XII_N.B`), so source transport durability must be revisited. No replacement source is approved by this note.

Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`. VIX / Gate C excluded; breadth remains blocked.

## State of Work
- Report-only operator runner is implemented on PR **#140**.
- CFTC systematic and Treasury adapters returned newer candidate dates in live smoke.
- H.15 adapter failed live parse at row 67486; transport durability concern added by July 16 DDP/BYP announcement.
- No production/candidate/history write occurred; runner fail-closed behavior confirmed.
- Breadth operator-packet + source-authorization block remain in force; Gate C blocked.
- Core app remains stable; education section remains live.

## Priority for Next Session
1. H.15 live-source / parser / transport investigation (including DDP/BYP retirement implications)
2. Candidate-generation design only after H.15 returns to a healthy deterministic live smoke
3. Breadth authorization remains separate and blocked; do not wire VIX or Gate C

## Open Questions
- What exact value/row shape triggered `h15_csv_invalid_value` at row 67486?
- Is the defect a valid historical sentinel/format case or actual schema drift?
- Can the existing CSV transport survive the November BYP removal?
- Should the canonical Board transport move to release-level SDMX/XML?

---

## Archive — Board H.15 adapter (2026-07-13)
Starting `main`: `9cf9fa4` (PR **#138** Treasury long-end source audit merged). Implemented fixture-driven **Board H.15 Treasury yields adapter** (`frb-h15-treasury-yields-csv` → `implemented` / `1.0.0`) after Bobby approved migrating `treasuryLongEndIncomeLens` off FRED. Dual DDP packages: official TCM + `RIFLGFCY30_XII_N.B`. Required 30Y nom + 30Y real; optional 2/5/10Y; **T10YIE omitted** (no derived breakeven). Unwired; no production write. DECISIONS appended. CFTC systematic/Treasury + VIX remain unwired. Breadth / Gate C blocked. Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`.

## State of Work
- Long-end H.15 adapter: fixture-tested, registry implemented, production-unwired.
- Source decision recorded; FRED graph CSV / API not production transports for this artifact.
- Treasury CFTC + systematic + VIX adapters remain implemented and unwired.
- Breadth operator-packet + source-authorization block remain in force; Gate C blocked.
- Core app remains stable; education section remains live.

## Priority for Next Session
1) Do not wire H.15 / CFTC / VIX adapters into CLI/workflows/production writers yet
2) Breadth: decide written permission vs licensed SKU (neither approved)
3) Optional: human-approved artifact refresh path using H.15 (separate from this adapter PR)

## Open Questions
- When should display adapters become operator-driven vs remain research/fixture-only?
- Later breakeven posture: omit permanently, derived H.15, or FRED under written permission?

---

## Archive — Treasury long-end source audit (2026-07-13)
Starting `main`: `12ad053` (PR **#137** CFTC Treasury adapter merged). Docs-only **Treasury long-end source feasibility / authorization audit** for `treasuryLongEndIncomeLens`: [TREASURY_LONG_END_SOURCE_FEASIBILITY.md](../ghostflow/TREASURY_LONG_END_SOURCE_FEASIBILITY.md). Verdict: prefer direct Board H.15; do not promote `fredgraph.csv`; FRED API permission-required for retention/history. No registry/artifact/score change in that PR.

## Archive — CFTC Treasury adapter (2026-07-13)
Starting `main`: `70b66f7` (PR **#136** shared CFTC Socrata core merged). Implemented fixture-driven **CFTC TFF Treasury Socrata adapter** (`cftc-tff-treasury-socrata` → `implemented` / `1.0.0`) reusing the shared core. Four standard Treasury contracts are required core; two Ultra contracts remain optional context (missing optional → review issue). Adapter normalizes raw observations only; no net/gross/direction/basket/score. Unwired; no production write. Systematic unchanged/unwired; FRED Treasury remains `spike_available`. Breadth / Gate C blocked. Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`.

## Archive — Shared CFTC Socrata core (2026-07-13)
Starting `main`: `96852dc` (PR **#135** CFTC systematic adapter merged). Extracted shared **CFTC TFF Socrata source core** (transport, cell parsers, hashing, generic deterministic query builder). Systematic adapter refactored to consume the core with **no behavior change** (ID / parser `1.0.0` / query URL / errors / normalized output preserved). Systematic remains unwired. Treasury CFTC remains `spike_available` and is the recommended next implementation. Breadth / Gate C blocked; no provider approved. Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`.

## State of Work
- Shared CFTC Socrata core extracted; systematic adapter behavior unchanged.
- CFTC systematic adapter: fixture-tested, registry implemented, production-unwired.
- VIX adapter remains implemented and unwired.
- Breadth operator-packet + source-authorization block remain in force; Gate C blocked.
- Core app remains stable; education section remains live.

## Priority for Next Session
1) Implement `cftc-tff-treasury-socrata` using the shared CFTC Socrata core
2) Do not wire systematic/Treasury adapters into CLI/workflows/production writers yet
3) Breadth: decide written permission vs licensed SKU (neither approved)

## Open Questions
- Any Treasury-contract selection nuances before implementing the Treasury adapter?
- When should systematic display refresh become operator-driven vs remain research-only?

---

## Archive — CFTC systematic adapter (2026-07-13)
Starting `main` for this work: `c503042` (PR **#134** breadth operator packet merged). Implemented fixture-driven **CFTC TFF systematic Socrata adapter** (`cftc-tff-systematic-socrata` → `implemented` / `1.0.0`). Adapter normalizes official ES/NQ/RTY/VIX Futures Only observations only; basket and pressure mapping stay downstream; unwired from runtime/workflows; no production artifact write; MOCK systematic **62** unchanged. Breadth / Gate C remain blocked; no provider approved. Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`.

## State of Work
- CFTC systematic adapter: fixture-tested, registry implemented, production-unwired.
- VIX adapter remains implemented and unwired.
- Breadth operator-packet + source-authorization block remain in force; Gate C blocked.
- Core app remains stable; education section remains live.

## Priority for Next Session
1) Implement Treasury CFTC adapter (reuse Socrata boundary) **or** FRED Treasury adapter (neither already claimed done)
2) Do not wire systematic adapter into CLI/workflows/production writers yet
3) Breadth: decide written permission vs licensed SKU (neither approved)

## Open Questions
- Prefer Treasury CFTC reuse next, or FRED Treasury first?
- When should systematic display refresh become operator-driven vs remain research-only?

---

## Archive — Breadth operator packet (2026-07-13)
PR **#133** is on `main` (`18ab040`). Completed docs-only **breadth operator-packet** specification and reconciled stale operator docs: [BREADTH_ARTIFACT_RUNBOOK.md](../ghostflow/BREADTH_ARTIFACT_RUNBOOK.md), [MANUAL_REFRESH_CHECKLIST.md](../ghostflow/MANUAL_REFRESH_CHECKLIST.md), [REFERENCE_DATE_AND_OPERATOR_POLICY.md](../ghostflow/REFERENCE_DATE_AND_OPERATOR_POLICY.md). Packet is intake-only; no provider approved; production breadth refresh and Gate C remain blocked. VIX adapter remains unwired. Reference `2026-07-01`; scores `60 / 53 / 67`; `publicSignalCount` 13; MOCK `62 / 58 / 55`.

## State of Work
- Feasibility decision (PR #133) + operator-packet runbook are in place.
- Direct StockCharts/Barchart production transcription instructions are quarantined / non-executable.
- No registry, adapter, artifact, or score changes.
- Core app remains stable; education section remains live.

## Priority for Next Session
1) Decide whether to seek written provider permission **or** investigate an exact licensed provider SKU (neither approved)
2) Do not implement scrapers, HTML adapters, packet parsers, or Gate C runners
3) Do not bump reference through Gate C until an authorized breadth source exists

## Open Questions
- Does Bobby want written StockCharts permission, a licensed vendor SKU investigation, or to leave Gate C blocked longer?
- If a licensed path emerges, should registry later move `marketBreadth` to `operator_packet` only after both product approval and provider rights evidence?

---

## Archive — Education session (2026-01-21)
Added "457(b) in 5 Minutes" quick reference to education section:
- Created reusable component (components/learn/457InFiveMinutes.tsx) with scannable format
- Added prominent section to /learn/457 page (positioned after header, before longer content)
- Added Browse card to /learn hub linking to /learn/457#in-5-minutes anchor
- Component covers: 60-second version, governmental vs non-governmental, withdrawals (with rollover caution), catch-ups, common mistakes, and actionable checklist
- Uses existing styling patterns for consistency

## State of Work
- Core app is stable and deployable; builder/onboarding works.
- Sleeve logic is clean (no Gold double-counting; Gold and Commodities remain separate).
- GhostRegime diagnostics are in a good place and can be revisited if parity issues matter again.
- Education section is live and functional. Masterclass items use fallback links ("Find on Substack") until per-article URLs are provided.

## Priority for Next Session
1) Add per-article Substack URLs to masterclass data file as Bobby provides them
2) Develop OKC-specific 457(b) playbook content when plan documents are available
3) Consider content for Finance Basics and Glossary pages (currently stubs)

## Open Questions
- When will per-article Substack URLs be available to replace fallback links?
- What's the timeline for OKC plan documents to enable OKC-specific 457(b) playbook?
- Should Finance Basics and Glossary be prioritized, or focus on other features first?

---

## Archive
### Snapshot (2025-12-22)
Ghost Allocator V1 is in a strong place: platform-aware builder flow, Voya fund menu completeness, delta "one-time rebalance" guidance, and clearer UX hierarchy. SEO basics are added (metadata, robots/sitemap, OG). GhostRegime workflow was adjusted to avoid noisy failures by skipping safely when not configured.

## State of Work
- Core product works locally and the UI is now readable/actionable.
- Remaining work is mostly: verification, deployment, and deciding the next feature slice.

## Priority for Next Session
1) Model portfolios: define final set + sleeve weights + ETF examples (spec first)
2) Build a quick output review checklist across risk bands + platform types
3) GhostRegime UI polish plan (cards/layout/hierarchy)

## Open Questions
- Do we capture Schwab holdings next (like CurrentVoyaForm) or do PWA/perf first?
- What's the minimum "done" for V1 before we add Supabase accounts?

---

## START SESSION PROMPT (copy/paste)
Read these files first:
- docs/project-ops/STATUS.md
- docs/project-ops/DECISIONS.md
- docs/project-ops/TASK_LOG.md
- docs/project-ops/HANDOFF.md
- docs/project-ops/SKILLS.md

Before acting:
1) Summarize current state in 3-5 bullets.
2) Confirm the priority for this session.
3) Propose a plan (max 3 steps).
4) Wait for Bobby's approval before coding.

Risk posture: Conservative
Tone: Use SKILLS.md

## END SESSION PROMPT (copy/paste)
Session ending. Do this:

COMPACTION (3-5 sentences):
- What was done, what changed, what's unresolved.

UPDATE FILES:
- Update STATUS.md (state, blockers, next actions, date)
- Add a new entry to TASK_LOG.md
- Add decisions (if any) to DECISIONS.md
- Update HANDOFF.md with next-session priority + open questions