# Phase E/F producers rerun with and without the adapter persistence fix (2026-12-11)

> **Read with the corrections of 2026-12-23 at the end.** They limit what the P-004 comparisons below show, and note which results have changed on the later branch. The original text is unchanged.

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

What is known: e5 compares full sector-state hashes, so this shows that B's and C's state differs between runs, not which fields or why. What was not known from our hashes is explained in the next paragraph. Note that Phase F's `allUntargetedSentinelsIdentical` is false in every arm, including the committed result, so isolation anomalies were already present in Phase F. 

**Cause (reported by the Deers Rock session, 2026-12-12; the source lines were spot-checked, the reproduction was not rerun here).** Deers Rock worlds in one process share module-level counters (scenario, patient, charge, microbiology, blood bank, dialysis, nutrition and others): `createWorld` resets them only at creation, after which every world advances the same counters. Some selections are computed from them: the microbiology specimen type is `list[orderCounter % 6]` (`microbiology.ts` line 79) and blood type and Rh use `unitCounter % 4` and `% 8` (`blood-bank.ts` lines 72-73). If the intervened sentinel A places a different number of orders, B's and C's specimen types shift, so their state differs in content as well as in counter-derived IDs. The arrival gate itself draws only from each world's own random stream, so it is not the leak.

- At `DR_ADMISSION_PROB=1` B and C differed only in counter-derived IDs (for example a charge number off by the charges A issued); with digits masked they were identical.
- At the default rate B and C also differed in content (specimen types from about micro order 9-10 on).
- **Why only the default rate exposes it is unverified.** The Deers Rock session's guess: at `DR_ADMISSION_PROB=1` the injection does not change A's order count before B's, or lands on the same remainder.
- Their reproduction stepped Deers Rock directly (3 worlds, seeds 42-44, 200 steps, events injected into A only), not through the Kronos adapter and not with the e5 hash; other seeds were not tried.
- This is a property of the Deers Rock stack, not of the adapter change. It also makes the isolation claim ("untargeted sentinels unchanged") conditional: sentinels in one process are not fully independent, and Phase F's `allUntargetedSentinelsIdentical` being false in the committed run is probably the same effect (not tested on the September build).
- Options: per-world counters in Deers Rock (touches its frozen determinism hash, so a Deers Rock owner decision; nothing started), or on the Kronos side run each sentinel in its own process, or exclude counter-derived IDs and the microbiology and blood-bank selections from the isolation hash.

**Caveat: the e5 intervention is now one tick long.** `e5-isolation.ts` injects `supply_chain_pressure` 0.8 and `active_disaster` into sentinel A's Deers Rock queue once, before tick 1, over a 20-tick horizon. Before the adapter fix A held those values for the whole horizon. With the fix the adapter sees baseline in the packet on tick 2 while the hospital still holds the injected values, so it sends the resets and the intervention lasts one world tick. e5 can still pass (`aChanged` stays true), but in both fixed arms it tests a much shorter intervention than the committed run did, so the e5 verdicts are not like-for-like with the committed result. Found in the independent review of this branch (2026-12-12); confirmed against the source. To keep a sustained intervention in e5, inject on every tick or through a macro event the adapter itself sends.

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

## P-004 and verify-facts (added 2026-12-12)

Same five arms and the same Kaggle setup as above (Deers Rock `c9ffdd7` build; Kronos branch at `69272b5`). Producers: `run-dr-counterfactual` (30 seeds, 42-71), `p004-horizon` (h20 and h60), `scripts/verify-facts.ts`. Raw outputs in `kaggle-bench/kaggle-ci/rerun-2026-12-11/` (git-excluded).

**Determinism.** The repeat arm matches on every summary and the horizon comparison; only per-run `capturedAt` timestamps differ.

