# Stitched Clothes Workflow: Implementation

Scope: Recutting → Stitching → Finishing → Steam Press. Cutting material is received in its own unit (MTR or PCS). Stitched garments are recorded and sent in PCS, tracked separately from the cutting quantity. Nothing was committed, pushed or deployed.

**Status (11 Dec 2026):**

- Decision 8.1: option (a) approved and implemented.
- The production database was backed up, the backup was test-restored, and the migration was applied with approval at 09:23 UTC. The read-only rollout report was run. Results are in section 9.10.
- The application code is **not deployed** and awaits deployment approval (section 10).

The Stitching behaviour change is accepted: the cutting quantity stays unchanged, stitched output is recorded separately in PCS, existing work in progress needs a stitched PCS entry before it can go to Finishing, and MTR is never converted to PCS.

## 1. Separate input and output units

| Quantity | Field | Unit | Changed by stitched output? |
|---|---|---|---|
| Cutting material received | `receivedQuantity`, `uom` | MTR or PCS (as cut) | No |
| Stitched garments produced | `stitchedPieces` (new) | PCS | Yes, via `StitchedOutputRecord` |
| Stitched garments sent to Finishing | `stitchedSentPieces` (new) | PCS | Yes, on Stitched Clothes challans |

The cut quantity is never converted to pieces. `processedQuantity` and `transferredQuantity` keep their meaning in the line's own unit, and Stitching no longer uses them for garments.

## 2. Database changes

Schema: `packages/database/prisma/schema.prisma`

- `DepartmentWorkItem.stitchedPieces Float @default(0)`: garments stitched, PCS.
- `DepartmentWorkItem.stitchedSentPieces Float @default(0)`: garments already sent onward, PCS.
- `StitchedOutputRecord` (new, append-only): `workItemId`, `programId`, `garmentCategory`, `styleRef`, `quantityPcs`, `cumulativePcs`, `remarks`, `idempotencyKey` (unique), `recordedById`, `recordedAt`. One row per entry, so the trail keeps user and timestamp.
- `User.stitchedOutputsRecorded` and `Program.stitchedOutputRecords` back-relations.

Why a separate record and not just a field: each entry is kept, so partial and repeated stitching is auditable. The two counters on the work item are the running totals the transfer checks against.

Wipe plan (`frontend/src/lib/wipe-plan.mjs`): `stitchedOutputRecord` is deleted before `departmentWorkItem`. The report field list (`report-fields.mjs`) includes both new columns.

### 2.1 Regenerated Prisma client: which files are required

`packages/database/src/generated/client` is tracked in git. 19 files show as modified. Compared with a copy taken before regeneration:

| Files | What changed | Required? |
|---|---|---|
| `index.d.ts`, `index.js`, `edge.js`, `wasm.js`, `index-browser.js` | Model delegates and types for `StitchedOutputRecord` and the two new columns (4,041 / 30 / 30 / 30 / 20 lines, ignoring line endings) | **Yes.** The app cannot read or write the new table or columns without them. |
| `schema.prisma` (copy inside the client) | The new model and fields. It matches the repository schema except for the order of three back-relation lines in one model | **Yes.** It must match the client code generated with it. |
| `package.json` | Only the client's content-hash `name` | **Yes.** Comes with the regenerated client; harmless. |
| `client.js`, `default.js`, `query_engine_bg.js`, `wasm-edge-light-loader.mjs`, `wasm-worker-loader.mjs`, `runtime/*.js` (7 files) | Line endings only (CRLF ↔ LF); **zero** content differences | **No.** After the full `npm run build` in the rollout phase, these no longer show as modified. Only the 7 required files remain, in both `packages/database/src/generated/client` and the copy in `frontend/src/generated/client`, and the two copies are identical in content. |
| Query engine binaries (`.dll.node`, `.so.node`, `.wasm`) | Unchanged | Not part of the change. |

`packages/database/dist` is git-ignored and rebuilt by `npm run build`.

## 3. Migration

File: `packages/database/prisma/manual-migrations/20261211_stitched_output.sql`. Additive and re-runnable (`IF NOT EXISTS`). **Applied to production on 11 Dec 2026 at 09:23 UTC, with approval (section 9.10).** The file is unchanged since then; its header comment still says it is not applied. It is now also listed in `scripts/apply-appearance-migrations.js`. Production's `_manual_migrations` table has no row for it yet, because only the SQL file was approved, so the first run of that script will apply it once more. That run changes nothing, since every statement is `IF NOT EXISTS`, and records it.

