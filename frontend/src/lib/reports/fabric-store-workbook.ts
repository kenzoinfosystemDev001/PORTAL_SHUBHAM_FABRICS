import ExcelJS from 'exceljs';
import { FACTORY_OFFSET_MINUTES } from '@/lib/reports/report-dates.mjs';
import { FABRIC_STORE_SECTIONS, isCompleteFabricStoreData, payloadCounts } from '@/lib/reports/fabric-download';

/**
 * Excel workbooks of the Admin Fabric Store reports, built from the records loaded by fabric-store-data.ts.
 *
 * No server imports: the server (fabric-store-report.ts) and the browser (when the hosted server cannot load ExcelJS)
 * build the same workbook from the same records. Dates may arrive as Date objects (server) or ISO strings (JSON).
 *
 * Every sheet: title, the filters, the generation time, a note line, then the header on row 5 (frozen, filterable).
 * MTR and PCS are separate columns and separate totals, never added together.
 */

type Kind = 'text' | 'qty' | 'int' | 'date' | 'datetime' | 'time' | 'wrap';
interface Col {
  header: string;
  width: number;
  kind?: Kind;
  get: (row: any) => unknown;
}

const COMPANY = 'Shubham Fabrics India Pvt. Ltd.';
const HEADER_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFDCE6F2' } };
const NOTE_FONT = { italic: true, size: 9, color: { argb: 'FF404040' } };
const TITLE_FONT = { bold: true, size: 13, color: { argb: 'FF1F3864' } };
const FORMATS: Partial<Record<Kind, string>> = {
  qty: '#,##0.00#',
  int: '0',
  date: 'dd-mm-yyyy',
  datetime: 'dd-mm-yyyy hh:mm',
  time: 'hh:mm',
};

/**
 * The instant shifted to factory wall-clock time. ExcelJS writes a Date by its UTC fields, so the shifted value shows
 * the factory date and time in the workbook.
 */
const wall = (value: unknown): Date | null => {
  if (!value) return null;
  const t = new Date(value as string).getTime();
  return Number.isFinite(t) ? new Date(t + FACTORY_OFFSET_MINUTES * 60000) : null;
};
const factoryText = (value: unknown) => wall(value)?.toISOString().slice(0, 16).replace('T', ' ') ?? '';
const num = (value: unknown) => (value === null || value === undefined || value === '' ? null : Number(value));

function filterLine(filters: any, asOf: boolean) {
  const parts = [
    asOf ? 'Balance as of the report time (the date range does not apply)' : filters.range ? `Dates: ${filters.range.from} to ${filters.range.to} (both included, factory time)` : null,
    `Fabric: ${filters.fabric || 'All'}`,
    `Colour: ${filters.colour || 'All'}`,
    filters.sheet ? `Production Sheet: ${filters.sheet}` : null,
    filters.design ? `Design: ${filters.design}` : null,
    filters.challanNumber ? `Challan: ${filters.challanNumber}` : null,
    filters.departmentLabel ? `Department: ${filters.departmentLabel}` : null,
    filters.movement ? `Movements: ${filters.movement === 'stock' ? 'stock movements only' : 'status-only events only'}` : null,
    filters.defectStatus ? `Defect status: ${filters.defectStatus}` : null,
    filters.stockStatus ? `Stock: ${filters.stockStatus === 'in' ? 'in stock only' : filters.stockStatus === 'out' ? 'out of stock only' : 'all'}` : null,
  ];
  return parts.filter(Boolean).join('   |   ');
}

/** Adds one report sheet and returns the next free row (after a blank line). */
function table(
  wb: ExcelJS.Workbook,
  name: string,
  title: string,
  ctx: { filters: any; generatedAt: unknown; asOf?: boolean },
  note: string,
  cols: Col[],
  rows: any[],
  emptyMessage = 'No records for these filters.',
) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 5 }] });
  cols.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));
  ws.getCell(1, 1).value = `${COMPANY} | ${title}`;
  ws.getCell(1, 1).font = TITLE_FONT;
  ws.getCell(2, 1).value = filterLine(ctx.filters, !!ctx.asOf);
  ws.getCell(2, 1).font = NOTE_FONT;
  ws.getCell(3, 1).value = `Generated: ${factoryText(ctx.generatedAt)} (factory time, UTC+05:30)`;
  ws.getCell(3, 1).font = NOTE_FONT;
  ws.getCell(4, 1).value = note;
  ws.getCell(4, 1).font = NOTE_FONT;

  const header = ws.getRow(5);
  cols.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  header.height = 30;

  let r = 6;
  for (const row of rows) {
    const line = ws.getRow(r);
    cols.forEach((c, i) => {
      const cell = line.getCell(i + 1);
      const raw = c.get(row);
      const kind = c.kind || 'text';
      let value: unknown = raw;
      if (kind === 'date' || kind === 'datetime' || kind === 'time') value = wall(raw);
      else if (kind === 'qty' || kind === 'int') value = num(raw);
      else value = raw === null || raw === undefined ? '' : raw;
      cell.value = value as ExcelJS.CellValue;
      const fmt = FORMATS[kind];
      if (fmt && value !== null && value !== '') cell.numFmt = fmt;
      cell.alignment = { vertical: 'top', wrapText: kind === 'wrap' };
    });
    r += 1;
  }
  if (rows.length === 0) {
    ws.getCell(6, 1).value = emptyMessage;
    r = 7;
  }
  ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: Math.max(5, r - 1), column: cols.length } };
  return { ws, next: r + 1 };
}