**Fix versus pre-fix adapter: no P-004 significance changes.** Across all 209/206 (default rate) and 202/198 (always-admit) metrics, no metric flips between significant and not significant. Headline counts are identical between adapter variants: 8 significant with 2 surviving FDR and Bonferroni at the default rate, and 6 significant with 0 survivors at `DR_ADMISSION_PROB=1`. The fix does change 16 metric records at each rate (effect sizes and a few metric names that appear or disappear: `_staffAvailabilityModifier` and `startTick` appear only with the fix, which is the reset behaviour being visible in the state).

**Fix versus the committed P-004 claim (30 seeds, 6 uncorrected significant, 0 FDR, 0 Bonferroni).**
- At the always-admit rate the counts reproduce: 6 significant, 0 FDR, 0 Bonferroni, with the same six metrics (`gdpGrowthRate`, `inflationRate`, `marketIndex`, `rdSpending` twice, `patents`).
- At the Deers Rock default rate there are 8 significant and 2 survivors of both FDR and Bonferroni. The two extra metrics are `world.state._coderLearningState.outcomes.length` and its `lastTickState` twin: Deers Rock's learned-outcome count, an internal bookkeeping field (not one of the primary outcomes) that is not in the committed metric set. Mean difference -1.25 outcomes (Cohen's d -1.17, Bonferroni-adjusted p 0.032) with the fix; -1.44 (d -2.28, p about 2e-5) with the pre-fix adapter. Both clear Bonferroni. So the "0 Bonferroni survivors" statement does not hold on the current Deers Rock build at its default rate, with or without the fix; it is driven by the Deers Rock stack, not the adapter change. The committed claim is untouched, since it describes the September run.
- Testable and degenerate counts also differ from the committed 106 and 93 (112 and 97 with the fix at the default rate), because the metric set differs.

**verify-facts.** 13/13 pass with the fixed adapter in both rates and in the repeat. With the pre-fix adapter it passes 12/13: "Test suite: >= 175 tests passing" fails (343 tests, non-zero exit) because `verify-facts` runs the whole vitest suite and the two new persistence regression tests fail against the pre-fix adapter. No paper-claim check changed with the fix.

**Reproduce gate (`scripts/reproduce.ts`, run on Kaggle 2026-12-12 with the fixed adapter, Deers Rock `c9ffdd7`, default arrival rate): 5/5 deterministic gates pass, RESULT: REPRODUCIBLE.** Type-check clean; 345 tests in 39 files pass; `verify-facts` 13/13; the P-003 calibrated regeneration (seeds 42..71, in memory) matches the committed artifact on all 1233 metric paths within 1e-6 (19 significant, 1 FDR, 1 Bonferroni, 0 GDP); the sensitivity-sweep gate passes. The informational P-004 rerun gives 209 metrics, 8 significant (2 FDR, 2 Bonferroni), not the committed 212 metrics / 14 significant of the `p004-summary.json` artifact (a different file from the 30-seed one compared above); the script's own note that Deers Rock is unseeded is out of date, since repeats were identical here. Two kernel-side workarounds, neither changing the repository: the kernel copy got a 60 s vitest timeout (the repo has no vitest config, and Kaggle CPUs time out heavy suites at 5 s) and was made a throwaway git repository whose HEAD is the shipped tree, because `reproduce.ts` restores committed artifacts with git and, without a repository, deletes them (a first run failed the P-003 gate that way, from my setup and not from the code). Pre-fix adapter not run: the suite step fails by design against it.

**Not examined:** the committed September P-004 and Phase E/F files were not reproduced (same limit as above).

## Mid-run rewind on the merged Deers Rock build (added 2026-12-12)

Check script and outputs: `kaggle-bench/kaggle-ci/rerun-2026-12-11/scripts/replay-check.ts` and `.../replay/` (git-excluded). Fresh worlds (seed 42, the five-sector era world), checkpoint at tick K in {10, 30, 60}, continue 10 ticks, compared with a straight run to K+10; at the default rate and `DR_ADMISSION_PROB=1`.