- Adds the two columns with `DEFAULT 0 NOT NULL`. Existing rows read as "nothing stitched, nothing sent"; no data is rewritten.
- Creates `StitchedOutputRecord` with its indexes and foreign keys (`ON DELETE RESTRICT`).
- Does not backfill `stitchedPieces` from `processedQuantity`. Nothing is converted from metres.

### 3.1 Idempotency (verified)

Applying the file a second time succeeded and changed nothing: row counts and row checksums of every checked table were identical between the first and second application. `prisma migrate diff` from the migrated database to `schema.prisma` returned an empty migration, so there is no drift between the SQL file and the Prisma schema.

### 3.2 Rollback procedure

Choose by whether stitched output has been recorded since deployment.

**A. Application rollback (recommended in every case).** Redeploy the previous application version and leave the schema in place. This is safe because the change is additive. The previous Prisma client does not know the new columns or table, and Postgres fills the new columns with their default on insert. The startup schema check reports only tables and columns the client expects but cannot find, so extra ones do not trigger it. No data is lost: stitched records stay available if the change is re-deployed.

**B. Schema rollback (only if the schema itself must go).**

1. Confirm the previous application version is deployed (A), so nothing writes to the new objects.
2. Check whether any output has been recorded:

   ```sql
   SELECT COUNT(*) FROM "StitchedOutputRecord";
   SELECT COUNT(*) FROM "DepartmentWorkItem" WHERE "stitchedPieces" <> 0 OR "stitchedSentPieces" <> 0;
   ```

3. If either count is above zero, export them first. These rows are the only record of stitched garments and PCS sent to Finishing:

   ```sql
   COPY (SELECT * FROM "StitchedOutputRecord") TO STDOUT WITH CSV HEADER;
   COPY (SELECT id, "stitchedPieces", "stitchedSentPieces" FROM "DepartmentWorkItem"
         WHERE "stitchedPieces" <> 0 OR "stitchedSentPieces" <> 0) TO STDOUT WITH CSV HEADER;
   ```

   Stitched Clothes challans already issued (`STITCHING_TO_FINISHING`, PCS lines) and their Finishing lines remain valid without these objects. They are ordinary challans.

4. Run in one transaction:

   ```sql
   BEGIN;
   DROP TABLE IF EXISTS "StitchedOutputRecord";
   ALTER TABLE "DepartmentWorkItem" DROP COLUMN IF EXISTS "stitchedSentPieces";
   ALTER TABLE "DepartmentWorkItem" DROP COLUMN IF EXISTS "stitchedPieces";
   COMMIT;
   ```

Verified on the disposable database: after B.4, every table's row count and row checksum matched the pre-migration snapshot exactly. Re-applying the migration afterwards succeeded.

## 4. API changes

| Route | Change |
|---|---|
| `POST /api/stitching/items/:id/stitched-output` | New. Body `{ quantity, remarks?, idempotencyKey? }`. Records one entry, returns the item (201). |
| `POST /api/stitching/transfer-challans` | Stitching issues in PCS. The check uses `stitchedPieces - stitchedSentPieces`, not the processed quantity. Lines are PCS. |
| `GET /api/stitching/items?available=PASS` | Filter uses the stitched balance. |

Finishing and Steam Press routes are unchanged. Finishing now sends to Steam Press in PCS only (`passUnit`); see section 8.1.

Stitched output rules (`frontend/src/lib/stitched-clothes.mjs`):

- Whole positive PCS only. A blank entry is an error, never zero.
- Refused for a line not yet received, a line fully transferred, or a line on HOLD.
- For lines received in PCS, the cumulative total cannot exceed the received pieces.
- For lines received in MTR, no cap is applied. Metres are not converted to a garment count.
- Concurrency: the update is compare-and-swap on `stitchedPieces` and `heldQuantity`. A concurrent change returns 409.
- Duplicate submission: `idempotencyKey` is unique and scoped to the user. A repeat returns the original result.
- Audit: a `StitchedOutputRecord`, a `ProductionTransaction` (`STITCHING_STITCHED_OUTPUT`, unit PCS) and an `AuditLog` entry, all in one transaction.

Transfer rules (`validateStitchedTransferLines`): whole PCS per line, within available garments, repeated lines summed, HOLD refused.

Authorisation: all handlers go through `guarded()`, which requires the department permission. This is the same check every other department route uses.

