# Oracle escalation package: Deers Rock adapter macro-state persistence fix

**Status: prepared, not submitted. No verdict exists.** This file is a self-contained brief for a reviewer who has not seen the session that produced the change. It states what was done, what evidence exists, what is not established, and the questions where an independent decision is needed. It is not itself a gate pass.

Prepared 2026-12-12; section 7a added the same day. Branch `fix/adapter-macro-persistence` (remote `origin`, public repo `rikirinjani/Kronos-Engine`), base `2068cd1`; the change itself is unchanged since `115573e` (later commits are tests and documentation). Nothing is merged to `master`.

> ## Status on 2026-12-23: read this first
>
> **Submitted 2026-12-23. Verdict: approve with conditions, from a reviewer that is not independent. See section 12 for the conditions and limits.** Nothing is merged, and statements further down that no verdict exists predate this. The scope has grown. The package was written for the persistence fix; it now covers every adapter change on `feat/adapter-active-war-effect` (code at `918ff70`), which contains all of `fix/adapter-macro-persistence` (`43dd1df`). Neither branch is merged. **Section 11 is the current summary**; sections 1 to 10 are kept as written on 2026-12-12, with these parts out of date:
>
> | Part | Now |
> |---|---|
> | Header: "the change itself is unchanged since `115573e`" | The adapter changed in five more commits, see 11.1 |
> | 2: scope disclosures | Extended in 11.3 |
> | 6a point 3 and 7b: P-004 comparisons as evidence | Weak evidence about the hospital, see 11.4 |
> | 7 item 3: clearing a disaster does not end the scenario | It does now, for weather only |
> | 7b: "uncommitted", "unreviewed" | Committed as `532fdfd`, reviewed 2026-12-23 |
> | 8 question 8: shock duration | Decided by the owner: wars while active, weather one tick |
> | 8 question 9, last part: does the counters change need a review | Done; the first part is still open |
> | 9: 345 and 346 tests | 363 tests |

## 1. Why an escalation

`kaggle-bench/REVIEW-PACKAGE.md` (§0, §4) says adoption of any patch to the adapter needs L2 enablement, a git worktree, an independent verifier and a mandatory Oracle escalation because the adapter is a public interface (Rule 11.1). The rule text for 11.1 and the identity of the Oracle were not available in the repository during this work; this package does not assume either. The independent-verifier step was done once (section 6); the Oracle step, L2 enablement and a worktree-based adoption were not.

**Mechanism (confirmed by the owner in chat, 2026-12-12):** the Oracle escalation is a consultation of the stronger reviewer model from a Claude Code session, the way the orchestrator ("the higher fable") is consulted. This was first relayed second-hand via the PM-1 discovery session, then confirmed directly by the owner ("Yes, that's it"). The text of Rule 11.1 itself is still unseen. A consultation of that kind was done on 2026-12-12 (section 6a); it is recorded as a consultation, and the same reviewer advised earlier on the design, so it is not independent. L2 enablement, the worktree step and the merge stay the owner's decision.

## 2. Disclosures about scope and authorization

The same `REVIEW-PACKAGE.md` §0 (a handoff written for the 2026-10-09 batch) lists as not eligible or not authorized: `docs/proposals/P-002-deers-rock-adapter.md`, Phase F artifacts, "adapter / DR / threshold / severity changes", and "production coupling corrections". The present change touches the adapter and appends to P-002. It was made at the repository owner's explicit request in chat on 2026-12-11 ("Fix the adapter persistence issue"), and its commits were requested and pushed to a branch at the owner's instruction. Whether that chat authorization is sufficient for the frozen boundary, or whether the boundary needs a fresh decision, is for the owner and the Oracle; it is not decided here. Specific disclosures:

- **P-002 edit:** one dated correction note was inserted above the multi-sentinel example. The original proposal text and the four open owner decisions (D1 to D4) were not edited or answered.
- **Frozen evidence:** nothing under `experiment-results/` was written. The Phase E/F producers were rerun only inside a throwaway Kaggle copy; the committed frozen files are unchanged (`git status` clean).
- **Not authorized and not done here:** changing thresholds, severities, `diagnosisWeightOverrides` (a dead field, not touched), the DR source, or any frozen artifact.

## 3. The defect

**Observed behaviour (pre-fix, `2068cd1`).** `deers-rock-adapter.ts` rebuilds a macro packet from the world events of each tick, but scheduled a Deers Rock (DR) event only when a packet value was non-baseline. DR stores each value (`_admissionMultiplier`, `_staffAvailabilityModifier`, `_supplyChainPressure`, `_activeMacroDisaster`) until another event overwrites it. So after any shock the hospital kept the last non-baseline value for the rest of the run, and a held `_activeMacroDisaster` also re-triggers a new scenario whenever the previous one ends.

