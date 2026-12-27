/**
 * Paper claim check, layers A (text against saved results) and B (code claims).
 * The contract is in README.md next to this file.
 *
 * The paper is never edited while it is being read. Parts that must not be read as
 * prose are covered with filler in copies of the same length, so an offset means
 * the same place in every copy.
 */

import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, posix, relative, resolve, sep, win32 } from "node:path";

export type ClaimStatus = "supported" | "contradicted" | "not-checked" | "needs-person";

export type ProblemCode =
  | "bad-claims-file"
  | "bad-claim"
  | "duplicate-claim"
  | "unknown-claim"
  | "unused-claim"
  | "bad-source"
  | "bad-value"
  | "contradicted"
  | "quantity-word"
  | "bad-reviewer"
  | "missing-test"
  | "hand-typed-number"
  | "untagged-sentence"
  | "strong-word"
  | "text-mismatch"
  | "bad-placeholder";

export interface ClaimReport {
  id: string;
  status: ClaimStatus;
  detail: string;
}

export interface Problem {
  code: ProblemCode;
  message: string;
  line?: number;
  claimId?: string;
}

export interface CheckInput {
  /** The paper, as Markdown. */
  source: string;
  /** The entries, or the whole parsed claims.json. Unknown because it comes from a file. */
  claims: unknown;
  /** Folder that sources and test files are relative to. */
  root: string;
  /** Outcome per test, keyed "file::name" exactly as the claim writes them. */
  testResults?: Record<string, boolean>;
}

export interface CheckResult {
  ok: boolean;
  claims: ClaimReport[];
  problems: Problem[];
  rendered: string | null;
}

type Fields = Record<string, unknown>;

interface Entry {
  id: string;
  type: string;
  text: string;
  /** The value as the paper prints it; result claims only. */
  shown?: string;
}

const ID = /^[a-z0-9_.-]+$/;
const PLACEHOLDER = /\{\{([a-z0-9_.-]+)\}\}/g;

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFilled(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// ── Files under root ──────────────────────────────────────────────────────

function readInside(root: string, path: string): string {
  if (path.includes("\\") || /^[a-z]:/i.test(path) || posix.isAbsolute(path) || win32.isAbsolute(path)) {
    throw new Error(`"${path}" must be a relative path with forward slashes`);
  }
  if (posix.normalize(path).split("/")[0] === "..") throw new Error(`"${path}" leaves the repository`);
  const base = realpathSync(root);
  // A link inside the repository may still point out of it, so compare the real paths.
  const full = realpathSync(resolve(base, path));
  const inside = relative(base, full);
  if (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    throw new Error(`"${path}" leaves the repository`);
  }
  return readFileSync(full, "utf-8");
}

// ── Values in a result file ───────────────────────────────────────────────

function matches(item: unknown, key: string, want: string): boolean {
  // A missing field or a filter of the wrong kind must not count as "no match":
  // a typing error would then support a claim of "none".
  if (!isRecord(item) || !Object.hasOwn(item, key)) throw new Error(`a list entry has no field "${key}"`);
  const value = item[key];
  if (typeof value === "string") return value === want;
  if (value === null || want === "null") return value === null && want === "null";
  if (typeof value === "boolean" && (want === "true" || want === "false")) return String(value) === want;
  if (typeof value === "number" && want.trim() !== "" && Number.isFinite(Number(want))) return value === Number(want);
  throw new Error(`"${want}" cannot be compared with the field "${key}"`);
}

function step(at: unknown, name: string, filtered: boolean): unknown {
  let target = at;
  if (Array.isArray(at)) {
    if (name === "length") return at.length;
    if (!filtered) throw new Error(`"${name}" is asked of a list; pick one entry with [field=value]`);
    if (at.length !== 1) throw new Error(`the filter before "${name}" matches ${at.length} entries, not one`);
    target = at[0];
  }
  if (!isRecord(target) || !Object.hasOwn(target, name)) throw new Error(`there is no field "${name}"`);
  return target[name];
}

function numberAt(data: unknown, path: string): number {
  let at = data;
  let rest = path.trim();
  let filtered = false;
  let first = true;
  while (rest !== "") {
    const filter = /^\[([^[\]=]+)=([^[\]]*)\]/.exec(rest);
    const name = (first ? /^([^.[\]]+)/ : /^\.([^.[\]]+)/).exec(rest);
    if (filter) {
      if (!Array.isArray(at)) throw new Error(`"${path}": a filter needs a list`);
      at = at.filter((item) => matches(item, filter[1] ?? "", filter[2] ?? ""));
      filtered = true;
    } else if (name) {
      at = step(at, name[1] ?? "", filtered);
      filtered = false;
    } else {
      throw new Error(`"${path}" is not a valid path`);
    }
    rest = rest.slice((filter ?? name)?.[0].length ?? rest.length);
    first = false;
  }
  if (typeof at !== "number" || !Number.isFinite(at)) throw new Error(`"${path}" is not a number`);
  return at;
}

const EXPECT = /^(==|!=|<=|>=|<|>)\s*(?:(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)|\$(\S.*))$/;

function holds(value: number, operator: string, target: number): boolean {
  switch (operator) {
    case "==": return value === target;
    case "!=": return value !== target;
    case "<": return value < target;
    case "<=": return value <= target;
    case ">": return value > target;
    case ">=": return value >= target;
    default: return false;
  }
}

const FORMAT = /^(?:integer|(fixed|percent):(1?\d|20))$/;

/** Multiply without leaving binary noise such as 7.000000000000001. */
function times(value: number, factor: number): number {
  return factor === 1 ? value : Number((value * factor).toPrecision(15));
}

function show(value: number, scale: number, format: string | undefined): string {
  const parts = FORMAT.exec(format ?? "integer");
  const percent = parts?.[1] === "percent";
  const scaled = times(times(value, scale), percent ? 100 : 1);
  if (!Number.isFinite(scaled)) throw new Error("the scaled value is not a finite number");
  if (parts?.[1] === undefined && !Number.isInteger(scaled)) {
    throw new Error(`${scaled} is not a whole number; give a "fixed:N" or "percent:N" format`);
  }
  const digits = Number(parts?.[2] ?? 0);
  const text = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(scaled);
  if (scaled !== 0 && /^-?[0.]+$/.test(text)) throw new Error(`${scaled} would be printed as ${text}; give the format more digits`);
  return text.replace(/^-(?=[0.]+$)/, "") + (percent ? "%" : "");
}

// ── Claim entries ─────────────────────────────────────────────────────────

const COMMON_FIELDS = ["id", "type", "text", "limits"];
const TYPE_FIELDS = new Map<unknown, string[]>([
  ["result", ["source", "value", "expect", "scale", "format"]],
  ["code", ["test"]],
  ["citation", ["reviewer"]],
  ["scope", ["reviewer"]],
  ["judgement", ["reviewer"]],
]);

/** Everything wrong with the shape of an entry. The reviewer has its own code and check. */
function shapeErrors(raw: Fields): string[] {
  const errors: string[] = [];
  const own = TYPE_FIELDS.get(raw["type"]);
  if (!own) return ["type must be result, code, citation, scope or judgement"];
  // An ignored "scal" or "fromat" would silently change a printed value.
  for (const key of Object.keys(raw)) {
    if (!COMMON_FIELDS.includes(key) && !own.includes(key)) errors.push(`"${key}" is not a field of this type`);
  }
  if (!isFilled(raw["text"]) || !/[\p{L}\p{N}]/u.test(claimWords(raw["text"]))) errors.push("text needs words, not only a placeholder");
  if (raw["limits"] !== undefined && typeof raw["limits"] !== "string") errors.push("limits must be text");
  if (raw["type"] === "result") {
    if (!isFilled(raw["source"])) errors.push("source is missing");
    if (!isFilled(raw["value"])) errors.push("value is missing");
    if (!isFilled(raw["expect"])) errors.push("expect is missing");
    else if (!EXPECT.test(raw["expect"].trim())) errors.push(`expect "${raw["expect"]}" is not a rule`);
    const { scale, format } = raw;
    if (scale !== undefined && (typeof scale !== "number" || !Number.isFinite(scale) || scale === 0)) {
      errors.push("scale must be a number other than 0");
    }
    if (format !== undefined && (typeof format !== "string" || !FORMAT.test(format))) {
      errors.push("format must be integer, fixed:N or percent:N");
    }
  }
  if (raw["type"] === "code") {
    const test = raw["test"];
    if (!isRecord(test) || !isFilled(test["file"]) || !isFilled(test["name"])) errors.push("test needs a file and a name");
  }
  return errors;
}

const NOT_A_PERSON = [
  // Not case-insensitive: Ai is also a given name.
  /(?<!\p{L})(?:AI|ai|A\.I)(?!\p{L})/u,
  /(?<!\p{L})(?:artificial intelligence|machine learning|(?:language|neural) model|llms?|(?:ro|chat)?bot|agent)(?!\p{L})/iu,
  // A hyphen before it makes it part of a longer name: Jean-Claude.
  /(?<!\p{L}|\p{L}-)(?:claude|(?:chat)?gpt|openai|anthropic|gemini|copilot|codex|llama|mistral|deepseek|qwen|grok|perplexity|cohere|opus|sonnet|haiku|fable)(?!\p{L})/iu,
  /(?<!\p{L})(?:tb[acd]|todo|unknown|pending|nobody|n\/a)(?!\p{L})/iu,
  /^\s*(?:n\.a\.?|none|no one|anonymous|reviewer)\s*$/iu,
];

function reviewerError(reviewer: unknown): string | undefined {
  if (!isRecord(reviewer)) return "reviewer needs a name and a date";
  const { date } = reviewer;
  const name = typeof reviewer["name"] === "string" ? reviewer["name"].normalize("NFKC") : undefined;
  if (!isFilled(name) || !/\p{L}/u.test(name)) return "the reviewer has no name";
  if (NOT_A_PERSON.some((pattern) => pattern.test(name))) return `"${name}" is not the name of a person`;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "the review date must be YYYY-MM-DD";
  const day = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) return `${date} is not a date`;
  // A day of slack, because the reviewer may be in a time zone ahead of this machine.
  if (day.getTime() > Date.now() + 86_400_000) return `the review date ${date} is in the future`;
  return undefined;
}

