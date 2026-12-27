import type { RNG } from "./types.js";

/**
 * One random number in [0, 1) for this entity and purpose. In a world with keyed numbers it depends only
 * on world seed, sector, tick, entity and purpose, never on how many numbers were drawn before it. Other
 * generators (shared mode, or the bare `{ next() }` of a sector test) ignore the labels and give their next number.
 *
 * Entity is a nation id, a pair "USA>CHN", "war:<id>", or "global". Purpose is a short name per call site.
 */
export function draw(rng: RNG, entity: string, purpose: string): number {
  return rng.keyed ? rng.keyed(entity, purpose) : rng.next();
}
