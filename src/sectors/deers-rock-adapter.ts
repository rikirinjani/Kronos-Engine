import type { Sector, SectorState, WorldContext, TickHandler } from "./types.js";
import { CLIMATE_EVENTS, GEOPOLITICS_EVENTS, ECONOMY_EVENTS } from "./events.js";
import type { World } from "../../../Deers-Rock/dist/index.js";
import type { HospitalState } from "../../../Deers-Rock/dist/engine/state-store.js";
import { createWorld, step, computeSupplyStress } from "../../../Deers-Rock/dist/index.js";
import { EventQueue } from "../../../Deers-Rock/dist/engine/event-queue.js";
import { createClock, cloneClockWithRng } from "../../../Deers-Rock/dist/engine/clock.js";
import { deepClone } from "../engine/clone.js";

const TICKS_PER_WORLD_TICK = 1440;

export interface HospitalSentinelConfig {
  id: string;
  city: string;
  beds: number;
  patients: number;
  ticksPerDay?: number;
}

export interface MacroConditionPacket {
  tick: number;
  admissionMultiplier: number;
  diagnosisWeightOverrides: Record<string, number>;
  supplyChainPressure: number;
  staffAvailabilityModifier: number;
  activeDisasterType?: string;
}

export interface HospitalSentinelOutput {
  tick: number;
  hospitalId: string;
  city: string;
  occupancyRate: number;
  icuOccupancyRate: number;
  mortalityPressure: number;
  diseasePrevalence: Record<string, number>;
  supplyStress: number;
  staffStress: number;
  admissionSurge: boolean;
}

/**
 * Semantic state for DR World reconstruction.
 * Extracted via snapshot(), used to rebuild a fresh World instance.
 */
export interface DeersRockWorldSnapshot {
  clockTick: number;
  hospitalTimeMs: number;
  rngSeed: number;
  events: Array<{ id: string; type: string; scheduledTick: number; data: Record<string, unknown> }>;
  eventCounter: number;
  hospitalState: HospitalState;
  // Adapter-level state for metric reading and full reconstruction
  sentinelOutput: HospitalSentinelOutput | null;
  lastTickState: HospitalState;
  circuitBreakerTripped: boolean;
  config: HospitalSentinelConfig;
  /**
   * Deers Rock's per-world ID/content counters (World.counters, Deers Rock 744f803 and later).
   * Absent on Deers Rock builds that keep the counters in module-level globals.
   */
  counters?: Record<string, unknown>;
}

/**
 * Interface for objects that support semantic snapshot/reconstruct.
 * deepClone checks for this and uses it instead of reference-sharing.
 */
export interface Snapshotable<T> {
  __snapshot(): unknown;
  __reconstruct(snapshot: unknown): T;
}

export interface DeersRockSectorState extends SectorState, Snapshotable<DeersRockSectorState> {
  _sectorId: "deers-rock";
  config: HospitalSentinelConfig;
  world: World;
  lastTickState: HospitalState;
  sentinelOutput: HospitalSentinelOutput | null;
  circuitBreakerTripped: boolean;
}

export const ADAPTER_INVARIANTS = {
  TRANSLATES_ONLY: "Adapter translates world events to hospital parameters. Never invents domain behavior.",
  DR_ISOLATION: "Deers Rock never sees Kronos concepts: GDP, wars, global temperature, or other hospitals.",
  LOCAL_SIGNAL_ONLY: "Sentinel output is local observation. Never extrapolated to national or regional level.",
  NO_PATIENT_DATA: "World Engine never sees patient-level data (vitals, bed assignments, identities). Only aggregated pressure signals.",
  INDEPENDENT_SEED: "Each sentinel derives its own RNG seed from world seed + hospitalId. No shared RNG state between instances.",
} as const;

export function getHospitalSeed(worldSeed: number, hospitalId: number): number {
  return (worldSeed ^ (hospitalId * 2654435761)) >>> 0;
}

export function createSentinels(sentinels: HospitalSentinelConfig[], worldSeed: number): Sector[] {
  return sentinels
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((config) => deersRockAdapter(config, worldSeed));
}

