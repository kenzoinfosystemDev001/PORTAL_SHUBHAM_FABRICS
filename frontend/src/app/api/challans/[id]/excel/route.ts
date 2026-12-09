import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { userBelongsToDepartment } from '@/lib/auth/department-access';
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
 *
 * Every step runs inside the try block, so a failure always comes back as JSON that names the step
 * that failed (for example "load" or "build"). The audit record is written after the file is built and
 * a failure there is logged but does not stop the download.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  let stage = 'start';
  try {
    stage = 'auth';
    const { user, response } = await requireUser(request);
    if (!user) return response;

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
    return NextResponse.json(
      { error: `The Excel file could not be created (step: ${stage}). Try again, or send this message to the administrator.` },
      { status: 500 },
    );
  }
}
