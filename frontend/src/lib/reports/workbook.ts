import * as ExcelJS from 'exceljs';
import { DEPARTMENT_ACCESS, type DepartmentKey } from '@/lib/auth/department-map';
import { DATE_FIELDS, FACTORY_OFFSET_MINUTES } from '@/lib/reports/report-dates.mjs';
import { MATERIAL_TYPE, materialLabel, materialTypeOf } from '@/lib/material-type.mjs';
import {
  CHALLAN_FIELDS,
  CHALLAN_ITEM_FIELDS,
  DEFECT_FIELDS,
  DYEING_ORDER_FIELDS,
  SHRINKAGE_FIELDS,
  WORK_ITEM_FIELDS,
  PROGRAM_BOM_FIELDS,
  PROGRAM_COLOUR_FIELDS,
  PROGRAM_FABRIC_FIELDS,
  PROGRAM_FIELDS,
  PROGRAM_ROUTE_STEP_FIELDS,
  PROGRAM_SIZE_FIELDS,
  PROGRAM_SPEC_FIELDS,
  QC_INSPECTION_FIELDS,
  QC_PARAMETER_FIELDS,
} from '@/lib/reports/report-fields.mjs';
import { sheetParts, codesFor, type ChallanRecord, type ReportScope, type SheetRecord } from '@/lib/reports/report-scope';

/**
 * Builds the Production & Challan Excel workbooks with ExcelJS. Source values are written exactly as stored:
 * no rounding, no unit conversion, no merging of components, colours, fabrics, sizes or units. The columns come
 * from report-fields.mjs, which the test checks against schema.prisma.
 */

const COMPANY = 'Shubham Fabrics India Pvt. Ltd.';
const DAY_MS = 24 * 60 * 60 * 1000;
const HEADER_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFDCE6F2' } };
const GROUP_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFF2F2F2' } };
const TITLE_FONT ={ bold: true, size: 13, color: { argb: 'FF1F3864' } };

type Kind = 'text' | 'wrap' | 'date' | 'qty' | 'int' | 'bool' | 'quantity';
interface Column {
  header: string;
  width: number;
  kind?: Kind;
  /** Picks the kind per row (PCS lines show whole pieces, MTR lines show metres). */
  kindFor?: (row: unknown[]) => Kind;
}
interface FieldSpec {
  field: string;
  header: string;
  kind: string;
}
interface Derived {
  header: string;
  width?: number;
  kind?: Kind;
  get: (row: any, ctx: any) => unknown;
}
interface Entry {
  row: any;
  ctx?: any;
}

/** A date as an Excel serial in factory time, shown as dd-mm-yyyy. Null stays blank. */
const dateValue = (date: Date | string | null | undefined): number | null =>
  date ? (new Date(date).getTime() + FACTORY_OFFSET_MINUTES * 60000) / DAY_MS + 25569 : null;

// Quantities keep their stored precision: metres show up to three decimals (trailing zeros dropped after two),
// piece counts show as stored, so a decimal piece count is never rounded away.
const NUM_FORMAT: Record<Kind, string | undefined> = {
  text: undefined,
  wrap: undefined,
  date: 'dd-mm-yyyy',
  qty: '#,##0.00#',
  int: undefined,
  bool: undefined,
  quantity: undefined,
};

const DEFAULT_WIDTH: Record<string, number> = { text: 16, wrap: 30, date: 13, qty: 12, int: 10, bool: 9, quantity: 12 };

function scopeLine(scope: ReportScope, departmentLabel: string, dateField: string): string {
  if (scope.label) return scope.label;
  if (!scope.range.from) return `Single record export (every field of this record)   |   Departments: ${departmentLabel}`;
  const fmt = (d: string) => d.split('-').reverse().join('-');
  const challan = scope.challanNumber ? `   |   Challan: ${scope.challanNumber}` : '';
  return `Date field: ${dateField}   |   Range: ${fmt(scope.range.from)} to ${fmt(scope.range.to)} (both included)   |   Departments: ${departmentLabel}${challan}`;
}

