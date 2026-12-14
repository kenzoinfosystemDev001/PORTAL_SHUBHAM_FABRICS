-- Pass, Reject and Rework of an inspection may also be counted in the line's other unit (MTR or PCS), recorded as
-- entered. Additive and re-runnable. NOT applied to any database by this change: apply by hand after approval,
-- before deploying the matching application code.
--
-- What it does:
--   * WorkItemInspection gains secondUom (the other unit) and passSecondQuantity, rejectSecondQuantity and
--     reworkSecondQuantity. All are nullable, so every existing inspection reads as "no second quantity recorded".
--
-- What it does NOT do:
--   * It does not change inspectedQuantity, passQuantity, rejectQuantity, reworkQuantity, uom, or any line or challan.
--   * It does not backfill anything. Nothing is converted from the line's own unit.
--
-- Rollback (only once no second quantity has been recorded, or after exporting it):
--   ALTER TABLE "WorkItemInspection" DROP COLUMN IF EXISTS "reworkSecondQuantity";
--   ALTER TABLE "WorkItemInspection" DROP COLUMN IF EXISTS "rejectSecondQuantity";
--   ALTER TABLE "WorkItemInspection" DROP COLUMN IF EXISTS "passSecondQuantity";
--   ALTER TABLE "WorkItemInspection" DROP COLUMN IF EXISTS "secondUom";

ALTER TABLE "WorkItemInspection" ADD COLUMN IF NOT EXISTS "secondUom" TEXT;
ALTER TABLE "WorkItemInspection" ADD COLUMN IF NOT EXISTS "passSecondQuantity" DOUBLE PRECISION;
ALTER TABLE "WorkItemInspection" ADD COLUMN IF NOT EXISTS "rejectSecondQuantity" DOUBLE PRECISION;
ALTER TABLE "WorkItemInspection" ADD COLUMN IF NOT EXISTS "reworkSecondQuantity" DOUBLE PRECISION;
