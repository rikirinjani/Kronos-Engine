import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MIN_DIFFERING_SEEDS, analyzePerSector, oneSampleTest, type PerSectorReport, type PrimaryDefinition } from "./per-sector-stats.js";
import { computeSummary } from "./stats.js";
import { PRIMARY_OUTCOMES, matchesSector } from "./experiments/wwii-no-war.js";
import type { ExperimentRun, MetricDelta } from "./types.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

type Deltas = Record<string, Array<[path: string, delta: number]>>;

const metric = (path: string, delta: number): MetricDelta => ({
  name: path, path, parentValue: 100, branchValue: 100 + delta, absoluteDelta: delta, relativeDelta: delta,
});

function makeRun(seed: number, deltas: Deltas): ExperimentRun {
  const perSector = Object.fromEntries(
    Object.entries(deltas).map(([sectorId, list]) => [sectorId, { sectorId, metrics: list.map(([p, d]) => metric(p, d)), eventCounts: [], summary: "" }]),
  );
  return {
    runId: `run-${seed}`, seed, rewindTick: 0, totalTicks: 10, createdAt: "",
    intervention: { type: "test", label: "", description: "", params: {} },
    diff: { branchId: "", parentUniverseId: "", rewindTick: 0, currentTick: 10, totalTicksElapsed: 10, capturedAt: "", perSector },
  };
}

/** One run per entry, seeds 1, 2, 3, ... */
const makeRuns = (...entries: Deltas[]): ExperimentRun[] => entries.map((d, i) => makeRun(i + 1, d));

const gdpIsPrimary: PrimaryDefinition = {
  outcomes: [{ id: "gdp", label: "GDP", sectors: ["economy", "geopolitics"], paths: ["A.gdp"] }],
  matchesSector,
};
const noPrimary: PrimaryDefinition = { outcomes: [], matchesSector };

const row = (r: PerSectorReport, sector: string, path: string) => {
  const found = r.metrics.find((m) => m.sector === sector && m.path === path);
  if (!found) throw new Error(`no row for ${sector} ${path}`);
  return found;
};

