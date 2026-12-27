# Sector: Demographics

## State
| Key | Type | Read | Written | Notes |
|-----|------|------|---------|-------|
| year | number | tick | tick | Monotonic |
| tickCount | number | tick | tick | |
| nations | Record<string, DemoNationState> | tick | tick | Per-nation population, rates, age structure |

## Events Emitted
| Event | Condition | Data |
|-------|-----------|------|
| demographics.population_shift | Population change > threshold | nationId, oldPop, newPop |
| demographics.aging_shift | Median age change > threshold | nationId, oldAge, newAge |

## Events Handled
| Event | Origin | Effect |
|-------|--------|--------|
| economy.gdp_shift | economy | Affects migration, labor force |
| technology.innovation | technology | Affects life expectancy, birth rates |

## Invariants
1. Population >= 0
2. birthRate, deathRate in [0, 100]
3. medianAge in [0, 100]
4. dependencyRatio in [0, 100]
5. laborForceParticipation in [0, 100]

## Random Numbers
Every number is keyed by world seed, sector, tick, entity and purpose (`draw` in `src/sectors/draw.ts`), so its value does not depend on other draws. One key may be used once per tick.
With `randomNumbers: "shared"` (saved experiments) and in sector tests the labels are ignored and the numbers come in the order below.

| Entity | Purpose, in order | When |
|--------|-------------------|------|
| nation | birth, death, migration, age, dependency, participation | every tick of the sector |
