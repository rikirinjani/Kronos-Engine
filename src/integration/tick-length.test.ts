import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createGeopoliticsSector } from "../sectors/geopolitics.js";
import { createClimateSector } from "../sectors/climate.js";
import { createEconomySector } from "../sectors/economy.js";
import { createTechnologySector } from "../sectors/technology.js";
import { createEnergySector } from "../sectors/energy.js";
import { createDemographicsSector } from "../sectors/demographics.js";
import type { SectorState } from "../sectors/types.js";
import { createWorld, tick } from "../engine/world-engine.js";
import type { WorldState } from "../engine/world-engine.js";

// How long is one world tick? A sector adds one year each time it runs, but the engine runs it only
// when the tick number divides by its cadence. So a tick is one year in geopolitics and climate only.
//
// The tests stand at the top level so that a code claim in a paper can name one by its title alone.

const ERA_URL = new URL("../../docs/history/era-contemporary.json", import.meta.url);
const START_YEAR = 2020;
const TICKS = 30;

/** World ticks per simulated year, written out here so that a changed cadence fails a test. */
const TICKS_PER_YEAR = { geopolitics: 1, climate: 1, economy: 3, energy: 3, technology: 5, demographics: 10 };
type SectorName = keyof typeof TICKS_PER_YEAR;
const SECTORS = Object.keys(TICKS_PER_YEAR) as SectorName[];

/** RP-CONTEMP-002 with all six world sectors, starting in 2020. */
function sixSectorWorld(seed: number): WorldState {
  // Read per world: the geopolitics sector changes these objects in place.
  const era = JSON.parse(readFileSync(ERA_URL, "utf-8")).states["RP-CONTEMP-002"];
  const economy: Record<string, unknown> = {};
  const technology: Record<string, unknown> = {};
  const energy: Record<string, unknown> = {};
  const demographics: Record<string, unknown> = {};
  for (const n of era.nations) {
    economy[n.id] = { gdp: n.gdp };
    technology[n.id] = { technologyLevel: n.technologyLevel };
    energy[n.id] = {};
    demographics[n.id] = { population: n.population };
  }
  const year = START_YEAR;
  return createWorld(
    [
      createGeopoliticsSector(),
      createClimateSector(),
      createEconomySector(),
      createTechnologySector(),
      createEnergySector(),
      createDemographicsSector(),
    ],
    {
      geopolitics: { nations: era.nations, wars: era.wars, alliances: era.alliances, globalState: era.globalState, year },
      climate: { year },
      economy: { nations: economy, year },
      technology: { nations: technology, year },
      energy: { nations: energy, year },
      demographics: { nations: demographics, year },
    },
    { seed },
  );
}

function yearOf(world: WorldState, id: SectorName): number {
  return (world.sectors.get(id)!.state as SectorState & { year: number }).year;
}

/** Every sector's year after each of the 30 ticks. */
function yearsByTick(seed: number): Array<Record<SectorName, number>> {
  let world = sixSectorWorld(seed);
  const years: Array<Record<SectorName, number>> = [];
  for (let i = 0; i < TICKS; i++) {
    world = tick(world);
    years.push(Object.fromEntries(SECTORS.map((id) => [id, yearOf(world, id)])) as Record<SectorName, number>);
  }
  return years;
}

it("all six world sectors start in the same year with the expected cadences", () => {
  const world = sixSectorWorld(42);
  expect([...world.sectors.keys()].sort()).toEqual([...SECTORS].sort());
  for (const id of SECTORS) {
    expect(yearOf(world, id), id).toBe(START_YEAR);
    expect(world.sectors.get(id)!.sector.cadence, id).toBe(TICKS_PER_YEAR[id]);
  }
});

it("one world tick is one year in geopolitics and climate", () => {
  for (const seed of [42, 43, 44]) {
    yearsByTick(seed).forEach((years, i) => {
      expect(years.geopolitics).toBe(START_YEAR + i + 1);
      expect(years.climate).toBe(START_YEAR + i + 1);
    });
  }
});

it("economy and energy add one year every 3 ticks, technology every 5 and demographics every 10", () => {
  for (const seed of [42, 43, 44]) {
    yearsByTick(seed).forEach((years, i) => {
      for (const id of ["economy", "energy", "technology", "demographics"] as const) {
        expect(years[id], `${id} after tick ${i + 1}`).toBe(START_YEAR + Math.floor((i + 1) / TICKS_PER_YEAR[id]));
      }
    });
  }
});

it("after 30 ticks the six sector calendars no longer agree", () => {
  expect(yearsByTick(42).at(-1)).toEqual({
    geopolitics: 2050,
    climate: 2050,
    economy: 2030,
    energy: 2030,
    technology: 2026,
    demographics: 2023,
  });
});