/**
 * Writes one bold total line per unit from row `start`: the label, the unit, and the value in the column `colFor`
 * gives for that unit (so an MTR total sits under an MTR column). Returns the next free row.
 */
function unitTotalLines(
  ws: ExcelJS.Worksheet,
  start: number,
  label: string,
  totals: Record<string, number>,
  labelCol: number,
  unitCol: number | null,
  colFor: (unit: string) => number,
) {
  let r = start;
  const units = Object.keys(totals).sort((a, b) => (a === 'MTR' ? -1 : b === 'MTR' ? 1 : a === 'PCS' ? -1 : b === 'PCS' ? 1 : a.localeCompare(b)));
  if (units.length === 0) {
    ws.getCell(r, labelCol).value = `${label}: none`;
    ws.getRow(r).font = { bold: true };
    return r + 1;
  }
  for (const unit of units) {
    ws.getCell(r, labelCol).value = `${label} (${unit})`;
    if (unitCol) ws.getCell(r, unitCol).value = unit;
    const valueCol = colFor(unit);
    ws.getCell(r, valueCol).value = totals[unit];
    ws.getCell(r, valueCol).numFmt = FORMATS.qty!;
    ws.getRow(r).font = { bold: true };
    r += 1;
  }
  return r;
}

const sumBy = (rows: any[], unitOf: (r: any) => string, qtyOf: (r: any) => number) => {
  const totals: Record<string, number> = {};
  for (const row of rows) {
    const unit = unitOf(row);
    if (!unit) continue;
    totals[unit] = Math.round(((totals[unit] || 0) + (Number(qtyOf(row)) || 0)) * 1000) / 1000;
  }
  return totals;
};

// ---- Sheets --------------------------------------------------------------------------------------------------

function stockSummarySheet(wb: ExcelJS.Workbook, data: any, ctx: any) {
  const { ws, next } = table(
    wb,
    'Stock Summary',
    'Fabric Stock Summary',
    { ...ctx, asOf: true },
    'Same calculation as Inventory > All Stock Balance. One row per fabric, type, colour and unit. Returned = stock given back when an issue was edited, cancelled or deleted (already inside the balance). Opening stock is not recorded separately.',
    [
      { header: 'S.No', width: 6, kind: 'int', get: (r) => r.sNo },
      { header: 'Fabric Name', width: 28, get: (r) => r.fabricName },
      { header: 'Fabric Type', width: 11, get: (r) => r.fabricType },
      { header: 'Colour', width: 14, get: (r) => r.colour },
      { header: 'Width(s) on Inward', width: 14, get: (r) => r.width },
      { header: 'Unit', width: 7, get: (r) => r.unit },
      { header: 'Total Inward', width: 13, kind: 'qty', get: (r) => r.totalInward },
      { header: 'Total Issued (net)', width: 13, kind: 'qty', get: (r) => r.totalIssued },
      { header: 'Returned to Stock', width: 13, kind: 'qty', get: (r) => r.returned },
      { header: 'Available Stock', width: 13, kind: 'qty', get: (r) => r.balance },
      { header: 'Status', width: 12, get: (r) => (r.status === 'IN_STOCK' ? 'In stock' : 'Out of stock') },
      { header: 'Inward Entries', width: 9, kind: 'int', get: (r) => r.inwardCount },
      { header: 'Last Inward Date', width: 13, kind: 'date', get: (r) => r.lastInwardDate },
      { header: 'Last Inward Recorded', width: 17, kind: 'datetime', get: (r) => r.lastInwardRecordedAt },
      { header: 'Last Transaction Date', width: 13, kind: 'date', get: (r) => r.lastTransactionAt },
      { header: 'Last Transaction Time', width: 11, kind: 'time', get: (r) => r.lastTransactionAt },
    ],
    data.rows,
  );
  let r = unitTotalLines(ws, next, 'Total inward', sumBy(data.rows, (x) => x.unit, (x) => x.totalInward), 2, 6, () => 7);
  r = unitTotalLines(ws, r, 'Total issued (net)', sumBy(data.rows, (x) => x.unit, (x) => x.totalIssued), 2, 6, () => 8);
  r = unitTotalLines(ws, r, 'Returned to stock', sumBy(data.rows, (x) => x.unit, (x) => x.returned), 2, 6, () => 9);
  r = unitTotalLines(ws, r, 'Available stock', sumBy(data.rows, (x) => x.unit, (x) => x.balance), 2, 6, () => 10);
  unitTotalLines(ws, r + 1, 'Store defective shelf (open records, not split by fabric)', data.defectiveStockByUnit || {}, 2, 6, () => 10);
}

