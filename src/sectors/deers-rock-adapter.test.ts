import { describe, it, expect } from "vitest";
import { getHospitalSeed, deersRockAdapter, buildMacroPacket, MAX_ADMISSION_MULTIPLIER, createSentinels, ADAPTER_INVARIANTS } from "./deers-rock-adapter.js";
import type { DeersRockSectorState } from "./deers-rock-adapter.js";
import { createEventBus } from "./event-bus.js";
import type { RNG } from "./types.js";
import { GEOPOLITICS_EVENTS, CLIMATE_EVENTS } from "./events.js";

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

describe("getHospitalSeed", () => {
  it("returns deterministic seed for same worldSeed and hospitalId", () => {
    const a = getHospitalSeed(42, 1);
    const b = getHospitalSeed(42, 1);
    expect(a).toBe(b);
  });

  it("returns different seeds for different hospitalIds", () => {
    const a = getHospitalSeed(42, 1);
    const b = getHospitalSeed(42, 2);
    expect(a).not.toBe(b);
  });
});

describe("buildMacroPacket", () => {
  it("returns baseline packet when no events", () => {
    const packet = buildMacroPacket([], 1);
    expect(packet.admissionMultiplier).toBe(1.0);
    expect(packet.staffAvailabilityModifier).toBe(1.0);
    expect(packet.supplyChainPressure).toBe(0);
  });

  it("increases admission multiplier on extreme weather", () => {
    const packet = buildMacroPacket(
      [{ type: CLIMATE_EVENTS.EXTREME_WEATHER, data: { severity: 3 } }],
      1
    );
    expect(packet.admissionMultiplier).toBe(1.3);
    expect(packet.supplyChainPressure).toBe(0.4);
  });

  it("reduces staff availability on war", () => {
    const packet = buildMacroPacket(
      [{ type: GEOPOLITICS_EVENTS.WAR_START, data: { warId: "W-1" } }],
      1
    );
    expect(packet.staffAvailabilityModifier).toBe(0.85);
    expect(packet.admissionMultiplier).toBe(1.2);
  });
});

describe("buildMacroPacket: wars stay active while they publish casualties", () => {
  const casualties = (warId: string) => ({ type: GEOPOLITICS_EVENTS.WAR_CASUALTIES, data: { warId } });

  it("applies the war effect on a casualties event alone (a war already running, no start event)", () => {
    const packet = buildMacroPacket([casualties("W-1")], 5);
    expect(packet.admissionMultiplier).toBeCloseTo(1.2);
    expect(packet.staffAvailabilityModifier).toBe(0.85);
    expect(packet.supplyChainPressure).toBeCloseTo(0.6); // 0.5 war floor + 0.1 casualties
    expect(packet.diagnosisWeightOverrides["S00-T88"]).toBe(1.5);
  });

  it("counts each war once however many of its events arrive in the tick", () => {
    const one = buildMacroPacket([{ type: GEOPOLITICS_EVENTS.WAR_START, data: { warId: "W-1" } }, casualties("W-1")], 5);
    expect(one.admissionMultiplier).toBeCloseTo(1.2);
  });

  it("adds the admission effect per distinct war", () => {
    const two = buildMacroPacket([casualties("W-1"), casualties("W-2")], 5);
    expect(two.admissionMultiplier).toBeCloseTo(1.4);
  });

  it("caps the combined admission multiplier", () => {
    const many = buildMacroPacket(
      [casualties("W-1"), casualties("W-2"), casualties("W-3"), casualties("W-4"), { type: CLIMATE_EVENTS.EXTREME_WEATHER, data: { severity: 3 } }],
      5,
    );
    expect(many.admissionMultiplier).toBe(MAX_ADMISSION_MULTIPLIER);
  });

  it("leaves extreme weather a single-tick impulse (no war events, no effect on the next tick)", () => {
    expect(buildMacroPacket([{ type: CLIMATE_EVENTS.EXTREME_WEATHER, data: { severity: 3 } }], 5).admissionMultiplier).toBeCloseTo(1.3);
    expect(buildMacroPacket([], 6).admissionMultiplier).toBe(1.0);
  });
});

