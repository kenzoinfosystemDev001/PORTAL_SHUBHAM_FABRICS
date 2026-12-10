import * as ExcelJS from 'exceljs';
import type { Prisma } from '@shubham/database';
import { prisma } from '@shubham/database';
import { loadFabricStockView, type StockBucketRow } from '@/lib/fabric-stock/balances';
import { roundQty } from '@/lib/fabric-stock-rules.mjs';
import { FACTORY_OFFSET_MINUTES, rangeWindow } from '@/lib/reports/report-dates.mjs';
import { toBuffer } from '@/lib/reports/workbook';
import {
  inwardRegisterRows,
  stockSummaryRows,
  unitTotals,
} from '@/lib/reports/fabric-store-rules.mjs';

/**
 * Fabric Store reports for the Admin console (Phase 1): the Stock Summary and the Inward Register.
 *
 * - Stock Summary balances come from loadFabricStockView, the same calculation as All Stock Balance. Nothing here
 *   sums FabricStockLedger.
 * - The Inward Register lists FabricInward rows. Only rows with a valid unit and a positive quantity are counted in
 *   stock (the same rule the stock book uses); other rows are listed and marked "not counted".
 * - MTR and PCS are always separate columns and separate totals.
 * - Dates: the inward date is the received date (receivingDate). The time shown is when the record was saved
 *   (createdAt); receivingDate itself carries no time of day.
 *
 * The pure rules are in fabric-store-rules.mjs so they can be tested without a database.
 */

export interface FabricStoreFilters {
  /** Case-insensitive text matched against the fabric name. Null or empty means every fabric. */
  fabric: string | null;
  /** Case-insensitive text matched against the colour. Null or empty means every colour. */
  colour: string | null;
  /** Inward register only: received date range (YYYY-MM-DD, inclusive). */
  range?: { from: string; to: string };
}

export type FabricStoreReportKind = 'fabric-stock' | 'fabric-inward';
export const FABRIC_STORE_REPORT_KINDS: FabricStoreReportKind[] = ['fabric-stock', 'fabric-inward'];

export const FABRIC_STORE_REPORT_NAMES: Record<FabricStoreReportKind, string> = {
  'fabric-stock': 'Fabric_Stock_Summary',
  'fabric-inward': 'Fabric_Inward_Register',
};

type InwardRow = Prisma.FabricInwardGetPayload<object>;

export interface StockSummaryRow {
  sNo: number;
  fabricName: string;
  fabricType: string;
  colour: string | null;
  width: string;
  unit: string;
  totalInward: number;
  totalIssued: number;
  balance: number;
  status: 'IN_STOCK' | 'OUT_OF_STOCK';
  inwardCount: number;
  lastInwardDate: Date | null;
  lastInwardRecordedAt: Date | null;
  lastTransactionAt: Date | string | null;
}

export interface InwardRegisterRow {
  sNo: number;
  id: string;
  billNo: string;
  entryType: string;
  fabricName: string;
  colour: string | null;
  width: string;
  supplier: string;
  unit: string;
  quantity: number;
  receivedOn: Date;
  recordedAt: Date;
  storageLocation: string;
  rollNumber: string;
  batchNumber: string;
  remarks: string;
  counted: boolean;
}

/** Loads the Stock Summary: balances from the shared calculation, plus the inward dates from FabricInward. */
export async function loadStockSummary(filters: FabricStoreFilters) {
  const [view, inwardRows] = await Promise.all([
    loadFabricStockView(prisma),
    prisma.fabricInward.findMany({ orderBy: [{ receivingDate: 'asc' }, { createdAt: 'asc' }] }),
  ]);
  return {
    rows: stockSummaryRows(view.buckets as StockBucketRow[], inwardRows, filters) as StockSummaryRow[],
    defectiveStockByUnit: view.summary.defectiveStockByUnit,
    generatedAt: new Date(),
  };
}

/** Loads the Inward Register for the received-date range. */
export async function loadInwardRegister(filters: FabricStoreFilters) {
  if (!filters.range) throw new Error('A date range is required for the inward register.');
  const rows: InwardRow[] = await prisma.fabricInward.findMany({
    where: { receivingDate: rangeWindow(filters.range) },
    orderBy: [{ receivingDate: 'asc' }, { createdAt: 'asc' }],
  });
  return { rows: inwardRegisterRows(rows, filters) as InwardRegisterRow[], generatedAt: new Date() };
}

