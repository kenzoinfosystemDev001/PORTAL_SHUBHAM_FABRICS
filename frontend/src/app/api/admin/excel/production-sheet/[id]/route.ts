import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { loadSheetById } from '@/lib/reports/report-data';
import { auditReport } from '@/lib/reports/report-request';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * GET /api/admin/excel/production-sheet/[id]: one Production Sheet as an editable .xlsx. Administrators only.
 *
 * Every step runs inside the try block and returns JSON on failure, naming the step (for example "build"). The
 * Excel library is loaded inside the try block too, so a loading failure is reported rather than returned as a bare
 * HTTP 500. Administrators also get the underlying error message. The audit record is written after the file is
 * built; if that write fails it is logged and the download still proceeds.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  let stage = 'start';
  let isAdmin = false;
  try {
    stage = 'auth';
    const { user, response } = await requireUser(request, { admin: true });
    if (!user) return response;
    isAdmin = user.isAdmin;

    stage = 'params';
    const { id } = await context.params;

    stage = 'load';
    const sheet = await loadSheetById(id);
    if (!sheet) return NextResponse.json({ error: 'This Production Sheet no longer exists.' }, { status: 404 });

    stage = 'build-load';
    const { productionSheetWorkbook } = await import('@/lib/reports/record-export');

    stage = 'build';
    const buffer = await productionSheetWorkbook(sheet);
    const safe = String(sheet.programSerialNo || sheet.programNumber).replace(/[^A-Za-z0-9_-]+/g, '_');

    stage = 'audit';
    try {
      await auditReport(user, 'REPORT_EXPORTED', `production-sheet:${sheet.id}`, { kind: 'production-sheet', programNumber: sheet.programNumber });
    } catch (auditError) {
      console.error('Production Sheet export: audit record not written', auditError);
    }

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': XLSX_TYPE,
        'Content-Disposition': `attachment; filename="ProductionSheet_${safe}.xlsx"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error(`Production Sheet export failed at stage "${stage}":`, error);
    const reason = isAdmin && error instanceof Error ? ` Reason: ${error.message}` : '';
    return NextResponse.json(
      { error: `The Excel file could not be created (step: ${stage}).${reason} Try again, or send this message to the administrator.` },
      { status: 500 },
    );
  }
}
