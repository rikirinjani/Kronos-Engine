import { describe, it, expect } from "vitest";
import { createGeopoliticsSector } from "../sectors/geopolitics.js";
import type { GeopoliticsState } from "../sectors/geopolitics.js";
import { createClimateSector } from "../sectors/climate.js";
import { createEconomySector } from "../sectors/economy.js";
import type { EconomyState } from "../sectors/economy.js";
import { createTechnologySector } from "../sectors/technology.js";
import { createEnergySector } from "../sectors/energy.js";
import { createDemographicsSector } from "../sectors/demographics.js";
import { GEOPOLITICS_EVENTS } from "../sectors/events.js";
import { createWorld, run } from "../engine/world-engine.js";
import { buildSectorConfigs, loadEraState } from "../experiment/experiments/wwii-no-war.js";

const SEEDS = [42, 43, 44];
const TICKS = 30;

/** The P-003 start world (1939) with the current emission factor and war-loss rule. */
function finalGdp(seed: number, casualtyLoss: boolean) {
  const economy = createEconomySector();
  // The product code has no "no loss" option, so the comparison run drops the handler instead.
  if (!casualtyLoss) economy.handlers = economy.handlers.filter((h) => h.eventType !== GEOPOLITICS_EVENTS.WAR_CASUALTIES);
  const sectors = [createGeopoliticsSector(), createClimateSector(), economy, createTechnologySector(), createEnergySector(), createDemographicsSector()];
  // The era file is read per world: the geopolitics sector changes these objects in place.
  const world = run(createWorld(sectors, buildSectorConfigs(loadEraState()), { seed }), TICKS);
  const { wars } = world.sectors.get("geopolitics")!.state as GeopoliticsState;
  const { nations } = world.sectors.get("economy")!.state as EconomyState;
  return {
    wars,
    gdp: Object.fromEntries(Object.entries(nations).map(([id, n]) => [id, n.gdp])),
    atWar: new Set(Object.values(wars).flatMap((w) => [...w.parties.attackers, ...w.parties.defenders])),
  };
}

describe("war loss in the P-003 world over 30 ticks", () => {
  it("leaves no nation at the GDP floor", () => {
    for (const seed of SEEDS) {
      for (const gdp of Object.values(finalGdp(seed, true).gdp)) expect(gdp).toBeGreaterThan(1e9);
    }
  });

  it("does not touch nations that were never at war", () => {
    let neverAtWar = 0;
    for (const seed of SEEDS) {
      const withLoss = finalGdp(seed, true);
      const without = finalGdp(seed, false);
      expect(withLoss.wars).toEqual(without.wars);
      for (const id of Object.keys(withLoss.gdp)) {
        if (withLoss.atWar.has(id)) {
          expect(withLoss.gdp[id]).toBeLessThan(without.gdp[id]!);
        } else {
          neverAtWar++;
          expect(withLoss.gdp[id]).toBe(without.gdp[id]);
        }
      }
    }
    expect(neverAtWar).toBeGreaterThan(0);
  });
});
