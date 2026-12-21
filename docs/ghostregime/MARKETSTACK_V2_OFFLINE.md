# GR2-3B · Offline Marketstack v2 qualification

[Adapter and simulator](../../scripts/ghostregime/research/marketstack-v2.ts) operate on synthetic inputs only. Run the [fixtures](../../lib/ghostregime/__tests__/marketstackV2Offline.test.ts) from the repository root.

```powershell
node --import tsx lib/ghostregime/__tests__/marketstackV2Offline.test.ts
```

The [APILayer quickstart](https://docs.apilayer.com/apilayer/docs/quickstart-guide-4) and [v2 reference](https://docs.apilayer.com/marketstack/docs/marketstack-api-v2-v-2-0-0) were reviewed December 20, 2026. The request descriptor follows the EOD example. Field presence, exact timestamp spelling, exchange identity, currency, returned limit and entitlement are assumptions to qualify. Require the caller to supply the expected exchange independently. Reject deviations pending review. No authenticated requests were made.

For each of the eight existing ETF symbols, plan one page covering an inclusive window with trading-session endpoints. Accept exactly one raw positive close per expected date. Treat midnight UTC as a session label. Reject wrong series, duplicate sessions, errors, pagination and gaps. Never log provider payloads. Do not treat raw close as total return, confirmation of availability or proof of adjustment policy.

The in-memory simulation accepts explicit synthetic environment flags and reconciled counters including existing reservations. The caller supplies an independently confirmed billing cycle ID. It counts one unit before parsing and never refunds errors or permits a second attempt for that ticker on the same target. Proposed limits are eight per session, 200 per GhostRegime billing month, and 8,000 across the account. The [billing FAQ](https://marketstack.com/faq) describes per-ticker charges. Model each attempt conservatively.

Recreating the simulation resets state. It cannot authenticate usage, detect stale same-cycle readings, coordinate concurrent workers, enforce a real cap or control another application. Keep live access disabled. A future live path needs rights, independently reconciled usage across clients, durable atomic reservations or a vendor-enforced allocation, credential checks, explicit approval and bounded transport with no retries or redirects. Neither production v1 adapter is replaced here.