**Established by:** a red run on Kaggle (unfixed adapter, new tests): the two lifecycle tests failed with `expected 1.5 to be 1` on a tick with no events.

## 4. The change (commit `115573e`, `src/sectors/deers-rock-adapter.ts` about lines 296 to 325)

Before the per-DR-tick loop the adapter reads the held values from `world.state` and extends each send condition:

```
admission:  macro.admissionMultiplier !== 1.0   || heldAdmission !== 1.0
staff:      macro.staffAvailabilityModifier < 1.0 || heldStaff !== 1.0
supply:     macro.supplyChainPressure > 0         || heldSupply > 0
disaster:   macro.activeDisasterType              || heldDisaster !== undefined
```

When the packet is baseline and the hospital still holds a non-baseline value, the event is sent with the baseline value (`multiplier: 1`, `modifier: 1`, `pressure: 0`, and `disasterType: undefined` for the disaster, which DR's handler stores as-is, i.e. clears). Every send of the old code is kept; the change only adds sends. Diff of the file against base: sha256 prefix `c8dffe2aa956cf51`. Tests: four added in `deers-rock-adapter.test.ts` under "deersRockAdapter macro state lifecycle" (lines about 173 to 245).

## 5. Evidence

All on Kaggle (Node 22 LTS, `tsc`, `vitest --testTimeout=60000`), tooling in `kaggle-bench/kaggle-ci/` (git-excluded; ask for it).

| Run | Adapter | Deers Rock dist | Result |
|---|---|---|---|
| red | pre-fix + new tests | Oct 9 build | 343/345 pass; the 2 baseline-return tests fail as expected |
| green | fixed | Oct 9 build | 345/345; no-event trajectory fingerprint equal to the red run (`8276477dac8fab53`) |
| fixed | fixed | rebuilt `c9ffdd7` | 342/345; 3 `health-surveillance` tests fail |
| unfixed | pre-fix | rebuilt `c9ffdd7` | 340/345; the same 3 fail plus the 2 baseline-return tests |
| prob1 | fixed | rebuilt `c9ffdd7`, `DR_ADMISSION_PROB=1` | 345/345 |
| final | fixed + test pin (`e280f80`) | rebuilt `c9ffdd7` | 345/345, `tsc` clean |

The 3 failures on the rebuilt dist come from Deers Rock's per-minute arrival gate (`DR_ADMISSION_PROB`, default 0.0033), not from the adapter; `e280f80` pins `DR_ADMISSION_PROB=1` in that one suite. Rebuilt-dist provenance: `dist/BUILD-STAMP.txt` reads "built from c9ffdd7 2026-12-11T13:42:34+07:00". The Oct 9 dist had no stamp and no recorded commit.

**What the tests do and do not show.** Only two of the four new tests fail before the fix and pass after. The delivery test and the no-event fingerprint test pass either way; the fingerprint test only logs a value (no assertion). The no-event equality was verified by comparing logs across Kaggle runs by hand, not by an automated check.

**Phase E/F producer comparison** (`docs/experiments/PHASE-EF-ADAPTER-FIX-RERUN-2026-12-11.md`): five arms (fixed / pre-fix adapter times default / always-admit rate, plus a determinism repeat) on current code. Result: the Phase F conclusion (80% criterion not met, one seed moves supplyStress) does not depend on the fix; the ablation's climate and economy fields are identical across adapter variants; differences are confined to the Deers Rock-side values the fix is meant to change. The committed September files were not reproduced (their stack, KE `4d7e412` and DR `5884ba3`, was not rebuilt).

## 6. Independent verifier pass (2026-12-12)

A separate model session reviewed `git diff 2068cd1..HEAD` read-only, without the session's conclusions, and checked six areas: adapter send logic against DR's handlers and payload keys; event ordering within a tick; float and equality hazards; whether the new tests discriminate; the env-var pin; documentation claims. Findings: no correctness bug in the adapter change; a superset of the old sends was confirmed; the e5 caveat and the test-discrimination point in sections 5 and 7 were raised by it. It did not run any code and could not verify the measured counts (raw outputs are git-excluded). It was not independent of this model family, and it is not the Oracle.

## 6a. Advisor consultation (2026-12-12; mechanism confirmed by the owner)

The stronger reviewer ("advisor") was consulted from the working session with this package and the full session history. It is not independent: the same reviewer advised earlier on the fix design and the rerun plan. Its points, and what was checked afterwards:

1. **Duration is the unasked question.** With the fix, a shock lasts one world tick (`ticksPerDay: 10`, so ten hospital steps) unless events re-publish. `buildMacroPacket` (`deers-rock-adapter.ts`, from line 153) builds the packet from events of the current tick only. `WAR_START` is published once when a war starts (`geopolitics.ts` around line 254) and `EXTREME_WEATHER` at random chance (`climate.ts` around line 164); `WAR_CASUALTIES` is published repeatedly (line 214) but only raises supply pressure by 0.1. So a long war's admission and staff effects last one tick, which may be as wrong as the old never-ending ratchet. I did not trace whether any sector re-publishes while a condition persists beyond these lines. **This is a P-002-level modelling decision that the fix answers by default; it is added as question 8 below.**
2. **Sole writer of the four held fields.** Checked by `git grep` over Deers Rock `src` at `c9ffdd7` and `744f803`: the only writers are the four event handlers (`world.ts` lines 312, 317, 322, 327), the initial values (`state-store.ts` lines 324 to 327) and the journal restore (`journal.ts` lines 523 to 526); everything else only reads. So the adapter resets state that only its own events (or a direct queue injection such as e5) can set. The dependence on these non-public fields remains and should be recorded in the interface specification.
3. **Affected evidence is wider than Phase E/F.** `dr-counterfactual` (P-004) and `scripts/verify-facts.ts` also use the adapter, and `npm run reproduce` has not been run on this branch. **Examined afterwards (2026-12-12, see the rerun note's P-004 section):** P-004 pre-fix versus fixed on five arms shows no metric flipping significance at either arrival rate, and `verify-facts.ts` passes 13/13 with the fix (12/13 pre-fix, only because the new regression tests fail against it). At the Deers Rock default rate P-004 shows 2 Bonferroni survivors that the committed run does not (a Deers Rock bookkeeping metric), with or without the fix. `reproduce.ts` was also run on Kaggle with the fixed adapter: 5/5 deterministic gates pass (type-check, 345 tests, verify-facts 13/13, P-003 regeneration within 1e-6 on all 1233 paths, sensitivity sweep), RESULT: REPRODUCIBLE; details and the two kernel-side workarounds are in the rerun note. It was not run against a pre-fix adapter (its suite gate fails by design) or the merged Deers Rock `60da711` build. The 345-test suite passes with the fix on three Deers Rock builds, which covers the unit-level use of the adapter only.
4. **`744f803` is overstated if read as "safe".** The adapter catches `step()` failures, so a green suite does not show that a rebuilt world steps correctly, and fresh counters on reconstruct could also change replay equivalence, not only collide IDs. Stored evidence: for `f5c2e20`, e6 rewind verdicts and Phase F `replayIdentical` are all true; for `744f803` only e5 was kept (plus the 345/345 and `tsc` results). Rewind and replay behaviour on `744f803` is **not checked**.

Advisor's view of the questions: Q2 is acceptable provided the baseline-return test runs against every new Deers Rock build; Q3 depends on whether e5 injects every tick before its verdicts are cited (do not regenerate the committed file); Q5: leave frozen files untouched and point to the rerun note; Q6: the two changes are independent, so the persistence fix need not wait for the Deers Rock counter change; Q4 and Q7 are not the advisor's to grant.

## 7. Known side effects and limits

1. **e5-isolation intervention is now one tick long.** `e5-isolation.ts` injects `supply_chain_pressure` 0.8 and `active_disaster` into sentinel A once before tick 1; with the fix the adapter resets them on tick 2. e5 can still pass, but tests a much shorter intervention than the committed run.
2. **DR random scenario spawning resumes** once a macro disaster is cleared (while a disaster string is held, DR suppresses its own random scenarios, even when the string maps to no scenario).
3. **Clearing a disaster does not end an already active DR scenario**; it only stops re-triggering.
4. **Frozen Phase E/F artifacts were produced under the old behaviour** and were not regenerated (no authority to rewrite them).
5. **DR isolation issue found, separate from the fix:** e5's `pass` is false at the DR default arrival rate in both adapter variants. The DR session reports that DR worlds in one process share module-level counters, and microbiology specimen and blood type are chosen by modulo of those counters, so an intervened sentinel shifts the others. Why only the default rate exposes it is unverified. Not addressed by this branch; see section 7a for the Deers Rock fix that was tested.
6. **Bed count:** the adapter never reads `config.beds`; DR always builds a fixed 131-bed layout and `patients` is the pool size. Documented, not changed.

## 7a. Deers Rock per-world-counters branch (tested 2026-12-12, not part of this change)

The Deers Rock session reports a fix for the shared-counter isolation leak: branch `claude/per-world-counters-cb4575`. It was merged into `epic-x-international` on 2026-12-12 as merge commit `60da711` (PR #7, both commits kept; reported by the Deers Rock session after the tests below were run on the branch commits, not on the merge). Per them it moves about 20 module-level counters into a per-world object that `step()` makes current for the call, and single-world output is unchanged (E1 hash, finance golden hashes; 729 tests at `f5c2e20`, 732 at `744f803`; all worker-reported, not rerun by us).

Two commits were tested here, on Kaggle, with the branch source exported by `git archive` and built on the kernel (the local Deers Rock checkout and dist were not touched), against the Kronos branch at `69272b5`:

| Check | `f5c2e20` | `744f803` (adds optional `World.counters` with a fallback in `step()`) |
|---|---|---|
| e5-isolation, five arms (pre-fix and fixed adapter, default rate and `DR_ADMISSION_PROB=1`, repeat) | `pass: true` in all five; B and C unchanged (failed at the default rate on `c9ffdd7`) | `pass: true` in all five |
| Full Kronos suite | 345/345 | 345/345 |
| Kronos `tsc` | **fails**: `deers-rock-adapter.ts(238,11)` TS2741, `counters` missing in the `World` the adapter's `reconstruct` builds | **clean** |
| Phase F `allUntargetedSentinelsIdentical` | still false; supplyStress and occupancy per seed unchanged. Not examined further. | not rerun |

Meaning for this review:
- The e5 failure in section 7 item 5 is attributable to the shared counters, and the Deers Rock fix removes it through the real adapter and hash.
- `744f803` builds and passes the 345-test suite with no Kronos code change, so adopting it is not blocked at build and unit-test level. That was not true of `f5c2e20`. Rewind and replay behaviour on `744f803` is not checked (section 6a, point 4).
- **Open caveat on the Kronos side (reported by Deers Rock, not tested by us):** a world rebuilt without `counters` restarts its ID counters at 0 mid-run, so new charge or patient IDs can collide with existing ones. At the time of that test our `reconstruct` and branch-fork paths did not copy counters and no Kronos test exercised ID collisions; section 7b records the check that confirmed the effect and the follow-up change. Their note that a fork needs its own queue is already satisfied (reconstruct builds a fresh queue per rebuild).
- The persistence fix in section 4 does not depend on this and was verified on the `c9ffdd7` build; its combination with the per-world-counters builds was run as described above (the 345-test pass and e5), with no separate lifecycle re-verification.
- Raw outputs: `kaggle-bench/kaggle-ci/rerun-2026-12-11/pwc-exp/` (`f5c2e20`) and `pwc2-exp/` (`744f803`), git-excluded.

## 7b. Counters across rewind and fork: second adapter change (2026-12-12, unreviewed)

**Finding.** A mid-run rewind check (script kept in `kaggle-bench/kaggle-ci/rerun-2026-12-11/scripts/replay-check.ts`; checkpoints at ticks 10, 30 and 60, continued 10 ticks, at the default arrival rate and `DR_ADMISSION_PROB=1`, run on Kaggle) found that the two Deers Rock builds behave oppositely:

| Property | `c9ffdd7` (module-level counters) | `60da711` (per-world counters), adapter without this change |
|---|---|---|
| Rewind at tick K and continue equals running straight through | yes, all six | **no, all six** (for example tick 30, default rate: 805 charges and 114 patients straight, 813 and 108 rewound) |
| Two branches continued from one rewind point are identical | **no** (the first advances the shared counters) | yes |

On `60da711` the adapter's `reconstruct` builds a `World` without `counters`, so a rewound world restarts its counters at 0 and mints IDs that can collide with records already in the restored state. This confirms Deers Rock's caveat in section 7a. The cause was inferred from the fix below, not isolated separately.

**Change (uncommitted at the time of writing).** `deers-rock-adapter.ts`: the snapshot gains an optional `counters` field (deep clone of `World.counters` when the Deers Rock build has one), and `reconstruct` puts a deep clone of it back on the rebuilt `World`. On builds without `World.counters` it does nothing.

**Evidence (all Kaggle).**
- Merged build `60da711`, with the change: full suite 346/346 (the 345 plus one new test), `tsc` clean; the mid-run check now shows rewound equals straight in all six cases, with identical record counts, and repeated branches identical.
- Old build `c9ffdd7`, with the change: 346/346.
- New test (`deersRockAdapter rewind from mid-run`): on the merged build with the adapter from the previous commit (override verified in the pack manifest) it fails, 345/346 (`expected 48 to be 49`); with the change it passes. That it passes on `c9ffdd7` without the change is inferred from the replay check, not run directly. An earlier attempt at this red run was invalid because the override did not apply in plain test mode; it is discarded.

**Limits.**
- It gives both properties only on Deers Rock builds that have `World.counters` (`744f803` and later, merged as `60da711`). The local Deers Rock `dist` is still `c9ffdd7`, where two branches from one rewind point still differ.
- e5, e6, e4, Phase F, the ablation, P-004, `verify-facts` and `reproduce` were later rerun on the merged build with this change (rerun note, last two sections): e5 passes at the default rate, `reproduce` passes 5/5, and P-004 reproduces the committed significant set with identical means on the 185 shared metrics (the two Bonferroni survivors seen on `c9ffdd7` are gone). The `DR_ADMISSION_PROB=1` arm of that run did not download, so only its exit codes are known.
- **Unreviewed.** The independent verifier pass (section 6) and the advisor consultation (section 6a) covered the persistence fix only. This is a second adapter change on the branch and needs its own review and the same L2, worktree and merge decisions.
- **Coupling.** The adapter now reads a Deers Rock `World` field that is not exported from Deers Rock's index, and Deers Rock states that counters are deliberately not part of snapshots or journals (its journal restore creates fresh counters). An observation for the Oracle (question 9), not acted on.
- The cast on the rebuilt `World` literal removes the `tsc` check that caught the missing field on `f5c2e20`.

## 8. Questions for the Oracle (decisions, not requests to re-do the work)

1. **Is reading DR's underscore-prefixed state fields from the adapter acceptable on this public interface?** The fix casts `world.state` and reads `_admissionMultiplier`, `_staffAvailabilityModifier`, `_supplyChainPressure`, `_activeMacroDisaster`. The alternative is for the adapter to track what it last sent, which keeps it off DR internals but must be carried through snapshot and reconstruct and can drift from DR's real state (for example after a direct queue injection, or a thrown step that rolls state back). Which is the better contract, or should DR expose a public reset or read accessor?
2. **Is "send baseline to clear" the right protocol,** including sending `disasterType: undefined` as a clear (it relies on DR's handler storing the payload as-is), versus a dedicated DR "clear macro state" event owned by DR?
3. **Is the e5 one-tick behaviour acceptable,** or must the fix preserve the ability of an experiment to inject a sustained intervention directly (for example by marking directly injected values as externally owned)? The same question applies to any future experiment that injects into an adapter-driven world.
4. **Boundary question:** is the owner's 2026-12-11 chat instruction sufficient authority for an adapter change given REVIEW-PACKAGE §0, or does this need an explicit boundary amendment? Likewise for the dated correction note in P-002.
5. **What should happen to the frozen Phase E/F claims** that were produced under the persistence behaviour: annotate, rerun on the Kaggle bench under a new run id, or leave untouched with a pointer to the rerun note?
6. **Interaction with the Deers Rock counter fix (partly answered by section 7b):** the Kronos adapter builds and passes against `744f803` unchanged, but its `reconstruct` and fork paths do not copy counters. Is that acceptable until Deers Rock merges, or must Kronos copy `counters` when forking (and add a test for ID collisions) before the Deers Rock change lands? Should the persistence fix be re-verified against the per-world-counters build once that is merged?
7. **Adoption conditions:** what must hold before merge to `master` (L2, worktree-based re-verification of the branch, Deers Rock owner sign-off on the pinned arrival-rate test change, a merge of the DR dist provenance into the Kaggle pack manifest)?

8. **Duration of a macro shock (P-002-level):** with the fix a shock lasts one world tick unless the publishing sector re-publishes (section 6a, point 1). Should a persistent condition (an ongoing war, a heatwave) be represented by re-publication each tick, by a duration carried in the packet, or by the adapter holding values for a fixed number of ticks? The persistence fix answers this by default and should not be adopted without that decision.
9. **Counters across rewind (section 7b):** is it acceptable for the Kronos adapter to read and restore Deers Rock's `World.counters`, an unexported field Deers Rock says is deliberately outside snapshots, or should Deers Rock expose a supported snapshot and restore for it? Does this second adapter change need its own verifier pass before the persistence fix can proceed?

## 9. What is explicitly not claimed

- No claim that the change is correct beyond the 345-test suite (346 with the section 7b test) and the reading described above; no claim that the pre-fix behaviour was unintended by the original authors (it is the documented DR hold semantics meeting an adapter that never reset).
- No claim about which Deers Rock build the frozen Phase E/F results used beyond the committed manifests.
- No claim that Phase E/F conclusions are validated; only that they do not move on this variable.
- No Oracle verdict exists, no L2 enablement happened, and the adapter change has not been re-verified in a separate git worktree.

## 10. Where to look

| Item | Path |
|---|---|
| The change | `src/sectors/deers-rock-adapter.ts` (commit `115573e`) |
| New tests | `src/sectors/deers-rock-adapter.test.ts`, describe "macro state lifecycle" |
| Test pin for the arrival gate | `src/sectors/health-surveillance.test.ts` (`e280f80`) |
| Producer comparison | `docs/experiments/PHASE-EF-ADAPTER-FIX-RERUN-2026-12-11.md` |
| DR answers and original finding | `docs/experiments/DR-ADAPTER-CONSUMPTION-NOTE-2026-12-11.md` |
| Beds/patients correction | `docs/proposals/P-002-deers-rock-adapter.md` (dated note) |
| Review rule | `kaggle-bench/REVIEW-PACKAGE.md` §0 and §4 (git-excluded local file) |
| Raw rerun outputs | `kaggle-bench/kaggle-ci/rerun-2026-12-11/` (git-excluded, 9 MB) |

## 11. Update of 2026-12-23: everything on the war-effect branch

Details and numbers: [ADAPTER-ACTIVE-WAR-EFFECT-2026-12-12.md](ADAPTER-ACTIVE-WAR-EFFECT-2026-12-12.md). All runs are on Kaggle; raw outputs are git-excluded.

### 11.1 The changes

| Commit | Change | Basis | Tests on the old code, then the new | Reviewed by |
|---|---|---|---|---|
| `115573e` | Macro values return to baseline when events stop | Owner request | 2 fail, then pass | Independent verifier (section 6) |
| `532fdfd` | Per-world counters survive rewind and fork | Owner request | 1 fails, then passes | Reviewer 1 |
| `d35bca4` | A war acts on every tick it publishes a start or casualties event; combined admission multiplier capped at 1.6 | Owner decisions on duration, scope and having a cap. **The value 1.6 is the assistant's** | 6 new tests; no old-code run recorded | Reviewer 1 |
| `ecd17d1` | Rebuilt worlds share no state with the rewind point; ID counters no longer count as P-004 metrics | Owner approved the fixes | 3 fail, then pass | Reviewer 2 |
| `37d0bbf` | Weather ends after one world tick inside the hospital too | Owner decision. **The mechanism (editing `_scenario`) is the assistant's** | 2 fail, then pass | Reviewer 2 |
| `918ff70` | Macro values are sent again after a failed Deers Rock step; event counter and scenario fields no longer count as P-004 metrics | Owner approved the fixes | 4 fail, then pass | Reviewer 3, after this section was written; see section 12 |

**State at `860ebf3`** (`918ff70` plus documentation), Deers Rock `7408e50`: `reproduce` 5/5 gates, REPRODUCIBLE; 363/363 tests; `verify-facts` 13/13; P-003 matches on all 1233 paths. The same 363 tests pass on the older local build `c9ffdd7`. Of the last commit's behaviour, P-004, e5 and e6 were rerun; Phase F, e4, the ablation and the cap check were last run before it.

### 11.2 Reviews

Reviewers 1 and 2 were separate read-only Opus sessions, briefed by the working session and from the same model family. Both gave "approve with fixes" on every commit they covered. Together they found the faults fixed in `ecd17d1` and `918ff70` and the weather aftermath that led to `37d0bbf`. They ran no code. Whether these reviews satisfy the independent-verifier step is not decided here.

The advisor (section 6a) was also consulted during this work, including on this update. Those are consultations, not independent reviews, and not an Oracle verdict.

### 11.3 Further disclosures

- **Frozen boundary.** REVIEW-PACKAGE §0 lists "adapter / DR / threshold / severity changes" as not authorized. Section 2 says no thresholds or severities were changed; that no longer holds without qualification. The war duration rule, the 1.6 cap and the one-tick weather change how strongly and how long a shock acts. They rest on the owner's decisions in chat on 2026-12-12 and 2026-12-23. Whether that is enough is question 4, which now covers these too.
- **Direct edit of hospital state.** To end the weather scenario the adapter rewrites Deers Rock's `_scenario` field. Everything else goes through a Deers Rock event. It recognises the scenario by type `earthquake` and severity exactly 0.6, a constant inside Deers Rock. Deers Rock has no event that ends a scenario.
- **A number without data.** The 1.6 cap is a modelling choice. In the runs measured, bed counts at 1.6 equal those with no cap, and 1.4 admits slightly fewer patients. Only two bed increases per check fell on a tick above 1.6, so this is thin evidence.
- **The adapter now has a duration rule for wars**, at the edge of P-002's "translates only" principle. The dated P-002 note was extended to say so.
- **The P-004 metric family changed.** `isBookkeepingPath` leaves out more fields than when the committed files were made. The committed files were not regenerated; the 5-seed `p004-summary.json` and `p004-runs.json` still contain one field that is now excluded.
- **e5's intervention shrank again.** e5 injects a disaster directly into sentinel A. The adapter now also ends the scenario that disaster starts, on the first tick from tick 2 without extreme weather, where it used to run for up to 12 world ticks (from the code; A's hashes changed with `37d0bbf`, as did B's and C's in both arms alike). e5 still passes. This adds to section 7 item 1 and question 3.

### 11.4 Correction: what the P-004 comparisons show

Sections 6a and 7b, and earlier summaries of this work, used "no P-004 metric flips" and "same significant set" as signs that the adapter changes are safe. That argument is weak:

- The significant metrics on current builds are economy or technology fields the adapter cannot change.
- The P-004 intervention changes extreme weather in only 2 of 30 seeds. On per-world-counter builds the hospital differs in 2 of 30 seeds, and where per-seed files were kept they are the same two. The other 28 seeds say nothing about the adapter.
- On `c9ffdd7`, 17 further seeds show hospital differences without any weather change, which fits the shared-counter leak.

The positive part: on `60da711` the hospital changes only in the seeds where the world's events diverge. In those two seeds both weather and wars differ, because one changed weather draw shifts the shared random stream, so this does not isolate a weather effect. The evidence for the adapter changes is the targeted tests, e5, e6, the mid-run rewind check, Phase F and the ablation bed counts, not P-004. Details are in the corrections at the end of the [rerun note](PHASE-EF-ADAPTER-FIX-RERUN-2026-12-11.md).

### 11.5 Known limits

1. **The weather scenario depends on `ticksPerDay`.** Deers Rock updates scenarios every 5th hospital tick. At 10 per world tick the scenario acts on the second half of a weather tick; at 5 (`run-heatmap.ts`) a single weather tick has no scenario effect. When weather follows weather, the scenario lasts through the whole second tick at both settings. The size of the effect is read from the code, not measured. The committed heatmap predates all these changes.
2. If the last hospital tick of a world tick fails, that tick's macro values are lost until the next world tick (from the code, not tested).
3. Two branches from one rewind point are identical only on Deers Rock builds with per-world counters. The repository's default local build, `c9ffdd7`, does not have them.
4. Phase F still responds in one seed of five, below its 80% criterion.
5. `fix/adapter-macro-persistence` alone lacks everything from `d35bca4` onwards, including the fix for the shared rewind state.

### 11.6 Questions now

Still open from section 8: 1, 2, 3, 4, 5, 7 and the first part of 9. Question 6 is answered by `532fdfd`; question 8 was decided by the owner. New:

10. **Is the direct `_scenario` edit acceptable** on this interface, or should adoption wait for a Deers Rock event that ends a scenario?
11. **Should an effect be allowed to depend on `ticksPerDay`** in this way, or should the adapter enforce a minimum?
12. **What should be adopted:** the whole war-effect branch, or the fixes without the war, cap and weather decisions? The assistant recommends the whole branch, because the persistence branch alone still has the shared rewind state; fixes only would need a new branch.
13. **Does `918ff70` need its own review** before adoption?
14. **Is 1.6 acceptable as a documented choice,** or does it need a stronger test (more patients and hospital ticks) first?

## 12. Oracle consultation (2026-12-23)

**Verdict: approve with conditions.** Submitted at the owner's request, as committed at `8d044ce` (code at `918ff70`), through the mechanism the owner confirmed in section 1.

**Limits of this verdict.** The reviewer is the advisor of section 6a. It advised on the design and on this document, so it is not independent. It ran no code and saw the results only through the working session's scripts. The text of Rule 11.1 is still unseen, so whether this consultation satisfies the rule is not known. It is not L2, worktree or merge approval.

### Conditions before merge

| # | Condition | Status |
|---|---|---|
| 1 | Review `918ff70`, including whether resending after a failed step can fill the queue | Done 2026-12-23, see below |
| 2 | The owner records, in their own words, the boundary amendment (question 4) and the cap value, 1.6 or another (question 14) | **Met** 2026-12-23, see below |
| 3 | Adopt the whole war-effect branch; do not merge `fix/adapter-macro-persistence` alone | **Met** 2026-12-24 by the owner's merge decision, see below |
| 4 | If code changes after the review: `reproduce` from a clean tree at the final commit on `7408e50`, and the suite on `c9ffdd7` | Only comments and tests changed since the review; the suite passes on both builds (371 tests). `reproduce` on `80a0d68` with Deers Rock `7408e50`, no uncommitted changes: 5/5. **Met** as long as the code does not change again |

**Queue point (checked by the working session, by reading).** The concern was that a step failing before it empties the queue would add up to four events on every retry. In Deers Rock `7408e50` and `c9ffdd7`, `step()` only advances the clock (plain arithmetic) before it takes all due events off the queue. So resent events are always taken off by the next attempt and do not pile up. No fix needed.

**Review of `918ff70`.** A separate read-only Opus session, same model family, briefed by the working session. Verdict: approve with fixes, nothing blocking. It confirmed the queue point independently and found that recovery after a failed step is still incomplete: only the hospital state is restored, not the queue or the clock, and a failure late in a weather tick loses the scenario. A count over the main experiments on `7408e50` found 0 failed steps in 174,400, so this does not affect the results. The limits are recorded and partly pinned by tests, not fixed. Details: last section of [ADAPTER-ACTIVE-WAR-EFFECT-2026-12-12.md](ADAPTER-ACTIVE-WAR-EFFECT-2026-12-12.md). This also updates 11.1 (Phase F, e4 and the ablation have since been rerun with identical results), 11.5 item 2 and question 13.

**Owner decision, 2026-12-23.** Asked in chat: "Do you authorize the war, cap and one-tick weather rules, with 1.6 as a placeholder cap?" The owner answered: "Yes, authorize both". The question had been explained as an explicit exception to the REVIEW-PACKAGE §0 rule that lists adapter changes as not authorized, and 1.6 as the assistant's number, not based on data. This answers question 4 for these rules and question 14. It does not cover L2, the worktree step or the merge.

**Worktree step, 2026-12-23.** Done at the owner's request: a separate git worktree of `e113702` (detached, no local changes) was packed and run on Kaggle with Deers Rock `7408e50`. `reproduce` passes 5/5, REPRODUCIBLE, with 371 tests. So the commit does not depend on files outside it, apart from Deers Rock and the Kaggle tooling (a 60 s test timeout and a throwaway git repository, as in the earlier runs). The worktree was removed afterwards.

**Newer Deers Rock build (2026-12-24).** Commit `e113702`, plus uncommitted edits to this document only, was run on Kaggle with Deers Rock built from source at `9a3c625`, two commits after `7408e50`. Under `src` the two builds differ only in three ward-layout experiment files that Kronos does not use. Results: test suite 371 of 371; `reproduce` 5 of 5; 0 failed steps in 174,400 hospital steps, and the control with one injected failure was counted. The downloaded result files (e4, e5, e6, Phase F, the ablation and P-004, all at the default admission rate) are identical to those from the earlier failure-count run on `7408e50` except for one run timestamp. That run was packed from `8d044ce` plus the then uncommitted tests and comments of `38c0917`; the adapter differs only in comments. The runs with `DR_ADMISSION_PROB=1` were compared by step and failure counts only.

**Correction, 2026-12-24 (after the merge).** Every Kaggle run behind this package, the worktree step included, left out `zenodo-package/`. That folder holds a frozen source copy with 37 test files. With the full repository at `33f7cc0`, `reproduce` passes only 3 of 5: vitest also picks up those copies, and the test suite and verify-facts gates fail. With a `vitest.config.ts` that excludes the folder it passes 5 of 5 with the same 371 tests. The results above hold for the live code, not for a full checkout without that file.

**L2, 2026-12-24.** REVIEW-PACKAGE asks for "L2" without defining it. Asked in chat: "Do you approve adopting the adapter work without a separate L2 step?" The owner answered: "Yes, approve it". So L2 was waived by the owner, not performed. This does not cover the merge.

**Merge decision, 2026-12-24.** Asked in chat: "Commit this note and merge the whole adapter branch into master?" The owner answered: "Yes, merge it all". The branch is merged by fast-forward, with this note as its last commit. Statements above that nothing is merged predate this.

**Scope of a merge.** The branch also carries 20 earlier commits that are not on `master` (up to `2068cd1`: EXP-001, EXP-002, Phase F, audits, papers, the Zenodo package). This package and its reviews do not cover them, except that the adapter work builds on them.

### Answers

| Question | Answer |
|---|---|
| 1. Reading underscore-prefixed state | Accept. Safer than tracking what was sent, which drifts after a rollback or a direct injection |
| 2. Sending baseline to clear | Accept as interim; the tests cover the `undefined` clear |
| 3. e5's one-tick intervention | Accept for adoption. Do not cite it as equivalent to the committed e5; a sustained version is a new experiment |
| 4. Boundary | Owner's decision; authorized 2026-12-23, see above |
| 5. Frozen Phase E/F claims | Leave the files untouched, with pointers. Any rerun gets a new identity |
| 7. Adoption conditions | The four above |
| 9. Restoring `World.counters` | Accept as interim; rewind is wrong on current Deers Rock builds without it |
| 10. Direct `_scenario` edit | Accept as interim; do not wait for a Deers Rock event |
| 11. Dependence on `ticksPerDay` | No enforced minimum now. Results at a value other than 10 must say so |
| 12. What to adopt | The whole branch |
| 13. Review of `918ff70` | Yes, before merge |
| 14. The 1.6 cap | Acceptable as a documented placeholder. A stronger test is not a merge condition |

### Can follow the merge

- Ask Deers Rock for an event that ends a scenario, a supported way to read or clear macro state, and a supported snapshot and restore of counters. Until then, rerun the adapter tests on every new Deers Rock build.
- Add a test at `ticksPerDay: 5` for the documented behaviour.
- Move the default local Deers Rock build to one with per-world counters.
- Give P-004 an intervention that changes events directly, and fix `drMetricCount` in `p004-horizon.ts`.

### Not judged

Rule 11.1; Deers Rock internals beyond the parts read for this work; the raw outputs, which are git-excluded.

### Left to the owner

Contacting Deers Rock, and whether to ask for a fresh, independent review.
