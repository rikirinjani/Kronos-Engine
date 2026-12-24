# EXP-003: does more extreme weather put more patients in the hospital?

**Status: design, 2026-12-24. Not approved, not implemented, nothing run.** A new experiment. It does not replace, rerun or correct P-004, whose files stay as they are.

**Written before the CO2 fix.** The arms, the reason for Q0 and Q50, and the size estimate rest on worlds with the old emission factor. They must be worked out again on the corrected world before this design is approved, and the run must record the emission factor in its manifest.

**In short:** the world's own weather is not changed. Every arm has the same world, and only the hospital is given a weather schedule set by the experiment. The CO2 defect in section 1 has since been fixed ([CLIMATE-EMISSION-UNIT-FIX-2026-12-24.md](CLIMATE-EMISSION-UNIT-FIX-2026-12-24.md)), but weather and wars still share random numbers, so the world's own weather is still not a clean lever.

## 1. Why P-004 cannot answer this

P-004 lowers CO2 (420 to 400 ppm) and expects fewer extreme weather events, then less hospital load. Two things stop that:

1. **The weather chance is stuck.** Economy growth in USD is added to emissions in Gt (`climate.ts`, `emissionsFactor`), so CO2 reaches millions of ppm by tick 4 and the yearly chance of extreme weather sits at its 0.5 maximum in both arms. The CO2 setting can only matter in ticks 1 to 3. This is Defect B in [EXP-002-V2-CLIMATE-COUPLING-DEFECT.md](EXP-002-V2-CLIMATE-COUPLING-DEFECT.md), fixed on 2026-12-24 after P-004 was run. It is the likely reason why the event count changes in only 2 of 30 seeds.
2. **Weather and wars share random numbers.** An event costs the climate sector two extra draws, so one changed event shifts every later draw, wars included. Weather also lowers relations between nations, which can start wars.

Even without the defect, 420 against 400 ppm changes the yearly chance by about 0.01 (0.128 against 0.117), roughly 0.2 events in 20 years.

## 2. Question

With wars and everything else in the world held identical, how many more beds are occupied when extreme weather reaches the hospital more often?

The answer is a net effect. While weather is active, Deers Rock does not start its own random disasters (accidents, fires and so on), and each weather year resets the counter that makes them more likely. Several of those can start within 600 hospital ticks and bring surges about as large. Weather therefore adds one source of patients and removes some of another, and the measured difference is the sum.

This is about the model. The size of a weather shock (+0.3 admissions, an `earthquake` scenario at severity 0.6 that multiplies the arrival chance by 4.8) was chosen by us, not taken from data. A positive result shows that the pathway works and how large it is under those rules. It is not evidence about real hospitals or real climate.

## 3. Intervention

Only what the hospital sees is changed. The experiment wraps the hospital sector and gives it a filtered view of the event list:

- the world's own extreme weather events are removed, in every arm;
- one weather event is added in tick t when `u(seed, t) < p`. The numbers `u` come from their own generator, not from the world's, and are the same in every arm of a seed. So the weather years at p = 0.1 are a subset of those at p = 0.2, and so on.

The wrapper draws nothing from the world's random numbers, and no sector in this set-up listens to hospital events. Wars, economy, climate and technology are therefore the same in every arm, which is checked and not assumed (section 6). No file under `src/sectors` changes.

| Arm | Chance of weather per year, p | Wars reach the hospital | Purpose |
|---|---|---|---|
| W0 | 0 | yes | no weather |
| W10 | 0.1 | yes | the climate formula's own base rate |
| W20 | 0.2 | yes | twice the base rate |
| W50 | 0.5 | yes | the formula's maximum, and what the experiments before the CO2 fix got |
| W100 | 1 | yes | positive control |
| Q0, Q50 | 0, 0.5 | no | same contrast without wars, because three or more wars already reach the 1.6 cap and hide weather's share of it |

## 4. Set-up

- Seeds 20001 to 20100 (100, outside every range used or reserved so far), 60 world ticks, `RP-CONTEMP-002`, hospital makassar-001 (50 patients at the start), 10 hospital ticks per world tick, default arrival rate, Deers Rock `9a3c625`. The number of seeds is fixed now and does not grow after seeing results.
- Each arm is a fresh world with the era file loaded again, because the geopolitics sector changes it in place.
- 7 arms x 100 seeds x 600 hospital ticks = 420,000 steps. At the speed of the last P-004 horizon run, about 25 minutes on Kaggle.

