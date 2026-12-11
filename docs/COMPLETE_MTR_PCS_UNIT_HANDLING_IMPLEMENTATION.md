# MTR / PCS unit handling across the MES

Date: 11 Dec 2026.

- **Branch:** `feature/line-unit-correction`, from `main` at `a53ebd4`.
- **Status:** implemented and tested on the test database, then committed and pushed to `main` at the owner's instruction (Amplify deploys `main`). No migration is needed.
- **Database:** no schema change and no migration.

In this document, **Verified** means a command or test was run and its result is stated. **Not done** and **Known limitation** are stated wherever they apply.

## 1. Decision taken

The owner chose **"line unit + correction"**.

1. Every received line carries one unit, MTR or PCS. Every quantity on that line is stored in that unit:
   - received, taken in, completed or processed
   - inspected, passed, rejected, rework
   - defective, HOLD, transferred, pending
2. The fixed unit label beside each entered quantity is replaced by an **MTR | PCS switch** that shows the line's unit.
3. **While nothing has been recorded on the line**, the user can switch it to the other unit (for example a cut that was entered as MTR but counted in pieces).
   - The change is confirmed and saved on the server.
   - It is audited.
   - The number is never converted: 15 MTR becomes 15 PCS.
4. **Once anything is recorded**, the switch is locked, and the server refuses a change with a clear message. "Anything" means:
   - any quantity
   - a HOLD, even one already released
   - an inspection
   - a Recutting allocation
   - a transfer
   - stitched output
   - a line made from this one
5. MTR and PCS are never added, compared or converted.

Two options were considered and not chosen:

- **Two balances per line:** separate MTR and PCS balances on every line. This needs new per-unit tables and a rewrite of transfers, challans, QC, HOLD, inventory and reports.
- **Display only:** show the switch, but never allow a change.

## 2. Departments audited

Every quantity screen and API was reviewed, by hand and by a read-only code sweep over 111 files.

| Department / area | How units work (Verified by reading code) | Changed here |
|---|---|---|
| Programming (production sheet) | Average section unit required; MTR and PCS totals split. Invented average (see section 9, L2). | Programming → Store challan header (section 4.4) |
| Fabric Store inward, outward, stock, GRN | Unit chosen per batch or inward; tiles and Total Stock split by unit. | No |
| Challans (create, receive, print, Excel) | Every line has its own unit; MIXED headers total per line. | Whole-pieces rule on create |
| Dyeing | Order carries `uom`; incoming shows MTR / PCS. | No (see L4) |
| QC1 (Dyeing QC) | Inspection in each line's unit. | Whole-pieces rule |
| Embroidery, Thread Cutting, Washing | Generic engine; one unit per line. | Switch and correction; whole pieces |
| QC2, QC3 | Inspections in the line's unit. | Switch and correction; whole pieces |
| Recutting | The line has a unit; each allocation chooses its cut unit (MTR / PCS). The Stitching challan keeps the cut unit. | Correction; whole pieces |
| Stitching | Cutting line in its own unit; stitched garments recorded apart in PCS (`StitchedOutputRecord`). | Switch and correction; whole pieces |
| Finishing, Steam Press, Final QC | Finished garments, PCS by rule; proven legacy MTR lines only (`legacy-metre.mjs`). | No; the unit stays fixed by rule |
| Inventory and packing | PCS; legacy MTR records held apart, never packed. | No |
| HOLD | HOLD unit must equal the line's unit; per-unit totals. | Whole pieces on place and release |
| Defective shelf, shrinkage | Record unit stored per row. | No |
| Reports, Excel, print | Per-unit columns and totals; MIXED handled. | No (see L3) |

## 3. Fixed-unit assumptions found

Findings were checked against the code. Each is fixed here or listed as a known limitation.

