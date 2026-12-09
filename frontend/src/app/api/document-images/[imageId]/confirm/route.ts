import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { apiErrorResponse } from '@/lib/api-errors';
import {
  canUploadToDocument,
  discardImage,
  ensureDocumentImageTable,
  finishUpload,
  getImageRow,
  kindOfDocumentType,
  loadDocumentSummary,
  publicImage,
} from '@/lib/document-images/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * POST: called by the browser after it has sent the file to S3. The server checks the stored object (size and real
 * file type), then marks the image READY and writes the audit entry. Only the user who started the upload may confirm it.
 */
export async function POST(request: Request, { params }: { params: Promise<{ imageId: string }> }) {
  const { user, response } = await requireUser(request);
  if (!user) return response;
  const { imageId } = await params;

  try {
    await ensureDocumentImageTable();
    const row = await getImageRow(imageId);
    if (!row) return NextResponse.json({ error: 'This upload no longer exists. Choose the image again.' }, { status: 404 });
    if (row.uploadedById !== user.id && !user.isAdmin) {
      return NextResponse.json({ error: 'Only the person who started this upload can confirm it.' }, { status: 403 });
    }

    const kind = kindOfDocumentType(row.documentType);
    const doc = kind ? await loadDocumentSummary(kind, row.documentId) : null;
    if (!doc || !canUploadToDocument(user, doc)) {
      await discardImage(row).catch(() => undefined);
      return NextResponse.json({ error: 'You cannot add images to this document.' }, { status: 403 });
    }

    if (row.status === 'READY') return NextResponse.json({ image: publicImage(row) });
    if (row.status !== 'PENDING') return NextResponse.json({ error: 'This upload cannot be confirmed.' }, { status: 409 });

    const result = await finishUpload(row, user);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ image: publicImage(result.row) });
  } catch (error) {
    return apiErrorResponse(error, 'The image could not be confirmed. Try again.', 'Document image confirm failed:');
  }
}
