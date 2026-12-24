# Adapter: war effect lasts while the war is active (2026-12-12)

Branch `feat/adapter-active-war-effect`, started from `fix/adapter-macro-persistence` (whose persistence fix and counters change it includes). Not merged. Status: implemented and verified as listed under Results.

## Why

After the persistence fix a shock reaches the hospital only in the world tick whose packet carries it, and one world tick is one year (`year += 1` in the geopolitics and climate sectors). A war starts once (`WAR_START`) and lasts about 20 ticks on average (5% end chance per tick), so the hospital felt a war for one year. Measured on 30 seeds (baseline worlds, Deers Rock `60da711`, probe script `kaggle-bench/kaggle-ci/rerun-2026-12-11/scripts/shock-frequency.ts`): at least one war starts in 26 of 30 seeds within 20 ticks and in all 30 within 60; a war is active on a mean of 8.9 of 20 ticks (46.6 of 60); up to 3 wars run at once over 20 ticks and 7 over 60; extreme weather fires on a mean of 8.7 of 20 ticks (28.5 of 60). The starting world has no wars, so every war begins with a start event.

## Decisions (owner, 2026-12-12)

| Question | Decision |
|---|---|
| How long should a war act on a hospital | While active: the war effect applies on every tick whose events include that war's start or a casualties event. |
| Which wars reach a hospital | All wars (unchanged; the sentinel config has no nation). |
| Extreme weather | One tick only (unchanged). Since 2026-12-23 also true inside the hospital: see the last section. |
| Stacking | Cap the combined admission multiplier. The owner chose to cap but gave no number; **1.6 was picked by the assistant** and is exported as `MAX_ADMISSION_MULTIPLIER`. The owner accepted it as a placeholder on 2026-12-23. |

## Change

`src/sectors/deers-rock-adapter.ts`, `buildMacroPacket` only:
- A war counts as active in a tick if the tick carries `WAR_START` or `WAR_CASUALTIES` for it (the geopolitics sector publishes a casualties event for every active war every tick). Each distinct `warId` applies the war effect once (admission +0.2, staff availability at most 0.85, supply pressure at least 0.5, trauma diagnosis weight 1.5). The existing +0.1 supply pressure per casualties event is kept.
- The admission multiplier is capped at `MAX_ADMISSION_MULTIPLIER` (1.6).
- No adapter state, snapshot or reconstruct change: nothing to lose on rewind.

A tick with only a start event produces the packet it did before, unless the cap applies (four or more starts in one tick gave 1.8 or more, now 1.6). Tests (6 new): casualties alone apply the effect, a war counts once per tick, distinct wars add, the cap, weather stays an impulse, and the effect clears when casualties stop.

## Assumptions and limits

- The adapter sees a tick's war events only if its sector runs after geopolitics in the world's sector order. It does in every experiment script; this is an ordering assumption, not enforced.
- Wars are global: a war anywhere affects every sentinel, as before.
- This is a duration rule on top of an event, at the edge of the adapter invariant "translates only, never invents domain behavior" (P-002 note added). The 1.6 cap is a number chosen without data.
- Hospital time per world year is `ticksPerDay` (10 in the experiments, 1440 by default): the hospital simulates a slice of each year. Recorded, not changed.
- This is a third adapter change. The independent verifier and advisor consultation recorded in the Oracle escalation package covered only the persistence fix. Needs its own review, and the same L2, worktree and merge decisions.

## Results

Kaggle, Deers Rock `60da711` (per-world counters), compared with the same producers on the persistence branch (`faecf69` adapter). Outputs for the default-rate arm and its repeat are in `kaggle-bench/kaggle-ci/rerun-2026-12-11/war-branch/` (git-excluded). The `DR_ADMISSION_PROB=1` arm did not download; only its exit codes are known (every script exited 0 in all three arms).

