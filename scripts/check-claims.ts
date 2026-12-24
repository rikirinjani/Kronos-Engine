/**
 * check-claims.ts: check a paper against its claims file (see src/paper/README.md).
 *
 * Usage: npx tsx scripts/check-claims.ts <paper.md> <claims.json> [--run-tests] [--release] [--out=file]
 * Exit code: 0 = ok, 1 = problems found, 2 = wrong use
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkPaper, type CheckResult } from "../src/paper/claims.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = "Usage: npx tsx scripts/check-claims.ts <paper.md> <claims.json> [--run-tests] [--release] [--out=file]";

interface NamedTest {
  file: string;
  name: string;
}

interface VitestReport {
  testResults: Array<{
    name: string;
    assertionResults: Array<{ ancestorTitles: string[]; title: string; status: string }>;
  }>;
}

function wrongUse(message: string): number {
  console.error(`${message}\n${USAGE}`);
  return 2;
}

/**
 * True when every entry names files that exist inside the repository. Otherwise no test may run:
 * a test can rewrite saved results, and only those of valid entries can be put back.
 */
function entriesAreUsable(result: CheckResult): boolean {
  const bad = ["bad-claims-file", "bad-claim", "duplicate-claim", "missing-test", "bad-source"];
  return !result.problems.some((p) => bad.includes(p.code));
}

/** Run the named tests. A named test that did not run counts as not passed. */
function runTests(tests: NamedTest[]): Record<string, boolean> {
  const vitest = join(ROOT, "node_modules", "vitest", "vitest.mjs");
  if (!existsSync(vitest)) throw new Error("Vitest is not installed; run npm install first");
  const folder = mkdtempSync(join(tmpdir(), "check-claims-"));
  try {
    const output = join(folder, "report.json");
    // Vitest matches -t against titles joined by spaces.
    const names = [...new Set(tests.map(({ name }) => name))];
    const pattern = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll(" > ", "(?: > | )")).join("|");
    const files = [...new Set(tests.map(({ file }) => file))];
    // No shell: file and test names come from claims.json.
    const run = spawnSync(process.execPath, [vitest, "run", ...files, `--testNamePattern=${pattern}`, "--reporter=json", `--outputFile=${output}`], {
      cwd: ROOT,
      stdio: ["ignore", "ignore", "inherit"],
    });
    if (!existsSync(output)) throw new Error("Vitest wrote no report");
    const report = JSON.parse(readFileSync(output, "utf-8")) as VitestReport;

    const results: Record<string, boolean> = {};
    for (const { file, name } of tests) {
      const path = realpathSync.native(resolve(ROOT, file));
      const found = report.testResults
        .filter((suite) => existsSync(suite.name) && realpathSync.native(suite.name) === path)
        .flatMap((suite) => suite.assertionResults)
        .filter(({ ancestorTitles, title }) => {
          // Some Vitest versions list the file itself as a suite without a name.
          const titles = [...ancestorTitles.filter((t) => t !== ""), title];
          return [title, titles.join(" "), titles.join(" > ")].includes(name);
        });
      results[`${file}::${name}`] = found.length > 0 && found.every((test) => test.status === "passed");
    }
    // An error outside a test, such as a promise nobody waited for, leaves the test itself "passed".
    if (run.status !== 0 && Object.values(results).every(Boolean)) {
      throw new Error("Vitest failed outside the named tests; run their files with Vitest to see why");
    }
    return results;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Some experiment tests rewrite saved results when they run; put back the ones being checked. */
function keepingSources<T>(sources: string[], action: () => T): T {
  const saved = sources.map((source) => ({ path: resolve(ROOT, source), bytes: readFileSync(resolve(ROOT, source)) }));
  try {
    return action();
  } finally {
    for (const { path, bytes } of saved) {
      if (existsSync(path) && readFileSync(path).equals(bytes)) continue;
      writeFileSync(path, bytes);
      console.error(`restored ${path}, which a test had changed`);
    }
  }
}

/** Compares real paths, because Windows ignores capitals in file names. */
function samePath(a: string, b: string): boolean {
  if (!existsSync(a) || !existsSync(b)) return resolve(a) === resolve(b);
  return realpathSync.native(a) === realpathSync.native(b);
}

function main(args: string[]): number {
  const flags = args.filter((a) => a.startsWith("--"));
  const files = args.filter((a) => !a.startsWith("--"));
  const unknown = flags.find((f) => f !== "--run-tests" && f !== "--release" && !/^--out=./.test(f));
  if (unknown !== undefined) return wrongUse(`Unknown option: ${unknown}`);
  const [paper, claimsFile] = files;
  if (paper === undefined || claimsFile === undefined || files.length !== 2) return wrongUse("Give one paper and one claims file.");
  const outs = flags.filter((f) => f.startsWith("--out="));
  if (outs.length > 1) return wrongUse("Give --out once.");
  const out = outs[0]?.slice("--out=".length);
  if (out !== undefined && files.some((f) => samePath(f, out))) return wrongUse("--out would overwrite an input file.");

  let source: string;
  let claimsText: string;
  try {
    source = readFileSync(paper, "utf-8");
    claimsText = readFileSync(claimsFile, "utf-8");
  } catch (error) {
    return wrongUse(`Cannot read the input: ${(error as Error).message}`);
  }
  let claims: unknown;
  try {
    claims = JSON.parse(claimsText);
  } catch (error) {
    console.error(`${claimsFile} is not valid JSON: ${(error as Error).message}`);
  }

  let result = checkPaper({ source, claims, root: ROOT });
  if (flags.includes("--run-tests") && !entriesAreUsable(result)) {
    console.log("no tests were run: first correct the entries below");
  } else if (flags.includes("--run-tests")) {
    const entries: any[] = Array.isArray(claims) ? claims : (claims as any).claims;
    const tests: NamedTest[] = entries.filter((e) => e.type === "code").map((e) => e.test);
    const sources = [...new Set<string>(entries.filter((e) => e.type === "result").map((e) => e.source))];
    if (tests.length > 0) {
      const testResults = keepingSources(sources, () => runTests(tests));
      result = checkPaper({ source, claims, root: ROOT, testResults });
    }
  }

  for (const { id, status, detail } of result.claims) console.log(`${status.padEnd(12)}  ${id}: ${detail}`);
  for (const { code, message, line, claimId } of result.problems) {
    const place = [line === undefined ? "" : `line ${line}`, claimId ?? ""].filter((p) => p !== "").join(", ");
    console.log(`problem       ${code}${place === "" ? "" : ` (${place})`}: ${message}`);
  }

  if (!result.ok || result.rendered === null) return 1;
  if (flags.includes("--release") && result.claims.some((c) => c.status !== "supported")) {
    console.log("not ready for release: every claim must be supported");
    return 1;
  }
  if (out !== undefined) writeFileSync(out, result.rendered);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