## 5. Stitching → Finishing: Create Stitched Clothes Challan

- Stitching's issue screen is titled **Create Stitched Clothes Challan** (`flow.issueLabel`).
- Lines show PCS available (stitched minus sent). Quantities and totals are PCS. The incoming-challan picker totals the available quantity in PCS too.
- The MTR-blocking filter is off for this flow, because the piece count replaces the cut quantity.
- The challan is `STITCHING_TO_FINISHING`, with lines in `PCS` and `garmentCategory` / `styleRef` carried through. It keeps `parentChallanId` and each line's `sourceChallanItemId`, so it traces back to the Recutting challan and the Production Sheet.
- The printed challan adds a **Garment totals (PCS)** block (TOP, BOTTOM, DUPATTA, OTHER). Historical metre lines are listed as not counted.

Stitching's process screen has a **Stitched garments (PCS)** panel in each line's editor, under the line's header: stitched, sent and available in PCS, a "Stitched now" entry, remarks and a "Record stitched PCS" button. The table columns read "Stitched (PCS)" and "Sent (PCS)". In the editor's summary, Stitching shows "Stitched sent to Finishing" in PCS and "Cut quantity completed" in the line's own unit. Metres sent before this change are shown separately, as history.

## 6. Finishing and Steam Press

- Finishing incoming (`WorkIncoming`) and received (`WorkReceived`) show a **Stitched garments (PCS)** table: lines, expected, received, completed and pending, for TOP / BOTTOM / DUPATTA / OTHER and in total (`garmentTotals`).
- **Only PCS lines are counted as garments.** Lines in MTR (historical Stitching → Finishing challans) are left out of every PCS figure and named under the table, for example "2 lines are recorded in metres (130 MTR) and are not counted as garments above."
- The Fabric, Colour and Dyed / Undyed columns, the Dyed / Undyed filter, and "fabric or colour" in the search hint are removed from these screens. Each line shows its garment type and style.
- Headings: "Received Stitched Clothes". The quantity columns read "Pending" and "Completed", and each cell carries its own unit, because a historical line may be in MTR.

Mapping of the brief's Steam Press fields to what is on screen: Received = received; Pressed = completed (the department's processed quantity); Pending = pending; Completed = completed. Status is the existing work status.

## 7. Reports and documents

- **Printed challan** (`download-challan.ts`): "STITCHED CLOTHES CHALLAN · STITCHING → FINISHING" (or "· FINISHING → STEAM PRESS"), with the garment totals block. Cutting-piece challans print as before.
- **Excel, challan summary** (`reports/workbook.ts`): new **Material** column (Cutting Pieces / Stitched Clothes) and **Garments (PCS, by type)** for stitched challans. Existing Total MTR and Total PCS columns are unchanged.
- **Work-item export** (`report-fields.mjs`): `Stitched Garments (PCS)` and `Stitched Sent Onward (PCS)`.
- **Historical challans:** lines keep their own unit and their own text. Stitched-clothes headings and totals are keyed on the challan type, and totals count PCS lines only.

## 8. Risks and decisions

### 8.1 Decided: Finishing lines already received in MTR (option a, approved 11 Dec 2026)

> **Superseded in part (11 Dec 2026, later the same day).** The exception now runs through Steam Press → Final QC → Inventory, and eligibility is proven from recorded transfer history rather than from the incoming challan type alone. `isLegacyMetreGarmentLine` was replaced by `resolveLegacyMetre` in `frontend/src/lib/legacy-metre.mjs`. See [PRODUCTION_READINESS_LEGACY_MTR_AND_AMPLIFY_DEPLOYMENT.md](PRODUCTION_READINESS_LEGACY_MTR_AND_AMPLIFY_DEPLOYMENT.md). The text below records the first version.

Finishing → Steam Press is PCS-only. The one exception is legacy metre lines: lines Stitching sent in MTR before stitched garments were counted in PCS. They complete in MTR, unconverted. No new MTR garment transfer is possible.

**What counts as legacy.** The rule is `isLegacyMetreGarmentLine` in `frontend/src/lib/stitched-clothes.mjs`. A Finishing line is legacy only when all of these hold:

1. It is in **Finishing**. No other department has the exception.
2. Its unit is not PCS.
3. The incoming challan line it came from is on a **`STITCHING_TO_FINISHING`** challan, in the **same non-PCS unit**.