- **Suite:** 352/352 pass (346 plus the 6 new tests), `tsc` clean.
- **`verify-facts`:** 13/13.
- **e5 isolation and e6 rewind:** no change in any metric or verdict, hashes included (only `createdAt` differs). This is not evidence about the war rule: both run seed 42 for 20 ticks, and seed 42 has no war before tick 30, so neither experiment exercises it.
- **e4 horizon:** 15/15 cells direction-consistent, as on the persistence branch and in the committed file. Two single-cell direction flips against the persistence branch (seed 43, `supplyStress` at 20 ticks: `+` to `none`; seed 43, `icuOccupancyRate` at 60 ticks: `none` to `+`); 41 values differ in all.
- **Phase F:** the conclusion does not change. `supplyStress` per seed is `[0, 0, 0, 0, 0.498]` (mean 0.1) against `[0, 0, 0, 0, 0.017]` (mean 0.003) on the persistence branch and `[0, 0, 0, 0, 0.17]` in the committed file; still one seed of five responds (direction consistency 0.2), well under the 80% criterion. `occupancyRate` per seed becomes all zeros (was one seed at 0.008). So the war rule moves the one responding seed's size a lot but not how many seeds respond. `replayIdentical` true; `allUntargetedSentinelsIdentical` false, as in the committed file.
- **Ablation:** 480 values differ, all in the adapter-side packet fields (for example admission multiplier 1.5 to 1.6 where the cap bites, supply pressure 0.5 to 0.6 with the casualties event, 0.2 to 0.7 on later ticks while a war continues): the war effect now shows on ticks after the start, as intended.
- **P-004 (30 seeds, default rate):** 197 metrics, 6 significant (same set), 0 FDR, 0 Bonferroni, 110 testable. Six Deers Rock state fields differ in mean (admission multiplier, supply pressure, event counters), none significant. Horizon comparison: 20-tick metric count 198 to 197, 60-tick 310 to 302.
- **Not done at the time:** `reproduce` (done later, see the last section) and the `DR_ADMISSION_PROB=1` outputs on this branch; no comparison against the frozen September files. The cap value was checked afterwards, see below.

> **How to read every P-004 result in this note (added 2026-12-23).** The significant metrics are all world economy or technology fields (for example `nations.JPN.gdpGrowthRate`), which the adapter cannot change, so "same set" says nothing about the hospital. No hospital metric is significant in any of these runs, and each testable one rests on 2 of the 30 seeds. That is because the climate intervention changes the number of extreme weather events in only 2 of the 30 seeds; in the other 28 the hospital is identical in both arms. P-004 therefore hardly exercises the adapter. The bed counts are the better evidence. See "What P-004 can say about the hospital" in the last section.

## Cap sensitivity (2026-12-23)

Same producers at the Deers Rock default arrival rate with the cap at 1.4, 1.6, 2.0 and none (one Kaggle run, adapter at `49550d3` with only the constant changed, Deers Rock `60da711`). Outputs: `kaggle-bench/kaggle-ci/rerun-2026-12-11/cap-sensitivity/` (git-excluded). The 1.6 arm repeats the earlier P-004 and Phase F summaries exactly.

| | 1.4 | 1.6 | 2.0 | none |
|---|---|---|---|---|
| Highest multiplier in the ablation arm A0 (120 ticks) | 1.4 | 1.6 | 1.9 | 1.9 |
| Phase F `supplyStress` per seed | 0, 0, 0, 0, 0.498 | same | same | same |
| P-004 significant / FDR / Bonferroni | 6 / 0 / 0 | same set | same set | same set |
| e4 direction-consistent cells | 15/15 | 15/15 | 15/15 | 15/15 |

Against 1.6, the only P-004 means that change are the two copies of the multiplier itself, and one e4 cell flips direction per arm (seed 43 each time).

**The summary results do not separate the caps, but bed counts do.** Occupied beds per tick in ablation arm A0 (six seeds, 20 ticks):

- 1.6, 2.0 and no cap give identical bed counts on every tick.
- 1.4 gives fewer admissions in four of the six seeds, by 1 to 3 beds at tick 20 (for example 17 instead of 20 in seed 137).

