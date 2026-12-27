import { describe, it, expect } from "vitest";
import { createWorld, run, snapshot, restoreSnapshot } from "../engine/world-engine.js";
import type { WorldSnapshot, WorldState } from "../engine/world-engine.js";
import type { RNGState } from "../engine/rng.js";
import { createRewindPoint } from "../timeline/rewind-point.js";
import { forkBranch } from "../timeline/branch.js";
import type { Intervention } from "../timeline/branch.js";
import { createEventBus } from "../sectors/event-bus.js";
import { createGeopoliticsSector } from "../sectors/geopolitics.js";
import type { GeopoliticsState, War } from "../sectors/geopolitics.js";
import { createClimateSector } from "../sectors/climate.js";
import { createEconomySector } from "../sectors/economy.js";
import { createTechnologySector } from "../sectors/technology.js";
import { createEnergySector } from "../sectors/energy.js";
import { createDemographicsSector } from "../sectors/demographics.js";
import type { Sector } from "../sectors/types.js";
import { buildSectorConfigs, loadEraState } from "../experiment/experiments/wwii-no-war.js";

// Two runs that differ in one thing must get the same random numbers everywhere else. The tests check
// equality only; they say nothing about the size of any effect.

const SEEDS = [42, 43, 44];
const TICKS = 30;
type Draws = Map<string, number>;

/** Wrap a sector so that every keyed number it draws is written down. */
function recorded(sector: Sector, log: { draws: Draws }): Sector {
  return {
    ...sector,
    tick: (state, world) =>
      sector.tick(state, {
        ...world,
        rng: {
          next: () => {
            throw new Error(`${sector.id} draws a number without entity and purpose`);
          },
          keyed(entity, purpose) {
            const value = world.rng.keyed!(entity, purpose);
            log.draws.set(`${world.tick} ${sector.id} ${entity} ${purpose}`, value);
            return value;
          },
        },
      }),
  };
}

/** The P-003 start world (1939) with the current rules. */
function start(seed: number, options: { extraWar?: War; extraSector?: Sector } = {}) {
  const log = { draws: new Map() as Draws };
  const plain = [createGeopoliticsSector(), createClimateSector(), createEconomySector(), createTechnologySector(), createEnergySector(), createDemographicsSector()];
  const sectors = [...plain.map((s) => recorded(s, log)), ...(options.extraSector ? [options.extraSector] : [])];
  const configs = buildSectorConfigs(loadEraState());
  if (options.extraWar) configs.geopolitics!.wars = [...(configs.geopolitics!.wars as War[]), options.extraWar];
  return { world: createWorld(sectors, configs, { seed }), sectorMap: new Map(sectors.map((s) => [s.id, s])), log };
}

/** Run the world as it is and once more from the start with the intervention. */
function pair(seed: number, intervention: Intervention, extraWar?: War) {
  const { world, sectorMap, log } = start(seed, { extraWar });
  const rewindPoint = createRewindPoint(world, "preseeded");
  const parent = snapshot(run(world, TICKS));
  const parentDraws = log.draws;
  log.draws = new Map();
  const child = forkBranch(world, rewindPoint, intervention, sectorMap, TICKS).childSnapshot;
  return { parent, child, parentDraws, childDraws: log.draws };
}

const geopolitics = (snap: WorldSnapshot) => snap.sectors.find((s) => s.id === "geopolitics")!.state as GeopoliticsState;

function expectSameNumbers(a: Draws, b: Draws) {
  const shared = [...a.keys()].filter((key) => b.has(key));
  expect(shared.length).toBeGreaterThan(2000);
  expect(shared.filter((key) => a.get(key) !== b.get(key))).toEqual([]);
}

