import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { apiErrorResponse } from '@/lib/api-errors';
import { loadSheetById } from '@/lib/reports/report-data';
import { productionSheetWorkbook } from '@/lib/reports/record-export';
import { auditReport } from '@/lib/reports/report-request';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** GET /api/admin/excel/production-sheet/[id]: one Production Sheet as an editable .xlsx. Administrators only. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, response } = await requireUser(request, { admin: true });
  if (!user) return response;
  const { id } = await params;

  try {
    const sheet = await loadSheetById(id);
    if (!sheet) return NextResponse.json({ error: 'This Production Sheet no longer exists.' }, { status: 404 });
    const buffer = await productionSheetWorkbook(sheet);
    await auditReport(user, 'REPORT_EXPORTED', `production-sheet:${sheet.id}`, { kind: 'production-sheet', programNumber: sheet.programNumber });
    const safe = String(sheet.programSerialNo || sheet.programNumber).replace(/[^A-Za-z0-9_-]+/g, '_');
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': XLSX_TYPE,
        'Content-Disposition': `attachment; filename="ProductionSheet_${safe}.xlsx"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return apiErrorResponse(error, 'The Excel file could not be created. Try again.', 'Production Sheet export failed:');
  }
}