Stitching now issues `STITCHING_TO_FINISHING` lines in PCS only. The server enforces this, and it is re-tested in 9.11. So no line created after rollout can meet the rule, and the set is closed to lines issued before rollout. That includes MTR challans already issued by Stitching but not yet received by Finishing. A rule based on the date a Finishing line was created would have wrongly blocked those.

**How it is enforced** (`passUnitCheck`, in the Finishing transfer in `work-items-server.ts`):

- A challan whose lines are all PCS passes as before.
- A challan whose lines are all legacy, in one unit, passes as a legacy challan in that unit. The full quantity goes, never converted.
- Any other non-PCS line is refused: "Steam Press receives finished garments in PCS only…".
- Legacy lines mixed with PCS lines, or with non-legacy lines, are refused: "Legacy lines recorded in metres must go on their own challan…".
- HOLD, duplicate submission, concurrency and quantity rules are unchanged.

**On screen.** Finishing's issue screen lists legacy lines with the note "N legacy line(s) were sent from Stitching in MTR before stitched garments were counted in pieces. They go to Steam Press in that unit, unconverted, on a challan of their own." Non-legacy MTR lines stay in the existing "not listed here; meters are never converted" notice.

**Downstream, Final QC → Inventory is still PCS-only.** It was PCS-only at the previous commit, unchanged by this work. Production has 7 Steam Press lines in MTR (105 MTR), and a legacy line that goes on to Steam Press will also be in MTR. Those lines can pass Steam Press and Final QC, but Final QC cannot send them to Inventory. The exception was approved for Finishing → Steam Press only, so it was not extended (see section 10).

### 8.2 Accepted

1. **Historical Stitching work needs a PCS entry** (accepted). Lines received before this change have `stitchedPieces = 0` and cannot go to Finishing until Stitching records their PCS count. Section 9.6 lists them.
2. **Excel and print totals reflect what the challan says,** not a re-derived count. A metre line on an old stitched challan is listed as not counted, not converted.
3. **Stitching's "Stitched Clothes Ready" view and separate history tab** are not new screens. The existing Process and History pages carry the stitched columns. The five distinct Stitching views from the original brief are not built.
4. **No quality-inspection branch for stitched output.** Stitching has no REJECT/REWORK path; defects still go through the existing defect entry.
5. **Concurrent stitched entries on the same line:** the second request gets 409, and the user retries. In the 5-way parallel test, 2 were accepted and 3 got 409, with no lost or double counts.

## 9. Verification

### 9.1 Test environment

- **Database:** a disposable PostgreSQL 16 server on the local machine (port 55432, database `mes_test`). Docker was not available. The production database in `frontend/.env.local` was never used. Every write script refuses to run unless `current_database()` is `mes_test`.
- **Schema:** the pre-change `schema.prisma` pushed to the empty database, giving a copy of the existing production schema shape.
- **Data:** synthetic, not a copy of production. Production data was not exported. It covers the shapes that matter: core departments and users from `scripts/setup-core-users.js`, 2 Production Sheets, a Recutting → Stitching challan, a historical Stitching → Finishing challan in MTR, and a Finishing → Steam Press challan. Stitching lines are in MTR and PCS, in RECEIVED, IN_PROGRESS, PARTIALLY_TRANSFERRED (with historical transfers), ON_HOLD and TRANSFERRED states. There are Finishing lines from the historical MTR challan, Steam Press PCS and MTR lines, historical `DepartmentWorkTransfer`, `ProductionTransaction` and `AuditLog` rows. A sanitised production dump, if you can provide one, would give stronger evidence.
- **Application:** `next dev` on port 3100 with `DATABASE_URL` pointed at `mes_test`. Startup schema check: "Database schema matches the app."
- **Authentication:** every API and browser test signed in through the real login (`POST /api/auth/login` and the login form, Station ID + PIN). No session was forged.

### 9.2 Migration on existing data

| Check | Result |
|---|---|
| Apply migration to a populated database | Succeeded |
| Existing rows, Program / Challan / ChallanItem / DepartmentWorkTransfer / ProductionTransaction / AuditLog / Department / User / Attachment / IdempotencyRecord / ChallanEvent / DepartmentHold / WorkItemAllocation | Row counts and row checksums **identical** before and after |
| `DepartmentWorkItem` | Same 8 rows; all original values unchanged; the two new columns are `0` on every row |
| New column definitions | `double precision NOT NULL DEFAULT 0` |
| Second application (idempotency) | Succeeded; no change to any table |
| Rollback (3.2 B.4) then re-apply | Rollback restored the exact pre-migration checksums; re-apply succeeded |
| `prisma migrate diff` migrated DB → `schema.prisma` | Empty migration (no drift) |

