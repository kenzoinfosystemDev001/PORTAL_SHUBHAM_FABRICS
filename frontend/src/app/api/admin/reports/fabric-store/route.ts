import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { apiErrorResponse } from '@/lib/api-errors';
import { loadFabricStorePayload, payloadCounts } from '@/lib/reports/fabric-store-data';
import { fabricStoreAuditDetails, fabricStoreFileName, parseFabricStoreRequest } from '@/lib/reports/fabric-store-request';
import { auditReport, badRequest } from '@/lib/reports/report-request';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/admin/reports/fabric-store?kind=fabric-...&purpose=summary|download[&from&to][&filters]
 *
 * The records of a Fabric Store report as JSON. Administrators only. Reads the latest committed data every time
 * (nothing is cached) and changes nothing. It does not load ExcelJS.
 * - purpose=summary: row counts for the screen. Not an export, so no audit record.
 * - purpose=download: every record, for the browser to build the .xlsx when /api/admin/reports/export cannot build
 *   it on the hosted server. Recorded in the audit log like any export.
 * Filters are the same as /api/admin/reports/export.
 */
export async function GET(request: Request) {
  const { user, response } = await requireUser(request, { admin: true });
  if (!user) return response;

  const url = new URL(request.url);
  const parsed = parseFabricStoreRequest(url);
  if ('error' in parsed) return badRequest(parsed.error);
  const { kind, filters } = parsed;
  const purpose = url.searchParams.get('purpose') === 'download' ? 'download' : 'summary';
  const details = { ...fabricStoreAuditDetails(kind, filters), builtIn: 'browser' };

  try {
    const payload = await loadFabricStorePayload(kind, filters);
    const counts = payloadCounts(payload);
    if (purpose === 'summary') {
      return NextResponse.json({ kind, counts, generatedAt: payload.generatedAt }, { headers: { 'Cache-Control': 'no-store' } });
    }
    await auditReport(user, 'REPORT_EXPORTED', kind, { ...details, counts });
    return NextResponse.json(
      { ...payload, counts, fileName: fabricStoreFileName(kind, filters) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    if (purpose === 'download') await auditReport(user, 'REPORT_EXPORT_FAILED', kind, details).catch(() => {});
    return apiErrorResponse(error, 'The Fabric Store report could not be loaded. Try again.', 'Fabric Store report data failed:');
  }
}
