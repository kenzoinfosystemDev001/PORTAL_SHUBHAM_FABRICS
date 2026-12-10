import { randomUUID } from 'crypto';
import { prisma } from '@shubham/database';
import type { AuthenticatedUser } from '@/lib/auth/require-user';
import { userBelongsToDepartment } from '@/lib/auth/department-access';
import { writeAuditLog } from '@/lib/audit-log';
import {
  deleteImage,
  headImage,
  isS3Configured,
  presignedPutUrl,
  putImage,
  readImageHead,
} from '@/lib/s3';
import {
  DOCUMENT_TYPE,
  MAX_IMAGES_PER_DOCUMENT,
  PENDING_TTL_MS,
  UPLOAD_URL_SECONDS,
  downloadName,
  objectKey,
  verifyStoredObject,
} from '@/lib/document-images/rules.mjs';

/**
 * Images attached to a Production Sheet or a Challan (table "DocumentImage").
 *
 * - One image is stored once in a private S3 bucket and linked to its document by the document's unique ID. Nothing
 *   is copied per department: every department that may view the document sees the same image.
 * - Uploads go through the app server (POST /api/documents/:kind/:id/images/upload): the server checks the file's
 *   real type and size, writes it to S3 with its own IAM credentials, and records the row and audit entry in one
 *   step. The browser never talks to S3, so no bucket CORS rule is needed. The earlier signed-PUT routes (reserve and
 *   confirm) are no longer called by the app; they remain only so an upload started before this change can still be
 *   finished. A failed or abandoned signed upload is removed from S3 and the table.
 * - Viewing and downloading use short-lived signed GET URLs issued only after the access check.
 * - Access follows the document. A Production Sheet is visible to every signed-in user who can open the sheet (the
 *   sheet's own read rule). A Challan is visible only to its sending and receiving departments; downstream departments
 *   do not inherit access. Administrators see everything. Upload: Programming for sheets, the sending department for
 *   challans, and administrators. Delete: administrators only.
 *
 * The table is created with IF NOT EXISTS the first time it is used (same approach as the fabric photos), and the
 * same statements are in manual-migrations/20261209_document_images.sql.
 */

export type DocumentKind = 'production-sheet' | 'challan';

const CREATE_TABLE_SQL = `CREATE TABLE IF NOT EXISTS "DocumentImage" (
  "id" TEXT PRIMARY KEY,
  "documentType" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "programId" TEXT,
  "storageKey" TEXT NOT NULL UNIQUE,
  "originalFileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "fileSize" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  "uploadedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
)`;
const CREATE_INDEX_SQL = `CREATE INDEX IF NOT EXISTS "DocumentImage_document_idx" ON "DocumentImage" ("documentType", "documentId")`;

let tableReady: Promise<void> | null = null;
export function ensureDocumentImageTable(): Promise<void> {
  if (!tableReady) {
    tableReady = (async () => {
      await prisma.$executeRawUnsafe(CREATE_TABLE_SQL);
      await prisma.$executeRawUnsafe(CREATE_INDEX_SQL);
    })().catch((error) => {
      tableReady = null;
      throw error;
    });
  }
  return tableReady;
}

export interface ImageRow {
  id: string;
  documentType: string;
  documentId: string;
  programId: string | null;
  storageKey: string;
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  status: 'PENDING' | 'READY';
  uploadedById: string;
  createdAt: Date;
  uploadedByFullName: string | null;
  uploadedByUsername: string | null;
}

/** What the access rules need to know about one document. */
export interface DocumentSummary {
  kind: DocumentKind;
  documentType: string;
  documentId: string;
  programId: string | null;
  /** Departments that may view it (a user of any of them may view). */
  viewerCodes: string[];
  /** True when every signed-in user may view it (Production Sheets, matching the sheet's read rule). */
  anyoneSignedIn?: boolean;
  /** Departments that may add images to it (administrators always may). */
  uploaderCodes: string[];
}

export const kindOfDocumentType = (documentType: string): DocumentKind | null =>
  documentType === 'PRODUCTION_SHEET' ? 'production-sheet' : documentType === 'CHALLAN' ? 'challan' : null;

/** Loads the document and works out who may see and add images to it. Null when it does not exist. */
export async function loadDocumentSummary(kind: DocumentKind, id: string): Promise<DocumentSummary | null> {
  if (kind === 'production-sheet') {
    const sheet = await prisma.program.findUnique({ where: { id }, select: { id: true } });
    if (!sheet) return null;
    // Viewing follows the sheet's own read rule (GET /api/programs/[id] has no department check), so any
    // signed-in user who can open the sheet can see its images. Only Programming may add them.
    return {
      kind,
      documentType: DOCUMENT_TYPE[kind],
      documentId: sheet.id,
      programId: sheet.id,
      viewerCodes: [],
      uploaderCodes: ['PROGRAMMING'],
      anyoneSignedIn: true,
    };
  }
  const challan = await prisma.challan.findUnique({
    where: { id },
    select: { id: true, programId: true, fromDepartment: true, toDepartment: true },
  });
  if (!challan) return null;
  return {
    kind,
    documentType: DOCUMENT_TYPE[kind],
    documentId: challan.id,
    programId: challan.programId,
    // Challan images: only the issuing and receiving departments (and Admin). No PROGRAMMING access by default.
    viewerCodes: [challan.fromDepartment, challan.toDepartment],
    uploaderCodes: [challan.fromDepartment],
  };
}

