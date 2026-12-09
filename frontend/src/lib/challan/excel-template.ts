import * as ExcelJS from 'exceljs';
import { departmentKeyFor } from '@/lib/auth/department-access';
import { FACTORY_OFFSET_MINUTES } from '@/lib/reports/report-dates.mjs';
import type { ChallanRecord } from '@/lib/reports/report-data';

/**
 * The Challan Excel template: one "Challan" worksheet laid out like the printed challan (company band, CHALLAN title,
 * challan number and date, TRANSFER ROUTE, PRODUCTION SHEET, ITEM DETAILS, CHALLAN TOTAL, REMARKS, Issued by / Received by).
 * Values are read from the stored challan. Blank database values stay blank cells. Cells are plain and unprotected.
 */

const COMPANY = 'Shubham Fabrics India Pvt. Ltd.';
const DAY_MS = 24 * 60 * 60 * 1000;
const NAVY = 'FF1E2A3A';
const BAND = 'FF2563EB';
const TOTAL_FILL = 'FFDBEAFE';
const HEAD_FILL = 'FFE8EEF8';
const LABEL_GREY = 'FF6B7280';
const THIN = { style: 'thin' as const, color: { argb: 'FFBFC7D5' } };
const BOTTOM_RULE = { bottom: THIN };
const QTY_MTR = '#,##0.00# "MTR"';
const QTY_PCS = 'General "PCS"';
const QTY_ITEM_MTR = '#,##0.00#';
const DATE_FMT = 'dd mmm yyyy';
const COLUMN_WIDTHS = [16, 30, 18, 20, 18, 34];

/** Department names as printed on the challan form. Unknown codes are printed as stored. */
const DEPARTMENT_LABEL: Record<string, string> = {
  PROGRAMMING: 'Programming',
  STORE: 'Fabric Store',
  DYEING: 'Dyeing',
  QC1: 'QC1',
  EMBROIDERY: 'Embroidery',
  THREAD_CUTTING: 'Thread Cutting',
  QC2: 'QC2',
  WASHING: 'Washing',
  QC3: 'QC3',
  RECUTTING: 'Recutting',
  STITCHING: 'Stitching',
  FINISHING: 'Finishing',
  STEAM_PRESS: 'Steam Press',
  FINAL_CHECK: 'Final Check',
  INVENTORY: 'Inventory',
};

export function challanDepartmentLabel(code: string | null | undefined): string {
  if (!code) return '';
  const key = departmentKeyFor(code);
  return (key && DEPARTMENT_LABEL[key]) || code;
}

/** Excel serial date in factory time. Null stays null. */
const excelDate = (value: unknown): number | null => {
  if (!value) return null;
  const time = new Date(value as string | Date).getTime();
  return Number.isNaN(time) ? null : (time + FACTORY_OFFSET_MINUTES * 60000) / DAY_MS + 25569;
};