describe("deersRockAdapter", () => {
  it("init creates state with Deers Rock world", () => {
    const config = { id: "test-001", city: "TestCity", beds: 50, patients: 20, ticksPerDay: 10 };
    const sector = deersRockAdapter(config, 42);
    const state = sector.init(42, {}) as DeersRockSectorState;

    expect(state._sectorId).toBe("deers-rock");
    expect(state.config.id).toBe("test-001");
    expect(state.config.city).toBe("TestCity");
    expect(state.world).toBeDefined();
    expect(state.world.state).toBeDefined();
  });

  it("tick runs DR steps and produces sentinel output", () => {
    const config = { id: "test-001", city: "TestCity", beds: 50, patients: 20, ticksPerDay: 10 };
    const sector = deersRockAdapter(config, 42);
    const bus = createEventBus();
    const state = sector.init(42, {}) as DeersRockSectorState;
    const ctx = { tick: 1, rng: mulberry32(42), eventBus: bus };

    const next = sector.tick(state, ctx) as DeersRockSectorState;

    expect(next.sentinelOutput).not.toBeNull();
    expect(next.sentinelOutput!.hospitalId).toBe("test-001");
    expect(next.sentinelOutput!.city).toBe("TestCity");
    expect(next.sentinelOutput!.occupancyRate).toBeGreaterThanOrEqual(0);
    expect(next.sentinelOutput!.occupancyRate).toBeLessThanOrEqual(1);
  });

  it("tick may publish health events when thresholds exceeded", () => {
    const config = { id: "test-001", city: "TestCity", beds: 50, patients: 20, ticksPerDay: 10 };
    const sector = deersRockAdapter(config, 42);
    const bus = createEventBus();
    const state = sector.init(42, {}) as DeersRockSectorState;
    const ctx = { tick: 1, rng: mulberry32(42), eventBus: bus };

    sector.tick(state, ctx);

    const healthEvents = bus.pending().filter((e) => e.type.startsWith("health."));
    expect(Array.isArray(healthEvents)).toBe(true);
  });

  it("deterministic: same config + seed = same sentinel output", () => {
    const config = { id: "test-001", city: "TestCity", beds: 50, patients: 20, ticksPerDay: 10 };
    const sector = deersRockAdapter(config, 42);
    const busA = createEventBus();
    const busB = createEventBus();
    const stateA = sector.init(42, {}) as DeersRockSectorState;
    const stateB = sector.init(42, {}) as DeersRockSectorState;
    const ctxA = { tick: 1, rng: mulberry32(42), eventBus: busA };
    const ctxB = { tick: 1, rng: mulberry32(42), eventBus: busB };

    const nextA = sector.tick(stateA, ctxA) as DeersRockSectorState;
    const nextB = sector.tick(stateB, ctxB) as DeersRockSectorState;

    expect(nextA.sentinelOutput!.occupancyRate).toBe(nextB.sentinelOutput!.occupancyRate);
    expect(nextA.sentinelOutput!.staffStress).toBe(nextB.sentinelOutput!.staffStress);
  });

  it("has circuitBreakerTripped field in state", () => {
    const config = { id: "test-001", city: "TestCity", beds: 50, patients: 20, ticksPerDay: 10 };
    const sector = deersRockAdapter(config, 42);
    const state = sector.init(42, {}) as DeersRockSectorState;

    expect(state.circuitBreakerTripped).toBe(false);
  });

  it("includes health.down in events list", () => {
    const config = { id: "test-001", city: "TestCity", beds: 50, patients: 20, ticksPerDay: 10 };
    const sector = deersRockAdapter(config, 42);

    expect(sector.events).toContain("health.down");
  });
});

