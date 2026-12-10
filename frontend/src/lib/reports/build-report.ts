import * as ExcelJS from 'exceljs';
import { reportCounts } from '@/lib/reports/report-data';
import { fillReport } from '@/lib/reports/assemble-report';
import type { ReportCounts, ReportKind, ReportScope } from '@/lib/reports/report-scope';
import { toBuffer } from '@/lib/reports/workbook';

export { REPORT_KINDS, type ReportCounts, type ReportKind } from '@/lib/reports/report-scope';
export { reportCounts } from '@/lib/reports/report-data';

/** Builds the workbook for one report kind on the server. Nothing is written to the database. */
export async function buildReport(kind: ReportKind, scope: ReportScope): Promise<{ buffer: Buffer; counts: ReportCounts }> {
  const { counts, sheets, challans } = await reportCounts(scope);
  const wb = new ExcelJS.Workbook();
  fillReport(wb, kind, scope, sheets, challans);
  return { buffer: await toBuffer(wb), counts };
}