### 9.3 Historical records after all tests

| Check | Result |
|---|---|
| Production Sheets (`Program`), departments, users | Checksums unchanged |
| Historical Stitching → Finishing challan and its 2 MTR lines | Unchanged (30 MTR, 100 MTR) |
| Historical transfers (`DepartmentWorkTransfer`) | Unchanged (30 MTR, 100 MTR, PASS) |
| Historical `ProductionTransaction`, `AuditLog` rows | Present, unchanged |
| Cut quantities of every Stitching line (received / processed / transferred, unit) | Equal to the seeded values after all stitched entries and transfers. Nothing converted. |
| New audit trail | 6 `StitchedOutputRecord` rows ↔ 6 `STITCHING_STITCHED_OUTPUT` production transactions |

### 9.4 Database-backed API tests (real server, real login)

34 checks, 34 passed.

| Area | Checks |
|---|---|
| Authentication | Real login 200; wrong PIN 401; no session 401; Finishing user on a Stitching endpoint 403 |
| Quantity validation | 0, negative, fractional and non-numeric all 400; nothing written |
| Stitched output recording | 10 PCS on an MTR line → 201; second entry → cumulative 20; cut quantity (60 MTR) unchanged |
| Duplicate submission | Same key again → 200 with the original result; counter and record rows unchanged |
| HOLD | Line on HOLD → 400 |
| Fully transferred line | 400 |
| PCS cap | PCS line: 50 of 50 accepted; the 51st refused; count stays 50 |
| Concurrent updates | 5 parallel entries → 2 × 201, 3 × 409; counter = 20 + 2; one record per success |
| Challan creation | `STITCHING_TO_FINISHING` challan, one line `5 PCS` |
| Partial transfer | 5 of 22 stitched sent; sent counter 5; line stays open |
| Existing WIP without PCS | MTR line with no stitched PCS → refused ("only 0 PCS … are stitched") |
| Over-transfer, zero, negative transfer | Refused; no challan created |
| Duplicate transfer | Same key → no second challan; sent counter unchanged |
| Concurrent transfers | Two parallel 10-PCS transfers with 17 available → one 201, one 409; never more sent than stitched |
| Reconciliation | PCS on Stitched Clothes challan lines = sent counter (15 = 15) |

### 9.5 Browser verification (headless Chromium, real login form)

| Screen | Verified |
|---|---|
| Stitching · Stitching Production | Columns Received (cut unit), Stitched (PCS), Sent (PCS). The "Update" drawer shows the Stitched garments panel under the line header, and "Stitched sent to Finishing" in PCS next to the cut quantity |
| Stitching · record stitched PCS through the UI | Entry of 0 shows the server error and writes nothing. Entry of 12 shows "12 PCS stitched recorded"; database 0 → 12; one record row; cut quantity unchanged |
| Stitching · Create Stitched Clothes Challan | Title correct. Incoming-challan "Available" is in PCS (57 PCS; 69 PCS after the UI entry) |
| Finishing · Incoming Challans | Garment totals table; Stitched Clothes challans listed with PCS sent |
| Finishing · Received Stitched Clothes | No Dyed / Undyed filter or columns; historical MTR lines named under the table and not counted as PCS |
| Steam Press · Received Stitched Clothes | TOP 20 / 6 / 14 PCS, DUPATTA 8 / 0 / 8 PCS, total 28 PCS; the 12 MTR line named separately; no fabric, colour or dyed columns |

**Defects found by the browser checks and fixed in this phase:**

1. Finishing / Steam Press garment totals counted metre lines as pieces (130 MTR displayed as "130 PCS"). `garmentTotals` now counts PCS lines only and returns metre lines separately. Two unit tests added.
2. The incoming-challan picker on Create Stitched Clothes Challan labelled stitched PCS with the line's cut unit ("7 MTR · 50 PCS" instead of "57 PCS"). `incomingChallanOptions` takes an optional unit function; Stitching passes PCS. Other callers are unchanged.
3. Finishing / Steam Press still showed the Dyed / Undyed filter and a "fabric or colour" search hint. Both are removed for stitched clothes.
4. The "Pending (PCS)" / "Completed (PCS)" headers were wrong for historical MTR lines. The headers are now unit-neutral, and each cell carries its unit.
5. Incoming garment totals read 0 for challans awaiting receipt. An Expected column was added.
6. In the Stitching editor, the stitched panel rendered above the line header, and the summary read "Ready for Finishing 40 MTR". The panel was moved under the header, and the summary relabelled (section 5).