- **`c9ffdd7`:** rewound equals straight in all six cases; two continuations from one rewind point differ (shared module-level counters).
- **`60da711` (per-world counters), adapter unchanged:** rewound differs from straight in all six cases (counters restart at 0 on rebuild); two continuations from one rewind point are identical.
- **`60da711` with the adapter now saving and restoring `World.counters`:** rewound equals straight in all six cases, record counts identical, repeated branches identical. Full suite 346/346 on both builds; the new regression test fails (345/346) on the merged build with the previous adapter. The reproduce, P-004, e5 and e6 results above were not rerun on this combination.

**e5 and e6 on the merged build with the counters change (2026-12-12, Kaggle; Deers Rock `60da711` built from a source export, adapter at `fd92951`; arms: default rate, a repeat, `DR_ADMISSION_PROB=1`).**
- **e5 isolation: PASS in all three arms** (A changed; B and C clean; world RNG isolated; non-Deers-Rock sectors clean). At the default rate this is the case that failed on `c9ffdd7` (B and C changed through the shared counters), so the isolation claim now holds at the default arrival rate too. The repeat gives identical per-sentinel hashes.
- **e6 rewind: PRECONDITION P1-P3 PASS and all three verdicts PASS in all three arms** (baseline and intervention reproducible across two runs, intervention consumed). The repeat is hash-identical (`fc8022a0` / `26f11983` at the default rate; `3765910c` / `772ee521` at always-admit).
- **Limits.** Only the logs were read: the per-arm result JSON downloads failed (Kaggle connection resets), so the full result files and the other producers (e4, Phase F, P-004) were not rerun on this combination. e6 only rewinds from tick 0; the mid-run case is the separate check above.

## All producers on the merged build with the counters change (added 2026-12-12)

Kaggle, Deers Rock `60da711` built from a source export, Kronos adapter at `faecf69` (includes the counters change). Arms: default arrival rate, a repeat, `DR_ADMISSION_PROB=1`. Outputs for the two default-rate arms are in `kaggle-bench/kaggle-ci/rerun-2026-12-11/merged-build/` (git-excluded); the `DR_ADMISSION_PROB=1` arm and the frozen snapshot did not download (Kaggle connection resets), so for that arm only the exit codes are known: every script, including `verify-facts` (13/13), exited 0 in all three arms. The reproduce gate ran separately (below).

- **Reproduce gate: 5/5 pass, REPRODUCIBLE** (tsc clean; 346 tests; `verify-facts` 13/13; P-003 regeneration within 1e-6 on all 1233 paths; sweep). Its informational P-004 line reads 198 metrics, 6 significant, 0 FDR, 0 Bonferroni.
- **P-004 (30 seeds, default rate):** 198 metrics, 6 significant (the same six as the committed run: `gdpGrowthRate`, `inflationRate`, `marketIndex`, `rdSpending` twice, `patents`), 0 FDR, 0 Bonferroni; 107 testable. The repeat is identical. Against the committed 30-seed summary the significant sets are equal and **all 185 metric paths present in both have identical means**; only the metric set differs by a few Deers Rock state fields on each side (committed-only paths such as `_ipc` and `_dialysis` counts; merged-only paths such as `_admissionMultiplier` and `_coderLearningState.outcomes.length`). So the two Bonferroni survivors seen on `c9ffdd7` at the default rate (the coder-learning outcome count) are gone on the merged build: they came from the shared module-level counters, not from the adapter change.
- **e4, e6, Phase F, ablation vs the earlier `c9ffdd7` fixed-default arm:** e4 and e6 differ only in hash values (the counters changed the hospital state hashes), with no change in metrics, directions or verdicts; the Phase F statistical summary and the ablation results are identical (supplyStress per seed `[0, 0, 0, 0, 0.017]`, no change to the Phase F conclusion). `replayIdentical` is true; `allUntargetedSentinelsIdentical` is false in the committed file, on `c9ffdd7` and here, with the same non-sentinel sector differences, so that item is not caused by this work.
- **e5:** passes at the default rate (failed on `c9ffdd7`); see the e5 and e6 section above.
- **Not done:** the committed September Phase E/F files were not reproduced byte for byte; P-004 horizon outputs were produced but not compared in detail; the `DR_ADMISSION_PROB=1` arm and frozen snapshot are not in the stored outputs.

