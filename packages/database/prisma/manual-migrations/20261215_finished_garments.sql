-- Finished garments: complete garments recorded by Finishing and issued to Steam Press in PCS.
-- Additive and re-runnable. Existing rows are not changed. NOT applied to any shared or production database:
-- apply by hand, to the local test database only, after approval.
--
-- What it does:
--   * FinishedGarment: one row per complete garment. Own unique garmentNumber (server-generated), exact Production
--     Sheet (programId), originating Finishing line (workItemId), sheet serial kept as a reference only.
--   * FinishedGarmentSource: links a garment to the Stitching lines it came from (traceability only).
--   * FinishedGarmentMovement: append-only history (CREATED, ISSUED, VOIDED). A trigger refuses UPDATE and DELETE.
--   * ChallanItem.finishedGarmentId: a finished-garment challan line points at its garment. NULL on every existing line.
--
-- What it does NOT do:
--   * It does not change any existing table row, quantity, challan, image or Production Sheet.
--   * It does not backfill anything. No Design Number is used as a key anywhere.
--
-- Deletion: every foreign key is ON DELETE RESTRICT. Garments are never deleted; VOIDED is the only removal and is
-- allowed by the application only while issuedPcs = 0, by an Admin, with a reason (recorded in the movement history).
--
-- Rollback (only when no row has been written by this feature, or after exporting it):
--   DROP TRIGGER IF EXISTS "FinishedGarmentMovement_append_only" ON "FinishedGarmentMovement";
--   DROP FUNCTION IF EXISTS "finished_garment_movement_append_only"();
--   DROP INDEX IF EXISTS "ChallanItem_finishedGarmentId_idx";
--   ALTER TABLE "ChallanItem" DROP COLUMN IF EXISTS "finishedGarmentId";
--   DROP TABLE IF EXISTS "FinishedGarmentMovement";
--   DROP TABLE IF EXISTS "FinishedGarmentSource";
--   DROP TABLE IF EXISTS "FinishedGarment";

CREATE TABLE IF NOT EXISTS "FinishedGarment" (
  "id" TEXT PRIMARY KEY,
  "garmentNumber" TEXT NOT NULL UNIQUE,                      -- server-generated, never typed
  "programId" TEXT NOT NULL REFERENCES "Program"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "workItemId" TEXT NOT NULL REFERENCES "DepartmentWorkItem"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "sheetSerialNo" TEXT,                                      -- Production Sheet serial, copied as a reference only
  "designNumber" TEXT,                                       -- display only, never a key
  "garmentType" TEXT NOT NULL,                               -- TOP | BOTTOM | DUPATTA | OTHER; validated by the app so new types can be added
  "garmentDescription" TEXT,
  "colour" TEXT,
  "size" TEXT,
  "quantityPcs" DOUBLE PRECISION NOT NULL CHECK ("quantityPcs" >= 0 AND "quantityPcs" = floor("quantityPcs")),
  "issuedPcs" DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK ("issuedPcs" >= 0 AND "issuedPcs" <= "quantityPcs"),
  "status" TEXT NOT NULL DEFAULT 'ACTIVE' CHECK ("status" IN ('ACTIVE', 'VOID')),
  "voidReason" TEXT,
  "voidedById" TEXT REFERENCES "User"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "voidedAt" TIMESTAMP(3),
  "remarks" TEXT,
  "createdById" TEXT NOT NULL REFERENCES "User"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinishedGarment_void_fields_chk" CHECK (
    ("status" = 'ACTIVE' AND "voidReason" IS NULL AND "voidedById" IS NULL AND "voidedAt" IS NULL)
    OR ("status" = 'VOID' AND "voidReason" IS NOT NULL AND "voidedById" IS NOT NULL AND "voidedAt" IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS "FinishedGarment_programId_idx" ON "FinishedGarment" ("programId");
CREATE INDEX IF NOT EXISTS "FinishedGarment_workItemId_idx" ON "FinishedGarment" ("workItemId");

CREATE TABLE IF NOT EXISTS "FinishedGarmentSource" (
  "id" TEXT PRIMARY KEY,
  "finishedGarmentId" TEXT NOT NULL REFERENCES "FinishedGarment"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "sourceWorkItemId" TEXT NOT NULL REFERENCES "DepartmentWorkItem"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "sourceStitchedRecordId" TEXT REFERENCES "StitchedOutputRecord"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "quantityPcs" DOUBLE PRECISION NOT NULL CHECK ("quantityPcs" > 0),
  CONSTRAINT "FinishedGarmentSource_unique" UNIQUE ("finishedGarmentId", "sourceWorkItemId")
);
CREATE INDEX IF NOT EXISTS "FinishedGarmentSource_sourceWorkItemId_idx" ON "FinishedGarmentSource" ("sourceWorkItemId");

CREATE TABLE IF NOT EXISTS "FinishedGarmentMovement" (
  "id" TEXT PRIMARY KEY,
  "finishedGarmentId" TEXT NOT NULL REFERENCES "FinishedGarment"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "kind" TEXT NOT NULL,                                      -- CREATED | ISSUED | VOIDED; later phases add more; validated by the app
  "quantityPcs" DOUBLE PRECISION NOT NULL CHECK ("quantityPcs" >= 0),
  "challanId" TEXT REFERENCES "Challan"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "challanItemId" TEXT REFERENCES "ChallanItem"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "reason" TEXT,
  "idempotencyKey" TEXT UNIQUE,
  "actorId" TEXT NOT NULL REFERENCES "User"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "FinishedGarmentMovement_finishedGarmentId_idx" ON "FinishedGarmentMovement" ("finishedGarmentId");

CREATE OR REPLACE FUNCTION "finished_garment_movement_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'FinishedGarmentMovement is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "FinishedGarmentMovement_append_only" ON "FinishedGarmentMovement";
CREATE TRIGGER "FinishedGarmentMovement_append_only"
  BEFORE UPDATE OR DELETE ON "FinishedGarmentMovement"
  FOR EACH ROW EXECUTE FUNCTION "finished_garment_movement_append_only"();

ALTER TABLE "ChallanItem" ADD COLUMN IF NOT EXISTS "finishedGarmentId" TEXT REFERENCES "FinishedGarment"("id") ON UPDATE CASCADE ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS "ChallanItem_finishedGarmentId_idx" ON "ChallanItem" ("finishedGarmentId");