function currentStockSheets(wb: ExcelJS.Workbook, data: any, ctx: any) {
  const { ws, next } = table(
    wb,
    'Current Stock',
    'Current Stock Position',
    { ...ctx, asOf: true },
    'Fabrics with stock available now (unless the stock filter says otherwise). Holds in departments are listed on the next sheet; they are not Store stock and are not subtracted.',
    [
      { header: 'Fabric Name', width: 28, get: (r) => r.fabricName },
      { header: 'Fabric Type', width: 11, get: (r) => r.fabricType },
      { header: 'Colour', width: 14, get: (r) => r.colour },
      { header: 'Width(s)', width: 14, get: (r) => r.width },
      { header: 'Available MTR', width: 13, kind: 'qty', get: (r) => (r.unit === 'MTR' ? r.balance : null) },
      { header: 'Available PCS', width: 13, kind: 'qty', get: (r) => (r.unit === 'PCS' ? r.balance : null) },
      { header: 'Last Transaction', width: 17, kind: 'datetime', get: (r) => r.lastTransactionAt },
    ],
    data.rows,
  );
  let r = next;
  ws.getCell(r, 1).value = 'By fabric type';
  ws.getRow(r).font = { bold: true };
  r += 1;
  for (const t of data.byType) {
    ws.getCell(r, 1).value = t.type;
    ws.getCell(r, 2).value = `${t.fabrics} fabric row(s)`;
    ws.getCell(r, 5).value = t.mtr;
    ws.getCell(r, 6).value = t.pcs;
    ws.getCell(r, 5).numFmt = FORMATS.qty!;
    ws.getCell(r, 6).numFmt = FORMATS.qty!;
    r += 1;
  }
  unitTotalLines(ws, r + 1, 'Store defective shelf', data.defectiveStockByUnit || {}, 1, null, (u) => (u === 'PCS' ? 6 : 5));

  table(
    wb,
    'Open Holds',
    'Open Department Holds (status only)',
    { ...ctx, asOf: true },
    'Quantities on HOLD in departments. A hold changes no Fabric Store stock.',
    [
      { header: 'Hold No', width: 15, get: (r) => r.holdNumber },
      { header: 'Department', width: 14, get: (r) => r.department },
      { header: 'Production Sheet No', width: 16, get: (r) => r.programNumber },
      { header: 'Serial No', width: 10, get: (r) => r.serialNo },
      { header: 'Design No', width: 12, get: (r) => r.designNumber },
      { header: 'Challan No', width: 12, get: (r) => r.challanNumber },
      { header: 'Fabric', width: 22, get: (r) => r.fabricName },
      { header: 'Colour', width: 12, get: (r) => r.colour },
      { header: 'Unit', width: 7, get: (r) => r.unit },
      { header: 'Held Qty', width: 11, kind: 'qty', get: (r) => r.holdQuantity },
      { header: 'Still on Hold', width: 11, kind: 'qty', get: (r) => r.remainingQuantity },
      { header: 'Reason', width: 20, get: (r) => r.reason },
      { header: 'Status', width: 16, get: (r) => r.status },
      { header: 'Held By', width: 18, get: (r) => r.heldBy },
      { header: 'Held At', width: 17, kind: 'datetime', get: (r) => r.heldAt },
    ],
    data.openHolds,
    'No open holds.',
  );
}

function inwardSheet(wb: ExcelJS.Workbook, data: any, ctx: any) {
  const { ws, next } = table(
    wb,
    'Inward Register',
    'Fabric Inward Register',
    ctx,
    'Every saved inward entry, one row each, by received date. Received date has no time of day; Recorded = when the entry was saved. Recorded By = the user whose save posted it to the stock ledger.',
    [
      { header: 'S.No', width: 6, kind: 'int', get: (r) => r.sNo },
      { header: 'Inward ID', width: 12, get: (r) => r.id },
      { header: 'Bill No', width: 13, get: (r) => r.billNo },
      { header: 'Entry Type', width: 10, get: (r) => r.entryType },
      { header: 'Fabric Name', width: 26, get: (r) => r.fabricName },
      { header: 'Colour', width: 13, get: (r) => r.colour },
      { header: 'Width', width: 10, get: (r) => r.width },
      { header: 'Supplier', width: 20, get: (r) => r.supplier },
      { header: 'Quantity MTR', width: 12, kind: 'qty', get: (r) => (r.unit === 'MTR' ? r.quantity : null) },
      { header: 'Quantity PCS', width: 12, kind: 'qty', get: (r) => (r.unit === 'PCS' ? r.quantity : null) },
      { header: 'Other Unit', width: 10, get: (r) => (r.unit !== 'MTR' && r.unit !== 'PCS' ? `${r.quantity} ${r.unit}` : '') },
      { header: 'Received Date', width: 12, kind: 'date', get: (r) => r.receivedOn },
      { header: 'Recorded', width: 16, kind: 'datetime', get: (r) => r.recordedAt },
      { header: 'Recorded By', width: 18, get: (r) => r.recordedBy },
      { header: 'Corrections Posted', width: 10, kind: 'int', get: (r) => r.corrections },
      { header: 'Storage Location', width: 14, get: (r) => r.storageLocation },
      { header: 'Roll No', width: 11, get: (r) => r.rollNumber },
      { header: 'Batch No', width: 11, get: (r) => r.batchNumber },
      { header: 'Remarks', width: 24, kind: 'wrap', get: (r) => r.remarks },
      { header: 'Counted in Stock', width: 10, get: (r) => (r.counted ? 'Yes' : 'No') },
      { header: 'Ledger Txn IDs', width: 20, get: (r) => r.ledgerIds },
    ],
    data.rows,
  );
  unitTotalLines(ws, next, 'Total inward, counted rows', sumBy(data.rows.filter((x: any) => x.counted), (x) => x.unit, (x) => x.quantity), 5, null, (u) => (u === 'PCS' ? 10 : 9));
}

