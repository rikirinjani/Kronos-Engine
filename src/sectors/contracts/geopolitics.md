# Sector: Geopolitics

## State
| Key | Type | Read | Written | Notes |
|-----|------|------|---------|-------|
| year | number | tick | tick | Monotonic |
| tickCount | number | tick | tick | |
| casualtyMultiplier | number | tick | init | Configurable per era |
| nations | Record<string, Nation> | tick | tick | Nation.relations values drift |
| wars | Record<string, War> | tick | tick | casualties increments, status may change |
| alliances | Record<string, Alliance> | tick | — | Read-only |
| globalState | GlobalState | — | — | Informational |

## Events Emitted
| Event | Condition | Data |
|-------|-----------|------|
| geopolitics.relation_shift | \|newVal - oldVal\| >= 1 | nationId, otherId, oldVal, newVal |
| geopolitics.war_casualties | Per active war per tick | warId, casualtiesDelta, total, attackers, defenders, partyPopulation (each nation once, unknown nation = 0) |
| geopolitics.war_end | 5% chance per active war per tick | warId, name, totalCasualties |
| geopolitics.war_start | Relations < -60 + 2% chance | warId, name, attackers, defenders, year |

## Events Handled
| Event | Origin | Effect |
|-------|--------|--------|
| economy.gdp_shift | economy | Updates nation.gdp |

## Invariants
1. Nation.relations stay within [-100, 100]
2. War.casualties never decreases
3. tickCount increments by 1 per tick
4. year increments by 1 per tick
5. war.status goes active → ended (never reversed)

## Random Numbers
Every number is keyed by world seed, sector, tick, entity and purpose (`draw` in `src/sectors/draw.ts`), so its value does not depend on other draws. One key may be used once per tick.
With `randomNumbers: "shared"` (saved experiments) and in sector tests the labels are ignored and the numbers come in the order below.

| Entity | Purpose, in order | When |
|--------|-------------------|------|
| pair `A>B` | relation | every tick, per relation of A |
| war `war:<id>` | casualties, war-end | per active war |
| nation | war-start | only with a relation below -60 |
| nation | war-target | only if a war starts |

A new war's id is `W-<year>-<attacker>-<defender>`. In shared mode and in sector tests it is `W-` plus a random number, which takes one more draw after war-target.
