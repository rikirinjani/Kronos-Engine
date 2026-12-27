# Proposal: give both runs of an experiment the same luck

**Date:** 2026-12-27. **Status:** approved and built on 2026-12-27, with keyed numbers as the default. P-003 has not been rerun and no saved result has been replaced. "Today" and "now" below mean the code before this change, still available as `randomNumbers: "shared"`.

## Summary

- An experiment compares two runs with the same seed: one with a change, one without. That only works if chance is the same in both. **Today it is not.** All sectors take their numbers from one shared stream, so one extra draw shifts every later number.
- Test: end a war between two nations that do not exist. Nothing else should change. Today, **59% of all final values change**, in 30 of 30 seeds.
- **Proposed:** work out each random number directly from the seed, the sector, the year, the nation or war, and its purpose. An extra draw then cannot move any other number.
- One stream per sector and per war, which the war-loss proposal suggested, passes the planned tests but **fails when a change alters the number of storms or possible wars**.
- Old experiments keep the shared stream, so their saved results still reproduce.

## What is wrong

`createWorld` makes one generator, and `tick` hands it to each sector in turn. The number of draws depends on what happens in the world:

| Place | Extra draws |
|---|---|
| War | 2 for each active war and year |
| New war | 1 for each nation with a very bad relation, 2 more if a war starts |
| Storm | 2 when one happens |
| Innovation | 1 when one happens |
| Spread of technology | 1 for each nation behind the leader |

In P-003 the run without WWII makes two draws fewer from the first year on. From then on it has other wars, storms, growth and population for reasons that have nothing to do with WWII.

This has been seen before. The [EXP-002 audit](../experiments/EXP-002-AUDIT-REPORT.md) (section A2) calls it a critical defect, and the [EXP-003 design](../experiments/EXP-003-WEATHER-HOSPITAL-DESIGN.md) works around it by leaving the world unchanged.

## Trial

Separate copy of the code at commit `670f02a`; the trial code and logs are not in this repository. World of P-003 with the corrected emission factor and the new war-loss rule, 30 years, seeds 42 to 71. The first six criteria were written down before any result. The run without WWII was needed for two of them, but only counts of equal numbers were reported, no effects.

| Test (seeds that pass, of 30) | Shared, now | Per sector | Per sector and war | **Keyed** |
|---|---|---|---|---|
| 1. The same draw gives the same number with and without WWII | 0 | 0 | 30 | **30** |
| 2. Ending the war of two unknown nations changes nothing else | 0 | 0 | 30 | **30** |
| 3. The war between Japan and China runs the same with and without WWII | 0 | 0 | 30 | **30** |
| 4. The shared mode gives the same results as the code before | yes | | | |
| 5. Repeating, restoring and branching without a change give the same run | 30 | 30 | 30 | **30** |
| 6. Averages over 300 seeds stay the same (limit: 3 standard errors) | reference | pass | pass | **pass** |
| Added later, A: more CO2 at the start, so more storms | 0 | 4 | 4 | **30** |
| Added later, B: the USA friendly with Japan and Germany, so fewer possible wars | 0 | 0 | 0 | **30** |

- **The planned criteria did not separate the last two designs.** By the rule set in advance, the simpler "per sector and war" would have won. Tests A and B were added after those results. The doubt was there before the results: from the code, that design still shifts when a sector makes more or fewer draws. A first version of B hardly changed the number of possible wars (29, 30, 29 and 30 seeds passed, in the order of the table) and was replaced.
- **For keyed numbers, passing 1, A and B is no surprise:** a number worked out from its key cannot differ for the same key. Those rows show where the other designs fail. The tests that keyed numbers could have failed are 2, 3, 5 and 6, and the check that no key is used twice in a tick (none was).
- Test 4 rests on `reproduce` (5 of 5) and all 643 tests. A direct comparison of final states was also reported as identical, but its output was not kept, so it was repeated after the build (see below).
- **I recommend keyed numbers because of A and B.** Experiments on CO2 or on relations between nations are exactly the kind this project runs.
- Criterion 6 compares wars started, war length, storms, world GDP, population and CO2. The largest gap for keyed numbers is storms, at 1.8 standard errors. About 1 million keyed numbers were evenly spread, with no sign of a link between neighbouring years, nations or seeds.
- **One hint about P-003 came through anyway.** With keyed numbers four P-003 tests fail, among them "demographics shows population divergence (no war deaths)". Those tests use the old emission factor and the old war-loss rule, and their messages were not read. It suggests that the population difference in P-003 was shifted luck and not avoided war deaths. The code points the same way: population loses people when a new war starts, but it does not react to casualties or to the end of a war (`demographics.ts`), and WWII is already under way at the start.
- A 30-year run is not slower: 0.68 ms against 0.79 ms.

