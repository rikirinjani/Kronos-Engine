/**
 * analyze-per-sector.ts: analyse saved P-003 and P-004 runs per sector (see src/experiment/per-sector-stats.ts).
 *
 * Usage:
 *   npx tsx scripts/analyze-per-sector.ts
 *       the committed runs -> experiment-results/per-sector/p003.json and p004-committed.json
 *   npx tsx scripts/analyze-per-sector.ts --p004-current=<runs.json> --kronos-commit=<sha> --deers-rock-commit=<sha>
 *       a rerun of P-004 -> experiment-results/per-sector/p004-current-code.json
 *
 * An existing file is never overwritten: the script passes if the content is identical and fails if it is not.
 * Exit code: 0 = ok, 1 = a file exists with other content or the input is bad, 2 = wrong use
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as p003 from "../src/experiment/experiments/wwii-no-war.js";
import * as p004 from "../src/experiment/experiments/dr-counterfactual.js";
import { MIN_DIFFERING_SEEDS, analyzePerSector, type PrimaryDefinition } from "../src/experiment/per-sector-stats.js";
import { SIGNIFICANCE_LEVEL } from "../src/experiment/stats.js";
import type { ExperimentRun } from "../src/experiment/types.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = "experiment-results/per-sector";
const NOT_RECORDED = "not recorded";

interface Job {
  experiment: string;
  output: string;
  /** Path to read. */
  file: string;
  /** Name for the manifest: never an absolute path, because the repository is public. */
  input: string;
  inputCommittedIn: string;
  kronosCommit: string;
  deersRockCommit: string;
  primary: PrimaryDefinition;
}

const definition = (m: typeof p003 | typeof p004): PrimaryDefinition => ({ outcomes: m.PRIMARY_OUTCOMES, matchesSector: m.matchesSector });

const METHOD = {
  key: "sector and path",
  sample: "one value per seed (branch minus parent); a seed without a recorded difference counts as 0, so n is the number of runs",
  test: "one-sample two-sided t test against 0; no test when the standard deviation is 0 or |mean / sd| is above 1000",
  corrections: "Benjamini-Hochberg and Bonferroni, separately in each family, over the series with a valid p-value",
  significanceLevel: SIGNIFICANCE_LEVEL,
  identicalSeries: "keys with the same values in every seed are tested once; the others name it in sameAs",
  primaryFamily:
    "all keys that match the experiment's own PRIMARY_OUTCOMES. Not pre-registered: that list was added to the code on 2026-08-31, after the first results",
  exploratoryFamily: `all other keys that differ in at least ${MIN_DIFFERING_SEEDS} seeds; with fewer, a two-sided sign test cannot reach 0.05. The filter ignores the direction. exploratoryUnfiltered counts without it`,
  noDifference: "a key without any recorded difference may also be a path that the simulation never wrote; the runs files do not tell these apart",
  variants: {
    pooled: "the older analysis: grouped by path only, all sectors together, only values that differ; here unrounded and split into the same families",
    perSectorDifferingOnly: "per sector and path, only seeds that differ",
    perSectorWithZeros: "per sector and path, every seed; this is the corrected analysis",
  },
};

/** Indented JSON, but with every entry of the long lists on one line. */
function toText(value: Record<string, unknown>): string {
  const lists = new Set(["comparison", "metrics"]);
  const parts = Object.entries(value).map(([k, v]) => {
    const body = lists.has(k)
      ? `[\n${(v as unknown[]).map((e) => `    ${JSON.stringify(e)}`).join(",\n")}\n  ]`
      : JSON.stringify(v, null, 2).replace(/\n/g, "\n  ");
    return `  ${JSON.stringify(k)}: ${body}`;
  });
  return `{\n${parts.join(",\n")}\n}\n`;
}

function analyze(job: Job): boolean {
  const bytes = readFileSync(job.file);
  const runs = JSON.parse(bytes.toString("utf8")) as ExperimentRun[];
  const { seeds, ...report } = analyzePerSector(runs, job.primary);
  const text = toText({
    experiment: job.experiment,
    manifest: {
      input: job.input,
      inputSha256: createHash("sha256").update(bytes).digest("hex"),
      inputCommittedIn: job.inputCommittedIn,
      madeWith: { kronosCommit: job.kronosCommit, deersRockCommit: job.deersRockCommit },
      seeds,
      method: METHOD,
    },
    ...report,
  });
  const target = join(ROOT, OUT_DIR, job.output);
  const name = `${OUT_DIR}/${job.output}`;
  const hash = createHash("sha256").update(text).digest("hex");
  if (existsSync(target)) {
    const same = readFileSync(target, "utf8") === text;
    (same ? console.log : console.error)(`${same ? "identical" : "DIFFERENT, not written"}: ${name} ${hash}`);
    return same;
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text, { flag: "wx" });
  console.log(`written: ${name} ${hash}`);
  return true;
}

function main(args: string[]): number {
  const options = new Map<string, string>();
  for (const arg of args) {
    const match = /^--(p004-current|kronos-commit|deers-rock-commit)=(.+)$/.exec(arg);
    if (!match) {
      console.error(`Unknown argument: ${arg}`);
      return 2;
    }
    options.set(match[1]!, match[2]!);
  }

  const committed = (path: string) => ({ file: join(ROOT, path), input: path, kronosCommit: NOT_RECORDED });
  const jobs: Job[] = [
    {
      experiment: "P-003",
      output: "p003.json",
      ...committed("experiment-results/wwii-counterfactual/p003-calibrated-runs.json"),
      inputCommittedIn: "6096b59",
      deersRockCommit: "not used by this experiment",
      primary: definition(p003),
    },
    {
      experiment: "P-004",
      output: "p004-committed.json",
      ...committed("experiment-results/dr-counterfactual/p004-30seeds-runs.json"),
      inputCommittedIn: "9ca3ea0",
      deersRockCommit: NOT_RECORDED,
      primary: definition(p004),
    },
  ];
  const current = options.get("p004-current");
  if (current) {
    jobs.push({
      experiment: "P-004",
      output: "p004-current-code.json",
      file: resolve(current),
      input: basename(current),
      inputCommittedIn: "not in the repository",
      kronosCommit: options.get("kronos-commit") ?? NOT_RECORDED,
      deersRockCommit: options.get("deers-rock-commit") ?? NOT_RECORDED,
      primary: definition(p004),
    });
  }
  return jobs.map(analyze).every(Boolean) ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
