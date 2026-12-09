-- Images attached to Production Sheets and Challans (lib/document-images/server.ts creates the same table
-- with IF NOT EXISTS the first time it is used). Additive and re-runnable: no existing table or row changes.
-- The image files themselves are stored in the private S3 bucket; this table holds only their metadata.

CREATE TABLE IF NOT EXISTS "DocumentImage" (
  "id" TEXT PRIMARY KEY,
  "documentType" TEXT NOT NULL,            -- PRODUCTION_SHEET | CHALLAN
  "documentId" TEXT NOT NULL,              -- Program.id or Challan.id (never the design number)
  "programId" TEXT,                        -- the Production Sheet the document belongs to
  "storageKey" TEXT NOT NULL UNIQUE,       -- private S3 object key
  "originalFileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,                -- image/jpeg | image/png | image/webp (checked against the file content)
  "fileSize" INTEGER NOT NULL,
  "status" TEXT NOT NULL,                  -- PENDING (upload started) | READY (confirmed)
  "uploadedById" TEXT NOT NULL,            -- User.id of the uploader
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "DocumentImage_document_idx" ON "DocumentImage" ("documentType", "documentId");
