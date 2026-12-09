import * as ExcelJS from 'exceljs';
import { DEPARTMENT_ACCESS, type DepartmentKey } from '@/lib/auth/department-access';
import { codesFor, loadChallans, loadSheets, type ChallanRecord, type ReportScope, type SheetRecord } from '@/lib/reports/report-data';
import {
  challanDepartmentSheets,
  challanItemSheet,
  challanSummarySheet,
  departmentLabel,
  departmentSummarySheet,
  productionChildSheets,
  productionDetailSheet,
  productionSummarySheet,
  toBuffer,
} from '@/lib/reports/workbook';

export type ReportKind = 'production' | 'challans' | 'complete';
export const REPORT_KINDS: ReportKind[] = ['production', 'challans', 'complete'];

export interface ReportCounts {
  productionSheets: number;
  challans: number;
  challanItems: number;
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

/** Builds the workbook for one report kind. Nothing is written to the database. */
export async function buildReport(kind: ReportKind, scope: ReportScope): Promise<{ buffer: Buffer; counts: ReportCounts }> {
  const { counts, sheets, challans } = await reportCounts(scope);
  const wb = new ExcelJS.Workbook();
  const label = departmentLabel(scope.departments);

  if (kind === 'production') {
    productionSummarySheet(wb, sheets, scope, label);
    productionDetailSheet(wb, sheets, challans, scope, label);
    productionChildSheets(wb, sheets, scope, label);
  } else if (kind === 'challans') {
    challanSummarySheet(wb, 'Challan Summary', 'Challan Summary', challans, scope, label);
    challanItemSheet(wb, challans, scope, label);
    challanDepartmentSheets(wb, challans, scope, label);
  } else {
    const keys: DepartmentKey[] = scope.departments ?? (Object.keys(DEPARTMENT_ACCESS) as DepartmentKey[]);
    const codes = new Set(codesFor(keys));
    const incoming = challans.filter((c) => codes.has(c.toDepartment));
    const outgoing = challans.filter((c) => codes.has(c.fromDepartment));
    const involved = new Set([...incoming, ...outgoing].map((c) => c.id));
    const items = challans.filter((c) => involved.has(c.id));

    departmentSummarySheet(wb, keys, sheets, challans, scope);
    productionSummarySheet(wb, sheets, scope, label);
    productionDetailSheet(wb, sheets, challans, scope, label);
    productionChildSheets(wb, sheets, scope, label);
    challanSummarySheet(wb, 'Incoming Challans', 'Incoming Challans', incoming, scope, label);
    challanSummarySheet(wb, 'Outgoing Challans', 'Outgoing Challans', outgoing, scope, label);
    challanItemSheet(wb, items, scope, label);
    challanDepartmentSheets(wb, items, scope, label);
  }

  return { buffer: await toBuffer(wb), counts };
}
