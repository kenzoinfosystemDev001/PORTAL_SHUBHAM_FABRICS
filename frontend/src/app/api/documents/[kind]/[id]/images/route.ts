import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { apiErrorResponse } from '@/lib/api-errors';
import { isS3Configured } from '@/lib/s3';
import {
  canUploadToDocument,
  canViewDocument,
  cleanupStalePending,
  countImages,
  discardImage,
  ensureDocumentImageTable,
  listImages,
  loadDocumentSummary,
  publicImage,
  reservePendingImage,
  type DocumentKind,
} from '@/lib/document-images/server';
import {
  MAX_IMAGES_PER_DOCUMENT,
  MAX_IMAGE_BYTES,
  DOCUMENT_KINDS,
  validateBatch,
  validateNewFile,
} from '@/lib/document-images/rules.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ kind: string; id: string }> };

const parseKind = (value: string): DocumentKind | null =>
  (DOCUMENT_KINDS as string[]).includes(value) ? (value as DocumentKind) : null;

/** GET: the images of a document the user may view, plus what the user may do with them. */
export async function GET(request: Request, { params }: Ctx) {
  const { user, response } = await requireUser(request);
  if (!user) return response;
  const { kind: rawKind, id } = await params;
  const kind = parseKind(rawKind);
  if (!kind) return NextResponse.json({ error: 'Unknown document type.' }, { status: 404 });

  try {
    await ensureDocumentImageTable();
    const doc = await loadDocumentSummary(kind, id);
    if (!doc) return NextResponse.json({ error: 'This document no longer exists.' }, { status: 404 });
    if (!canViewDocument(user, doc)) return NextResponse.json({ error: 'You do not have access to this document.' }, { status: 403 });

    const rows = await listImages(doc);
    return NextResponse.json({
      images: rows.map(publicImage),
      count: rows.length,
      maxImages: MAX_IMAGES_PER_DOCUMENT,
      maxBytes: MAX_IMAGE_BYTES,
      canUpload: canUploadToDocument(user, doc),
      canDelete: user.isAdmin,
      storageReady: isS3Configured(),
    });
  } catch (error) {
    return apiErrorResponse(error, 'The images could not be loaded. Try again.', 'Document images (list) failed:');
  }
}

/**
 * POST: reserves an upload for each file and returns a signed URL per file. The browser then sends the file to S3
 * and calls /api/document-images/:imageId/confirm. Body: { files: [{ fileName, mimeType, fileSize }] }.
 */
export async function POST(request: Request, { params }: Ctx) {
  const { user, response } = await requireUser(request);
  if (!user) return response;
  const { kind: rawKind, id } = await params;
  const kind = parseKind(rawKind);
  if (!kind) return NextResponse.json({ error: 'Unknown document type.' }, { status: 404 });

  try {
    const doc = await loadDocumentSummary(kind, id);
    if (!doc) return NextResponse.json({ error: 'This document no longer exists.' }, { status: 404 });
    if (!canUploadToDocument(user, doc)) return NextResponse.json({ error: 'You cannot add images to this document.' }, { status: 403 });
    if (!isS3Configured()) {
      return NextResponse.json({ error: 'Image storage is not set up yet. Ask an administrator.' }, { status: 503 });
    }

    const body = await request.json().catch(() => null);
    const files = Array.isArray(body?.files) ? body.files : null;

    await ensureDocumentImageTable();
    await cleanupStalePending(doc);
    const existing = await countImages(doc);

    const batch = validateBatch(files, existing);
    if (!batch.ok) return NextResponse.json({ error: batch.error }, { status: 400 });
    for (const file of files) {
      const check = validateNewFile({
        fileName: file?.fileName,
        mimeType: file?.mimeType,
        fileSize: Number(file?.fileSize),
      });
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
    }

    const reserved: { imageId: string; uploadUrl: string; contentType: string }[] = [];
    try {
      for (const file of files) {
        reserved.push(
          await reservePendingImage(doc, user, {
            fileName: String(file.fileName),
            mimeType: String(file.mimeType),
            fileSize: Number(file.fileSize),
          }),
        );
      }
    } catch (error) {
      // A failure part way through: remove what was reserved so no half-made batch is left behind.
      for (const r of reserved) await discardImage({ id: r.imageId, storageKey: '' }).catch(() => undefined);
      throw error;
    }
    return NextResponse.json({ uploads: reserved });
  } catch (error) {
    return apiErrorResponse(error, 'The upload could not be prepared. Try again.', 'Document images (reserve) failed:');
  }
}