describe("createSentinels", () => {
  it("returns sectors sorted by hospitalId", () => {
    const sentinels = createSentinels([
      { id: "z-003", city: "Z", beds: 10, patients: 5 },
      { id: "a-001", city: "A", beds: 10, patients: 5 },
      { id: "m-002", city: "M", beds: 10, patients: 5 },
    ], 42);

    expect(sentinels).toHaveLength(3);
    expect(sentinels[0]!.id).toBe("deers-rock-a-001");
    expect(sentinels[1]!.id).toBe("deers-rock-m-002");
    expect(sentinels[2]!.id).toBe("deers-rock-z-003");
  });

  it("does not mutate input array", () => {
    const input = [
      { id: "b", city: "B", beds: 10, patients: 5 },
      { id: "a", city: "A", beds: 10, patients: 5 },
    ];
    const original = input.map((x) => x.id).join(",");

    createSentinels(input, 42);

    expect(input.map((x) => x.id).join(",")).toBe(original);
  });
});

describe("ADAPTER_INVARIANTS", () => {
  it("contains all boundary rules", () => {
    expect(ADAPTER_INVARIANTS.TRANSLATES_ONLY).toContain("Adapter translates");
    expect(ADAPTER_INVARIANTS.DR_ISOLATION).toContain("Deers Rock never sees");
    expect(ADAPTER_INVARIANTS.LOCAL_SIGNAL_ONLY).toContain("local observation");
    expect(ADAPTER_INVARIANTS.NO_PATIENT_DATA).toContain("patient-level data");
    expect(ADAPTER_INVARIANTS.INDEPENDENT_SEED).toContain("own RNG seed");
  });
});

