import * as ExcelJS from 'exceljs';
import { FACTORY_OFFSET_MINUTES } from '@/lib/reports/report-dates.mjs';
import {
  calculateProductionMeasurementTotal,
  extractSubStylesAndGrid,
  formatSizeExpressionTotal,
  getSubStyleUnits,
  productionSheetCategories,
  sumSubStyleRowQuantities,
  type ProductionGridItem,
} from '@/lib/production-sheet/model';

/**
 * The Production Sheet Excel template. One worksheet per garment component (TOP, BOTTOM, DUPATTA ...), laid out
 * like the printed Production Sheet: header block, AVERAGE table, PRODUCTION BREAKDOWN grid, totals, NOTE and REMARKS,
 * and COLOR SWATCHES. Values come from the same functions the print view uses (lib/production-sheet/model.ts), so the
 * two always agree. Blank database values stay blank cells.
 *
 * Cells are plain and unprotected, so the workbook can be edited in Excel and Google Sheets.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const TITLE_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF1F3864' } };
const LABEL_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFF2F2F2' } };
const HEAD_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFDCE6F2' } };
const THIN = { style: 'thin' as const, color: { argb: 'FF000000' } };
const BOX = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const QTY_FMT = '#,##0.00#';
const PCS_FMT = 'General';
const DATE_FMT = 'dd/mm/yyyy';
const MIN_GRID_ROWS = 14;

/** Excel serial date in factory time (same rule as the reports). */
const excelDate = (value: unknown): number | null => {
  if (!value) return null;
  const date = new Date(value as string | Date);
  if (Number.isNaN(date.getTime())) return null;
  return (date.getTime() + FACTORY_OFFSET_MINUTES * 60000) / DAY_MS + 25569;
};

const blankIfEmpty = (value: unknown): string | number | null => {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') return value.trim() === '' ? null : value;
  return value as number;
};

