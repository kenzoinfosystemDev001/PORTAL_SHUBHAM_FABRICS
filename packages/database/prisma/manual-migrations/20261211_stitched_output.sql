-- Stitched garment output in PCS, kept apart from the cutting quantity (additive, re-runnable). NOT applied to any
-- database by this change: apply by hand after approval, before deploying the matching application code.
--
-- What it does:
--   * DepartmentWorkItem gains stitchedPieces (garments stitched, PCS) and stitchedSentPieces (PCS already sent to
--     Finishing). Both default to 0, so every existing line reads as "nothing stitched yet, nothing sent".
--   * StitchedOutputRecord: one append-only row per stitched-output entry, with user and timestamp.
--
-- What it does NOT do:
--   * It does not change uom, receivedQuantity, processedQuantity, transferredQuantity or any challan row.
--   * It does not backfill stitchedPieces from processedQuantity. Historical lines have no PCS stitched count
--     recorded, so they stay unsent until Stitching records one. Nothing is converted from metres.
--
-- Rollback: prefer redeploying the previous application and leaving this additive schema in place. The full procedure
-- (check, export, then drop) is in docs/STITCHED_CLOTHES_CHALLAN_WORKFLOW_IMPLEMENTATION.md, section 3.2.
-- Schema drop (only once nothing has been recorded, or after exporting; the record table holds the audit trail):
--   DROP TABLE IF EXISTS "StitchedOutputRecord";
--   ALTER TABLE "DepartmentWorkItem" DROP COLUMN IF EXISTS "stitchedSentPieces";
--   ALTER TABLE "DepartmentWorkItem" DROP COLUMN IF EXISTS "stitchedPieces";

ALTER TABLE "DepartmentWorkItem" ADD COLUMN IF NOT EXISTS "stitchedPieces" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "DepartmentWorkItem" ADD COLUMN IF NOT EXISTS "stitchedSentPieces" DOUBLE PRECISION NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "StitchedOutputRecord" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workItemId" TEXT NOT NULL REFERENCES "DepartmentWorkItem"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "programId" TEXT NOT NULL REFERENCES "Program"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "garmentCategory" TEXT,
  "styleRef" TEXT,
  "quantityPcs" DOUBLE PRECISION NOT NULL,
  "cumulativePcs" DOUBLE PRECISION NOT NULL,
  "remarks" TEXT,
  "idempotencyKey" TEXT UNIQUE,
  "recordedById" TEXT NOT NULL REFERENCES "User"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "StitchedOutputRecord_workItemId_idx" ON "StitchedOutputRecord"("workItemId");
CREATE INDEX IF NOT EXISTS "StitchedOutputRecord_programId_idx" ON "StitchedOutputRecord"("programId");