| Finding | Where | Outcome |
|---|---|---|
| Fixed unit text beside Taken in, Completed and Defective (Stitching and production drawer), Processed quantity (Embroidery, Thread Cutting, Washing), QC inspection and decision inputs | `WorkProcess.tsx`, `WorkInspection.tsx`, `QcDecisionEditor.tsx` | **Fixed:** MTR \| PCS switch. It showed the line's unit, not a hard-coded MTR, but could not be changed. |
| Fractional PCS accepted when saving production, processing, inspection, receipts, transfers, HOLD and release, Recutting allocation, cut and dispatch, QC1 inspection, and challan create | `work-items.mjs`, `holds.mjs`, `recutting.mjs`, `qc1-inspection.mjs`, `api/challans/route.ts` | **Fixed:** whole pieces required (section 5) |
| Programming → Store challan saved the sheet's **piece count** as header In/Out under the **lines' unit** (for example 500 pieces stored as "500 MTR"), and department stock preferred that header figure | `app/my-work/issue-challan/page.tsx`, `api/departments/stock/route.ts` | **Fixed:** header figures sent only when their unit equals the lines'; otherwise totals come from the lines |
| A save could be read in a new unit if the line was corrected meanwhile (found by the concurrency test) | `work-items-server.ts` | **Fixed:** saves and inspections send the unit shown; refused (409) on mismatch; also in the compare-and-swap condition |
| A line with no unit counted as MTR in `totalsByUnit` (37 callers), as PCS in production history, and in a few stock fallbacks | `lib/challan-units.mjs:105` and others | **Known limitation L1** |
| Invented fabric average (1.25 or 1.0 m per piece) when none was entered | production sheet route and page, `fabric-availability.ts` | **Known limitation L2** |
| Recutting `maxConverted`: a cut in the other unit is capped by plausible metres per piece | `lib/recutting.mjs` | **Kept.** An existing sanity limit that refuses typing errors; nothing is converted or stored. |
| Recutting → Stitching line sent in the other unit closes the allocation's remaining balance | `lib/recutting.mjs` `stitchingLineUse` | **Kept.** Documented existing rule: the line carries its own figure in its own unit, never a conversion. |

## 4. What changed and where

All paths are under `frontend/src/` except this document.

| File | Change |
|---|---|
| `lib/unit-correction.mjs` (new) | The rule: `unitCorrectionCheck`, `departmentAllowsUnitCorrection` / `unitCorrectionAllowedFor` (Finishing, Steam Press, Final QC and Inventory keep their unit), `correctedFromUnit`, `unitMismatchError`. |
| `lib/work-items-server.ts` | New handler `correctUnit` (PATCH `items/:id/unit`). Saves and inspections refuse figures entered in a unit the line no longer has. Receipts pass the line's unit for the whole-pieces check. |
| `app/api/{embroidery,thread-cutting,qc2,washing,qcwashing,recutting,stitching}/items/[id]/unit/route.ts` (new) | One route per department that may correct a unit. Finishing, Steam Press and Final QC have none. |
| `lib/recutting-server.ts` | Recutting exposes `correctUnit`. |
| `lib/work-items.mjs` | `wholePiecesError`; whole-pieces checks in receipt, processing, production take-in and defective, inspection and transfer. |
| `lib/holds.mjs` | Whole pieces on HOLD place and release. |
| `lib/recutting.mjs` | Whole pieces on allocation, cut and Stitching dispatch. |
| `lib/qc1-inspection.mjs` | Whole pieces on QC1 inspection of PCS lines. |
| `app/api/challans/route.ts` | Whole pieces on PCS challan lines. |
| `app/my-work/issue-challan/page.tsx` | Header In/Out only when in the lines' unit (section 3). |
| `components/common/UnitSwitch.tsx` (new) | The MTR \| PCS control: selected state, disabled state with the reason as a tooltip, no icons. |
| `components/workflow/LineUnit.tsx` (new) | `useLineUnit`: the editable switch for the first quantity, display-only switches for the rest, the confirm panel, and the PCS whole-number input step. |
| `components/workflow/WorkProcess.tsx` | Switch beside Taken in, Defective and Completed (or Processed); confirm panel; "Issued as MTR; unit corrected" note; the save sends its unit. |
| `components/workflow/WorkInspection.tsx`, `QcDecisionEditor.tsx` | Switch beside inspection, outcome, batch and decision quantities; outcome row stacks below 640 px; the inspection sends its unit. |

### 4.1 Correction, step by step (server)

1. Reject departments whose lines keep their unit (403 / 409).
2. In one transaction, lock the line row first, the same way a HOLD does, then re-read the line.
3. Count the line's HOLD records (any status), stitched-output records and lines made from it.
4. Apply `unitCorrectionCheck`.
5. Update `uom` with a compare-and-swap on the old unit and `RECEIVED` status.
6. Write an `AuditLog` row `<DEPT>_UNIT_CORRECTED` with:
   - before: unit, quantities, incoming challan line
   - after: unit, quantities, reason, `converted: false`

Asking for the unit the line already has returns `unchanged: true`, so a double click or retry is harmless.

A HOLD, save, inspection or allocation made at the same moment either finishes first, and the correction sees it and refuses, or waits for the lock and then fails its own `updatedAt` / unit guard.

### 4.2 What correction does not touch

