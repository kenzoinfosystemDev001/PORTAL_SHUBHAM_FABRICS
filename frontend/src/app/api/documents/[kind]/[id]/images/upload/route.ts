import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { apiErrorResponse } from '@/lib/api-errors';
import { isS3Configured } from '@/lib/s3';
import {
  ImageLimitError,
  canUploadToDocument,
  countImages,
  ensureDocumentImageTable,
  loadDocumentSummary,
  publicImage,
  storeImageThroughServer,
  type DocumentKind,
} from '@/lib/document-images/server';
import {
  DOCUMENT_KINDS,
  MAX_PROXY_IMAGE_BYTES,
  remainingImageCapacity,
  sniffImageType,
  validateBatch,
  validateNewFile,
} from '@/lib/document-images/rules.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ kind: string; id: string }> };

const parseKind = (value: string): DocumentKind | null =>
  (DOCUMENT_KINDS as string[]).includes(value) ? (value as DocumentKind) : null;

/**
 * POST multipart/form-data with one `file` field. The file goes through this server to S3, so the browser never
 * needs direct access to the bucket (no CORS rule). Returns the saved image as soon as its row is written.
 */
export async function POST(request: Request, { params }: Ctx) {
  const { user, response } = await requireUser(request);
  if (!user) return response;
  const { kind: rawKind, id } = await params;
  const kind = parseKind(rawKind);
  if (!kind) return NextResponse.json({ error: 'Unknown document type.' }, { status: 404 });

  try {
    const declaredLength = Number(request.headers.get('content-length') || 0);
    if (declaredLength > MAX_PROXY_IMAGE_BYTES + 64 * 1024) {
      return NextResponse.json({ error: 'This image is too large to send. Choose a smaller photo.' }, { status: 413 });
    }

    await ensureDocumentImageTable();
    const doc = await loadDocumentSummary(kind, id);
    if (!doc) return NextResponse.json({ error: 'This document no longer exists.' }, { status: 404 });
    if (!canUploadToDocument(user, doc)) return NextResponse.json({ error: 'You cannot add images to this document.' }, { status: 403 });
    if (!isS3Configured()) {
      return NextResponse.json({ error: 'Image storage is not set up yet. Ask an administrator.' }, { status: 503 });
    }

    const form = await request.formData().catch(() => null);
    const entry = form?.get('file');
    if (!(entry instanceof File)) return NextResponse.json({ error: 'Choose an image to upload.' }, { status: 400 });

    const existing = await countImages(doc);
    const batch = validateBatch([entry], existing);
    if (!batch.ok) return NextResponse.json({ error: batch.error }, { status: 400 });

    const check = validateNewFile({ fileName: entry.name, mimeType: entry.type, fileSize: entry.size });
    if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
    if (entry.size > MAX_PROXY_IMAGE_BYTES) {
      return NextResponse.json({ error: 'This image is too large to send. Choose a smaller photo.' }, { status: 413 });
    }

    const bytes = new Uint8Array(await entry.arrayBuffer());
    if (sniffImageType(bytes) !== entry.type) {
      return NextResponse.json({ error: `"${entry.name}" is not a valid ${entry.type.replace('image/', '').toUpperCase()} image.` }, { status: 400 });
    }

    const row = await storeImageThroughServer(doc, user, { fileName: entry.name, mimeType: entry.type, bytes });
    return NextResponse.json({ image: publicImage(row), remaining: remainingImageCapacity(existing + 1) });
  } catch (error) {
    if (error instanceof ImageLimitError) return NextResponse.json({ error: error.message }, { status: 400 });
    return apiErrorResponse(error, 'The image could not be saved. Try again.', 'Document image upload failed:');
  }
}