/** Adds one worksheet: a title, a bold header row, filters, a frozen header and the rows. */
function addSheet(
  wb: ExcelJS.Workbook,
  name: string,
  title: string,
  subtitle: string,
  columns: Column[],
  rows: unknown[][],
  emptyMessage = 'No records in this date range.',
  /** Rows to shade, so that one Production Sheet's challans stand apart from the next sheet's. */
  shaded?: boolean[],
) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.columns = columns.map((c) => ({ width: c.width }));

  const titleRow = ws.getRow(1);
  titleRow.getCell(1).value = `${COMPANY} | ${title}`;
  titleRow.getCell(1).font = TITLE_FONT;
  const subRow = ws.getRow(2);
  subRow.getCell(1).value = subtitle;
  subRow.getCell(1).font = { italic: true, size: 9, color: { argb: 'FF404040' } };

  const header = ws.getRow(3);
  columns.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: 'middle', wrapText: true };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FF8EA9DB' } } };
  });
  header.height = 30;

  const body = rows.length > 0 ? rows : [[emptyMessage]];
  body.forEach((values, index) => {
    const row = ws.addRow(values);
    const shade = rows.length > 0 && shaded?.[index] === true;
    columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      const kind = c.kindFor ? c.kindFor(values) : c.kind;
      const fmt = NUM_FORMAT[kind || 'text'];
      if (fmt) cell.numFmt = fmt;
      cell.alignment = { vertical: 'top', wrapText: c.kind === 'wrap' };
      if (shade) cell.fill = GROUP_FILL;
    });
  });
  if (rows.length === 0) {
    ws.mergeCells(4, 1, 4, columns.length);
  }
  const lastRow = Math.max(3, 3 + body.length);
  if (columns.length > 0) {
    ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: lastRow, column: columns.length } };
  }
  return ws;
}

/** One cell value for a column kind. Missing values stay blank (never invented); identifiers stay as stored. */
function cellValue(kind: string, value: unknown): unknown {
  if (value === undefined || value === null || value === '') return null;
  if (kind === 'date') return dateValue(value as Date | string);
  if (kind === 'bool') return value ? 'Yes' : 'No';
  if (kind === 'qty' || kind === 'int' || kind === 'quantity') {
    const n = Number(value);
    return Number.isFinite(n) ? n : value;
  }
  return value;
}

/**
 * A sheet built from schema fields plus derived columns (names, numbers). One output row per entry, so nothing is
 * merged or dropped: a challan's items each get their own row with the parent challan number.
 */
function specSheet(
  wb: ExcelJS.Workbook,
  name: string,
  title: string,
  subtitle: string,
  fields: readonly FieldSpec[],
  derived: Derived[],
  entries: Entry[],
  emptyMessage?: string,
  options: {
    /** Derived columns placed before the schema fields (e.g. Production Sheet No and Design No). */
    leading?: Derived[];
    /** Rows of the same group are shaded alike, alternating from one group to the next. */
    groupOf?: (entry: Entry) => string;
  } = {},
) {
  const leading = options.leading ?? [];
  const fieldIndex = fields.findIndex((f) => f.field === 'uom');
  const uomIndex = fieldIndex >= 0 ? leading.length + fieldIndex : -1;
  const columns: Column[] = [
    ...leading.map((d) => ({ header: d.header, width: d.width ?? DEFAULT_WIDTH[d.kind ?? 'text'], kind: d.kind ?? 'text' })),
    ...fields.map((f) => ({
      header: f.header,
      width: DEFAULT_WIDTH[f.kind] ?? 16,
      kind: f.kind as Kind,
      ...(f.kind === 'quantity' ? { kindFor: (values: unknown[]) => (uomIndex >= 0 && values[uomIndex] === 'PCS' ? 'int' : 'qty') } : {}),
    })),
    ...derived.map((d) => ({ header: d.header, width: d.width ?? DEFAULT_WIDTH[d.kind ?? 'text'], kind: d.kind ?? 'text' })),
  ];
  const rows = entries.map(({ row, ctx }) => [
    ...leading.map((d) => cellValue(d.kind ?? 'text', d.get(row, ctx))),
    ...fields.map((f) => cellValue(f.kind, row[f.field])),
    ...derived.map((d) => cellValue(d.kind ?? 'text', d.get(row, ctx))),
  ]);
  let shaded: boolean[] | undefined;
  if (options.groupOf) {
    let previous: string | null = null;
    let shade = true;
    shaded = entries.map((entry) => {
      const group = options.groupOf!(entry);
      if (group !== previous) shade = !shade;
      previous = group;
      return shade;
    });
  }
  return addSheet(wb, name, title, subtitle, columns, rows, emptyMessage, shaded);
}

