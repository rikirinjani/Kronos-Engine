/**
 * per-sector-stats.ts: a second analysis of saved experiment runs, next to `computeSummary`.
 *
 * `computeSummary` groups by path only and skips seeds without a difference. Two sectors that store the
 * same path (GDP, war lists) are then pooled into one sample, and n is the number of values that differ.
 * Here the key is sector AND path, and every run counts: a seed without a recorded difference is 0.
 *
 * Pure functions: no files, no clock. The same runs always give the same report.
 */

import {
  SIGNIFICANCE_LEVEL,
  bhAdjustedPValues,
  bonferroniAdjustedP,
  cohensDz,
  isDegenerate,
  mean,
  stdDev,
  twoSidedPValue,
} from "./stats.js";
import type { ExperimentRun } from "./types.js";

/**
 * Exploratory keys must differ in at least this many seeds. With fewer, even a two-sided sign test
 * cannot reach 0.05 (5 seeds: 2 * 0.5^5 = 0.0625; 6 seeds: 0.03125). The number ignores the direction.
 */
export const MIN_DIFFERING_SEEDS = 6;

/** The part of an experiment's PRIMARY_OUTCOMES entry that decides which keys belong to it. */
export interface OutcomeDefinition {
  id: string;
  label: string;
  sectors: string[];
  paths: string[];
}

/** An experiment's own outcome list with its own sector rule, so that no list is typed in here. */
export interface PrimaryDefinition {
  outcomes: readonly OutcomeDefinition[];
  matchesSector: (sectorId: string, patterns: string[]) => boolean;
}

export interface Key {
  sector: string;
  path: string;
}

/** One-sample t test of the values against 0. t, p and dz are null when no test is possible. */
export interface TestResult {
  n: number;
  mean: number;
  stdDev: number;
  dz: number | null;
  t: number | null;
  p: number | null;
}

/** A test result with the corrections of the family it was tested in. */
export interface FamilyResult extends TestResult {
  pFDR: number | null;
  pBonferroni: number | null;
}

export interface SurvivorCounts {
  /** Series in the family, after removing identical ones. */
  series: number;
  /** Series with a valid p-value; this is the number used by both corrections. */
  tested: number;
  uncorrected: number;
  fdr: number;
  bonferroni: number;
}

export interface MetricRow extends Key {
  /** Id of the primary outcome, or null for an exploratory key. */
  outcome: string | null;
  differingSeeds: number;
  positiveSeeds: number;
  negativeSeeds: number;
  /** Set when an earlier key has exactly the same value in every seed. This row is then in no family. */
  sameAs: Key | null;
  /** Unrounded values in the order of `seeds`; 0 where the runs file records no difference. */
  values: number[];
  withZeros: FamilyResult;
  differingOnly: FamilyResult;
}

export interface PooledRow {
  path: string;
  outcome: string | null;
  sectors: string[];
  differingSeeds: number;
  pooled: FamilyResult;
}

export interface FamilyCounts {
  primary: SurvivorCounts;
  /** Exploratory keys that differ in at least MIN_DIFFERING_SEEDS seeds. */
  exploratory: SurvivorCounts;
  /** The same without that filter. */
  exploratoryUnfiltered: SurvivorCounts;
}

export interface PerSectorReport {
  runs: number;
  seeds: number[];
  sectors: string[];
  keys: {
    total: number;
    differingInOneSeed: number;
    differingInAllSeeds: number;
    identicalToAnotherKey: number;
    /** Primary keys for which no run records a difference. */
    primaryWithoutDifference: number;
  };
  survivors: {
    pooled: FamilyCounts & { allPathsAsOneFamily: SurvivorCounts };
    perSectorDifferingOnly: FamilyCounts;
    perSectorWithZeros: FamilyCounts;
  };
  /** Old pooled result beside the per-sector ones: every primary path and every path stored by two or more sectors. */
  comparison: Array<PooledRow & { perSector: Array<Omit<MetricRow, "values" | "path" | "outcome">> }>;
  metrics: MetricRow[];
}

/** One-sample t test with the same rules as `computeSummary`, without rounding. */
export function oneSampleTest(values: number[]): TestResult {
  const n = values.length;
  const avg = mean(values);
  const sd = stdDev(values, avg);
  const dz = cohensDz(values);
  const none: TestResult = { n, mean: avg, stdDev: sd, dz: null, t: null, p: null };
  if (isDegenerate(values, sd, dz)) return none;
  const t = avg / (sd / Math.sqrt(n));
  const p = twoSidedPValue(t, n - 1);
  return Number.isFinite(p) ? { n, mean: avg, stdDev: sd, dz, t, p } : none;
}

