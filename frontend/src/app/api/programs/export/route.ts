import { NextResponse } from 'next/server';
import { canViewClientCode, requireUser } from '@/lib/auth/require-user';
import { loadSheetsByIds } from '@/lib/reports/report-data';
import { auditReport } from '@/lib/reports/report-request';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_SHEETS = 5000;

/**
 * POST /api/programs/export: the Production Sheets listed on the Production History screen as one .xlsx, one row per
 * sheet. Body: { ids: string[] (in screen order), filters?: string (shown under each sheet title) }.
 * Administrators and Programming only, the same people who see client codes on that screen.
 *
 * Like the single-sheet export, every step reports its name on failure, and a failed audit write never blocks the file.
 */
export async function POST(request: Request) {
  let stage = 'start';
  let isAdmin = false;
  try {
    stage = 'auth';
    const { user, response } = await requireUser(request);
    if (!user) return response;
    if (!canViewClientCode(user)) {
      return NextResponse.json({ error: 'Only the Programming department and Administrators can download Production History.' }, { status: 403 });
    }
    isAdmin = user.isAdmin;

    stage = 'params';
    const body = await request.json().catch(() => null);
    const ids: unknown = body?.ids;
    if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 64)) {
      return NextResponse.json({ error: 'Choose at least one Production Sheet to download.' }, { status: 400 });
    }
    if (ids.length > MAX_SHEETS) {
      return NextResponse.json({ error: `At most ${MAX_SHEETS} Production Sheets can be downloaded at once. Narrow the filters.` }, { status: 400 });
    }
    const filters = typeof body?.filters === 'string' && body.filters.trim() ? body.filters.trim().slice(0, 300) : 'All Production Sheets';

    stage = 'load';
    const sheets = await loadSheetsByIds([...new Set(ids as string[])]);
    if (sheets.length === 0) return NextResponse.json({ error: 'These Production Sheets no longer exist. Refresh the list.' }, { status: 404 });

    stage = 'build-load';
    const { productionHistoryWorkbook } = await import('@/lib/reports/record-export');

    stage = 'build';
    const label = `${filters}   |   ${sheets.length} Production Sheet${sheets.length === 1 ? '' : 's'}`;
    const buffer = await productionHistoryWorkbook(sheets, label);

    stage = 'audit';
    try {
      await auditReport(user, 'REPORT_EXPORTED', 'production-history', { kind: 'production-history', sheets: sheets.length, filters });
    } catch (auditError) {
      console.error('Production History export: audit record not written', auditError);
    }

    const day = new Date().toISOString().slice(0, 10);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': XLSX_TYPE,
        'Content-Disposition': `attachment; filename="Production_History_${day}.xlsx"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error(`Production History export failed at stage "${stage}":`, error);
    const reason = isAdmin && error instanceof Error ? ` Reason: ${error.message}` : '';
    return NextResponse.json(
      { error: `The Excel file could not be created (step: ${stage}).${reason} Try again, or send this message to the administrator.` },
      { status: 500 },
    );
  }
}
