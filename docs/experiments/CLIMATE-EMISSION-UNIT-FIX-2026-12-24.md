# Climate emission unit fix

**Date:** 2026-12-24. **Status:** fixed in code, tested and merged (pull request #2). Closes Defect B in [EXP-002-V2-CLIMATE-COUPLING-DEFECT.md](EXP-002-V2-CLIMATE-COUPLING-DEFECT.md).

## What was wrong

The climate sector turned GDP growth into emissions with a factor of 0.00005, adding USD to a field in Gt. A trillion USD of growth added 50 million Gt a year. CO2 reached millions of ppm by tick 4, and the yearly chance of extreme weather stayed at its 0.5 maximum whatever CO2 a run started with.

## What changed

- `createClimateSector()` now uses `EMISSIONS_GT_PER_USD = 6.3e-13`: the model's 37 Gt over the 5.83e13 USD start economy of RP-CONTEMP-002. A trillion USD of growth adds 0.63 Gt.
- **This assumes emissions grow one-for-one with GDP, which is a modelling choice.** In 2023 emissions rose 1.1% while GDP rose about 3% ([IEA](https://www.iea.org/reports/co2-emissions-in-2023/executive-summary)), so the value is on the high side. The choice matters little; see the table. The same value is used in every era, although the 1939 world's own ratio is about 1.2e-12.
- The factor is an option of the sector and not part of its state, because a new state field would change the number of metrics in every run comparison.
- The 30 experiment files and 2 diagnostic scripts written before the fix ask for `LEGACY_EMISSIONS_PER_USD` explicitly. **They still contain the defect on purpose**, so that their saved results can be reproduced. New experiments should use the default and record the factor in their manifest, because it does not appear in the state or the results.
- Everything else now uses the new factor: the API server, `verify-facts.ts` and the tests.
- New tests: the size of the emission step, no runaway in a coupled world, a weather chance that keeps depending on the starting CO2, and the legacy behaviour.

## Check: earlier results are unchanged

Kaggle, full repository on `55e30c0` plus this change, Deers Rock `9a3c625`: `reproduce` 5/5, 374 tests. P-003 matches its committed summary. The result files of E4, E5, E6, Phase F, the Phase F ablation and P-004 (20 and 60 ticks) are identical to the previous run except for timestamps and the commit id. No saved result was changed. The run covered the main producers; the other pinned scripts (the EXP-001 and EXP-002 series, the heatmaps, the Vultr sweep and the pilot) were only type-checked.

## Check: corrected behaviour

RP-CONTEMP-002 without a hospital, 30 seeds (42 to 71), start CO2 420 ppm:

| Factor (Gt per USD) | CO2 at 20 / 60 ticks | Weather chance at 20 / 60 | Events in 20 / 60 ticks |
|---|---|---|---|
| old, 0.00005 | 1.1e8 / 4.1e8 | 0.500 / 0.500 | 9.1 / 28.6 |
| **new, 6.3e-13** | **466 / 595** | **0.150 / 0.203** | **3.2 / 10.3** |
| lower, 1.3e-13 (sensitivity only) | 464 / 571 | 0.149 / 0.194 | 3.2 / 10.0 |
| no link | 463 / 565 | 0.149 / 0.192 | 3.2 / 9.9 |

The weather chance never reached 0.5, for start CO2 of 280, 400, 420 or 800 ppm. Starting at 280 instead of 800 ppm changed the number of events in 30 of 30 seeds (10 of 30 before); 400 instead of 420 ppm did so in 12 of 30 (2 before).

## How P-003 and P-004 would change

Both were rerun in memory with the new factor, seeds 42 to 71. This is a comparison only, and it replaces nothing.

| | Old factor | New factor |
|---|---|---|
| P-003 metrics; significant; after FDR; after Bonferroni | 1,233; 19; 1; 1 | 1,219; 45; 1; 1 |
| P-003 effect that survives correction | fewer casualties in the prevented war, mean -11.1 million | the same, mean -10.3 million |
| P-003 GDP metrics significant before correction | 0 of 9 | 2 of 9 (France, China); none after correction |
| P-004 seeds in which weather differs between arms | 2 of 30 | 13 of 30 |
| P-004 seeds in which occupancy differs between arms | 1 of 30 | 5 of 30 |

**P-004 still cannot say whether lower CO2 helps the hospital.** Wars also change in 12 seeds: weather shifts the random numbers that wars use, and it also lowers relations between nations directly.

**Correction, 2026-12-24.** This note first said that wars involving the USA rise with less CO2 in all 10 recorded differences, that this survives correction, and that it is unexplained. The 10 values are 5 seeds counted twice, because the economy and geopolitics sectors both store the war list and the statistics pool them. With one value per seed, p is about 0.004, which fails a Bonferroni correction for any set of more than 12 tests, and more than 200 were made. The same pooling affects every GDP and war-count row in the P-003 and P-004 summaries, so the "significant" counts in the table above are not reliable. The casualties result has one value per seed and is not affected.

In the five seeds where occupancy differs it is higher with less CO2. That is not a finding: no effect on the hospital survives correction, and the test counts only seeds that differ. [EXP-003-WEATHER-HOSPITAL-DESIGN.md](EXP-003-WEATHER-HOSPITAL-DESIGN.md) is designed to avoid both problems.

## Not fixed here

- **Technology has the same kind of unit error** (`technology.ts`, `rdAdjustment`): every nation reaches the maximum technology level, with or without this fix.
- **Energy probably has it too** (`energy.ts`, `consumptionDelta`).
- **Each weather event still removes about 2% of every nation's GDP per point of severity**, roughly 10% for a typical event. From 420 ppm the world economy shrinks from 5.8e13 to 3.7e13 USD in 60 ticks. This is a design value and not a unit error, but it looks too strong.
- Phase F and the other earlier experiments keep their old conclusions and their known limits. A corrected Phase F would be a new experiment, and this fix alone does not make it ready: the [unit audit](CROSS-SECTOR-DIMENSIONAL-AUDIT.md), section 9, also asks for the technology error to be fixed first.