const personName = (p: { fullName?: string | null; username?: string | null } | null | undefined) =>
  p ? p.fullName || p.username || null : null;

const yes = (value: boolean) => (value ? 'Yes' : 'No');
const DEPARTMENT_KEYS_COUNT = Object.keys(DEPARTMENT_ACCESS).length;

// ---- Production Sheet sheets ------------------------------------------------------------------------------

const SUMMARY_COMPONENTS = ['TOP', 'BOTTOM', 'DUPATTA'] as const;

/** The client code is kept in the sheet's component data, not in a column. */
function clientCodeOf(metadataJson: string | null | undefined): string | null {
  if (!metadataJson) return null;
  try {
    return JSON.parse(metadataJson).clientCode || null;
  } catch {
    return null;
  }
}

/**
 * The Production History list as one readable row per Production Sheet: the details shown on the History screen.
 * Every stored field follows in "Production Sheet Summary"; each component follows in "Production Sheet Details".
 */
export function productionHistorySheet(wb: ExcelJS.Workbook, sheets: SheetRecord[], subtitle: string) {
  const columns: Column[] = [
    { header: 'Serial No', width: 12 },
    { header: 'Production Sheet No', width: 18 },
    { header: 'Status', width: 15 },
    { header: 'Dyeing', width: 18 },
    { header: 'Priority', width: 10 },
    { header: 'Client / Buyer', width: 22 },
    { header: 'Client Code', width: 12 },
    { header: 'Order No', width: 14 },
    { header: 'Design No', width: 14 },
    { header: 'Wilcom Design No', width: 18 },
    { header: 'Style', width: 16 },
    { header: 'Pattern', width: 14 },
    { header: 'Fabric', width: 26, kind: 'wrap' },
    { header: 'Colour', width: 30, kind: 'wrap' },
    { header: 'Quantity', width: 11, kind: 'qty' },
    { header: 'Unit', width: 8 },
    { header: 'Sheet Date', width: 13, kind: 'date' },
    { header: 'Delivery Date', width: 13, kind: 'date' },
    { header: 'Components', width: 20 },
    { header: 'Challans', width: 10, kind: 'int' },
    { header: 'Departments Holding Work', width: 28, kind: 'wrap' },
    { header: 'Created By', width: 20 },
    { header: 'Remarks', width: 30, kind: 'wrap' },
  ];
  const rows = sheets.map((s) => [
    s.programSerialNo,
    s.programNumber,
    s.status,
    s.fabricDyeingRequired ? 'Dyeing Required' : 'Direct Embroidery',
    s.priority || s.clientPriority,
    s.clientName || s.buyerName,
    clientCodeOf(s.metadataJson),
    s.orderNumber,
    s.designNumber || s.designName,
    s.wilcomDesignNumber,
    s.mainStyle || s.styleCode,
    s.pattern,
    s.fabricName,
    s.fabricColor,
    s.colorQuantity ?? s.targetQuantity,
    s.quantityMeasurement || 'PCS',
    dateValue(s.programDate),
    dateValue(s.deliveryDate),
    sheetParts(s.metadataJson).map((p) => p.category).join(', ') || null,
    s._count.challans,
    [...new Set(s.departmentWorkItems.map((w) => w.departmentCode))].join(', ') || null,
    personName(s.createdBy),
    s.remarks,
  ]);
  return addSheet(wb, 'Production History', 'Production History (one row per Production Sheet)', subtitle, columns, rows, 'No Production Sheets match the filters.');
}