describe("deersRockAdapter macro state lifecycle", () => {
  const config = { id: "test-001", city: "TestCity", beds: 50, patients: 20, ticksPerDay: 10 };

  function busWith(types: string[], tick: number) {
    const bus = createEventBus();
    for (const type of types) bus.publish({ type, source: "test", data: {}, tick });
    return bus;
  }

  function macroState(s: DeersRockSectorState) {
    const st = s.world.state as unknown as Record<string, unknown>;
    return {
      admission: st._admissionMultiplier as number,
      staff: st._staffAvailabilityModifier as number,
      supply: st._supplyChainPressure as number,
      disaster: st._activeMacroDisaster as string | undefined,
    };
  }

  function run(types: string[][], ticksPerDay = 10): DeersRockSectorState[] {
    const sector = deersRockAdapter({ ...config, ticksPerDay }, 42);
    let state = sector.init(42, {}) as DeersRockSectorState;
    const out: DeersRockSectorState[] = [];
    types.forEach((t, i) => {
      const ctx = { tick: i + 1, rng: mulberry32(42), eventBus: busWith(t, i + 1) };
      state = sector.tick(state, ctx) as DeersRockSectorState;
      out.push(state);
    });
    return out;
  }

  const SHOCK = [CLIMATE_EVENTS.EXTREME_WEATHER, GEOPOLITICS_EVENTS.WAR_START];

  it("delivers macro values to the hospital on the tick the events occur", () => {
    const [t1] = run([SHOCK]);
    const m = macroState(t1!);
    expect(m.admission).toBeCloseTo(1.5);
    expect(m.staff).toBeCloseTo(0.85);
    expect(m.supply).toBeCloseTo(0.5);
    expect(m.disaster).toBe("natural-disaster");
  });

  it("returns the hospital to baseline on the next tick when no macro events occur", () => {
    const [, t2] = run([SHOCK, []]);
    const m = macroState(t2!);
    expect(m.admission).toBe(1.0);
    expect(m.staff).toBe(1.0);
    expect(m.supply).toBe(0);
    expect(m.disaster).toBeUndefined();
  });

  it("stays elevated while events continue and returns to baseline once they stop", () => {
    const [, t2, t3] = run([SHOCK, SHOCK, []]);
    expect(macroState(t2!).admission).toBeCloseTo(1.5);
    expect(macroState(t2!).disaster).toBe("natural-disaster");
    expect(macroState(t3!).admission).toBe(1.0);
    expect(macroState(t3!).disaster).toBeUndefined();
  });

  it("holds the war effect while casualties events keep arriving and clears it when they stop", () => {
    const WAR = [GEOPOLITICS_EVENTS.WAR_CASUALTIES];
    const [t1, t2, t3] = run([WAR, WAR, []]);
    expect(macroState(t1!).admission).toBeCloseTo(1.2);
    expect(macroState(t2!).admission).toBeCloseTo(1.2);
    expect(macroState(t2!).staff).toBeCloseTo(0.85);
    expect(macroState(t3!).admission).toBe(1.0);
    expect(macroState(t3!).staff).toBe(1.0);
  });

  describe("weather scenario inside the hospital", () => {
    type Active = { type: string; severity: number; [k: string]: unknown };
    type Scenario = { active: Active | null; history: Active[]; cooldownTicks: number };
    const scenarioOf = (s: DeersRockSectorState) => (s.world.state as unknown as { _scenario: Scenario })._scenario;
    const WEATHER = [CLIMATE_EVENTS.EXTREME_WEATHER];

    it("ends with the weather tick instead of outlasting it", () => {
      const [t1, t2, t3] = run([WEATHER, [], []]);
      expect(scenarioOf(t1!).active).toMatchObject({ type: "earthquake", severity: 0.6 });
      expect(scenarioOf(t2!).active).toBeNull();
      expect(scenarioOf(t2!).history).toHaveLength(1);
      expect(scenarioOf(t2!).history[0]).toMatchObject({ type: "earthquake", phase: "resolved" });
      expect(scenarioOf(t3!).active).toBeNull();
      expect(scenarioOf(t3!).history).toHaveLength(1);
    });

    it("lasts while weather continues on consecutive ticks", () => {
      const [, t2, t3] = run([WEATHER, WEATHER, []]);
      expect(scenarioOf(t2!).active).toMatchObject({ type: "earthquake" });
      expect(scenarioOf(t3!).active).toBeNull();
    });

    // Deers Rock updates scenarios on every 5th hospital tick. At 5 hospital ticks per world tick the
    // scenario starts on the last one, so it only acts if the next world tick has extreme weather too.
    it("starts on the last hospital tick at 5 ticks per day and carries over only into another weather tick", () => {
      const [single, after] = run([WEATHER, []], 5);
      expect(scenarioOf(single!).active).toMatchObject({ type: "earthquake", startTick: 5 });
      expect(scenarioOf(after!).active).toBeNull();
      const [, second, end] = run([WEATHER, WEATHER, []], 5);
      expect(scenarioOf(second!).active).toMatchObject({ type: "earthquake", startTick: 5 });
      expect(scenarioOf(end!).active).toBeNull();
    });

    // A step that throws rolls the hospital back to the start of the world tick, after its macro events were
    // taken off the queue. Hospital ticks 11 to 20 are world tick 2.
    function runWithFailure(types: string[][], failAt: number, times = 1) {
      const sector = deersRockAdapter(config, 42);
      let state = sector.init(42, {}) as DeersRockSectorState;
      let failures = 0;
      state.world = {
        ...state.world,
        handlers: [...state.world.handlers, (s, clock) => {
          if (clock.tick === failAt && failures < times) {
            failures++;
            throw new Error("injected step failure");
          }
          return s;
        }],
      };
      types.forEach((t, i) => {
        state = sector.tick(state, { tick: i + 1, rng: mulberry32(42), eventBus: busWith(t, i + 1) }) as DeersRockSectorState;
      });
      if (Number.isFinite(times)) expect(failures).toBe(times);
      else expect(failures).toBeGreaterThan(1);
      return state;
    }

    const BASELINE = { admission: 1.0, staff: 1.0, supply: 0, disaster: undefined };
    const queuedMacroEvents = (s: DeersRockSectorState) =>
      (s.world.queue as unknown as { events: Array<{ type: string }> }).events.filter((e) =>
        ["admission_surge", "staff_shortage", "supply_chain_pressure", "active_disaster"].includes(e.type));

    it.each([11, 13])("does not bring the weather back when a step fails on the tick after it (hospital tick %i)", (failAt) => {
      const state = runWithFailure([WEATHER, []], failAt);
      expect(macroState(state)).toEqual({ admission: 1.0, staff: 1.0, supply: 0, disaster: undefined });
      expect(scenarioOf(state).active).toBeNull();
      expect(scenarioOf(state).history).toHaveLength(1);
    });

    it("keeps the weather when a step fails during the weather tick", () => {
      const state = runWithFailure([[], WEATHER], 13);
      expect(macroState(state).admission).toBeCloseTo(1.3);
      expect(macroState(state).disaster).toBe("natural-disaster");
      expect(scenarioOf(state).active).toMatchObject({ type: "earthquake", severity: 0.6 });
    });

    it.each([1, 3])("keeps the war effect after %i failed step(s) and leaves no macro event queued", (times) => {
      const state = runWithFailure([[], [GEOPOLITICS_EVENTS.WAR_START]], 13, times);
      expect(macroState(state).admission).toBeCloseTo(1.2);
      expect(macroState(state).staff).toBeCloseTo(0.85);
      expect(macroState(state).supply).toBeCloseTo(0.5);
      expect(queuedMacroEvents(state)).toHaveLength(0);
    });

    it("sends nothing after a failed step when there is nothing to send", () => {
      const state = runWithFailure([[], []], 13);
      expect(macroState(state)).toEqual(BASELINE);
      expect(queuedMacroEvents(state)).toHaveLength(0);
    });

    it("does not pile up macro events when every step fails", () => {
      const state = runWithFailure([[], WEATHER, WEATHER], 11, Infinity);
      expect(macroState(state)).toEqual(BASELINE);
      expect(state.circuitBreakerTripped).toBe(true);
      expect(queuedMacroEvents(state)).toHaveLength(0);
    });

    // Known limits of the recovery, pinned so that a change to it is noticed.
    it("known limit: a failure late in a weather tick keeps the values but loses the scenario", () => {
      const state = runWithFailure([[], WEATHER], 16);
      expect(macroState(state).admission).toBeCloseTo(1.3);
      expect(macroState(state).disaster).toBe("natural-disaster");
      expect(scenarioOf(state).active).toBeNull();
    });

    it("known limit: a failure on the last hospital tick of a weather tick loses that weather", () => {
      expect(macroState(runWithFailure([[], WEATHER], 20))).toEqual(BASELINE);
    });

    it("a failure on the last hospital tick after weather leaves the old values until the next world tick", () => {
      expect(macroState(runWithFailure([WEATHER, []], 20)).admission).toBeCloseTo(1.3);
      const next = runWithFailure([WEATHER, [], []], 20);
      expect(macroState(next)).toEqual(BASELINE);
      expect(scenarioOf(next).active).toBeNull();
      expect(scenarioOf(next).history).toHaveLength(1);
    });

    it.each([
      { type: "pandemic", severity: 0.6 },
      { type: "earthquake", severity: 0.45 },
    ])("leaves a scenario Deers Rock started by itself alone ($type, $severity)", (own) => {
      const sector = deersRockAdapter(config, 42);
      let state = sector.init(42, {}) as DeersRockSectorState;
      const active = { id: "SC-own", name: "own", startTick: 0, durationTicks: 1000, phase: "ramping", currentSurge: 0, currentMortalityBoost: 0, ...own };
      state.world = {
        ...state.world,
        state: { ...state.world.state, _scenario: { active, history: [], cooldownTicks: 0 } } as unknown as DeersRockSectorState["world"]["state"],
      };
      [WEATHER, []].forEach((t, i) => {
        state = sector.tick(state, { tick: i + 1, rng: mulberry32(42), eventBus: busWith(t, i + 1) }) as DeersRockSectorState;
      });
      expect(scenarioOf(state).active).toMatchObject({ id: "SC-own", ...own });
    });
  });

  it("leaves a run with no macro events at baseline (fingerprint printed for before/after comparison)", () => {
    const out = run([[], [], []]);
    const m = macroState(out[2]!);
    expect(m).toEqual({ admission: 1.0, staff: 1.0, supply: 0, disaster: undefined });
    console.log("NO-EVENT-FINGERPRINT", JSON.stringify(out.map((s) => s.sentinelOutput)));
  });
});

