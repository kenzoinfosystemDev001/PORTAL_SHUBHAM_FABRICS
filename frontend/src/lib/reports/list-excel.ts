/**
 * Excel downloads of the lists already on screen (Production Sheets, Challans), built in the browser with SheetJS.
 * They need no server step, so they work wherever the page loads; the data is what the list's own API returned,
 * so nobody gets more than the screen already shows them.
 */

type Row = Record<string, unknown>;

const dateOf = (value: unknown): Date | null => {
  if (!value) return null;
  const d = new Date(value as string);
  return Number.isNaN(d.getTime()) ? null : d;
};
const text = (value: unknown): string => (value === null || value === undefined ? '' : String(value));
const today = () => new Date().toISOString().slice(0, 10);

/** Adds one tab of rows (or a "No records" line) with the given column widths. */
async function writeBook(fileName: string, tabs: Array<{ name: string; rows: Row[]; widths: number[] }>) {
  const XLSX = await import('xlsx');
  const book = XLSX.utils.book_new();
  for (const tab of tabs) {
    const sheet = XLSX.utils.json_to_sheet(tab.rows.length ? tab.rows : [{ Note: 'No records' }], {
      cellDates: true,
      dateNF: 'dd-mm-yyyy',
    });
    if (tab.rows.length) sheet['!cols'] = tab.widths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(book, sheet, tab.name);
  }
  XLSX.writeFile(book, fileName, { cellDates: true });
}

/** One row per Production Sheet, as /api/programs lists them. */
export function productionSheetRows(programs: any[]): Row[] {
  return programs.map((p) => ({
    'Serial No': text(p.programSerialNo),
    'Production Sheet No': text(p.programNumber),
    Status: text(p.status || 'DRAFT'),
    Dyeing: p.fabricDyeingRequired ? 'Dyeing Required' : 'Direct Embroidery',
    Priority: text(p.priority || p.clientPriority),
    'Client / Buyer': text(p.clientName || p.buyerName),
    'Client Code': text(p.clientCode),
    'Order No': text(p.orderNumber),
    'Design No': text(p.designNumber || p.designName),
    'Wilcom Design No': text(p.wilcomDesignNumber),
    Style: text(p.mainStyle || p.styleCode),
    Pattern: text(p.pattern),
    Fabric: text(p.fabricName),
    Colour: text(p.fabricColor),
    Quantity: p.colorQuantity ?? p.targetQuantity ?? '',
    Unit: text(p.quantityMeasurement || 'PCS'),
    'Sheet Date': dateOf(p.programDate),
    'Delivery Date': dateOf(p.deliveryDate),
    'Production Sheets': p.sheetCount ?? '',
    Challans: Array.isArray(p.challans) ? p.challans.length : '',
    'Challan Numbers': Array.isArray(p.challans) ? p.challans.map((c: any) => c.challanNumber).filter(Boolean).join(', ') : '',
    Remarks: text(p.remarks),
  }));
}
const SHEET_WIDTHS = [12, 18, 15, 18, 10, 22, 12, 14, 14, 18, 16, 14, 26, 30, 10, 8, 12, 12, 10, 9, 30, 30];

export function downloadProductionSheetsExcel(programs: any[], fileName = `Production_Sheets_${today()}.xlsx`) {
  return writeBook(fileName, [{ name: 'Production Sheets', rows: productionSheetRows(programs), widths: SHEET_WIDTHS }]);
}

/** Challans as /api/challans lists them: one tab with a row per challan, one with a row per challan line. */
export function downloadChallansExcel(challans: any[], fileName = `Challans_${today()}.xlsx`) {
  const sheetNo = (c: any) => text(c.program?.programSerialNo || c.program?.programNumber);
  const design = (c: any) => text(c.program?.designNumber || c.program?.designName);
  // Every challan of one Production Sheet together, oldest first, then the next sheet (sheet numbers in natural order).
  const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  const time = (c: any) => new Date(c.createdAt || c.issuedDate || 0).getTime() || 0;
  const ordered = [...challans].sort(
    (a, b) =>
      natural(sheetNo(a), sheetNo(b)) ||
      natural(text(a.programId), text(b.programId)) ||
      time(a) - time(b) ||
      natural(text(a.challanNumber), text(b.challanNumber)),
  );
  const rows = ordered.map((c) => ({
    'Production Sheet No': sheetNo(c),
    'Design No': design(c),
    'Challan No': text(c.challanNumber),
    Date: dateOf(c.issuedDate || c.createdAt),
    Type: text(c.challanType),
    'From Department': text(c.fromDeptRel?.name || c.fromDepartment),
    'To Department': text(c.toDeptRel?.name || c.toDepartment),
    'Client / Buyer': text(c.program?.clientName || c.program?.buyerName),
    Style: text(c.program?.mainStyle || c.program?.styleCode),
    Status: text(c.status),
    Priority: text(c.priority),
    'Fabric In': c.fabricIn ?? '',
    'Fabric Out': c.fabricOut ?? '',
    'Fabric Unit': text(c.fabricUnit),
    Defective: c.defectivePieces ?? '',
    'Defective Unit': text(c.defectiveUnit),
    Lines: Array.isArray(c.items) ? c.items.length : 0,
    'Parent Challan': text(c.parentChallan?.challanNumber),
    'Received On': dateOf(c.receivedDate),
    'Incharge': text(c.inchargeName),
    'Created By': text(c.createdBy?.fullName || c.createdBy?.username),
    Remarks: text(c.remarks),
  }));
  const lines = ordered.flatMap((c) =>
    (Array.isArray(c.items) ? c.items : []).map((it: any) => ({
      'Production Sheet No': text(it.program?.programSerialNo || it.program?.programNumber) || sheetNo(c),
      'Design No': design(c),
      'Challan No': text(c.challanNumber),
      'From Department': text(c.fromDeptRel?.name || c.fromDepartment),
      'To Department': text(c.toDeptRel?.name || c.toDepartment),
      Item: text(it.itemDescription),
      'Fabric Code': text(it.fabricCode),
      Colour: text(it.colour),
      Shade: text(it.shade),
      'Required Colour': text(it.requiredColour),
      Size: text(it.size),
      'Roll No': text(it.rollNumber),
      'Lot No': text(it.lotNumber),
      'Bundle No': text(it.bundleNumber),
      Width: text(it.width),
      Quantity: it.quantity ?? '',
      Unit: text(it.uom || it.unitType),
      Average: it.average ?? '',
      'Average Unit': text(it.averageUnit),
      Remarks: text(it.remarks),
    })),
  );
  return writeBook(fileName, [
    { name: 'Challans', rows, widths: [18, 16, 12, 12, 18, 18, 18, 22, 16, 12, 10, 10, 10, 10, 10, 12, 7, 14, 12, 18, 18, 30] },
    { name: 'Challan Lines', rows: lines, widths: [18, 16, 12, 18, 18, 28, 14, 16, 12, 16, 8, 10, 10, 10, 10, 10, 8, 10, 12, 30] },
  ]);
}
