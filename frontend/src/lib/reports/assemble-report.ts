import * as ExcelJS from 'exceljs';
import { DEPARTMENT_ACCESS, type DepartmentKey } from '@/lib/auth/department-map';
import { codesFor, type ChallanRecord, type ReportKind, type ReportScope, type SheetRecord } from '@/lib/reports/report-scope';
import {
  challanDepartmentSheets,
  challanItemSheet,
  challanSummarySheet,
  departmentLabel,
  departmentSummarySheet,
  productionChildSheets,
  productionDetailSheet,
  productionSummarySheet,
} from '@/lib/reports/workbook';

/**
 * Adds the sheets of one report kind to a workbook. It has no server imports, so the server (build-report.ts) and
 * the browser (ReportPanel, when the server cannot build the file) make the same workbook from the same records.
 */
export function fillReport(wb: ExcelJS.Workbook, kind: ReportKind, scope: ReportScope, sheets: SheetRecord[], challans: ChallanRecord[]) {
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
}

/** Builds the report in the browser and returns the .xlsx bytes. */
export async function buildReportInBrowser(
  kind: ReportKind,
  scope: ReportScope,
  sheets: SheetRecord[],
  challans: ChallanRecord[],
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  fillReport(wb, kind, scope, sheets, challans);
  wb.creator = 'Shubham Fabrics India Pvt. Ltd.';
  wb.created = new Date();
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