interface Series extends Key {
  outcome: string | null;
  values: number[];
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Read the runs into one series per sector and path; refuse input that would give a wrong sample. */
function collectSeries(runs: ExperimentRun[]): { sectors: string[]; series: Map<string, Map<string, number[]>> } {
  if (runs.length === 0) throw new Error("[per-sector-stats] no runs");
  const seeds = new Set<number>();
  const sectors = Object.keys(runs[0]!.diff.perSector).sort(compareText);
  const series = new Map<string, Map<string, number[]>>(sectors.map((s) => [s, new Map()]));

  runs.forEach((run, index) => {
    if (seeds.has(run.seed)) throw new Error(`[per-sector-stats] duplicate seed ${run.seed}`);
    seeds.add(run.seed);
    // A missing metric counts as 0. That is only right if the run has the sector at all.
    const own = Object.keys(run.diff.perSector).sort(compareText);
    if (own.join("\n") !== sectors.join("\n")) {
      throw new Error(`[per-sector-stats] seed ${run.seed} has sectors ${own.join(", ")}; expected ${sectors.join(", ")}`);
    }
    for (const sector of sectors) {
      const paths = series.get(sector)!;
      const seen = new Set<string>();
      for (const metric of run.diff.perSector[sector]!.metrics) {
        const where = `seed ${run.seed}, sector ${sector}, path ${metric.path}`;
        if (seen.has(metric.path)) throw new Error(`[per-sector-stats] duplicate path: ${where}`);
        seen.add(metric.path);
        if (!Number.isFinite(metric.absoluteDelta)) throw new Error(`[per-sector-stats] value is not finite: ${where}`);
        let values = paths.get(metric.path);
        if (!values) paths.set(metric.path, (values = new Array<number>(runs.length).fill(0)));
        values[index] = metric.absoluteDelta;
      }
    }
  });
  return { sectors, series };
}

/** Primary keys first, in the order in which the experiment declares them, then all others by name. */
function orderSeries(sectors: string[], series: Map<string, Map<string, number[]>>, primary: PrimaryDefinition, runs: number): Series[] {
  const ordered: Series[] = [];
  const taken = new Set<string>();
  const add = (sector: string, path: string, outcome: string | null): void => {
    const id = JSON.stringify([sector, path]);
    if (taken.has(id)) return;
    taken.add(id);
    ordered.push({ sector, path, outcome, values: series.get(sector)!.get(path) ?? new Array<number>(runs).fill(0) });
  };
  for (const outcome of primary.outcomes) {
    for (const sector of sectors) {
      if (!primary.matchesSector(sector, outcome.sectors)) continue;
      for (const path of outcome.paths) add(sector, path, outcome.id);
    }
  }
  for (const sector of sectors) {
    for (const path of [...series.get(sector)!.keys()].sort(compareText)) add(sector, path, null);
  }
  return ordered;
}

/** Correct a family of tests for multiplicity and count what survives. */
function correctFamily(tests: TestResult[]): { results: FamilyResult[]; counts: SurvivorCounts } {
  const pValues = tests.map((t) => t.p ?? NaN);
  const tested = pValues.filter((p) => Number.isFinite(p)).length;
  const q = bhAdjustedPValues(pValues);
  const results = tests.map((t, i) => ({
    ...t,
    pFDR: t.p === null ? null : q[i]!,
    pBonferroni: t.p === null ? null : bonferroniAdjustedP(t.p, tested),
  }));
  const below = (get: (r: FamilyResult) => number | null): number =>
    results.filter((r) => (get(r) ?? 1) < SIGNIFICANCE_LEVEL).length;
  return {
    results,
    counts: { series: tests.length, tested, uncorrected: below((r) => r.p), fdr: below((r) => r.pFDR), bonferroni: below((r) => r.pBonferroni) },
  };
}

interface Candidate {
  outcome: string | null;
  differingSeeds: number;
  /** Tested through another key with the same values, so in no family. */
  duplicate: boolean;
  test: TestResult;
}

/**
 * Split into families and correct each one by itself. An exploratory result carries the corrections of
 * the filtered family; below the filter, and for a duplicate, the corrected values are null.
 */
function correctByFamily(candidates: Candidate[]): { results: FamilyResult[]; counts: FamilyCounts } {
  const results: FamilyResult[] = candidates.map((c) => ({ ...c.test, pFDR: null, pBonferroni: null }));
  const run = (include: (c: Candidate) => boolean, store: boolean): SurvivorCounts => {
    const index = candidates.flatMap((c, i) => (!c.duplicate && include(c) ? [i] : []));
    const family = correctFamily(index.map((i) => candidates[i]!.test));
    if (store) index.forEach((i, k) => (results[i] = family.results[k]!));
    return family.counts;
  };
  const counts: FamilyCounts = {
    primary: run((c) => c.outcome !== null, true),
    exploratory: run((c) => c.outcome === null && c.differingSeeds >= MIN_DIFFERING_SEEDS, true),
    exploratoryUnfiltered: run((c) => c.outcome === null, false),
  };
  return { results, counts };
}

/** The samples `computeSummary` uses: one per path, all sectors together, only values that differ. */
function pooledSamples(runs: ExperimentRun[], ordered: Series[]): Array<Omit<PooledRow, "pooled"> & { test: TestResult }> {
  const samples = new Map<string, { values: number[]; seeds: Set<number>; sectors: Set<string> }>();
  for (const run of runs) {
    for (const [sector, diff] of Object.entries(run.diff.perSector)) {
      for (const metric of diff.metrics) {
        let s = samples.get(metric.path);
        if (!s) samples.set(metric.path, (s = { values: [], seeds: new Set(), sectors: new Set() }));
        s.values.push(metric.absoluteDelta);
        s.seeds.add(run.seed);
        s.sectors.add(sector);
      }
    }
  }
  const outcomes = new Map<string, string | null>();
  for (const s of ordered) outcomes.set(s.path, outcomes.get(s.path) ?? s.outcome);
  return [...outcomes].map(([path, outcome]) => {
    const s = samples.get(path);
    return {
      path,
      outcome,
      sectors: [...(s?.sectors ?? [])].sort(compareText),
      differingSeeds: s?.seeds.size ?? 0,
      test: oneSampleTest(s?.values ?? []),
    };
  });
}

export function analyzePerSector(runs: ExperimentRun[], primary: PrimaryDefinition): PerSectorReport {
  const { sectors, series } = collectSeries(runs);
  const ordered = orderSeries(sectors, series, primary, runs.length);

  const firstWith = new Map<string, Key>();
  const base = ordered.map(({ sector, path, outcome, values }) => {
    const differing = values.filter((v) => v !== 0);
    let sameAs: Key | null = null;
    if (differing.length > 0) {
      const id = JSON.stringify(values);
      sameAs = firstWith.get(id) ?? null;
      if (!sameAs) firstWith.set(id, { sector, path });
    }
    return {
      sector,
      path,
      outcome,
      differingSeeds: differing.length,
      positiveSeeds: differing.filter((v) => v > 0).length,
      negativeSeeds: differing.filter((v) => v < 0).length,
      sameAs,
      values,
      differing,
    };
  });

  const variant = (sample: (b: (typeof base)[number]) => number[]) =>
    correctByFamily(
      base.map((b) => ({ outcome: b.outcome, differingSeeds: b.differingSeeds, duplicate: b.sameAs !== null, test: oneSampleTest(sample(b)) })),
    );
  const withZeros = variant((b) => b.values);
  const differingOnly = variant((b) => b.differing);
  const metrics: MetricRow[] = base.map(({ differing: _, ...b }, i) => ({
    ...b,
    withZeros: withZeros.results[i]!,
    differingOnly: differingOnly.results[i]!,
  }));

  const samples = pooledSamples(runs, ordered);
  const pooled = correctByFamily(samples.map((s) => ({ outcome: s.outcome, differingSeeds: s.differingSeeds, duplicate: false, test: s.test })));
  const comparison = samples.flatMap(({ test: _, ...s }, i) =>
    s.outcome === null && s.sectors.length < 2
      ? []
      : [
          {
            ...s,
            pooled: pooled.results[i]!,
            perSector: metrics
              .filter((m) => m.path === s.path)
              .map(({ values: _v, path: _p, outcome: _o, ...m }) => m),
          },
        ],
  );

  return {
    runs: runs.length,
    seeds: runs.map((r) => r.seed),
    sectors,
    keys: {
      total: metrics.length,
      differingInOneSeed: metrics.filter((m) => m.differingSeeds === 1).length,
      differingInAllSeeds: metrics.filter((m) => m.differingSeeds === runs.length).length,
      identicalToAnotherKey: metrics.filter((m) => m.sameAs !== null).length,
      primaryWithoutDifference: metrics.filter((m) => m.outcome !== null && m.differingSeeds === 0).length,
    },
    survivors: {
      pooled: { ...pooled.counts, allPathsAsOneFamily: correctFamily(samples.filter((s) => s.differingSeeds > 0).map((s) => s.test)).counts },
      perSectorDifferingOnly: differingOnly.counts,
      perSectorWithZeros: withZeros.counts,
    },
    comparison,
    metrics,
  };
}