/** Every Production Sheet field, one row per sheet. Photo references are shown as Yes/No; the image data is not written. */
export function productionSummarySheet(wb: ExcelJS.Workbook, sheets: SheetRecord[], scope: ReportScope, deptLabel: string) {
  const derived: Derived[] = [
    { header: 'Customer Name', width: 22, get: (s) => s.customer?.name ?? null },
    { header: 'Design Code', width: 14, get: (s) => s.design?.code ?? null },
    { header: 'Created By', width: 20, get: (s) => personName(s.createdBy) },
    { header: 'Approved By', width: 20, get: (s) => personName(s.approvedBy) },
    { header: 'Base Design Photo', width: 12, get: (s) => (s.baseDesignPhoto ? 'Attached' : 'None') },
    { header: 'Wilcom Design Photo', width: 12, get: (s) => (s.wilcomDesignPhoto ? 'Attached' : 'None') },
    { header: 'Challans (all statuses)', width: 12, kind: 'int', get: (s) => s._count.challans },
    { header: 'Components', width: 22, get: (s) => sheetParts(s.metadataJson).map((p) => p.category).join(', ') },
    ...SUMMARY_COMPONENTS.flatMap((cat) => [
      { header: `${cat} Pcs (grid)`, width: 13, kind: 'int' as const, get: (s: SheetRecord) => sheetParts(s.metadataJson).find((p) => p.category === cat)?.gridPcs ?? null },
      { header: `${cat} Avg MTR`, width: 13, kind: 'qty' as const, get: (s: SheetRecord) => sheetParts(s.metadataJson).find((p) => p.category === cat)?.mtrAverageTotal ?? null },
    ]),
    {
      header: 'Departments Holding Work',
      width: 30,
      get: (s: SheetRecord) => [...new Set(s.departmentWorkItems.map((w) => w.departmentCode))].join(', ') || null,
    },
  ];
  return specSheet(
    wb,
    'Production Sheet Summary',
    'Production Sheet Summary (all fields)',
    scopeLine(scope, deptLabel, DATE_FIELDS.productionSheets),
    PROGRAM_FIELDS,
    derived,
    sheets.map((row) => ({ row })),
  );
}

export function productionDetailSheet(wb: ExcelJS.Workbook, sheets: SheetRecord[], challans: ChallanRecord[], scope: ReportScope, deptLabel: string) {
  const workByProgram = new Map<string, string[]>();
  for (const s of sheets) {
    workByProgram.set(s.id, [...new Set(s.departmentWorkItems.map((w) => w.departmentCode))]);
  }
  const columns: Column[] = [
    { header: 'Production Sheet No', width: 18 },
    { header: 'Serial No', width: 12 },
    { header: 'Design No', width: 14 },
    { header: 'Creation Date', width: 13, kind: 'date' },
    { header: 'Delivery Date', width: 13, kind: 'date' },
    { header: 'Status', width: 14 },
    { header: 'Priority', width: 10 },
    { header: 'Buyer / Client', width: 22 },
    { header: 'Order No', width: 14 },
    { header: 'Component', width: 11 },
    { header: 'Enabled', width: 9 },
    { header: 'Forwarded', width: 10 },
    { header: 'Style Name', width: 18 },
    { header: 'Pattern', width: 14 },
    { header: 'Fabric', width: 22, kind: 'wrap' },
    { header: 'Fabric Width', width: 12 },
    { header: 'Sub-style Averages (as entered)', width: 40, kind: 'wrap' },
    { header: 'Average Total MTR', width: 14, kind: 'qty' },
    { header: 'Grid Pcs', width: 11, kind: 'int' },
    { header: 'Grid MTR', width: 12, kind: 'qty' },
    { header: 'Colour / Size Grid', width: 50, kind: 'wrap' },
    { header: 'Note', width: 30, kind: 'wrap' },
    { header: 'Note Qty MTR', width: 12 },
    { header: 'Note Qty PCS', width: 12 },
    { header: 'Remarks', width: 30, kind: 'wrap' },
    { header: 'Challans Issued', width: 12, kind: 'int' },
    { header: 'Departments Holding Work', width: 30, kind: 'wrap' },
    { header: 'Created By', width: 20 },
  ];
  const rows: unknown[][] = [];
  for (const s of sheets) {
    for (const p of sheetParts(s.metadataJson)) {
      rows.push([
        s.programNumber,
        s.programSerialNo,
        s.designNumber,
        dateValue(s.programDate),
        dateValue(s.deliveryDate),
        s.status,
        s.priority,
        s.clientName || s.buyerName,
        s.orderNumber,
        p.category,
        yes(p.enabled),
        yes(p.forwarded),
        p.styleName,
        p.pattern,
        p.fabricName,
        p.fabricWidth,
        p.subStyles.map((x) => `${x.name} ${x.average || '-'} ${x.unit}`).join('; '),
        p.mtrAverageTotal,
        p.gridPcs,
        p.gridMtr,
        p.gridRows.map((g) => [g.colour, g.subStyle, g.size && `size ${g.size}`, g.pcs && `${g.pcs} pcs`, g.mtr && `${g.mtr} MTR`].filter(Boolean).join(' | ')).join('\n'),
        p.note,
        p.noteQtyMtr,
        p.noteQtyPcs,
        p.remarks || s.remarks || s.comments,
        s._count.challans,
        (workByProgram.get(s.id) || []).join(', '),
        personName(s.createdBy),
      ]);
    }
  }
  return addSheet(
    wb,
    'Production Sheet Details',
    'Production Sheet Details (one row per component)',
    scopeLine(scope, deptLabel, DATE_FIELDS.productionSheets),
    columns,
    rows,
  );
}

