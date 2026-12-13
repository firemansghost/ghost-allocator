# GhostRegime history integrity · GR2-2A

**2026-12-13 · Read-only evidence at [4eb435d](https://github.com/firemansghost/ghost-allocator/commit/4eb435d3e3dc5cfdd462075bf2ab1f12d3d2c4e8).** Preserve every original observation. Exclude legacy replay from performance validation and from explanations that imply modern vote receipts.

## What the public history represents

At 16:15 UTC the public [history](https://ghost-allocator.vercel.app/api/ghostregime/history) contained 2,093 unique dates and no duplicate dates. [Health](https://ghost-allocator.vercel.app/api/ghostregime/health) and [today](https://ghost-allocator.vercel.app/api/ghostregime/today) agreed with the history tip on computation time. These endpoints change over time. The counts below describe the observation date.

| Source | Rows | First and last date | Evidence boundary |
|---|---:|---|---|
| replay | 2,066 | 2017-12-29 through 2025-11-28 | Imported labels and exposures. Original publication times, inputs and model vintage unresolved. |
| computed | 27 | 2026-09-01 through 2026-12-11 | Sparse stored rows. Verify provenance and run evidence before calling a row a contemporaneous publication. |

There are 277 calendar days between the last seed date and the first returned computed date. December 2–4 are also absent. A current tip cannot establish historical continuity. A missing date supplies no evidence of an unchanged decision. Do not count weekends as missed equity sessions or assume all seed weekdays were sessions.

The [seed description](../../data/ghostregime/seed/README.md) leaves the original export and generation process unresolved. The [import specification](IMPORT_SPEC.md) describes the fields. The tracked CSV SHA-256 is `abb72e6362f0989980a87b199d1979b01134289e07bca4528e726b0b80c7f593`. In chronological order all replay rows matched the CSV on date, regime, risk posture, both scores, gold target, three actual exposures and cash. All actual weights plus cash summed to one within 1e-8. All 406 Inflation rows carried a 30% gold target. Today's rule uses 15% in that regime.

## Which fields disagree

The [loader](../../lib/ghostregime/replayLoader.ts) retains regime and risk posture. In the absence of explicit axes it uses a strictly positive score for RiskOn or Inflation and assigns zero to the other side. The CSV lacks axes, tie-break evidence and original run timestamps. A default false tie flag or a run date copied from the row date is insufficient evidence of an original decision.

| Compared with imported labels | Rows |
|---|---:|
| Both derived axes agree | 763 |
| Risk disagreement only | 494 |
| Inflation disagreement only | 593 |
| Both disagree | 216 |
| Total | 2,066 |

Risk disagreement totals 710, inflation disagreement 809 and their union 1,303 (63.1%). **All 2,066 stored regime/posture pairs agree** under the current quadrant mapping. The mismatch concerns interpretation of scores. It cannot quantify wrong trades. Of the 619 Risk On labels mapped to RiskOff, 301 have a zero score and 318 have a negative one. The opposite direction occurs 91 times. A stress override can separate the pre-override risk axis from final posture in the [current engine](../../lib/ghostregime/engine.ts). It cannot independently explain negative scores paired with Risk On. The original mapping, timing and overrides remain unknown.

For [July 7, 2021](https://ghost-allocator.vercel.app/api/ghostregime/explain?date=2021-07-07), both scores are −1, the imported labels are Reflation and Risk On, and the API axes are RiskOff and Disinflation. The explanation endpoint returns the combined row. It does not recreate the original vote process.

The [August forensic review](R0_FORENSIC_AUDIT_2026-08-30.md) previously found 769 regime matches on 1,990 overlapping reconstructed dates. That compared two model vintages. This audit compares fields within each served row. Do not combine those rates. The [R7 harness](../../scripts/ghostregime/research/README.md) builds state from separate frozen panels. This observation supplies no basis for reopening R7. No private panel was run.

## Reproduce the seed comparison offline

Run from the repository root with Node and installed dependencies. No network or writes are required. Recheck the loader if the schema or hash changes.

```powershell
@'
const fs = require('node:fs')
const { parse } = require('csv-parse/sync')
const rows = parse(fs.readFileSync('data/ghostregime/seed/ghostregime_replay_history.csv'), {columns:true})
const counts = [0,0,0,0]
for (const r of rows) {
  const on = r.risk_regime === 'RISK ON'
  const hot = ['REFLATION','INFLATION'].includes(r.regime)
  if (on !== ['REFLATION','GOLDILOCKS'].includes(r.regime)) throw Error(r.date)
  const risk = (+r.risk_score > 0) !== on
  const infl = (+r.infl_score > 0) !== hot
  counts[Number(risk) + 2 * Number(infl)]++
}
console.log(counts) // 763, 494, 593, 216
'@ | node
```

## Treatment pending separate approval

1. Preserve original labels, weights and hash. Label replay as legacy. Withhold inferred axes, vote explanations and presumed execution times from future historical receipts unless original evidence supports them.
2. Keep observed, imported and reconstructed timelines distinct. Show gaps. Require original dated inputs, methodology and publication evidence to upgrade provenance.
3. Before a future presentation change, test negative and zero scores, override cases, explicit axes, absent timestamps, mixed vintages, cutover boundaries and a missing session. Check existing API consumers before changing field nullability.
4. Any reconstruction needs a separate version, immutable input manifest, overlap report, dry run and explicit owner decision. No production writes or repairs follow from this audit.
