import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { apiErrorResponse } from '@/lib/api-errors';
import { reportFileName } from '@/lib/reports/report-dates.mjs';
import { reportCounts } from '@/lib/reports/report-data';
import type { ReportKind } from '@/lib/reports/report-scope';
import { auditReport, badRequest, parseReportRequest } from '@/lib/reports/report-request';
import type { AuthenticatedUser } from '@/lib/auth/require-user';
import { fabricStoreAuditDetails, fabricStoreFileName, isFabricStoreKind, parseFabricStoreRequest } from '@/lib/reports/fabric-store-request';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/admin/reports/data?kind=production|challans|complete&from=YYYY-MM-DD&to=YYYY-MM-DD
 *     [&departments=ALL|STORE,QC1][&direction=all|incoming|outgoing][&challanNumber=...]
 *
 * The records of one report as JSON, for the browser to build the .xlsx itself when /api/admin/reports/export
 * cannot (the hosted server failed to load ExcelJS). Same filters, same queries, same audit record as the export.
 * Administrators only. Reads the database; changes nothing. This route does not load ExcelJS.
 */
export async function GET(request: Request) {
  const { user, response } = await requireUser(request, { admin: true });
  if (!user) return response;

  const url = new URL(request.url);
  const rawKind = url.searchParams.get('kind') || '';
  if (isFabricStoreKind(rawKind)) {
    return fabricStoreData(user, url);
  }

  const parsed = parseReportRequest(url, { kind: true });
  if ('error' in parsed) return badRequest(parsed.error);
  const scope = parsed.scope;
  const kind = parsed.kind as ReportKind;
  const details = {
    kind,
    from: scope.range.from,
    to: scope.range.to,
    departments: scope.departments ?? 'ALL',
    direction: scope.direction,
    builtIn: 'browser',
  };

  try {
    const { counts, sheets, challans } = await reportCounts(scope);
    await auditReport(user, 'REPORT_EXPORTED', kind, { ...details, counts });

    // The workbook only says whether a design photo is attached, so the image data is not sent.
    const lightSheets = sheets.map((sheet) => ({
      ...sheet,
      baseDesignPhoto: sheet.baseDesignPhoto ? 'attached' : null,
      wilcomDesignPhoto: sheet.wilcomDesignPhoto ? 'attached' : null,
    }));
    const single = scope.departments && scope.departments.length === 1 ? `${scope.departments[0]}_` : '';
    return NextResponse.json(
      { kind, scope, counts, fileName: `${single}${reportFileName(kind, scope.range)}`, sheets: lightSheets, challans },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    await auditReport(user, 'REPORT_EXPORT_FAILED', kind, details).catch(() => {});
    return apiErrorResponse(error, 'The report data could not be loaded. Try again.', 'Report data failed:');
  }
}

/**
 * Fabric Store report data as JSON, for the browser fallback: the same records, filters and shared stock calculation
 * as /api/admin/reports/export (kind=fabric-stock ... fabric-all). The workbook is built in the browser from this
 * data, so this route does not load ExcelJS. Recorded in the audit log like the server export.
 */
async function fabricStoreData(user: AuthenticatedUser, url: URL) {
  const parsed = parseFabricStoreRequest(url);
  if ('error' in parsed) return badRequest(parsed.error);
  const { kind, filters } = parsed;
  const details = { ...fabricStoreAuditDetails(kind, filters), builtIn: 'browser' };
  try {
    const { loadFabricStorePayload, payloadCounts } = await import('@/lib/reports/fabric-store-data');
    const payload = await loadFabricStorePayload(kind, filters);
    const counts = payloadCounts(payload);
    await auditReport(user, 'REPORT_EXPORTED', kind, { ...details, counts });
    return NextResponse.json(
      { ...payload, counts, fileName: fabricStoreFileName(kind, filters) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    await auditReport(user, 'REPORT_EXPORT_FAILED', kind, details).catch(() => {});
    return apiErrorResponse(error, 'The report data could not be loaded. Try again.', 'Fabric Store data failed:');
  }
}
