# Sector: Economy

## State
| Key | Type | Read | Written | Notes |
|-----|------|------|---------|-------|
| year | number | tick | tick | Monotonic |
| tickCount | number | tick | tick | |
| nations | Record<string, EconomyNationState> | tick | tick | Per-nation GDP, rates, volume |
| globalTradeVolume | number | tick | tick | |
| globalInflation | number | tick | tick | |
| marketIndex | number | tick | tick | |

## Events Emitted
| Event | Condition | Data |
|-------|-----------|------|
| economy.gdp_shift | GDP change > 0.5% | nationId, gdpDelta, oldGdp, newGdp |
| economy.inflation_change | \|newRate - oldRate\| >= 0.3 | nationId, oldRate, newRate |
| economy.trade_shift | \|newVolume - oldVolume\| >= 3 | nationId, oldVolume, newVolume |

## Events Handled
| Event | Origin | Effect |
|-------|--------|--------|
| geopolitics.war_start | geopolitics | Attacker: gdp+3%, defender: gdp-15%, growth/trade effects |
| geopolitics.war_casualties | geopolitics | Only attackers and defenders: GDP × (1 - min(0.15, 3 × casualtiesDelta / partyPopulation)); no loss if partyPopulation is missing or 0. With `warLoss: "legacy"` (saved experiments): every nation loses GDP × casualtiesDelta × 1e-5, floor 1e9 |
| climate.extreme_weather | climate | All nations GDP × (1 - severity × 0.02) |

## Invariants
1. GDP >= 1e9 (floor)
2. inflationRate in [-2, 20]
3. tradeVolume in [0, 100]
4. unemploymentRate in [2, 15]
5. marketIndex >= 30
6. globalTradeVolume >= 50

## Random Numbers
Every number is keyed by world seed, sector, tick, entity and purpose (`draw` in `src/sectors/draw.ts`), so its value does not depend on other draws. One key may be used once per tick.
With `randomNumbers: "shared"` (saved experiments) and in sector tests the labels are ignored and the numbers come in the order below.

| Entity | Purpose, in order | When |
|--------|-------------------|------|
| nation | growth, inflation, trade, growth-rate, unemployment | every tick of the sector |
| global | trade, inflation, market | after all nations |