function extractOccupancy(state: HospitalState) {
  let occupied = 0;
  let icuOccupied = 0;
  const capacities = Object.values(state.wardCapacity as Record<string, number>);
  const totalCapacity = capacities.reduce((s, c) => s + c, 0);
  let icuCapacity = 0;

  for (const bed of state.beds.values()) {
    if (bed.patientId) {
      occupied++;
      if (bed.ward === "ICU" || bed.ward === "PICU" || bed.ward === "NICU") {
        icuOccupied++;
      }
    }
  }

  icuCapacity = (state.wardCapacity["ICU"] ?? 0) + (state.wardCapacity["PICU"] ?? 0) + (state.wardCapacity["NICU"] ?? 0);

  return { total: occupied, capacity: totalCapacity, icu: icuOccupied, icuCapacity };
}

function extractDiseasePrevalence(state: HospitalState): Record<string, number> {
  const icdCounts: Record<string, number> = {};
  for (const enc of state.encounters.values()) {
    const code = (enc as unknown as Record<string, unknown>).primaryDiagnosis as string || "UNKNOWN";
    icdCounts[code] = (icdCounts[code] ?? 0) + 1;
  }
  const sorted = Object.entries(icdCounts).sort(([, a], [, b]) => b - a).slice(0, 5);
  return Object.fromEntries(sorted);
}

function extractSentinelOutput(world: World, config: HospitalSentinelConfig, worldTick: number): HospitalSentinelOutput {
  const state = world.state;
  const occ = extractOccupancy(state);
  const mortalityCount = (state as unknown as Record<string, unknown>).morgue instanceof Array ? (state.morgue as unknown[]).length : 0;
  const diseasePrev = extractDiseasePrevalence(state);
  // Phase E: replace hardcoded 0.3 with actual DR-derived supply stress
  const supplyStress = computeSupplyStress(state);

  const activeEncounters = state.encounters.size;
  const staffStress = Math.min(1, activeEncounters / (Object.keys(state.wardCapacity).length * 3));

  return {
    tick: worldTick,
    hospitalId: config.id,
    city: config.city,
    occupancyRate: occ.capacity > 0 ? occ.total / occ.capacity : 0,
    icuOccupancyRate: occ.icuCapacity > 0 ? occ.icu / occ.icuCapacity : 0,
    mortalityPressure: mortalityCount,
    diseasePrevalence: diseasePrev,
    supplyStress,
    staffStress,
    admissionSurge: occ.total > occ.capacity * 0.9,
  };
}

/**
 * Ceiling for the combined admission multiplier. Each active war adds 0.2 and extreme weather 0.3, so with
 * several wars running at once the sum would otherwise grow without bound (the experiments see up to 7 wars
 * at once over 60 ticks). 1.6 is a modelling choice made on 2026-12-12, not a figure taken from data.
 */
export const MAX_ADMISSION_MULTIPLIER = 1.6;