/** Child records of each Production Sheet: fabrics, colours, sizes, measurements, BOM and route steps. */
export function productionChildSheets(wb: ExcelJS.Workbook, sheets: SheetRecord[], scope: ReportScope, deptLabel: string) {
  const sheetRef: Derived[] = [
    { header: 'Production Sheet No', width: 18, get: (_r, c) => c.sheet.programNumber },
    { header: 'Serial No', width: 12, get: (_r, c) => c.sheet.programSerialNo },
    { header: 'Design No', width: 14, get: (_r, c) => c.sheet.designNumber },
  ];
  const subtitle = scopeLine(scope, deptLabel, DATE_FIELDS.productionSheets);
  const entriesOf = (pick: (s: SheetRecord) => Array<Record<string, any>>) => sheets.flatMap((sheet) => pick(sheet).map((row) => ({ row, ctx: { sheet } })));

  specSheet(wb, 'PS Fabrics', 'Production Sheet Fabrics', subtitle, PROGRAM_FABRIC_FIELDS, sheetRef, entriesOf((s) => s.fabrics));
  specSheet(wb, 'PS Colours', 'Production Sheet Colours', subtitle, PROGRAM_COLOUR_FIELDS, sheetRef, entriesOf((s) => s.colours));
  specSheet(wb, 'PS Sizes', 'Production Sheet Sizes', subtitle, PROGRAM_SIZE_FIELDS, sheetRef, entriesOf((s) => s.sizes));
  specSheet(wb, 'PS Measurements', 'Production Sheet Measurements', subtitle, PROGRAM_SPEC_FIELDS, sheetRef, entriesOf((s) => s.specifications));
  specSheet(wb, 'PS BOM', 'Production Sheet Bill of Materials', subtitle, PROGRAM_BOM_FIELDS, sheetRef, entriesOf((s) => s.bomItems));
  specSheet(
    wb,
    'PS Route Steps',
    'Production Sheet Route Steps',
    subtitle,
    PROGRAM_ROUTE_STEP_FIELDS,
    [...sheetRef, { header: 'Route Name', width: 22, get: (_r, c) => c.route.routeName }],
    sheets.flatMap((sheet) => sheet.routes.flatMap((route) => route.steps.map((row) => ({ row, ctx: { sheet, route } })))),
  );
}

// ---- Challan sheets ---------------------------------------------------------------------------------------

const challanQty = (challan: ChallanRecord, unit: 'MTR' | 'PCS') =>
  challan.items.filter((i) => i.uom === unit).reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);

const natural = (a: string | null | undefined, b: string | null | undefined) =>
  String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });

/**
 * Challans grouped by Production Sheet: every challan of one sheet together, in the order they were made, then the
 * next sheet's challans. Sheets follow their sheet number (1, 2, 10, not 1, 10, 2).
 */
export function challansBySheet(challans: ChallanRecord[]): ChallanRecord[] {
  return [...challans].sort(
    (a, b) =>
      natural(a.program?.programNumber, b.program?.programNumber) ||
      natural(a.programId, b.programId) ||
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
      natural(a.challanNumber, b.challanNumber),
  );
}

const sheetGroup = (challan: ChallanRecord) => challan.programId ?? challan.program?.programNumber ?? '';

