# Paper claim check

**Status, 2026-12-24: layers A and B are built and not yet part of CI. Layers C and D are not built.** The exact rules are in [src/paper/README.md](../../src/paper/README.md), and where they differ from this note, they win. This is about checking claims. The Kronos paper itself is still on hold, and no manuscript was changed.

## 1. Goal

No paper leaves this repository with a claim that nobody can trace, that its evidence contradicts, or that its evidence is too weak to carry.

The check can show that a claim matches our code and our saved results. **It cannot show that the model matches the real world or that an experiment was well designed.** Those stay with people.

## 2. Why a new check is needed

The [claim audit of 2026-09-07](../CLAIM-AUDIT-2026-09-07.md) was done by hand and marked all 17 claims as supported. `verify-facts` looks for three required figures and six banned ones, in one draft only. A trial on 2026-12-24 compared two drafts with the saved results and the code: the one `verify-facts` reads ("old", last changed 2026-08-31) and [the newest](<../papers/jamia-2026-kronos-engine(7).md>) ("new", committed 2026-11-19, after the audit).

| Problem | Evidence | Drafts | Layer |
|---|---|---|---|
| P-004 has 212 metrics, 14 significant | The saved summary has 199 and 6; it was replaced on 2026-09-01 | old | A |
| The lowest P-004 q is 0.198 | It is 0.48 | both | A |
| "None" of the P-003 metrics survives correction; the next sentence names one that does | One survives | both | A |
| One world tick is one day | One tick is one year in geopolitics and climate. The other sectors add a year only every 3 (economy, energy), 5 (technology) or 10 (demographics) ticks, so their calendars drift apart | both | B |
| Tests use Jest | They use Vitest | old | B |
| The nine GDP outcomes come from 30 seeds | Each has 53 or 54 values: the economy and geopolitics sectors both store GDP, and the statistics pool the two | both | C |
| Three references, listed below | No match in Crossref or PubMed | both | D |

**Double counting.** In the saved runs, 18 of 1,233 P-003 metrics and 19 of 199 P-004 metrics are reported by two sectors in the same run: every nation's GDP and war count. This is an error in the analysis, not only in the text:
- **War counts** are the same number stored twice, so their p-values come out too small.
- **GDP** is two different numbers. In P-003 the average change is up in the economy sector and down in the geopolitics sector, for all nine nations. Mixing them made every GDP p-value larger. With one sector at a time none is significant either; the lowest p is about 0.10 before correction. A paper has to say which GDP it means.

The doubled war counts produced a false finding this week, "more wars involving the USA with less CO2", which rested on 5 seeds counted twice.

**The three references.** PubMed finds a real reference from the same list when searched by author, journal and year, but not these:
- Gatewood et al., "The effect of war on healthcare: a review", Mil Med 2020;185(Suppl 1):170-175;
- Kannampallil and Abraham, "Simulation in health informatics", JAMIA 2019;26(10):945-947;
- Meyer et al., "Simulation of clinical workflows: a systematic review", Appl Clin Inform 2020;11(3):487-498. Page 487 of that issue starts a different article, on drug interaction alerts.

They may not exist. A person should look at the journals' own sites before deciding.

## 3. How it works

**The paper is written with placeholders instead of numbers.** `paper/paper.src.md` says `{{p003.metrics}} metrics`, and a build step fills in the value. A number typed by hand fails the check unless it is in a short list of allowed cases such as years and section numbers.

**Every claim has an entry in `paper/claims.json`:**

```json
{
  "id": "p003.survive_fdr",
  "text": "One of {{p003.metrics}} metrics survives BH-FDR.",
  "type": "result",
  "source": "experiment-results/wwii-counterfactual/p003-calibrated-summary.json",
  "value": "observedSignificantFDR",
  "expect": "== 1",
  "limits": "Mechanical: the intervention removes this war."
}
```

| Type | Example | Evidence it needs |
|---|---|---|
| result | "19 of 1,233 are significant" | a field in a saved result, and a rule |
| code | "one tick is one year in geopolitics and climate" | a named test that fails if it stops being true |
| citation | "recessions raise admissions [1]" | a DOI or official URL, and the passage that supports the sentence |
| scope | "not calibrated against real hospitals" | a named reviewer |
| judgement | "a useful tool for administrators" | a named reviewer, and wording that shows it is an opinion |

Every sentence in the abstract, results and conclusion must name its claim or be marked as making none. Words such as "none", "all", "only", "first", "validated" and "proves" always need a claim, because a check on numbers alone misses them.

## 4. Four layers

**A. Text against saved results.** Fills in the numbers and applies the rules. Also fails on an unused or missing entry, or on two entries with the same id. Entries that contradict each other are left to the reviewer. Takes seconds.

**B. Code claims.** Runs the test named in each entry.

**C. Results against a rerun.** Every result used in the paper needs a manifest with the Kronos commit, the Deers Rock commit, seeds, settings (including the emission factor) and file hashes. Today only Phase F, the Vultr runs and one pilot record commits; P-003 and P-004 do not. This layer:
- reruns the experiments on Kaggle and compares every value;
- fails if the result was made with code that has since changed, unless the entry says why that is acceptable. P-004 is a ready example: the saved summary has 199 metrics, the current code gives 196, and `reproduce.ts` still quotes 212;
- checks the statistics: one value per seed (counted per sector, because a metric with few differing seeds can hide a doubled sample), seeds without a difference counted, the correction applied to the stated family of tests, and outcomes that match the ones fixed before the run.

**D. Citations and wording.** Looks up each reference by DOI, then in Crossref and PubMed, and compares title, authors, year and pages. "Not found" means a person must look, not that the paper is fake: during the trial, Crossref's search also missed two real papers that a DOI lookup then found. A reviewer who did not write the paper then reads each claim beside its evidence and answers one question: does the text say more than the evidence does?

## 5. When it runs

| When | Layers |
|---|---|
| Every pull request | A and B |
| Before a submission or a public release | A to D, all from one commit |

The result is a report listing each claim as **supported**, **contradicted**, **not checked** or **needs a person**. The release step refuses to build a submission file while any claim is contradicted or not checked. Claims that need a person need a name and a date. An AI reviewer's opinion never counts as that person.

## 6. Testing the check itself

A check that never fails proves nothing, so it has its own tests:
1. The rows in section 2 become test cases. All must be caught. Done for the P-004 counts and the P-003 contradiction. The tick length now has a test that a claim can name, but the wrong sentence, the lowest q and the Jest row are not caught without help (see the README), and the last two rows wait for layers C and D.
2. Copies of a correct paper with one planted error each: a changed digit, a flipped sign, "one" changed to "none", an old result file, a doubled sample and an invented reference. All must be caught.
3. A correct paper must pass, so that nobody learns to ignore the check.

## 7. Limits

- It checks only what someone registered. The sentence rule and the word list reduce this gap and do not close it.
- A wrong rule in `claims.json` passes. Section 6 and the reviewer are the protection.
- Reproducing a number shows that it is stable, not that it is right. The CO2 defect was perfectly reproducible.
- Whether a citation supports a sentence is a judgement.

## 8. Build order

1. Layers A and B with the tests in section 6, using the old draft only as test material.
2. Manifests, the rerun and the statistics checks. **The pooled samples in P-003 and P-004 come first**, because they affect saved results. Correcting it means a new analysis next to the old one, not an overwrite.
3. The citation lookup, the review form and the release step.

The old `verify-facts` paper check stays until step 1 replaces it. Nothing here needs the paper to be reopened.