Two reasons. Deers Rock (`60da711`, `src/engine/markov.ts`) admits `floor(b * multiplier * 2)` patients per batch with b = 1 to 3, so for b = 1, 2, 3 a multiplier of 1.4 gives 2, 5, 8 and 1.6 gives 3, 6, 9, while 1.7 gives 3, 6, 10 and 1.9 gives 3, 7, 11. And batches are few: 14 bed increases over the six runs, only two of them on a tick where the uncapped multiplier was above 1.6, both of a size that rounds to the same number.

Batches come about 3.5 times as often as the 0.0033 base probability alone would give (14 against 4 expected). Deers Rock multiplies that probability by its own scenario surge, and an active macro disaster, set by the adapter on 60 of the 120 ticks, starts such a scenario (`src/engine/scenario.ts`). Shocks therefore reach admissions by two routes, and the cap limits only the batch size.

### Same four caps with `DR_ADMISSION_PROB=1` (2026-12-23)

Run to give the multiplier more arrivals to act on. All 20 scripts exited 0; same adapter and Deers Rock commits (the only uncommitted file packed was this note). Outputs: `cap-sensitivity/always-admit/`.

- All four caps give the same Phase F per-seed values, the same six significant P-004 metrics (0 after FDR or Bonferroni), 15/15 consistent e4 cells and no e4 direction flips. The only P-004 means that differ are again the two copies of the multiplier.
- In the ablation, occupancy is the same for every cap even on ticks where the multiplier differs (for example seed 43 tick 8: 1.4 against 1.7).

**This setting does not test the cap: the hospital runs out of patients** (inferred from bed counts and the admission code, not counted directly). The sentinel has 50 patients and 131 beds. With the gate always open Deers Rock admits at least 2 patients per hospital tick, so 49 to 52 beds are occupied by world tick 2 in all six ablation seeds, which is the whole patient list. The first war in the five Phase F seeds is at tick 5 or later. After that only newly generated patients can be admitted (occupancy grows by roughly 1 to 2 beds per world tick), and the minimum admission rate already takes them all.

**Conclusion.** No Phase F, P-004 or e4 conclusion depends on the cap among 1.4, 1.6, 2.0 and none. In the runs measured, 1.6 behaves exactly like having no cap at all in bed counts, while 1.4 does reduce admissions slightly. With only two batches on ticks above 1.6, this is thin evidence about larger caps or longer runs, and it does not show that 1.6 is the right value. A stronger test needs more patients and more hospital ticks per world tick; that is a change of experiment design and has not been run.

## Check against Deers Rock `7408e50`, the newest build on 2026-12-23

