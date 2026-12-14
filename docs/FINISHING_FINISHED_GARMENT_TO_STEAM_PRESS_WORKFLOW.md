# Finishing → Steam Press: Finished-Garment Workflow

Status: **Phase 1 design and schema proposal.** Nothing in this document has been applied to any database, committed,
pushed or deployed. The migration is written only for the local test database `shubham_fabrics_test`.

## 1. Existing workflow problems

- **Steam Press shows substyles, not garments.** The Finishing → Steam Press screen builds its choices by grouping
  Finishing's work lines by `garmentCategory` and `styleRef` (`frontend/src/lib/finished-garments.mjs`, `groupGarments`).
  A line's `styleRef` is a stitching substyle (for example TOP FRONT, TOP BACK), so each substyle appears as a separate
  garment.
- **No garment record exists.** A finished garment is never stored. It is only a grouping of lines, so it has no own ID,
  no serial number, no finished quantity and no photograph.
- **Images attach to whole sheets.** `DocumentImage` (`20261209_document_images.sql`) links images to a Production Sheet
  or a Challan. Nothing links an image to one finished garment.
- **Quantities are derived.** Steam Press receives the sum of the lines in a group, so Finishing cannot record a
  completed quantity per garment.

## 2. Principles

- A finished garment is a record with its own stable ID, created by Finishing, linked to the exact Production Sheet ID.
- Substyles stay in the stitching and finishing lines. They are never offered as garments on a Steam Press challan.
- Finished quantities are PCS only. No MTR value is converted, averaged or assumed into a finished garment.
- Design Number is display data only. Every link uses a database ID, never the Design Number.
- Reuse the existing `Challan` / `ChallanItem` architecture, the existing `DocumentImage` table and its private S3
  authorization, and the existing `AuditLog`. No parallel challan or image system.
- Additive only. No existing row, quantity, challan or image changes.

## 3. Proposed tables

### 3.1 `FinishedGarment` (new)

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK (uuid) | Stable identity. |
| `programId` | TEXT NOT NULL, FK → `Program.id` | Exact Production Sheet. `ON DELETE RESTRICT`. |
| `workItemId` | TEXT NOT NULL, FK → `DepartmentWorkItem.id` | The Finishing line it was recorded on. `ON DELETE RESTRICT`. |
| `garmentType` | TEXT NOT NULL | Free text chosen from the factory's list (see open questions). |
| `garmentDescription` | TEXT | Style or description. |
| `colour` | TEXT | Copied from the Finishing line at creation. |
| `size` | TEXT | Nullable; only where the garment has sizes. |
| `designNumber` | TEXT | Copied from the Production Sheet for display. Never used as a key. |
| `serialNumber` | TEXT NOT NULL | Unique within `programId` (see constraints). |
| `quantityPcs` | DOUBLE PRECISION NOT NULL | Completed quantity recorded by Finishing. `CHECK (quantityPcs >= 0)`, whole number. |
| `issuedPcs` | DOUBLE PRECISION NOT NULL DEFAULT 0 | Sum of issued PCS. Maintained by conditional updates. `CHECK (issuedPcs >= 0 AND issuedPcs <= quantityPcs)`. |
| `status` | TEXT NOT NULL DEFAULT 'ACTIVE' | `ACTIVE` or `VOID`. Voiding is the only removal; rows are never deleted. |
| `remarks` | TEXT | Optional. |
| `createdById` | TEXT NOT NULL, FK → `User.id` | Finishing user. |
| `createdAt` / `updatedAt` | TIMESTAMP(3) | Defaults as other tables. |

Constraints:
- `UNIQUE (programId, serialNumber)`. Duplicate-record protection on creation comes from an idempotency key (see 3.4).

### 3.2 `FinishedGarmentSource` (new)

