# GhostRegime Operational Runbook

## Overview

GhostRegime is a market regime classifier that runs automatically via GitHub Actions on weekdays. This runbook covers operational procedures, troubleshooting, and manual interventions.

## GhostRegime Data Flow

1. **Seed** — CSV at `data/ghostregime/seed/ghostregime_replay_history.csv` provides bootstrap history for dates **≤ cutover** (default `2025-11-28` UTC). Used for deterministic local behavior and to serve history/today for past dates.
2. **Cutover** — Configurable via `NEXT_PUBLIC_GHOSTREGIME_CUTOVER_DATE_UTC`. Dates **after** cutover are not read from the seed.
3. **Persistence** — For dates after cutover, the engine computes from live market data and writes the latest row to Vercel Blob storage. Reads (today, health, history) use this persisted state when available.

### Resilience (last-known-good)

- **Failed refresh does not overwrite blob “latest”** — The engine only calls `writeLatest` / `appendToHistory` when a new row is **valid** (`isValidPersistableSnapshot`) and **not stale** and **not debug**. Provider failures that return a **stale** response **never** write; the previous blob snapshot remains.
- **API honesty** — Stale responses include `serve_metadata` (e.g. `refresh_outcome`, `persisted_snapshot_preserved`, `market_snapshot_lag_days`, `refresh_error_summary`) so operators and the UI can see carry-forward vs a fresh compute.
- **Cold start** — If there is no persisted latest and live data is insufficient, the API returns **503** `GHOSTREGIME_NOT_READY` (no fake latest). The replay seed does not replace blob latest for post-cutover dates.

If the seed is missing or empty, `/api/ghostregime/today`, `/explain`, and `/history` return `503` with `GHOSTREGIME_NOT_SEEDED`. If no latest row has ever been persisted, `/api/ghostregime/health` returns `503 NOT_READY`.

## Daily Workflow

### Automatic Execution

**Schedule**: dual cron Tuesday–Saturday UTC (same workflow / same `refresh=scheduled` path; not a second writer).
- **Primary**: `30 3 * * 2-6` → **03:30 UTC** Tue–Sat ≈ Mon–Fri **21:30 CST / 22:30 CDT** (evening after US equity close, including Friday’s session)
- **Morning recovery**: `30 12 * * 2-6` → **12:30 UTC** Tue–Sat ≈ **06:30 CST / 07:30 CDT** same morning (retry window after overnight provider incompleteness, especially BTC/Yahoo target-key gaps)
- **Workflow**: `.github/workflows/ghostregime-daily.yml`
- **Session policy**: Eligibility is the latest **completed** US core equity session (XNYS calendar: weekends/holidays/exceptional closures excluded, early closes recognized) after conservative multi-provider finalization: `max(official close + 180 minutes, 00:00 UTC on sessionDate+1)`. Both slots resolve the same eligible session until the next session finalizes. The UTC-day bound covers BTC/Yahoo date-key completion risk when equity+180 falls before end of the UTC calendar day (common in daylight time). Calendar age (`max_age_days = 4` on `/health`) is diagnostic only and does **not** decide whether a new session is processed. Dual-cron does **not** backfill skipped intermediate sessions.
- **Already current**: If the primary run already published the eligible tip, morning recovery should take the scheduled **no-fetch** path (`scheduled_served_persisted_no_fetch`) and still run publication verification — not a second compute.
- **Notifications**: Keep primary-slot failure notifies. A green morning recovery does **not** mean the primary never failed; treat slots independently when reading Actions summaries / Slack.
- **Actions** (identical for both slots):
  1. Guard: **fail** the run if seed file missing/empty or `GHOSTREGIME_CRON_SECRET` unset (`required_configuration_missing` — not a healthy skip)
  2. **Scheduled refresh** GhostRegime (`?refresh=scheduled` with cron secret) — serves persisted snapshot without market fetch when it already matches the eligible session; recomputes when the tip predates that session (including unchanged allocations); preserves last-known-good on incomplete/lagging provider data
  3. **Bounded public verification** checks the persisted row's date, engine version, build commit and computation timestamp against `/today` and `/health`. Once both match, it requests `/api/ghostregime/history` with `startDate` and `endDate` set to that date. Exactly one matching row must be present, including on no-fetch runs. An empty list retries all three reads within the original 120 seconds, including requests, body reads and sleeps. Duplicate, stale, malformed or conflicting rows fail immediately. The verifier never repeats the authenticated refresh.
  4. (Optional) Send Slack notification on failure, including verification and configuration failures (selected fields only)

**Scheduled refresh outcomes (M4):** Only supported attempt/outcome combinations may verify successfully: scheduled `scheduled_served_persisted_no_fetch` / `scheduled_recomputed_and_persisted` / `computed_and_persisted`, and manual force `computed_and_persisted`. Unsupported, missing, stale, error, or unpersisted outcomes fail closed.

**Publication verification classification matrix (endpoint observations vs expected):**
| Observation | Behavior |
|---|---|
| Both endpoints match expected persisted identity | Success |
| Both show older snapshots | Retry until deadline |
| One expected / one older | Retry until deadline |
| Different older dates | Retry until deadline |
| Either unexpected newer date | Immediate failure |
| Same date with conflicting required row provenance | Immediate failure |
| Invalid/malformed/non-2xx / health contract failure | Fail closed |
| Unresolved older-row lag at deadline | `persist_claimed_verification_failed` |