const issueCols: Col[] = [
  { header: 'Issue Date', width: 11, kind: 'date', get: (r) => r.issueDate },
  { header: 'Issue Recorded', width: 16, kind: 'datetime', get: (r) => r.issueRecordedAt },
  { header: 'Time Source', width: 16, get: (r) => r.issueTimeSource },
  { header: 'Production Sheet No', width: 15, get: (r) => r.programNumber },
  { header: 'Serial No', width: 9, get: (r) => r.serialNo },
  { header: 'Design No', width: 11, get: (r) => r.designNumber },
  { header: 'Challan No', width: 11, get: (r) => r.challanNumber },
  { header: 'Fabric Name', width: 22, get: (r) => r.fabricName },
  { header: 'Fabric Type', width: 9, get: (r) => r.fabricType },
  { header: 'Colour', width: 12, get: (r) => r.colour },
  { header: 'Width', width: 8, get: (r) => r.width },
  { header: 'Style', width: 9, get: (r) => r.style },
  { header: 'Issued MTR', width: 11, kind: 'qty', get: (r) => r.mtr },
  { header: 'Issued PCS', width: 11, kind: 'qty', get: (r) => r.pcs },
  { header: 'Issued (other unit)', width: 11, get: (r) => (r.other != null ? `${r.other} ${r.unit}` : '') },
  { header: 'Planned PCS at Issue', width: 11, kind: 'qty', get: (r) => r.plannedPcs },
  { header: 'Average', width: 9, kind: 'qty', get: (r) => r.average },
  { header: 'Consumed / Cut', width: 13, get: () => 'Not recorded' },
  { header: 'Sending Dept', width: 11, get: (r) => r.fromDepartment },
  { header: 'Receiving Dept', width: 12, get: (r) => r.toDepartment },
  { header: 'Issued By', width: 16, get: (r) => r.issuedBy },
  { header: 'Received By', width: 16, get: (r) => r.receivedBy },
  { header: 'Received At', width: 16, kind: 'datetime', get: (r) => r.receivedAt },
  { header: 'Status', width: 11, get: (r) => r.status },
  { header: 'Source', width: 12, get: (r) => (r.source === 'CHALLAN' ? 'Challan' : 'Manual outward') },
  { header: 'Posted to Ledger', width: 9, get: (r) => (r.postedToLedger ? 'Yes' : 'No (before ledger)') },
  { header: 'Production Sheet ID', width: 14, get: (r) => r.programId },
  { header: 'Challan ID', width: 14, get: (r) => r.challanId },
  { header: 'Remarks', width: 22, kind: 'wrap', get: (r) => r.remarks },
];

