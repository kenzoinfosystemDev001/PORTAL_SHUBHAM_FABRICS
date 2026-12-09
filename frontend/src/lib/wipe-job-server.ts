import { randomBytes, randomUUID } from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '@shubham/database';
import { recordWipeEvent, type WipeActor } from '@/lib/wipe-protection-server';
import { WIPE_PLAN, WIPE_STEP_COUNT } from '@/lib/wipe-plan.mjs';
import {
  ACTIVE_KEY,
  LEASE_SECONDS,
  STEP_BUDGET_MS,
  WIPE_JOB_STATUS,
  describeProgress,
  shouldStartStep,
  statusAfterProgress,
} from '@/lib/wipe-job-rules.mjs';

/**
 * The background Wipe All Data job.
 *
 * The wipe runs as one transaction per plan group (see wipe-plan.mjs), so one request never holds a long
 * transaction, and each request advances the job only within STEP_BUDGET_MS. Progress is stored in WipeJob. The
 * dialog polls the status endpoint, and each poll advances the job. A job that is not advanced (for example, the
 * admin closed the page) waits until the next poll or the next time someone opens Wipe All Data.
 *
 * The table is created with raw SQL on first use, like WipeProtectionConfig. Its matching SQL is in
 * packages/database/prisma/manual-migrations/20261209_wipe_protection.sql.
 *
 * Error text stored on a job is generic. Details go to the server log only.
 */

export interface WipeJobView {
  id: string;
  status: string;
  stepIndex: number;
  stepCount: number;
  stepLabel: string | null;
  progress: string;
  error: string | null;
  requestedBy: string | null;
  createdAt: string;
  finishedAt: string | null;
}