// "zero-variance" and "one-sided" are not amounts, so a hyphen ends the match.
const QUANTITY_WORDS: Array<[RegExp, number]> = [
  [/(?<![\p{L}\p{N}-])(?:none|no|zero)(?![\p{L}\p{N}-])/iu, 0],
  [/(?<![\p{L}\p{N}-])(?:one|a\s+single)(?![\p{L}\p{N}-])/iu, 1],
];

// "not one of them" is none; "at least one" and the like are no single amount.
const NOT_ONE = /(?<![\p{L}\p{N}-])not\s+(?:one|a\s+single)(?![\p{L}\p{N}-])/iu;
const VAGUE_AMOUNT = /(?<![\p{L}\p{N}-])(?:not(?:\s+(?:only|just))?|(?:more|less|fewer|greater)\s+than|at\s+least|at\s+most|up\s+to|all\s+but|over|under|above|below|nearly|almost)\s+(?:exactly\s+)?(?:none|no|zero|one|a\s+single)(?![\p{L}\p{N}-])/iu;

const TITLE = /(?<![\w.$])(describe|suite|it|test)((?:\.\w+)*)(?:\([^()]*\))?\s*\(\s*(["'`])((?:\\.|(?!\3)[^\\\n])*)\3/g;
// Comments, strings and regular expressions; a slash after a value is a division.
const CODE_TEXT = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`|(?<=(?:^|[(,=:[!&|?{};]|=>|\breturn)\s*)\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\//g;

/** Offset just after the bracket that closes the one at `open`, or the end of the code. */
function callEnd(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "(") depth++;
    else if (code[i] === ")" && --depth === 0) return i + 1;
  }
  return code.length;
}

/** Why the named test cannot be found, or undefined. The name may include all its describe titles. */
function testError(root: string, file: string, name: string): string | undefined {
  if (file.startsWith("-") || !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file)) return `"${file}" is not a test file`;
  let source: string;
  try {
    source = readInside(root, file);
  } catch (error) {
    return reason(error);
  }
  const code = source.replace(CODE_TEXT, (found) => (/^\/[/*]/.test(found) ? " ".repeat(found.length) : found));
  const bare = source.replace(CODE_TEXT, (found) => " ".repeat(found.length));
  const suites: Array<Span & { title: string; off: boolean }> = [];
  for (const found of code.matchAll(TITLE)) {
    const [all = "", word = "", modifiers = "", quote = "", raw = ""] = found;
    // Covered in `bare`: the call is itself inside a string.
    if (bare[found.index] === " ") continue;
    const title = raw.replace(/\\(.)/g, "$1");
    const around = suites.filter((s) => found.index < s.end);
    // A test that is skipped or meant to fail shows nothing.
    const off = /\.(?:skip|todo|fails)\b/.test(modifiers) || around.some((s) => s.off)
      || /^\s*,\s*\{[^}]*\b(?:skip|todo|fails)\s*:(?!\s*false\b)/.test(bare.slice(found.index + all.length));
    // Vitest reports another title than the one written here.
    const pattern = (quote === "`" && raw.includes("${")) || (/\.(?:each|for)\b/.test(modifiers) && /[%$]/.test(raw));
    if (word === "describe" || word === "suite") {
      const open = found.index + all.slice(0, all.length - raw.length - 2).lastIndexOf("(");
      suites.push({ start: found.index, end: callEnd(bare, open), title, off });
    } else if (!off && !pattern) {
      const titles = [...around.map((s) => s.title), title];
      if ([title, titles.join(" "), titles.join(" > ")].includes(name)) return undefined;
    }
  }
  return `${file} has no active test named "${name}"`;
}

// ── Reading the Markdown ──────────────────────────────────────────────────

interface Span {
  start: number;
  end: number;
}

interface Unit extends Span {
  /** A table row counts as one sentence. A table head owes a claim only for a strong word. */
  kind: "sentence" | "heading" | "table-head";
  /** Under an abstract, results or conclusion heading. */
  checked: boolean;
}

interface ClaimComment extends Span {
  ids: string[];
  noClaim: boolean;
}

/** Replace spans with filler, keeping length and line breaks. */
function cover(text: string, spans: Span[], filler: string): string {
  const chars = text.split("");
  for (const { start, end } of spans) {
    // What a reader does not see (\0) has no line breaks either.
    for (let i = start; i < end; i++) if (filler === "\0" || chars[i] !== "\n") chars[i] = filler;
  }
  return chars.join("");
}

function spansOf(text: string, pattern: RegExp): Span[] {
  return [...text.matchAll(pattern)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

/**
 * End of the fenced block that opens on the line at `start`, or undefined. It is not `clear`
 * when a line stands left of the opening marks: a list item may have ended there, and its code with it.
 */
function fenceEnd(source: string, start: number): { end: number; clear: boolean } | undefined {
  const lineEnd = source.indexOf("\n", start);
  let end = lineEnd < 0 ? source.length : lineEnd;
  const opening = /^((?:[ \t]*>)*)([ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*)(?:(`{3,})[^`]*|(~{3,}).*)$/.exec(source.slice(start, end));
  const run = opening?.[3] ?? opening?.[4];
  if (run === undefined) return undefined;
  const quotes = quoteDepth(opening?.[1] ?? "");
  // One space after ">" belongs to the quote mark.
  const indent = (opening?.[2] ?? "").length - (quotes > 0 ? 1 : 0);
  const quoted = new RegExp(`^(?:[ \\t]*>){${quotes}}`);
  const closing = new RegExp(`^[ \\t]*${run.charAt(0)}{${run.length},}[ \\t]*$`);
  let clear = true;
  for (const line of source.slice(end + 1).split("\n")) {
    const mark = quoted.exec(line);
    // The end of a quote also ends the code in it.
    if (!mark) return { end, clear };
    end = Math.min(source.length, end + 1 + line.length);
    const rest = line.slice(mark[0].length);
    if (rest.trim() !== "" && rest.search(/\S/) < indent) clear = false;
    if (closing.test(rest)) return { end, clear };
  }
  // Never closed: read it as text, or one stray fence would hide the rest of the paper.
  return quotes > 0 ? { end, clear } : undefined;
}

/** Number of ">" marks at the start of a line. */
function quoteDepth(line: string): number {
  return (/^[\s>]*/.exec(line)?.[0] ?? "").replace(/[^>]/g, "").length;
}

/** End of the inline code that opens with `run` backticks at `start`, or undefined. */
function codeEnd(source: string, start: number, run: number): number | undefined {
  const rest = source.slice(start + run);
  const stop = rest.search(/\n[ \t>]*(?:\n|[-*+#|]|\d+[.)]\s)/);
  for (const found of (stop < 0 ? rest : rest.slice(0, stop)).matchAll(/`+/g)) {
    if (found[0].length === run) return start + run + found.index + run;
  }
  return undefined;
}

/** Code and comments. One pass, because each can contain the marks of the other. */
function scan(source: string): { fences: Span[]; code: Span[]; comments: Span[]; unclear: Array<{ at: number; message: string }> } {
  const fences: Span[] = [];
  const code: Span[] = [];
  const comments: Span[] = [];
  const unclear: Array<{ at: number; message: string }> = [];
  let i = 0;
  while (i < source.length) {
    const fence = i === 0 || source[i - 1] === "\n" ? fenceEnd(source, i) : undefined;
    if (fence !== undefined) {
      fences.push({ start: i, end: fence.end });
      if (!fence.clear) unclear.push({ at: i, message: "it is unclear where this code block ends; indent all its lines like its first" });
      i = fence.end;
    } else if (source.startsWith("<!--", i)) {
      // From i + 2, because "<!-->" and "<!--->" are complete comments.
      const close = source.indexOf("-->", i + 2);
      if (close < 0) unclear.push({ at: i, message: "this comment is never closed" });
      else comments.push({ start: i, end: close + 3 });
      i = close < 0 ? i + 4 : close + 3;
    } else if (source[i] === "`") {
      let run = 1;
      while (source[i + run] === "`") run++;
      const end = codeEnd(source, i, run);
      if (end !== undefined) code.push({ start: i, end });
      i = end ?? i + run;
    } else {
      i += source[i] === "\\" ? 2 : 1;
    }
  }
  return { fences, code, comments, unclear };
}

const ENTITIES = new Map(Object.entries({
  nbsp: " ", ensp: " ", emsp: " ", thinsp: " ", ndash: "–", mdash: "—", minus: "−",
  apos: "'", lsquo: "‘", rsquo: "’", quot: '"', ldquo: "“", rdquo: "”", hellip: "…",
  shy: "", zwj: "", zwnj: "", ZeroWidthSpace: "", percnt: "%", deg: "°", times: "×", plusmn: "±",
  le: "≤", ge: "≥", euro: "€", pound: "£", yen: "¥",
}));
/** Any other code. "R&D;" is none: no code is one or two capitals, apart from GT and LT. */
const HTML_CODE = /&(?!(?:amp|lt|gt|\p{Lu}{1,2});)(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#[xX][0-9a-fA-F]+);/gu;
/** Invisible, so plain() drops it. */
const PAD = "\u2060";

/** Named entities as the characters they stand for, padded to the same length. */
function decode(text: string): string {
  return text.replace(/&([a-z]+);/gi, (all, name: string) => {
    const char = ENTITIES.get(name);
    if (char === undefined) return all;
    return char === " " ? " ".repeat(all.length) : char + PAD.repeat(all.length - char.length);
  });
}

const LINK = /!?\[((?:[^[\]\n]|\n(?!\s*\n)|!\[[^[\]\n]*\]\([^()\n]*\)|\[[^[\]\n]*\](?!\())*)\]\((?:<[^<>\n]*>|[^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?[ \t]*\)/g;
const LINK_DEFINITION = /^ {0,3}\[([^\]\n]+)\]:[ \t]*(?:<|https?:|mailto:|[/#.])\S*(?:[ \t]+"[^"\n]*")?[ \t]*$/gm;
const LINK_LABEL = /(?<=\])\[([^[\]\n]+)\]/g;
const FOOTNOTE_MARK = /\[\^[^\]\s]+\]/g;
// Brackets count when they come in pairs, as in the DOI 10.1016/S0140-6736(20)30183-5.
const URL_TEXT = /(?:https?:\/\/|www\.)(?:[^\s<>()[\]|]|\([^\s<>()[\]|]*\))*(?:[^\s<>()[\]|.,;:!?'"*_]|\([^\s<>()[\]|]*\))/gi;

// A tag as CommonMark defines it. It cannot contain an empty line.
const GAP = String.raw`(?:[ \t]+(?:\n[ \t]*)?|\n[ \t]*)`;
const ATTRIBUTE = String.raw`[a-z_:][\w:.-]*(?:${GAP}?=${GAP}?(?:"(?:[^"\n]|\n(?!\s*\n))*"|'(?:[^'\n]|\n(?!\s*\n))*'|[^\s"'=<>\x60]+))?`;
const HTML_TAG = new RegExp(String.raw`</?([a-z][a-z0-9-]*)(?:${GAP}${ATTRIBUTE})*${GAP}?/?>`, "gi");
// These separate words; any other tag can stand inside one.
const BREAKING_TAG = /^(?:blockquote|br|center|dd|details|div|dl|dt|figcaption|figure|h[1-6]|hr|img|li|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)$/i;
// Of these, the ones that cannot stand inside a sentence.
const INLINE_BREAK = /^(?:br|img|summary|td|th)$/i;
const SUPERSCRIPT_TAG = /<\/?sup>/gi;

interface Link extends Span {
  label: number;
  labelEnd: number;
}

/** Links, the marks a reader does not see, and the tags that separate words. */
function markup(text: string): { links: Link[]; hidden: Span[]; breaks: Span[]; blocks: Span[] } {
  const links = [...text.matchAll(LINK)].map((m) => {
    const label = m.index + (m[0].startsWith("!") ? 2 : 1);
    return { start: m.index, end: m.index + m[0].length, label, labelEnd: label + (m[1] ?? "").length };
  });
  const tags = [...text.matchAll(HTML_TAG)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    separates: BREAKING_TAG.test(m[1] ?? ""),
    block: BREAKING_TAG.test(m[1] ?? "") && !INLINE_BREAK.test(m[1] ?? ""),
  }));
  const hidden = [
    // The text of a link is read; its target and title are not.
    ...links.flatMap((l) => [{ start: l.start, end: l.label }, { start: l.labelEnd, end: l.end }]),
    ...tags.filter((t) => !t.separates),
    ...spansOf(text, FOOTNOTE_MARK),
  ];
  return { links, hidden, breaks: tags.filter((t) => t.separates), blocks: tags.filter((t) => t.block) };
}

// These can end a sentence only by accident ("vs.", "e.g."), so they never do.
const NEVER_ENDS = /(?<![\p{L}\p{N}])(?:[Ee]\.g|[Ii]\.e|vs|[Cc]f|viz|approx|ca|Figs?|Eqs?|Secs?|Refs?|Dr|Mr|Mrs|Ms|Prof)$/u;
// These can end one: "et al.", "etc.", "U.S.", "a.m.". A capital after them starts a new sentence.
const MAY_END = /(?<![\p{L}\p{N}])(?:al|etc|\p{L}(?:\.\p{L})+)$/u;
// "J. Smith" and "St. Thomas" go on, unless the letter is a label ("scenario B.", "A and B.")
// or the next word is one that starts sentences.
const BEFORE_NAME = /(?<![\p{L}\p{N}])(?:\p{Lu}|St|Mt)$/u;
const LETTER_LABEL = /(?:(?<!\p{L})(?:appendix|arm|box|case|class|country|experiment|figure|grade|group|hepatitis|influenza|level|method|model|nation|option|panel|part|period|phase|plan|policy|region|run|scenario|section|sector|series|set|shock|site|stage|step|strategy|table|team|test|treatment|type|variant|version|vitamin|war|world)s?|(?<!\p{L})\p{L},?\s+(?:and|or|to|versus))\s+\p{L}$/iu;
const STARTS_SENTENCE = /^(?:A|After|All|Although|An|And|Another|As|At|Because|Before|Both|But|By|During|Each|Even|Every|Few|For|From|Here|Hence|However|If|In|It|Its|Many|More|Most|Neither|Next|No|None|Nothing|On|One|Only|Other|Our|Since|So|Some|Such|That|The|Their|Then|There|These|They|This|Those|Three|Thus|To|Two|Under|Unlike|We|What|When|While|With|Without|Yet|Zero)(?![\p{L}\p{N}.])/u;
// A caption number or the name of an abstract's part opens a paragraph; the sentence follows.
const OPENING_LABEL = /^[\s>*_]*(?:(?:Section|Figure|Fig\.|Table|Equation)\s+[A-Z]?\d+(?:\.\d+)*[a-z]?|Aims?|Background|Conclusions?|Design|Discussion|Findings|Interpretation|Introduction|Limitations|Methods|Materials and Methods|Objectives?|Purpose|Results|Setting)\.[\s*_]*$/;

const RAISED = "¹²³ʰ-ʸᴬ-ᵪ⁰-₟";
/** Citations and footnote marks right after a stop: [1][2], ¹⁻³ or †. */
const MARKS = String.raw`(?:\[[\d\s,–-]+\][,–-]?|[${RAISED}†‡§¶]+[,–-]?|\\\*)*`;
const STOP = new RegExp(String.raw`[.!?…]+[)\]"'”’*_\u2060]*${MARKS}[)\]"'”’*_\u2060]*`, "g");

/** Does the stop at `at`, written as `mark` with its closing quotes and brackets, end a sentence? */
function endsSentence(text: string, at: number, mark: string): boolean {
  const before = text.slice(0, at);
  const after = text.slice(at + mark.length);
  if (!/^\s/.test(after)) {
    // "3.5" and "world.ts" go on; "survives.None" is two sentences with a space missing.
    return /(?:[\p{Ll}\p{N})%]|XXX)$/u.test(before) && !NEVER_ENDS.test(before) && /^\p{Lu}(?:[\p{Ll}\s]|\p{Lu}+\s)/u.test(after);
  }
  // The next word, past a citation.
  const next = after.replace(/^[\s*_]+(?:(?:(?:\[[\d\s,–-]+\][,–-]?)+|\d[\d,–-]*(?=\s))[\s*_]*)?/, "");
  const closers = mark.replace(new RegExp(MARKS, "g"), "").replace(/\u2060/g, "");
  if (/^\.(?![.!?…])/.test(mark)) {
    if (NEVER_ENDS.test(before)) return false;
    // Splitting "U.S. GDP" asks for one claim too many; joining would let one claim cover two sentences.
    if (MAY_END.test(before)) return !closers.includes(")") && /^\p{Lu}/u.test(next);
    // XXX is covered text such as a placeholder.
    if (closers === "." && BEFORE_NAME.test(before) && !LETTER_LABEL.test(before)
      && /^(?!XXX)\p{Lu}/u.test(next) && !STARTS_SENTENCE.test(next)) return false;
  }
  if (/[)\]"'”’…]|\.\./.test(closers) && /^\p{Ll}/u.test(next)) return false;
  // A small letter after a plain stop still starts a sentence. Joining the two instead
  // would let the claim of one cover the other.
  return true;
}

function splitSentences(prose: string, block: Span, comments: ClaimComment[], blocks: Span[]): Span[] {
  const text = prose.slice(block.start, block.end);
  const cuts = new Set<number>([text.length]);
  for (const found of text.matchAll(STOP)) {
    const end = found.index + found[0].length;
    if (endsSentence(text, found.index, found[0]) && !OPENING_LABEL.test(text.slice(0, end))) cuts.add(end);
  }
  // A claim comment closes its sentence, so text after it needs a claim of its own.
  for (const comment of comments) {
    if (comment.start < block.start || comment.end > block.end) continue;
    const end = comment.end - block.start;
    cuts.add(end + (/^[.!?]+/.exec(text.slice(end))?.[0].length ?? 0));
  }
  for (const tag of blocks) if (tag.start > block.start && tag.start < block.end) cuts.add(tag.start - block.start);
  const sentences: Span[] = [];
  let from = 0;
  for (const cut of [...cuts].sort((a, b) => a - b)) {
    if (/\p{L}/u.test(text.slice(from, cut))) {
      sentences.push({ start: block.start + from, end: block.start + cut });
    } else {
      // No words, only a citation, marks or comments: they belong to the sentence before them.
      const last = sentences.at(-1);
      if (last) last.end = block.start + cut;
    }
    from = cut;
  }
  return sentences;
}

const TABLE_RULE = /^[\s>]*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** Split the paper into headings, table rows and sentences; also returns the list numbers. */
function readUnits(source: string, prose: string, fences: Span[], comments: ClaimComment[], blocks: Span[]): { units: Unit[]; numbering: Span[] } {
  const units: Unit[] = [];
  const numbering: Span[] = [];
  const headings: Array<{ depth: number; level: number; checked: boolean }> = [];
  const lines = prose.split("\n");
  let open: (Span & { list: boolean; depth: number }) | undefined;
  let inTable = false;
  /** The list items around the current line, by the column their text starts in. */
  let items: Array<{ column: number; number: number | undefined }> = [];
  let start = 0;

  const checked = (): boolean => headings.some((h) => h.checked);
  const close = (): void => {
    if (open) {
      for (const s of splitSentences(prose, open, comments, blocks)) units.push({ ...s, kind: "sentence", checked: checked() });
    }
    open = undefined;
  };
  const addHeading = (span: Span, depth: number, level: number): void => {
    // A heading in a quote does not end a section outside it, but may open a checked one.
    while (headings.length > 0) {
      const last = headings[headings.length - 1];
      if (!last || last.depth < depth || (last.depth === depth && last.level < level)) break;
      headings.pop();
    }
    headings.push({ depth, level, checked: /abstract|results|conclusion/i.test(plain(source.slice(span.start, span.end))) });
    units.push({ start: span.start, end: span.end, kind: "heading", checked: false });
    items = [];
  };

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n] ?? "";
    const span = { start, end: start + line.length };
    start = span.end + 1;

    const inFence = fences.some((f) => span.start >= f.start && span.start < f.end);
    if (inFence || /^[\s>]*$/.test(source.slice(span.start, span.end))) {
      close();
      inTable = false;
      continue;
    }
    if (/^[\s>]*$/.test(line)) {
      // A line with only comments goes with the text directly above it.
      const row = inTable ? units.at(-1) : open;
      if (row) row.end = span.end;
      continue;
    }

    const depth = quoteDepth(line);
    // A quote can start right below a paragraph; without its ">" a line still belongs to the quote.
    if (open && depth > open.depth) close();
    // Each footnote is a text of its own.
    if (/^[ \t>]*\[\^[^\]\s]+\]:/.test(source.slice(span.start, span.end))) close();
    const hashes = /^ {0,3}(?:> {0,4})*(#{1,6})(?:\s|$)/.exec(line)?.[1];
    if (hashes !== undefined) {
      close();
      inTable = false;
      addHeading(span, depth, hashes.length);
      continue;
    }
    const underline = /^ {0,3}(?:> {0,4})*(=+|-+)\s*$/.exec(line)?.[1];
    if (underline !== undefined && open && !open.list && open.depth === depth) {
      const heading = { start: open.start, end: span.end };
      open = undefined;
      addHeading(heading, depth, underline.startsWith("=") ? 1 : 2);
      continue;
    }
    if (/^ {0,3}([-*_])(?:[ \t]*\1){2,}\s*$/.test(line)) {
      close();
      inTable = false;
      continue;
    }

    if (inTable && line.includes("|")) {
      units.push({ ...span, kind: "sentence", checked: checked() });
      continue;
    }
    inTable = false;
    const below = lines[n + 1] ?? "";
    if (line.includes("|") && below.includes("|") && TABLE_RULE.test(below)) {
      close();
      units.push({ ...span, kind: "table-head", checked: checked() });
      inTable = true;
      start += below.length + 1;
      n++;
      continue;
    }

    const marker = /^([\s>]*)(?:[-*+]|(\d{1,3})[.)])(?:\s+|$)/.exec(line);
    const column = (marker?.[1] ?? /^[\s>]*/.exec(line)?.[0] ?? "").length;
    const around = items.filter((item) => item.column <= column);
    const number = marker?.[2] === undefined ? undefined : Number(marker[2]);
    // Below a line of text a number starts an item only if it is 1 or the next one of its
    // list; "19." there is a wrapped number.
    const previous = items[around.length]?.number;
    const isItem = number === undefined || !open || number === 1 || (previous !== undefined && number === previous + 1);
    if (marker && isItem) {
      close();
      const text = span.start + marker[0].length;
      if (number !== undefined) numbering.push({ start: span.start, end: text });
      items = [...around, { column: marker[0].length, number }];
      open = { start: text, end: span.end, list: true, depth };
    } else if (open) {
      open.end = span.end;
    } else {
      items = around;
      open = { ...span, list: items.length > 0, depth };
    }
  }
  close();
  return { units, numbering };
}

// ── Numbers and words ─────────────────────────────────────────────────────

const START = String.raw`(?<![\p{L}\p{N}¤])`;
const END = String.raw`(?![\p{L}\p{N}]|\s?%|[.,]\p{N})`;
const YEAR = String.raw`(?:1[89]\d\d|20\d\d|2100)`;
const YEARS = String.raw`${YEAR}(?:\s?[–-]\u2060*\s?${YEAR})?`;

const ALLOWED_NUMBERS = [
  String.raw`\[\d{1,3}(?:\s*[,–-][\s\u2060]*\d{1,3})*\]`,
  String.raw`${START}(?:Section|Figure|Table|Equation)\s+\d+(?:\.\d+)*[a-z]?${END}`,
  String.raw`${START}Phase\s+\d+[a-z]?${END}`,
  // Names: PM2.5, then CO2 and H2O, then COVID-19, P-003, W-1939-01 and SARS-CoV-2.
  // A small letter needs a second capital, so that "Seeds-212" is no name.
  String.raw`${START}(?:PM2\.5|SSP\d-\d\.\d|RCP\s?\d\.\d|k?[gt]CO2e?)${END}`,
  String.raw`${START}[A-Z][A-Za-z]*(?:<sub>\d+</sub>|\d[A-Za-z\d]*${END})`,
  String.raw`${START}(?:[A-Z]{1,10}|Covid|(?:[A-Z]+-)*[A-Z]+[a-z]*[A-Z][A-Za-z]*)(?:[-‑]\d{1,4})+[A-Za-z]?${END}`,
  String.raw`(?<=${START}(?:[Ii]n|[Ss]ince|[Ff]rom|[Tt]o|[Uu]ntil|[Bb]y|[Oo]f)[\s*_]+)${YEARS}${END}`,
  // In brackets: alone, or after an author as in "(Smith et al., 2020; Jones 2019a)".
  // Not any year in brackets: "(we ran 1939 seeds)" is a count.
  String.raw`(?<=[(\[]\s*)${YEARS}(?=\s*[)\]])`,
  String.raw`(?<=[(\[](?:[^()\[\]]*;)?[^()\[\];]*(?:\p{Lu}[^()\[\];]*,|\p{Lu}[\p{L}'’-]*|\bal\.)\s+)${YEARS}(?=[a-z]?\s*(?:[)\];]|,\s*${YEAR}))`,
].map((pattern) => new RegExp(pattern, "gu"));

const TYPED_NUMBER = /[-−]?[\p{Nd}¼-¾⅐-⅞](?:[.,]?[\p{Nd}¼-¾⅐-⅞])*%?/gu;

// The first line holds fixed terms that do not say "all" or "first".
const STRONG_WORD = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?!(?:all-cause|first-(?:order|line|degree))(?![\p{L}\p{N}]))`
  + String.raw`(?:none|no|all|every|only|first|never|always|validated|proves|proven|guarantees|significant)(?![\p{L}\p{N}])`,
  "giu",
);

/** The strong words in text that went through plain(). */
function strongWords(text: string): string[] {
  return [...new Set([...text.matchAll(STRONG_WORD)].map((m) => m[0].toLowerCase()))];
}

/**
 * Text as a reader sees it, for comparing: no markup, hidden parts (\0), invisible
 * characters, ligatures, extra spaces or capitals. Placeholders stay as they are.
 */
function plain(text: string): string {
  const decoded = decode(text);
  const { hidden, breaks } = markup(decoded);
  return cover(cover(decoded, breaks, " "), hidden, "\0")
    // A backslash before a mark only says that the mark is meant as it stands.
    .replace(/\\(?=[!-/:-@[-`{-~\n])/g, "")
    .replace(/\0|\p{Cf}/gu, "")
    .normalize("NFKC")
    .replace(/\u2010/g, "-")
    .replace(/^[ \t]*>[ \t>]*/gm, "")
    // An underscore between letters is part of the word.
    .replace(/(\{\{[a-z0-9_.-]+\}\})|[*`]+|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, (_all, placeholder?: string) => placeholder ?? "")
    .replace(/[|\s]+/g, " ")
    .trim()
    .toLowerCase();
}

/** The words of a claim, with a mark for each value. */
function claimWords(text: string): string {
  return plain(text.replace(PLACEHOLDER, "¤"));
}

/** plain(), but with a footnote mark apart from its word: "significant¹" says "significant". */
function apart(text: string): string {
  return plain(text.replace(SUPERSCRIPT_TAG, " ").replace(new RegExp(`[${RAISED}]+`, "gu"), " $&"));
}

/** For finding strong words, which do not count in a URL. */
function withoutUrls(text: string): string {
  return apart(cover(text, spansOf(text, URL_TEXT), "¤"));
}

// Not across a comma or into a bracket: "GDP does not (p = 0.9)" says that p is 0.9.
// "not a useful tool" contains "a useful tool" but says the opposite.
const NEGATED = /(?:(?<!\p{L})(?:not|never|non|cannot|nor|neither|hardly|without)|n['’]t)(?:[^\p{L}\p{N}.!?;:,]+(?:a|an|the|yet|be|been|even|really|quite))*[^\p{L}\p{N}.!?;:,(]*$/u;

const MONEY = String.raw`(?:(?:\p{L}{0,3}\\?\p{Sc}|\p{L}{3}|rp) ?)?`;
// After a word, a value, "%" or a closing mark the dash makes a compound, a range or a pause.
// With a space after it, U+2212 is still a sign, unless a value before it makes it a subtraction.
// The long dash is never a sign, and "+/-" goes with a value that has no sign of its own.
const TYPED_SIGN = new RegExp(
  String.raw`(?:^|(?<!\+)/|[^\p{L}\p{N}\}%)\]°”’\p{Pd}−/])[-‐-–−]+${MONEY}$`
  + String.raw`|(?<![\p{N}\}%] ?)− ${MONEY}$|\p{Pd}−${MONEY}$`,
  "u",
);

/** Where a sentence says the claim. Whole words only: "None of 9 metrics" contains "one of 9 metrics". */
function places(sentence: string, claim: string): Span[] {
  const found: Span[] = [];
  if (claim === "") return found;
  const first = claim.charAt(0);
  const last = claim.charAt(claim.length - 1);
  const word = /[\p{L}\p{N}]/u;
  for (let at = sentence.indexOf(claim); at >= 0; at = sentence.indexOf(claim, at + 1)) {
    const before = sentence.charAt(at - 1);
    const after = sentence.charAt(at + claim.length);
    const joinedBefore = word.test(first) ? /[\p{L}\p{N}-]/u.test(before) : first === "{" && word.test(before);
    const joinedAfter = word.test(last) ? /[\p{L}\p{N}-]/u.test(after) : last === "}" && /[\p{L}\p{N}%]/u.test(after);
    if (!joinedBefore && !joinedAfter && !NEGATED.test(sentence.slice(0, at))) found.push({ start: at, end: at + claim.length });
  }
  return found;
}

// ── The check ─────────────────────────────────────────────────────────────

export function checkPaper(input: CheckInput): CheckResult {
  try {
    return check(input);
  } catch (error) {
    return failed(`the check could not finish: ${reason(error)}`);
  }
}

function failed(message: string): CheckResult {
  return { ok: false, claims: [], problems: [{ code: "bad-claims-file", message }], rendered: null };
}

function check(input: CheckInput): CheckResult {
  const { claims, root, testResults } = input;
  if (typeof input.source !== "string") return failed("the paper is not text");
  const list = isRecord(claims) ? claims["claims"] : claims;
  if (!Array.isArray(list)) return failed('claims must be a list, or an object with a "claims" list');

  const problems: Problem[] = [];
  const reports: ClaimReport[] = [];
  const entries = new Map<string, Entry>();
  const files = new Map<string, unknown>();

  for (const [index, raw] of (list as unknown[]).entries()) {
    const id = isRecord(raw) ? raw["id"] : undefined;
    if (!isRecord(raw) || typeof id !== "string" || !ID.test(id)) {
      problems.push({ code: "bad-claim", message: `entry ${index + 1} has no valid id` });
      continue;
    }
    if (entries.has(id)) {
      problems.push({ code: "duplicate-claim", message: `"${id}" is used by more than one entry`, claimId: id });
      continue;
    }
    const entry: Entry = { id, type: String(raw["type"]), text: typeof raw["text"] === "string" ? raw["text"] : "" };
    entries.set(id, entry);
    reports.push({ id, ...judge(entry, raw) });
  }

  function judge(entry: Entry, raw: Fields): Omit<ClaimReport, "id"> {
    const report = (code: ProblemCode, message: string): string => {
      problems.push({ code, message, claimId: entry.id });
      return message;
    };
    const errors = shapeErrors(raw);
    if (errors.length > 0) {
      return { status: "not-checked", detail: errors.map((e) => report("bad-claim", e)).join("; ") };
    }
    if (entry.type === "result") return judgeResult(entry, raw, report);
    if (entry.type === "code") {
      const test = raw["test"] as { file: string; name: string };
      const missing = testError(root, test.file, test.name);
      if (missing !== undefined) return { status: "not-checked", detail: report("missing-test", missing) };
      const key = `${test.file}::${test.name}`;
      const passed = isRecord(testResults) && Object.hasOwn(testResults, key) ? testResults[key] : undefined;
      if (passed === true) return { status: "supported", detail: `passed: ${key}` };
      if (passed === false) return { status: "contradicted", detail: report("contradicted", `did not pass: ${key}`) };
      return { status: "not-checked", detail: `not run: ${key}` };
    }
    const reviewer = raw["reviewer"];
    const wrong = reviewer === undefined ? undefined : reviewerError(reviewer);
    if (wrong !== undefined) report("bad-reviewer", wrong);
    if (entry.type === "citation") {
      return { status: "not-checked", detail: wrong ?? "citations are not looked up yet" };
    }
    if (reviewer === undefined || wrong !== undefined) {
      return { status: "needs-person", detail: wrong ?? "no reviewer yet" };
    }
    const { name, date } = reviewer as { name: string; date: string };
    return { status: "supported", detail: `reviewed by ${name}, ${date}` };
  }

  function judgeResult(entry: Entry, raw: Fields, report: (code: ProblemCode, message: string) => string): Omit<ClaimReport, "id"> {
    const { source, value: path, expect } = raw as { source: string; value: string; expect: string };
    const [, operator = "", literal, targetPath] = EXPECT.exec(expect.trim()) ?? [];

    const words = claimWords(entry.text);
    const others = words.replace(NOT_ONE, " ");
    const vague = VAGUE_AMOUNT.exec(others)?.[0];
    const amounts = QUANTITY_WORDS.filter(([pattern]) => pattern.test(others)).map(([, amount]) => amount);
    if (NOT_ONE.test(words)) amounts.push(0);
    const unruled = amounts.filter((amount) => operator !== "==" || literal === undefined || Number(literal) !== amount);
    const wording = unruled.map((amount) => report("quantity-word", `the text says ${amount === 0 ? "none" : "one"}, so expect must be "== ${amount}"`));
    if (vague !== undefined) wording.push(report("quantity-word", `"${vague}" is not one amount; write the value with a placeholder`));

    let data: unknown;
    try {
      if (!files.has(source)) files.set(source, JSON.parse(readInside(root, source)));
      data = files.get(source);
    } catch (error) {
      return { status: "not-checked", detail: report("bad-source", `${source}: ${reason(error)}`) };
    }

    let value: number;
    let target: number;
    try {
      value = numberAt(data, path);
      target = targetPath === undefined ? Number(literal) : numberAt(data, targetPath);
    } catch (error) {
      return { status: "not-checked", detail: report("bad-value", `${source}: ${reason(error)}`) };
    }
    if (!holds(value, operator, target)) {
      const rule = targetPath === undefined ? expect : `${expect} (${target})`;
      return { status: "contradicted", detail: report("contradicted", `${path} is ${value}, expected ${rule}`) };
    }
    try {
      entry.shown = show(value, typeof raw["scale"] === "number" ? raw["scale"] : 1, raw["format"] as string | undefined);
    } catch (error) {
      return { status: "not-checked", detail: report("bad-value", `${path}: ${reason(error)}`) };
    }
    if (wording.length > 0) {
      return { status: unruled.some((amount) => amount !== value) ? "contradicted" : "not-checked", detail: wording.join("; ") };
    }
    return { status: "supported", detail: `${path} is ${value}, expected ${expect}` };
  }

  for (const entry of entries.values()) {
    for (const [, id = ""] of entry.text.matchAll(PLACEHOLDER)) {
      const named = entries.get(id);
      if (!named) problems.push({ code: "unknown-claim", message: `the text uses {{${id}}}, which has no entry`, claimId: entry.id });
      else if (named.type !== "result") problems.push({ code: "bad-placeholder", message: `the text uses {{${id}}}, which has no value`, claimId: entry.id });
    }
    if (entry.text.replace(PLACEHOLDER, "").includes("{{")) {
      problems.push({ code: "bad-placeholder", message: "the text has a malformed placeholder", claimId: entry.id });
    }
  }

  const rendered = checkText(input.source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"), entries, problems);
  const ok = problems.length === 0 && !reports.some((r) => r.status === "contradicted");
  return { ok, claims: reports, problems, rendered: ok ? rendered : null };
}

/** Check the paper's own text and return it with values filled in and claim comments removed. */
function checkText(paper: string, entries: Map<string, Entry>, problems: Problem[]): string {
  const source = decode(paper);
  const lineAt = (offset: number): number => source.slice(0, offset).split("\n").length;
  const report = (code: ProblemCode, offset: number, message: string, claimId?: string): void => {
    problems.push({ code, message, line: lineAt(offset), ...(claimId === undefined ? {} : { claimId }) });
  };

  const { fences, code, comments, unclear } = scan(source);
  for (const { at, message } of unclear) report("bad-placeholder", at, message);
  if (/^---[ \t]*\n(?:(?!(?:---|\.\.\.)[ \t]*\n).*\n)*?["']?[\w-]+["']?[ \t]*:/.test(source)) {
    report("bad-placeholder", 0, "the settings block at the top is not read; put the title and abstract in the text");
  }

  const claimComments: ClaimComment[] = [];
  for (const span of comments) {
    const body = source.slice(span.start + 4, span.end - 3).trim();
    const ids = /^claim:(.*)$/s.exec(body)?.[1]?.split(",").map((id) => id.trim());
    if (body === "no-claim") claimComments.push({ ...span, ids: [], noClaim: true });
    else if (ids?.every((id) => ID.test(id))) claimComments.push({ ...span, ids, noClaim: false });
    else if (/^(?:no[-_ ]?)?claims?\b/i.test(body)) {
      report("bad-placeholder", span.start, "write <!--claim:id--> or <!--no-claim-->");
    }
  }

  const text = cover(cover(source, [...comments, ...fences], " "), code, "X");
  const placeholders = [...text.matchAll(PLACEHOLDER)].map((m) => ({ start: m.index, end: m.index + m[0].length, id: m[1] ?? "" }));
  const urls = spansOf(text, URL_TEXT);
  const definitions: Span[] = [];
  const labels = new Set<string>();
  for (const found of text.matchAll(LINK_DEFINITION)) {
    // Right below a line of text it is not a definition and is shown.
    const above = source.slice(0, found.index).split("\n").at(-2) ?? "";
    if (!/^(?:[\s>]*| {0,3}#.*)$/.test(above) && definitions.at(-1)?.end !== found.index - 1) continue;
    definitions.push({ start: found.index, end: found.index + found[0].length });
    labels.add((found[1] ?? "").toLowerCase());
  }
  const { links, hidden, breaks, blocks } = markup(text);
  const references: Span[] = [];
  for (const found of text.matchAll(LINK_LABEL)) {
    if (!labels.has((found[1] ?? "").toLowerCase())) continue;
    const end = found.index + found[0].length;
    // The text in front, as in "[the archive][label]", is read; its brackets are not.
    const linked = /\[(?:[^[\]\n]|\n(?!\s*\n))*\]$/.exec(text.slice(0, found.index));
    const start = linked?.index ?? found.index;
    if (linked) hidden.push({ start, end: start + 1 });
    hidden.push({ start: found.index - 1, end });
    references.push({ start, end });
  }
  for (const { start } of spansOf(text, /<h[1-6][\s>]/gi)) report("bad-placeholder", start, "write headings with #, not as HTML");

  // `prose` is for finding sentences: every mark leaves a gap. `asShown` is what a reader sees.
  const prose = cover(cover(text, [...urls, ...placeholders], "X"), [...hidden, ...breaks, ...definitions, ...spansOf(text, /\\(?=\n)/g)], " ");
  const asShown = (from: string): string => cover(cover(from, breaks, " "), [...comments, ...hidden], "\0");
  const shown = asShown(source);
  const raised = spansOf(text, SUPERSCRIPT_TAG);
  const words = cover(asShown(cover(source, urls, "¤")), raised, " ");
  const spoken = cover(shown, raised, " ");
  const { units, numbering } = readUnits(source, prose, fences, claimComments, blocks);

  // Placeholders.
  const named = units.map(() => ({ ids: new Set<string>(), noClaim: false }));
  const unitAt = (offset: number): number => units.findIndex((u) => offset >= u.start && offset < u.end);
  const used = new Set<string>();
  const percentages = new Set([...entries.values()].flatMap((e) => [...plain(e.text).matchAll(/\{\{([a-z0-9_.-]+)\}\} ?\\?%/g)].map((m) => m[1] ?? "")));
  for (const { start, end, id } of placeholders) {
    const unit = named[unitAt(start)];
    if (unit) {
      used.add(id);
      unit.ids.add(id);
    } else {
      report("bad-placeholder", start, `{{${id}}} is not in a sentence`, id);
    }
    const entry = entries.get(id);
    if (!entry) report("unknown-claim", start, `{{${id}}} has no entry`, id);
    else if (entry.type !== "result") report("bad-placeholder", start, `{{${id}}} is a ${entry.type} claim and has no value`, id);
    // The "¤" keeps the space at the edge, which plain() would trim.
    const before = plain(`${shown.slice(0, start).replace(/\0/g, "").slice(-80)}¤`).slice(0, -1);
    const after = plain(`¤${shown.slice(end).replace(/\0/g, "").slice(0, 80)}`).slice(1);
    if (TYPED_SIGN.test(before)) {
      report("bad-placeholder", start, `the sign before {{${id}}} is typed by hand`, id);
    }
    if (/[\p{N}\}.,]$/u.test(before)) {
      report("bad-placeholder", start, `{{${id}}} is joined to what stands before it and would print another number`, id);
    }
    if (entry?.shown !== undefined && /^ ?\\?%/.test(after)) {
      if (entry.shown.endsWith("%")) report("bad-placeholder", start, `{{${id}}} already ends in %`, id);
      else if (!percentages.has(id)) report("bad-placeholder", start, `the % after {{${id}}} is typed by hand; use the percent format or put it in a claim's text`, id);
    }
  }
  const leftover = cover(text, placeholders, " ");
  for (const { start } of spansOf(leftover, /\{\{/g)) report("bad-placeholder", start, "malformed placeholder");
  for (const found of leftover.matchAll(/(?<!\{)\{([a-z0-9_.-]+)\}/g)) {
    if (entries.has(found[1] ?? "")) report("bad-placeholder", found.index, `write {{${found[1]}}} with two braces`);
  }
  for (const { start } of spansOf(cover(leftover, [...urls, ...links.map((l) => ({ start: l.labelEnd, end: l.end })), ...definitions], " "), HTML_CODE)) {
    report("bad-placeholder", start, "type the character itself instead of this HTML code");
  }
  for (const span of [...code, ...fences]) {
    for (const [, id = ""] of source.slice(span.start, span.end).matchAll(PLACEHOLDER)) {
      if (entries.has(id)) report("bad-placeholder", span.start, `{{${id}}} is not filled in inside code`, id);
    }
  }

  // Claim comments.
  for (const comment of claimComments) {
    const unit = named[unitAt(comment.start)];
    if (!unit && !comment.noClaim) report("bad-placeholder", comment.start, "this claim comment does not follow a sentence");
    if (unit && comment.noClaim) unit.noClaim = true;
    for (const id of comment.ids) {
      if (!entries.has(id)) report("unknown-claim", comment.start, `"${id}" has no entry`, id);
      if (!unit) continue;
      used.add(id);
      unit.ids.add(id);
    }
  }

  // Sentences.
  units.forEach((unit, index) => {
    const names = named[index];
    if (!names) return;
    const at = unit.start + Math.max(0, prose.slice(unit.start, unit.end).search(/\S/));
    const sentence = apart(spoken.slice(unit.start, unit.end));
    const quote = sentence.length > 80 ? `${sentence.slice(0, 77)}...` : sentence;
    const claims = [...names.ids].flatMap((id) => entries.get(id) ?? []);
    for (const { id, text: wording } of claims) {
      const wanted = apart(wording);
      if (wanted !== "" && places(sentence, wanted).length === 0) report("text-mismatch", at, `the sentence does not say "${wording}": ${quote}`, id);
    }
    // A value used twice must be inside a claim's wording both times.
    const unsaid = cover(sentence, claims.flatMap((c) => places(sentence, apart(c.text))), " ");
    for (const { id, text: wording } of claims) {
      if (wording.includes(`{{${id}}}`) && unsaid.includes(`{{${id}}}`)) {
        report("text-mismatch", at, `{{${id}}} is also used outside "${wording}": ${quote}`, id);
      }
    }
    if (unit.kind === "heading") return;
    if (unit.kind === "sentence" && unit.checked && names.ids.size === 0 && !names.noClaim) {
      report("untagged-sentence", at, `names no claim and is not marked no-claim: ${quote}`);
    }
    // Only what the claims say word for word is covered: a claim about one "significant"
    // result says nothing about another one in the same sentence.
    const said = withoutUrls(words.slice(unit.start, unit.end));
    const covered = claims.flatMap((c) => places(said, withoutUrls(c.text)));
    const bare = strongWords(cover(said, covered, " ").replace(PLACEHOLDER, "¤"));
    if (bare.length > 0) report("strong-word", at, `no claim covers "${bare.join('", "')}": ${quote}`);
  });

  for (const id of entries.keys()) {
    if (!used.has(id)) problems.push({ code: "unused-claim", message: `"${id}" is not used in the paper`, claimId: id });
  }

  // Numbers typed by hand.
  const headings = units.filter((u) => u.kind === "heading");
  let digits = cover(source, [...comments, ...fences, ...headings, ...numbering], " ");
  digits = cover(digits, [...code, ...placeholders, ...urls, ...links, ...references, ...definitions, ...spansOf(source, FOOTNOTE_MARK)], "¤");
  for (const allowed of ALLOWED_NUMBERS) digits = digits.replace(allowed, (found) => "¤".repeat(found.length));
  // After the names, because CO<sub>2</sub> is one.
  digits = cover(digits, spansOf(digits, HTML_TAG), "¤");
  for (const found of digits.matchAll(TYPED_NUMBER)) {
    report("hand-typed-number", found.index, `"${found[0]}" is typed by hand`);
  }

  return render(paper, entries, placeholders, claimComments);
}

function render(source: string, entries: Map<string, Entry>, placeholders: Array<Span & { id: string }>, comments: ClaimComment[]): string {
  const edits = [
    ...placeholders.map((p) => ({ start: p.start, end: p.end, text: entries.get(p.id)?.shown ?? "" })),
    ...comments.map((c) => {
      // Take the line break too when the comment is alone on its line: an empty line
      // left behind would split the paragraph.
      const lineStart = source.lastIndexOf("\n", c.start - 1) + 1;
      const lineEnd = source.indexOf("\n", c.end);
      const line = source.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
      const alone = source.slice(lineStart, c.start).trim() === "" && line.replace(/<!--[\s\S]*?-->/g, "").trim() === "";
      return { start: alone && lineStart > 0 ? lineStart - 1 : c.start, end: c.end, text: "" };
    }),
  ].sort((a, b) => a.start - b.start);
  let out = "";
  let from = 0;
  for (const edit of edits) {
    out += source.slice(from, edit.start) + edit.text;
    from = edit.end;
  }
  return out + source.slice(from);
}
