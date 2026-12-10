import { prisma } from '@shubham/database';
import { rangeWindow } from '@/lib/reports/report-dates.mjs';
import { codesFor, NOT_ISSUED_STATUSES, type ChallanRecord, type ReportCounts, type ReportScope, type SheetRecord } from '@/lib/reports/report-scope';

export * from '@/lib/reports/report-scope';

/** Reads Production Sheets and Challans for the Admin reports. Read-only: nothing here writes. */

const SHEET_INCLUDE = {
  customer: { select: { name: true } },
  design: { select: { code: true, name: true } },
  createdBy: { select: { username: true, fullName: true, departmentCode: true } },
  approvedBy: { select: { username: true, fullName: true } },
  departmentWorkItems: { select: { departmentCode: true, status: true } },
  fabrics: { orderBy: { createdAt: 'asc' } },
  colours: { orderBy: { createdAt: 'asc' } },
  sizes: { orderBy: { createdAt: 'asc' } },
  specifications: { orderBy: { createdAt: 'asc' } },
  bomItems: { orderBy: { createdAt: 'asc' } },
  routes: { include: { steps: { orderBy: { sequenceOrder: 'asc' } } }, orderBy: { createdAt: 'asc' } },
  _count: { select: { challans: true } },
} as const;

export async function loadSheets(scope: ReportScope): Promise<SheetRecord[]> {
  const codes = scope.departments ? codesFor(scope.departments) : null;
  const rows = await prisma.program.findMany({
    where: {
      programDate: rangeWindow(scope.range),
      ...(codes
        ? {
            // A sheet belongs to a department when its creator is in it, when a challan of the sheet went to or from it,
            // or when a work line of the sheet is held there. Programming creates sheets, so the first rule covers new ones.
            OR: [
              { createdBy: { departmentCode: { in: codes } } },
              { challans: { some: { OR: [{ fromDepartment: { in: codes } }, { toDepartment: { in: codes } }] } } },
              { departmentWorkItems: { some: { departmentCode: { in: codes } } } },
            ],
          }
        : {}),
    },
    include: SHEET_INCLUDE,
    orderBy: [{ programDate: 'asc' }, { programNumber: 'asc' }],
  });
  return rows as unknown as SheetRecord[];
}

/** Everything a challan export needs: header names, items, QC, defects and the department records linked to it. */
const CHALLAN_INCLUDE = {
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: { program: { select: { programNumber: true } } },
  },
  program: { select: { programNumber: true, programSerialNo: true, designNumber: true, deliveryDate: true } },
  parentChallan: { select: { challanNumber: true } },
  createdBy: { select: { username: true, fullName: true } },
  issuedBy: { select: { username: true, fullName: true } },
  receivedBy: { select: { username: true, fullName: true } },
  approvedBy: { select: { username: true, fullName: true } },
  inspections: {
    orderBy: { inspectedAt: 'asc' as const },
    include: {
      inspector: { select: { username: true, fullName: true } },
      parameters: { orderBy: { createdAt: 'asc' as const } },
    },
  },
  defects: {
    orderBy: { createdAt: 'asc' as const },
    include: { detectedBy: { select: { username: true, fullName: true } } },
  },
  shrinkageRecords: { orderBy: { createdAt: 'asc' as const } },
  dyeingInboundOrders: { orderBy: { createdAt: 'asc' as const } },
  dyeingQc1Orders: { orderBy: { createdAt: 'asc' as const } },
  workItemsInbound: { orderBy: { createdAt: 'asc' as const } },
} as const;

export async function loadChallans(scope: ReportScope): Promise<ChallanRecord[]> {
  const codes = scope.departments ? codesFor(scope.departments) : null;
  const directionFilter = !codes
    ? {}
    : scope.direction === 'incoming'
      ? { toDepartment: { in: codes } }
      : scope.direction === 'outgoing'
        ? { fromDepartment: { in: codes } }
        : { OR: [{ fromDepartment: { in: codes } }, { toDepartment: { in: codes } }] };
  const rows = await prisma.challan.findMany({
    where: {
      createdAt: rangeWindow(scope.range),
      status: { notIn: NOT_ISSUED_STATUSES },
      ...(scope.challanNumber ? { challanNumber: { equals: scope.challanNumber } } : {}),
      ...directionFilter,
    },
    include: CHALLAN_INCLUDE,
    orderBy: [{ createdAt: 'asc' }, { challanNumber: 'asc' }],
  });
  return rows as unknown as ChallanRecord[];
}

/** One challan by id, whatever its status (an Admin exports the record they opened). */
export async function loadChallanById(id: string): Promise<ChallanRecord | null> {
  const row = await prisma.challan.findUnique({ where: { id }, include: CHALLAN_INCLUDE });
  return (row as unknown as ChallanRecord | null) ?? null;
}

/** Production Sheets by id, with all of their child records, in the order of `ids`. Unknown ids are skipped. */
export async function loadSheetsByIds(ids: string[]): Promise<SheetRecord[]> {
  const rows = (await prisma.program.findMany({ where: { id: { in: ids } }, include: SHEET_INCLUDE })) as unknown as SheetRecord[];
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => byId.get(id)).filter((row): row is SheetRecord => !!row);
}

/** One Production Sheet by id, with all of its child records. */
export async function loadSheetById(id: string): Promise<SheetRecord | null> {
  const row = await prisma.program.findUnique({ where: { id }, include: SHEET_INCLUDE });
  return (row as unknown as SheetRecord | null) ?? null;
}

/** Counts for the summary shown before download. Uses the same queries as the file, so the numbers agree. */
export async function reportCounts(scope: ReportScope): Promise<{ counts: ReportCounts; sheets: SheetRecord[]; challans: ChallanRecord[] }> {
  const [sheets, challans] = await Promise.all([loadSheets(scope), loadChallans(scope)]);
  const counts = {
    productionSheets: sheets.length,
    challans: challans.length,
    challanItems: challans.reduce((n, c) => n + c.items.length, 0),
  };
  return { counts, sheets, challans };
}