Deers Rock `7408e50` (`epic-x-international` after PR #6, hospital layout and capacity scenarios) with this branch at `aa9048d`, one Kaggle run. Outputs: `kaggle-bench/kaggle-ci/rerun-2026-12-11/dr-7408e50/` (git-excluded).

- Both projects compile; full suite 352/352, which includes the mid-run rewind test and the war-rule tests.
- e5 isolation and e6 rewind pass at the default arrival rate (twice) and with `DR_ADMISSION_PROB=1`. Every value matches the runs on `60da711`; only `createdAt` differs.
- `reproduce` (separate run, this branch at `e072eaf`, no `DR_ADMISSION_PROB` set): 5/5 gates, REPRODUCIBLE. 352 tests, verify-facts 13/13, P-003 regenerates within 1e-6 on 1233 paths. Its informational P-004 rerun gives 197 metrics, 6 significant, 0 after FDR or Bonferroni, the same counts as on `60da711`. As before, the kernel used a throwaway git repository and a 60 s vitest timeout; the repository itself is unchanged.
- Not run on `7408e50` at this point: Phase F, e4, the ablation, and a per-metric P-004 comparison (all done in the last section). All other results in this note are on `60da711`.

## Independent review and fixes (2026-12-23)

An independent reviewer (Opus, read-only) covered the counters fix (`532fdfd`) and the war effect (`d35bca4`). Verdict on both: approve with fixes. The three main findings were checked against the code and stored results.

1. **Fixed: ID counters counted as P-004 metrics.** Restoring `World.counters` made `world.counters.*` visible to the metric extraction. `isBookkeepingPath` in `dr-counterfactual.ts` (also used by `exp-001-stability.ts`) now excludes them from the metric lists and statistics. The free-text "Top metric changes" lines in the per-run files are built before the filter and can still name one.
2. **Fixed: a rebuilt world shared `lastTickState` with the rewind point.** After a Deers Rock step threw, a branch could mutate the rewind point. `lastTickState` now links to the rebuilt hospital state, as in an uninterrupted run, and queued events are cloned. The fault predates the counters fix.
3. **Fixed afterwards, see the next section: weather outlasts its tick inside the hospital.** The one-tick disaster value starts a Deers Rock `earthquake` scenario of 120 hospital ticks, which is 12 world ticks at `ticksPerDay: 10` (2 hours at 1440). While it is active the arrival probability is multiplied by 4.8 and mortality is raised. In the stored Phase F runs of this branch, 61 of 200 sentinel ticks have an active scenario without a macro disaster (spontaneous scenarios may be included). This predates the war change.

Smaller points left as they are: war events without a `warId` are counted per event type (the geopolitics sector always sends one); supply pressure still adds 0.1 per casualties event, so several wars saturate it; the `as World` cast would hide a new required Deers Rock field.

**Verification** (Kaggle, Deers Rock `7408e50`; outputs in `rerun-2026-12-11/review-fixes/`, git-excluded): four new tests. On the unfixed code three fail, among them the fork-twice test with an injected step failure, where the rewind point no longer verifies. The same test without a failure passes on both, as expected. On the fixed code 356/356 pass. e5 and e6 values are unchanged. Against the earlier runs on `60da711`, P-004 loses only the counter metrics: 197 to 196 at 20 ticks, 302 to 294 at 60 ticks (147 to 144 testable). Every shared metric is identical apart from `pAdjusted` at 60 ticks, and the significant sets are the same, with 0 after FDR or Bonferroni.

The runs used the uncommitted working tree on top of `4560090`. P-004, e5 and e6 come from the first fixed-code run; the 356/356 comes from a second run after a mistake in the new test (a stub sector without `handlers`) was corrected; the source files were the same in both. The assertions that continuations are equal only run on Deers Rock builds with per-world counters.

These fixes are on this branch only; `fix/adapter-macro-persistence` still has both faults. `reproduce` on `00c5f74` against Deers Rock `7408e50`: 5/5 gates, 356 tests, P-003 matches on 1233 paths, informational P-004 196 metrics, 6 significant, 0 after FDR or Bonferroni.

## Weather ends after one tick inside the hospital (2026-12-23)

Owner decision: end weather after one tick. When a world tick carries no extreme weather and the hospital still holds the disaster value, the adapter resolves the scenario that value started (`endMacroScenario` in `src/sectors/deers-rock-adapter.ts`). Consecutive weather ticks keep a scenario running until the last of them; Deers Rock resolves each one after 120 hospital ticks and starts the next while weather continues, so at 1440 hospital ticks per world tick about 12 follow each other within one weather tick. Patients already admitted stay and deaths stay counted.

The scenario is recognised by type `earthquake` and severity exactly 0.6, the fixed value Deers Rock uses for a macro disaster. Scenarios Deers Rock starts by itself draw a random severity and are left alone. If Deers Rock changes that constant the new tests fail.

This is the first place where the adapter edits hospital state (`_scenario`) directly; every other macro effect goes through an event in the Deers Rock queue. Deers Rock has no event that ends a scenario. No Deers Rock code changes and it still sees no Kronos concept, but the adapter now depends on the shape of a field Deers Rock owns. A Deers Rock event for this would be cleaner.

**Tests** (four new): the scenario ends with the weather tick, it lasts through consecutive weather ticks, and two scenarios Deers Rock could start by itself are left alone. On the unfixed adapter the first two fail; the other two guard against ending too much and pass on both. With the change the suite is 360/360 on Deers Rock `7408e50`, and also on the older local build (`c9ffdd7`) that the repository resolves by default. After these runs only comments in the adapter were edited.

**Before and after**, one Kaggle run, both arms on Deers Rock `7408e50` at the default arrival rate (outputs in `rerun-2026-12-11/weather-one-tick/`, git-excluded). The before arm equals the `60da711` results for Phase F, the ablation and the e4 directions.

| | Before | After |
|---|---|---|
| Phase F sentinel ticks with a scenario but no disaster | 61 of 200 | 0 of 200 |
| Ablation A0 occupied beds at tick 20, six seeds | 0, 3, 20, 6, 17, 20 | 0, 3, 20, 4, 11, 18 |
| Phase F `supplyStress` per seed | 0, 0, 0, 0, 0.498 | same |
| Phase F `occupancyRate` per seed | all 0 | 0, 0, 0, 0, 0.038 |
| P-004 at 20 ticks: metrics / testable / significant / FDR / Bonferroni | 196 / 110 / 6 / 0 / 0 | 211 / 112 / 6 (same set) / 0 / 0 |
| P-004 at 60 ticks | 294 / 144 / 3 / 0 / 0 | 301 / 152 / 3 (same set) / 0 / 0 |
| P-004 primary outcomes at 60 ticks (overall mean delta): dialysis sessions / occupancy / CSSD cycles | 0.07 / 0 / 0 | 0 / -0.01 / 0 (none significant in either) |
| e4 direction-consistent | 15/15 | 15/15 (one cell flips to none: seed 43, 60 ticks, ICU occupancy) |
| e5, e6 | pass | pass |

Phase F still responds in one of five seeds, below the 80% criterion. `verify-facts` is 13/13 after the change; the before arm shows 12/13 because the two new tests fail on the unfixed adapter, by design. The added P-004 paths are mostly the scenario's own fields, which now differ between arms because the scenario starts and ends with the weather.

The before/after runs used the uncommitted working tree on top of `00c5f74`.

### `reproduce` and the cap check on the committed change

Both at `874820c` with no uncommitted changes, Deers Rock `7408e50`, default arrival rate (outputs in `weather-one-tick/reproduce/` and `weather-one-tick/cap-repeat/`).

- `reproduce`: 5/5 gates, REPRODUCIBLE. 360 tests, verify-facts 13/13, P-003 matches on 1233 paths, informational P-004 211 metrics, 6 significant, 0 after FDR or Bonferroni.
- Cap check repeated with weather ending after one tick, because the first one was measured with the longer aftermath:

| Cap | 1.4 | 1.6 | 2.0 | none |
|---|---|---|---|---|
| Ablation A0 occupied beds at tick 20, six seeds | 0, 2, 18, 4, 10, 15 | 0, 3, 20, 4, 11, 18 | same as 1.6 | same as 1.6 |
| Phase F seeds responding | 1 of 5 | 1 of 5 | 1 of 5 | 1 of 5 |
| P-004 significant / FDR / Bonferroni, 20 ticks | 6 / 0 / 0 | same set | same set | same set |
| P-004 significant / FDR / Bonferroni, 60 ticks | 3 / 0 / 0 | same set | same set | same set |
| e4 direction-consistent | 15/15 | 15/15 | 15/15 | 15/15, no direction differs between caps |

The earlier conclusion holds: no Phase F, P-004 or e4 conclusion depends on the cap, 1.6 gives the same bed counts as no cap on every tick of the 20-tick ablation, and 1.4 admits slightly fewer. The limit is also the same: only two of ten bed increases fall on a tick where the uncapped multiplier is above 1.6. At 60 ticks a few P-004 means do differ between 1.6 and the higher caps (for example infection-control cases), none of them significant.

## Follow-up review and fixes (2026-12-23)

A second independent reviewer (Opus, read-only) covered the review fixes (`ecd17d1`) and the weather change (`37d0bbf`). Verdict on both: approve with fixes, nothing blocking. The findings below were checked against the code and stored results.

1. **Fixed: a failed step undid this tick's macro values.** When a Deers Rock step throws, the adapter rolls the hospital back to the start of the world tick, but the tick's macro events had already left the queue. On the tick after weather the old values came back and a new scenario started; during a weather tick the weather was lost. The adapter now sends the packet again after a rollback. Two cases are still not recovered, and the rollback has older gaps: see the next section.
2. **Fixed: more bookkeeping counted as P-004 metrics.** `world.queue.counter` and the `_scenario.*` fields are now excluded too.
3. **Documented, not changed: the scenario depends on `ticksPerDay`.** Deers Rock updates scenarios every 5th hospital tick, after admissions and deaths. For a single weather tick at 10 hospital ticks per world tick, the scenario acts on the second half of that tick only. At 5 (`run-heatmap.ts`) it starts on the last hospital tick and is ended before the next, so it has no effect; below 5 it often never starts. When weather follows weather, the scenario stays active through the whole second tick, at both settings. The adapter's own admission and supply values act in every case. When it starts and ends at 5 is now covered by a test; the size of the effect is read from the code. The committed heatmap (`experiment-results/dr-counterfactual/heatmap.json`) dates from June 2026 and has not been regenerated with any of these adapter changes.
4. **Minor, left as is:** the history entry of an ended scenario keeps its planned 120 ticks, so it does not show the shorter real duration. Nothing in Kronos Engine reads it.

**Verification** (Kaggle; outputs in `rerun-2026-12-11/review2-fixes/`, git-excluded): three new tests for a failed step, a wider filter test, and the fork-twice test now rewinds in a tick with both war and weather. On the unfixed code the three new tests and the filter test fail. With the fixes 363/363 pass on Deers Rock `7408e50` and on the older local build (`c9ffdd7`). e5 and e6 values are unchanged. P-004 loses only the excluded fields: 211 to 196 metrics at 20 ticks (112 to 110 testable) and 301 to 286 at 60 ticks (152 to 139). Shared metrics are identical apart from `pAdjusted`. The runs used the uncommitted working tree on top of `7782d93`.

**What P-004 can say about the hospital.** With bookkeeping removed, the only testable hospital fields at 20 ticks are the admission multiplier and the supply pressure, which are the adapter's own inputs. At 60 ticks they are supply pressure, supply stress, occupancy, hand-hygiene compliance and queue length, each resting on 2 of 30 seeds, none significant.

The 2 seeds are not a sampling accident. A metric's sample holds only the seeds in which that field differs between the arms (`computeSummary` in `src/experiment/stats.ts`, `diff-engine.ts`), and the hospital differs in only 2 of 30 seeds in every run of this note that stored the count. Per-seed files were kept for the persistence branch on Deers Rock `60da711`: there the number of extreme weather events differs between the arms in seeds 43 and 51 only, and the hospital differs in exactly those two, at 20 and at 60 ticks. In both seeds the wars differ as well: one different weather draw shifts the world's shared random stream, and everything after it diverges. The hospital difference there is a response to a different sequence of events, not a measured effect of less extreme weather. So the P-004 intervention (lower CO2, less emissions noise) rarely changes what reaches the adapter; where the world's events diverge, the hospital state changes. The September audit had already noted that the climate configuration does not reach the hospital and that the six significant metrics are df=1 artifacts (`docs/CLAIM-AUDIT-2026-09-07.md`, C6 and C14). A test of the hospital response needs an intervention that changes the weather or war events themselves.

`reproduce` on `860ebf3` (these fixes committed, no uncommitted changes, Deers Rock `7408e50`): 5/5 gates, REPRODUCIBLE. 363 tests, verify-facts 13/13, P-003 matches on 1233 paths, informational P-004 196 metrics, 6 significant, 0 after FDR or Bonferroni.

Phase F, e4 and the ablation were rerun later with identical results, and these fixes were reviewed: see the next section. The cap check was not rerun; no step fails in the experiments at the 1.6 cap, so the resend never happens there.

The committed P-004 files were not regenerated. The 5-seed `p004-summary.json` and `p004-runs.json` still contain a field the filter now excludes; the committed 30-seed summary contains none. Separately, `p004-horizon.ts` counts hospital metrics by looking for `deers-rock` in the metric path, which no path contains, so its `drMetricCount` and `drUncorrectedSignificant` are always 0. That is not fixed here.

## Review of the last fix, and a count of failed steps (2026-12-23)

A third independent reviewer (Opus, read-only) covered `918ff70`. Verdict: approve with fixes, nothing blocking. A run in which no step throws is unchanged by the commit, and no case became worse. The findings were checked against the code.

**Do Deers Rock steps fail in the experiments? No.** An adapter copy that counts steps and failures ran in e4, e5, e6, Phase F, the ablation and both P-004 scripts on Deers Rock `7408e50`: 0 failures in 87,200 hospital steps at the default arrival rate, and 0 in 87,200 with `DR_ADMISSION_PROB=1`. A control script with one injected failure was counted correctly in both arms. The recovery limits below therefore do not affect these results. This was not counted on other Deers Rock builds, in longer runs or in other scripts.

**Limits of the recovery after a failed step** (older than this branch unless noted; left as they are because no step fails):

1. Only the hospital state is rolled back. Other events that already left the queue stay lost, for example a discharge, which would leave a patient in a bed for the rest of the run. Events scheduled by the steps that were undone stay queued.
2. The hospital clock does not advance on a failed step, so each failure costs one hospital tick.
3. A failure late in a weather tick (hospital ticks 6 to 9 of 10; tested at 6, the rest read from the code) brings the macro values back but not the scenario. On the last hospital tick that weather is lost altogether. `918ff70` did not cover these two cases.
4. If the last hospital tick after a weather tick fails, the old values stay in the end-of-tick state. No hospital step runs with them; the next world tick clears them.

If steps ever do fail, the better design is to restore the queue together with the state, which would also make the resend unnecessary. The circuit-breaker flag and the `health.down` event report a failure, but the experiment scripts do not save either.

**Filter.** The adapter's own inputs (`_admissionMultiplier`, `_supplyChainPressure`) are kept as P-004 metrics on purpose. `exp-001-stability.ts` uses the same filter, so new EXP-001 output leaves out the same fields. Four other Deers Rock counters that number records (for example bodies registered) are not excluded, because the records themselves are Maps, which the metric extraction (`diff-engine.ts`) skips. One of them, `_jrState.counter`, appears in the early P-004 runs on `c9ffdd7`; none appears in the runs on later builds.

**Verification** (Kaggle; outputs in `rerun-2026-12-11/review3/`, git-excluded): eight new tests cover single and repeated failures during a war, a failure with nothing to send, every step failing, the known limits, and weather at 5 hospital ticks per world tick. 371/371 pass on Deers Rock `7408e50` and on `c9ffdd7`. They describe current behaviour and were not run against older code. Only comments changed in the adapter and the filter. All results of e4, e5, e6, Phase F, the ablation and P-004 at the default rate are identical to the earlier runs. The runs used the uncommitted working tree on top of `8d044ce`.

`reproduce` on `80a0d68` (committed, no uncommitted changes, Deers Rock `7408e50`): 5/5 gates, REPRODUCIBLE. 371 tests, verify-facts 13/13, P-003 matches on 1233 paths, informational P-004 196 metrics, 6 significant, 0 after FDR or Bonferroni. A first attempt was discarded because Kaggle attached the previous upload; the recorded inputs of every stored run were then checked, and no other run was affected.