export function buildMacroPacket(
  events: { type: string; data: Record<string, unknown> }[],
  worldTick: number,
): MacroConditionPacket {
  let admissionMultiplier = 1.0;
  const diagnosisWeightOverrides: Record<string, number> = {};
  let supplyChainPressure = 0;
  let staffAvailabilityModifier = 1.0;
  let activeDisasterType: string | undefined;
  // A war is "active" in a tick when the tick carries its start event or a casualties event. The geopolitics
  // sector publishes a casualties event for every active war every tick, including wars that were already
  // running when the run began (those never publish a start event), so the war effect lasts as long as the
  // war without the adapter keeping any state of its own. Each distinct war counts once.
  const activeWars = new Set<string>();
  const applyWarEffect = (evt: { type: string; data: Record<string, unknown> }): void => {
    const warKey = String(evt.data?.warId ?? evt.type);
    if (activeWars.has(warKey)) return;
    activeWars.add(warKey);
    admissionMultiplier += 0.2;
    staffAvailabilityModifier = Math.min(staffAvailabilityModifier, 0.85);
    supplyChainPressure = Math.max(supplyChainPressure, 0.5);
    diagnosisWeightOverrides["S00-T88"] = 1.5;
  };

  for (const evt of events) {
    switch (evt.type) {
      case CLIMATE_EVENTS.EXTREME_WEATHER:
        admissionMultiplier += 0.3;
        supplyChainPressure = Math.max(supplyChainPressure, 0.4);
        activeDisasterType = "natural-disaster";
        diagnosisWeightOverrides["J00-J99"] = 1.3;
        break;
      case GEOPOLITICS_EVENTS.WAR_START:
        applyWarEffect(evt);
        break;
      case GEOPOLITICS_EVENTS.WAR_CASUALTIES:
        applyWarEffect(evt);
        supplyChainPressure = Math.min(1, supplyChainPressure + 0.1);
        break;
      case CLIMATE_EVENTS.TEMP_SHIFT:
        diagnosisWeightOverrides["I00-I99"] = 1.15;
        break;
    }
  }

  return {
    tick: worldTick,
    admissionMultiplier: Math.min(admissionMultiplier, MAX_ADMISSION_MULTIPLIER),
    diagnosisWeightOverrides,
    supplyChainPressure: Math.min(1, supplyChainPressure),
    staffAvailabilityModifier,
    activeDisasterType,
  };
}

/** The scenario Deers Rock starts for a "natural-disaster" macro value (its scenario.ts): always this type at this fixed severity. */
const MACRO_SCENARIO = { type: "earthquake", severity: 0.6 } as const;

/**
 * Extreme weather acts for one world tick. Clearing the macro disaster value does not end the scenario it
 * started, which would otherwise run on for a fixed 120 hospital ticks (12 world ticks at 10 ticks per
 * day). Ends that scenario the way Deers Rock resolves one. Scenarios Deers Rock started by itself draw a
 * random severity, so they do not match and are left alone.
 *
 * This is the one place where the adapter edits hospital state directly instead of scheduling an event:
 * Deers Rock has no event that ends a scenario.
 */
function endMacroScenario(state: World["state"]): World["state"] {
  const scenario = state._scenario;
  const active = scenario?.active;
  if (!active || active.type !== MACRO_SCENARIO.type || active.severity !== MACRO_SCENARIO.severity) return state;
  return {
    ...state,
    _scenario: { active: null, history: [...scenario.history, { ...active, phase: "resolved" }], cooldownTicks: 0 },
  };
}

