import type { RNG } from "../sectors/types.js";

export interface RNGState {
  seed: number;
  callCount: number;
  /** Absent = shared: all sectors take their numbers in turn from one generator, so one extra draw shifts all later ones. */
  mode?: "keyed";
  /**
   * Keyed mode only: a whole number (32 bit) that is part of every key. Set it on a restored state to get
   * another future from the same rewind point. Absent = the numbers of the seed itself.
   */
  future?: number;
}

function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRNG(seed: number): RNG & { save(): RNGState } {
  let callCount = 0;
  let gen = mulberry32(seed);

  return {
    next(): number {
      callCount++;
      return gen();
    },
    save(): RNGState {
      return { seed, callCount };
    },
  };
}

/** The shared generator only. For a state of either mode use `openRandomNumbers`. */
export function restoreRNG(state: RNGState): RNG & { save(): RNGState } {
  if (state.mode !== undefined || state.future !== undefined) {
    throw new Error("restoreRNG reads shared states only; use openRandomNumbers for a state with a mode or a future");
  }
  let callCount = state.callCount;
  let gen = mulberry32(state.seed);

  for (let i = 0; i < callCount; i++) {
    gen();
  }

  return {
    next(): number {
      callCount++;
      return gen();
    },
    save(): RNGState {
      return { seed: state.seed, callCount };
    },
  };
}

// MurmurHash3 (32 bit) over whole numbers.
function mix(hash: number, value: number): number {
  let k = Math.imul(value, 0xcc9e2d51);
  k = (k << 15) | (k >>> 17);
  let h = hash ^ Math.imul(k, 0x1b873593);
  h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
}

function finish(hash: number, count: number): number {
  let h = hash ^ (count * 4);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function hashText(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = mix(h, text.charCodeAt(i));
  return finish(h, text.length);
}

function createKeyedRNG(state: RNGState, sector: string, tick: number): RNG {
  const { seed, future } = state;
  const start = mix(mix(mix(0, seed), hashText(sector)), tick);
  const used = new Set<string>();
  let unlabelled = 0;

  function keyed(entity: string, purpose: string): number {
    const key = JSON.stringify([entity, purpose]);
    if (used.has(key)) {
      throw new Error(`Random number drawn twice with one key: sector "${sector}", tick ${tick}, entity "${entity}", purpose "${purpose}"`);
    }
    used.add(key);
    const h = mix(mix(start, hashText(entity)), hashText(purpose));
    return (future === undefined ? finish(h, 5) : finish(mix(h, future), 6)) / 4294967296;
  }

  return { keyed, next: () => keyed("unlabelled", String(unlabelled++)) };
}

/** The random numbers of one world tick, for a state of either mode. */
export function openRandomNumbers(state: RNGState): { forSector(sector: string, tick: number): RNG; save(): RNGState } {
  if (state.mode === undefined && state.future === undefined) {
    const shared = restoreRNG(state);
    return { forSector: () => shared, save: () => shared.save() };
  }
  if (state.mode !== "keyed") throw new Error(`Unknown random number state: mode ${state.mode}, future ${state.future}`);
  if (state.future !== undefined && (state.future | 0) !== state.future) {
    throw new Error(`future must be a whole number of 32 bits, got ${state.future}`);
  }
  return { forSector: (sector, tick) => createKeyedRNG(state, sector, tick), save: () => ({ ...state }) };
}
