import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@shubham/database';
import { LOCKOUT_MINUTES, MAX_FAILED_ATTEMPTS, lockMinutesLeft } from '@/lib/wipe-protection-rules.mjs';

/**
 * Wipe All Data protection: one backend-stored password (bcrypt hash only) that the Super Admin must type
 * before the wipe runs, plus the lockout and wipe lock that guard it.
 *
 * Tables are created with raw SQL on first use (same pattern as lib/fabric-photos-server.ts), so no Prisma
 * schema change or client regeneration is needed. The matching SQL is in
 * packages/database/prisma/manual-migrations/20261209_wipe_protection.sql.
 *
 * Nothing here returns the hash, and nothing logs a password. Only the backend reads these tables; no API
 * route returns the hash.
 */

const BCRYPT_COST = 12;
const SINGLETON = 'singleton';

export class WipeProtectionError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

/** Turns a wipe-protection error into a JSON response. Unknown errors get `fallback` only, never the raw message. */
export function protectionErrorResponse(error: unknown, fallback: string): NextResponse {
  if (error instanceof WipeProtectionError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error(fallback, error instanceof Error ? error.message : 'unknown error');
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export interface WipeActor {
  id: string;
  username: string;
}

const CREATE_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "WipeProtectionConfig" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "passwordHash" TEXT NOT NULL,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WipeProtectionConfig_singleton" CHECK ("id" = 'singleton')
  )`,
  `CREATE TABLE IF NOT EXISTS "WipeSecurityEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "actorId" TEXT,
    "actorUsername" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "WipeSecurityEvent_createdAt_idx" ON "WipeSecurityEvent"("createdAt")`,
];

let tablesReady: Promise<void> | null = null;
function ensureTables(): Promise<void> {
  tablesReady ??= (async () => {
    for (const statement of CREATE_STATEMENTS) await prisma.$executeRawUnsafe(statement);
  })().catch((error) => {
    tablesReady = null;
    throw error;
  });
  return tablesReady;
}

interface ConfigRow {
  passwordHash: string;
  failedAttempts: number;
  lockedUntil: Date | null;
  updatedAt: Date;
}

async function loadConfig(): Promise<ConfigRow | null> {
  await ensureTables();
  const rows = await prisma.$queryRaw<ConfigRow[]>`
    SELECT "passwordHash", "failedAttempts", "lockedUntil", "updatedAt"
    FROM "WipeProtectionConfig" WHERE "id" = ${SINGLETON}`;
  return rows[0] ?? null;
}

/** Records an event in WipeSecurityEvent. The wipe never deletes this table. `detail` must never hold a secret. */
export async function recordWipeEvent(actor: WipeActor | null, action: string, status: string, detail = ''): Promise<void> {
  await ensureTables();
  await prisma.$executeRaw`
    INSERT INTO "WipeSecurityEvent" ("id", "action", "status", "actorId", "actorUsername", "detail")
    VALUES (${randomUUID()}, ${action}, ${status}, ${actor?.id ?? null}, ${actor?.username ?? null}, ${detail.slice(0, 500)})`;
}

/** Public, non-secret status for the Admin Console. Never includes the hash. */
export async function wipeProtectionStatus(): Promise<{ configured: boolean; updatedAt: string | null; lockedMinutes: number }> {
  const config = await loadConfig();
  return {
    configured: Boolean(config),
    updatedAt: config ? new Date(config.updatedAt).toISOString() : null,
    lockedMinutes: lockMinutesLeft(config?.lockedUntil ?? null),
  };
}

/**
 * Checks a secret (the wipe password, or the Super Admin's login PIN for a reset) with a lockout:
 * after MAX_FAILED_ATTEMPTS wrong tries the check is refused for LOCKOUT_MINUTES. A correct try clears the count.
 * `compare` receives the stored hash and must return true only for a match.
 */
export async function verifyWithLockout(
  actor: WipeActor,
  action: string,
  label: string,
  compare: (hash: string) => Promise<boolean>,
): Promise<void> {
  const config = await loadConfig();
  if (!config) {
    throw new WipeProtectionError('The Wipe Protection Password is not set up yet. Create it in Admin Console first.', 409);
  }
  const waitMinutes = lockMinutesLeft(config.lockedUntil);
  if (waitMinutes > 0) {
    throw new WipeProtectionError(`Too many failed attempts. Try again in ${waitMinutes} minute${waitMinutes === 1 ? '' : 's'}.`, 429);
  }

  const matches = await compare(config.passwordHash).catch(() => false);
  if (matches) {
    if (config.failedAttempts > 0) {
      await prisma.$executeRaw`UPDATE "WipeProtectionConfig" SET "failedAttempts" = 0, "lockedUntil" = NULL WHERE "id" = ${SINGLETON}`;
    }
    return;
  }

  // Counted in the database and updated in one statement, so parallel wrong attempts cannot skip the count.
  const [after] = await prisma.$queryRaw<Array<{ failedAttempts: number; lockedUntil: Date | null }>>`
    UPDATE "WipeProtectionConfig" SET
      "failedAttempts" = "failedAttempts" + 1,
      "lockedUntil" = CASE WHEN "failedAttempts" + 1 >= ${MAX_FAILED_ATTEMPTS}
        THEN now() + (${LOCKOUT_MINUTES} * interval '1 minute') ELSE "lockedUntil" END
    WHERE "id" = ${SINGLETON}
    RETURNING "failedAttempts", "lockedUntil"`;
  const locked = lockMinutesLeft(after?.lockedUntil ?? null) > 0;
  await recordWipeEvent(actor, action, locked ? 'LOCKED' : 'WRONG_PASSWORD', `${label}; failed attempts: ${after?.failedAttempts ?? '?'}`);
  if (locked) {
    throw new WipeProtectionError(`Too many failed attempts. Locked for ${LOCKOUT_MINUTES} minutes.`, 429);
  }
  throw new WipeProtectionError(`Incorrect ${label}.`, 401);
}

/** Saves a new hash. `create` only when nothing is set yet; `change` and `reset` only when something is. */
export async function storeWipeProtectionPassword(
  actor: WipeActor,
  newPassword: string,
  mode: 'create' | 'change' | 'reset',
): Promise<void> {
  await ensureTables();
  const hash = await bcrypt.hash(newPassword, BCRYPT_COST);
  const count =
    mode === 'create'
      ? await prisma.$executeRaw`
          INSERT INTO "WipeProtectionConfig" ("id", "passwordHash", "updatedById", "updatedAt")
          VALUES (${SINGLETON}, ${hash}, ${actor.id}, now())
          ON CONFLICT ("id") DO NOTHING`
      : await prisma.$executeRaw`
          UPDATE "WipeProtectionConfig" SET "passwordHash" = ${hash}, "updatedById" = ${actor.id}, "updatedAt" = now(),
            "failedAttempts" = 0, "lockedUntil" = NULL
          WHERE "id" = ${SINGLETON}`;
  if (count === 0) {
    throw new WipeProtectionError(
      mode === 'create' ? 'The Wipe Protection Password is already set. Use Change instead.' : 'The Wipe Protection Password is not set up yet.',
      409,
    );
  }
  const action = mode === 'create' ? 'PASSWORD_CREATED' : mode === 'change' ? 'PASSWORD_CHANGED' : 'PASSWORD_RESET';
  await recordWipeEvent(actor, action, 'SUCCESS');
}