function issueSheets(wb: ExcelJS.Workbook, data: any, ctx: any) {
  const { ws, next } = table(
    wb,
    'Issue Register',
    'Fabric Issue Register',
    ctx,
    'One row per stock line issued from the Fabric Store (active challans and manual outwards), by issue date. These are the quantities the stock balance deducts. Issued is not consumed: no cutting or consumption is recorded in the MES.',
    issueCols,
    data.rows,
  );
  unitTotalLines(ws, next, 'Total issued', sumBy(data.rows, (x) => x.unit, (x) => x.quantity), 8, null, (u) => (u === 'MTR' ? 13 : u === 'PCS' ? 14 : 15));

  table(
    wb,
    'Consumption Register',
    'Fabric Cutting / Consumption Register',
    ctx,
    'The MES records no fabric cutting or consumption event (quantity cut, pieces cut, time, Production Sheet). Nothing is listed here, and issued quantities are not shown as consumed. Recording it needs a cutting entry in the workflow (see the implementation document).',
    [
      { header: 'Production Sheet No', width: 16, get: () => '' },
      { header: 'Fabric', width: 22, get: () => '' },
      { header: 'Consumed MTR', width: 13, get: () => '' },
      { header: 'Cut PCS', width: 10, get: () => '' },
      { header: 'Cut / Consumed At', width: 16, get: () => '' },
      { header: 'Recorded By', width: 16, get: () => '' },
    ],
    [],
    'No cutting or consumption records exist in the MES.',
  );

  table(
    wb,
    'Challans per Sheet & Fabric',
    'Challans per Production Sheet and Fabric',
    ctx,
    'Each challan is counted once per Production Sheet and fabric, however many lines it has. Sheets are kept apart by their ID, never merged by design number. Different units are different rows.',
    [
      { header: 'Production Sheet No', width: 15, get: (r) => r.programNumber },
      { header: 'Serial No', width: 9, get: (r) => r.serialNo },
      { header: 'Design No', width: 11, get: (r) => r.designNumber },
      { header: 'Fabric', width: 22, get: (r) => r.fabricName },
      { header: 'Colours', width: 16, get: (r) => r.colours },
      { header: 'Unit', width: 7, get: (r) => r.unit },
      { header: 'Challans', width: 9, kind: 'int', get: (r) => r.challanCount },
      { header: 'Challan Numbers', width: 22, kind: 'wrap', get: (r) => r.challanNumbers },
      { header: 'Lines', width: 7, kind: 'int', get: (r) => r.lineCount },
      { header: 'Issued MTR', width: 11, kind: 'qty', get: (r) => r.mtr },
      { header: 'Issued PCS', width: 11, kind: 'qty', get: (r) => r.pcs },
      { header: 'Departments', width: 16, get: (r) => r.departments },
      { header: 'First Issue', width: 16, kind: 'datetime', get: (r) => r.firstIssue },
      { header: 'Last Issue', width: 16, kind: 'datetime', get: (r) => r.lastIssue },
      { header: 'Production Sheet ID', width: 14, get: (r) => r.programId },
    ],
    data.counts,
  );

  table(
    wb,
    'Sheet Issue Totals',
    'Store Issues per Production Sheet',
    ctx,
    'Per Production Sheet: challans issued from the Store, different fabrics issued, and the issued quantity per unit.',
    [
      { header: 'Production Sheet No', width: 15, get: (r) => r.programNumber },
      { header: 'Serial No', width: 9, get: (r) => r.serialNo },
      { header: 'Design No', width: 11, get: (r) => r.designNumber },
      { header: 'Challans', width: 9, kind: 'int', get: (r) => r.challanCount },
      { header: 'Different Fabrics', width: 9, kind: 'int', get: (r) => r.fabricCount },
      { header: 'Issued MTR', width: 11, kind: 'qty', get: (r) => r.mtr },
      { header: 'Issued PCS', width: 11, kind: 'qty', get: (r) => r.pcs },
      { header: 'Other Units', width: 12, get: (r) => r.other },
      { header: 'Production Sheet ID', width: 14, get: (r) => r.programId },
    ],
    data.sheets,
  );
}

function sheetWiseSheets(wb: ExcelJS.Workbook, data: any, ctx: any) {
  table(
    wb,
    'Sheet-wise Fabric',
    'Production Sheet-wise Fabric',
    ctx,
    'Sheets created in the range or with fabric issued in the range; quantities are the whole history of each sheet. Required = the sheet\'s fabric requirement. Issued is compared with Required in the same unit only. Consumed / cut is not recorded.',
    [
      { header: 'Production Sheet No', width: 15, get: (r) => r.programNumber },
      { header: 'Serial No', width: 9, get: (r) => r.serialNo },
      { header: 'Design No', width: 11, get: (r) => r.designNumber },
      { header: 'Sheet Created', width: 16, kind: 'datetime', get: (r) => r.sheetCreatedAt },
      { header: 'Components (Style)', width: 14, get: (r) => r.components },
      { header: 'Fabric', width: 20, get: (r) => r.fabricName },
      { header: 'Required Colours', width: 18, kind: 'wrap', get: (r) => r.requirementColours },
      { header: 'Unit', width: 7, get: (r) => r.unit },
      { header: 'Required', width: 10, kind: 'qty', get: (r) => r.required || null },
      { header: 'Issued', width: 10, kind: 'qty', get: (r) => r.issued },
      { header: 'Still to Issue', width: 10, kind: 'qty', get: (r) => r.toIssue },
      { header: 'Consumed / Cut', width: 12, get: () => 'Not recorded' },
      { header: 'Challans', width: 8, kind: 'int', get: (r) => r.challanCount },
      { header: 'Challan Numbers', width: 18, kind: 'wrap', get: (r) => r.challanNumbers },
      { header: 'First Issue', width: 16, kind: 'datetime', get: (r) => r.firstIssue },
      { header: 'Last Issue', width: 16, kind: 'datetime', get: (r) => r.lastIssue },
      { header: 'Departments', width: 14, get: (r) => r.departments },
      { header: 'Status', width: 20, get: (r) => r.status },
      { header: 'Production Sheet ID', width: 14, get: (r) => r.programId },
    ],
    data.rows,
  );
  table(
    wb,
    'Sheet Components',
    'Production Sheet Components (TOP / BOTTOM / DUPATTA / OTHER)',
    ctx,
    'Each component of each sheet as entered on the sheet: fabric, width and the production grid. Store issues are recorded per fabric, not per component.',
    [
      { header: 'Production Sheet No', width: 15, get: (r) => r.programNumber },
      { header: 'Serial No', width: 9, get: (r) => r.serialNo },
      { header: 'Design No', width: 11, get: (r) => r.designNumber },
      { header: 'Component', width: 11, get: (r) => r.category },
      { header: 'In Use', width: 7, get: (r) => (r.enabled ? 'Yes' : 'No') },
      { header: 'Fabric', width: 20, get: (r) => r.fabricName },
      { header: 'Fabric Width', width: 10, get: (r) => r.fabricWidth },
      { header: 'Planned PCS (grid)', width: 11, kind: 'qty', get: (r) => r.plannedPcs },
      { header: 'MTR (grid)', width: 11, kind: 'qty', get: (r) => r.gridMtr },
      { header: 'Average MTR per piece', width: 11, kind: 'qty', get: (r) => r.mtrAverage },
      { header: 'Production Sheet ID', width: 14, get: (r) => r.programId },
    ],
    data.components,
  );
  table(wb, 'Sheet Fabric Issues', 'Production Sheet Fabric Issues (drill-down)', ctx, 'Every Store issue line of the sheets above, by issue date.', issueCols, data.issues);
}

