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

  function run(types: string[][]): DeersRockSectorState[] {
    const sector = deersRockAdapter(config, 42);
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
});
