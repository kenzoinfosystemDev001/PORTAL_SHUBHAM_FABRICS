-- Fabric photos can be stored in Amazon S3 instead of the database (lib/s3.ts, lib/fabric-photos-server.ts):
-- "storageProvider" is DATABASE (bytes in "imageData") or S3 (object key in "storageKey", "imageData" NULL).
-- Additive only: two new columns, and "imageData" may be NULL. Existing photos keep storageProvider DATABASE.
-- Re-runnable: every statement is skipped when already applied, and nothing happens if the table is missing.
-- Apply with: node scripts/apply-appearance-migrations.js   (from the Shubham_Fabrics folder)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'FabricPhoto') THEN
    ALTER TABLE "FabricPhoto" ADD COLUMN IF NOT EXISTS "storageProvider" TEXT NOT NULL DEFAULT 'DATABASE';
    ALTER TABLE "FabricPhoto" ADD COLUMN IF NOT EXISTS "storageKey" TEXT;
    ALTER TABLE "FabricPhoto" ALTER COLUMN "imageData" DROP NOT NULL;
  END IF;
END $$;