describe("same luck in two runs", () => {
  it("ending a war between two unknown nations changes nothing else", () => {
    const war = (): War => ({ id: "W-X", name: "Placebo", parties: { attackers: ["X1"], defenders: ["X2"] }, startYear: 1939, status: "active", casualties: 0 });
    for (const seed of SEEDS) {
      const { parent, child } = pair(seed, { geopolitics: { wars: { "W-X": { status: "ended" } } } }, war());
      expect(geopolitics(parent).wars["W-X"]!.casualties).toBeGreaterThan(0);
      expect(geopolitics(child).wars["W-X"]!.casualties).toBe(0);
      delete geopolitics(parent).wars["W-X"];
      delete geopolitics(child).wars["W-X"];
      expect(child.sectors).toEqual(parent.sectors);
    }
  });

  it("with and without WWII: same numbers, and the same war of 1937", () => {
    for (const seed of SEEDS) {
      const { parent, child, parentDraws, childDraws } = pair(seed, { geopolitics: { wars: { "W-1939-01": { status: "ended" } } } });
      expect(parentDraws.has("1 geopolitics war:W-1939-01 casualties")).toBe(true);
      expect(childDraws.has("1 geopolitics war:W-1939-01 casualties")).toBe(false);
      expectSameNumbers(parentDraws, childDraws);
      expect(geopolitics(child).wars["W-1937-01"]).toEqual(geopolitics(parent).wars["W-1937-01"]);
      const lastYear = (draws: Draws) => [...draws.keys()].filter((key) => key.endsWith("war:W-1937-01 war-end")).length;
      expect(lastYear(childDraws)).toBe(lastYear(parentDraws));
    }
  });

  it("more storms: same numbers", () => {
    let storms = 0;
    for (const seed of SEEDS) {
      const { parentDraws, childDraws } = pair(seed, { climate: { co2Concentration: 500 } });
      const count = (draws: Draws) => [...draws.keys()].filter((key) => key.endsWith("storm-type")).length;
      storms += count(childDraws) - count(parentDraws);
      expectSameNumbers(parentDraws, childDraws);
    }
    expect(storms).toBeGreaterThan(0);
  });

  it("fewer chances for a war: same numbers", () => {
    for (const seed of SEEDS) {
      const { parentDraws, childDraws } = pair(seed, { geopolitics: { nations: { USA: { relations: { JPN: 50, DEU: 50 } } } } });
      expect(parentDraws.has("1 geopolitics USA war-start")).toBe(true);
      expect(childDraws.has("1 geopolitics USA war-start")).toBe(false);
      expectSameNumbers(parentDraws, childDraws);
    }
  });

  it("one more sector that does nothing changes nothing", () => {
    const idle: Sector = { id: "idle", name: "Idle", cadence: 1, events: [], handlers: [], init: () => ({ _sectorId: "idle" }), tick: (state) => state };
    const without = snapshot(run(start(42).world, TICKS));
    const withIdle = snapshot(run(start(42, { extraSector: idle }).world, TICKS));
    expect(withIdle.sectors.filter((s) => s.id !== "idle")).toEqual(without.sectors);
  });
});

describe("keyed worlds repeat exactly", () => {
  const end = (world: WorldState) => {
    const { tick, sectors, rngState } = snapshot(world);
    return { tick, sectors, rngState };
  };

  it("same seed, restore from JSON in mid-run, and a branch without a change", () => {
    const { world, sectorMap } = start(42);
    expect(world.rngState.mode).toBe("keyed");
    const rewindPoint = createRewindPoint(world, "preseeded");
    const middle = run(world, 10);
    const saved = JSON.parse(JSON.stringify(snapshot(middle))) as WorldSnapshot;
    const expected = end(run(middle, 20));

    expect(end(run(start(42).world, TICKS))).toEqual(expected);
    expect(end(run(restoreSnapshot(saved, sectorMap), 20))).toEqual(expected);
    const { tick, sectors, rngState } = forkBranch(world, rewindPoint, {}, sectorMap, TICKS).childSnapshot;
    expect({ tick, sectors, rngState }).toEqual(expected);
  });

  it("another future gives other numbers from the same start, and a snapshot keeps it", () => {
    const { world, sectorMap } = start(42);
    const first = snapshot(world);
    const future = (n?: number) => restoreSnapshot(n === undefined ? first : { ...first, rngState: { ...first.rngState, future: n } }, sectorMap);
    const original = end(run(future(), TICKS));
    const one = end(run(future(1), TICKS));
    expect(one.sectors).not.toEqual(original.sectors);
    expect(end(run(future(2), TICKS)).sectors).not.toEqual(one.sectors);

    const middle = snapshot(run(future(1), 10));
    expect((JSON.parse(JSON.stringify(middle.rngState)) as RNGState).future).toBe(1);
    expect(end(run(restoreSnapshot(middle, sectorMap), 20))).toEqual(one);
  });

  it("the option \"shared\" gives a state without a mode", () => {
    const world = createWorld([createClimateSector()], {}, { seed: 42, randomNumbers: "shared" });
    expect(world.rngState).toEqual({ seed: 42, callCount: 1 });
    expect("mode" in run(world, 3).rngState).toBe(false);
  });
});

describe("ids of new wars", () => {
  /** One attacker whose only enemy is given; every chance for a war is taken. */
  function newWarIds(enemy: string, keyed: boolean): string[] {
    const sector = createGeopoliticsSector();
    const nation = (id: string, relations: Record<string, number>) => ({ id, name: id, population: 1e6, gdp: 1e12, wars: [], alliances: [], relations });
    const state = sector.init(1, { year: 1950, nations: [nation("A", { [enemy]: -100 }), nation("B", {}), nation("C", {})] });
    const next = () => 0;
    const after = sector.tick(state, { tick: 1, rng: keyed ? { next, keyed: next } : { next }, eventBus: createEventBus() }) as GeopoliticsState;
    return Object.keys(after.wars);
  }

  it("differ for two enemies of one attacker in one year", () => {
    expect(newWarIds("B", true)).toEqual(["W-1951-A-B"]);
    expect(newWarIds("C", true)).toEqual(["W-1951-A-C"]);
  });

  it("stay random numbers with a generator without keys", () => {
    expect(newWarIds("B", false)).toEqual(["W-10000"]);
  });
});