**Workflow verification classifications (GR2-1B.1):**
| Classification | Meaning |
|---|---|
| `recomputed_persisted_and_verified` | Recompute/persist claimed and public endpoints converged on that snapshot |
| `existing_snapshot_served_and_verified` | Legitimate no-fetch path; public endpoints still match the intended existing snapshot |
| `refresh_or_persistence_failure` | Refresh returned error/stale/unsupported/unpersisted outcome |
| `persist_claimed_verification_failed` | Refresh claimed success but public reads timed out, conflicted, or never converged |
| `required_configuration_missing` | Seed or cron secret missing — failed run (`scripts/ghostregime/check-workflow-config.mjs`) |
| `invalid_or_unexpected_response` | Malformed / unusable refresh or public response |

Helpers: `scripts/ghostregime/verify-publication.mjs`, `scripts/ghostregime/check-workflow-config.mjs` (deterministic tests in `lib/ghostregime/__tests__/workflowPublicationVerify.test.ts`).

**Manual operator refresh** still uses `?force=1` (see [Marketstack operator refresh](./MARKETSTACK_OPERATOR_REFRESH.md)).

### Pre-push verification (local)

One command runs build, lint, and a focused set of GhostRegime unit tests (persist gate, diagnostics, Stooq parsing, URL/latest UX, Marketstack helpers, flip pressure, serve metadata):

```bash
npm run verify:ghostregime
```

### ETF provider chain (core US symbols)

For **core US ETF symbols** (SPY, GLD, EEM, HYG, IEF, TIP, TLT, UUP), the durable provider chain is:

**Stooq → Yahoo Finance chart (free fallback) → Marketstack EOD (emergency/paid) → fail closed**

1. **Stooq** — primary CSV source (`STOOQ_API_KEY` optional but recommended when Stooq serves the API-key gate).
2. **Yahoo** — automatic free fallback when Stooq is not usable (browser/JS challenge, API-key gate, empty CSV, non-CSV body, HTTP failure, zero rows). No env flag required. Diagnostics: `provider_diagnostics.yahoo_probe`, `feed_routing` (e.g. `Stooq (stooq_browser_challenge) → Yahoo (chart_ok, rows=421)`), `resolvedIds` (`yahoo:SPY`, etc.).
3. **Marketstack** — emergency paid fallback **only if Yahoo also fails**, and only when **both** are set:
   - `MARKETSTACK_ACCESS_KEY` — Marketstack dashboard access key (do not commit)
   - `ALLOW_MARKETSTACK_FALLBACK=true` — explicit opt-in to spend paid quota (**temporary only** — unset once Yahoo fallback is verified in Production)

**Scheduled ETF coverage.** The engine passes the eligible session to the router for the eight ETFs above. A nonempty Stooq series missing that UTC date gets one Yahoo attempt. Use a single series, never patch individual closes or borrow a later bar. Duplicate or invalid target observations remain visible to the publication guard. No extra paid eligibility arises from a date gap, even if the new Yahoo attempt fails. An incomplete Yahoo result after Stooq failure still blocks publication.

Inspect `provider_diagnostics.feed_routing` and `errors` for `target_missing`, `target_duplicate` or `target_invalid`. A source ID identifies the series inspected. Row count, HTTP success and latest date alone cannot certify coverage. The existing engine checks still decide whether history is sufficient and safe to publish. Return only ETF observations through the scheduled UTC target, retaining invalid dates for rejection. Provider probe counts can include later rows. Calls without a scheduled target retain the previous routing.

**M2 guard (fail-closed):** The presence of `MARKETSTACK_ACCESS_KEY` alone is **not** enough to trigger Marketstack calls. Fallback is also blocked during tests (`NODE_ENV=test`), Vercel Preview (`VERCEL_ENV=preview`), and Next.js production builds (`NEXT_PHASE=phase-production-build`). Optional kill switch: `DISABLE_MARKETSTACK_FALLBACK=true`.

**ALLOW is not permanent.** After deploying Yahoo ETF fallback, verify scheduled refresh succeeds with `resolvedIds` showing `yahoo:*` (not `marketstack:*`), then **unset `ALLOW_MARKETSTACK_FALLBACK`** on Vercel Production and redeploy. Enable ALLOW only for an approved paid recovery when **both** Stooq and Yahoo fail.

**Operator discipline (M3):** [MARKETSTACK_OPERATOR_REFRESH.md](./MARKETSTACK_OPERATOR_REFRESH.md) — when to enable paid fallback, controlled refresh checklist, verification, and rollback.

**Preview:** Do not set `MARKETSTACK_ACCESS_KEY` or `ALLOW_MARKETSTACK_FALLBACK` on Preview deployments.

