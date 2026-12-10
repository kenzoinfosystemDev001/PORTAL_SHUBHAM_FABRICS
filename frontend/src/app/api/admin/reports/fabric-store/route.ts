import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { apiErrorResponse } from '@/lib/api-errors';
import { loadFabricStorePayload, payloadCounts } from '@/lib/reports/fabric-store-data';
import { parseFabricStoreRequest } from '@/lib/reports/fabric-store-request';
import { badRequest } from '@/lib/reports/report-request';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/admin/reports/fabric-store?kind=fabric-...[&from&to][&filters]
 *
 * Row counts of a Fabric Store report (kind=fabric-all: of every report), for the screen before a download.
 * Administrators only. Reads the latest committed data every time and changes nothing. It does not load ExcelJS and
 * is not an export, so it writes no audit record. The records themselves come from /api/admin/reports/export (the
 * .xlsx) or /api/admin/reports/data (JSON for the browser fallback). Filters are the same as those routes.
 */
export async function GET(request: Request) {
  const { user, response } = await requireUser(request, { admin: true });
  if (!user) return response;

  const parsed = parseFabricStoreRequest(new URL(request.url));
  if ('error' in parsed) return badRequest(parsed.error);
  const { kind, filters } = parsed;

  try {
    const payload = await loadFabricStorePayload(kind, filters);
    return NextResponse.json(
      { kind, counts: payloadCounts(payload), generatedAt: payload.generatedAt },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return apiErrorResponse(error, 'The Fabric Store counts could not be loaded. Try again.', 'Fabric Store counts failed:');
  }
}