Links a finished garment to the stitching output it came from, so traceability is kept.

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | |
| `finishedGarmentId` | TEXT NOT NULL, FK → `FinishedGarment.id` | `ON DELETE RESTRICT`. |
| `sourceWorkItemId` | TEXT NOT NULL, FK → `DepartmentWorkItem.id` | The Stitching line (the substyle is kept here, not as a garment). `ON DELETE RESTRICT`. |
| `sourceStitchedRecordId` | TEXT, FK → `StitchedOutputRecord.id` | Optional: the exact stitched-output entry. |
| `quantityPcs` | DOUBLE PRECISION NOT NULL | PCS drawn from that source. `CHECK (quantityPcs > 0)`. |

Unique: `(finishedGarmentId, sourceWorkItemId)`.

### 3.3 Images — reuse `DocumentImage`

No new image table. Add one `documentType` value, `FINISHED_GARMENT`, with `documentId = FinishedGarment.id` and
`programId` set to the sheet. `DocumentImage` already holds private S3 keys, MIME checks and uploader IDs, and the
existing `documentType` column is plain TEXT, so no schema change is needed for the new value. Authorization follows
the existing document-image rules (department access, signed URLs, no public objects).

### 3.4 `FinishedGarmentMovement` (new): issue, receipt and audit trail

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | |
| `finishedGarmentId` | TEXT NOT NULL, FK → `FinishedGarment.id` | `ON DELETE RESTRICT`. |
| `kind` | TEXT NOT NULL | Phase 1: `CREATED`, `ISSUED`, `VOIDED`. Phase 2 adds `RECEIVED`, `PROCESSED`, `PASSED`, `REJECTED`, `REWORK`, `TO_INVENTORY`. |
| `quantityPcs` | DOUBLE PRECISION NOT NULL | Signed by meaning, always positive; `CHECK (quantityPcs >= 0)`. |
| `challanId` | TEXT, FK → `Challan.id` | Set for `ISSUED`. `ON DELETE RESTRICT`. |
| `challanItemId` | TEXT, FK → `ChallanItem.id` | Set for `ISSUED`. `ON DELETE RESTRICT`. |
| `idempotencyKey` | TEXT UNIQUE | Makes repeated requests harmless. |
| `actorId` | TEXT NOT NULL, FK → `User.id` | |
| `createdAt` | TIMESTAMP(3) | |

Rows are never updated or deleted.

### 3.5 Change to `ChallanItem` (existing, additive)

Add one nullable column: `finishedGarmentId TEXT NULL`, FK → `FinishedGarment.id`, `ON DELETE RESTRICT`, indexed.
Finished-garment challan lines set it and use `uom = 'PCS'`. Existing lines keep `NULL` and behave as before.

## 4. Relationships

```
Program (Production Sheet)
 └─ DepartmentWorkItem (Finishing line) ──< FinishedGarment >── DocumentImage (FINISHED_GARMENT)
                                              │   │
                     FinishedGarmentSource ───┘   └──< FinishedGarmentMovement (CREATED / ISSUED / VOIDED)
                       └─ DepartmentWorkItem (Stitching line)        │
                                                                     └─ Challan ──< ChallanItem.finishedGarmentId
```

- One Production Sheet has many finished garments.
- One finished garment has many images and many movements.
- One challan has many finished-garment lines.
- Every link is by ID. No table joins on Design Number.

## 5. Deletion behaviour

- All foreign keys to these new tables are `ON DELETE RESTRICT`.
- A finished garment is never deleted. `VOIDED` is the only removal, and only while `issuedPcs = 0`.
- Existing delete-all and delete routes (for example `api/admin/challans/delete-all`, `api/admin/programs/delete-all`)
  must refuse to delete a sheet or challan that has finished-garment records, and say so. This is a code change, not a
  schema change, and it belongs to Phase 1.

## 6. Quantity integrity

- Issue: one conditional update, `UPDATE "FinishedGarment" SET "issuedPcs" = "issuedPcs" + $q WHERE id = $id AND status = 'ACTIVE' AND "issuedPcs" + $q <= "quantityPcs"`.
  Zero rows updated means the request is refused. Runs in the same transaction as the challan line and the movement row.