describe("analyzePerSector", () => {
  it("keeps opposite GDP changes of two sectors apart, where pooling cancels them", () => {
    const runs = makeRuns(
      { economy: [["A.gdp", 9]], geopolitics: [["A.gdp", -9]] },
      { economy: [["A.gdp", 10]], geopolitics: [["A.gdp", -10]] },
      { economy: [["A.gdp", 11]], geopolitics: [["A.gdp", -11]] },
    );
    const report = analyzePerSector(runs, gdpIsPrimary);
    // Mean 10, sd 1, n 3, so t = 10 * sqrt(3).
    expect(row(report, "economy", "A.gdp").withZeros).toMatchObject({ n: 3, mean: 10, stdDev: 1 });
    expect(row(report, "economy", "A.gdp").withZeros.t).toBeCloseTo(17.320508, 6);
    expect(row(report, "geopolitics", "A.gdp").withZeros.t).toBeCloseTo(-17.320508, 6);
    expect(report.comparison).toHaveLength(1);
    expect(report.comparison[0]!.pooled).toMatchObject({ n: 6, mean: 0, p: 1 });
    expect(report.survivors.pooled.primary.uncorrected).toBe(0);
    expect(report.survivors.perSectorWithZeros.primary).toEqual({ series: 2, tested: 2, uncorrected: 2, fdr: 2, bonferroni: 2 });
  });

  it("counts a war list stored in two sectors once, and names the other key", () => {
    const wars = [1, 2, 1, 2];
    const report = analyzePerSector(
      makeRuns(...wars.map((v): Deltas => ({ economy: [["A.wars.length", v]], geopolitics: [["A.wars.length", v]] }))),
      noPrimary,
    );
    expect(row(report, "economy", "A.wars.length").sameAs).toBeNull();
    expect(row(report, "geopolitics", "A.wars.length").sameAs).toEqual({ sector: "economy", path: "A.wars.length" });
    expect(report.keys.identicalToAnotherKey).toBe(1);
    expect(report.comparison[0]!.pooled.n).toBe(8);
    expect(row(report, "economy", "A.wars.length").withZeros.n).toBe(4);
    expect(report.survivors.perSectorWithZeros.exploratoryUnfiltered.series).toBe(1);
  });

  it("tests a series through its primary key when an exploratory key is identical", () => {
    const report = analyzePerSector(
      makeRuns(...[1, 2, 3].map((v): Deltas => ({ climate: [["copy", v]], economy: [["A.gdp", v]], geopolitics: [] }))),
      gdpIsPrimary,
    );
    expect(row(report, "economy", "A.gdp").sameAs).toBeNull();
    expect(row(report, "climate", "copy").sameAs).toEqual({ sector: "economy", path: "A.gdp" });
    expect(report.survivors.perSectorWithZeros.exploratoryUnfiltered.series).toBe(0);
  });

  it("does not call series identical when only the differing values agree", () => {
    const report = analyzePerSector(makeRuns({ economy: [["x", 5]] }, { economy: [["y", 5]] }), noPrimary);
    expect(report.metrics.map((m) => m.sameAs)).toEqual([null, null]);
  });

  it("counts a missing seed as 0", () => {
    const report = analyzePerSector(
      makeRuns({ economy: [["x", 1]] }, { economy: [] }, { economy: [["x", 2]] }, { economy: [] }, { economy: [["x", 3]] }),
      noPrimary,
    );
    const x = row(report, "economy", "x");
    expect(x.values).toEqual([1, 0, 2, 0, 3]);
    expect(x).toMatchObject({ differingSeeds: 3, positiveSeeds: 3, negativeSeeds: 0 });
    expect(x.withZeros).toMatchObject({ n: 5, mean: 1.2 });
    expect(x.differingOnly).toMatchObject({ n: 3, mean: 2 });
    // Worked out by hand and in Python, not with this code: variance 17/10, t = 1.2 / sqrt(1.7 / 5), and
    // p for df 4 from the closed form of the t distribution and from numerical integration (both agree).
    expect(x.withZeros.t).toBeCloseTo(2.0579830217101063, 12);
    expect(x.withZeros.p).toBeCloseTo(0.1087009513249237, 7);
  });

  it("reports a primary outcome without any difference as 0 and untested", () => {
    const report = analyzePerSector(makeRuns({ economy: [], geopolitics: [] }, { economy: [], geopolitics: [] }), gdpIsPrimary);
    expect(report.metrics).toHaveLength(2);
    expect(report.metrics.map((m) => m.sameAs)).toEqual([null, null]);
    expect(row(report, "economy", "A.gdp")).toMatchObject({ differingSeeds: 0, values: [0, 0], withZeros: { n: 2, mean: 0, t: null, p: null } });
    expect(report.keys.primaryWithoutDifference).toBe(2);
    expect(report.survivors.perSectorWithZeros.primary).toEqual({ series: 2, tested: 0, uncorrected: 0, fdr: 0, bonferroni: 0 });
  });

  it(`leaves exploratory keys below ${MIN_DIFFERING_SEEDS} differing seeds out of the filtered family only`, () => {
    const entries = Array.from({ length: 8 }, (_, i): Deltas => ({
      economy: [...(i < 6 ? [["six", i + 1] as [string, number]] : []), ...(i < 5 ? [["five", i + 1] as [string, number]] : [])],
    }));
    const report = analyzePerSector(makeRuns(...entries), noPrimary);
    expect(report.survivors.perSectorWithZeros.exploratory.series).toBe(1);
    expect(report.survivors.perSectorWithZeros.exploratoryUnfiltered.series).toBe(2);
    expect(row(report, "economy", "five").withZeros.p).not.toBeNull();
    expect(row(report, "economy", "five").withZeros.pBonferroni).toBeNull();
    const six = row(report, "economy", "six").withZeros;
    expect(six.pBonferroni).toBe(six.p);
  });

  it("refuses input that would give a wrong sample", () => {
    const ok: Deltas = { economy: [["x", 1]] };
    expect(() => analyzePerSector([], noPrimary)).toThrow("no runs");
    expect(() => analyzePerSector([makeRun(1, ok), makeRun(1, ok)], noPrimary)).toThrow("duplicate seed 1");
    expect(() => analyzePerSector(makeRuns({ economy: [["x", 1], ["x", 2]] }), noPrimary)).toThrow("duplicate path");
    for (const bad of [NaN, Infinity, null as unknown as number]) {
      expect(() => analyzePerSector(makeRuns({ economy: [["x", bad]] }), noPrimary)).toThrow("not finite");
    }
    expect(() => analyzePerSector(makeRuns(ok, { economy: [], climate: [] }), noPrimary)).toThrow("expected economy");
  });
});