- **The incoming challan line keeps the unit it was issued in.** It is a historical document. The screen shows "Issued as MTR; unit corrected" when the two differ.
- **The Recutting allocation's figures** in its cut unit.
- **Any earlier record.**

## 5. Quantity and validation rules

- **One unit per line.** Every balance is computed within the line's own unit.
- **No conversions.** Units are never added, subtracted, compared or converted. Totals across lines are per unit, and MIXED challans total per line.
- **Whole pieces.** Any newly entered PCS quantity must be a whole number. Exceptions, so older lines holding fractions can still be finished:
  - re-saving a figure already stored
  - entering exactly what is left on a line
  - receiving exactly what was dispatched

  MTR accepts decimals.
- **Unit stays with its figures.** A save or inspection carries the unit it was entered in; if the line's unit has changed since, it is refused (409) and nothing is stored.
- **Existing rules are unchanged:** no negatives, over-receipt, over-transfer, over-HOLD or over-release, idempotent replays, and compare-and-swap guards.
- **Stitched garments stay PCS.** They are recorded apart from the cutting quantity (Stitched PCS) and are never computed from MTR.

## 6. Database and historical data

- **No schema change and no migration.** The correction uses the existing `uom` column and `AuditLog`.
- **No existing row is rewritten.** No unit is backfilled or guessed.
- **Production database: not touched in this phase.**

## 7. Test results

All database tests ran on `mes_test` through the real login and API. The production build ran on port 3102 with `DATABASE_URL` set to the test database.

| Suite | Result |
|---|---|
| Type-check (`tsc --noEmit`) | Pass |
| Unit tests (`node --test`, all files in this worktree) | 79 of 80 |
| Unit-correction and whole-pieces unit tests (`lib/unit-correction.test.mjs`) | 15 of 15 |
| **Unit correction API test** (`api-unit-correction-tests.cjs`), two clean runs | **24 of 24** |
| Legacy MTR chain API test | 41 of 41 |
| Regression API test (62 endpoints of 14 departments, guards, login) | 14 of 14 |
| Browser: login and legacy MTR | 12 of 12 |
| **Browser: unit switch** (`browser-unit-switch.mjs`) | **12 of 12** |

About the unit tests:

- The one failure is `main`'s own `reports/fabric-store-workbook.test.mjs`. It imports a `.ts` file through the `@/` alias, which `node --test` cannot resolve; it fails the same way on `main`.
- The worktree has fewer test files than the main folder because `.gitignore` excludes `*.test.*`. `unit-correction.test.mjs` is therefore not committed with the code, which is the existing repository policy.

**Unit correction API test** covers:

- MTR → PCS correction keeps 15 as 15, and the challan line stays MTR.
- The correction is audited once, with `converted=false` and the reason.
- A repeat request is unchanged; KG is refused.
- After correction:
  - fractional take-in is refused
  - 5 taken / 3 completed are stored in PCS, including the production transaction
  - the unit is then locked (409)
- Refused cases:
  - 15.5 MTR → PCS (400)
  - a second quantity already in PCS (409)
  - a line not yet received (409)
  - another department (403), and no session (401)
  - the Finishing route, which doesn't exist (404); a Finishing line stays PCS
  - a line of another department through the Stitching route (404)
- HOLD placed and released → unit locked.
- **Concurrency:** a correction and a save at the same moment leave exactly one winner and never a figure in the wrong unit (correction 200, save 409, in both runs). A stale MTR save on a PCS line is refused.
- Embroidery correction works through its own route.
- QC2:
  - a fractional PCS inspection is refused
  - a whole inspection is recorded
  - the unit is locked afterwards

**Browser unit switch test** covers:

- A locked line shows MTR selected and PCS disabled, with the reason.
- On a fresh line, only the first switch is selectable, and the inputs are blank.
- Choosing PCS asks for confirmation ("15 MTR becomes 15 PCS. The number is not converted.") and saves nothing until confirmed.
- After confirming, the database holds PCS; reopening restores it and shows "Issued as MTR; unit corrected"; PCS inputs use step 1.
- At 320 px and 768 px: no horizontal overflow, switches fully visible, inputs at least 60 px wide.

Screenshots are in the scratchpad `shots` folder (`unit-switch-*`, `fields-*`).

**Not done:**

- A full new-data run from Programming to Inventory.
- Tests of Dyeing and Fabric Store screens beyond the regression read checks.
- Print and Excel layouts. No print or export code changed; their per-unit columns were reviewed in code only.

## 8. Build

