# Adapter: war effect lasts while the war is active (2026-12-12)

Branch `feat/adapter-active-war-effect`, started from `fix/adapter-macro-persistence` (whose persistence fix and counters change it includes). Not merged. Status: implemented and verified as listed under Results; uncommitted until the owner approves.

## Why

After the persistence fix a shock reaches the hospital only in the world tick whose packet carries it, and one world tick is one year (`year += 1` in the geopolitics and climate sectors). A war starts once (`WAR_START`) and lasts about 20 ticks on average (5% end chance per tick), so the hospital felt a war for one year. Measured on 30 seeds (baseline worlds, Deers Rock `60da711`, probe script `kaggle-bench/kaggle-ci/rerun-2026-12-11/scripts/shock-frequency.ts`): at least one war starts in 26 of 30 seeds within 20 ticks and in all 30 within 60; a war is active on a mean of 8.9 of 20 ticks (46.6 of 60); up to 3 wars run at once over 20 ticks and 7 over 60; extreme weather fires on a mean of 8.7 of 20 ticks (28.5 of 60). The starting world has no wars, so every war begins with a start event.

## Decisions (owner, 2026-12-12)

| Question | Decision |
|---|---|
| How long should a war act on a hospital | While active: the war effect applies on every tick whose events include that war's start or a casualties event. |
| Which wars reach a hospital | All wars (unchanged; the sentinel config has no nation). |
| Extreme weather | One tick only (unchanged). |
| Stacking | Cap the combined admission multiplier. The owner chose to cap but gave no number; **1.6 was picked by the assistant** and is exported as `MAX_ADMISSION_MULTIPLIER`. |

## Change

`src/sectors/deers-rock-adapter.ts`, `buildMacroPacket` only:
- A war counts as active in a tick if the tick carries `WAR_START` or `WAR_CASUALTIES` for it (the geopolitics sector publishes a casualties event for every active war every tick). Each distinct `warId` applies the war effect once (admission +0.2, staff availability at most 0.85, supply pressure at least 0.5, trauma diagnosis weight 1.5). The existing +0.1 supply pressure per casualties event is kept.
- The admission multiplier is capped at `MAX_ADMISSION_MULTIPLIER` (1.6).
- No adapter state, snapshot or reconstruct change: nothing to lose on rewind.

A tick with only a start event produces exactly the packet it did before. Tests (6 new): casualties alone apply the effect, a war counts once per tick, distinct wars add, the cap, weather stays an impulse, and the effect clears when casualties stop.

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
- **e5 isolation and e6 rewind:** no change in any metric or verdict, hashes included (the war rule only changes what a packet carries; these experiments do not depend on it).
- **e4 horizon:** 15/15 cells direction-consistent, as on the persistence branch and in the committed file. Two single-cell direction flips against the persistence branch (seed 43, `supplyStress` at 20 ticks: `+` to `none`; seed 43, `icuOccupancyRate` at 60 ticks: `none` to `+`); 41 values differ in all.
- **Phase F:** the conclusion does not change. `supplyStress` per seed is `[0, 0, 0, 0, 0.498]` (mean 0.1) against `[0, 0, 0, 0, 0.017]` (mean 0.003) on the persistence branch and `[0, 0, 0, 0, 0.17]` in the committed file; still one seed of five responds (direction consistency 0.2), well under the 80% criterion. `occupancyRate` per seed becomes all zeros (was one seed at 0.008). So the war rule moves the one responding seed's size a lot but not how many seeds respond. `replayIdentical` true; `allUntargetedSentinelsIdentical` false, as in the committed file.
- **Ablation:** 480 values differ, all in the adapter-side packet fields (for example admission multiplier 1.5 to 1.6 where the cap bites, supply pressure 0.5 to 0.6 with the casualties event, 0.2 to 0.7 on later ticks while a war continues): the war effect now shows on ticks after the start, as intended.
- **P-004 (30 seeds, default rate):** 197 metrics, 6 significant (same set), 0 FDR, 0 Bonferroni, 110 testable. Six Deers Rock state fields differ in mean (admission multiplier, supply pressure, event counters), none significant. Horizon comparison: 20-tick metric count 198 to 197, 60-tick 310 to 302.
- **Not done:** `reproduce` and the `DR_ADMISSION_PROB=1` outputs on this branch; no comparison against the frozen September files; the effect of the 1.6 cap value (no sensitivity run with another cap).

