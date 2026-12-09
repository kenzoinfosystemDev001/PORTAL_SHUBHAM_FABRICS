import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { apiErrorResponse } from '@/lib/api-errors';
import { signedImageUrl, SIGNED_REDIRECT_CACHE } from '@/lib/s3';
import {
  canViewDocument,
  deleteImageRecord,
  ensureDocumentImageTable,
  getImageRow,
  kindOfDocumentType,
  loadDocumentSummary,
} from '@/lib/document-images/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET ?download=1 (optional): the image, as a short-lived signed S3 URL. The access check runs here first, so the
 * private S3 object is never reachable directly.
 * DELETE: administrators only. Removes the record and its S3 object, and writes an audit entry.
 */
export async function GET(request: Request, { params }: { params: Promise<{ imageId: string }> }) {
  const { user, response } = await requireUser(request);
  if (!user) return response;
  const { imageId } = await params;
  const download = new URL(request.url).searchParams.get('download') === '1';

  try {
    await ensureDocumentImageTable();
    const row = await getImageRow(imageId);
    if (!row || row.status !== 'READY') return NextResponse.json({ error: 'Image not found.' }, { status: 404 });

    const kind = kindOfDocumentType(row.documentType);
    const doc = kind ? await loadDocumentSummary(kind, row.documentId) : null;
    if (!doc) return NextResponse.json({ error: 'Image not found.' }, { status: 404 });
    if (!canViewDocument(user, doc)) return NextResponse.json({ error: 'You do not have access to this image.' }, { status: 403 });

    const url = await signedImageUrl(row.storageKey, download ? { downloadName: row.originalFileName } : {});
    return new Response(null, { status: 302, headers: { Location: url, 'Cache-Control': SIGNED_REDIRECT_CACHE } });
  } catch (error) {
    return apiErrorResponse(error, 'The image could not be opened. Try again.', 'Document image view failed:');
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ imageId: string }> }) {
  const { user, response } = await requireUser(request, { admin: true });
  if (!user) return response;
  const { imageId } = await params;

  try {
    await ensureDocumentImageTable();
    const row = await getImageRow(imageId);
    if (!row) return NextResponse.json({ error: 'Image not found.' }, { status: 404 });
    await deleteImageRecord(row, user);
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, 'The image could not be deleted. Try again.', 'Document image delete failed:');
  }
}