/** The first columns of the challan sheets, so the Production Sheet and its design are read before the challan. */
const sheetLead = (pick: (row: any, ctx: any) => ChallanRecord): Derived[] => [
  { header: 'Production Sheet No', width: 18, get: (r, c) => pick(r, c).program?.programNumber ?? null },
  { header: 'Design No', width: 16, get: (r, c) => pick(r, c).program?.designNumber ?? null },
];

/** Stitched Clothes challans only: PCS by garment type, e.g. "TOP 25 · BOTTOM 20 · DUPATTA 18 · OTHERS 5". Cutting pieces get none. */
const garmentPcsText = (challan: ChallanRecord): string | null => {
  if (materialTypeOf(challan.challanType) !== MATERIAL_TYPE.STITCHED_CLOTHES) return null;
  const sums = new Map<string, number>([['TOP', 0], ['BOTTOM', 0], ['DUPATTA', 0], ['OTHERS', 0]]);
  for (const i of challan.items) {
    if (i.uom !== 'PCS') continue; // a historical metre line is never added to pieces
    const c = String(i.garmentCategory || '').trim().toUpperCase();
    const key = sums.has(c) ? c : 'OTHERS';
    sums.set(key, (sums.get(key) || 0) + (Number(i.quantity) || 0));
  }
  return Array.from(sums, ([k, v]) => `${k} ${v}`).join(' · ');
};

/** Every challan header field, one row per challan, plus the readable names and totals. */
export function challanSummarySheet(wb: ExcelJS.Workbook, name: string, title: string, challans: ChallanRecord[], scope: ReportScope, deptLabel: string) {
  const known = new Set(['MTR', 'PCS']);
  const ordered = challansBySheet(challans);
  const derived: Derived[] = [
    { header: 'Parent Challan No', width: 16, get: (c) => c.parentChallan?.challanNumber ?? null },
    { header: 'Serial No', width: 12, get: (c) => c.program.programSerialNo },
    { header: 'Delivery Date (Sheet)', width: 14, kind: 'date', get: (c) => c.program.deliveryDate },
    { header: 'Created By', width: 20, get: (c) => personName(c.createdBy) },
    { header: 'Issued By', width: 20, get: (c) => personName(c.issuedBy) },
    { header: 'Received By', width: 20, get: (c) => personName(c.receivedBy) },
    { header: 'Approved By', width: 20, get: (c) => personName(c.approvedBy) },
    { header: 'Material', width: 16, get: (c) => materialLabel(materialTypeOf(c.challanType)) || null },
    { header: 'Item Lines', width: 10, kind: 'int', get: (c) => c.items.length },
    { header: 'Garments (PCS, by type)', width: 36, get: (c) => garmentPcsText(c) },
    { header: 'Total MTR', width: 13, kind: 'qty', get: (c) => challanQty(c, 'MTR') },
    { header: 'Total PCS', width: 13, kind: 'int', get: (c) => challanQty(c, 'PCS') },
    { header: 'Other Units', width: 16, get: (c: ChallanRecord) => [...new Set(c.items.map((i) => i.uom).filter((u: string) => !known.has(u)))].join(', ') || null },
    { header: 'QC Inspections', width: 12, kind: 'int', get: (c) => c.inspections.length },
    { header: 'Defect Records', width: 12, kind: 'int', get: (c) => c.defects.length },
  ];
  return specSheet(
    wb,
    name,
    title,
    scopeLine(scope, deptLabel, DATE_FIELDS.challans),
    CHALLAN_FIELDS,
    derived,
    ordered.map((row) => ({ row })),
    undefined,
    { leading: sheetLead((c) => c), groupOf: ({ row }) => sheetGroup(row) },
  );
}

