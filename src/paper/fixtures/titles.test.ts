import { describe, it, expect } from "vitest";

// Titles for the "test title" cases in cases/review.json.

it("plain test", () => expect(1).toBe(1));
it.skip("skipped test", () => expect(1).toBe(1));
it.todo("todo test");
it("skipped by option", { skip: true }, () => expect(1).toBe(1));
it("runs by option", { skip: false }, () => expect(1).toBe(1));
it.each([1, 2])("counts %i steps", (n) => expect(n).toBeGreaterThan(0));

describe.skip("skipped group", () => {
  it("inside a skipped group", () => expect(1).toBe(1));
});

describe("first group", () => {
  it("has an open bracket in a regular expression", () => {
    expect(["f("].filter((s) => /f\(/.test(s))).toHaveLength(1);
  });
});

describe("second group", () => {
  it("after a regular expression", () => expect(1).toBe(1));
});