describe("oneSampleTest", () => {
  it("gives no p-value for one value, for a constant series and for a meaningless effect size", () => {
    for (const values of [[3], [2, 2, 2], [1, 1 + 1e-9, 1]]) expect(oneSampleTest(values).p).toBeNull();
  });
});

describe("saved P-003 runs", () => {
  /** p003-calibrated.test.ts rewrites this file while the suite runs, so a read can meet half a file. */
  async function readRuns(): Promise<ExperimentRun[]> {
    for (let attempt = 0; ; attempt++) {
      try {
        return JSON.parse(readFileSync(join(ROOT, "experiment-results/wwii-counterfactual/p003-calibrated-runs.json"), "utf8")) as ExperimentRun[];
      } catch (error) {
        if (attempt >= 100) throw error;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
  }

  function expectClose(actual: unknown, expected: unknown, where: string): void {
    if (typeof expected === "number" && typeof actual === "number") {
      const limit = 1e-9 * Math.max(Math.abs(actual), Math.abs(expected));
      if (!(Math.abs(actual - expected) <= limit)) throw new Error(`${where}: ${actual} is not ${expected}`);
    } else if (expected !== null && typeof expected === "object" && actual !== null && typeof actual === "object") {
      expect(Object.keys(actual), where).toEqual(Object.keys(expected));
      for (const [k, v] of Object.entries(expected)) expectClose((actual as Record<string, unknown>)[k], v, `${where}.${k}`);
    } else if (actual !== expected) {
      throw new Error(`${where}: ${String(actual)} is not ${String(expected)}`);
    }
  }

  it("give the committed per-sector result, and the pooled variant equals computeSummary", async () => {
    const runs = await readRuns();
    const { seeds, ...fresh } = analyzePerSector(runs, { outcomes: PRIMARY_OUTCOMES, matchesSector });
    const saved = JSON.parse(readFileSync(join(ROOT, "experiment-results/per-sector/p003.json"), "utf8")) as Record<string, unknown> & { manifest: { seeds: number[] } };
    const { experiment, manifest, ...report } = saved;
    expect(experiment).toBe("P-003");
    expect(seeds).toEqual(manifest.seeds);
    expectClose(JSON.parse(JSON.stringify(fresh)), report, "p003");

    const old = computeSummary(runs, runs[0]!.intervention);
    expect(fresh.survivors.pooled.allPathsAsOneFamily).toEqual({
      series: old.metrics.length,
      tested: old.noiseFloor.testedMetrics,
      uncorrected: old.observedSignificant,
      fdr: old.observedSignificantFDR,
      bonferroni: old.observedSignificantBonferroni,
    });
    for (const c of fresh.comparison) expect(c.pooled.p ?? NaN, c.path).toBe(old.metrics.find((m) => m.path === c.path)!.pValue);
  });
});
