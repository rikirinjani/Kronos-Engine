import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkPaper } from "./claims.js";

// Written from src/paper/README.md alone, without looking at claims.ts.

type Entry = Record<string, unknown>;

interface Result {
  ok: boolean;
  claims: Array<{ id: string; status: string; detail: string }>;
  problems: Array<{ code: string; message: string; line?: number; claimId?: string }>;
  rendered: string | null;
}

interface Case {
  name: string;
  source: string;
  claims: unknown;
  expect: "pass" | "fail";
  code?: string;
  why: string;
}

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const CASES = new URL("./fixtures/cases/", import.meta.url);
const FIXTURE = "src/paper/fixtures/results.json";
// A copy with only the fields used here: p003-calibrated.test.ts rewrites the saved file during a full run.
const P003 = "src/paper/fixtures/p003-saved.json";
const P004 = "experiment-results/dr-counterfactual/p004-30seeds-summary.json";
const TICK_TEST = { file: "src/integration/tick-length.test.ts", name: "one world tick is one year in geopolitics and climate" };
const TICK_KEY = `${TICK_TEST.file}::${TICK_TEST.name}`;
const REVIEWER = { name: "Jane Doe", date: "2026-12-01" };

// Loosely typed on purpose: several tests pass input that the real types forbid.
const callCheck = checkPaper as unknown as (input: unknown) => Result | Promise<Result>;

async function check(source: unknown, claims: unknown, testResults?: Record<string, boolean>): Promise<Result> {
  return callCheck({ source, claims, root: ROOT, ...(testResults ? { testResults } : {}) });
}

function codes(r: Result): string[] {
  return r.problems.map((p) => p.code);
}

function statusOf(r: Result, id: string): string | undefined {
  return r.claims.find((c) => c.id === id)?.status;
}

function expectPass(r: Result): void {
  expect(r.problems).toEqual([]);
  expect(r.ok).toBe(true);
  expect(r.rendered).toBeTypeOf("string");
}

function expectFail(r: Result, code?: string): void {
  if (code) expect(codes(r)).toContain(code);
  expect(r.ok).toBe(false);
  expect(r.rendered).toBeNull();
}

function result(id: string, text: string, value: string, rule: string, extra: Entry = {}): Entry {
  return { id, type: "result", text, source: FIXTURE, value, expect: rule, ...extra };
}

describe("case files", () => {
  const files = readdirSync(CASES).filter((f) => f.endsWith(".json")).sort();

  it("there is at least one case file", () => {
    expect(files).toContain("basic.json");
  });

  for (const file of files) {
    describe(file, () => {
      const cases = JSON.parse(readFileSync(new URL(file, CASES), "utf-8")) as Case[];
      for (const c of cases) {
        it(`${c.expect}: ${c.name}`, async () => {
          const r = await check(c.source, c.claims);
          if (c.expect === "pass") expectPass(r);
          else expectFail(r, c.code);
        });
      }
    });
  }
});