const toNumber = (value: unknown): number | null => {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** The worksheet name for a component: TOP, BOTTOM, DUPATTA, or the component's own key. */
export function componentSheetName(category: string): string {
  return String(category || 'SHEET').replace(/[\\/?*[\]:]/g, '_').slice(0, 31);
}

/** The lines shown in the SIZE DETAILS cell, as the printed sheet builds them. */
export function sizeDetailLines(row: ProductionGridItem): string[] {
  const subStyles = Array.isArray(row.subStyles) && row.subStyles.length > 0
    ? row.subStyles
    : row.subStyle
      ? String(row.subStyle).split(',').map((s) => s.trim()).filter(Boolean)
      : [];
  if (subStyles.length > 1 && row.sizes) {
    const lines = subStyles.map((s) => (row.sizes?.[s] ? `${s}: ${row.sizes[s]}` : '')).filter(Boolean);
    if (lines.length > 0) return lines;
    return row.size ? [String(row.size)] : [];
  }
  const single = row.size || (subStyles[0] ? row.sizes?.[subStyles[0]] : '') || row.sizes?.SIZE || '';
  return single ? [String(single)] : [];
}

/** Adds one component's sheet, in the printed Production Sheet layout. */
export function addComponentSheet(wb: ExcelJS.Workbook, program: any, category: string): ExcelJS.Worksheet {
  const d = extractSubStylesAndGrid(program, category);
  const grid = (d.productionGrid || []) as ProductionGridItem[];
  const subStyles = d.subStylesWithAverages || [];
  const units = getSubStyleUnits(subStyles);
  const averageColumns = subStyles.length + (units.hasMtr ? 1 : 0) + (units.hasPcs ? 1 : 0);
  const columnCount = Math.max(6, averageColumns);

  const ws = wb.addWorksheet(componentSheetName(category), { views: [{ showGridLines: false }] });
  const widths = [18, 14, 12, 26, 36, 24];
  for (let c = 1; c <= columnCount; c++) ws.getColumn(c).width = widths[c - 1] ?? 14;

  const style = (cell: ExcelJS.Cell, opts: { bold?: boolean; fill?: ExcelJS.Fill; align?: 'left' | 'center' | 'right'; wrap?: boolean; size?: number; color?: string } = {}) => {
    cell.font = { name: 'Arial', size: opts.size ?? 10, bold: opts.bold ?? false, color: { argb: opts.color ?? 'FF000000' } };
    cell.alignment = { vertical: 'middle', horizontal: opts.align ?? 'left', wrapText: opts.wrap ?? false };
    cell.border = BOX;
    if (opts.fill) cell.fill = opts.fill;
  };
  const merge = (row: number, c1: number, c2: number) => {
    if (c2 > c1) ws.mergeCells(row, c1, row, c2);
  };
  /** Label in one cell, value in a merged range. */
  const pair = (row: number, labelCol: number, valueFrom: number, valueTo: number, label: string, value: unknown, numFmt?: string) => {
    const l = ws.getCell(row, labelCol);
    l.value = label;
    style(l, { bold: true, fill: LABEL_FILL });
    for (let c = valueFrom; c <= valueTo; c++) style(ws.getCell(row, c));
    const v = ws.getCell(row, valueFrom);
    v.value = value as ExcelJS.CellValue;
    if (numFmt) v.numFmt = numFmt;
    style(v, { wrap: true });
    merge(row, valueFrom, valueTo);
  };

  let row = 1;
  // Title
  ws.mergeCells(row, 1, row, columnCount);
  const title = ws.getCell(row, 1);
  title.value = `PRODUCTION SHEET — ${category}`;
  style(title, { bold: true, size: 14, align: 'center', color: 'FFFFFFFF', fill: TITLE_FILL });
  ws.getRow(row).height = 26;
  row += 2;

  // Header block: left column pairs and right column pairs, as on the printed sheet
  const designNo = blankIfEmpty(program.designNumber) ?? blankIfEmpty(program.designName);
  pair(row, 1, 2, 3, 'DESIGN NUMBER', designNo);
  pair(row, 4, 5, columnCount >= 6 ? 6 : 5, 'SERIAL NO.', blankIfEmpty(program.programSerialNo) ?? blankIfEmpty(program.programNumber));
  row++;
  pair(row, 1, 2, 3, 'STYLE', category);
  pair(row, 4, 5, columnCount >= 6 ? 6 : 5, 'DATE', excelDate(program.startDate || program.programDate), DATE_FMT);
  row++;
  pair(row, 1, 2, 3, 'PATTERN', blankIfEmpty(d.pattern));
  pair(row, 4, 5, columnCount >= 6 ? 6 : 5, 'DELIVERY DATE', excelDate(program.deliveryDate), DATE_FMT);
  row++;
  pair(row, 1, 2, 3, 'CLIENT NAME', blankIfEmpty(program.clientName) ?? 'Standard Client');
  pair(row, 4, 5, columnCount >= 6 ? 6 : 5, 'PRIORITY', blankIfEmpty(program.clientPriority) ?? blankIfEmpty(program.priority) ?? 'NORMAL');
  row++;
  pair(row, 1, 2, 3, 'IS DYEING REQUIRED?', program.fabricDyeingRequired ? 'YES (Kora)' : 'NO (Pre-Dyed)');
  pair(row, 4, 5, columnCount >= 6 ? 6 : 5, 'PRODUCTION SHEET NO.', blankIfEmpty(program.programNumber));
  row++;
  pair(row, 1, 2, columnCount, 'FABRIC', blankIfEmpty(d.fabricName));
  row++;
  pair(row, 1, 2, columnCount, 'WIDTH', blankIfEmpty(d.fabricWidth));
  row += 2;

  // AVERAGE
  ws.mergeCells(row, 1, row, columnCount);
  const avgHead = ws.getCell(row, 1);
  avgHead.value = 'AVERAGE';
  style(avgHead, { bold: true, fill: HEAD_FILL, align: 'center' });
  row++;
  const headers: string[] = [];
  subStyles.forEach((s) => headers.push(s.unit === 'PCS' ? `${s.name} (PCS)` : s.name));
  if (units.hasMtr) headers.push('TOTAL MTR');
  if (units.hasPcs) headers.push('TOTAL PCS');
  headers.forEach((h, i) => {
    const c = ws.getCell(row, i + 1);
    c.value = h;
    style(c, { bold: true, fill: HEAD_FILL, align: 'center', wrap: true });
  });
  ws.getRow(row).height = 28;
  row++;
  const avgValues: unknown[] = subStyles.map((s) =>
    s.unit === 'PCS' ? sumSubStyleRowQuantities(s.rows) : toNumber(s.average),
  );
  if (units.hasMtr) avgValues.push(toNumber(d.totalMtrAverage));
  if (units.hasPcs) {
    const pcs = subStyles.filter((s) => s.unit === 'PCS').map((s) => sumSubStyleRowQuantities(s.rows) ?? 0);
    avgValues.push(pcs.reduce((a, b) => a + b, 0) || null);
  }
  avgValues.forEach((v, i) => {
    const c = ws.getCell(row, i + 1);
    c.value = (v as ExcelJS.CellValue) ?? null;
    c.numFmt = QTY_FMT;
    style(c, { align: 'center' });
  });
  row += 2;

  // PRODUCTION BREAKDOWN
  ws.mergeCells(row, 1, row, columnCount);
  const gridHead = ws.getCell(row, 1);
  gridHead.value = 'PRODUCTION BREAKDOWN';
  style(gridHead, { bold: true, fill: HEAD_FILL, align: 'center' });
  row++;
  ['COLOR', 'QTY MTR', 'QTY PCS', 'SUB STYLE', 'SIZE DETAILS', 'MEASUREMENT'].forEach((h, i) => {
    const c = ws.getCell(row, i + 1);
    c.value = h;
    style(c, { bold: true, fill: HEAD_FILL, align: 'center', wrap: true });
  });
  row++;

  const rowCount = Math.max(MIN_GRID_ROWS, grid.length);
  const gridFirst = row;
  for (let i = 0; i < rowCount; i++) {
    const item = grid[i];
    if (!item) {
      for (let c = 1; c <= 6; c++) style(ws.getCell(row, c));
      row++;
      continue;
    }
    const subStyleList = Array.isArray(item.subStyles) && item.subStyles.length > 0
      ? item.subStyles
      : item.subStyle ? String(item.subStyle).split(',').map((s) => s.trim()).filter(Boolean) : [];
    const lines = sizeDetailLines(item);
    const total = calculateProductionMeasurementTotal([item]);
    if (total !== null) lines.push(`TOTAL ${formatSizeExpressionTotal(total)}`);

    const values: unknown[] = [
      blankIfEmpty(item.color),
      toNumber(item.mtr),
      toNumber(item.pcs),
      blankIfEmpty(subStyleList.join(', ')),
      blankIfEmpty(lines.join('\n')),
      blankIfEmpty(item.measurement),
    ];
    values.forEach((v, idx) => {
      const c = ws.getCell(row, idx + 1);
      c.value = (v as ExcelJS.CellValue) ?? null;
      if (idx === 1) c.numFmt = QTY_FMT;
      if (idx === 2) c.numFmt = PCS_FMT;
      style(c, { wrap: true, align: idx === 1 || idx === 2 ? 'right' : 'left' });
    });
    ws.getRow(row).height = Math.max(15, lines.length * 13 + 2);
    row++;
  }

  // Totals
  const totalMtr = grid.reduce((sum, r) => sum + (toNumber(r.mtr) ?? 0), 0);
  const totalPcs = grid.reduce((sum, r) => sum + (toNumber(r.pcs) ?? 0), 0);
  const totalMeasurement = calculateProductionMeasurementTotal(grid);
  const totalRow = row;
  ws.getCell(totalRow, 1).value = `${category} TOTALS:`;
  style(ws.getCell(totalRow, 1), { bold: true, fill: LABEL_FILL });
  ws.getCell(totalRow, 2).value = totalMtr > 0 ? totalMtr : null;
  ws.getCell(totalRow, 2).numFmt = QTY_FMT;
  ws.getCell(totalRow, 3).value = totalPcs > 0 ? totalPcs : null;
  ws.getCell(totalRow, 3).numFmt = PCS_FMT;
  style(ws.getCell(totalRow, 2), { bold: true, align: 'right' });
  style(ws.getCell(totalRow, 3), { bold: true, align: 'right' });
  const detailText = [
    `TOTAL MEASUREMENT: ${totalMeasurement !== null ? formatSizeExpressionTotal(totalMeasurement) : '—'}`,
    d.totalMtrAverage > 0 ? `Fabric consumption @ ${Number(d.totalMtrAverage).toFixed(2)} Mtr/Pc` : '',
  ].filter(Boolean).join('\n');
  ws.mergeCells(totalRow, 4, totalRow, columnCount);
  ws.getCell(totalRow, 4).value = detailText;
  style(ws.getCell(totalRow, 4), { wrap: true });
  for (let c = 5; c <= columnCount; c++) style(ws.getCell(totalRow, c));
  ws.getRow(totalRow).height = 30;
  row += 2;

  // NOTE and REMARKS
  const noteLines = [
    blankIfEmpty(d.noteText),
    d.noteQtyMtr ? `QTY (MTR): ${d.noteQtyMtr}` : null,
    d.noteQtyPcs ? `QTY (PCS): ${d.noteQtyPcs}` : null,
  ].filter((x) => x !== null) as string[];
  const notesLeft = Math.max(2, Math.floor(columnCount / 2));
  ws.mergeCells(row, 1, row, notesLeft);
  ws.mergeCells(row, notesLeft + 1, row, columnCount);
  ws.getCell(row, 1).value = ['NOTE:-', ...noteLines].join('\n');
  ws.getCell(row, notesLeft + 1).value = ['REMARKS:-', blankIfEmpty(d.remarksText) ?? ''].join('\n');
  for (let c = 1; c <= columnCount; c++) style(ws.getCell(row, c), { wrap: true });
  ws.getRow(row).height = Math.max(40, (noteLines.length + 2) * 14);
  row += 2;

  // COLOR SWATCHES
  ws.mergeCells(row, 1, row, columnCount);
  const swHead = ws.getCell(row, 1);
  swHead.value = 'COLOR SWATCHES';
  style(swHead, { bold: true, fill: HEAD_FILL, align: 'center' });
  row++;
  ['SWATCH NAME', 'SWATCH COLOUR (HEX)'].forEach((h, i) => {
    const c = ws.getCell(row, i + 1);
    c.value = h;
    style(c, { bold: true, fill: HEAD_FILL, align: 'center' });
  });
  row++;
  const swatches = d.swatches || [];
  if (swatches.length === 0) {
    for (let i = 0; i < 4; i++) {
      style(ws.getCell(row, 1));
      style(ws.getCell(row, 2));
      ws.getCell(row, 1).value = 'Attach swatch';
      row++;
    }
  } else {
    for (const sw of swatches) {
      const name = ws.getCell(row, 1);
      name.value = blankIfEmpty(sw.name);
      style(name);
      const hex = ws.getCell(row, 2);
      const color = String(sw.color || '').trim();
      hex.value = blankIfEmpty(color);
      style(hex);
      if (/^#?[0-9a-f]{6}$/i.test(color)) {
        hex.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + color.replace('#', '').toUpperCase() } };
      }
      row++;
    }
  }
  row++;

  // Average detail as entered: every part row under each section
  const detailRows = subStyles.flatMap((s) => (s.rows || []).map((r) => ({ section: s.name, part: r.part, qty: r.mtr, unit: s.unit === 'PCS' ? 'PCS' : 'MTR' })));
  if (detailRows.length > 0) {
    ws.mergeCells(row, 1, row, columnCount);
    const adHead = ws.getCell(row, 1);
    adHead.value = 'AVERAGE DETAIL (AS ENTERED)';
    style(adHead, { bold: true, fill: HEAD_FILL, align: 'center' });
    row++;
    ['SECTION', 'PART', 'QTY', 'UNIT'].forEach((h, i) => {
      const c = ws.getCell(row, i + 1);
      c.value = h;
      style(c, { bold: true, fill: HEAD_FILL, align: 'center' });
    });
    row++;
    for (const r of detailRows) {
      ws.getCell(row, 1).value = r.section;
      ws.getCell(row, 2).value = blankIfEmpty(r.part);
      const q = ws.getCell(row, 3);
      q.value = toNumber(r.qty) ?? blankIfEmpty(r.qty);
      q.numFmt = QTY_FMT;
      ws.getCell(row, 4).value = r.unit;
      for (let c = 1; c <= 4; c++) style(ws.getCell(row, c), { align: c === 3 ? 'right' : 'left' });
      row++;
    }
  }

  return ws;
}

/** The component categories a sheet has, in the printed order. Admin view: every enabled component. */
export function sheetComponentCategories(program: any): string[] {
  return productionSheetCategories(program, { withUnforwarded: true }).map(String);
}
