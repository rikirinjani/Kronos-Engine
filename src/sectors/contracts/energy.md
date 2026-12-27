# Sector: Energy

## State
| Key | Type | Read | Written | Notes |
|-----|------|------|---------|-------|
| year | number | tick | tick | Monotonic |
| tickCount | number | tick | tick | |
| nations | Record<string, EnergyNationState> | tick | tick | Per-nation energy mix, price, consumption |

## Events Emitted
| Event | Condition | Data |
|-------|-----------|------|
| energy.price_shift | Price change > threshold | nationId, oldPrice, newPrice |
| energy.mix_shift | Mix ratio change > threshold | nationId, fuel, oldPct, newPct |

## Events Handled
| Event | Origin | Effect |
|-------|--------|--------|
| economy.gdp_shift | economy | Adjusts consumption |
| technology.innovation | technology | Efficiency improvements, mix shifts |

## Invariants
1. Energy mix percentages sum to 100
2. energyPrice > 0
3. co2Intensity in [0, 1]
4. energySecurity in [0, 100]

## Random Numbers
Every number is keyed by world seed, sector, tick, entity and purpose (`draw` in `src/sectors/draw.ts`), so its value does not depend on other draws. One key may be used once per tick.
With `randomNumbers: "shared"` (saved experiments) and in sector tests the labels are ignored and the numbers come in the order below.

| Entity | Purpose, in order | When |
|--------|-------------------|------|
| nation | price, demand, renewable, security | every tick of the sector |
| global | price, renewable | after all nations |