/** Every challan item field, one row per item. The parent challan number and the challan's header facts sit beside it. */
export function challanItemSheet(wb: ExcelJS.Workbook, challans: ChallanRecord[], scope: ReportScope, deptLabel: string) {
  const leading: Derived[] = [
    ...sheetLead((_i, c) => c.challan),
    { header: 'Challan No', width: 16, get: (_i, c) => c.challan.challanNumber },
    { header: 'Line No', width: 8, kind: 'int', get: (_i, c) => c.index + 1 },
  ];
  const derived: Derived[] = [
    { header: 'From Department', width: 16, get: (_i, c) => c.challan.fromDepartment },
    { header: 'To Department', width: 16, get: (_i, c) => c.challan.toDepartment },
    { header: 'Challan Status', width: 13, get: (_i, c) => c.challan.status },
    { header: 'Challan Date (Created At)', width: 13, kind: 'date', get: (_i, c) => c.challan.createdAt },
    { header: 'Production Sheet No (line)', width: 18, get: (i, c) => i.program?.programNumber ?? c.challan.program.programNumber },
    { header: 'Serial No', width: 12, get: (_i, c) => c.challan.program.programSerialNo },
    { header: 'Delivery Date (Sheet)', width: 14, kind: 'date', get: (_i, c) => c.challan.program.deliveryDate },
  ];
  const entries: Entry[] = challansBySheet(challans).flatMap((challan) => challan.items.map((row, index) => ({ row, ctx: { challan, index } })));
  return specSheet(
    wb,
    'Challan Item Details',
    'Challan Item Details (one row per item, quantities as recorded)',
    scopeLine(scope, deptLabel, DATE_FIELDS.challans),
    CHALLAN_ITEM_FIELDS,
    derived,
    entries,
    undefined,
    { leading, groupOf: ({ ctx }) => sheetGroup(ctx.challan) },
  );
}

/** Department-specific records stored against the challans: QC inspections, their parameters and defects. */
export function challanDepartmentSheets(
  wb: ExcelJS.Workbook,
  challans: ChallanRecord[],
  scope: ReportScope,
  deptLabel: string,
  options: { skipEmpty?: boolean } = {},
) {
  challans = challansBySheet(challans);
  const subtitle = scopeLine(scope, deptLabel, DATE_FIELDS.challans);
  // Single-record exports leave out sheets with no records, so no empty sheets are created.
  const skip = (count: number) => options.skipEmpty === true && count === 0;
  const count = (pick: (c: ChallanRecord) => unknown[]) => challans.reduce((n, c) => n + pick(c).length, 0);
  const challanRef: Derived[] = [
    { header: 'Challan No', width: 16, get: (_r, c) => c.challan.challanNumber },
    { header: 'Production Sheet No', width: 18, get: (_r, c) => c.challan.program.programNumber },
    { header: 'Design No', width: 16, get: (_r, c) => c.challan.program.designNumber },
  ];
  const inspections = challans.flatMap((challan) =>
    challan.inspections.map((row) => ({ row, ctx: { challan } })),
  );
  if (!skip(count((c) => c.inspections))) specSheet(
    wb,
    'QC Inspections',
    'QC Inspections (per challan)',
    subtitle,
    QC_INSPECTION_FIELDS,
    [...challanRef, { header: 'Inspector', width: 20, get: (r) => personName(r.inspector) }],
    inspections,
    'No QC inspections for these challans.',
  );
  if (!skip(count((c) => c.inspections.flatMap((i: any) => i.parameters)))) specSheet(
    wb,
    'QC Parameters',
    'QC Parameters (one row per measured parameter)',
    subtitle,
    QC_PARAMETER_FIELDS,
    [
      ...challanRef,
      { header: 'Department', width: 14, get: (_r, c) => c.inspection.departmentCode },
      { header: 'Inspector', width: 20, get: (_r, c) => personName(c.inspection.inspector) },
    ],
    challans.flatMap((challan) =>
      challan.inspections.flatMap((inspection) =>
        inspection.parameters.map((row) => ({ row, ctx: { challan, inspection } })),
      ),
    ),
    'No QC parameters for these challans.',
  );
  const dyeingEntries = new Map<string, Entry>();
  for (const challan of challans) {
    for (const row of challan.dyeingInboundOrders) dyeingEntries.set(`${row.id}|in|${challan.id}`, { row, ctx: { challan, role: 'Inbound challan' } });
    for (const row of challan.dyeingQc1Orders) dyeingEntries.set(`${row.id}|qc1|${challan.id}`, { row, ctx: { challan, role: 'QC1 challan' } });
  }
  if (!skip(dyeingEntries.size)) specSheet(
    wb,
    'Dyeing Orders',
    'Dyeing Orders linked to these challans',
    subtitle,
    DYEING_ORDER_FIELDS,
    [
      { header: 'Challan No', width: 16, get: (_r, c) => c.challan.challanNumber },
      { header: 'Challan Role', width: 14, get: (_r, c) => c.role },
      { header: 'Design No', width: 16, get: (_r, c) => c.challan.program.designNumber },
    ],
    [...dyeingEntries.values()],
    'No dyeing orders linked to these challans.',
  );
  if (!skip(count((c) => c.workItemsInbound))) specSheet(
    wb,
    'Department Work Items',
    'Department work items received on these challans',
    subtitle,
    WORK_ITEM_FIELDS,
    challanRef,
    challans.flatMap((challan) => challan.workItemsInbound.map((row) => ({ row, ctx: { challan } }))),
    'No department work items linked to these challans.',
  );
  if (!skip(count((c) => c.shrinkageRecords))) specSheet(
    wb,
    'Shrinkage',
    'Shrinkage records for these challans',
    subtitle,
    SHRINKAGE_FIELDS,
    challanRef,
    challans.flatMap((challan) => challan.shrinkageRecords.map((row) => ({ row, ctx: { challan } }))),
    'No shrinkage records for these challans.',
  );

  if (!skip(count((c) => c.defects))) specSheet(
    wb,
    'Defects',
    'Defect Records linked to these challans',
    subtitle,
    DEFECT_FIELDS,
    [
      { header: 'Challan No', width: 16, get: (_r, c) => c.challan.challanNumber },
      { header: 'Design No', width: 16, get: (_r, c) => c.challan.program.designNumber },
      { header: 'Detected By', width: 20, get: (r) => personName(r.detectedBy) },
    ],
    challans.flatMap((challan) => challan.defects.map((row) => ({ row, ctx: { challan } }))),
    'No defect records linked to these challans.',
  );
}