`npm run build` in `frontend/` (the Amplify build command) with the test-database URL and `SKIP_AUTO_MIGRATIONS=1`: **exit 0, "Compiled successfully"**. The build rewrites absolute paths inside the generated Prisma client and `next-env.d.ts`; those changes were restored and are not part of this work.

## 9. Known limitations

- **L1. Lines with no unit recorded.**
  - Older rows with no unit are counted as MTR by `totalsByUnit` (`lib/challan-units.mjs:105`, 37 callers), as PCS by production history, and as MTR by a few stock fallbacks.
  - New lines cannot be created without a unit.
  - Fixing this means an "unknown unit" bucket on every dashboard that prints these totals. That is a separate, display-wide change.
- **L2. Programming invents a fabric average.** When none is entered, it uses 1.25 or 1.0 m per piece and stores the resulting required MTR on the sheet (production-sheet route and page, `fabric-availability.ts`). It conflicts with "never use an assumed average". Changing it alters how sheets are created and how Fabric Store checks availability, so it needs a business decision.
- **L3. Some fields are still single-unit.**
  - Department stock summary fields, the QC1 dashboard API's plain KPI numbers, and `targetQuantity` filled from metre sums are single-unit or first-line figures.
  - The screens use the per-unit fields; other readers of those APIs could misread them.
  - PCS is displayed with 0 decimals, which hides an older fractional value.
- **L4. Not covered by the switch and correction:**
  - **Dyeing orders** (`DyeingOrder.uom`; the unit can fall back to the sheet's `quantityMeasurement`)
  - **QC1** (challan-line inspection)
  - **Fabric Store** (unit chosen at inward)

  Their units are chosen at entry or come from the challan line.
- **L5. Finishing, Steam Press, Final QC and Inventory never change unit.** This is the established PCS finished-garment rule.
- **L6. The switch can't see HOLD history.** It shows a released HOLD's line as changeable; the server refuses and the confirm panel shows why. Active HOLDs, inspections, allocations and transfers are seen by the switch.
- **L7. A corrected line differs from its upstream record.** It shows a different unit from its incoming challan line and its Recutting allocation. This is by design: history is not rewritten, the audit log records the change, and the screen notes it.

## 10. Manual verification checklist

1. Stitching, a freshly received line: the MTR | PCS switch is beside Taken in, Defective and Completed, with the line's unit selected.
2. Choose the other unit, read the confirmation, add a reason, then confirm. The line shows the new unit and "Issued as …; unit corrected", and the quantity is unchanged.
3. Enter a take-in. Reopen: the switch is locked, and hovering shows the reason.
4. On a PCS line, enter 2.5: refused, "whole number of pieces".
5. QC2 / QC3: the switch is beside the inspected quantity, and Pass / Reject / Rework show the same unit.
6. Finishing and Steam Press: no unit change offered; PCS garments are unchanged.
7. Programming → Store challan for a sheet whose fabric is in MTR: Store stock shows the lines' metres, not the sheet's pieces as metres.
8. The audit log has `<DEPT>_UNIT_CORRECTED` with before and after values.

## 11. Answers to the brief's eight questions

1. **Are both MTR and PCS supported throughout all applicable departments?**
   - Yes, as one unit per line: every quantity is stored and validated in its line's unit, and the unit can be corrected in Embroidery, Thread Cutting, QC2, Washing, QC3, Recutting and Stitching before work starts.
   - Finishing, Steam Press, Final QC and Inventory stay PCS by rule.
   - Dyeing, QC1 and Fabric Store take the unit at entry (L4).
2. **Can Recutting send cutting material to Stitching without forced PCS conversion?** Yes. This was already the case and is re-tested: the cut unit is chosen per allocation, and the challan line keeps it.
3. **Can Stitching receive and process both MTR and PCS?** Yes. Each line in its own unit, correctable before work starts.
4. **Can users select the correct unit during inspection and work processing?** Yes, before anything is recorded on the line. Afterwards the unit is locked, by the chosen design.
5. **Are stitched garment outputs tracked independently from cutting input?** Yes: Stitched PCS records, never derived from MTR.
6. **Are HOLD, QC, defective and challan balances unit-safe?** Yes, per line and per unit. Whole pieces are now enforced, and figures entered in one unit are never read in another.
7. **Are reports and exports unit-correct?** For lines with a unit, yes: they total per unit, reviewed in code and not changed here. Older lines without a unit and some single-unit API fields are exceptions (L1, L3).
8. **Are historical production records unchanged?** Yes. No row was rewritten, no unit backfilled, and the issued challan lines keep their unit.