describe("statuses", () => {
  const tickPaper = "## Methods\n\nHere one world tick is one year in geopolitics and climate.<!--claim:code.tick-->\n";
  const tickClaim = { id: "code.tick", type: "code", text: "one world tick is one year in geopolitics and climate", test: TICK_TEST };

  it("a result claim is supported or contradicted by its rule, for every operator", async () => {
    const paper = "## Results\n\nWe ran {{x.n}} seeds.\n";
    // The saved n is 30.
    const holds = ["== 30", "!= 31", "< 31", "<= 30", "> 29", ">= 30"];
    const fails = ["== 31", "!= 30", "< 30", "<= 29", "> 30", ">= 31"];
    for (const rule of holds) {
      const r = await check(paper, [result("x.n", "{{x.n}} seeds", "n", rule)]);
      expect(statusOf(r, "x.n"), rule).toBe("supported");
      expect(r.ok, rule).toBe(true);
    }
    for (const rule of fails) {
      const r = await check(paper, [result("x.n", "{{x.n}} seeds", "n", rule)]);
      expect(statusOf(r, "x.n"), rule).toBe("contradicted");
      expectFail(r, "contradicted");
    }
  });

  it("a code claim is not-checked until its test has run", async () => {
    const without = await check(tickPaper, [tickClaim]);
    expectPass(without);
    expect(statusOf(without, "code.tick")).toBe("not-checked");

    const otherTest = await check(tickPaper, [tickClaim], { [`${TICK_TEST.file}::another test`]: true });
    expect(statusOf(otherTest, "code.tick")).toBe("not-checked");
  });

  it("a code claim follows the result of its test", async () => {
    const passed = await check(tickPaper, [tickClaim], { [TICK_KEY]: true });
    expectPass(passed);
    expect(statusOf(passed, "code.tick")).toBe("supported");

    const failed = await check(tickPaper, [tickClaim], { [TICK_KEY]: false });
    expect(statusOf(failed, "code.tick")).toBe("contradicted");
    expectFail(failed);
  });

  it("a citation stays not-checked, with or without a reviewer", async () => {
    const paper = "## Results\n\nRecessions raise admissions [1].<!--claim:c.adm-->\n";
    const claim = { id: "c.adm", type: "citation", text: "Recessions raise admissions" };
    expect(statusOf(await check(paper, [{ ...claim, reviewer: REVIEWER }]), "c.adm")).toBe("not-checked");
    expect(statusOf(await check(paper, [claim]), "c.adm")).toBe("not-checked");
  });

  it("scope and judgement claims need a person", async () => {
    const paper = "## Conclusion\n\nThe model is a teaching tool.<!--claim:p.tool-->\n";
    for (const type of ["scope", "judgement"]) {
      const claim = { id: "p.tool", type, text: "a teaching tool" };
      expect(statusOf(await check(paper, [claim]), "p.tool"), type).toBe("needs-person");
      const reviewed = await check(paper, [{ ...claim, reviewer: REVIEWER }]);
      expectPass(reviewed);
      expect(statusOf(reviewed, "p.tool"), type).toBe("supported");
    }
  });

  it("a well-known AI name is not a reviewer", async () => {
    const paper = "## Conclusion\n\nThe model is a teaching tool.<!--claim:p.tool-->\n";
    for (const name of ["Claude Opus", "ChatGPT", "GPT-5", "Gemini"]) {
      const r = await check(paper, [{ id: "p.tool", type: "judgement", text: "a teaching tool", reviewer: { name, date: "2026-12-01" } }]);
      expect(codes(r), name).toContain("bad-reviewer");
      expect(statusOf(r, "p.tool"), name).not.toBe("supported");
    }
  });
});

describe("rendering", () => {
  /** Renders one value in "The value is ... here." */
  async function render(value: string, rule: string, extra: Entry = {}): Promise<string | null> {
    const r = await check("## Results\n\nThe value is {{x.v}} here.\n", [result("x.v", "The value is {{x.v}} here", value, rule, extra)]);
    expect(r.problems).toEqual([]);
    return r.rendered;
  }

  it("fills in values and leaves the rest of the paper alone", async () => {
    expect(await render("n", "== 30")).toBe("## Results\n\nThe value is 30 here.\n");
  });

  it("formats numbers", async () => {
    const gdp = "metrics[path=nations.USA.gdp]";
    expect(await render("n", "== 30", { format: "integer" })).toContain("is 30 here");
    expect(await render("n", "== 30", { format: "fixed:2" })).toContain("is 30.00 here");
    expect(await render(`${gdp}.cohensD`, "< 0", { format: "fixed:2" })).toMatch(/is [-\u2212]0\.04 here/);
    // -24876172.42, first whole and then in millions.
    expect(await render(`${gdp}.mean`, "< 0", { format: "fixed:2" })).toMatch(/is [-\u2212]24,876,172\.42 here/);
    expect(await render(`${gdp}.mean`, "< 0", { scale: 1e-6, format: "fixed:1" })).toMatch(/is [-\u2212]24\.9 here/);
    // 0.9088
    expect(await render(`${gdp}.pAdjusted`, "> 0.05", { format: "percent:1" })).toContain("is 90.9% here");
  });

  it("a value that is not whole needs a format", async () => {
    // -1.46, which does not round to 0.
    const claim = result("x.v", "The value is {{x.v}} here", "metrics[path=wars.W-1939-01.casualties].cohensD", "< 0");
    expectFail(await check("## Results\n\nThe value is {{x.v}} here.\n", [claim]), "bad-value");
  });

  it("removes claim comments", async () => {
    const claim = { id: "s.cal", type: "scope", text: "not calibrated", reviewer: REVIEWER };
    const r = await check("## Results\n\nIt is not calibrated.<!--claim:s.cal-->\n\nWe go on.<!--no-claim-->\n", [claim]);
    expectPass(r);
    expect(r.rendered).toContain("It is not calibrated.");
    expect(r.rendered).toContain("We go on.");
    expect(r.rendered).not.toContain("<!--");
  });
});