// ---- Department summary (complete report) ----------------------------------------------------------------

export function departmentSummarySheet(
  wb: ExcelJS.Workbook,
  keys: DepartmentKey[],
  sheets: SheetRecord[],
  challans: ChallanRecord[],
  scope: ReportScope,
) {
  const columns: Column[] = [
    { header: 'Department', width: 26 },
    { header: 'Code(s)', width: 26 },
    { header: 'Production Sheets', width: 14, kind: 'int' },
    { header: 'Incoming Challans', width: 14, kind: 'int' },
    { header: 'Outgoing Challans', width: 14, kind: 'int' },
    { header: 'Incoming Item Lines', width: 14, kind: 'int' },
    { header: 'Outgoing Item Lines', width: 14, kind: 'int' },
  ];
  const rows = keys.map((key) => {
    const codes = new Set(codesFor([key]));
    const sheetCount = sheets.filter(
      (s) =>
        codes.has(s.createdBy?.departmentCode ?? '') ||
        s.departmentWorkItems.some((w) => codes.has(w.departmentCode)) ||
        challans.some((c) => c.programId === s.id && (codes.has(c.fromDepartment) || codes.has(c.toDepartment))),
    ).length;
    const incoming = challans.filter((c) => codes.has(c.toDepartment));
    const outgoing = challans.filter((c) => codes.has(c.fromDepartment));
    return [
      key,
      [...codes].join(', '),
      sheetCount,
      incoming.length,
      outgoing.length,
      incoming.reduce((n, c) => n + c.items.length, 0),
      outgoing.reduce((n, c) => n + c.items.length, 0),
    ];
  });
  return addSheet(wb, 'Department Summary', 'Department Summary', scopeLine(scope, departmentLabel(keys), `${DATE_FIELDS.productionSheets}; ${DATE_FIELDS.challans}`), columns, rows);
}

// ---- Workbooks --------------------------------------------------------------------------------------------

export async function toBuffer(wb: ExcelJS.Workbook): Promise<Buffer> {
  wb.creator = COMPANY;
  wb.created = new Date();
  const data = await wb.xlsx.writeBuffer();
  return Buffer.from(data as ArrayBuffer);
}

export function departmentLabel(keys: DepartmentKey[] | null): string {
  if (!keys || keys.length === DEPARTMENT_KEYS_COUNT) return 'All departments';
  return keys.join(', ');
}
