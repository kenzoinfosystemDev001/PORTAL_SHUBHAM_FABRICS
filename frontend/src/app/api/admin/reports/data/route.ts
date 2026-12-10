import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { apiErrorResponse } from '@/lib/api-errors';
import { reportFileName } from '@/lib/reports/report-dates.mjs';
import { reportCounts } from '@/lib/reports/report-data';
import type { ReportKind } from '@/lib/reports/report-scope';
import { auditReport, badRequest, parseReportRequest } from '@/lib/reports/report-request';
import { validateRange } from '@/lib/reports/report-dates.mjs';
import type { AuthenticatedUser } from '@/lib/auth/require-user';
import type { FabricStoreFilters, FabricStoreReportKind } from '@/lib/reports/fabric-store-workbook';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FABRIC_STORE_KINDS: string[] = ['fabric-stock', 'fabric-inward'];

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
  if (FABRIC_STORE_KINDS.includes(rawKind)) {
    return fabricStoreData(user, rawKind as FabricStoreReportKind, url);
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
 * Fabric Store data as JSON, for the browser fallback. The same rows, filters and shared stock calculation as the
 * export route. The workbook is built in the browser from this data, so this route does not load ExcelJS.
 */
async function fabricStoreData(user: AuthenticatedUser, fabricKind: FabricStoreReportKind, url: URL) {
  const fabric = url.searchParams.get('fabric') || '';
  const colour = url.searchParams.get('colour') || '';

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
    builtIn: 'browser',
  };
  try {
    const { loadFabricStoreData } = await import('@/lib/reports/fabric-store-data');
    const filters: FabricStoreFilters = { fabric: fabric || null, colour: colour || null, ...(range ? { range } : {}) };
    const data = await loadFabricStoreData(fabricKind, filters);
    const counts = { rows: data.rows.length };
    await auditReport(user, 'REPORT_EXPORTED', fabricKind, { ...details, counts });
    return NextResponse.json(
      { ...data, counts },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    await auditReport(user, 'REPORT_EXPORT_FAILED', fabricKind, details).catch(() => {});
    return apiErrorResponse(error, 'The report data could not be loaded. Try again.', 'Fabric Store data failed:');
  }
}
