-- Wipe All Data protection password and background wipe job (additive, re-runnable). NOT applied to any database
-- by this change. The app creates the same tables on first use (frontend/src/lib/wipe-protection-server.ts and
-- frontend/src/lib/wipe-job-server.ts); this file is for applying them by hand before deploying. It stores only a
-- bcrypt hash, never the password.

CREATE TABLE IF NOT EXISTS "WipeProtectionConfig" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "passwordHash" TEXT NOT NULL,
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMP(3),
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WipeProtectionConfig_singleton" CHECK ("id" = 'singleton')
);

CREATE TABLE IF NOT EXISTS "WipeSecurityEvent" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "action" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "actorId" TEXT,
  "actorUsername" TEXT,
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "WipeSecurityEvent_createdAt_idx" ON "WipeSecurityEvent"("createdAt");

-- Background wipe job. "activeKey" is 'ACTIVE' only while the job is PENDING or RUNNING, so the unique index allows
-- at most one active wipe. Finished jobs have NULL here, which PostgreSQL never treats as a duplicate.
CREATE TABLE IF NOT EXISTS "WipeJob" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "status" TEXT NOT NULL,
  "activeKey" TEXT,
  "stepIndex" INTEGER NOT NULL DEFAULT 0,
  "stepCount" INTEGER NOT NULL,
  "stepLabel" TEXT,
  "leaseUntil" TIMESTAMP(3),
  "requestedById" TEXT,
  "requestedByUsername" TEXT,
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt" TIMESTAMP(3),
  "finishedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "WipeJob_activeKey_key" ON "WipeJob"("activeKey");
