import { describe, it, expect } from "vitest";
import { createEconomySector, WAR_GDP_LOSS_MAX, WAR_GDP_LOSS_PER_CASUALTY_SHARE } from "./economy.js";
import type { EconomyState } from "./economy.js";
import { createEventBus } from "./event-bus.js";
import type { RNG } from "./types.js";

function mulberry32(seed: number): RNG {
  let s = seed | 0;
  return {
    next(): number {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

function makeWorldContext(tick: number, seed: number) {
  return { tick, rng: mulberry32(seed), eventBus: createEventBus() };
}

const sampleConfig = {
  year: 2026,
  nations: {
    USA: { gdp: 27_000_000_000_000, gdpGrowthRate: 2.5, inflationRate: 3.0, tradeVolume: 80, unemploymentRate: 3.7 },
    CHN: { gdp: 18_000_000_000_000, gdpGrowthRate: 5.0, inflationRate: 1.5, tradeVolume: 75, unemploymentRate: 5.0 },
    RUS: { gdp: 2_000_000_000_000, gdpGrowthRate: 1.5, inflationRate: 6.0, tradeVolume: 40, unemploymentRate: 4.5 },
    GBR: { gdp: 3_300_000_000_000, gdpGrowthRate: 1.8, inflationRate: 2.5, tradeVolume: 70, unemploymentRate: 4.0 },
  },
};

describe("EconomySector", () => {
  it("init creates state from config", () => {
    const sector = createEconomySector();
    const state = sector.init(42, sampleConfig as unknown as Record<string, unknown>) as EconomyState;

    expect(state._sectorId).toBe("economy");
    expect(state.year).toBe(2026);
    expect(state.tickCount).toBe(0);
    expect(Object.keys(state.nations)).toHaveLength(4);
    expect(state.nations["USA"]!.gdp).toBe(27_000_000_000_000);
    expect(state.marketIndex).toBe(100);
  });

  it("tick advances year and tickCount", () => {
    const sector = createEconomySector();
    const state = sector.init(42, sampleConfig as unknown as Record<string, unknown>) as EconomyState;
    const ctx = makeWorldContext(1, 42);

    const next = sector.tick(state, ctx) as EconomyState;

    expect(next.tickCount).toBe(1);
    expect(next.year).toBe(2027);
  });

  it("tick grows GDP", () => {
    const sector = createEconomySector();
    const state = sector.init(42, sampleConfig as unknown as Record<string, unknown>) as EconomyState;
    const ctx = makeWorldContext(1, 42);

    const next = sector.tick(state, ctx) as EconomyState;

    expect(next.nations["USA"]!.gdp).toBeGreaterThan(27_000_000_000_000);
    expect(next.nations["CHN"]!.gdp).toBeGreaterThan(18_000_000_000_000);
  });

  it("tick drifts inflation rates", () => {
    const sector = createEconomySector();
    const state = sector.init(42, sampleConfig as unknown as Record<string, unknown>) as EconomyState;
    const ctx = makeWorldContext(1, 42);

    const next = sector.tick(state, ctx) as EconomyState;

    expect(next.nations["USA"]!.inflationRate).not.toBe(3.0);
    expect(next.nations["USA"]!.inflationRate).toBeGreaterThan(-2);
    expect(next.nations["USA"]!.inflationRate).toBeLessThanOrEqual(20);
  });

  it("publishes economy events during tick", () => {
    const sector = createEconomySector();
    const state = sector.init(42, sampleConfig as unknown as Record<string, unknown>) as EconomyState;
    const ctx = makeWorldContext(1, 42);

    sector.tick(state, ctx);

    const gdpEvents = ctx.eventBus.pending().filter((e) => e.type === "economy.gdp_shift");
    expect(gdpEvents.length).toBeGreaterThan(0);
  });

  it("handles geopolitics.war_start: attacker GDP increases, defender GDP drops", () => {
    const sector = createEconomySector();
    const state = sector.init(42, sampleConfig as unknown as Record<string, unknown>) as EconomyState;
    const bus = createEventBus();
    const ctx = { tick: 1, rng: mulberry32(42), eventBus: bus };

    const handler = sector.handlers.find((h) => h.eventType === "geopolitics.war_start")!;
    const updated = handler.handle(
      {
        type: "geopolitics.war_start",
        source: "geopolitics",
        data: { warId: "W-1", name: "Test War", attackers: ["RUS"], defenders: ["GBR"], year: 2026 },
        tick: 1,
      },
      state
    ) as EconomyState;

    expect(updated.nations["RUS"]!.gdp).toBeGreaterThan(2_000_000_000_000);
    expect(updated.nations["RUS"]!.gdpGrowthRate).toBeGreaterThan(1.5);
    expect(updated.nations["GBR"]!.gdp).toBeLessThan(3_300_000_000_000);
    expect(updated.nations["GBR"]!.gdp).toBeCloseTo(2_805_000_000_000, -9);
    expect(updated.nations["USA"]!.gdp).toBe(27_000_000_000_000);
  });

  it("handles climate.extreme_weather by reducing GDP", () => {
    const sector = createEconomySector();
    const state = sector.init(42, sampleConfig as unknown as Record<string, unknown>) as EconomyState;
    const bus = createEventBus();
    const ctx = { tick: 1, rng: mulberry32(42), eventBus: bus };

    const handler = sector.handlers.find((h) => h.eventType === "climate.extreme_weather")!;
    const updated = handler.handle(
      {
        type: "climate.extreme_weather",
        source: "climate",
        data: { weatherType: "hurricane", region: "north-america", severity: 3, year: 2026 },
        tick: 1,
      },
      state
    ) as EconomyState;

    expect(updated.nations["USA"]!.gdp).toBeLessThan(27_000_000_000_000);
  });

  it("deterministic: same seed + same state = same result", () => {
    const sector = createEconomySector();
    const stateA = sector.init(42, sampleConfig as unknown as Record<string, unknown>) as EconomyState;
    const stateB = sector.init(42, sampleConfig as unknown as Record<string, unknown>) as EconomyState;

    const ctxA = makeWorldContext(1, 42);
    const ctxB = makeWorldContext(1, 42);

    const nextA = sector.tick(stateA, ctxA) as EconomyState;
    const nextB = sector.tick(stateB, ctxB) as EconomyState;

    expect(nextA).toEqual(nextB);
  });

  it("defaults to sensible values when config is minimal", () => {
    const sector = createEconomySector();
    const state = sector.init(42, { nations: { USA: {} } }) as EconomyState;

    expect(state.nations["USA"]!.gdp).toBe(1_000_000_000_000);
    expect(state.nations["USA"]!.gdpGrowthRate).toBe(2.5);
    expect(state.globalTradeVolume).toBe(100);
    expect(state.marketIndex).toBe(100);
  });

  it("legacy: handles geopolitics.war_casualties without wars[] filter", () => {
    const sector = createEconomySector({ warLoss: "legacy" });
    const state = sector.init(42, sampleConfig as unknown as Record<string, unknown>) as EconomyState;
    const bus = createEventBus();
    const ctx = { tick: 1, rng: mulberry32(42), eventBus: bus };

    const handler = sector.handlers.find((h) => h.eventType === "geopolitics.war_casualties")!;
    const updated = handler.handle(
      {
        type: "geopolitics.war_casualties",
        source: "geopolitics",
        data: { warId: "W-2022-01", casualtiesDelta: 1000, total: 151_000 },
        tick: 1,
      },
      state
    ) as EconomyState;

    expect(updated.nations["USA"]!.gdp).toBeLessThan(27_000_000_000_000);
    expect(updated.nations["USA"]!.gdp).toBeGreaterThan(26_000_000_000_000);
    expect(updated.nations["CHN"]!.gdp).toBeLessThan(18_000_000_000_000);
  });
});

describe("EconomySector war loss per head", () => {
  /** Handles one war_casualties event (RUS against GBR, 200 million people) with the default sector. */
  function lose(data: Record<string, unknown>, gdp: Record<string, number> = {}) {
    const sector = createEconomySector();
    const before = sector.init(42, sampleConfig as unknown as Record<string, unknown>) as EconomyState;
    for (const [id, value] of Object.entries(gdp)) before.nations[id]!.gdp = value;
    const copy = structuredClone(before);
    const handler = sector.handlers.find((h) => h.eventType === "geopolitics.war_casualties")!;
    const after = handler.handle(
      {
        type: "geopolitics.war_casualties",
        source: "geopolitics",
        data: { warId: "W-1", casualtiesDelta: 1_000_000, total: 1_000_000, attackers: ["RUS"], defenders: ["GBR"], partyPopulation: 200_000_000, ...data },
        tick: 1,
      },
      before,
    ) as EconomyState;
    return { before, copy, after };
  }

  it("uses the documented constants", () => {
    expect(WAR_GDP_LOSS_PER_CASUALTY_SHARE).toBe(3);
    expect(WAR_GDP_LOSS_MAX).toBe(0.15);
  });

  it("only the nations at war lose GDP", () => {
    const { copy, after } = lose({});
    expect(after.nations["RUS"]!.gdp).toBeLessThan(copy.nations["RUS"]!.gdp);
    expect(after.nations["GBR"]!.gdp).toBeLessThan(copy.nations["GBR"]!.gdp);
    expect(after.nations["USA"]).toEqual(copy.nations["USA"]);
    expect(after.nations["CHN"]).toEqual(copy.nations["CHN"]);
  });

  it("takes 3 x casualties / population: 1 million of 200 million is 1.5%", () => {
    const { after } = lose({});
    expect(after.nations["RUS"]!.gdp).toBeCloseTo(1_970_000_000_000, 0);
    expect(after.nations["GBR"]!.gdp).toBeCloseTo(3_250_500_000_000, 0);
  });

  it("takes at most 15% per event", () => {
    const { after } = lose({ casualtiesDelta: 100_000_000 });
    expect(after.nations["RUS"]!.gdp).toBeCloseTo(1_700_000_000_000, 0);
  });

  it("a very small war costs almost nothing, but more than nothing", () => {
    const { copy, after } = lose({ casualtiesDelta: 50 });
    const share = 1 - after.nations["RUS"]!.gdp / copy.nations["RUS"]!.gdp;
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(1e-6);
  });

  it.each([undefined, 0])("no loss when the population is %s", (partyPopulation) => {
    const { copy, after } = lose({ partyPopulation });
    expect(after).toEqual(copy);
  });

  it("ignores a nation it does not know", () => {
    const { copy, after } = lose({ defenders: ["UKR"] });
    expect(Object.keys(after.nations)).toEqual(Object.keys(copy.nations));
    expect(after.nations["RUS"]!.gdp).toBeLessThan(copy.nations["RUS"]!.gdp);
  });

  it("a nation on both sides loses once", () => {
    const { after } = lose({ defenders: ["RUS"] });
    expect(after.nations["RUS"]!.gdp).toBeCloseTo(1_970_000_000_000, 0);
  });

  it("does not change the state it was given", () => {
    const { before, copy, after } = lose({});
    expect(before).toEqual(copy);
    expect(after.nations["RUS"]).not.toBe(before.nations["RUS"]);
  });

  it("keeps GDP at or above the floor of 1e9", () => {
    const { after } = lose({ casualtiesDelta: 100_000_000 }, { RUS: 1.05e9 });
    expect(after.nations["RUS"]!.gdp).toBe(1e9);
  });
});