export function deersRockAdapter(config: HospitalSentinelConfig, worldSeed: number): Sector {
  const healthEvents = ["health.pressure", "health.mortality", "health.disease-burden", "health.supply-crisis", "health.surge", "health.down"];

  const handlers: TickHandler[] = [];

  // Moved to outer scope so tick() can access them for snapshot closure fix.
  // Previously these were inside init(), making them inaccessible from tick().
  function heldCounters(w: World): Record<string, unknown> | undefined {
    return (w as unknown as { counters?: Record<string, unknown> }).counters;
  }

  function makeSnapshot(self: DeersRockSectorState): DeersRockWorldSnapshot {
    const w = self.world;
    const events = (w.queue as any).events as Array<{ id: string; type: string; scheduledTick: number; data: Record<string, unknown> }>;
    const counter = (w.queue as any).counter as number;
    // EXP-001E: deep-clone mutable state so the canonical snapshot is immutable and
    // immune to later in-place mutation of the live world (e.g. CSSD trays mutated
    // by cssdHandler). Without this, a parent run contaminates a previously captured
    // rewind point, and branches reconstructed from it diverge from a fresh branch.
    return {
      clockTick: w.clock.tick,
      hospitalTimeMs: w.clock.hospitalTimeMs,
      rngSeed: w.clock.rngSeed,
      events: deepClone(events),
      eventCounter: counter,
      hospitalState: deepClone(w.state),
      sentinelOutput: deepClone(self.sentinelOutput),
      lastTickState: deepClone(self.lastTickState),
      circuitBreakerTripped: self.circuitBreakerTripped,
      config: self.config,
      // Without this a rewound world restarts its ID counters at 0 and mints IDs that collide with
      // records already in the restored state, so it no longer matches an uninterrupted run.
      ...(heldCounters(w) ? { counters: deepClone(heldCounters(w)) } : {}),
    };
  }

  function doReconstruct(self: DeersRockSectorState, snapshot: DeersRockWorldSnapshot): DeersRockSectorState {
    const clock = createClock(60, snapshot.rngSeed);
    let restoredClock = clock;
    for (let i = 0; i < snapshot.clockTick; i++) {
      restoredClock = { ...restoredClock, tick: i + 1, hospitalTimeMs: (i + 1) * restoredClock.tickIntervalMs * restoredClock.speedMultiplier };
    }

    const queue = new EventQueue();
    for (const evt of deepClone(snapshot.events)) {
      (queue as any).events.push(evt);
    }
    (queue as any).counter = snapshot.eventCounter;

    // EXP-001E: clone the canonical state so this branch never aliases (and thus
    // mutates) the rewind point's stored snapshot across multiple branch forks.
    const hospitalState = deepClone(snapshot.hospitalState);

    const world: World = {
      clock: restoredClock,
      state: hospitalState,
      queue,
      handlers: self.world.handlers,
      journalPath: self.world.journalPath,
      // Optional on the Deers Rock side. Older builds have no such field: they count in module-level
      // globals, so on those builds two continuations of one rewind point still get different IDs.
      ...(snapshot.counters ? { counters: deepClone(snapshot.counters) } : {}),
    } as World;

    const reconstructed: DeersRockSectorState = {
      _sectorId: "deers-rock",
      config: snapshot.config,
      world,
      // The hospital state at the end of the last tick. In an uninterrupted run it is the same object as
      // the live hospital state, so it must be here too. The snapshot's own object would let a branch
      // mutate the rewind point.
      lastTickState: hospitalState,
      sentinelOutput: deepClone(snapshot.sentinelOutput),
      circuitBreakerTripped: snapshot.circuitBreakerTripped,
      __snapshot() { return makeSnapshot(reconstructed); },
      __reconstruct(snap) { return doReconstruct(reconstructed, snap as DeersRockWorldSnapshot); },
    };
    return reconstructed;
  }

  return {
    id: `deers-rock-${config.id}`,
    name: `Deers Rock Sentinel (${config.city})`,
    cadence: 1,
    events: healthEvents,

    init(_seed: number, _config: Record<string, unknown>): DeersRockSectorState {
      let hash = 0;
      for (let i = 0; i < config.id.length; i++) {
        hash = ((hash << 5) - hash) + config.id.charCodeAt(i);
        hash |= 0;
      }
      const hospitalSeed = getHospitalSeed(worldSeed, Math.abs(hash) || 1);
      const drWorld = createWorld(config.patients, undefined, hospitalSeed);

      const initialState: DeersRockSectorState = {
        _sectorId: "deers-rock",
        config,
        world: drWorld,
        lastTickState: drWorld.state,
        sentinelOutput: null,
        circuitBreakerTripped: false,
        __snapshot() { return makeSnapshot(initialState); },
        __reconstruct(snap) { return doReconstruct(initialState, snap as DeersRockWorldSnapshot); },
      };

      return initialState;
    },

    tick(state: SectorState, ctx: WorldContext): DeersRockSectorState {
      const s = state as DeersRockSectorState;
      let world = s.world;
      const pendingEvents = ctx.eventBus.pending();
      const macroPacket = buildMacroPacket(pendingEvents, ctx.tick);

      const ticksPerDay = s.config.ticksPerDay ?? TICKS_PER_WORLD_TICK;
      let circuitTripped = s.circuitBreakerTripped;

      // Deers Rock keeps each macro value until an event overwrites it, and the packet is rebuilt every
      // world tick. Sending only non-baseline values would leave the last shock in place for the rest of
      // the run, so a value the hospital still holds is also sent when the packet has returned to baseline.
      const held = world.state as unknown as Record<string, unknown>;
      const heldAdmission = (held._admissionMultiplier as number | undefined) ?? 1.0;
      const heldStaff = (held._staffAvailabilityModifier as number | undefined) ?? 1.0;
      const heldSupply = (held._supplyChainPressure as number | undefined) ?? 0;
      const heldDisaster = held._activeMacroDisaster as string | undefined;

      if (heldDisaster !== undefined && !macroPacket.activeDisasterType) {
        world = { ...world, state: endMacroScenario(world.state) };
      }
      // Where to resume when a step throws. It still holds last tick's macro values, and this tick's macro
      // events have already left the queue, so the packet is sent again after a rollback. Only the hospital
      // state goes back: other events already taken off the queue stay lost, and the clock keeps its place.
      const fallbackState = world.state;
      let sendPacket = true;

      for (let i = 0; i < ticksPerDay; i++) {
        if (sendPacket && (macroPacket.admissionMultiplier !== 1.0 || heldAdmission !== 1.0)) {
          world.queue.schedule("admission_surge", 0, { multiplier: macroPacket.admissionMultiplier });
        }
        if (sendPacket && (macroPacket.staffAvailabilityModifier < 1.0 || heldStaff !== 1.0)) {
          world.queue.schedule("staff_shortage", 0, { modifier: macroPacket.staffAvailabilityModifier });
        }
        if (sendPacket && (macroPacket.supplyChainPressure > 0 || heldSupply > 0)) {
          world.queue.schedule("supply_chain_pressure", 0, { pressure: macroPacket.supplyChainPressure });
        }
        if (sendPacket && (macroPacket.activeDisasterType || heldDisaster !== undefined)) {
          // undefined clears the held disaster; an empty string would be read by Deers Rock as a set value
          world.queue.schedule("active_disaster", 0, { disasterType: macroPacket.activeDisasterType });
        }
        sendPacket = false;
        try {
          world = step(world);
          circuitTripped = false;
        } catch (err) {
          circuitTripped = true;
          ctx.eventBus.publish({
            type: "health.down",
            source: s.config.id,
            data: { hospitalId: s.config.id, city: s.config.city, error: String(err), tick: ctx.tick },
            tick: ctx.tick,
          });
          world = { ...world, state: fallbackState };
          sendPacket = true;
        }
      }

      const sentinelOutput = extractSentinelOutput(world, s.config, ctx.tick);

      if (sentinelOutput.occupancyRate > 0.85) {
        ctx.eventBus.publish({
          type: "health.pressure",
          source: s.config.id,
          data: { hospitalId: s.config.id, city: s.config.city, occupancyRate: sentinelOutput.occupancyRate },
          tick: ctx.tick,
        });
      }

      if (sentinelOutput.mortalityPressure > 0) {
        ctx.eventBus.publish({
          type: "health.mortality",
          source: s.config.id,
          data: { hospitalId: s.config.id, city: s.config.city, deaths: sentinelOutput.mortalityPressure },
          tick: ctx.tick,
        });
      }

      if (sentinelOutput.supplyStress > 0.7) {
        ctx.eventBus.publish({
          type: "health.supply-crisis",
          source: s.config.id,
          data: { hospitalId: s.config.id, city: s.config.city, supplyStress: sentinelOutput.supplyStress },
          tick: ctx.tick,
        });
      }

      if (sentinelOutput.admissionSurge) {
        ctx.eventBus.publish({
          type: "health.surge",
          source: s.config.id,
          data: { hospitalId: s.config.id, city: s.config.city, occupancyRate: sentinelOutput.occupancyRate },
          tick: ctx.tick,
        });
      }

      // Fix: reassign __snapshot/__reconstruct so closures capture THIS tick's state,
      // not the stale `s` reference from the spread. The ...s spread copies the old
      // __snapshot closure which reads self.sentinelOutput from tick 0 (null).
      const newState: DeersRockSectorState = {
        ...s,
        world,
        lastTickState: world.state,
        sentinelOutput,
        circuitBreakerTripped: circuitTripped,
      };
      newState.__snapshot = function () { return makeSnapshot(newState); };
      newState.__reconstruct = function (snap) { return doReconstruct(newState, snap as DeersRockWorldSnapshot); };
      return newState;
    },

    handlers,
  };
}
