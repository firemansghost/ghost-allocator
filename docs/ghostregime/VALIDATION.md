# GhostRegime Validation & Acceptance Tests

## Canonical deterministic suite (R1)

Authoritative command:

```text
npm run test:ghostregime
```

Implementation: `scripts/ghostregime/run-tests.ts`. It walks `lib/ghostregime/__tests__/` and `lib/ghostregime/parity/__tests__/` for `*.test.ts` in sorted order (no shell glob). That directory walk is the single list of the complete deterministic GhostRegime unit suite.

Project-level `npm test` runs `test:ghostregime` then the existing `test:ghostflow` suite (GhostFlow semantics unchanged).

`npm run verify:ghostregime` is operational verification, not a second test list:

```text
verify:ghostregime → build → lint → test:ghostregime
```

Copy/legend static checks (`check:ghostregime-copy`, `check:ghostregime-legend`, `verify:reference-clean`) and opt-in reference replay (`RUN_PARITY_TESTS=1` rows inside `kissAlloc.test.ts`) stay outside the meaning of “canonical unit suite.” `kissAlloc.test.ts` itself is discovered; its local allocation math always runs; workbook snapshot/backtest cases skip unless `RUN_PARITY_TESTS=1` and local reference files exist.

Live/network/secret-dependent verification is **not** part of `test:ghostregime`. Do not treat production `/today`, paid Marketstack, or blob writes as unit coverage.

Workflow publication verification (`scripts/ghostregime/verify-publication.mjs`) and the fail-closed config guard (`scripts/ghostregime/check-workflow-config.mjs`) are covered by deterministic mocked-HTTP / fixture tests in `workflowPublicationVerify.test.ts` (auto-discovered). Coverage includes transient expected-vs-older disagreement retries, hard deadline/abort behavior, strict persisted-row identity (no serving-commit fallback), unsupported refresh outcomes, public response contracts, allowlisted diagnostics, and configuration-guard exit behavior. Those tests must not call production refresh endpoints or paid providers.

### Test classes (do not collapse)

| Class | Meaning |
|-------|---------|
| **Stable invariants** | Should remain true after later phases (`r1Invariants.test.ts` plus existing allocation/regime math). |
| **Current-behavior characterization** | Documents what the code does today; expected to change in a named later phase (`r5*.characterization.test.ts`, `r6*.characterization.test.ts`). |
| **Deferred desired behavior** | Not installed as passing R1 invariants. Become authoritative when the corresponding fix lands. |

### R2 operational containment (now current invariants)

Covered by `r2OperationalContainment.test.ts` (auto-discovered by the canonical runner):

- ordinary public `getGhostRegimeToday(false, false, false)` with persisted latest: `getHistoricalPrices` count = 0, `data_source = persisted`
- ordinary public read with no latest: `GHOSTREGIME_NOT_READY` / `NO_PERSISTED_SNAPSHOT`, fetch count = 0, no file created
- force-mode compute error: first-attempt fetch only (orchestration count = 1), last-known-good stale carry-forward
- anonymous `?debug=1` / `true` / `yes`: HTTP 401, fetch count = 0
- debug with no configured cron secret: HTTP 401
- authorized `debug=1` + `x-ghostregime-cron`: reaches compute, does not persist

Session-aware scheduled preflight, US equity calendar eligibility, and target-session completeness are covered by `usEquityCalendar.test.ts`, `scheduledRefresh.test.ts`, `targetSession.test.ts`, and `scheduledRefreshEngine.test.ts` (auto-discovered). Provider routing / Marketstack guard tests remain unchanged.

Deferred R6 product-truth (characterized, not desired invariants):

- neutral receipts render Neutral
- coverage means data availability
- VAMS half-size is never described as “off” in product copy
- rounded headline totals remain coherent

R3 C1 inflation-sign normalization is now a **stable current invariant** (`r3InflationSemantics.test.ts`). R4 Flip Watch telemetry truth is now a **stable current invariant** (`r4FlipWatch.test.ts`). R5A satellite correctness / provenance containment is now a **stable current invariant** (`r5aSatelliteContainment.test.ts`). R5B PDBC role split is now a **stable current invariant** (`r5bPdbcRole.test.ts`). Remaining `r5Satellites.characterization.test.ts` cases document legacy M0 / catalog Commodity scoring; they are not production v1.0.4 invariants. R6 remains characterized, not authorized.

### R5B PDBC roles (now current invariant)

Covered by `r5bPdbcRole.test.ts`:

- Repository default `MODEL_VERSION` is `ghostregime-v1.0.4` when `NEXT_PUBLIC_GHOSTREGIME_MODEL_VERSION` is unset
- P1: PDBC TR63 core vote still uses ±2% (`>= +2%` → +1 Inflation, `<= -2%` → −1 Disinflation, otherwise 0)
- P2: Commodity Nowcast / PDBC TR21 is catalog-only. An observation that would have voted +1 still produces `infl_sat_score = 0` and no `satellite_commodity_nowcast_basket_(energy+metals)` active receipt
- P3: when core + sat == 0, sign of PDBC TR21 with `TIEBREAK_RULE = GTE_ZERO` (exact 0 → +1 Inflation)
- Ordinary non-debug compute emits `infl_tiebreak` iff P3 ran; vote/direction match the P3 result; note identifies source + `GTE_ZERO`
- Authorized DBC proxy is identified on the ordinary receipt instead of native PDBC
- No `infl_tiebreak` receipt when pre-tiebreak total is nonzero
- R5A fallback containment remains intact (Freight cannot consume Commodity/PDBC; Truflation cannot consume Commodity by typo repair)
- Live-like 2026-08-28 inflation path: core 0, TR21 positive, sat 0, P3 used, infl +1 Inflation, ordinary `infl_tiebreak`, no Commodity receipt

### R5A satellite containment (now current invariant)

Covered by `r5aSatelliteContainment.test.ts`:

- Invalid semantic fallbacks are rejected (axis, cadence, signal family/horizon, threshold keys and values, vote mapping, weight, TTL, decay)
- Freight cannot inherit Commodity / PDBC TR21
- Truflation cannot acquire Commodity by a typo-only alias; a matching name would still be semantically rejected
- Receipts identify the actual source; Commodity diagnostic provenance remains PDBC TR21
- PDBC-derived Commodity is as-of safe (no future PDBC row may influence a historical as-of)
- Score / regime / allocation parity vs pre-R5A S0 was preserved on the reconstructed 2,280-date window (R5A closeout)
- Default provider still implements only the PDBC Commodity diagnostic adapter; Cleveland / Truflation / ISM / NFIB / Freight remain stubs
- Catalog `SATELLITE_CONFIGS` still includes Commodity; production scoring uses `ACTIVE_SATELLITE_CONFIGS`

### R3 inflation vote semantics (now current invariant)

Covered by `r3InflationSemantics.test.ts` (auto-discovered) plus TLT/UUP cases in `regimeCore.test.ts`:

- Inflation core uses one scalar convention: **+1 = inflationary**, **−1 = disinflationary**
- PDBC rising above threshold → vote +1, direction Inflation
- TIP/IEF inflationary ratio → vote +1, direction Inflation
- TLT TR_63 ≥ +1% → Disinflation vote −1; TLT TR_63 ≤ −1% → Inflation vote +1
- UUP TR_63 ≥ +1% → Disinflation vote −1; UUP TR_63 ≤ −1% → Inflation vote +1
- Threshold magnitudes unchanged (TLT/UUP ±1%, PDBC ±2%, TIP/IEF ±0.5%)
- Aggregate: TLT −1 + UUP 0 → core −1; TLT +1 + UUP +1 → core +2; TLT −1 + UUP +1 → core 0
- Live-like 2026-08-28 C1 core vote pattern remains core 0 (PDBC +1, TIP/IEF −1, TLT +1, UUP −1). Former P2 satellite +1 on that day is historical; production v1.0.4 uses P3 (`r5bPdbcRole.test.ts`)
- Neutral vote-0 receipt direction remains an R6 characterization, not an R3 invariant

## Invariants

### Allocation Math
- Allocations always sum to 1 within 1e-6 tolerance — **stable invariant** (canonical suite)
- Scales always in {1, 0.5, 0} — **stable invariant**
- Cash is clamped to [0, 1] — current engine behavior

### Regime Classification
- Regime values are the four-regime enum: GOLDILOCKS, REFLATION, INFLATION, DEFLATION
- RiskOn + non-positive inflation → GOLDILOCKS; RiskOn + positive inflation → REFLATION; RiskOff + positive inflation → INFLATION; RiskOff + non-positive inflation → DEFLATION (current zero behavior) — **stable invariant**
- Risk regime mapping: GOLDILOCKS/REFLATION → RISK ON; INFLATION/DEFLATION → RISK OFF

### Flip Watch (R4 Option A — stable invariant)

Covered by `r4FlipWatch.test.ts`:

- Flip Watch is transition telemetry. It does not delay, gate, hold, or alter regime, allocations, VAMS, or persistence of an otherwise valid row.
- No wall-clock confirmation clock (`differenceInDays(asofDate, new Date())` is gone). `detectFlipWatch` has no calendar-day parameter.
- First row / no prior unique persisted trading snapshot → `NONE`
- Current regime equals prior unique persisted trading regime → `NONE`
- Ordinary transition (`regime differs` and `max(|risk|, |infl|) < 2`) → `REGIME_CHANGE`
- Strong transition (`regime differs` and `max(|risk|, |infl|) >= 2`) → `STRONG_FLIP`
- Strong scores without a regime change → `NONE`
- Same-date refresh uses the prior unique **earlier** trading date (current as-of is ignored)
- New compute emits only `NONE` / `REGIME_CHANGE` / `STRONG_FLIP`
- Legacy persisted `BREWING` / `PENDING_CONFIRMATION` remain readable as legacy display copy, not as “waiting”
- Ordinary public `GET /api/ghostregime/today` remains persisted-only (R2). Flip Watch history lookup belongs on compute-capable paths only.

### Stress Override
- Stress override helper triggers only when both conditions met:
  - VIX > 30
  - TR_63(HYG/IEF) <= -0.02
- Helper forces RISK OFF from RISK ON when triggered — **characterization** of the exported function
- `risk_axis` is not recomputed by this helper. R0 found no stored axis/label clash; keep as a test concern, not a proven production incident.

### VAMS
- ✅ VAMS states are -2, 0, or 2
- ✅ VAMS scores use close-to-close returns (NOT total return)
- ✅ VAMS scales map correctly: 2→1, 0→0.5, -2→0

### Data Windows
- ✅ TR_21/TR_63/TR_126/TR_252 use "N observations" approach
- ✅ ETFs/VIX naturally skip weekends/holidays
- ✅ BTC uses calendar observations

## Parity Checklist for 2025-11-28

Anchor date: 2025-11-28 (e.g., BG7283/BH7283 and A2068 in workbook)

### Replay Mode
- ✅ All rows with date ≤ 2025-11-28 load from seed CSV
- ✅ Source is set to "replay" for all seed rows
- ✅ Regime classifications match workbook BG labels
- ✅ Risk regimes match workbook BH behavior

### Computed Mode
- ✅ All rows with date > 2025-11-28 are computed
- ✅ Source is set to "computed" for all computed rows
- ✅ Computed regime uses Option B voting + satellites
- ✅ VAMS uses BTC-USD driver (not workbook selector)

## Calibration Acceptance

- ✅ Calibration improves disagreement vs BG history by ≥10% vs baseline
- ✅ Threshold adjustments are within reasonable bounds
- ✅ Calibrated thresholds maintain regime classification logic

## Error Handling

- ✅ Missing seed file returns 503 with GHOSTREGIME_NOT_SEEDED error
- ✅ Empty seed file (header-only) returns 503
- ✅ Missing market data returns stale=true with MARKET_DATA_UNAVAILABLE
- ✅ Rate-limited data sources return stale=true gracefully
- ✅ Concurrent writes return stale=true rather than corrupting history
- ✅ GHOSTREGIME_NOT_READY includes diagnostics (asof_date_attempted, missing_core_symbols, core_symbol_status, provider_diagnostics)

## Market Data Provider Validation

- ✅ VIX provider is CBOE (not Stooq, not FRED)
- ✅ `core_symbol_status.VIX.provider === "CBOE"`
- ✅ `core_symbol_status.VIX.obs >= 300` (ideally 400+)
- ✅ `core_symbol_status.VIX.ok === true` on normal trading days
- ✅ All core symbols have sufficient history (>= 400 obs for VAMS symbols)

## As-of Date Validation

- ✅ `date` field equals computed `asof_date` (latest common market close across core instruments)
- ✅ `run_date_utc` field equals server date in UTC
- ✅ `date` is always a trading day (not weekend)
- ✅ On weekends, returns last trading day's data with `stale=true` (if available) or `GHOSTREGIME_NOT_READY`
- ✅ No new rows are persisted with weekend dates

## Storage

- ✅ Blob storage uses correct keys
- ✅ History is append-only (JSONL format)
- ✅ Latest is atomic update
- ✅ Meta includes version and lastUpdated timestamp
- ✅ Local file adapter works in dev mode

## API Endpoints

- ✅ `/api/ghostregime/today` returns today's row or 503 if not seeded
- ✅ `/api/ghostregime/history` returns history with optional date filtering
- ✅ Both endpoints check seed status first
- ✅ Both endpoints handle errors gracefully



