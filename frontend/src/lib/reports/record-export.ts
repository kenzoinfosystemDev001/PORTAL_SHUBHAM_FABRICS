import * as ExcelJS from 'exceljs';
import { addChallanMasterSheet } from '@/lib/challan/excel-template';
import { addComponentSheet, sheetComponentCategories } from '@/lib/production-sheet/excel-template';
import type { ChallanRecord, ReportScope, SheetRecord } from '@/lib/reports/report-data';
import {
  challanDepartmentSheets,
  challanItemSheet,
  challanSummarySheet,
  productionChildSheets,
  productionDetailSheet,
  productionHistorySheet,
  productionSummarySheet,
  toBuffer,
} from '@/lib/reports/workbook';

/**
 * Editable .xlsx files for one Production Sheet or one Challan, opened from the Admin Console. The same sheet
 * builders as the date-range reports are used, with an empty date range so the header says "single record".
 */
const SINGLE_RECORD: ReportScope = { range: { from: '', to: '' }, departments: null, direction: 'all', challanNumber: null };
const LABEL = 'Single record';

export async function productionSheetWorkbook(sheet: SheetRecord): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  // First: one printed-layout sheet per component (TOP, BOTTOM, DUPATTA ...). Then every stored field as data sheets.
  for (const category of sheetComponentCategories(sheet)) addComponentSheet(wb, sheet, category);
  const sheets = [sheet];
  productionSummarySheet(wb, sheets, SINGLE_RECORD, LABEL);
  productionDetailSheet(wb, sheets, [], SINGLE_RECORD, LABEL);
  productionChildSheets(wb, sheets, SINGLE_RECORD, LABEL);
  return toBuffer(wb);
}

/**
 * Several Production Sheets (the Production History list): one row per sheet first, then every stored field
 * (one row per sheet) and every component (one row per component). `label` describes the filters used.
 */
export async function productionHistoryWorkbook(sheets: SheetRecord[], label: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const scope: ReportScope = { ...SINGLE_RECORD, label };
  productionHistorySheet(wb, sheets, label);
  productionSummarySheet(wb, sheets, scope, 'All departments');
  productionDetailSheet(wb, sheets, [], scope, 'All departments');
  return toBuffer(wb);
}

/**
 * One challan: the reference-layout "Challan" sheet first, then every stored challan field, every item field, and the
 * department and QC records that exist for this challan (empty ones are left out).
 */
export async function challanWorkbook(challan: ChallanRecord): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const challans = [challan];
  addChallanMasterSheet(wb, challan);
  challanSummarySheet(wb, 'Challan Details', 'Challan Details (all fields)', challans, SINGLE_RECORD, LABEL);
  challanItemSheet(wb, challans, SINGLE_RECORD, LABEL);
  challanDepartmentSheets(wb, challans, SINGLE_RECORD, LABEL, { skipEmpty: true });
  return toBuffer(wb);
}
