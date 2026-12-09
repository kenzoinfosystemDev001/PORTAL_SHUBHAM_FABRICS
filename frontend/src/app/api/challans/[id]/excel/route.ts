import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { userBelongsToDepartment } from '@/lib/auth/department-access';
import { apiErrorResponse } from '@/lib/api-errors';
import { challanFileName } from '@/lib/challan/excel-template';
import { loadChallanById } from '@/lib/reports/report-data';
import { challanWorkbook } from '@/lib/reports/record-export';
import { auditReport } from '@/lib/reports/report-request';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * GET /api/challans/[id]/excel: one challan as an editable .xlsx.
 * Allowed for administrators and for members of the challan's issuing or receiving department.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, response } = await requireUser(request);
  if (!user) return response;
  const { id } = await params;

  try {
    const challan = await loadChallanById(id);
    if (!challan) return NextResponse.json({ error: 'This challan no longer exists.' }, { status: 404 });
    const allowed =
      userBelongsToDepartment(user, challan.fromDepartment) || userBelongsToDepartment(user, challan.toDepartment);
    if (!allowed) {
      return NextResponse.json({ error: 'You do not have access to this challan.' }, { status: 403 });
    }
    const buffer = await challanWorkbook(challan);
    await auditReport(user, 'REPORT_EXPORTED', `challan:${challan.id}`, { kind: 'challan', challanNumber: challan.challanNumber });
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': XLSX_TYPE,
        'Content-Disposition': `attachment; filename="${challanFileName(challan)}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return apiErrorResponse(error, 'The Excel file could not be created. Try again.', 'Challan export failed:');
  }
}