describe("deersRockAdapter rewind from mid-run", () => {
  // A world rebuilt from a mid-run snapshot must continue exactly like an uninterrupted run. On Deers Rock
  // builds with per-world counters (World.counters) the adapter has to carry those counters across the
  // rebuild; otherwise they restart at 0 and mint IDs that collide with records already in the state.
  // Builds that keep the counters in module-level globals make this pass either way.
  it("continues a rewound world exactly like an uninterrupted run", async () => {
    const { createWorld, run, restoreSnapshot, resetUniverseCounter } = await import("../engine/index.js");
    const { createRewindPoint, rewindToSnapshot, resetRewindCounter, hashState } = await import("../timeline/index.js");
    const previous = process.env.DR_ADMISSION_PROB;
    process.env.DR_ADMISSION_PROB = "1"; // always admit, so the hospital state is non-trivial in a short run
    try {
      const sentinel = { id: "rewind-001", city: "TestCity", beds: 50, patients: 20, ticksPerDay: 10 };
      const build = () => {
        resetUniverseCounter();
        resetRewindCounter();
        const dr = deersRockAdapter({ ...sentinel }, 42);
        return { dr, world: createWorld([dr], {}, { seed: 42 }) };
      };
      const hospital = (w: ReturnType<typeof createWorld>) =>
        (w.sectors.get("deers-rock-rewind-001")!.state as DeersRockSectorState).world.state;

      const straight = build();
      const straightEnd = run(straight.world, 20);

      const rewound = build();
      const mid = run(rewound.world, 10);
      const rp = createRewindPoint(mid, "runtime", { label: "mid" });
      const continued = run(restoreSnapshot(rewindToSnapshot(rp), new Map([[rewound.dr.id, rewound.dr]])), 10);

      const a = hospital(straightEnd);
      const b = hospital(continued);
      expect(b.patients.size).toBe(a.patients.size);
      expect(b.encounters.size).toBe(a.encounters.size);
      expect(hashState(b)).toBe(hashState(a));
    } finally {
      if (previous === undefined) delete process.env.DR_ADMISSION_PROB;
      else process.env.DR_ADMISSION_PROB = previous;
    }
  });

  it("rebuilds without sharing mutable state with the snapshot", () => {
    const dr = deersRockAdapter({ id: "alias-001", city: "TestCity", beds: 50, patients: 20, ticksPerDay: 10 }, 42);
    const first = dr.init(42, {}) as DeersRockSectorState;
    const state = dr.tick(first, { tick: 1, eventBus: createEventBus(), rng: mulberry32(42) } as never) as DeersRockSectorState;
    const snap = state.__snapshot!() as { hospitalState: unknown; lastTickState: unknown; events: unknown[]; counters?: unknown };
    const rebuilt = state.__reconstruct!(snap) as DeersRockSectorState;
    expect(rebuilt.world.state).not.toBe(snap.hospitalState);
    expect(rebuilt.lastTickState).not.toBe(snap.lastTickState);
    // Same link as in an uninterrupted run
    expect(state.lastTickState).toBe(state.world.state);
    expect(rebuilt.lastTickState).toBe(rebuilt.world.state);
    const queued = (rebuilt.world.queue as unknown as { events: unknown[] }).events;
    expect(queued.length).toBe(snap.events.length);
    expect(queued.length).toBeGreaterThan(0);
    for (const evt of queued) expect(snap.events).not.toContain(evt);
    if (snap.counters) {
      const live = (rebuilt.world as unknown as { counters: unknown }).counters;
      expect(live).toEqual(snap.counters);
      expect(live).not.toBe(snap.counters);
    }
  });

  // Two continuations of one rewind point, taken in the middle of a war and on a tick with extreme weather,
  // plus the original run. With `failOnce` a Deers Rock step throws on the first hospital tick after the
  // rewind point, so the adapter rolls back to the state it started the world tick with.
  it.each([false, true])("gives equal continuations and leaves the rewind point intact (failOnce=%s)", async (failOnce) => {
    const { createWorld, run, restoreSnapshot, resetUniverseCounter } = await import("../engine/index.js");
    const { createRewindPoint, createInMemoryStore, resetRewindCounter, hashState } = await import("../timeline/index.js");
    const previous = process.env.DR_ADMISSION_PROB;
    process.env.DR_ADMISSION_PROB = "0.3"; // admissions continue on both sides of the rewind point
    try {
      resetUniverseCounter();
      resetRewindCounter();
      const war = {
        id: "war-stub", name: "War stub", cadence: 1, events: [GEOPOLITICS_EVENTS.WAR_CASUALTIES], handlers: [],
        init: () => ({ _sectorId: "war-stub" }),
        tick: (state: unknown, ctx: { tick: number; eventBus: ReturnType<typeof createEventBus> }) => {
          ctx.eventBus.publish({ type: GEOPOLITICS_EVENTS.WAR_CASUALTIES, source: "war-stub", data: { warId: "W1" }, tick: ctx.tick });
          if (ctx.tick === 5) ctx.eventBus.publish({ type: CLIMATE_EVENTS.EXTREME_WEATHER, source: "war-stub", data: {}, tick: ctx.tick });
          return state;
        },
      } as unknown as ReturnType<typeof deersRockAdapter>;
      const dr = deersRockAdapter({ id: "fork-001", city: "TestCity", beds: 133, patients: 200, ticksPerDay: 10 }, 42);
      const world = createWorld([war, dr], {}, { seed: 42 });
      const live = (w: ReturnType<typeof createWorld>) => w.sectors.get(dr.id)!.state as DeersRockSectorState;

      const rewindTick = 5;
      let armed = false;
      let failures = 0;
      const start = live(world);
      start.world = {
        ...start.world,
        handlers: [...start.world.handlers, (state, clock) => {
          if (armed && clock.tick === rewindTick * 10 + 1) {
            armed = false;
            failures++;
            throw new Error("injected step failure");
          }
          return state;
        }],
      };

      const mid = run(world, rewindTick);
      type Held = { _admissionMultiplier: number; _scenario: { active: unknown } };
      const heldAtRewind = live(mid).world.state as unknown as Held;
      expect(heldAtRewind._admissionMultiplier).toBeCloseTo(1.5);
      expect(heldAtRewind._scenario.active).not.toBeNull();

      const store = createInMemoryStore();
      const rp = createRewindPoint(mid, "runtime", { label: "mid-war" });
      store.add(rp);
      // Sector states are handed over uncloned, as forkBranch does
      const fork = () => {
        armed = failOnce;
        return run(restoreSnapshot({
          tick: rp.tick,
          rngState: rp.rngState,
          sectors: Object.entries(rp.sectorStates).map(([id, state]) => ({ id, state })),
          universeId: rp.universeId,
          sectorReconstructors: rp.sectorReconstructors,
        }, new Map([[war.id, war], [dr.id, dr]])), 5);
      };

      const forkA = fork();
      expect(store.verify(rp.id)).toBe(true);
      const forkB = fork();
      expect(store.verify(rp.id)).toBe(true);
      armed = failOnce;
      const original = run(mid, 5);
      expect(failures).toBe(failOnce ? 3 : 0);
      for (const end of [forkA, forkB, original]) {
        const held = live(end).world.state as unknown as Held;
        expect(held._admissionMultiplier).toBeCloseTo(1.2);
        expect(held._scenario.active).toBeNull();
      }

      // Builds without per-world counters number records from module-level globals, so continuations differ
      const counters = (w: ReturnType<typeof createWorld>) => (live(w).world as unknown as { counters?: unknown }).counters;
      if (counters(original)) {
        expect(counters(forkA)).toEqual(counters(original));
        expect(counters(forkB)).toEqual(counters(original));
        expect(hashState(live(forkA).world.state)).toBe(hashState(live(original).world.state));
        expect(hashState(live(forkB).world.state)).toBe(hashState(live(original).world.state));
      }
    } finally {
      if (previous === undefined) delete process.env.DR_ADMISSION_PROB;
      else process.env.DR_ADMISSION_PROB = previous;
    }
  });
});
