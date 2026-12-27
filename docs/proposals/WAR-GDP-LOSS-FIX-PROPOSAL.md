# Proposal: fix how war lowers GDP

**Date:** 2026-12-27. **Status:** the rule was approved and built on 2026-12-27. P-003 has not been rerun and no saved result has been replaced. "Current rule" below means the rule before this change, now available as `warLoss: "legacy"`.

## Summary

- In the saved P-003 runs, 419 of 422 final values of economy GDP are at or below the 1e9 USD minimum. These numbers say nothing about the war.
- **There are two causes, and fixing the war rule alone does not help.** The casualty rule removes far too much GDP, from every nation. The old emission factor also makes storms so strong that GDP collapses with no casualty loss at all.
- **Proposed:** (1) let only the nations in a war lose GDP, in proportion to casualties per head; (2) rerun P-003 as a new experiment with the corrected emission factor; (3) keep the old results reproducible.
- **This will not give a readable "effect of WWII on GDP".** Ending one war also changes the random numbers for everything after it. That needs a separate fix, and I recommend it before the rerun.

## What is wrong

**1. The casualty rule** (`src/sectors/economy.ts`, `WAR_CASUALTIES`). Each event removes `casualties x 0.00001` of GDP.

- It applies to every nation, including those not at war. The filter for nations at war was removed in `0a78e6b` (2026-06-30), because the war list started empty and the loss never happened.
- P-003 multiplies casualties by 2,500. The smallest possible event is 125,000 casualties, which is a loss of 125%. One event takes every nation to the minimum. The multiplier applies to every war, so small random wars also get casualties on the scale of WWII.

**2. Storms under the old emission factor.** P-003 deliberately still uses the factor that was corrected on 2026-12-24 ([note](../experiments/CLIMATE-EMISSION-UNIT-FIX-2026-12-24.md)). In the saved runs the temperature anomaly ends at 26 to 35 degrees. A typical storm at that level removes about 37% of every nation's GDP, and a run has 7 to 18 storms.

## Trial

Baseline worlds only, 30 seeds (42 to 71), in a separate copy of the code at commit `9a8ef8c`; the trial code and its result files are not in this repository. The "no WWII" run was left out on purpose, so that the rule is not chosen for the effect it gives. The pass criteria were written down before the results were read:

1. no nation at the minimum at the end;
2. nations never at war end as they do with no casualty loss;
3. nations at war end 3 to 40% lower than with no casualty loss (median);
4. at most 5% of nations at war lose more than 70%.

The limits in 3 and 4 are my own choice, guided by the published losses below: about 10% for a usual war, 40 to 70% for the worst. The simplest rule that passes is chosen.

**Results, P-003 world, corrected emission factor** (249 cases of a nation in a run that had a war, 21 without):

| Arm | At the minimum | GDP compared with no casualty loss, nations at war (median) | Lose over 70% | Nations never at war | Passes |
|---|---|---|---|---|---|
| Current rule | 89% of all | 0.006 | 100% | ruined too | no |
| Current rule, only nations at war | 53% of all | 0.006 | 100% | up to 20% off | no |
| Per head, k = 20 | 5% of all | 0.29 | 51% | unchanged | no |
| Per head, k = 10 | 2 cases | 0.52 | 54 (21.7%) | unchanged | no |
| Per head, k = 5 | 0 | 0.73 | 16 (6.4%) | unchanged | no, narrowly |
| k = 10, only the attacked side loses (A7) | 0 | 0.77 | 16 (6.4%) | unchanged | no, narrowly |
| k = 10, war-start growth changes taken back (A4) | 0 | 0.56 | 21% | up to 12% off | no |
| Curve from the literature (A5) | 6% of all | 0.14 | 65% | almost unchanged | no |
| Curve, war-start growth changes taken back (A6) | 6% of all | 0.14 | 65% | up to 12% off | no |
| **Per head, k = 3 (second round)** | **0** | **0.83** | **3 (1.2%)** | **unchanged** | **yes** |

- **No rule passed in the first round.** The criteria were kept and one smaller factor, k = 3, was added after the results were known. It was then checked once on 30 new seeds (72 to 101) with the same criteria and passed: none at the minimum, median 0.83, 2 of 250 cases (0.8%) lose over 70%. There, k = 5 (13 cases, 5.2%) and A7 (19 cases, 7.6%) failed again.
- **With the old emission factor every arm fails:** 88 to 99% of nations are at the minimum, 94% with no casualty loss at all. This is why a rerun needs the corrected factor.
- The lowest case with k = 3 is France in seed 65, at 23% of its GDP without casualty loss. It is at war for all 30 years, in up to three wars at once.
- Only 21 cases had no war, so that part of the check is small.

## Proposed change

For each casualty event, only the nations in that war lose

`share of GDP lost = min(15%, 3 x casualties in the event / combined population of all nations in the war)`