## Proposed change

`number = hash(seed, sector, tick, entity, purpose)`

- **Entity** is a nation, a pair of nations, a war or "global". **Purpose** is a short fixed name for each place that draws, such as `storm` or `war-end`.
- `createWorld` gets an option `randomNumbers: "keyed" | "shared"`, with keyed as the default. It is stored with the random state, so snapshots, rewind points and branches keep it. A saved state without it means shared.
- Sector tests that pass a simple generator keep working.

Three parts were **not in the trial**:

- **War ids with attacker, defender and year**, for example `W-1946-USA-JPN`. In the trial the id depended on the attacker and the year only. If that nation attacks someone else in the other run, both wars get the same id, and the comparison would treat two different wars as one.
- **An error when a key is used twice in one tick.** Otherwise two places would silently share one number.
- **An optional extra number in the key**, for several different futures from one rewind point. Left out, nothing changes.

Because the ids change, the built version cannot match the trial value for value, so it was tested again.

## Checks after the build

| Check | Result |
|---|---|
| Tests | 668 passed, 0 failed (25 new); `reproduce` 5 of 5 |
| Shared mode against the code before, worlds of P-003 and P-004 without a hospital, 30 seeds | final state, random state and events identical |
| Criteria 1, 2, 3 and 5, tests A and B | 30 of 30 seeds each |
| Criterion 6, 300 seeds | pass; largest gap 1.8 standard errors (storms) |
| 31 old experiment files and scripts, compared with the code before this change and with the code before the war-loss rule (`9a8ef8c`) | same output apart from measured run times in one; `exp-001b-snapshot-trace` stops with the same error in every version. Only 8 of 30 scripts tested, among them E4 and Phase F, react to the war-loss rule at all; E5 and E6 do not |
| War-loss factor of 3, same four criteria | pass on seeds 42 to 71 (median loss 19%, 4 of 250 cases lose over 70%) and on 72 to 101 (20%, 7 of 258) |

The P-003 scripts were run only through `reproduce`. The old experiments reproduce, but they still use shared numbers and so still have the problem described here.

## What this will not fix

- **Same luck is not the same outcome.** A nation can still attack another target if its list of enemies has changed. That is a real effect of the change, not chance.
- **More results will probably become "significant".** With less noise, very small effects show up. Reports must give the size of an effect and not only its p-value.
- **Real side effects stay.** A storm still lowers every nation's GDP and relations, and P-003's casualty multiplier still makes every war as deadly as WWII.
- **The hospital has its own random numbers.** It draws nothing from the world's stream. Inside Deers Rock the same problem exists: one extra patient shifts its later draws ([admission-threshold results](../experiments/admission-threshold-results.md), section 10). That belongs to the Deers Rock project.

## Work and effects

| Item | Effect |
|---|---|
| Code | The random generator, `createWorld`, the types, and every draw in the six world sectors gets its key. |
| Existing experiments | All of them ask for `shared` by name: 30 experiment files, 2 scripts and 1 test. The other tests, `verify-facts`, the API server and `loadEraAndRun` use the default. Saved results and `reproduce` must stay unchanged; this was the case in the trial. |
| Tests | With keyed numbers as the default, 4 of 643 tests fail, all of them P-003 tests. They pass now that P-003 asks for `shared`. New permanent tests: criteria 1, 2, 3 and 5, tests A and B, the error for a repeated key, and no link between two purposes of the same nation and year, such as storm and severity, which the trial did not check. |
| War-loss rule | Its factor of 3 was chosen with the shared stream. It was checked with keyed numbers and the same four criteria, and passes. |
| API server | Uses the new default, so its results change. **It has a separate, older fault:** it never applies the requested change. It compares seed N with seed N + 10000, so every "effect" it shows is chance. Not fixed here. |
| Wrong note | `exp-001-observer.ts` said that adding a sector last leaves the random numbers unchanged (now corrected). It does not: each sector takes one number at the start, and in the trial a sector that does nothing changed the world in 30 of 30 seeds. The EXP-001 report repeats the claim (line 220). What this means for its results has not been checked. |

## After this

P-003 can then be rerun as a new experiment with all three corrections: emission factor, war loss and keyed numbers. The outcomes to test should be written down before that run. **Population should not be used to show avoided war deaths,** because the model has no direct path from casualties to population.

## Decision of the owner

Keyed random numbers as the new default, with old experiments fixed to the shared stream: **approved on 2026-12-27.** Open: the outcomes and the start of the P-003 rerun.