// ---------- Excel ----------

const HEADER_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFDCE6F2' } };
const TITLE_FONT = { bold: true, size: 13, color: { argb: 'FF1F3864' } };
const DATE_FORMAT = 'dd-mm-yyyy';
const TIME_FORMAT = 'hh:mm';
const DATETIME_FORMAT = 'dd-mm-yyyy hh:mm';

/**
 * The date shifted to factory wall-clock time. ExcelJS writes a Date by its UTC fields, so passing the shifted value
 * makes the workbook show the factory date and time.
 */
const wall = (date: Date | string): Date => new Date(new Date(date).getTime() + FACTORY_OFFSET_MINUTES * 60000);
const factoryText = (date: Date | string) => wall(date).toISOString().slice(0, 16).replace('T', ' ');

const filterLine = (filters: FabricStoreFilters, extra?: string) =>
  [
    `Fabric: ${filters.fabric?.trim() || 'All'}`,
    `Colour: ${filters.colour?.trim() || 'All'}`,
    filters.range ? `Received: ${filters.range.from} to ${filters.range.to}` : null,
    extra || null,
  ]
    .filter(Boolean)
    .join('   |   ');

function titleBlock(ws: ExcelJS.Worksheet, title: string, filters: FabricStoreFilters, generatedAt: Date, columns: number, note?: string) {
  ws.getCell(1, 1).value = `Shubham Fabrics India Pvt. Ltd. — ${title}`;
  ws.getCell(1, 1).font = TITLE_FONT;
  ws.getCell(2, 1).value = filterLine(filters, note);
  ws.getCell(3, 1).value = `Generated: ${factoryText(generatedAt)} (factory time)`;
  const span = Math.max(columns, 2);
  ws.mergeCells(1, 1, 1, span);
  ws.mergeCells(2, 1, 2, span);
  ws.mergeCells(3, 1, 3, span);
}