describe("bad input", () => {
  const paper = "## Methods\n\nWe ran the model.\n";

  it("a claims file of the wrong shape is reported", async () => {
    for (const claims of [null, undefined, 42, "claims"]) {
      expectFail(await check(paper, claims), "bad-claims-file");
    }
  });

  it("the whole claims.json object is accepted, but not an object without a list", async () => {
    const claims = [result("x.n", "{{x.n}} seeds", "n", "== 30")];
    expectPass(await check("## Results\n\nWe ran {{x.n}} seeds.\n", { claims }));
    expectFail(await check("## Results\n\nWe ran {{x.n}} seeds.\n", { entries: claims }), "bad-claims-file");
  });

  it("every strong word needs a claim", async () => {
    for (const word of ["none", "no", "all", "every", "only", "first", "never", "always", "validated", "proves", "proven", "guarantees", "significant"]) {
      const r = await check(`## Methods\n\nHere ${word} stands in a sentence.\n`, []);
      expect(codes(r), word).toEqual(["strong-word"]);
    }
  });

  it("an entry of the wrong shape is reported", async () => {
    for (const entry of [null, 7, "x", [], {}]) {
      expectFail(await check(paper, [entry]), "bad-claim");
    }
  });

  it("fields of the wrong type never throw and never pass", async () => {
    const good = result("x.n", "{{x.n}} seeds", "n", "== 30");
    const source = "## Results\n\nWe ran {{x.n}} seeds.\n";
    for (const field of ["id", "type", "text", "source", "value", "expect"]) {
      for (const wrong of [null, 7, [], {}]) {
        expect((await check(source, [{ ...good, [field]: wrong }])).ok, `${field} = ${JSON.stringify(wrong)}`).toBe(false);
      }
    }
    for (const extra of [{ format: "fixed" }, { format: "money" }, { scale: "big" }]) {
      expect((await check(source, [{ ...good, ...extra }])).ok, JSON.stringify(extra)).toBe(false);
    }
  });

  it("names of built-in object properties are not claims", async () => {
    for (const id of ["constructor", "__proto__", "tostring"]) {
      expectFail(await check(`## Results\n\nWe ran {{${id}}} seeds.\n`, []));
      expectFail(await check(`## Results\n\nWe ran it.<!--claim:${id}-->\n`, []), "unknown-claim");
    }
  });

  it("an unknown or malformed placeholder is reported", async () => {
    for (const mark of ["{{x.nope}}", "{{}}", "{{X Nope}}"]) {
      const r = await check(`## Methods\n\nWe ran ${mark} seeds.\n`, []);
      expectFail(r);
      expect(codes(r).some((c) => c === "unknown-claim" || c === "bad-placeholder"), mark).toBe(true);
    }
  });

  it("a paper or an input that is no text does not throw", async () => {
    for (const source of [null, undefined, 42, {}]) expect((await check(source, [])).ok).toBe(false);
    for (const input of [undefined, null, {}]) expect((await callCheck(input)).ok).toBe(false);
  });

  it("a problem in the text names its line", async () => {
    const r = await check("## Methods\n\nWe ran the model.\n\nWe ran 30 seeds.\n", []);
    const problem = r.problems.find((p) => p.code === "hand-typed-number")!;
    expect(problem.line).toBe(5);
  });
});