const JOB_CREATE_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "WipeJob" (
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
  )`,
  // Only one row can hold ACTIVE at a time. NULL (finished jobs) does not conflict in PostgreSQL.
  `CREATE UNIQUE INDEX IF NOT EXISTS "WipeJob_activeKey_key" ON "WipeJob"("activeKey")`,
];

let jobTablesReady: Promise<void> | null = null;
function ensureJobTables(): Promise<void> {
  jobTablesReady ??= (async () => {
    for (const statement of JOB_CREATE_STATEMENTS) await prisma.$executeRawUnsafe(statement);
  })().catch((error) => {
    jobTablesReady = null;
    throw error;
  });
  return jobTablesReady;
}

interface JobRow {
  id: string;
  status: string;
  stepIndex: number;
  stepCount: number;
  stepLabel: string | null;
  error: string | null;
  requestedByUsername: string | null;
  createdAt: Date;
  finishedAt: Date | null;
}

const JOB_COLUMNS = `"id", "status", "stepIndex", "stepCount", "stepLabel", "error", "requestedByUsername", "createdAt", "finishedAt"`;

function toView(row: JobRow): WipeJobView {
  return {
    id: row.id,
    status: row.status,
    stepIndex: row.stepIndex,
    stepCount: row.stepCount,
    stepLabel: row.stepLabel,
    progress: describeProgress(row.status, row.stepIndex, row.stepCount, row.stepLabel ?? ''),
    error: row.error,
    requestedBy: row.requestedByUsername,
    createdAt: new Date(row.createdAt).toISOString(),
    finishedAt: row.finishedAt ? new Date(row.finishedAt).toISOString() : null,
  };
}

const SCOPE_TEXT = WIPE_PLAN.map((group) => group.label).join('; ');

function isUniqueViolation(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return /unique constraint|23505|WipeJob_activeKey/i.test(text);
}

export type CreateWipeJobResult = { ok: true; job: WipeJobView } | { ok: false; activeJobId: string | null };

/**
 * Accepts a wipe. Returns ok:false with the active job's id when another wipe is already PENDING or RUNNING, so the
 * caller can show that job instead of starting a second one. The caller must check the protection password first.
 */
export async function createWipeJob(actor: WipeActor): Promise<CreateWipeJobResult> {
  await ensureJobTables();
  const id = randomUUID();
  try {
    await prisma.$executeRaw`
      INSERT INTO "WipeJob" ("id", "status", "activeKey", "stepIndex", "stepCount", "requestedById", "requestedByUsername")
      VALUES (${id}, ${WIPE_JOB_STATUS.PENDING}, ${ACTIVE_KEY}, 0, ${WIPE_STEP_COUNT}, ${actor.id}, ${actor.username})`;
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, activeJobId: (await getActiveWipeJob())?.id ?? null };
    throw error;
  }
  await recordWipeEvent(actor, 'WIPE_ALL_DATA', 'STARTED', `Job ${id}; scope: ${SCOPE_TEXT}`).catch((error) =>
    console.error('Could not record the wipe start:', error instanceof Error ? error.message : 'unknown error'),
  );
  const job = await getWipeJob(id);
  if (!job) throw new Error('The wipe job was created but could not be read back.');
  return { ok: true, job };
}

export async function getWipeJob(id: string): Promise<WipeJobView | null> {
  await ensureJobTables();
  const rows = await prisma.$queryRawUnsafe<JobRow[]>(`SELECT ${JOB_COLUMNS} FROM "WipeJob" WHERE "id" = $1`, id);
  return rows[0] ? toView(rows[0]) : null;
}

export async function getActiveWipeJob(): Promise<WipeJobView | null> {
  await ensureJobTables();
  const rows = await prisma.$queryRaw<JobRow[]>`SELECT ${JOB_COLUMNS} FROM "WipeJob" WHERE "activeKey" = ${ACTIVE_KEY} LIMIT 1`;
  return rows[0] ? toView(rows[0]) : null;
}

/** Runs one plan group inside one transaction. Either every table in the group is deleted, or none is. */
async function runGroup(tables: readonly string[], seedCoreAccounts: () => Promise<void>): Promise<void> {
  await prisma.$transaction(
    async (tx) => {
      for (const table of tables) {
        if (table === 'challanGenealogy') {
          await tx.challan.updateMany({ data: { parentChallanId: null } });
        } else if (table === 'seedCoreAccounts') {
          await seedCoreAccounts();
        } else {
          // Table names come from WIPE_PLAN, which wipe-plan.test.mjs checks against the Prisma schema.
          await (tx as unknown as Record<string, { deleteMany: (args: object) => Promise<unknown> }>)[table].deleteMany({});
        }
      }
    },
    { maxWait: 20000, timeout: 60000 },
  );
}

/** Re-creates the core departments and station accounts. Users are reset to their department, never deleted. */
async function seedCoreAccounts(): Promise<void> {
  // Core users that have to be recreated get an unguessable PIN; an administrator must set a real one.
  const unusablePin = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
  const departments = [
    { code: 'ADMIN', name: 'Administration', sequenceOrder: 0 },
    { code: 'PROGRAMMING', name: 'Programming Department', sequenceOrder: 1 },
    { code: 'STORE', name: 'Fabric Store Department', sequenceOrder: 2 },
    { code: 'DYEING', name: 'Dyeing Department', sequenceOrder: 3 },
    { code: 'EMBROIDERY', name: 'Embroidery Department', sequenceOrder: 4 },
    { code: 'QC1', name: 'Dyeing QC', sequenceOrder: 5 },
    { code: 'FINISHING', name: 'Finishing & Packing', sequenceOrder: 6 },
  ];
  const coreUsers = [
    { username: 'admin', fullName: 'System Administrator', email: 'admin@subhamfabrics.com', dept: 'ADMIN' },
    { username: 'program', fullName: 'Programming Incharge', email: 'programming@subhamfabrics.com', dept: 'PROGRAMMING' },
    { username: 'store', fullName: 'Fabric Store Incharge', email: 'store@subhamfabrics.com', dept: 'STORE' },
    { username: 'dyeing', fullName: 'Dyeing Incharge', email: 'dyeing@subhamfabrics.com', dept: 'DYEING' },
  ];
  await prisma.$transaction(
    async (tx) => {
      for (const d of departments) {
        await tx.department.upsert({ where: { code: d.code }, update: { name: d.name, sequenceOrder: d.sequenceOrder }, create: d });
      }
      for (const u of coreUsers) {
        const existing = await tx.user.findFirst({ where: { username: u.username } });
        if (!existing) {
          await tx.user.create({
            data: { username: u.username, fullName: u.fullName, email: u.email, passwordHash: unusablePin, departmentCode: u.dept, isActive: true },
          });
        } else {
          await tx.user.update({ where: { id: existing.id }, data: { departmentCode: u.dept, isActive: true } });
        }
      }
    },
    { maxWait: 20000, timeout: 60000 },
  );
}

async function finishJob(jobId: string, status: string, error: string | null): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "WipeJob" SET "status" = ${status}, "activeKey" = NULL, "leaseUntil" = NULL, "error" = ${error},
      "finishedAt" = now(), "updatedAt" = now()
    WHERE "id" = ${jobId} AND "activeKey" = ${ACTIVE_KEY}`;
}