function headerRow(ws: ExcelJS.Worksheet, rowNumber: number, headers: string[], widths: number[]) {
  const row = ws.getRow(rowNumber);
  headers.forEach((h, i) => {
    const cell = row.getCell(i + 1);
    cell.value = h;
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
  ws.views = [{ state: 'frozen', ySplit: rowNumber }];
  ws.autoFilter = { from: { row: rowNumber, column: 1 }, to: { row: rowNumber, column: headers.length } };
}

/** Excel: Fabric Stock Summary. MTR and PCS are separate rows and separate totals. */
export async function buildStockSummaryWorkbook(rows: StockSummaryRow[], filters: FabricStoreFilters, defective: Record<string, number>, generatedAt: Date) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Stock Summary');
  const headers = [
    'S.No', 'Fabric Name', 'Fabric Type', 'Colour', 'Width', 'Unit',
    'Total Inward', 'Total Issued', 'Available Balance', 'Status', 'Inward Entries',
    'Last Inward Date', 'Last Inward Recorded', 'Last Transaction Date', 'Last Transaction Time',
  ];
  const widths = [7, 30, 12, 16, 14, 8, 14, 14, 16, 14, 13, 16, 18, 18, 18];
  titleBlock(ws, 'Fabric Stock Summary (current balance)', filters, generatedAt, headers.length, 'Balances as of the report time; the same calculation as All Stock Balance');
  headerRow(ws, 5, headers, widths);

  let r = 6;
  for (const row of rows) {
    const line = ws.getRow(r);
    const values: Array<string | number | Date | null> = [
      row.sNo, row.fabricName, row.fabricType, row.colour || '', row.width, row.unit,
      row.totalInward, row.totalIssued, row.balance, row.status === 'IN_STOCK' ? 'In stock' : 'Out of stock', row.inwardCount,
      row.lastInwardDate ? wall(row.lastInwardDate) : null,
      row.lastInwardRecordedAt ? wall(row.lastInwardRecordedAt) : null,
      row.lastTransactionAt ? wall(row.lastTransactionAt) : null,
      row.lastTransactionAt ? wall(row.lastTransactionAt) : null,
    ];
    values.forEach((v, i) => {
      line.getCell(i + 1).value = v as any;
    });
    line.getCell(12).numFmt = DATE_FORMAT;
    line.getCell(13).numFmt = DATETIME_FORMAT;
    line.getCell(14).numFmt = DATE_FORMAT;
    line.getCell(15).numFmt = TIME_FORMAT;
    [7, 8, 9].forEach((c) => (line.getCell(c).numFmt = '#,##0.00'));
    r += 1;
  }

  r += 1;
  ws.getCell(r, 1).value = 'Totals (separate by unit)';
  ws.getCell(r, 1).font = { bold: true };
  r += 1;
  for (const unit of ['MTR', 'PCS'] as const) {
    const line = ws.getRow(r);
    line.getCell(2).value = `Total ${unit}`;
    line.getCell(6).value = unit;
    line.getCell(7).value = unitTotals(rows, unit, 'totalInward');
    line.getCell(8).value = unitTotals(rows, unit, 'totalIssued');
    line.getCell(9).value = unitTotals(rows, unit, 'balance');
    [7, 8, 9].forEach((c) => (line.getCell(c).numFmt = '#,##0.00'));
    line.font = { bold: true };
    r += 1;
  }

  r += 1;
  ws.getCell(r, 1).value = 'Store defective stock (open shelf records; not split by fabric)';
  ws.getCell(r, 1).font = { bold: true };
  r += 1;
  const units = Object.keys(defective).sort();
  if (units.length === 0) {
    ws.getCell(r, 2).value = 'None recorded';
  } else {
    for (const unit of units) {
      ws.getCell(r, 2).value = `Defective ${unit}`;
      ws.getCell(r, 6).value = unit;
      ws.getCell(r, 9).value = roundQty(defective[unit]);
      ws.getCell(r, 9).numFmt = '#,##0.00';
      r += 1;
    }
  }
  return toBuffer(wb);
}

/** Excel: Fabric Inward Register for the received-date range. */
export async function buildInwardRegisterWorkbook(rows: InwardRegisterRow[], filters: FabricStoreFilters, generatedAt: Date) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Inward Register');
  const headers = [
    'S.No', 'Bill No', 'Entry Type', 'Fabric Name', 'Colour', 'Width', 'Supplier', 'Unit', 'Quantity',
    'Received Date', 'Recorded Time', 'Storage Location', 'Roll No', 'Batch No', 'Remarks', 'Counted in Stock',
  ];
  const widths = [7, 14, 11, 30, 16, 12, 24, 8, 12, 14, 16, 18, 14, 14, 26, 14];
  titleBlock(ws, 'Fabric Inward Register', filters, generatedAt, headers.length);
  headerRow(ws, 5, headers, widths);

  let r = 6;
  for (const row of rows) {
    const line = ws.getRow(r);
    const values: Array<string | number | Date | null> = [
      row.sNo, row.billNo, row.entryType, row.fabricName, row.colour || '', row.width, row.supplier, row.unit, row.quantity,
      wall(row.receivedOn),
      wall(row.recordedAt),
      row.storageLocation, row.rollNumber, row.batchNumber, row.remarks, row.counted ? 'Yes' : 'No',
    ];
    values.forEach((v, i) => {
      line.getCell(i + 1).value = v as any;
    });
    line.getCell(9).numFmt = '#,##0.00';
    line.getCell(10).numFmt = DATE_FORMAT;
    line.getCell(11).numFmt = DATETIME_FORMAT;
    r += 1;
  }

  r += 1;
  for (const unit of ['MTR', 'PCS'] as const) {
    const line = ws.getRow(r);
    line.getCell(4).value = `Total inward ${unit} (counted rows)`;
    line.getCell(8).value = unit;
    line.getCell(9).value = roundQty(rows.filter((x) => x.counted && x.unit === unit).reduce((sum, x) => sum + x.quantity, 0));
    line.getCell(9).numFmt = '#,##0.00';
    line.font = { bold: true };
    r += 1;
  }
  return toBuffer(wb);
}

/** Builds one Fabric Store workbook for the kind, with the filters applied. */
export async function buildFabricStoreReport(kind: FabricStoreReportKind, filters: FabricStoreFilters) {
  const generatedAt = new Date();
  if (kind === 'fabric-stock') {
    const { rows, defectiveStockByUnit } = await loadStockSummary(filters);
    const buffer = await buildStockSummaryWorkbook(rows, filters, defectiveStockByUnit, generatedAt);
    return { buffer, counts: { rows: rows.length } };
  }
  const { rows } = await loadInwardRegister(filters);
  const buffer = await buildInwardRegisterWorkbook(rows, filters, generatedAt);
  return { buffer, counts: { rows: rows.length, counted: rows.filter((r) => r.counted).length } };
}
