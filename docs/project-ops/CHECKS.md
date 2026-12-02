# CHECKS

## Vercel classification (every PR)

Before opening or merging a PR, report exactly one of:

- `Vercel expected: BUILD` — at least one changed path is outside the V1 safe-skip allowlist (or classification is unclear)
- `Vercel expected: SKIP` — every changed path is in the approved allowlist

Authority: changed paths + [VERCEL_DEPLOYMENT_POLICY.md](../VERCEL_DEPLOYMENT_POLICY.md). Do not use commit-message tokens as skip authority.

This is **expected classification only**. It is not proof that production was rebuilt.

---

## Vercel post-merge verification

After merge, verify what Vercel actually did. Do **not** infer deployment from a green GitHub `Vercel: success` check.

Required fields:

```
Vercel expected: BUILD | SKIP
Merge SHA:
Ignored Build Step: BUILD | SKIP | FAIL-OPEN | UNKNOWN
Deployment ID:
Deployment state: READY | CANCELED | ERROR | OTHER
Deployment target: production | preview | none
Deployment commit:
Production serving deployment:
Production serving commit:
Production alias match: yes | no | not applicable
Live route verification: PASS | FAIL | NOT REQUIRED | NOT CHECKED
Observed result: DEPLOYED | SKIPPED AS EXPECTED | FAIL-OPEN BUILD AS DESIGNED | STOP — DEPLOYMENT MISMATCH
```

Rules:

- **Expected BUILD:** require READY production deployment + matching commit + production alias.
- **Expected SKIP:** require skip evidence (Ignored Build Step classified SKIP and Vercel canceled because exit `0`, or equivalent). Confirm the skipped merge did **not** become the production serving artifact. Normally confirm the prior serving deployment remained. Alternatively accept a newer valid superseding production deployment if its commit/deployment provenance is verified. `main` may legitimately be ahead of the production serving commit. CANCELED alone is not enough.
- **User-facing runtime BUILDs:** verify the relevant live route or endpoint after deployment when practical.
- **CANCELED:** not automatically a skip. Investigate if ignored-build evidence is missing.
- **Preview:** useful QA; not proof of production. First Preview may BUILD when `VERCEL_GIT_PREVIOUS_SHA` is unavailable (**FAIL-OPEN BUILD AS DESIGNED**).
- **Production serving commit** is the Git commit of the READY deployment currently holding `ghost-allocator.vercel.app`.

Definitions: [VERCEL_DEPLOYMENT_POLICY.md](../VERCEL_DEPLOYMENT_POLICY.md) §15.

---

## Verification Steps (Windows/PowerShell friendly)

### 1) Install + run (local sanity)
- npm install
- npm run dev
  - Visit: /, /onboarding, /builder, /ghostregime
  - Basic click-through: no crashes / console spam

### 2) Build + lint/typecheck
- npm run build
- npm run lint

### 3) Core functional checks (manual)

#### Voya-only path
- Complete onboarding with platform=voya_only
- Builder shows "Target Voya mix (set this in Voya)"
- Enter current Voya holdings summing to 100%
- "One-time rebalance (optional)" produces reduce/add deltas

#### Voya + Schwab path
- Complete onboarding with platform=voya_and_schwab
- Builder shows platform split, Schwab lineup, Voya defensive bucket
- Copy clearly says payroll lands in Voya first; manual sweep cadence

### 4) Menu integrity
- Current Voya dropdown includes full OKC menu (core + TDF)
- Recommended mixes only reference canonical IDs from lib/voyaFunds.ts

### 5) Lineup guardrails (automated)
- npm run test:lineups
  - No duplicate tickers
  - Weights sum ~100%
  - Schwab sleeve logic stays consistent (Gold + Commodities separate)

### 5b) Builder smoke test (automated)
- npm run smoke:builder
  - Model portfolio sleeve weights sum ~100%, no negatives, no duplicate sleeve IDs
  - Schwab lineups (standard + simplify): no duplicate tickers (standard only), weights sum ~100%, valid sleeve IDs
  - Voya implementation mixes: all fund IDs valid, weights sum ~100%

