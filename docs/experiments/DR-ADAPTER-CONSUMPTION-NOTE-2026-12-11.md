# Deers Rock Adapter Consumption: Answers and Persistence Finding

**Date:** 2026-12-11
**Status:** NOTE ONLY. No production change, no frozen artifact modified, no experiment rerun, no P-002 decision taken.
**Companions:** `P-002-DECISION-BRIEF.md`, `P-002-IMPLEMENTATION-RECONCILIATION.md`, `KRONOS-DR-INTERFACE-SPECIFICATION.md` (all unmodified)

Evidence tags follow the P-002 brief: **[DOC]** documented, **[OBS]** observed in code, **[INF]** inference, **[UNK]** unknown.

---

## 1. Source and verification

The Deers Rock (DR) session answered four questions about how DR consumes the Kronos adapter. Its answers refer to DR branch `epic-x-international`, HEAD `c9ffdd7` (docs only). The consumers it names were last changed in Phase E (`f53f210`, 2026-09-04; `5884ba3`).

Kronos session checks against `Deers-Rock/dist/engine/*.js`, the build the adapter imports:

| Claim | Checked in `dist` | Result |
|---|---|---|
| `baseAdmit = floor(rng*3)+1`, admission rate default 2.0 | `markov.js:84-87` | matches |
| macro mapping accepts only `natural-disaster` and `mass-casualty` | `scenario.js:4-5` | matches |
| fixed macro-disaster severity 0.6 | `scenario.js:126-127` | matches |
| event payload keys `multiplier`, `modifier`, `pressure`, `disasterType` | adapter `deers-rock-adapter.ts:301-310`, DR `world.js:313-330` | match |

**Not verified:** whether `dist` is a complete build of current `src`. The relevant files in `dist` date from 2026-10-09 while `src/engine/markov.ts` was edited 2026-11-16. The lines compared agree, but the whole build was not compared.

---

## 2. DR answers (DR session's account; items marked ✓ were re-checked in `dist` above)

### Q1. `admissionMultiplier`
- **Correction to the P-002 brief and reconciliation:** `baseAdmit` is `{1,2,3}`, not `{0,1,2}`. ✓
- Formula: `toAdmit = min(freeBeds, max(1, floor(baseAdmit × multiplier × admissionRate)))`, where `admissionRate` is env `DR_ADMISSION_RATE`, default 2.0. ✓
- At the default rate: m=1.0 gives 2/4/6 admits per tick, m=1.5 gives 3/6/9, m=2.0 gives 4/8/12. The response is an integer staircase finer than the brief described, still stepped. With `DR_ADMISSION_RATE=1.0` the brief's picture is closer (m=1.0 gives 1/2/3).
- Values below 1.0 are accepted (no clamp or validation). The `max(1, ...)` floor means at least 1 admit per tick, never zero.
- The multiplier is applied multiplicatively and **replaces** the previous value; it does not compound.
- Intent **[UNK]:** DR found no document stating the staircase was designed. It reads as a side effect of integer flooring. The minimum of 1 is deliberate (code comment "Epic I M1.4 throughput balance").

### Q2. `activeDisasterType`
- DR stores the raw string. The mapping accepts only `natural-disaster` (earthquake) and `mass-casualty` (mass_casualty). ✓
- Any other string, including `pandemic` and `earthquake`, is a silent no-op and **also suppresses DR's own random scenario spawning**, because that branch runs only when the macro value is unset.
- Five scenario types (forest_fire, sunken_ship, pandemic, industrial_accident, tsunami) have no category route.
- The in-code framing is a category contract. Whether that is the intended long-term design **[UNK]**; nothing says it is frozen.
- DR's productization notes say no public trigger exists for other scenarios (`docs/productization/PHASE-G1-G2-REPORT.md` A-3).

### Q3. Severity
- Macro-disaster severity is fixed at 0.6, deliberately (deterministic, no RNG draw); duration is the scenario midpoint. ✓
- A caller-supplied severity is **not accepted**: the `active_disaster` event reads only `disasterType`.
- DR's native random spawns use severity 0.3 + rng×0.7 on a 0 to 1 scale.
- Adding a severity field is a DR-side change touching determinism gates; DR treats it as a request to the DR owner.

### Q4. Primary output
- No DR document designates a primary output. The nearest calibration anchor is bed occupancy (BOR 70 to 85% via `DR_ADMISSION_RATE`, `docs/benchmarks/calibration-benchmarks.md`). This is DR's reading, not a stated design position.

---

## 3. Persistence finding (Kronos session, from code reading; not executed)

**Observation [OBS].** The adapter schedules a macro event to DR only when a value differs from baseline:

```
multiplier   scheduled only if  admissionMultiplier !== 1.0        (adapter:300)
staff        scheduled only if  staffAvailabilityModifier < 1.0    (adapter:303)
supply       scheduled only if  supplyChainPressure > 0            (adapter:306)
disaster     scheduled only if  activeDisasterType is set          (adapter:309)
```

DR stores each value in state when the event arrives and keeps it until another event overwrites it. In `dist`, the macro fields are initialised in `state-store.js:130-133` (1.0, 0, undefined) and written by the `world.js` handlers (`:315`, `:325`, `:330`); no other writer was found in the engine.

**Inference [INF].** Once a world event raises the multiplier, adds supply pressure, or sets a disaster, the adapter never sends the return to baseline. DR keeps the last non-baseline value for the remainder of the run, even after the macro condition has passed. Per the DR session, a retained disaster value also makes DR start a fresh scenario each time the previous one ends and the engine is idle (`scenario.ts:163-183`).

**Not verified:** this was not confirmed by running the adapter against DR. The staff modifier follows the same scheduling pattern; its DR-side storage was not separately traced.

**Why it matters.** Frozen Phase F and diagnostic results assumed the hospital tracks daily macro conditions. If the persistence behavior holds, the hospital input is a ratchet, not a tracking signal. This would need to be measured before it is relied on, and it is not yet part of any P-002 decision.

---

## 4. Effect on P-002 decisions (information only; no option is selected)

| Decision | What this note adds |
|---|---|
| D1 admission multiplier | The "× 2.5" example is reachable by DR's arithmetic. The adapter ceiling (2.3) and ordinary value (1.3) are unchanged. DR's `baseAdmit` range and default admission rate differ from the brief's description. |
| D2 disaster vocabulary | DR implements a two-category contract. Naming scenario types directly requires a DR change. Unknown strings freeze DR's own scenario engine. |
| D3 severity | Transmitting severity requires a DR change. The fixed 0.6 is deliberate on the DR side. |
| D4 primary endpoint | DR offers no ranking; the choice stays with the owner. |
| New | Persistence of non-baseline values is not in the brief. The brief's own Jev review noted possible missing decisions. |

---

## 5. Not done

No adapter or DR change, no Phase F rerun, no experiment, no edit to the P-002 brief or reconciliation, no manuscript change.
