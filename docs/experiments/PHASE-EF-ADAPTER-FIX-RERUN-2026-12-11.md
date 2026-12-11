# Phase E/F producers rerun with and without the adapter persistence fix (2026-12-11)

**Question.** The frozen Phase E/F results were produced while the Deers Rock adapter kept the last non-baseline macro value for the rest of a run (commit `115573e`^ behaviour). Do the Phase E/F conclusions change with the fix?

**Not the question.** Reproducing the frozen bytes. The frozen manifest pins KE `4d7e412` and DR `5884ba3` (September); the current stack differs in many Kronos commits, in Deers Rock (arrival gate, rng sub-streams, clinical-v3 seed breaks) and in the adapter. The September stack was not reconstructed, so nothing here proves or disproves the frozen files themselves. `experiment-results/` was not written to; the frozen files are unchanged.

## Method

One Kaggle kernel run (Node 22 LTS, `npx tsx`), KE branch `fix/adapter-macro-persistence` at `08c64f7`, Deers Rock dist built from `c9ffdd7` (`BUILD-STAMP`). Producers: `e4-horizon`, `e5-isolation`, `e6-rewind`, `phase-f-intervention`, `phase-f-ablation`. Five arms, outputs kept per arm:

| arm | adapter | `DR_ADMISSION_PROB` |
|---|---|---|
| fixed-default | fixed (`115573e`) | Deers Rock default (0.0033) |
| fixed-default-r2 | fixed | default, run again |
| prefix-default | pre-fix (`2068cd1`) | default |
| fixed-prob1 | fixed | 1 (always admit, the old regime) |
| prefix-prob1 | pre-fix | 1 |

Raw outputs: `kaggle-bench/kaggle-ci/rerun-2026-12-11/` (git-excluded local copy; not in the repo).

## Results

**Determinism.** fixed-default and fixed-default-r2 agree on every file except `createdAt`, so differences between other arms are real, not noise.

### Phase E isolation (e5): the main finding

`pass` is **false at the Deers Rock default arrival rate in both adapter variants** (fixed and pre-fix): the untargeted sentinels B and C changed when only A was intervened (`bUnchanged`, `cUnchanged` false). At `DR_ADMISSION_PROB=1`, both variants pass; the committed e5 result also passes. So the failure follows the Deers Rock arrival-gate setting, not the adapter fix.

What is known: e5 compares full sector-state hashes, so this shows that B's and C's state differs between runs, not which fields or why. What is not known: whether their sentinel outputs differ or only internal state, and the mechanism. A plausible but unchecked cause is state shared across Deers Rock instances in one process (module-level counters or similar) that an intervened instance advances. Note that Phase F's `allUntargetedSentinelsIdentical` is false in every arm, including the committed result, so isolation anomalies were already present in Phase F. Needs the Deers Rock session or a targeted diagnostic.

### Phase F headline

Criteria: supplyStress direction consistency (80% criterion), occupancy/ICU/mortality.

| arm | occupancy mean (dc) | supplyStress mean | supplyStress dc, per seed |
|---|---|---|---|
| committed Phase F files | 0 (0) | 0.034 | 0.2 [0,0,0,0,0.17] |
| fixed-default | 0.002 (0.2) | 0.003 | 0.2 [0,0,0,0,0.017] |
| prefix-default | 0.002 (0.2) | 0.004 | 0.2 [0,0,0,0,0.020] |
| fixed-prob1 | 0 (0) | 0.011 | 0.2 [0,0,0,0,0.053] |
| prefix-prob1 | 0 (0) | 0.011 | 0.2 [0,0,0,0,0.053] |

Which "frozen" number is canonical is unresolved: the committed `experiment-results/phase-f` files and report give +0.17 (mean 0.034), and the committed copy under `v1-invalid-stale-dist/` has the same values, while `EXP-001-SERIES-RECONCILIATION.md` row 25 quotes +0.219 (mean about +0.044). The first row above is the committed files; it is not a reproduction of anything.

Read-out: the 80% criterion is not met in any arm; ICU occupancy and mortality are zero in every arm; in all arms only seed 46 moves supplyStress. The adapter fix leaves the Phase F statistical summary byte-identical at prob1 and moves supplyStress mean by 0.001 at the default rate. **The Phase F conclusion (partial propagation in one seed, no dose-response) does not depend on the fix.** Only the default-vs-prob1 gap (0.017 vs 0.053 on seed 46) is attributable to the arrival gate; the gap to the committed numbers also spans Kronos changes since September and the Deers Rock rebuild, which this run cannot separate. Occupancy is no longer strictly null at the default rate (0.008 on seed 46, both adapter variants).

### Phase E e4 and e6

- e4 direction consistency: 15/15 cells consistent in every arm. Between pre-fix and fixed at the default rate one cell flips: seed 43, `icuOccupancyRate`, directions `none,+,none` (pre-fix) to `none,none,none` (fixed). At prob1 there is no flip.
- e6 rewind verdicts (`baselineReproducible`, `interventionReproducible`, `interventionConsumed`) are true in every arm.

### Where the fix changes outputs (expected)

Per-run records differ as designed: the held `activeMacroDisaster`/`activeDisaster`, `admissionMultiplier` and `supplyChainPressure` return to baseline after the shock (Phase F: 342 differing fields at default, 271 at prob1; ablation: 1254 and 994; e4: 51 and 24; e6 causal-trace baseline supplyStress 0.4985 to 0.5032). In the ablation the differing fields are only the Deers Rock-side ones (`activeDisaster`, `admissionMultiplier`, `supplyChainPressure`, `supplyStress`, plus `occupancyRate` at the default rate); the climate and economy fields that define the three-edge ablation (for example `gdpTotal`, `gdpDelta`, `weatherTotal`) do not differ, so the KE-side ablation results do not depend on the fix. The ablation was compared at field level, not re-analysed for edge conclusions.

## Not done

- The September stack (KE `4d7e412`, DR `5884ba3`) was not rebuilt, so the committed files were not reproduced and the Deers Rock effect was not separated from other Kronos changes since September.
- The e5 failure at the default rate is not diagnosed.
- The 0.17 versus 0.219 discrepancy inside the repo's own records is not resolved.
- These producers are Deers Rock-backed; results are 5 seeds (42-46, plus 137 in the ablation), a conclusion-level comparison and not a new statistical test.
- Independent verifier and Oracle escalation (REVIEW-PACKAGE.md) have not been done.