export const canViewDocument = (user: AuthenticatedUser, doc: DocumentSummary) =>
  user.isAdmin || doc.anyoneSignedIn === true || doc.viewerCodes.some((code) => userBelongsToDepartment(user, code));

export const canUploadToDocument = (user: AuthenticatedUser, doc: DocumentSummary) =>
  user.isAdmin || doc.uploaderCodes.some((code) => userBelongsToDepartment(user, code));

const IMAGE_COLUMNS = `i."id", i."documentType", i."documentId", i."programId", i."storageKey", i."originalFileName",
  i."mimeType", i."fileSize", i."status", i."uploadedById", i."createdAt",
  u."fullName" AS "uploadedByFullName", u."username" AS "uploadedByUsername"`;

/** Images of one document. Pending (unconfirmed) uploads are included only when `includePending` is set. */
export async function listImages(doc: DocumentSummary, includePending = false): Promise<ImageRow[]> {
  const rows = await prisma.$queryRawUnsafe<ImageRow[]>(
    `SELECT ${IMAGE_COLUMNS} FROM "DocumentImage" i LEFT JOIN "User" u ON u."id" = i."uploadedById"
     WHERE i."documentType" = $1 AND i."documentId" = $2 AND ($3 OR i."status" = 'READY')
     ORDER BY i."createdAt" ASC`,
    doc.documentType,
    doc.documentId,
    includePending,
  );
  return rows;
}

export async function countImages(doc: DocumentSummary): Promise<number> {
  const rows = await prisma.$queryRawUnsafe<{ count: bigint | number }[]>(
    `SELECT COUNT(*) AS "count" FROM "DocumentImage" WHERE "documentType" = $1 AND "documentId" = $2`,
    doc.documentType,
    doc.documentId,
  );
  return Number(rows[0]?.count ?? 0);
}

export async function getImageRow(id: string): Promise<ImageRow | null> {
  const rows = await prisma.$queryRawUnsafe<ImageRow[]>(
    `SELECT ${IMAGE_COLUMNS} FROM "DocumentImage" i LEFT JOIN "User" u ON u."id" = i."uploadedById" WHERE i."id" = $1`,
    id,
  );
  return rows[0] ?? null;
}

/** The public shape of an image: no storage key, only what the page shows and the links to view or download it. */
export function publicImage(row: ImageRow) {
  const uploadedBy = row.uploadedByFullName || row.uploadedByUsername || null;
  return {
    id: row.id,
    fileName: row.originalFileName,
    mimeType: row.mimeType,
    fileSize: Number(row.fileSize),
    uploadedAt: row.createdAt,
    uploadedBy,
    viewUrl: `/api/document-images/${row.id}`,
    downloadUrl: `/api/document-images/${row.id}?download=1`,
  };
}

/** Creates a PENDING row and returns the signed URL the browser uploads the file to. */
export async function reservePendingImage(
  doc: DocumentSummary,
  user: AuthenticatedUser,
  file: { fileName: string; mimeType: string; fileSize: number },
) {
  const id = randomUUID();
  const key = objectKey(doc.kind, doc.documentId, file.mimeType, randomUUID());
  await prisma.$executeRawUnsafe(
    `INSERT INTO "DocumentImage" ("id","documentType","documentId","programId","storageKey","originalFileName","mimeType","fileSize","status","uploadedById","createdAt","updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'PENDING',$9,NOW(),NOW())`,
    id,
    doc.documentType,
    doc.documentId,
    doc.programId,
    key,
    downloadName(file.fileName, file.mimeType),
    file.mimeType,
    file.fileSize,
    user.id,
  );
  const uploadUrl = await presignedPutUrl(key, file.mimeType, UPLOAD_URL_SECONDS);
  return { imageId: id, uploadUrl, contentType: file.mimeType };
}

/**
 * Stores one already-checked file: the object goes to S3 first, then the READY row and its audit entry are written in
 * one transaction. If the database write fails, the S3 object is removed so no unreferenced file is left behind.
 */
/** Thrown when a document is already full. The upload route turns it into a 400 with this message. */
export class ImageLimitError extends Error {}

