/**
 * Fabric Store workbooks (Stock Summary and Inward Register). Browser-safe: this module imports no database,
 * authentication or server code, so the same builders run on the server and in the browser fallback.
 *
 * The input is the report data (rows, filters, generation time). Both the server route and the browser fallback
 * get that data from /api/admin/reports/export or /api/admin/reports/data, which compute it with the shared stock
 * calculation (lib/fabric-stock/balances.ts). Nothing here calculates balances.
 */
import ExcelJS from 'exceljs';
import { FACTORY_OFFSET_MINUTES } from './report-dates.mjs';
import { unitTotals } from './fabric-store-rules.mjs';
import { roundQty } from '../fabric-stock-rules.mjs';

export type FabricStoreReportKind = 'fabric-stock' | 'fabric-inward';
export const FABRIC_STORE_REPORT_KINDS: FabricStoreReportKind[] = ['fabric-stock', 'fabric-inward'];

export const FABRIC_STORE_REPORT_NAMES: Record<FabricStoreReportKind, string> = {
  'fabric-stock': 'Fabric_Stock_Summary',
  'fabric-inward': 'Fabric_Inward_Register',
};

export interface FabricStoreFilters {
  /** Case-insensitive text matched against the fabric name. Null or empty means every fabric. */
  fabric: string | null;
  /** Case-insensitive text matched against the colour. Null or empty means every colour. */
  colour: string | null;
  /** Inward register only: received date range (YYYY-MM-DD, inclusive). */
  range?: { from: string; to: string };
}

/** Dates may arrive as strings when the data came over JSON; every builder accepts both. */
type DateLike = Date | string;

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
  lastInwardDate: DateLike | null;
  lastInwardRecordedAt: DateLike | null;
  lastTransactionAt: DateLike | null;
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
  receivedOn: DateLike;
  recordedAt: DateLike;
  storageLocation: string;
  rollNumber: string;
  batchNumber: string;
  remarks: string;
  counted: boolean;
}

/** Everything one workbook needs. This is the JSON shape returned by the export and data routes. */
export interface FabricStoreData {
  kind: FabricStoreReportKind;
  fileName: string;
  generatedAt: DateLike;
  filters: FabricStoreFilters;
  rows: StockSummaryRow[] | InwardRegisterRow[];
  defectiveStockByUnit: Record<string, number>;
}

const HEADER_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFDCE6F2' } };
const TITLE_FONT = { bold: true, size: 13, color: { argb: 'FF1F3864' } };
const DATE_FORMAT = 'dd-mm-yyyy';
const TIME_FORMAT = 'hh:mm';
const DATETIME_FORMAT = 'dd-mm-yyyy hh:mm';

/**
 * The date shifted to factory wall-clock time. ExcelJS writes a Date by its UTC fields, so passing the shifted value
 * makes the workbook show the factory date and time.
 */
const wall = (date: DateLike): Date => new Date(new Date(date).getTime() + FACTORY_OFFSET_MINUTES * 60000);
const factoryText = (date: DateLike) => wall(date).toISOString().slice(0, 16).replace('T', ' ');

const filterLine = (filters: FabricStoreFilters, extra?: string) =>
  [
    `Fabric: ${filters.fabric?.trim() || 'All'}`,
    `Colour: ${filters.colour?.trim() || 'All'}`,
    filters.range ? `Received: ${filters.range.from} to ${filters.range.to}` : null,
    extra || null,
  ]
    .filter(Boolean)
    .join('   |   ');

function titleBlock(ws: ExcelJS.Worksheet, title: string, filters: FabricStoreFilters, generatedAt: DateLike, columns: number, note?: string) {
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

/** Writes the workbook to bytes. Uses writeBuffer, which works in Node and in the browser. */
async function toBytes(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  const out = await wb.xlsx.writeBuffer();
  return new Uint8Array(out as ArrayBuffer);
}

/** Excel: Fabric Stock Summary. MTR and PCS are separate rows and separate totals. */
export async function buildStockSummaryWorkbook(
  rows: StockSummaryRow[],
  filters: FabricStoreFilters,
  defective: Record<string, number>,
  generatedAt: DateLike,
): Promise<Uint8Array> {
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
  return toBytes(wb);
}

/** Excel: Fabric Inward Register for the received-date range. Counted and uncounted rows are both listed. */
export async function buildInwardRegisterWorkbook(rows: InwardRegisterRow[], filters: FabricStoreFilters, generatedAt: DateLike): Promise<Uint8Array> {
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
  return toBytes(wb);
}

/** Builds the workbook for report data. Throws when the data does not have the expected shape. */
export async function buildFabricStoreWorkbook(data: FabricStoreData): Promise<{ bytes: Uint8Array; counts: { rows: number } }> {
  if (!data || !Array.isArray(data.rows)) throw new Error('The Fabric Store report data is incomplete.');
  if (data.kind === 'fabric-stock') {
    const bytes = await buildStockSummaryWorkbook(data.rows as StockSummaryRow[], data.filters, data.defectiveStockByUnit || {}, data.generatedAt);
    return { bytes, counts: { rows: data.rows.length } };
  }
  if (data.kind === 'fabric-inward') {
    const bytes = await buildInwardRegisterWorkbook(data.rows as InwardRegisterRow[], data.filters, data.generatedAt);
    return { bytes, counts: { rows: data.rows.length } };
  }
  throw new Error('Unknown Fabric Store report.');
}
