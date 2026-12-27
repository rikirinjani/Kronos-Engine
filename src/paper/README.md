# Paper claim check: contract for layers A and B

Design: [PAPER-CLAIM-CHECK-DESIGN.md](../../docs/proposals/PAPER-CLAIM-CHECK-DESIGN.md). This covers the text against the saved results (A) and code claims (B). Reruns, statistics and citation lookup are not built.

## Paper source (Markdown)

- `{{id}}` is replaced by the value of result claim `id`, and also names that claim for its sentence.
- `<!--claim:id-->` or `<!--claim:id,id2-->` right after a sentence names its claims. The comment also ends that sentence.
- `<!--no-claim-->` right after a sentence says it makes none.
- Every sentence under a heading containing "abstract", "results" or "conclusion" (any case, subsections included) needs one of these. A heading is a `#` line or an underlined one, also inside a block quote; a quoted heading does not end a section outside the quote.
- In every section, a sentence with a strong word needs a claim, and `no-claim` is not enough: none, no, all, every, only, first, never, always, validated, proves, proven, guarantees, significant. This holds for table heads and inline code too, but not for headings and code blocks. The word must be part of the `text` of a claim that the sentence names, and only that wording is covered: in "19 metrics are significant and GDP is significant", a claim about the 19 metrics leaves the second "significant" open. The terms all-cause, first-order, first-line and first-degree are free.
- The sentence must contain the `text` of each claim it names as whole words: "None of" does not contain "one of", and "not a useful tool" does not say "a useful tool". When a claim's `text` has its own placeholder, every use of that placeholder in the sentence must be inside the wording of a claim it names. Case, extra spaces, bold and other markup, invisible characters and ligatures are ignored. Link targets, titles, HTML attributes and comments are not part of the sentence.
- A placeholder must stand in a sentence, table or heading. It must not have a hand-typed minus sign before it, or be joined to a digit, stop, comma or another placeholder before it. A currency sign or code does not hide the minus. Ranges such as `{{a}}–{{b}}` are fine. A "%" typed after it needs a claim whose `text` contains `{{id}}%`.
- A number typed by hand is an error in every section. Allowed: citations `[1]`, `[1,2]`, `[1-3]`; "Section/Figure/Table/Equation 2.1"; list numbering (below a line of text: 1, or the next number of its list); names such as CO2, tCO2, SSP2-4.5, COVID-19, SARS-CoV-2, P-003, Phase 2; a year from 1800 to 2100, or a span such as 1939–1945, after "in", "since", "from", "to", "until", "by" or "of", alone in brackets, or after an author in brackets as in (Smith et al., 2020); anything inside headings, code, links, URLs, footnote marks, HTML tags or HTML comments.

### Where a sentence ends

- When it is unclear, the text is split, because joining two sentences would let one claim cover both. "et al.", "etc." and "U.S." end a sentence before a capital letter, so write "US GDP" and "J. K. Smith", not "U.S. GDP" and "J.K. Smith".
- An initial or "St." before a name does not end a sentence, except after words such as "scenario" or "Phase" or before words such as "The".
- A citation or footnote mark after the stop (`[1][2]`, ¹ or †), "Table 1." at the start of a caption and a label such as "Objective." at the start of a paragraph are not sentences of their own.
- A table row is one sentence, also in an HTML table. So is each HTML paragraph or list item without a stop, and each footnote.

### Writing what the rules do not allow

- References: make each entry a link to its DOI. Numbers inside links are allowed, in the forms `[text](url)` and `[text][label]`. There is no exception for a reference list.
- "95% CI", "p < 0.05", "30-seed" and dates: use a claim, or code format for a setting.

- Common HTML codes such as `&nbsp;` and `&ndash;` are read as their characters. For others, type the character.
- Headings use `#`, not `<h2>`. A settings block (`---`) at the top is refused, because an abstract in it would not be read.
- Write "aureus" with its full first name; "S. aureus" is split. Write a subtraction between two values with units in words.

### Not caught

- Number words such as "thirty"; counts that look like a year ("of 2000 runs"), a name ("P-212") or a citation ("[10, 20]"); numbers in link text.
- Two sentences joined by an initial-like letter after an unlisted word.
- The lowest or highest value in a list: a path cannot ask for it, so "the lowest q is 0.48" needs that value stored in the results.
- A wrong fact without a number or strong word, such as "tests use Jest", outside the abstract, results and conclusion, or in the rest of a sentence there that names a claim or is marked `no-claim`. A person has to register it as a claim.
- A code claim whose `text` says something else than its test shows, and two claims that contradict each other from different sources.
- A sentence after a bracketed one that ends in "etc.)", "et al.)" or "U.S.)": the two are read as one. A code block that contains an indented closing mark may hide the text after it.
- Text hidden by HTML or CSS, such as `<span hidden>`.
- A sentence that turns a claim around without a negation right before its words ("it is not true that ...").
- A `scale` that turns a fall into a rise, and a misspelled filter value that matches nothing and so counts 0. A person has to see these.