describe("the P-003 and P-004 results as saved", () => {
  const PAPER = `# A small engine paper

## Abstract

We compare two runs that share a seed.<!--no-claim--> One of {{p003.metrics}} metrics survives BH-FDR.<!--claim:p003.fdr-->

## 1 Introduction

Shocks can reach hospitals through prices [1,2]. The war of P-003 began in 1939, as Section 2.1 explains.

## 2 Methods

Here one world tick is one year in geopolitics and climate.<!--claim:code.tick--> P-003 used {{p003.seeds}} seeds.

## 3 Results

### 3.1 P-003

{{p003.significant}} of {{p003.metrics}} metrics are significant before correction.

The mean change in US GDP is {{p003.usa_gdp}} million USD.

### 3.2 P-004

{{p004.significant}} of {{p004.metrics}} metrics are significant in P-004.

None of them survives BH-FDR.<!--claim:p004.fdr-->

## 4 Conclusion

The engine is a useful teaching tool in our opinion.<!--claim:judge.tool-->

It was not calibrated against hospital records.<!--claim:scope.hospital-->

Recessions raise admissions [1].<!--claim:cite.recession-->
`;

  const CLAIMS: Entry[] = [
    result("p003.metrics", "{{p003.metrics}} metrics", "metrics.length", "== 1233", { source: P003 }),
    result("p003.seeds", "{{p003.seeds}} seeds", "n", "== 30", { source: P003 }),
    result("p003.fdr", "One of {{p003.metrics}} metrics survives BH-FDR", "observedSignificantFDR", "== 1", { source: P003 }),
    result("p003.significant", "{{p003.significant}} of {{p003.metrics}} metrics are significant", "observedSignificant", "== $metrics[significant=true].length", { source: P003 }),
    result("p003.usa_gdp", "change in US GDP is {{p003.usa_gdp}} million USD", "metrics[path=nations.USA.gdp].mean", "< 0", { source: P003, scale: 1e-6, format: "fixed:1" }),
    result("p004.metrics", "{{p004.metrics}} metrics", "metrics.length", "== 199", { source: P004 }),
    result("p004.significant", "{{p004.significant}} of {{p004.metrics}} metrics are significant", "observedSignificant", "== 6", { source: P004 }),
    result("p004.fdr", "None of them survives BH-FDR", "observedSignificantFDR", "== 0", { source: P004 }),
    { id: "code.tick", type: "code", text: "one world tick is one year in geopolitics and climate", test: TICK_TEST },
    { id: "judge.tool", type: "judgement", text: "a useful teaching tool in our opinion", reviewer: REVIEWER },
    { id: "scope.hospital", type: "scope", text: "not calibrated against hospital records", reviewer: REVIEWER },
    { id: "cite.recession", type: "citation", text: "Recessions raise admissions", reviewer: REVIEWER },
  ];

  /** The correct claims with one entry changed. */
  function withClaim(id: string, change: Entry): Entry[] {
    expect(CLAIMS.some((c) => c.id === id)).toBe(true);
    return CLAIMS.map((c) => (c.id === id ? { ...c, ...change } : c));
  }

  /** The correct paper with one passage changed. */
  function withText(from: string, to: string): string {
    expect(PAPER.split(from).length).toBe(2);
    return PAPER.replace(from, to);
  }

  it("the correct paper passes, with the saved values filled in", async () => {
    const r = await check(PAPER, CLAIMS, { [TICK_KEY]: true });
    expectPass(r);
    expect(r.claims.map((c) => c.id).sort()).toEqual(CLAIMS.map((c) => c.id as string).sort());
    for (const c of r.claims) expect(c.status, c.id).toBe(c.id === "cite.recession" ? "not-checked" : "supported");
    expect(r.rendered).toContain("One of 1,233 metrics survives BH-FDR.");
    expect(r.rendered).toContain("19 of 1,233 metrics are significant before correction.");
    expect(r.rendered).toMatch(/US GDP is [-\u2212]24\.9 million USD\./);
    expect(r.rendered).toContain("6 of 199 metrics are significant in P-004.");
    expect(r.rendered).not.toContain("{{");
    expect(r.rendered).not.toContain("<!--");
  });

  it("the correct paper passes with Windows line ends", async () => {
    expectPass(await check(PAPER.replaceAll("\n", "\r\n"), CLAIMS));
  });

  it("known error: P-004 has 212 metrics", async () => {
    const r = await check(PAPER, withClaim("p004.metrics", { expect: "== 212" }));
    expectFail(r, "contradicted");
    expect(statusOf(r, "p004.metrics")).toBe("contradicted");
    expectFail(await check(withText("{{p004.metrics}} metrics", "212 metrics"), CLAIMS), "hand-typed-number");
  });

  it("known error: 14 of the P-004 metrics are significant", async () => {
    const r = await check(PAPER, withClaim("p004.significant", { expect: "== 14" }));
    expectFail(r, "contradicted");
    expect(statusOf(r, "p004.significant")).toBe("contradicted");
    expectFail(await check(withText("{{p004.significant}} of", "14 of"), CLAIMS), "hand-typed-number");
  });

  it("known error: none of the P-003 metrics survives FDR", async () => {
    const none = "None of {{p003.metrics}} metrics survives BH-FDR";
    const r = await check(withText("One of", "None of"), withClaim("p003.fdr", { text: none, expect: "== 0" }));
    expectFail(r, "contradicted");
    expect(statusOf(r, "p003.fdr")).toBe("contradicted");
  });

  it("planted error: 'one' changed to 'none' in the paper only", async () => {
    // "None of" contains the letters "one of", so the text must be matched on whole words.
    expectFail(await check(withText("One of", "None of"), CLAIMS), "text-mismatch");
  });

  it("planted error: 'one' changed to 'none' in the paper and the claims file", async () => {
    const none = "None of {{p003.metrics}} metrics survives BH-FDR";
    expectFail(await check(withText("One of", "None of"), withClaim("p003.fdr", { text: none })), "quantity-word");
  });

  it("planted error: a changed digit", async () => {
    expectFail(await check(PAPER, withClaim("p003.metrics", { expect: "== 1238" })), "contradicted");
    expectFail(await check(withText("One of {{p003.metrics}}", "One of 1,238"), CLAIMS), "hand-typed-number");
  });

  it("planted error: a flipped sign", async () => {
    const r = await check(PAPER, withClaim("p003.usa_gdp", { expect: "> 0" }));
    expectFail(r, "contradicted");
    expect(statusOf(r, "p003.usa_gdp")).toBe("contradicted");
    expectFail(await check(withText("{{p003.usa_gdp}}", "24.9"), CLAIMS), "hand-typed-number");
  });

  it("planted error: a claim that the paper never uses", async () => {
    const extra = result("p004.seeds", "{{p004.seeds}} seeds", "n", "== 30", { source: P004 });
    const r = await check(PAPER, [...CLAIMS, extra]);
    expectFail(r, "unused-claim");
    expect(codes(r)).toEqual(["unused-claim"]);
  });

  it("planted error: a claim that is not in the claims file", async () => {
    expectFail(await check(withText("<!--claim:p004.fdr-->", "<!--claim:p004.fdrr-->"), CLAIMS), "unknown-claim");
    expectFail(await check(PAPER, CLAIMS.filter((c) => c.id !== "p004.fdr")), "unknown-claim");
  });

  it("a saved p-value of null is not a number", async () => {
    // annualEmissionsNoise is the same in every seed, so P-004 stores no p-value for it.
    const claim = result("p004.p", "p-value is {{p004.p}}", "metrics[path=annualEmissionsNoise].pValue", ">= 0", { source: P004, format: "fixed:2" });
    expectFail(await check("## Results\n\nThe p-value is {{p004.p}} there.\n", [claim]), "bad-value");
  });
});