Not covered in the browser: mobile widths, and issuing a challan by clicking through the form. Challan issue is covered by the API tests.

### 9.6 Rollout report: lines that need attention

`packages/database/prisma/manual-migrations/20261211_stitched_output_wip_report.sql` is **read-only (SELECT only)**. Run it in a read-only session. It lists:

1. **Stitching lines needing a stitched PCS entry:** open, with `stitchedPieces = 0`. Each row has sheet, challan, cut unit and quantities, status, garment and style, and `needsEntry` ("now", or "after receipt" for AWAITING_RECEIPT). A summary by unit and status follows.
2. **Legacy Finishing lines:** open, in a unit other than PCS. Each has a `legacyEligible` flag, the same provenance test the app applies.
3. **Steam Press lines in a unit other than PCS:** informational.

**Corrected before it was run on production.** The first version treated `COMPLETED` as finished and left out lines awaiting receipt. In this workflow `COMPLETED` is open: it means "ready to send" (`TRANSFERABLE_STATUSES`). That version would have under-counted. "Open" now means the app's `OPEN_WORK_STATUSES`; only `TRANSFERRED` is excluded. The file is still SELECT-only.

On the synthetic test data, the first version found 3 Stitching lines and 2 Finishing MTR lines. **Production results: section 9.10.**

### 9.7 Build and unit tests

| Check | Result |
|---|---|
| `npx tsc --noEmit -p .` (frontend), after the rollout-phase changes | Passed, 0 errors |
| All `*.test.mjs` under `frontend/src/lib` (99 tests, including 2 new legacy-rule tests) | 98 pass, 1 fail: the known print-style test (9.8) |
| `npm run build` in `frontend`, the command Amplify runs: workspace packages, then `next build` | **Passed** on 11 Dec 2026 after all changes ("Compiled successfully", static pages generated). It ran with `DATABASE_URL` set to the test database, so the build could not read the production URL from `.env.local`. |

### 9.8 The failing `production-sheet/print-style.test.mjs` test

**It does not affect this change.**

- Failing test: "header, summary and table rows never wrap onto a new line", with the assertion "rule .field-row must exist".
- Cause: `frontend/src/lib/production-sheet/print-style.ts` has Windows line endings (CRLF, 504 lines, last modified 10 Dec 2026). The test's lookup for a grouped selector expects `,\n`, so `.field-row,\r\n.field-row-right {` is not found. The CSS itself is correct. With line endings normalised, all four selectors are found and none contains `flex-wrap`.
- Neither file is part of this change, and nothing in this change imports the production-sheet print style.
- Fix (not applied, outside this scope): normalise line endings in the test, `readFileSync(...).replace(/\r\n/g, '\n')`, or save `print-style.ts` with LF.

### 9.9 Other observations: both fixed in the rollout phase

- **Credentials in the URL from the login form: fixed** (`frontend/src/app/login/LoginScreen.tsx`).
  - *Problem:* pressing Sign In before the page's JavaScript loaded submitted the form as a plain GET. That put `?mes-station-id=…&mes-station-pin=…` in the address bar, in history and in server logs.
  - *Fix 1:* the form is now `method="post"`. A native submission sends the fields in the request body, never in the URL.
  - *Fix 2:* Sign In is disabled until the page is interactive. A disabled default button also stops Enter from submitting.
  - *Fix 3:* on load, any `mes-station-id` / `mes-station-pin` left in the URL by the old behaviour is removed from the address bar. Other parameters such as `next` are kept.
  - Tests: section 9.12.
- **`scripts/setup-core-users.js` now creates the `FINISHING` department** when it is missing ("Finishing Department", order 12). An existing Finishing department is left exactly as it is (`update: {}`), so running the script against production changes nothing there.
  - Tested on a new empty database built from `schema.prisma`. The script ran twice, and both runs succeeded: the department and the Finishing user were created once.
  - Still not created on an empty database (outside this change): DYEING, QC1, EMBROIDERY, THREAD_CUTTING, QC2, WASHING and FINAL_CHECK. No script in the repository creates them.

