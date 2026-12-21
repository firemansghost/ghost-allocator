# GR2-3A · Offline provider checks

[Candidate inspection](../../scripts/ghostregime/research/provider-integrity.ts) compares already normalized histories without fetching or selecting a live source. Run the [fixtures](../../lib/ghostregime/__tests__/providerIntegrity.test.ts) with the following command from the repository root.

```powershell
node --import tsx lib/ghostregime/__tests__/providerIntegrity.test.ts
```

The December 15 fixture models a 403 followed by a successful response with 412 rows ending December 14. It characterizes the existing router. The proposed check abstains when the target is missing. If production routing changes later, review that characterization explicitly.

Use a finalized equity target supplied by the caller. Preserve ETF priority (Stooq then Yahoo) and BTC priority (Yahoo then Stooq). Check each separately using the existing target and bounded integrity validators. Require the last 400 daily calendar observations for BTC, 400 equity sessions for SPY and GLD, and 63 equity sessions for the other six eligible ETFs. These are current configuration values. Requiring every expected date is a stricter offline proposal. A later bar cannot fill an earlier gap. No cross-provider splicing.

A result names a candidate only. Do not feed its unfiltered input directly to the model. An upstream parser may already have discarded duplicates or bad rows. The helper cannot recover those or prove source finality. Paid requests, PDBC, VIX, CoinGecko gap filling, model behavior and persistence remain outside this comparison.