/** The date as printed on the challan, e.g. "08 Dec 2026" (factory time). */
export function challanPrintDate(value: unknown): string | null {
  if (!value) return null;
  const date = new Date(value as string | Date);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

const blank = (value: unknown): string | number | null => {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') return value.trim() === '' ? null : value;
  return value as number;
};

const personName = (p: { fullName?: string | null; username?: string | null } | null | undefined) =>
  p ? p.fullName || p.username || null : null;

const slug = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/** Download name, e.g. Challan_001_FABRIC_STORE_TO_DYEING.xlsx */
export function challanFileName(challan: ChallanRecord): string {
  const number = String(challan.challanNumber || 'NO_NUMBER').replace(/[^A-Za-z0-9_-]+/g, '_');
  const from = slug(challanDepartmentLabel(challan.fromDepartment)) || 'FROM';
  const to = slug(challanDepartmentLabel(challan.toDepartment)) || 'TO';
  return `Challan_${number}_${from}_TO_${to}.xlsx`;
}

/** The lines shown in an item's detail cell. Blank parts are left out. */
function itemDetailLines(item: Record<string, any>): string[] {
  return [
    item.width ? `Width: ${item.width}` : null,
    item.rollNumber ? `Roll: ${item.rollNumber}` : null,
    item.lotNumber ? `Lot: ${item.lotNumber}` : null,
    item.bundleNumber ? `Bundle: ${item.bundleNumber}` : null,
    item.remarks ? `Remarks: ${item.remarks}` : null,
  ].filter((x): x is string => x !== null);
}

/** Adds the reference-layout Challan worksheet for one challan. */
export function addChallanMasterSheet(wb: ExcelJS.Workbook, challan: ChallanRecord): ExcelJS.Worksheet {
  const ws = wb.addWorksheet('Challan', {
    views: [{ showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  COLUMN_WIDTHS.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const LAST = COLUMN_WIDTHS.length;

  const font = (opts: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: 'Arial', size: 10, color: { argb: 'FF000000' }, ...opts });
  const align = (h: 'left' | 'right' | 'center' = 'left', wrap = false): Partial<ExcelJS.Alignment> => ({ vertical: 'middle', horizontal: h, wrapText: wrap });
  const merge = (row: number, c1: number, c2: number) => {
    if (c2 > c1) ws.mergeCells(row, c1, row, c2);
  };
  /** A full-width blue section band (TRANSFER ROUTE, PRODUCTION SHEET, ...). */
  const band = (row: number, text: string) => {
    merge(row, 1, LAST);
    const c = ws.getCell(row, 1);
    c.value = text;
    c.font = font({ bold: true, color: { argb: 'FFFFFFFF' } });
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAND } };
    c.alignment = align('left');
    ws.getRow(row).height = 20;
  };
  const label = (row: number, col: number, text: string) => {
    const c = ws.getCell(row, col);
    c.value = text;
    c.font = font({ bold: true, size: 9, color: { argb: LABEL_GREY } });
    c.alignment = align('left');
    c.border = BOTTOM_RULE;
  };
  const value = (row: number, col: number, v: unknown, opts: { fmt?: string; bold?: boolean; wrap?: boolean; to?: number } = {}) => {
    const to = opts.to ?? col;
    merge(row, col, to);
    const c = ws.getCell(row, col);
    c.value = (v as ExcelJS.CellValue) ?? null;
    c.font = font({ bold: opts.bold ?? true });
    c.alignment = align('left', opts.wrap ?? false);
    if (opts.fmt) c.numFmt = opts.fmt;
    for (let k = col; k <= to; k++) ws.getCell(row, k).border = BOTTOM_RULE;
  };

  const program = challan.program || {};
  const fromLabel = challanDepartmentLabel(challan.fromDepartment);
  const toLabel = challanDepartmentLabel(challan.toDepartment);

  // Company band and title
  let r = 1;
  merge(r, 1, LAST);
  const company = ws.getCell(r, 1);
  company.value = COMPANY.toUpperCase();
  company.font = font({ bold: true, size: 13, color: { argb: 'FFFFFFFF' } });
  company.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  company.alignment = align('left');
  ws.getRow(r).height = 28;

  r = 2;
  merge(r, 1, 2);
  const title = ws.getCell(r, 1);
  title.value = 'CHALLAN';
  title.font = font({ bold: true, size: 20, color: { argb: NAVY } });
  title.alignment = align('left');
  ws.getRow(r).height = 34;
  label(r, 5, 'Challan No.');
  value(r, 6, blank(challan.challanNumber), { bold: true });

  r = 3;
  label(r, 5, 'Challan Date');
  value(r, 6, excelDate(challan.createdAt), { fmt: DATE_FMT, bold: true });

  // Transfer route
  r = 5;
  band(r, 'TRANSFER ROUTE');
  r = 6;
  label(r, 1, 'From');
  value(r, 2, blank(fromLabel));
  label(r, 3, 'To');
  value(r, 4, blank(toLabel));
  label(r, 5, 'Direction');
  value(r, 6, fromLabel && toLabel ? `${fromLabel} → ${toLabel}` : null);

  // Production sheet reference
  r = 8;
  band(r, 'PRODUCTION SHEET');
  r = 9;
  label(r, 1, 'Design No.');
  value(r, 2, blank(program.designNumber));
  label(r, 3, 'Serial No.');
  value(r, 4, blank(program.programSerialNo));
  label(r, 5, 'Incharge');
  value(r, 6, blank(challan.inchargeName));
  r = 10;
  label(r, 1, 'Production Sheet No.');
  value(r, 2, blank(program.programNumber));
  label(r, 3, 'Delivery Date');
  value(r, 4, excelDate(program.deliveryDate), { fmt: DATE_FMT });
  label(r, 5, 'Status');
  value(r, 6, blank(challan.status));

  // Item details
  r = 12;
  band(r, 'ITEM DETAILS');
  r = 13;
  ['#', 'Item / Fabric', 'Colour', 'Quantity', 'Unit', 'Width · Roll · Lot · Remarks'].forEach((h, i) => {
    const c = ws.getCell(r, i + 1);
    c.value = h;
    c.font = font({ bold: true });
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD_FILL } };
    c.alignment = align(i === 3 ? 'right' : 'left', true);
    c.border = BOTTOM_RULE;
  });
  ws.getRow(r).height = 22;
  r++;

  const items: Array<Record<string, any>> = challan.items || [];
  if (items.length === 0) {
    merge(r, 2, LAST);
    ws.getCell(r, 2).value = 'No item lines are recorded on this challan.';
    ws.getCell(r, 2).font = font({ italic: true, color: { argb: LABEL_GREY } });
    r++;
  }
  items.forEach((item, index) => {
    const description = [blank(item.itemDescription), item.fabricCode ? `Fabric code: ${item.fabricCode}` : null].filter((x) => x !== null);
    const colour = [blank(item.colour ?? item.shade), item.requiredColour ? `Required: ${item.requiredColour}` : null].filter((x) => x !== null);
    const details = itemDetailLines(item);
    const lineCount = Math.max(description.length, colour.length, details.length, 1);
    const unit = blank(item.uom);
    const qty = item.quantity === undefined || item.quantity === null ? null : Number(item.quantity);
    const cells: unknown[] = [index + 1, description.join('\n') || null, colour.join('\n') || null, Number.isFinite(qty) ? qty : null, unit, details.join('\n') || null];
    cells.forEach((v, i) => {
      const c = ws.getCell(r, i + 1);
      c.value = (v as ExcelJS.CellValue) ?? null;
      c.font = font();
      c.alignment = align(i === 3 ? 'right' : 'left', true);
      c.alignment = { ...c.alignment, vertical: 'top' };
      c.border = BOTTOM_RULE;
    });
    if (unit === 'PCS') ws.getCell(r, 4).numFmt = 'General';
    else ws.getCell(r, 4).numFmt = QTY_ITEM_MTR;
    ws.getRow(r).height = Math.max(18, lineCount * 13 + 4);
    r++;
  });

  // Totals, one line per unit
  r++;
  band(r, 'CHALLAN TOTAL');
  r++;
  const units = [...new Set(items.map((i) => i.uom).filter(Boolean))] as string[];
  const orderedUnits = ['MTR', 'PCS', ...units.filter((u) => u !== 'MTR' && u !== 'PCS')].filter((u) => units.includes(u));
  if (orderedUnits.length === 0) {
    merge(r, 1, 1);
    ws.getCell(r, 1).value = 'Total';
    ws.getCell(r, 1).font = font({ bold: true });
    ws.getCell(r, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTAL_FILL } };
    r++;
  }
  for (const unit of orderedUnits) {
    const sum = items.filter((i) => i.uom === unit).reduce((n, i) => n + (Number(i.quantity) || 0), 0);
    ws.getCell(r, 1).value = 'Total';
    ws.getCell(r, 1).font = font({ bold: true });
    const v = ws.getCell(r, 2);
    v.value = sum;
    v.numFmt = unit === 'MTR' ? QTY_MTR : unit === 'PCS' ? QTY_PCS : `#,##0.00# "${unit}"`;
    v.font = font({ bold: true });
    v.alignment = align('left');
    for (let c = 1; c <= LAST; c++) ws.getCell(r, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTAL_FILL } };
    ws.getRow(r).height = 20;
    r++;
  }
  ws.getCell(r, 1).value = 'Item lines';
  ws.getCell(r, 1).font = font({ size: 9, color: { argb: LABEL_GREY } });
  ws.getCell(r, 2).value = items.length;
  ws.getCell(r, 2).font = font({ size: 9 });
  ws.getCell(r, 2).alignment = align('left');
  r += 2;

  // Remarks
  band(r, 'REMARKS');
  r++;
  const remarks = [
    blank(challan.remarks),
    challan.defectReason ? `Defect reason: ${challan.defectReason}` : null,
    challan.defectiveShelfLocation ? `Shelf location: ${challan.defectiveShelfLocation}` : null,
  ].filter((x) => x !== null);
  merge(r, 1, LAST);
  ws.getCell(r, 1).value = remarks.join('\n') || null;
  ws.getCell(r, 1).font = font();
  ws.getCell(r, 1).alignment = { vertical: 'top', wrapText: true };
  ws.getRow(r).height = Math.max(20, remarks.length * 14 + 6);
  r += 3;

  // Issued by / Received by, as on the printed challan
  const issuedBy = personName(challan.issuedBy);
  const receivedBy = personName(challan.receivedBy);
  merge(r, 2, 3);
  ws.getCell(r, 2).value = `Issued by: ${fromLabel}`;
  ws.getCell(r, 2).font = font({ bold: true });
  merge(r, 5, 6);
  ws.getCell(r, 5).value = `Received by: ${toLabel}`;
  ws.getCell(r, 5).font = font({ bold: true });
  r++;
  merge(r, 2, 3);
  ws.getCell(r, 2).value = `Name: ${issuedBy ?? ''}`;
  ws.getCell(r, 2).font = font();
  merge(r, 5, 6);
  ws.getCell(r, 5).value = `Name: ${receivedBy ?? ''}`;
  ws.getCell(r, 5).font = font();
  r++;
  merge(r, 2, 3);
  ws.getCell(r, 2).value = `Date: ${challanPrintDate(challan.issuedDate) ?? ''}`;
  ws.getCell(r, 2).font = font();
  merge(r, 5, 6);
  ws.getCell(r, 5).value = `Date: ${challanPrintDate(challan.receivedDate) ?? ''}`;
  ws.getCell(r, 5).font = font();

  return ws;
}