- Duplicate issue: `idempotencyKey` on the challan and on the movement.
- Partial issue: allowed; the remaining `quantityPcs - issuedPcs` stays available.
- No cross-unit arithmetic: every quantity on these tables is PCS.

## 7. Migration (additive, local test database only)

File: `packages/database/prisma/manual-migrations/20261215_finished_garments.sql` (to be written in this phase).

- `CREATE TABLE IF NOT EXISTS` for `FinishedGarment`, `FinishedGarmentSource`, `FinishedGarmentMovement`.
- `ALTER TABLE "ChallanItem" ADD COLUMN IF NOT EXISTS "finishedGarmentId" TEXT` plus its FK and index.
- Rollback: drop the new indexes and FK, then the new columns and tables. Nothing existing is altered, so rollback
  touches only rows written by this feature. Documented in the file header.
- Validated on `shubham_fabrics_test`: apply, re-apply (must be a no-op), existing-data read-back, rollback, re-apply.

## 8. Phase 1 scope

1. Finishing creates a finished-garment record: sheet, line, garment type, description, colour, size, serial, PCS
   quantity, remarks, photographs (`DocumentImage`, `FINISHED_GARMENT`).
2. Finishing → Steam Press challan: the selector lists finished garments with their image, serial, sheet, colour,
   available PCS and quantity to send. Substyles are not offered.
3. Issue creates `ChallanItem` rows with `finishedGarmentId`, a `FinishedGarmentMovement` `ISSUED` row, and an
   `AuditLog` row, in one transaction.
4. Steam Press incoming shows the garment photograph, identity and PCS quantities, received and pending.
5. Partial issue and partial receipt, with the server-side checks in section 6.

Out of scope for Phase 1: Steam Press processing, Final Check, Inventory (Phase 2), and any change to stitching substyle
recording, which stays as it is.

## 9. Open questions

Answered by the user (decided):

1. **Garment types.** `TOP`, `BOTTOM`, `DUPATTA`, `OTHER`. Stored as a fixed list in `finished-garment-rules.mjs`.
2. **Garment number.** Generated by the server (`garmentNumber`, unique). Finishing does not type it.
3. **Who may void.** Admin only, with a reason. Voiding is allowed only while `issuedPcs = 0`. Voids are recorded as
   `VOIDED` movements.
4. **Existing selector.** The old grouped TOP FRONT / TOP BACK selector is removed from the Finishing → Steam Press
   challan flow as part of Phase 1.

## 10. Test plan (Phase 1)

Run against `shubham_fabrics_test` only.

- Migration: apply, re-apply, rollback, re-apply.
- Finishing creates garments; duplicate serial in one sheet is refused; another sheet may reuse the serial.
- Photographs attach to the exact garment; another garment on the same Design Number does not see them.
- Issue: over-issue refused; partial issue; duplicate issue (same key) returns the first result; two concurrent issues
  cannot exceed the quantity.
- Steam Press incoming shows the photograph and PCS figures; substyles never appear.
- Unauthorised departments cannot fetch the image.
- Deleting a sheet or challan with garment records is refused.
- Existing MTR challans, legacy metre lines and historical records are unchanged.

## 11. Known limitations (Phase 1)

- Garment photographs are uploaded by Finishing only; other departments can view them.
- Type-check and production build are run in the code workspace. Lint is not configured in this project.
- Tests live in `*.test.*` files, which the repository's `.gitignore` excludes unless an exception is approved (see
  section 12).

## 12. Test file exception in `.gitignore`

`.gitignore` contains `*.test.*`, `test/` and `tests/`, with named exceptions. The user approved a narrow exception for
this feature's test file only: `!frontend/src/lib/finished-garment-rules.test.mjs`. The global `*.test.*` rule stays.
Renaming files to avoid the pattern is not used.

## 13. Deployment requirements (not authorised yet)

- Apply `20261215_finished_garments.sql` to any shared or production database only after separate approval.
- Deploy the application code only after that migration is applied.
- Local test database `shubham_fabrics_test` is not production and is not part of any deployment.
