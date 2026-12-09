import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { apiErrorResponse } from '@/lib/api-errors';
import { DATE_FIELDS } from '@/lib/reports/report-dates.mjs';
import { reportCounts } from '@/lib/reports/build-report';
import { auditReport, badRequest, parseReportRequest } from '@/lib/reports/report-request';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/admin/reports/summary?from=YYYY-MM-DD&to=YYYY-MM-DD[&departments=ALL|STORE,QC1][&direction=all|incoming|outgoing]
 * Counts shown before a download. Administrators only.
 */
export async function GET(request: Request) {
  const { user, response } = await requireUser(request, { admin: true });
  if (!user) return response;

  const parsed = parseReportRequest(new URL(request.url));
  if ('error' in parsed) return badRequest(parsed.error);

  try {
    const { counts } = await reportCounts(parsed.scope);
    return NextResponse.json({
      range: parsed.scope.range,
      dateFields: DATE_FIELDS,
      departments: parsed.scope.departments ?? 'ALL',
      direction: parsed.scope.direction,
      counts,
    });
  } catch (error) {
    return apiErrorResponse(error, 'The report summary could not be loaded. Try again.', 'Report summary failed:');
  }
}
