import { NextResponse } from 'next/server';
import { requireUser, type AuthenticatedUser } from '@/lib/auth/require-user';
import { apiErrorResponse } from '@/lib/api-errors';
import { reportFileName, validateRange } from '@/lib/reports/report-dates.mjs';
import type { ReportKind } from '@/lib/reports/report-scope';
import { auditReport, badRequest, parseReportRequest } from '@/lib/reports/report-request';
import type { ReportScope } from '@/lib/reports/report-data';
import type { FabricStoreFilters, FabricStoreReportKind } from '@/lib/reports/fabric-store-workbook';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const FABRIC_STORE_KINDS: string[] = ['fabric-stock', 'fabric-inward'];

/**
 * GET /api/admin/reports/export?kind=production|challans|complete&from=YYYY-MM-DD&to=YYYY-MM-DD
 *     [&departments=ALL|STORE,QC1][&direction=all|incoming|outgoing]
 * GET /api/admin/reports/export?kind=fabric-stock[&fabric=][&colour=]
 * GET /api/admin/reports/export?kind=fabric-inward&from=YYYY-MM-DD&to=YYYY-MM-DD[&fabric=][&colour=]
 *
 * Builds the .xlsx on the server. Administrators only. Every download is written to the audit log with the
 * filters and counts. The export reads the database; it changes nothing.
 */
export async function GET(request: Request) {
  const { user, response } = await requireUser(request, { admin: true });
  if (!user) return response;

  const url = new URL(request.url);
  const rawKind = url.searchParams.get('kind') || '';
  // Fabric Store reports come first: they have their own parameters (the stock summary needs no date range).
  if (FABRIC_STORE_KINDS.includes(rawKind)) {
    return fabricStoreExport(user, rawKind as FabricStoreReportKind, url);
  }

  const parsed = parseReportRequest(url, { kind: true });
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

/** Fabric Store workbooks (Phase 1): one workbook per request, each with its own filters. */
async function fabricStoreExport(user: AuthenticatedUser, fabricKind: FabricStoreReportKind, url: URL) {
  const fabric = url.searchParams.get('fabric') || '';
  const colour = url.searchParams.get('colour') || '';

  // The inward register is limited to a received-date range. The stock summary is a current balance, so no range.
  let range: { from: string; to: string } | undefined;
  if (fabricKind === 'fabric-inward') {
    const checked = validateRange(url.searchParams.get('from') || '', url.searchParams.get('to') || '') as
      | { from: string; to: string }
      | { error: string };
    if ('error' in checked) return badRequest(checked.error);
    range = checked;
  }

  const details = {
    kind: fabricKind,
    from: range?.from ?? null,
    to: range?.to ?? null,
    fabric: fabric || 'ALL',
    colour: colour || 'ALL',
  };
  try {
    // The data is read first, then the workbook is built. ExcelJS is loaded only for Fabric Store downloads,
    // the same way as the other reports. The browser fallback (/api/admin/reports/data) builds the same workbook.
    const { loadFabricStoreData } = await import('@/lib/reports/fabric-store-data');
    const { buildFabricStoreWorkbook } = await import('@/lib/reports/fabric-store-workbook');
    const filters: FabricStoreFilters = { fabric: fabric || null, colour: colour || null, ...(range ? { range } : {}) };
    const data = await loadFabricStoreData(fabricKind, filters);
    const { bytes, counts } = await buildFabricStoreWorkbook(data);
    await auditReport(user, 'REPORT_EXPORTED', fabricKind, { ...details, counts });
    const fileName = data.fileName;
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        'Content-Type': XLSX_TYPE,
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    await auditReport(user, 'REPORT_EXPORT_FAILED', fabricKind, details).catch(() => {});
    return apiErrorResponse(error, 'The Excel report could not be created. Try again.', 'Fabric Store report export failed:');
  }
}