## Not done

- The September stack (KE `4d7e412`, DR `5884ba3`) was not rebuilt, so the committed files were not reproduced and the Deers Rock effect was not separated from other Kronos changes since September.
- The e5 failure at the default rate has a reported cause (shared module-level counters) but our own e5 hash was not diffed field by field, and why the default rate exposes it is unverified.
- The 0.17 versus 0.219 discrepancy inside the repo's own records is not resolved.
- These producers are Deers Rock-backed; results are 5 seeds (42-46, plus 137 in the ablation), a conclusion-level comparison and not a new statistical test.
- Independent verifier and Oracle escalation (REVIEW-PACKAGE.md) have not been done.

## Corrections (added 2026-12-23)

The results above are left as written. These points change how they should be read. They come from the stored P-004 per-seed files of this note's runs and the committed files.

**1. The P-004 comparisons are weak evidence about the adapter.** A P-004 metric's sample holds only the seeds in which that field differs between the two arms. The intervention (lower CO2, less emissions noise) changes the number of extreme weather events in only 2 of 30 seeds (43 and 51), in every run checked. In those two seeds the wars differ as well (checked on `60da711`), because a different weather draw shifts the world's shared random stream. The adapter listens to events, so in the other 28 seeds the intervention gives it nothing to pass on. The six significant metrics are world economy or technology fields the adapter cannot change, each with a sample of 2 seeds, so "same significant set" would hold whatever the adapter did. `docs/CLAIM-AUDIT-2026-09-07.md` (C6, C14) had already recorded both facts for the committed run.

**2. What that means per section.**

| Section | Seeds with any hospital change at 20 ticks | Reading |
|---|---|---|
| "P-004 and verify-facts", `c9ffdd7`, default rate, fixed adapter | 19 of 30 | 17 of these seeds have no weather change, so their hospital differences do not come from the intervention. This fits the explanation given above for the coder-learning metric (module-level counters shared between worlds); it was not tested separately. The two Bonferroni survivors, which are hospital fields, belong here. |
| "All producers on the merged build", `60da711` | 2 of 30 (seeds 43 and 51) | The hospital changes in exactly the seeds where the world's events diverge, also at 60 ticks. The leak is gone, and the hospital responds to a different sequence of weather and war events; this does not isolate a weather effect. One hospital metric is testable at 20 ticks, on 2 seeds. |
| Committed 30-seed files (September stack) | 30 of 30 | Every seed shows exactly the same hospital differences, whether or not its weather changed. The cause was not examined. They have zero variance and were never counted as testable or significant. |

**3. "All 185 metric paths present in both have identical means"** is true, but 184 of them are not hospital fields. The one that is, ICU occupancy rate, is not testable in either file. The sentence shows that the Kronos side reproduces, not that the hospital side does.

**4. What still stands.** The Phase F, e4, e5, e6, ablation, rewind and `reproduce` results do not rest on P-004.

**5. Later changes.** This note covers the persistence and counters fixes only. The war effect, the cap, the one-tick weather and the review fixes are on `feat/adapter-active-war-effect` and in [ADAPTER-ACTIVE-WAR-EFFECT-2026-12-12.md](ADAPTER-ACTIVE-WAR-EFFECT-2026-12-12.md). Phase F `supplyStress` per seed is `[0, 0, 0, 0, 0.498]` there, not `[0, 0, 0, 0, 0.017]`; still one responding seed of five. Since "Not done" was written, read-only reviews by separate sessions of the same model family have covered every adapter change except the last commit, `918ff70`. Whether they satisfy the independent-verifier step of REVIEW-PACKAGE.md is not decided. The Oracle escalation has not happened.