function challanSheets(wb: ExcelJS.Workbook, data: any, ctx: any) {
  const { ws, next } = table(
    wb,
    'Challan-wise Fabric',
    'Challan-wise Fabric (one row per challan line)',
    ctx,
    'Challans of every department by challan creation date (drafts and cancelled excluded). Each line keeps its own quantity and unit. Challan-level values are on the Challan Totals sheet only.',
    [
      { header: 'Challan No', width: 11, get: (r) => r.challanNumber },
      { header: 'Line', width: 5, kind: 'int', get: (r) => r.lineNo },
      { header: 'Created', width: 16, kind: 'datetime', get: (r) => r.createdAt },
      { header: 'Issue Date', width: 11, kind: 'date', get: (r) => r.issueDate },
      { header: 'Received At', width: 16, kind: 'datetime', get: (r) => r.receivedAt },
      { header: 'From', width: 12, get: (r) => r.fromDepartment },
      { header: 'To', width: 12, get: (r) => r.toDepartment },
      { header: 'Production Sheet No', width: 15, get: (r) => r.programNumber },
      { header: 'Serial No', width: 9, get: (r) => r.serialNo },
      { header: 'Design No', width: 11, get: (r) => r.designNumber },
      { header: 'Fabric', width: 20, get: (r) => r.fabricName },
      { header: 'Colour', width: 12, get: (r) => r.colour },
      { header: 'Width', width: 8, get: (r) => r.width },
      { header: 'Style', width: 9, get: (r) => r.style },
      { header: 'MTR', width: 10, kind: 'qty', get: (r) => r.mtr },
      { header: 'PCS', width: 10, kind: 'qty', get: (r) => r.pcs },
      { header: 'Other Unit', width: 10, get: (r) => (r.other != null ? `${r.other} ${r.unit}` : '') },
      { header: 'Issued By', width: 16, get: (r) => r.issuedBy },
      { header: 'Received By', width: 16, get: (r) => r.receivedBy },
      { header: 'Delivery Date', width: 11, kind: 'date', get: (r) => r.deliveryDate },
      { header: 'Status', width: 12, get: (r) => r.status },
      { header: 'Parent Challan', width: 11, get: (r) => r.parentChallanNumber },
      { header: 'Remarks', width: 20, kind: 'wrap', get: (r) => r.remarks },
      { header: 'Challan ID', width: 14, get: (r) => r.challanId },
      { header: 'Production Sheet ID', width: 14, get: (r) => r.programId },
    ],
    data.lines,
  );
  unitTotalLines(ws, next, 'Total of lines', sumBy(data.lines, (x) => x.unit, (x) => x.quantity), 11, null, (u) => (u === 'MTR' ? 15 : u === 'PCS' ? 16 : 17));

  table(
    wb,
    'Challan Totals',
    'Challan Totals (one row per challan)',
    ctx,
    'Line totals per unit and the challan-level defective quantity, once per challan.',
    [
      { header: 'Challan No', width: 11, get: (r) => r.challanNumber },
      { header: 'Created', width: 16, kind: 'datetime', get: (r) => r.createdAt },
      { header: 'From', width: 12, get: (r) => r.fromDepartment },
      { header: 'To', width: 12, get: (r) => r.toDepartment },
      { header: 'Production Sheet No', width: 15, get: (r) => r.programNumber },
      { header: 'Serial No', width: 9, get: (r) => r.serialNo },
      { header: 'Design No', width: 11, get: (r) => r.designNumber },
      { header: 'Lines', width: 6, kind: 'int', get: (r) => r.lineCount },
      { header: 'Total MTR', width: 10, kind: 'qty', get: (r) => r.mtr },
      { header: 'Total PCS', width: 10, kind: 'qty', get: (r) => r.pcs },
      { header: 'Other Units', width: 10, get: (r) => r.other },
      { header: 'Defective', width: 9, kind: 'qty', get: (r) => r.defective },
      { header: 'Defective Unit', width: 8, get: (r) => r.defectiveUnit },
      { header: 'Status', width: 12, get: (r) => r.status },
      { header: 'Parent Challan', width: 11, get: (r) => r.parentChallanNumber },
      { header: 'Issued By', width: 16, get: (r) => r.issuedBy },
      { header: 'Received By', width: 16, get: (r) => r.receivedBy },
      { header: 'Challan ID', width: 14, get: (r) => r.challanId },
    ],
    data.totals,
  );
}

