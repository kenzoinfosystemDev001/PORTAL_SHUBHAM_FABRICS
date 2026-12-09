import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { userBelongsToDepartment } from '@/lib/auth/department-access';
import { loadChallanById } from '@/lib/reports/report-data';
import { auditReport } from '@/lib/reports/report-request';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * GET /api/challans/[id]/excel: one challan as an editable .xlsx.
 * Allowed for administrators and for members of the challan's issuing or receiving department.
 *
 * Every step runs inside the try block and returns JSON on failure, naming the step (for example "build"). The Excel
 * library is loaded inside the try block too, so a loading failure is reported rather than returned as a bare HTTP
 * 500. Administrators also get the underlying error message. The audit record is written after the file is built;
 * if that write fails it is logged and the download still proceeds.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  let stage = 'start';
  let isAdmin = false;
  try {
    stage = 'auth';
    const { user, response } = await requireUser(request);
    if (!user) return response;
    isAdmin = user.isAdmin;

    stage = 'params';
    const { id } = await context.params;

    stage = 'load';
    const challan = await loadChallanById(id);
    if (!challan) return NextResponse.json({ error: 'This challan no longer exists.' }, { status: 404 });

    stage = 'access';
    const allowed =
      userBelongsToDepartment(user, challan.fromDepartment) || userBelongsToDepartment(user, challan.toDepartment);
    if (!allowed) {
      return NextResponse.json({ error: 'You do not have access to this challan.' }, { status: 403 });
    }

    stage = 'build-load';
    const { challanWorkbook } = await import('@/lib/reports/record-export');
    const { challanFileName } = await import('@/lib/challan/excel-template');

    stage = 'build';
    const buffer = await challanWorkbook(challan);
    const fileName = challanFileName(challan);

    stage = 'audit';
    try {
      await auditReport(user, 'REPORT_EXPORTED', `challan:${challan.id}`, { kind: 'challan', challanNumber: challan.challanNumber });
    } catch (auditError) {
      console.error('Challan export: audit record not written', auditError);
    }

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': XLSX_TYPE,
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error(`Challan export failed at stage "${stage}":`, error);
    const reason = isAdmin && error instanceof Error ? ` Reason: ${error.message}` : '';
    return NextResponse.json(
      { error: `The Excel file could not be created (step: ${stage}).${reason} Try again, or send this message to the administrator.` },
      { status: 500 },
    );
  }
}