/**
 * Advances a job by as many plan groups as fit in `budgetMs`, then returns. Only one caller holds the lease at a
 * time (checked in the UPDATE), so two polls cannot run the same group together. A group that is interrupted
 * because the lease expired is run again by the next caller; every group is idempotent.
 */
export async function advanceWipeJob(jobId: string, budgetMs = STEP_BUDGET_MS): Promise<WipeJobView | null> {
  await ensureJobTables();
  const claimed = await prisma.$queryRaw<Array<{ stepIndex: number; requestedById: string | null; requestedByUsername: string | null }>>`
    UPDATE "WipeJob" SET "status" = ${WIPE_JOB_STATUS.RUNNING}, "startedAt" = COALESCE("startedAt", now()),
      "leaseUntil" = now() + (${LEASE_SECONDS} * interval '1 second'), "updatedAt" = now()
    WHERE "id" = ${jobId} AND "activeKey" = ${ACTIVE_KEY} AND ("leaseUntil" IS NULL OR "leaseUntil" < now())
    RETURNING "stepIndex", "requestedById", "requestedByUsername"`;
  if (claimed.length === 0) return getWipeJob(jobId);

  const actor: WipeActor = { id: claimed[0].requestedById ?? '', username: claimed[0].requestedByUsername ?? 'unknown' };
  const startedAt = Date.now();
  let stepIndex = claimed[0].stepIndex;

  try {
    while (stepIndex < WIPE_PLAN.length) {
      if (!shouldStartStep(startedAt, Date.now(), budgetMs)) break;
      const group = WIPE_PLAN[stepIndex];
      await runGroup(group.tables, seedCoreAccounts);
      stepIndex += 1;
      await prisma.$executeRaw`
        UPDATE "WipeJob" SET "stepIndex" = ${stepIndex}, "stepLabel" = ${group.label},
          "leaseUntil" = now() + (${LEASE_SECONDS} * interval '1 second'), "updatedAt" = now()
        WHERE "id" = ${jobId}`;
    }
  } catch (error) {
    const failedGroup = WIPE_PLAN[stepIndex]?.label ?? 'unknown step';
    console.error(`Wipe job ${jobId} failed at "${failedGroup}":`, error instanceof Error ? error.message : 'unknown error');
    await finishJob(jobId, WIPE_JOB_STATUS.FAILED, 'The wipe stopped with an error. The failed step was rolled back. Check the server log.');
    await recordWipeEvent(
      actor,
      'WIPE_ALL_DATA',
      'FAILED',
      `Job ${jobId}: stopped at step ${stepIndex + 1} of ${WIPE_STEP_COUNT} (${failedGroup}). Earlier steps are committed.`,
    ).catch(() => {});
    return getWipeJob(jobId);
  }

  if (statusAfterProgress(stepIndex, WIPE_PLAN.length) === WIPE_JOB_STATUS.COMPLETED) {
    await finishJob(jobId, WIPE_JOB_STATUS.COMPLETED, null);
    await recordWipeEvent(actor, 'WIPE_ALL_DATA', 'COMPLETED', `Job ${jobId}: all ${WIPE_STEP_COUNT} steps committed.`).catch((error) =>
      console.error('Could not record the completed wipe:', error instanceof Error ? error.message : 'unknown error'),
    );
  } else {
    // Out of budget: release the lease so the next poll continues straight away.
    await prisma.$executeRaw`UPDATE "WipeJob" SET "leaseUntil" = NULL, "updatedAt" = now() WHERE "id" = ${jobId} AND "activeKey" = ${ACTIVE_KEY}`;
  }
  return getWipeJob(jobId);
}
