import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { apiErrorResponse } from '@/lib/api-errors';
import { reportFileName } from '@/lib/reports/report-dates.mjs';
import type { ReportKind } from '@/lib/reports/report-scope';
import { auditReport, badRequest, parseReportRequest } from '@/lib/reports/report-request';
import type { ReportScope } from '@/lib/reports/report-data';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * GET /api/admin/reports/export?kind=production|challans|complete&from=YYYY-MM-DD&to=YYYY-MM-DD
 *     [&departments=ALL|STORE,QC1][&direction=all|incoming|outgoing]
 *
 * Builds the .xlsx on the server. Administrators only. Every download is written to the audit log with the
 * filters and counts. The export reads the database; it changes nothing.
 */
export async function GET(request: Request) {
  const { user, response } = await requireUser(request, { admin: true });
  if (!user) return response;

  const parsed = parseReportRequest(new URL(request.url), { kind: true });
  if ('error' in parsed) return badRequest(parsed.error);
  const scope: ReportScope = parsed.scope;
  const kind = parsed.kind as ReportKind;

  const details = {
    kind,
    from: scope.range.from,
    to: scope.range.to,
    departments: scope.departments ?? 'ALL',
    direction: scope.direction,
  };

  try {
    // ExcelJS is loaded here, not at the top of the file, so a server that cannot load it answers with a JSON
    // error (and the browser then builds the file from /api/admin/reports/data) instead of a bare HTTP 500.
    const { buildReport } = await import('@/lib/reports/build-report');
    const { buffer, counts } = await buildReport(kind, scope);
    // The download is recorded before it is sent. If the record cannot be written, nothing is sent.
    await auditReport(user, 'REPORT_EXPORTED', kind, { ...details, counts });

    const single = scope.departments && scope.departments.length === 1 ? `${scope.departments[0]}_` : '';
    const fileName = `${single}${reportFileName(kind, scope.range)}`;
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': XLSX_TYPE,
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    await auditReport(user, 'REPORT_EXPORT_FAILED', kind, details).catch(() => {});
    return apiErrorResponse(error, 'The Excel report could not be created. Try again.', 'Report export failed:');
  }
}
