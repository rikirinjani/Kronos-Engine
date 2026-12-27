import { describe, it, expect } from "vitest";
import { createRNG, openRandomNumbers, restoreRNG } from "./rng.js";
import type { RNGState } from "./rng.js";
import { draw } from "../sectors/draw.js";

const KEYED: RNGState = { seed: 42, callCount: 6, mode: "keyed" };

function number(state: RNGState, sector: string, tick: number, entity: string, purpose: string): number {
  return draw(openRandomNumbers(state).forSector(sector, tick), entity, purpose);
}

const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Correlation in standard errors: about -3 to 3 when the two lists have no link. */
function correlation(x: number[], y: number[]): number {
  const mx = mean(x), my = mean(y);
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < x.length; i++) {
    xy += (x[i]! - mx) * (y[i]! - my);
    xx += (x[i]! - mx) ** 2;
    yy += (y[i]! - my) ** 2;
  }
  return (xy / Math.sqrt(xx * yy)) * Math.sqrt(x.length);
}

describe("keyed random numbers", () => {
  it("depend on each part of the key and on nothing else", () => {
    const base = number(KEYED, "economy", 3, "USA", "growth");
    expect(number({ ...KEYED, callCount: 99 }, "economy", 3, "USA", "growth")).toBe(base);
    const others = [
      number({ ...KEYED, seed: 43 }, "economy", 3, "USA", "growth"),
      number(KEYED, "energy", 3, "USA", "growth"),
      number(KEYED, "economy", 4, "USA", "growth"),
      number(KEYED, "economy", 3, "CHN", "growth"),
      number(KEYED, "economy", 3, "USA", "trade"),
      number({ ...KEYED, future: 0 }, "economy", 3, "USA", "growth"),
      number({ ...KEYED, future: 1 }, "economy", 3, "USA", "growth"),
    ];
    expect(new Set([base, ...others]).size).toBe(others.length + 1);
  });

  it("do not depend on the order or the number of other draws", () => {
    const rng = openRandomNumbers(KEYED).forSector("economy", 3);
    rng.next();
    draw(rng, "CHN", "growth");
    expect(draw(rng, "USA", "growth")).toBe(number(KEYED, "economy", 3, "USA", "growth"));
  });

  it("throw when one key is used twice in a tick, and name the key", () => {
    const rng = openRandomNumbers(KEYED).forSector("economy", 3);
    draw(rng, "USA", "growth");
    draw(rng, "USA", "trade");
    expect(() => draw(rng, "USA", "growth")).toThrow(/"economy", tick 3, entity "USA", purpose "growth"/);
  });

  it("give unlabelled draws of one sector and tick different numbers, the same in every run", () => {
    const take = () => {
      const rng = openRandomNumbers(KEYED).forSector("custom", 1);
      return range(0, 100).map(() => rng.next());
    };
    expect(new Set(take()).size).toBe(100);
    expect(take()).toEqual(take());
  });

  it("refuse a mode or a future they do not know", () => {
    expect(() => openRandomNumbers({ ...KEYED, mode: "other" as "keyed" })).toThrow(/mode other/);
    expect(() => openRandomNumbers({ seed: 42, callCount: 0, future: 1 })).toThrow(/future 1/);
    expect(() => openRandomNumbers({ ...KEYED, future: 0.5 })).toThrow(/whole number/);
    expect(() => restoreRNG(KEYED)).toThrow(/openRandomNumbers/);
  });

  it("a state without a mode is the shared generator, continued", () => {
    const old = createRNG(42);
    for (let i = 0; i < 6; i++) old.next();
    const random = openRandomNumbers({ seed: 42, callCount: 6 });
    expect(draw(random.forSector("economy", 3), "USA", "growth")).toBe(old.next());
    expect(random.forSector("energy", 3).next()).toBe(old.next());
    expect(random.save()).toEqual({ seed: 42, callCount: 8 });
    expect(Object.keys(random.save())).toEqual(["seed", "callCount"]);
  });
});

// Fixed seeds: the results never change. Limits are 4 standard errors.
describe("quality of keyed random numbers", () => {
  const SEEDS = range(42, 60);
  const TICKS = range(1, 30);
  const NATIONS = ["USA", "DEU", "GBR", "FRA", "RUS", "JPN", "CHN", "ITA", "POL"];
  // [seed][tick][nation]
  const table = SEEDS.map((seed) => TICKS.map((tick) => NATIONS.map((id) => number({ ...KEYED, seed }, "economy", tick, id, "growth"))));

  it("are uniform", () => {
    const all = table.flat(2);
    const n = all.length;
    expect(Math.abs(mean(all) - 0.5) / Math.sqrt(1 / 12 / n)).toBeLessThan(4);
    const cells = new Array<number>(64).fill(0);
    for (const v of all) cells[Math.floor(v * 64)]!++;
    const chiSquare = cells.reduce((sum, c) => sum + (c - n / 64) ** 2 / (n / 64), 0);
    expect(Math.abs(chiSquare - 63) / Math.sqrt(2 * 63)).toBeLessThan(4);
  });

  it.each([
    ["seeds", 1, 0, 0],
    ["years", 0, 1, 0],
    ["nations", 0, 0, 1],
  ])("show no link between neighbouring %s", (_name, ds, dt, dn) => {
    const x: number[] = [], y: number[] = [];
    for (let s = 0; s + ds < SEEDS.length; s++)
      for (let t = 0; t + dt < TICKS.length; t++)
        for (let n = 0; n + dn < NATIONS.length; n++) {
          x.push(table[s]![t]![n]!);
          y.push(table[s + ds]![t + dt]![n + dn]!);
        }
    expect(Math.abs(correlation(x, y))).toBeLessThan(4);
  });

  it.each([
    ["climate", "global", "storm", "storm-severity"],
    ["climate", "global", "storm", "storm-type"],
    ["technology", "USA", "innovation", "innovation-name"],
    ["geopolitics", "USA", "war-start", "war-target"],
    ["geopolitics", "war:W-1939-01", "casualties", "war-end"],
  ])("show no link in %s between %s %s and %s", (sector, entity, first, second) => {
    const pairs = range(42, 600).flatMap((seed) => TICKS.map((tick) => [number({ ...KEYED, seed }, sector, tick, entity, first), number({ ...KEYED, seed }, sector, tick, entity, second)] as const));
    expect(Math.abs(correlation(pairs.map((p) => p[0]), pairs.map((p) => p[1])))).toBeLessThan(4);
    // The second number is mostly used only when the first one is small, so look at those pairs alone too.
    const used = pairs.filter((p) => p[0] < 0.05).map((p) => p[1]);
    expect(Math.abs(mean(used) - 0.5) / Math.sqrt(1 / 12 / used.length)).toBeLessThan(4);
  });
});