**Size, by hand calculation.** W50 has about 30 weather years, which should bring about 3 extra arrival batches of 4 to 5 patients, so very roughly 13 beds with a spread of about 9 between seeds. The mean would then be known to about 2 beds either way. W20 against W10 should be about 2 beds, known to about 1. These figures are for planning only.

## 5. Outcomes and analysis

**Primary (one):** occupied beds at tick 60, W50 minus W0, paired by seed.

**Secondary (Holm correction):**
1. occupied beds at tick 60, W20 minus W10: doubling the base rate;
2. occupied beds at tick 60, Q50 minus Q0: without wars;
3. mean occupied beds over ticks 1 to 60, W50 minus W0.

**Descriptive only:** all outcomes at tick 20; occupied ICU beds; beds per extra hospital tick with the weather scenario active (a single weather year gives about half as many of those as one that follows another); the number and active ticks of Deers Rock's own scenarios per arm; every arm's mean; supply stress.

**Not outcomes, because they cannot respond here:** deaths and discharges (the shortest stay is 4,320 hospital ticks, a run has 600). Weather's supply pressure of 0.4 is below the 0.475 where Deers Rock starts to react ([ADAPTER-DR-CALIBRATION.md](ADAPTER-DR-CALIBRATION.md)), so supply stress should move only through extra patients or wars.

**Test:** mean paired difference with a 95% bootstrap interval (10,000 resamples, fixed seed) and a two-sided sign-flip test. The interval decides the reading in section 7; the p-value is reported next to it, and the Holm correction uses the p-values. **All 100 seeds count, including those with no difference.** P-004's statistics keep only seeds where a value differs, which is how 2 seeds came to stand for 30.

## 6. Checks that must pass before any result is read

1. For each seed, the final random-number state and the geopolitics, climate, economy and technology states are identical in all seven arms.
2. The wrapper with nothing changed gives the same hospital as no wrapper.
3. An arm gives the same hospital hash when run alone and when run after the other six arms in the same process, so nothing leaks between worlds.
4. The number of weather years per arm matches its schedule, and the schedules are nested. The world ticks in which the hospital holds the disaster value are exactly those years, and W0 and Q0 never have a weather scenario.
5. No failed hospital steps, and never fewer than 10 free beds or 10 admissible patients, so the hospital does not fill up or run out of patients.
6. W100 minus W0 is above zero with an interval that excludes zero. If not, the pathway is broken and nothing else is interpreted.

**If a check fails.** Checks 1 to 4, or any failed hospital step: stop, nothing is reported. Bed or patient margin: the seed is kept and counted; a contrast is not interpreted if more than 5 of its 100 seeds break the margin in either arm. W100 alone breaking it does not matter, since a full hospital can only make check 6 harder to pass.

Checks 1 to 5 are first tried on seeds 20901 to 20903, which are not part of the result, printing only pass or fail.

## 7. How the primary result will be read

| Result | Reading |
|---|---|
| Interval above 0 | In this model weather raises occupied beds by the stated amount |
| Interval includes 0 and lies within -2 to +2 beds | No effect that matters at this scale |
| Interval includes 0 and is wider | Not decided; no seeds are added |
| Interval below 0 | Unexpected; look for the cause before reporting it as an effect |

Two beds is about 1.5% of the hospital's 131 beds. That threshold is our choice, made before any run.

## 8. Limits

- One world tick is a year, but the hospital runs only 10 minutes of its own time in it. Beds only fill up, so this measures extra admissions, not a hospital in balance.
- The effect is net of Deers Rock's own disasters, which weather partly suppresses (section 2).
- Weather hits every hospital the same way: type, region and severity do not reach Deers Rock.
- Effects of weather through the economy or through wars are left out on purpose.
- The worlds use the corrected emission factor, so their background wars differ from those in P-004. They are the same in every arm.
- It does not say what cutting CO2 does. That is a separate experiment, possible now that the defect is fixed.

## 9. Possible later step, not included

The same contrast with 1,440 hospital ticks per world tick, a full day, where patients are discharged and die. It costs 144 times more per world tick and needs a larger patient list.

## 10. To build

`src/experiment/experiments/exp-003-weather-hospital.ts` (wrapper, arms, checks), a small paired-analysis module with tests, and results under `experiment-results/exp-003/`.