function defectiveSheets(wb: ExcelJS.Workbook, data: any, ctx: any) {
  const { ws, next } = table(
    wb,
    'Defective Fabric',
    'Defective Fabric',
    ctx,
    'Each defect event once, by the date it was recorded. A challan\'s defective quantity is listed only when no defect record exists for that challan. Rework and resolution are shown beside the original event and do not change its quantity.',
    [
      { header: 'Recorded', width: 16, kind: 'datetime', get: (r) => r.at },
      { header: 'Event', width: 16, get: (r) => r.kind },
      { header: 'Defect Code', width: 11, get: (r) => r.defectCode },
      { header: 'Fabric / Item', width: 22, get: (r) => r.fabricName },
      { header: 'Colour', width: 12, get: (r) => r.colour },
      { header: 'Width', width: 8, get: (r) => r.width },
      { header: 'Defective MTR', width: 11, kind: 'qty', get: (r) => r.mtr },
      { header: 'Defective PCS', width: 11, kind: 'qty', get: (r) => r.pcs },
      { header: 'Other / Unknown Unit', width: 11, get: (r) => (r.other != null ? `${r.other} ${r.unit}` : '') },
      { header: 'Reporting Dept', width: 12, get: (r) => r.reportingDepartment },
      { header: 'Source Dept (sent the fabric)', width: 13, get: (r) => r.sourceDepartment },
      { header: 'Store Issue Challans (same sheet)', width: 16, get: (r) => r.storeIssueChallans },
      { header: 'Production Sheet No', width: 15, get: (r) => r.programNumber },
      { header: 'Serial No', width: 9, get: (r) => r.serialNo },
      { header: 'Design No', width: 11, get: (r) => r.designNumber },
      { header: 'Challan No', width: 11, get: (r) => r.challanNumber },
      { header: 'Severity', width: 9, get: (r) => r.severity },
      { header: 'Reason', width: 20, kind: 'wrap', get: (r) => r.reason },
      { header: 'Reported By', width: 16, get: (r) => r.reportedBy },
      { header: 'Received By', width: 16, get: (r) => r.receivedBy },
      { header: 'Shelf', width: 14, get: (r) => r.shelfStatus },
      { header: 'Status', width: 11, get: (r) => r.status },
      { header: 'Resolution', width: 18, kind: 'wrap', get: (r) => r.resolution },
      { header: 'Resolved At', width: 16, kind: 'datetime', get: (r) => r.resolvedAt },
      { header: 'Rework References', width: 22, kind: 'wrap', get: (r) => r.reworkRefs },
      { header: 'Defect ID', width: 14, get: (r) => r.id },
      { header: 'Production Sheet ID', width: 14, get: (r) => r.programId },
      { header: 'Challan ID', width: 14, get: (r) => r.challanId },
    ],
    data.rows,
    'No defective fabric recorded for these filters.',
  );
  unitTotalLines(ws, next, 'Total defective', sumBy(data.rows, (x) => x.unit, (x) => x.quantity), 4, null, (u) => (u === 'MTR' ? 7 : u === 'PCS' ? 8 : 9));

  // Summary: one block per grouping.
  const summary = wb.addWorksheet('Defect Summary');
  [28, 9, 13, 13, 16].forEach((w, i) => (summary.getColumn(i + 1).width = w));
  summary.getCell(1, 1).value = `${COMPANY} | Defective Fabric Summary`;
  summary.getCell(1, 1).font = TITLE_FONT;
  summary.getCell(2, 1).value = filterLine(ctx.filters, false);
  summary.getCell(2, 1).font = NOTE_FONT;
  summary.getCell(3, 1).value = `Generated: ${factoryText(ctx.generatedAt)} (factory time, UTC+05:30). Each event is counted once.`;
  summary.getCell(3, 1).font = NOTE_FONT;
  let r = 5;
  const block = (title: string, rows: any[]) => {
    summary.getCell(r, 1).value = title;
    summary.getRow(r).font = { bold: true, color: { argb: 'FF1F3864' } };
    r += 1;
    ['Group', 'Events', 'Defective MTR', 'Defective PCS', 'Other Units'].forEach((h, i) => {
      const cell = summary.getCell(r, i + 1);
      cell.value = h;
      cell.font = { bold: true };
      cell.fill = HEADER_FILL;
    });
    r += 1;
    if (rows.length === 0) {
      summary.getCell(r, 1).value = 'None';
      r += 1;
    }
    for (const row of rows) {
      summary.getCell(r, 1).value = row.key;
      summary.getCell(r, 2).value = row.events;
      summary.getCell(r, 3).value = row.mtr;
      summary.getCell(r, 4).value = row.pcs;
      summary.getCell(r, 5).value = row.other;
      summary.getCell(r, 3).numFmt = FORMATS.qty!;
      summary.getCell(r, 4).numFmt = FORMATS.qty!;
      r += 1;
    }
    r += 1;
  };
  block('By reporting department', data.summary.byDepartment);
  block('By fabric', data.summary.byFabric);
  block('By colour', data.summary.byColour);
  block('By date (factory day)', data.summary.byDate);
  block('Most frequently defective fabrics (by number of events)', data.summary.mostFrequent);
}