### 9.10 Production rollout record (11 Dec 2026, approved operations only)

All production access used the `DATABASE_URL` in `frontend/.env.local`. No credential was printed or written to a file. The rollout record is in `C:\Users\PiyushSharma\shubham-db-backups\20261211-stitched-output\`, a folder outside the repository, readable only by the user account, Administrators and SYSTEM.

| Step | Result |
|---|---|
| 1. Confirm target | AWS RDS `shubham-db.c7w46e8iom8x.ap-south-1.rds.amazonaws.com`, database `neondb`, PostgreSQL 18.3, 45 MB, 87 public tables. New columns absent before the migration. Checked read-only. |
| 2. Pre-migration snapshot | Row count and content checksum of all 87 tables (1,987 rows), read-only, in one consistent read. |
| 3. Backup | `pg_dump` 18.6, custom format: `neondb-pre-stitched-output-20261211.dump`. 21,719,127 bytes, SHA-256 `ab9b451555a5a9f601c2cf3002d913ee1d92568a9819ce2fac37ad11aca1b49f`, 87 tables, exit 0, 09:20:58–09:21:08 UTC. |
| 4. Backup recoverable | Restored with `pg_restore --exit-on-error` into a temporary local PostgreSQL 18 server: exit 0. All **87 tables identical** to the production snapshot (counts and checksums), 0 differences. The restored copy was deleted after the checks. |
| 5. Rehearsal on the restored copy | Migration applied twice: both runs succeeded, the second changed nothing. No existing table changed. One new empty table, two new columns. The report also ran there read-only, and a write in that session was refused. |
| 6. No change since backup | A snapshot taken immediately before the migration matched the backup-time snapshot (0 differences), so the backup is an exact pre-migration copy. |
| 7. Migration | `20261211_stitched_output.sql` alone. It ran through `psql` in a single transaction, stopping on the first error, with `lock_timeout=5s` and `statement_timeout=60s`. 09:23:16–09:23:17 UTC. Output: `ALTER TABLE`, `ALTER TABLE`, `CREATE TABLE`, `CREATE INDEX`, `CREATE INDEX`, exit 0. **No other migration was run.** |
| 8. Existing data intact | All **87 existing tables identical** before and after, counts and checksums, with the two new columns excluded from the `DepartmentWorkItem` checksum. Unchanged tables include Production Sheets (`Program`, 4); challans (`Challan`, 14; `ChallanItem`, 68); work lines (`DepartmentWorkItem`, 47); transfers (43); production transactions (108); the audit log (964); and every stock table (`FabricRoll`, `FabricStockLedger`, `FabricStoreRoll`, `InventoryStock`, `InventoryLocation`, `MaterialReceipt(Item)`, `StockLedgerEntry`, `StockImport`, `FabricStockImport(Document)`). |
| 9. New schema | `stitchedPieces` and `stitchedSentPieces`: `double precision NOT NULL DEFAULT 0`; all 47 rows are 0. `StitchedOutputRecord`: 0 rows; primary key, unique `idempotencyKey`, indexes on `workItemId` and `programId`, foreign keys to `DepartmentWorkItem`, `Program` and `User`. |
| 10. Prisma consistency | `prisma migrate diff`, database to `schema.prisma`, read-only introspection: **nothing** about the new columns or table. The diff that remains is older drift, identical to the pre-migration copy: tables and columns the database has but `schema.prisma` does not model (`WipeJob`, `WipeProtectionConfig`, `WipeSecurityEvent`, `LoginThrottle`, `DocumentImage`, `ChallanProgram`, `Challan.designNumber` and others). It is harmless at runtime. Never run `prisma db push` or `prisma migrate` against production: either would drop them. |
| 11. Rollout report | Run read-only (`default_transaction_read_only=on`). Output saved as `wip-report-production-20261211.txt`. |

**Rollout report results (production, 11 Dec 2026 09:23 UTC):**

- **Stitching lines needing a stitched PCS entry: 0.** All 8 Stitching lines are fully transferred. None is open.
- **Legacy Finishing lines in MTR: 1.**

  | Line | Incoming challan | Quantity | Status | Garment, style | Sheet | Eligible as legacy |
  |---|---|---|---|---|---|---|
  | `FIN-2026-0008` | `101STCH` (`STITCHING_TO_FINISHING`) | 15 MTR received, 15 processed, 0 sent, 0 held | `READY_FOR_TRANSFER` | DUPATTA, FRONT | 493 | yes |

  After deployment, it can go to Steam Press as a legacy MTR challan.
- **Steam Press lines in MTR: 7** (`RECEIVED`, 105 MTR in total). These move to Final QC as before. Final QC → Inventory is PCS-only, which is unchanged from the previous release (section 8.1, last paragraph).

**Until the new code is deployed,** the live app still runs the previous release. It does not read the new columns, so it behaves exactly as before (rollback option A in 3.2 is this state).

### 9.11 Legacy-metre exception: API tests (test database, real server, real login)

15 checks, 15 passed.

| Check | Result |
|---|---|
| MTR Finishing line whose source is not a legacy Stitching MTR line | Refused (400), no challan |
| Legacy MTR + PCS on one challan; legacy MTR + non-legacy MTR | Both refused (400, "must go on their own challan"), no challan |
| Legacy line on HOLD | Refused (400) |
| Legacy MTR line alone | 201. A `FINISHING_TO_STEAM_PRESS` line of **30 MTR** (the full quantity, not PCS). Work line `TRANSFERRED` in MTR, `processedQuantity` unchanged, PCS counters 0. |
| Duplicate submission | 200 replayed; nothing sent twice; one challan |
| Fully sent legacy line sent again | Refused |
| Two parallel legacy challans for one line | One 201, one 400; transferred = processed (no over-send) |
| PCS garment line | 201, 12 PCS challan line (normal path unchanged) |
| Stitching line with 0 stitched PCS → Finishing | Refused (400, "only 0 PCS … are stitched") |
| No MTR `STITCHING_TO_FINISHING` line other than the seeded historical one | 0 |
| Audit | Audit rows written for the successful transfers |

Two first-run failures were mistakes in the tests, not the code. A time-window check counted the seeded historical challan. A refusal test reused a line that an earlier browser test had given 12 stitched PCS, and its 5 PCS transfer was correctly accepted. Both checks were rewritten and pass.

### 9.12 Login fix and Finishing screen: browser tests (headless Chromium, test database)

9 checks, 9 passed.

| Check | Result |
|---|---|
| Page served with all JavaScript blocked (never interactive) | Sign In disabled; form `method="post"` |
| Click Sign In and press Enter before the page is interactive | Address bar stays `/login`; none of 13 request URLs carried the Station ID or PIN |
| Forced native submission (bypassing the disabled button) | Navigates as `POST /login`, 200; URL clean |
| Old-style URL `/login?next=%2Ffinishing&mes-station-id=…&mes-station-pin=…` | Scrubbed to `/login?next=%2Ffinishing` |
| Normal sign in after the page is interactive | Works; lands on `/finishing`; URL clean |
| Finishing · Issue Challan to Steam Press | Legacy note shown; the legacy line offered as 45 MTR; the non-legacy MTR line named as not listed ("meters are never converted") |

## 10. Rollout checklist

Done (11 Dec 2026, approved):

1. ~~Decide section 8.1~~: option (a), implemented and tested (8.1, 9.11).
2. ~~Generated client review~~: only the 7 required files remain modified in each copy (2.1).
3. ~~Production backup and restore test; migration; rollout report~~: section 9.10.
4. ~~Login URL fix, `FINISHING` in setup script, `npm run build`~~: sections 9.9, 9.12 and 9.7.

Remaining, each needs approval:

1. **Deploy** the application. Amplify keeps `SKIP_AUTO_MIGRATIONS=1`, and no further migration is needed. After deploying, confirm the server log shows "[schema-check] Database schema matches the app."
2. Optional: run `node scripts/apply-appearance-migrations.js` once against production. It records `20261211_stitched_output.sql` in `_manual_migrations`; re-applying it changes nothing. This is another production write.
3. Brief Finishing: `FIN-2026-0008` (15 MTR) goes on its own legacy challan. Brief Stitching: new lines need "Record stitched PCS" before a Stitched Clothes Challan.
4. ~~Decide whether Final QC → Inventory needs the same legacy exception~~: implemented; see PRODUCTION_READINESS_LEGACY_MTR_AND_AMPLIFY_DEPLOYMENT.md.
5. Keep the backup until the release has been stable for an agreed period, then delete it. It contains production data, including password hashes.

Rollback: section 3.2. A full restore from the backup is also possible, but only as a last resort, because it would discard anything recorded after 09:23 UTC.