### 5c) Smoke pages (routes + GhostRegime APIs)
- Start server: `npm run dev` OR `npm run build && npm start`
- Run: `npm run smoke:pages -- --base-url http://localhost:3000`
- Validates key page routes (200) and GhostRegime APIs (200 or 503 with NOT_READY/NOT_SEEDED)

### 6) Reference data hygiene (automated)
- npm run check:no-reference-data
  - Ensures no reference files are tracked in git

### 7) GhostRegime diagnostics (optional, for parity investigations)
- npm run ghostregime:setup-reference
- npm run ghostregime:why-btc-state -- --date YYYY-MM-DD --source api --base-url https://ghost-allocator.vercel.app
  NOTE: base-url must be root domain (NOT /ghostregime).
- npm run ghostregime:compare-vams-profiles -- --date YYYY-MM-DD
  - Optional: `--json` for machine-readable output. Requires network (Stooq); compares production VAMS (SPY/GLD/BTC-USD) vs diagnostic tickers (VT/GLDM/FBTC).
- npm run ghostregime:vams-drift-study -- --months 12 --end YYYY-MM-DD [--csv path.csv] [--spot YYYY-MM-DD,YYYY-MM-DD]
  - Aggregates prod vs closer-parity sleeve-state agreement over a window; optional regime join from `data/ghostregime/seed/ghostregime_replay_history.csv`. Network (Stooq).

### 7a) GhostRegime VAMS signal audit (read-only)
- Review `docs/ghostregime/VAMS_KISS_SIGNAL_AUDIT.md` after any change to `lib/ghostregime/vams.ts` symbols/thresholds or methodology claims.

### 7b) GhostRegime KISS allocation math (automated, post–KISS 8.0)
Run after changing `lib/ghostregime/allocations.ts`, gold targets in `config.ts`, or `buildWhyCashLine`:
- `npm run test:allocations` — regime targets + INFLATION reference (bearish/neutral/bearish) fixture
- `npm run test:why-cash-copy` — “Why cash” must not claim a sleeve is off when exposure is non-zero
- `npm run test:cash-breakdown` — base cash vs throttle attribution
- `npm run test:max-exposure` — % of max display denominators
- `npm run test:parity` — parity engine unit tests (opt-in snapshot/backtest require `RUN_PARITY_TESTS=1` + local `.local/reference`)

### 8) SEO sanity (manual)
- /robots.txt loads
- /sitemap.xml loads
- /og/default.png loads
- NEXT_PUBLIC_SITE_URL set in production

### 9) GitHub Actions sanity (manual)
- ghostregime-daily workflow YAML validates
- Workflow does not fail on pushes
- Workflow fails closed with `required_configuration_missing` if seed file or cron secret missing
- Workflow publication verification polls public `/today` and `/health` (≤120s) after a successful refresh claim

---

## V1.1 verification (future)
- Confirm model portfolios render correctly on /models
- Confirm builder outputs match chosen model definitions
- Confirm GhostRegime pages have improved visual hierarchy and key info is scannable
- Run copy drift check: `npm run check:ghostregime-copy` (ensures Builder education copy stays centralized)

---

## V7.4 verification (legacy)
- Run regime legend drift check: `npm run check:ghostregime-legend` (ensures regime descriptions stay centralized in lib/ghostregime/regimeLegend.ts)
- Confirm /ghostregime and /ghostregime/methodology both use canonical regime descriptions
- Confirm methodology page has "Regimes at a glance" section with static 2x2 map

---

## V7.6.1 verification (legacy)
- Run parity naming check: `npm run check:parity-names` (ensures no vendor naming in UI/docs)
- Run reference data check: `npm run check:no-reference-data` (ensures no reference data files are tracked)
- Verify `git ls-files data/kiss docs/KISS public/data/kiss` returns nothing

---

## Post-purge verification (only after a history purge)
After running the git history purge (see `docs/ghostregime/HISTORY_PURGE_WINDOWS.md`), verify that reference data is completely removed:

```powershell
# Run all reference data checks
npm run verify:reference-clean