export async function storeImageThroughServer(
  doc: DocumentSummary,
  user: AuthenticatedUser,
  file: { fileName: string; mimeType: string; bytes: Uint8Array },
): Promise<ImageRow> {
  const id = randomUUID();
  const key = objectKey(doc.kind, doc.documentId, file.mimeType, randomUUID());
  const fileName = downloadName(file.fileName, file.mimeType);
  await putImage(key, file.bytes, file.mimeType);
  try {
    await prisma.$transaction(async (tx) => {
      // Serialise uploads to the same document, then count inside the same transaction, so two uploads at once
      // cannot both pass a count of 49 and push the document past MAX_IMAGES_PER_DOCUMENT.
      await tx.$queryRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))::text AS "locked"`, `${doc.documentType}:${doc.documentId}`);
      const counted = await tx.$queryRawUnsafe<{ count: bigint | number }[]>(
        `SELECT COUNT(*) AS "count" FROM "DocumentImage" WHERE "documentType" = $1 AND "documentId" = $2`,
        doc.documentType,
        doc.documentId,
      );
      if (Number(counted[0]?.count ?? 0) >= MAX_IMAGES_PER_DOCUMENT) {
        throw new ImageLimitError(`This document already has ${MAX_IMAGES_PER_DOCUMENT} images, the limit.`);
      }
      await tx.$executeRawUnsafe(
        `INSERT INTO "DocumentImage" ("id","documentType","documentId","programId","storageKey","originalFileName","mimeType","fileSize","status","uploadedById","createdAt","updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'READY',$9,NOW(),NOW())`,
        id,
        doc.documentType,
        doc.documentId,
        doc.programId,
        key,
        fileName,
        file.mimeType,
        file.bytes.length,
        user.id,
      );
      await writeAuditLog(tx as any, {
        actorId: user.id,
        action: 'DOCUMENT_IMAGE_UPLOADED',
        entity: doc.documentType,
        entityId: doc.documentId,
        after: { imageId: id, fileName, mimeType: file.mimeType, fileSize: file.bytes.length },
      });
    });
  } catch (error) {
    await deleteImage(key).catch(() => undefined);
    throw error;
  }
  const row = await getImageRow(id);
  if (!row) throw new Error('The image was stored but could not be read back.');
  return row;
}

/** Removes a pending or rejected image: the row first, then its S3 object (best effort). */
export async function discardImage(row: Pick<ImageRow, 'id' | 'storageKey'>) {
  await prisma.$executeRawUnsafe(`DELETE FROM "DocumentImage" WHERE "id" = $1`, row.id);
  await deleteImage(row.storageKey);
}

/** Pending uploads that were never confirmed are removed, so no orphaned S3 object stays behind. */
export async function cleanupStalePending(doc: DocumentSummary) {
  const cutoff = new Date(Date.now() - PENDING_TTL_MS);
  const stale = await prisma.$queryRawUnsafe<{ id: string; storageKey: string }[]>(
    `SELECT "id", "storageKey" FROM "DocumentImage"
     WHERE "documentType" = $1 AND "documentId" = $2 AND "status" = 'PENDING' AND "createdAt" < $3`,
    doc.documentType,
    doc.documentId,
    cutoff,
  );
  for (const row of stale) await discardImage(row);
}

export type FinishResult =
  | { ok: true; row: ImageRow }
  | { ok: false; status: number; error: string };

/** Checks the uploaded object in S3 and marks the image READY, or removes it when the check fails. */
export async function finishUpload(row: ImageRow, user: AuthenticatedUser): Promise<FinishResult> {
  const head = await headImage(row.storageKey);
  if (!head) return { ok: false, status: 409, error: 'The upload has not finished. Try again.' };

  const leadingBytes = head.size > 0 ? await readImageHead(row.storageKey, 12) : new Uint8Array(0);
  const verdict = verifyStoredObject({
    declaredSize: Number(row.fileSize),
    declaredMime: row.mimeType,
    storedSize: head.size,
    leadingBytes,
  });
  if (!verdict.ok) {
    await discardImage(row);
    return { ok: false, status: 400, error: verdict.error ?? 'The uploaded file was rejected.' };
  }

  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`UPDATE "DocumentImage" SET "status" = 'READY', "updatedAt" = NOW() WHERE "id" = $1`, row.id);
    await writeAuditLog(tx as any, {
      actorId: user.id,
      action: 'DOCUMENT_IMAGE_UPLOADED',
      entity: row.documentType,
      entityId: row.documentId,
      after: { imageId: row.id, fileName: row.originalFileName, mimeType: row.mimeType, fileSize: Number(row.fileSize) },
    });
  });
  const ready = await getImageRow(row.id);
  return { ok: true, row: ready ?? { ...row, status: 'READY' } };
}

/** Removes a confirmed image: row and audit entry in one transaction, then its S3 object. Administrators only. */
export async function deleteImageRecord(row: ImageRow, user: AuthenticatedUser) {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`DELETE FROM "DocumentImage" WHERE "id" = $1`, row.id);
    await writeAuditLog(tx as any, {
      actorId: user.id,
      action: 'DOCUMENT_IMAGE_DELETED',
      entity: row.documentType,
      entityId: row.documentId,
      before: { imageId: row.id, fileName: row.originalFileName, mimeType: row.mimeType, fileSize: Number(row.fileSize) },
    });
  });
  await deleteImage(row.storageKey);
}

export const storageReady = () => isS3Configured();