- In words: casualties equal to 1% of the combined population cost 3% of GDP. A median event in the P-003 world costs 0.9%, the largest 4.8%.
- The event gets three new fields, the attackers, the defenders and their combined population, because the economy sector does not know them. The population is the starting value kept in the geopolitics sector, which does not change during a run. If none of the parties is known, nothing is lost.
- The limit of 15% was never reached with k = 3. It protects against extreme settings, but it counts per war and not per nation.
- The new rule returns new nation objects, as the `WAR_START` handler does. The old rule changes them in place and is kept that way.

## What published figures say

They support the direction of the change, not its exact size.

- A war of average intensity goes with an output drop of close to 10% in the economy where it is fought ([Federle et al., 2026](https://www.aeaweb.org/doi/10.1257/aer.20241355)).
- GDP per head falls 9% on average and 3% in the median war on a country's own territory; the 20 worst cases fell 40 to 70% ([EBRD, 2022](https://www.ebrd.com/publications/transition-report-202223-the-economics-of-war-and-peace)).
- From 1938 to 1945 GDP changed by -46% in France, -35% in Italy, -15% in Japan, -12% in Germany, -4% in the USSR, +17% in the UK and +84% in the USA ([Harrison, 1998](https://warwick.ac.uk/markharrison/public/ww2overview1998.pdf), table 1-3, in the author's corrected online version). Being in the war is not the same as having it at home, and this model has no map of where a war is fought.
- About 0.08 battle deaths per 1,000 people in a year goes with 3.5 points less growth ([Mueller and Tobias, 2016](https://www.theigc.org/publications/growth-brief-cost-violence-estimating-economic-impact-conflict)). A curve through that point was tried (A5). P-003's casualties are roughly 35 times beyond it, so the curve gave almost the same loss of 9.5% for every war. That estimate comes from other kinds of war and should not be stretched this far.

**The size factor k is therefore a modelling choice.** It should be stated as one wherever GDP results are reported.

## What this will not fix

- **Same seed is not the same luck.** All sectors draw from one random stream, and an active war uses two draws per tick. If WWII ends in one run, all later draws shift: new wars, storms, growth and population. A difference between the two runs then mixes the war with unrelated chance. This also affects the saved P-003 results. The remedy is in its own proposal, [keyed random numbers](KEYED-RANDOM-NUMBERS-PROPOSAL.md). One stream per sector and per war, named here before, was not enough.
- **k = 3 belongs to P-003's casualty multiplier of 2,500.** It was chosen in that one world. With a multiplier of 1, as in P-004, a casualty event costs less than 0.001% of GDP, so casualties have almost no effect on GDP there. If the multiplier changes, k must be chosen again.
- **The multiplier still makes every random war as deadly as WWII.** Those wars cause much of the GDP loss, and other random numbers do not change that.
- **GDP is stored twice.** Losses from casualties, storms and war starts are applied in the economy sector but not in geopolitics, which only receives growth. The two values drift apart, and the P-003 summary pools them.
- **War-start growth changes stay forever** (+2 points for attackers, -5 for defenders). Taking them back at the end of a war was tried (A4); see the table. It is new behaviour, not part of this defect.
- Storm strength (about 10% of world GDP for a typical storm even with the corrected factor), and the known unit errors in technology and energy.

## Work and effects

| Item | Effect |
|---|---|
| Existing experiments | They ask for the old rule by name, as was done for the emission factor. Saved P-003 and P-004 files stay unchanged. Checked after the build: `reproduce` passes 5 of 5, and for P-003 and P-004 with seeds 42 to 71 the old rule gives the same final state, random state and events as the code before the change, apart from the new event fields (worlds without a hospital). 32 files ask for the old rule. Of the other experiments, such as E4, E5, E6 and Phase F, only the types were checked at first. They were rerun on 2026-12-27 and give the same output as before the rule (31 files and scripts). |
| New P-003 run | New rule, corrected factor, new file names. The old files stay, marked as unusable for economy GDP. |
| P-004 | No rerun needed, because it asks for the old rule by name. A new run with the new rule would give somewhat different GDP: the old rule takes a little from every nation. |
| Types and documents | The type `WarCasualtiesEvent` and the sector contract `src/sectors/contracts/economy.md`. |
| Tests | The test that expects China to lose GDP now covers the old rule. 15 new tests cover the new one. On all 30 seeds the built rule gives exactly the GDP of the trial. |
| Paper | On hold, not touched. The one finding that survives in P-003, fewer casualties in the prevented war, does not depend on GDP or on the random stream. It follows directly from the setup: a war that is ended at the start stays at 1.5 million casualties, while the same war in the other run keeps adding to them. It is therefore a check that the intervention works, not a discovery. |

## Decisions for the owner

1. The rule in "Proposed change": **approved on 2026-12-27.**
2. Separate the random numbers before the P-003 rerun: **approved on 2026-12-27** and built as [keyed random numbers](KEYED-RANDOM-NUMBERS-PROPOSAL.md).