function movementSheet(wb: ExcelJS.Workbook, data: any, ctx: any) {
  const { ws, next } = table(
    wb,
    'Movement History',
    'Fabric Movement & Transaction History',
    ctx,
    'Oldest first. Stock movements come from the Fabric Store stock ledger (signed: + into stock, - out of stock) with the stock before and after as recorded. Status-only events (holds, returns to Store, defects, rework) change no Store stock. Documents from before the ledger have no recorded before/after stock.',
    [
      { header: 'Date', width: 11, kind: 'date', get: (r) => r.at },
      { header: 'Time', width: 7, kind: 'time', get: (r) => r.at },
      { header: 'Transaction Type', width: 26, kind: 'wrap', get: (r) => r.type },
      { header: 'Changes Stock', width: 8, get: (r) => (r.stockMovement ? 'Yes' : 'No') },
      { header: 'Fabric', width: 20, get: (r) => r.fabricName },
      { header: 'Type', width: 8, get: (r) => r.fabricType },
      { header: 'Colour', width: 12, get: (r) => r.colour },
      { header: 'Width', width: 8, get: (r) => r.width },
      { header: 'MTR', width: 10, kind: 'qty', get: (r) => r.mtr },
      { header: 'PCS', width: 10, kind: 'qty', get: (r) => r.pcs },
      { header: 'Other Unit', width: 10, get: (r) => (r.other != null ? `${r.other} ${r.unit}` : '') },
      { header: 'Stock Before', width: 11, kind: 'qty', get: (r) => r.stockBefore },
      { header: 'Stock After', width: 11, kind: 'qty', get: (r) => r.stockAfter },
      { header: 'From', width: 13, get: (r) => r.fromDepartment },
      { header: 'To', width: 13, get: (r) => r.toDepartment },
      { header: 'Production Sheet No', width: 15, get: (r) => r.programNumber },
      { header: 'Design No', width: 11, get: (r) => r.designNumber },
      { header: 'Challan No', width: 11, get: (r) => r.challanNumber },
      { header: 'Reference', width: 22, get: (r) => r.reference },
      { header: 'Performed By', width: 16, get: (r) => r.performedBy },
      { header: 'Remarks', width: 26, kind: 'wrap', get: (r) => r.remarks },
      { header: 'Record Source', width: 18, get: (r) => r.source },
      { header: 'Transaction ID', width: 14, get: (r) => r.id },
      { header: 'Production Sheet ID', width: 14, get: (r) => r.programId },
      { header: 'Challan ID', width: 14, get: (r) => r.challanId },
    ],
    data.rows,
  );
  const col = (u: string) => (u === 'MTR' ? 9 : u === 'PCS' ? 10 : 11);
  const r = unitTotalLines(ws, next, 'Into stock', data.totals.in, 3, null, col);
  unitTotalLines(ws, r, 'Out of stock', data.totals.out, 3, null, col);
}

/** Adds the sheets of one Fabric Store report (or all of them) to a workbook. */
export function fillFabricStoreWorkbook(wb: ExcelJS.Workbook, payload: any) {
  const ctx = { filters: payload.filters || {}, generatedAt: payload.generatedAt };
  if (payload.stock) stockSummarySheet(wb, payload.stock, ctx);
  if (payload.current) currentStockSheets(wb, payload.current, ctx);
  if (payload.inward) inwardSheet(wb, payload.inward, ctx);
  if (payload.issue) issueSheets(wb, payload.issue, ctx);
  if (payload.sheet) sheetWiseSheets(wb, payload.sheet, ctx);
  if (payload.challan) challanSheets(wb, payload.challan, ctx);
  if (payload.defective) defectiveSheets(wb, payload.defective, ctx);
  if (payload.movement) movementSheet(wb, payload.movement, ctx);
  wb.creator = COMPANY;
  wb.created = new Date();
  return wb;
}

/** Builds the workbook and returns its bytes (works in the browser and on the server). */
export async function fabricStoreWorkbookBytes(payload: any): Promise<ArrayBuffer> {
  const wb = fillFabricStoreWorkbook(new ExcelJS.Workbook(), payload);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}


/**
 * Builds the workbook for report data from /api/admin/reports/data or the server loader, after checking that the
 * data is complete. Returns the bytes and the row counts. Incomplete data is refused, so no partial file is saved.
 */
export async function buildFabricStoreWorkbook(data: any): Promise<{ bytes: Uint8Array; counts: Record<string, number> }> {
  if (!data || !(data.kind in FABRIC_STORE_SECTIONS)) throw new Error(`Unknown Fabric Store report: ${String(data?.kind)}`);
  if (!isCompleteFabricStoreData(data)) throw new Error('The report data was incomplete, so no file was created.');
  const bytes = new Uint8Array(await fabricStoreWorkbookBytes(data));
  return { bytes, counts: payloadCounts(data) };
}
