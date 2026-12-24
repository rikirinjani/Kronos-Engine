import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createGeopoliticsSector } from "../sectors/geopolitics.js";
import { createClimateSector, LEGACY_EMISSIONS_PER_USD } from "../sectors/climate.js";
import type { ClimateState, ClimateSectorOptions } from "../sectors/climate.js";
import { createEconomySector } from "../sectors/economy.js";
import { createTechnologySector } from "../sectors/technology.js";
import { createWorld, tick } from "../engine/world-engine.js";

const ERA_URL = new URL("../../docs/history/era-contemporary.json", import.meta.url);
const TICKS = 20;

function eventChance(anomaly: number): number {
  return Math.max(0.05, Math.min(0.5, 0.1 + (anomaly - 1.2) * 0.05));
}

/** RP-CONTEMP-002 with economy and climate coupled, as the experiments build it. */
function climateTrace(seed: number, co2Concentration: number, options?: ClimateSectorOptions) {
  // Read per world: the geopolitics sector changes these objects in place.
  const era = JSON.parse(readFileSync(ERA_URL, "utf-8")).states["RP-CONTEMP-002"];
  const economy: Record<string, unknown> = {};
  const technology: Record<string, unknown> = {};
  for (const n of era.nations) {
    economy[n.id] = { gdp: n.gdp, gdpGrowthRate: 2.5, inflationRate: 3.0, tradeVolume: 50, unemploymentRate: 5.0 };
    technology[n.id] = { technologyLevel: n.technologyLevel, rdSpending: 0.01 + (n.technologyLevel / 100) * 0.025 };
  }
  let world = createWorld(
    [createGeopoliticsSector(), createClimateSector(options), createEconomySector(), createTechnologySector()],
    {
      geopolitics: { nations: era.nations, wars: era.wars, alliances: era.alliances, globalState: era.globalState, year: era.year },
      climate: { co2Concentration, annualEmissions: 37, year: era.year },
      economy: { nations: economy, year: era.year },
      technology: { nations: technology, year: era.year },
    },
    { seed },
  );
  const trace: Array<{ co2: number; emissions: number; chance: number }> = [];
  for (let i = 0; i < TICKS; i++) {
    world = tick(world);
    const s = world.sectors.get("climate")!.state as ClimateState;
    trace.push({ co2: s.co2Concentration, emissions: s.annualEmissions, chance: eventChance(s.temperatureAnomaly) });
  }
  return trace;
}

describe("economy to climate emission units", () => {
  it("GDP growth raises emissions without a CO2 runaway", () => {
    for (const seed of [42, 43, 44]) {
      const last = climateTrace(seed, 420).at(-1)!;
      expect(last.emissions).toBeGreaterThan(37);
      expect(last.emissions).toBeLessThan(60);
      expect(last.co2).toBeGreaterThan(420);
      expect(last.co2).toBeLessThan(500);
    }
  });

  it("starting CO2 keeps changing the weather chance for the whole run", () => {
    for (const seed of [42, 43, 44]) {
      const low = climateTrace(seed, 280);
      const high = climateTrace(seed, 800);
      for (let i = 0; i < TICKS; i++) {
        expect(high[i]!.chance).toBeLessThan(0.5);
        expect(high[i]!.chance - low[i]!.chance).toBeGreaterThan(0.15);
      }
    }
  });

  it("the legacy factor still gives the old runaway, so earlier experiments stay reproducible", () => {
    const trace = climateTrace(42, 280, { emissionsGtPerUsd: LEGACY_EMISSIONS_PER_USD });
    expect(trace[3]!.co2).toBeGreaterThan(1e6);
    expect(trace[3]!.chance).toBe(0.5);
  });
});