**Unsafe without discipline:** repeated `force=1`, `debug=1` during ALLOW windows, smoke/research scripts with ALLOW enabled, leaving ALLOW on overnight. See the [operator refresh doc](./MARKETSTACK_OPERATOR_REFRESH.md#unsafe-commands--avoid).

**Emergency rollback:** Unset `ALLOW_MARKETSTACK_FALLBACK`; optionally set `DISABLE_MARKETSTACK_FALLBACK=true`; redeploy Production. Details in [operator refresh — rollback](./MARKETSTACK_OPERATOR_REFRESH.md#emergency-rollback).

**PDBC** and **BTC-USD** keep their existing AlphaVantage/DBC and Yahoo→Stooq→CoinGecko paths — they are not routed through the ETF Yahoo/Marketstack chain.

**Usage audit:** [MARKETSTACK_API_USAGE_AUDIT.md](./MARKETSTACK_API_USAGE_AUDIT.md) — call paths, trigger classification, and billing containment (M2 guard implemented).

#### Vercel environment guidance

| Environment | `MARKETSTACK_ACCESS_KEY` | `ALLOW_MARKETSTACK_FALLBACK` |
|-------------|--------------------------|------------------------------|
| **Preview** | Do not set | Do not set |
| **Development** (Vercel) | Do not set | Do not set |
| **Production** | May remain set | **Unset by default**; `true` only during approved emergency fallback, then unset after Yahoo verified |
| **Local dev** | Optional for manual tests | Unset by default; `true` only with budget awareness |

**After M2/M3/M4 / GR2-1B.2 / morning recovery:** Both weekday crons use **`refresh=scheduled`**. Yahoo ETF fallback runs automatically when Stooq fails (no env flag). Marketstack runs only when Yahoo fails **and** ALLOW is set. Cron skips market fetch when the persisted tip already matches the latest eligible completed US equity session (not when calendar age alone is ≤ 4). Redeploy Production after any env change.

**Where to configure Marketstack (emergency recovery only):** Scheduled cron does **not** enable Marketstack by default. Paid fallback is operator-only via temporary `ALLOW_MARKETSTACK_FALLBACK` — see [MARKETSTACK_OPERATOR_REFRESH.md](./MARKETSTACK_OPERATOR_REFRESH.md). Market data for manual `force=1` runs inside the Vercel deployment.

### Manual Execution

**Via GitHub Actions UI**:
1. Go to: `https://github.com/firemansghost/ghost-allocator/actions`
2. Select "GhostRegime Daily Refresh" workflow
3. Click "Run workflow"
4. **Default** (force refresh unchecked): same as scheduled — `?refresh=scheduled`; skips market fetch when snapshot is fresh
5. **Force refresh** (check **Force recompute and persist even if snapshot is fresh**): calls `?force=1`; use to verify provider routing (e.g. Yahoo-only with Marketstack disabled) when preflight would otherwise skip fetch. The job summary **Request routing (debug)** section must show `request mode: manual_force` and `request query: force=1` before the API response is parsed.

**Via API** (requires secret). Use the **root domain** as base URL (not a path like `/ghostregime`):
```bash
curl -H "x-ghostregime-cron: YOUR_SECRET" \
  "https://ghost-allocator.vercel.app/api/ghostregime/today?force=1&cb=$(date +%s)"
```
**Base URL**: Always use the site root (e.g. `https://ghost-allocator.vercel.app`). API paths are `/api/ghostregime/today`, `/api/ghostregime/health`, etc. Do not use `https://.../ghostregime` as the base.

## Endpoints Reference

### `/api/ghostregime/today`

**Public read** (persisted-state only; no refresh):
```bash
curl https://ghost-allocator.vercel.app/api/ghostregime/today
```
- Serves persisted latest only
- Does **not** call market providers
- Does **not** persist
- `data_source: "persisted"`
- `serve_metadata.refresh_attempt: "read"`
- No authentication required
- If no persisted latest exists: `503 GHOSTREGIME_NOT_READY` (`stale_reason: NO_PERSISTED_SNAPSHOT`) — still no provider fetch

**Scheduled refresh** (requires GhostRegime cron secret):
```bash
curl -H "x-ghostregime-cron: YOUR_SECRET" \
  "https://ghost-allocator.vercel.app/api/ghostregime/today?refresh=scheduled"
```
- May skip provider fetch when session-aware preflight says the persisted tip already matches the eligible completed session
- Otherwise computes and persists under existing rules
- Query `cron_secret=` is still accepted; prefer the header

**Force refresh** (requires GhostRegime cron secret):
```bash
curl -H "x-ghostregime-cron: YOUR_SECRET" \
  "https://ghost-allocator.vercel.app/api/ghostregime/today?force=1&cb=$(date +%s)"
```
- Recomputes fresh from market data
- Persists if `stale=false` and the persist gate accepts the row
- `data_source: "computed_forced"` (persisted) vs `"computed_forced_unpersisted"` (compute succeeded but blob write was skipped — see `serve_metadata.persist_rejected_reason`)
- Returns `401` if secret missing/invalid

**Debug mode** (requires GhostRegime cron secret; no persistence):
```bash
curl -H "x-ghostregime-cron: YOUR_SECRET" \
  "https://ghost-allocator.vercel.app/api/ghostregime/today?debug=1"
```
- Recomputes with debug breakdown
- `data_source: "computed_debug"`
- Includes `debug_votes` when compute succeeds
- Never persists
- Anonymous `?debug=1` / `true` / `yes` returns `401` before the engine/provider path

Compute-capable modes (`debug`, `force`, `refresh=scheduled`) share the existing `GHOSTREGIME_CRON_SECRET` boundary (`x-ghostregime-cron` header or `cron_secret` query). Do not put real secrets in docs or logs.

A failed compute uses first-attempt diagnostics only. The engine does **not** call `getHistoricalPrices()` a second time just to rebuild error diagnostics. The normal Stooq → Yahoo → Marketstack chain inside one fetch is unchanged.

### `/api/ghostregime/health`
**Health check**:
```bash
curl https://ghost-allocator.vercel.app/api/ghostregime/health
```

**Response codes**:
- `200 OK` - Latest row exists (may be `status: "WARN"` if stale/old)
- `503 NOT_READY` - No persisted latest row

**Response fields**:
- `ok: true/false` - Service health
- `status: "OK" | "WARN" | "NOT_READY"` - Status level
- `latest` - Full persisted row
- `freshness` - Calendar age (`age_days`, `max_age_days` 4, `is_fresh`) plus session fields (`latest_eligible_session`, `latest_persisted_session`, `session_status`, `computation_valid`)
- `warnings` - Array of warning messages (if any)

## Common Failure Modes (Check First)

1. **503 NOT_READY or NOT_SEEDED**
   - **NOT_SEEDED**: Seed file missing or empty at `data/ghostregime/seed/ghostregime_replay_history.csv`. Add or restore the file and redeploy.
   - **NOT_READY**: No persisted latest row (e.g. Blob not configured, or force refresh never succeeded). Set `BLOB_READ_WRITE_TOKEN` and run a manual force refresh.

2. **401 Unauthorized on force refresh**
   - `GHOSTREGIME_CRON_SECRET` missing or mismatch between Vercel and GitHub Actions. Set in both and ensure values match.

3. **Stale data (MISSING_CORE_SERIES, INSUFFICIENT_HISTORY, etc.)**
   - Check provider status (AlphaVantage, CBOE VIX, Stooq). See “Workflow Fails with Stale Data” and “Missing Core Symbols” below.

4. **Workflow failed: `required_configuration_missing`**
   - Seed file missing/empty or `GHOSTREGIME_CRON_SECRET` unset in GitHub Actions. This is an actionable failed run (not a quiet skip). Fix guard conditions and re-run.

5. **Workflow failed: `persist_claimed_verification_failed`**
   - Refresh reported a successful persist/serve outcome, but public `/today`, `/health` and the single-session history query did not converge on that snapshot identity within 120 seconds (or disagreed / returned unexpected identity). Do **not** treat overall refresh HTTP success alone as proof of verified publication. Inspect step summary verification fields and public endpoints; do not blindly force-refresh.

### Interrupted publication

Latest, history and metadata are separate writes. A stale response can carry the previous row even after storage advanced. Check the failure code and `persisted_snapshot_preserved` before drawing conclusions.

- `LATEST_WRITE_UNCONFIRMED` means the latest write may have reached storage. Preservation is unknown (`null`).
- `HISTORY_APPEND_UNCONFIRMED` means latest was acknowledged and history is uncertain. Preservation is false.
- `METADATA_WRITE_UNCONFIRMED` means the latest and history steps returned successfully. Preservation is false. Verify both public rows independently.

Compare the target date and all three `row_*` identity fields on the public endpoints. Record discrepancies for operator review. Do not automatically force, backfill or rewrite history. Verification checks the requested session only. It cannot certify earlier sessions or the metadata write.

## Troubleshooting

### Workflow Fails with 401 Unauthorized

**Symptom**: `❌ API error: UNAUTHORIZED` — debug, force, or scheduled refresh without a valid cron secret

**Cause**: `GHOSTREGIME_CRON_SECRET` not set or incorrect in GitHub Actions secrets

**Fix**:
1. Go to: `https://github.com/firemansghost/ghost-allocator/settings/secrets/actions`
2. Verify `GHOSTREGIME_CRON_SECRET` exists and matches Vercel env var
3. If missing, add it with the same value as `GHOSTREGIME_CRON_SECRET` in Vercel

### Workflow Fails with Stale Data

**Symptom**: `❌ Stale=true: <reason>`

**Common reasons**:
- `MISSING_CORE_SERIES` - One or more core symbols failed to fetch
- `INSUFFICIENT_HISTORY` - Not enough observations for required windows
- `INSUFFICIENT_HISTORY_VAMS` - VAMS symbols (SPY, GLD, BTC) need >= 400 obs
- `MISSING_TIEBREAK_INPUT` - PDBC data insufficient for tie-break calculation

**Diagnosis**:
1. Check workflow logs for `missing_core_symbols` array
2. Check `core_symbol_status` for provider errors
3. Verify market data providers are operational:
   - **Stooq**: `https://stooq.com/q/d/l/?s=spy.us&d1=...&d2=...&i=d`
   - **CBOE VIX**: `https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv`
   - **AlphaVantage**: Check rate limits (standard published allowance for most datasets: 5 calls/min, **25 requests/day** — see https://www.alphavantage.co/support/; distinguish request quota from endpoint entitlement and account-specific usage)

**Fix**:
- If provider is down: Wait for provider recovery (usually resolves within hours)
- If rate-limited: Wait for rate limit reset (AlphaVantage: daily limit resets at midnight UTC)
- If insufficient history: Check if fetch window is large enough (should be >= 600 calendar days for VAMS)

### Health Check Shows WARN

**Symptom**: `⚠️ Health WARN - Latest: 2025-12-10, Age: 6 days`

**Causes**:
- Weekend/holiday (expected - no new data)
- Workflow failed to run
- Market data providers unavailable

**Action**:
- If weekend/holiday: Normal **only when** publication verification still matched the intended snapshot identity
- If weekday: Check workflow logs for failures / `persist_claimed_verification_failed`
- If persistent: Check provider status and Vercel deployment

Publication verification is separate from freshness WARN. A WARN age with a matching verified snapshot can be legitimate; a successful refresh followed by public reads that never show the claimed date is a verification failure.

### Missing Core Symbols

**Symptom**: `missing_core_symbols: ["VIX", "PDBC"]`

**Diagnosis**:
1. Check `core_symbol_status` in workflow logs or health response
2. Look for provider-specific errors:
   - **VIX (CBOE)**: Check if CSV URL is accessible
   - **PDBC (AlphaVantage)**: Check rate limits, API key validity
   - **ETFs (Stooq)**: Check if symbol mapping is correct; check `provider_diagnostics.stooq_probe` for HTTP/body/outcome

**Provider-specific fixes**:
- **AlphaVantage**: Verify `ALPHAVANTAGE_API_KEY` in Vercel env vars
- **CBOE VIX**: Usually reliable, check if CSV format changed
- **Stooq**: Stooq may return **API-key / captcha instructions** (plaintext) instead of CSV when `STOOQ_API_KEY` is not set. Obtain a key via [Stooq get_apikey](https://stooq.com/q/d/?s=spy.us&get_apikey), then set `STOOQ_API_KEY` in Vercel. Responses are classified as `stooq_apikey_gate` in `stooq_probe`, not as “empty history” without explanation.
- **BTC-USD**: **Yahoo Finance chart** is the primary bootstrap provider (600+ calendar days). Fallback order: **Yahoo → Stooq `btcusd` → CoinGecko public (recent-only)**.
- **Core ETFs (SPY, GLD, …)**: **Stooq → Yahoo chart (free) → Marketstack (emergency/paid, ALLOW-gated) → fail closed**. Check `yahoo_probe`, `stooq_probe`, and `feed_routing` in diagnostics.

### Typical Provider Issues

**AlphaVantage (PDBC)**:
- **Rate limit (published standard)**: 5 calls per minute and **25 requests per day** for most datasets on the standard/free allowance ([Alpha Vantage support](https://www.alphavantage.co/support/)). Do not treat older “500/day” text as current. Request quota is distinct from endpoint entitlement and any account-specific premium usage.
- **Envelope estimates**: Any local request-envelope counts in diagnostics or operator notes are **estimates**, not measured capacity guarantees.
- **Fix**: Wait for rate limit reset or upgrade to a higher tier if entitled
- **Fallback**: System automatically uses DBC (Stooq) as proxy

**CBOE VIX**:
- Treat M/D/YYYY or MM/DD/YYYY as UTC session dates. Require unique Date and Close headers and an unquoted, fixed-width column layout.
- The parser rejects the batch on an ambiguous structure or an impossible or malformed date because the row cannot be safely scoped. Valid dated rows outside the requested interval or after the scheduled UTC target skip price validation. Inside the interval require a finite positive decimal close. A malformed close rejects the batch even if a valid target row exists.
- Check the VIX provider diagnostic for `CBOE VIX invalid structure`, `CBOE VIX invalid date` or `CBOE VIX invalid close`. Valid duplicates stay visible to session validation. Parsing does not establish historical session completeness.
- **Network timeout**: Retry usually works

**ETF observation integrity**

For SPY, GLD, EEM, HYG, IEF, TIP, TLT and UUP, check provider diagnostics for
`invalid_etf_observation`. A malformed observation rejects that symbol's batch
and stops further fallback for that symbol. Other symbols continue. Preserve
the failed result for diagnosis. Do not infer a provider outage from it.

- Stooq accepts the recognized daily CSV header with or without Volume. Require
  matching row width, a real YYYY-MM-DD date and a finite positive decimal close.
- Every nonempty Yahoo ETF response must have one result, one quote series,
  no chart error and an exact match between meta.symbol and the requested ticker.
  Reject ambiguous or missing identity before filtering dates. Do not escalate
  such a rejection to a paid source. Empty results retain the outage path.
- Yahoo requires aligned timestamp and close arrays, positive integer epoch
  seconds and finite positive numeric closes within the requested interval.
  Scheduled Yahoo requests may omit one explicit null only for a matching
  ticker on a unique trading date before a complete active window (252
  equity sessions for SPY and GLD, 63 for the other six). SPY and GLD must
  retain at least 400 distinct valid sessions. Reject duplicates, off-calendar
  dates, unavailable calendars and multiple in-range nulls on this path.
  Inspect `yahoo_probe[symbol].omitted_null_day`. No price is filled and
  the first return across the gap is left undefined. Unscheduled requests
  remain strict. Missing timestamps without a null are a separate window
  integrity issue.
- For scheduled requests, exclude proven later UTC dates before checking
  their closes. Require valid row structure and date identity first. A series
  containing only later dates stops with `after_target_only` and cannot
  initiate another fallback. Other invalid prices still fail closed.
- Valid duplicates remain visible to session validation. Transport and empty
  response handling retain their existing fallback rules. This check alone
  cannot establish calendar completeness or confirm the price basis.

**Stooq**:
- **API key required**: Plaintext body starting with “Get your apikey” means CSV was not returned — configure `STOOQ_API_KEY`.
- **Browser / JS challenge**: HTML bodies mentioning JavaScript or browser verification are classified as `stooq_browser_challenge`. For **BTC-USD**, Yahoo is primary. For **core ETFs**, Yahoo chart fallback runs automatically after Stooq failure.
- **Symbol mapping**: Verify `STOOQ_SYMBOL_MAP` in `lib/ghostregime/marketData.ts`
- **Diagnostics**: `provider_diagnostics.stooq_probe[symbol].body_preview` shows the first ~500 chars of the response; `outcome` distinguishes `stooq_apikey_gate`, `stooq_browser_challenge`, `non_csv_unexpected`, `csv_ok`, etc.

**BTC-USD refresh (VAMS bootstrap)**:
- **Provider order**: Yahoo Finance chart → Stooq `btcusd` (optional) → CoinGecko public (recent-only gap-fill).
- **VAMS requirement unchanged**: `vams_min_observations_at_asof` = **400** at market as-of. Do not lower this gate.
- **CoinGecko public**: Cannot bootstrap 400+ observations — public tier is capped to ~**360 calendar days** (`coingecko_public_lookback_limited` / `coingecko_public_lookback_exceeded` in `provider_diagnostics.btc_probe`). Not bootstrap-capable.
- **Failed refresh**: Insufficient input history preserves latest before writes. For storage failures see **Interrupted publication**.
- **Deploy before CI passes**: The daily GitHub workflow calls **Vercel Production** (`?refresh=scheduled` by default, `?force=1` only on explicit manual selection). Code and env changes must be **deployed to Vercel Production** before the workflow will see the fix.
- **Slack**: `SLACK_WEBHOOK_URL` is optional; missing webhook does **not** cause refresh failure.

## Environment Variables

### Vercel (production)

| Variable | Purpose |
|----------|---------|
| `GHOSTREGIME_CRON_SECRET` | Secret for force mode; must match the value in GitHub Actions. If missing, force refresh returns 401. |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob storage token. Required for persisting latest row and history. If missing, persistence fails and health can stay NOT_READY. |
| `ALPHAVANTAGE_API_KEY` | AlphaVantage API key for PDBC (optional; falls back to DBC via Stooq if unset). |
| `STOOQ_API_KEY` | Stooq CSV download API key (required when Stooq serves the captcha/API-key gate instead of CSV for `/q/d/l/`). Append to requests server-side; do not expose as `NEXT_PUBLIC_*`. |
| `MARKETSTACK_ACCESS_KEY` | Optional paid Marketstack fallback for core ETF symbols when Stooq fails. Required in Vercel Production for the live API used by the daily workflow. GitHub Actions secrets alone do not provide this env var to the deployed Vercel function. After adding/changing this env var, redeploy Production. |
| `NEXT_PUBLIC_GHOSTREGIME_CUTOVER_DATE_UTC` | (Optional) Cutover date for seed vs persistence; default `2025-11-28T00:00:00Z`. |
| `NEXT_PUBLIC_GHOSTREGIME_MODEL_VERSION` | (Optional) Overrides the repository default model version (`ghostregime-v1.0.4` in source). If production is pinned to an older value, a new deploy will **not** show the repository default until this env var is updated. Do not assume the live effective version equals the repo default. |

Seed presence is not an env var: the app expects the seed file at `data/ghostregime/seed/ghostregime_replay_history.csv` in the repo. If missing or empty, today/explain/history return 503 NOT_SEEDED and the daily workflow skips.

### GitHub Actions

| Variable | Purpose |
|----------|---------|
| `GHOSTREGIME_CRON_SECRET` | Must match Vercel; used in `x-ghostregime-cron` header for force refresh. If unset, workflow skips. |
| `SLACK_WEBHOOK_URL` | (Optional) Failure notifications. |

## Manual Interventions

### Force Refresh After Provider Recovery

If a provider was down and is now back:
```bash
# Check health first
curl https://ghost-allocator.vercel.app/api/ghostregime/health

# Force refresh (requires secret)
curl -H "x-ghostregime-cron: YOUR_SECRET" \
  "https://ghost-allocator.vercel.app/api/ghostregime/today?force=1&cb=$(date +%s)"
```

### Verify Latest Row

```bash
# Check health
curl https://ghost-allocator.vercel.app/api/ghostregime/health | jq '.latest'

# Check specific fields
curl https://ghost-allocator.vercel.app/api/ghostregime/health | jq '.latest.date, .latest.regime, .latest.stale'
```

### Debug Regime Calculation

```bash
# Get debug breakdown (requires GhostRegime cron secret)
curl -H "x-ghostregime-cron: YOUR_SECRET" \
  "https://ghost-allocator.vercel.app/api/ghostregime/today?debug=1" | jq '.debug_votes'
```

## Monitoring

### GitHub Actions Logs

The refresh step prints known categories, bounded counts, canonical dates and allowlisted symbols. Slack uses a short failure summary or verification classification and timing. Unknown fields stay unknown. Provider text, URLs, body previews, raw metadata, rejection messages and arbitrary errors must stay out of public reports. The verifier still reads the original runner-local response. Never upload it as an artifact.

For a missing target, compare the eligible date, missing symbols, observation counts, latest parsed date and probe status. A later BTC date or a successful parser status cannot establish that the requested close exists. Pre-parser timestamps and rejected-close counts are unavailable here. Do not infer the upstream cause, repeat a refresh or enable a paid provider for diagnostics.

To check a workflow edit offline, extract the two inline Python blocks from the YAML, substitute a temporary directory for runner paths, and mock the Slack transport. Exercise stale BTC, API error, malformed JSON, rejected persistence, no-fetch, persisted scheduled and forced responses. Put a unique sentinel in nested previews, messages, routes, unknown symbols and error text. Require absence from stdout, stderr, summary and notification payloads, failure for rejected responses and unchanged verifier input. Compare the trigger, authenticated request, guard and verification commands with the base commit.

- Location: `https://github.com/firemansghost/ghost-allocator/actions`
- Check workflow summary for:
  - Force refresh success/failure
  - Health check status
  - Missing core symbols
  - Provider errors

### Vercel Function Logs
- Location: Vercel Dashboard → Your Project → Functions
- Check for:
  - API errors
  - Provider fetch failures
  - Persistence errors

### Health Endpoint
- Monitor: `https://ghost-allocator.vercel.app/api/ghostregime/health`
- Alert on: `ok: false` or persistent `status: "WARN"` on weekdays

## Emergency Procedures

### System Not Ready (503)

**If health returns `NOT_READY`** (no persisted latest row):
1. Confirm seed file exists and is non-empty: `data/ghostregime/seed/ghostregime_replay_history.csv` (see `data/ghostregime/seed/README.md`).
2. Confirm `BLOB_READ_WRITE_TOKEN` is set in Vercel.
3. Run a manual force refresh (with valid `GHOSTREGIME_CRON_SECRET`). After a successful force, health should return 200.

**If today/explain/history return 503 with `GHOSTREGIME_NOT_SEEDED`**:
1. Add or restore the seed CSV at `data/ghostregime/seed/ghostregime_replay_history.csv` and redeploy.

### Persistent Stale Data

**If stale persists for multiple days**:
1. Check all provider statuses
2. Verify environment variables are set
3. Check Vercel deployment status
4. Review function logs for errors
5. Consider manual force refresh after provider recovery

### Data Corruption

**If history or latest appears corrupted**:
1. Check Blob storage directly (Vercel Dashboard)
2. Verify the **effective** model version (repository default `ghostregime-v1.0.4`, unless `NEXT_PUBLIC_GHOSTREGIME_MODEL_VERSION` overrides it)
3. If needed, bump model version to start fresh (in `lib/ghostregime/config.ts`)

### R3 post-deployment rollout (C1 inflation semantics)

R2 made ordinary public `/today` persisted-only. Scheduled-refresh preflight does **not** invalidate a fresh row solely because `row_engine_version` differs from current `MODEL_VERSION`. R3 therefore does **not** activate on the next ordinary public read.

After the R3 merge is deployed (do not run this from a local implementation branch):

1. Deploy the merged R3 commit to production
2. Verify the effective deployed `MODEL_VERSION` (check for an env override of `NEXT_PUBLIC_GHOSTREGIME_MODEL_VERSION`)
3. Perform **one** authenticated force refresh (`?force=1` with `GHOSTREGIME_CRON_SECRET`)
4. Verify the persisted row was computed under the new model version (`row_engine_version`)
5. Verify public `/api/ghostregime/today` serves that persisted row
6. Verify `/api/ghostregime/health` is healthy

Do not force-refresh before the new deployment is live. Do not rely on the next scheduled refresh to pick up C1.

### R5B post-deployment rollout (v1.0.4 namespace)

Do **not** run this from a local implementation branch. Deployment is a separate authorized operator event.

v1.0.4 uses a new, initially empty Blob namespace (`ghostregime-v1.0.4/...`) via existing `MODEL_VERSION` prefixing. After a future production deploy, public GhostRegime may correctly report `NOT_READY` until the authorized controlled first refresh seeds v1.0.4.

Do not:
- read v1.0.3 as v1.0.4
- copy historical latest into the new namespace
- silently fall back across model versions
- rewrite Blob keys
- change fail-closed behavior to avoid the empty-namespace window

Before the first refresh:

1. Confirm no stale Vercel `NEXT_PUBLIC_GHOSTREGIME_MODEL_VERSION` masks the repository default `ghostregime-v1.0.4`
2. Deploy the merged R5B commit to production
3. Perform **one** authenticated force refresh (`?force=1` with `GHOSTREGIME_CRON_SECRET`)
4. Verify `row_engine_version` / `engine_version` = `ghostregime-v1.0.4`
5. Verify public `/today` and `/health` against the new namespace
6. Leave the old `ghostregime-v1.0.3` namespace untouched

## Quick Reference

**Force refresh**:
```bash
curl -H "x-ghostregime-cron: SECRET" \
  "https://ghost-allocator.vercel.app/api/ghostregime/today?force=1"
```

**Check health**:
```bash
curl https://ghost-allocator.vercel.app/api/ghostregime/health
```

**Debug mode** (authenticated):
```bash
curl -H "x-ghostregime-cron: SECRET" \
  "https://ghost-allocator.vercel.app/api/ghostregime/today?debug=1"
```

**Normal read**:
```bash
curl https://ghost-allocator.vercel.app/api/ghostregime/today
```















## Optional scheduled calculation-window protection

Off by default. Only the literal server value `GHOSTREGIME_ENFORCE_WINDOWS=true`
enforces these checks. Keep unset pending separate operational approval.
Shadow logging is independent. Neither switch enables the other.

After the existing scheduled target check passes, inspect the same fetched
panel through the target before computing or writing. Require the latest
252 equity sessions for SPY and GLD, 252 UTC days for BTC and 63 matching
returns from 64 closes for each. Preserve the 400-observation minimum.
Check the other required ETFs over 63 sessions, including DBC mapped to
PDBC, and align all three ratio pairs. No retries or provider changes.

- `CALCULATION_WINDOW_INVALID` indicates a rejected window. Inspect
  `stale_detail` for the first reason, affected series and date when known.
- `CALCULATION_WINDOW_UNVERIFIED` indicates a calendar or inspection failure.
- Either failure preserves the saved snapshot and skips all writes.
  Without a prior snapshot the engine reports `GHOSTREGIME_NOT_READY`.
  A persistent missing session can prevent publication across multiple runs.
- Older gaps with sufficient depth, zero volatility and unverified VIX
  continuity remain advisory in enforcement. Only shadow uses the spot calendar. A pass cannot certify VIX
  continuity. Review those limits before activation. To disable, remove
  the enforcement setting on the next approved deployment.

## Optional scheduled window shadow

Disabled unless the server environment value `GHOSTREGIME_WINDOW_SHADOW`
is exactly `true`. Enabling is a separate operational decision. No workflow
edit, new schedule or additional provider credentials are needed. Leave
unset or remove the opt-in to disable on the next deployment.

For each scheduled execution that obtains a panel, look for one best-effort
server log event `ghostregime_window_shadow_v1` with the target date. The
observer runs synchronously after the engine's write decision. It can add
latency. It cannot initiate storage or provider requests. No fields are
added to responses, snapshots or history. Public reads, debug, force,
preflight exits and failures before a panel is returned have no receipt.
Missing logs are unknown. Do not rerun a refresh to obtain a receipt.

- `writesCompleted` means all three engine writes returned successfully.
  False can include partial writes. Always verify publication independently.
- `blocked` reports an input rejection under the diagnostic rules. Investigate
  these first when writes completed. Existing baseline input rejections can
  also yield this status. Compare the scheduled workflow and stored target.
- `review` reports unresolved checks. A missing expected calendar can
  produce `VIX:vix_calendar_unverified`. A covered spot date mismatch
  produces `VIX:vix_window` under `blocked` after baseline checks pass.
  Check for additional warnings such as older gaps and zero volatility.
- `clean` means no diagnostic finding. It never grants permission to publish.
- `inspection_error` and `skipped_size` (over 10,000 rows) are unknowns.
  Errors and warnings are grouped by instrument or pair and reason. No
  prices, raw errors, provider payloads or URLs belong in these logs.

The current scheduled validator remains authoritative. No evidence is
collected while the flag is off. Review reports across completed sessions
before proposing any publication rule change.

### GR2-5G · Spot VIX shadow proposal

Keep both switches unset. Only the observer passes the expected spot dates
to the inspector. A shadow rejection cannot stop writes. A valid equity
target remains mandatory. Never schedule an extra run for a VIX-only day.

The bounded hypothesis in `vixCalendar.ts` covers 2023–2027 weekdays
except observed New Year, Good Friday and Christmas. Domestic holiday
morning sessions and early closes count. January 9, 2025 had a special
morning session. Review C1 notices for exceptional closures before each
year and whenever hours change. The 2027 schedule is prospective. An
unsupported date, closed target or short calendar cannot yield a verified
window. No borrowing later labels, filling gaps or inferring release time.

Sources reviewed December 25, 2026

- [Cboe spot index holiday policy](https://cdn.cboe.com/resources/release_notes/2021/Schedule-Update-CSMI-Extended-Dissemination-Schedule.pdf)
- [C1 hours and 2027 holiday schedule](https://www.cboe.com/about/hours/us-options/)
- [January 9 special hours](https://cdn.cboe.com/resources/schedule_update/2025/Cboe-to-Observe-National-Day-of-Mourning-on-Thursday-January-9-2025.pdf)
- [FRED VIXCLS](https://fred.stlouisfed.org/data/VIXCLS) for 2023 date coverage
- [Cboe historical spot series](https://www.cboe.com/tradable-products/vix/vix-historical-data) for 2024 through December 24, 2026

Proposed pilot, subject to separate approval after merge

1. Confirm enforcement is unset. Enable only shadow in a separately approved
   deployment. Verify build identity. Use existing scheduled attempts only.
2. Observe at least 20 distinct eligible targets including a C1 holiday
   morning in a lookback and a month boundary. Record target, slot, build,
   sanitized status and counts, write outcome, and public row agreement.
   Track attempts separately from targets. No panel or log means unknown.
3. Require 20 independently reconciled VIX windows with target coverage,
   no unexplained discrepancies and no change in writes, calls or latency
   sufficient to disrupt scheduling. A baseline rejection can mask VIX
   checks. Exclude these attempts from the 20. Investigate a missing target
   separately from a historical gap. Compare later scheduled evidence only.
4. Stop on unexpected side effects, sensitive logging or inconsistent
   outcomes. Remove the shadow opt-in through an approved deployment and
   verify the prior behavior. Never auto-enable enforcement. A persistent
   gap can affect 20 subsequent spot windows. Require separate review of
   availability, staleness tolerance and recovery before any enforcement PR.

### GR2-5I · Shadow receipt collection (proposed, disabled)

The search token remains `ghostregime_window_shadow_v1`. Require numeric
`schemaVersion: 2` and `calendarRevision: spot-vix-2023-2027-r1` for this
pilot. Never infer a successful VIX check from older receipts or an empty
error map. The panel status and the VIX comparison are separate.

| vix.state | Evidence | Treatment |
| --- | --- | --- |
| completed | result is match or mismatch, dates are the actual final 21 UTC keys in the bounded panel | Compare all 21 to the independent reference. A mismatch needs review. |
| skipped | reason is invalid_target, baseline_rejected or row_limit | No dates. Inspect the baseline or size limit. |
| inconclusive | reason is calendar_unavailable, invalid_dates, no_comparison or inspection_error | No dates. Hold for investigation. |

Only count a completed match after external reconciliation. Require 21
strictly increasing real ISO dates ending at the target and check the
revision. Never accept dates from the expected list as observed evidence.
A completed VIX comparison can coexist with another symbol's rejection.
Retain that exception. A missing event, malformed record, unsupported
schema, truncation, failed sink or ambiguous request pairing is unknown.
Do not replay the scheduled job. There is no new storage or logging path
outside the explicitly enabled observer.

Use only the approved production deployment and actual run interval.
Correlate platform request metadata to the workflow attempt. Preserve
separate retries and deduplicate by deployment, request and target.
Different receipts for one identity are a conflict. Count unique targets,
not executions. Retain only validated labels, findings, timestamps, IDs
and verification outcomes in the approved private audit record. Never
copy raw logs. Prove retrieval after the source record expires before
relying on the collector. Keep both switches unset pending approval.