## claims.json: `{ "claims": [ ... ] }`

A field that is not listed for its type is an error.

| Field | For | Meaning |
|---|---|---|
| `id` | all | unique, `[a-z0-9_.-]+` |
| `type` | all | `result`, `code`, `citation`, `scope`, `judgement` |
| `text` | all | the wording used in the paper, may contain `{{id}}` but needs words too |
| `source` | result | JSON file inside the repository, relative path |
| `value` | result | path in that file: `observedSignificant`, `metrics.length`, `metrics[path=nations.USA.gdp].mean`, `metrics[significantFDR=true].length` |
| `expect` | result | required: `== != < <= > >=` and a number, or `$` and a second path in the same file (`== $metrics.length`). Applies to the saved value, before `scale` and `format` |
| `scale`, `format` | result | multiplier; `integer`, `fixed:N` or `percent:N`, with thousands separators. `percent` multiplies by 100 and adds "%". Default: integer; a value that is not whole is then an error, and so is any value that would be rounded to 0 |
| `test` | code | `{ "file": "src/x.test.ts", "name": "full test title" }`: the title alone, or with all its describe titles before it, joined by a space or " > ". It must be a plain string: no `${...}`, and no `it.each` title with `%s` or `$name`. Skipped, todo and expected-to-fail tests do not count |
| `reviewer` | citation, scope, judgement | `{ "name": "...", "date": "YYYY-MM-DD" }`, a person and not an AI. Known AI names and words such as "N/A" are refused; the list cannot be complete, and a person whose real name is refused has to sign with another form of it. A date in the future is refused |
| `limits` | any | free text |

Quantity words in the `text` of a result claim must agree with the value: "none", "no" and "zero" need `== 0`; "one", "exactly one" and "a single" need `== 1`; "not one" and "not a single" need `== 0`. "At least one", "more than one" and the like are refused. The rule must be written literally: `< 1` is refused. Compounds such as "one-sided" are free. A filter on a field that an entry lacks, or with a value of the wrong kind, is `bad-value` and not a count of 0.

## Result

`checkPaper({ source, claims, root, testResults? })` takes `claims` as the array or as the whole parsed file, and returns `{ ok, claims: [{ id, status, detail }], problems: [{ code, message, line?, claimId? }], rendered }` and never throws on bad input.

- Status: `supported`, `contradicted`, `not-checked`, `needs-person`. A code claim is `not-checked` until `testResults` (`Record<"file::name", boolean>`) covers it. A citation is `not-checked` until layer D exists, reviewer or not. Scope and judgement claims without a reviewer are `needs-person`, which is no problem outside a release; an invalid reviewer is `bad-reviewer`.
- `ok` is true when there is no problem and no contradicted claim. `rendered` is the paper with values filled in and claim comments removed, or `null` when not `ok`.
- Codes: `bad-claims-file`, `bad-claim`, `duplicate-claim`, `unknown-claim`, `unused-claim`, `bad-source`, `bad-value`, `contradicted`, `quantity-word`, `bad-reviewer`, `missing-test`, `hand-typed-number`, `untagged-sentence`, `strong-word`, `text-mismatch`, `bad-placeholder`. The last one also covers claim comments that are mistyped or follow no sentence, comments that are never closed, and code blocks whose end is unclear.

## Command

`npx tsx scripts/check-claims.ts <paper.md> <claims.json> [--run-tests] [--release] [--out=file]` prints one line per claim and problem. Exit 0 if `ok`, 1 if not, 2 for wrong use. `--run-tests` runs the named tests with Vitest, unless an entry is faulty. A test may rewrite saved results; the files that claims use are put back afterwards, but not if you interrupt the run, so check `git status` then. `--release` also fails unless every claim is supported. `--out` writes the rendered paper only on exit 0.

## Case files

`src/paper/fixtures/cases/*.json`: arrays of `{ "name", "source", "claims", "expect": "pass" | "fail", "code"?, "why" }`. `claims` is the array of entries. Results for cases are in `src/paper/fixtures/results.json`; `root` is the repository root. `pass` means `ok` is true.
