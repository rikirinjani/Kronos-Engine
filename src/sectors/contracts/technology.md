# Sector: Technology

## State
| Key | Type | Read | Written | Notes |
|-----|------|------|---------|-------|
| year | number | tick | tick | Monotonic |
| tickCount | number | tick | tick | |
| nations | Record<string, TechNationState> | tick | tick | Per-nation tech level, patents |
| globalTechLevel | number | tick | tick | Average across nations |
| recentInnovations | string[] | tick | tick | Reset each tick |

## Events Emitted
| Event | Condition | Data |
|-------|-----------|------|
| technology.innovation | Probabilistic (techLevel × 0.003 per tick) | nationId, innovation, techLevel, year |
| technology.diffusion | Tech gap > 0 + diffusion rate | fromNation, toNation, amount, year |

## Events Handled
| Event | Origin | Effect |
|-------|--------|--------|
| economy.gdp_shift | economy | Adjusts researchOutput |

## Invariants
1. technologyLevel in [0, 100]
2. rdSpending in [0.001, 0.1]
3. patent count monotonic
4. innovationCount monotonic

## Random Numbers
Every number is keyed by world seed, sector, tick, entity and purpose (`draw` in `src/sectors/draw.ts`), so its value does not depend on other draws. One key may be used once per tick.
With `randomNumbers: "shared"` (saved experiments) and in sector tests the labels are ignored and the numbers come in the order below.

| Entity | Purpose, in order | When |
|--------|-------------------|------|
| nation | efficiency, innovation | every tick of the sector |
| nation | innovation-name | only if an innovation happens |
| nation | rd-spending | every tick of the sector |
| nation | diffusion | after all nations; only for nations below the leader's level |
