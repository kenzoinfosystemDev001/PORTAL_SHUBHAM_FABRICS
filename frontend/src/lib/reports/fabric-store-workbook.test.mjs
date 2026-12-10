// Fabric Store workbooks: built, then read back and checked. Run (Node 22.18+ or 23.6+, which load .ts): node --test src/lib/reports/fabric-store-workbook.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildFabricStoreWorkbook } from './fabric-store-workbook.ts';

async function readBack(bytes) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes));
  return wb;
}

/** The value of the cell in column `col` on the row whose column `labelCol` holds `label`. */
function findRow(ws, labelCol, label) {
  let found = null;
  ws.eachRow((row, n) => {
    if (!found && String(row.getCell(labelCol).value ?? '') === label) found = { row, n };
  });
  return found;
}

const stockRows = [
  {
    sNo: 1, fabricName: 'CHANDERI', fabricType: 'UNDYED', colour: 'KORA', width: '58', unit: 'MTR',
    totalInward: 10000, totalIssued: 410, returned: 0, balance: 9590, status: 'IN_STOCK', inwardCount: 1,
    lastInwardDate: '2026-11-03T00:00:00.000Z', lastInwardRecordedAt: '2026-11-03T06:50:05.460Z', lastTransactionAt: '2026-12-10T12:14:40.570Z',
  },
  {
    sNo: 2, fabricName: 'TOWEL', fabricType: 'DYED', colour: 'WHITE', width: '', unit: 'PCS',
    totalInward: 50, totalIssued: 20, returned: 0, balance: 30, status: 'IN_STOCK', inwardCount: 2,
    lastInwardDate: null, lastInwardRecordedAt: null, lastTransactionAt: null,
  },
];

const stockData = (rows, defectiveStockByUnit = { PCS: 3 }) => ({
  kind: 'fabric-stock',
  fileName: 'Fabric_Stock_Summary_as_of_2026-12-10.xlsx',
  generatedAt: '2026-12-10T12:18:00.000Z',
  filters: { fabric: null, colour: null },
  stock: { rows, defectiveStockByUnit },
});

test('stock summary: sheet, headings, row values and MTR/PCS totals', async () => {
  const { bytes, counts } = await buildFabricStoreWorkbook(stockData(stockRows));
  assert.equal(counts.stockRows, 2);
  assert.equal(counts.rows, 2);
  const wb = await readBack(bytes);
  assert.deepEqual(wb.worksheets.map((s) => s.name), ['Stock Summary']);
  const ws = wb.getWorksheet('Stock Summary');

  assert.match(String(ws.getCell(1, 1).value), /Fabric Stock Summary/);
  assert.match(String(ws.getCell(2, 1).value), /Fabric: All/);
  assert.deepEqual(
    ws.getRow(5).values.slice(1),
    ['S.No', 'Fabric Name', 'Fabric Type', 'Colour', 'Width(s) on Inward', 'Unit', 'Total Inward', 'Total Issued (net)', 'Returned to Stock', 'Available Stock', 'Status', 'Inward Entries', 'Last Inward Date', 'Last Inward Recorded', 'Last Transaction Date', 'Last Transaction Time'],
  );

  const mtr = ws.getRow(6).values;
  assert.equal(mtr[2], 'CHANDERI');
  assert.equal(mtr[4], 'KORA');
  assert.equal(mtr[6], 'MTR');
  assert.equal(mtr[7], 10000);
  assert.equal(mtr[8], 410);
  assert.equal(mtr[9], 0);
  assert.equal(mtr[10], 9590);
  assert.equal(mtr[11], 'In stock');

  const totalMtr = findRow(ws, 2, 'Available stock (MTR)');
  const totalPcs = findRow(ws, 2, 'Available stock (PCS)');
  assert.ok(totalMtr && totalPcs, 'both unit totals are present');
  assert.equal(totalMtr.row.getCell(10).value, 9590, 'MTR balance total');
  assert.equal(totalPcs.row.getCell(10).value, 30, 'PCS balance total, never added to MTR');
  assert.equal(findRow(ws, 2, 'Total inward (MTR)').row.getCell(7).value, 10000);
  assert.equal(findRow(ws, 2, 'Total inward (PCS)').row.getCell(7).value, 50);

  const defective = findRow(ws, 2, 'Store defective shelf (open records, not split by fabric) (PCS)');
  assert.ok(defective, 'store defective block lists PCS');
  assert.equal(defective.row.getCell(10).value, 3);
});

test('stock summary: a date is shown in factory time (UTC+05:30 wall clock)', async () => {
  const { bytes } = await buildFabricStoreWorkbook(stockData(stockRows));
  const ws = (await readBack(bytes)).getWorksheet('Stock Summary');
  const received = ws.getRow(6).getCell(13).value;
  assert.ok(received instanceof Date);
  // 2026-11-03 00:00 UTC is 05:30 on the same date in factory time.
  assert.equal(received.toISOString().slice(0, 10), '2026-11-03');
  assert.equal(received.toISOString().slice(11, 16), '05:30');
});

test('stock summary: empty report is still a valid workbook that says there is nothing', async () => {
  const { bytes, counts } = await buildFabricStoreWorkbook(stockData([], {}));
  assert.equal(counts.rows, 0);
  const ws = (await readBack(bytes)).getWorksheet('Stock Summary');
  assert.equal(ws.getCell(6, 1).value, 'No records for these filters.');
  assert.ok(findRow(ws, 2, 'Available stock: none'));
  assert.ok(findRow(ws, 2, 'Store defective shelf (open records, not split by fabric): none'));
});

test('stock summary: generatedAt as a Date or as a string gives the same report time', async () => {
  const asString = await buildFabricStoreWorkbook(stockData(stockRows));
  const asDate = await buildFabricStoreWorkbook({ ...stockData(stockRows), generatedAt: new Date('2026-12-10T12:18:00.000Z') });
  const a = (await readBack(asString.bytes)).getWorksheet('Stock Summary').getCell(3, 1).value;
  const b = (await readBack(asDate.bytes)).getWorksheet('Stock Summary').getCell(3, 1).value;
  assert.equal(a, b);
  assert.match(String(a), /Generated: 2026-12-10 17:48/);
});

const inwardRows = [
  {
    sNo: 1, id: 'a', billNo: 'B-1', entryType: 'UNDYED', fabricName: 'CHANDERI', colour: 'KORA', width: '58',
    supplier: 'ANURADH', unit: 'MTR', quantity: 10000,
    receivedOn: '2026-11-03T00:00:00.000Z', recordedAt: '2026-11-03T06:50:05.460Z',
    storageLocation: '', rollNumber: '', batchNumber: '', remarks: '', counted: true,
  },
  {
    sNo: 2, id: 'b', billNo: 'B-2', entryType: 'DYED', fabricName: 'TOWEL', colour: 'WHITE', width: '',
    supplier: 'X', unit: 'KG', quantity: 5,
    receivedOn: '2026-11-05T00:00:00.000Z', recordedAt: '2026-11-05T07:00:00.000Z',
    storageLocation: 'R1', rollNumber: '', batchNumber: '', remarks: 'invalid unit', counted: false,
  },
  {
    sNo: 3, id: 'c', billNo: 'B-3', entryType: 'DYED', fabricName: 'TOWEL', colour: 'WHITE', width: '',
    supplier: 'Y', unit: 'PCS', quantity: 50,
    receivedOn: '2026-11-06T00:00:00.000Z', recordedAt: '2026-11-06T07:00:00.000Z',
    storageLocation: '', rollNumber: '', batchNumber: '', remarks: '', counted: true,
  },
];

const inwardData = (rows) => ({
  kind: 'fabric-inward',
  fileName: 'Fabric_Inward_Register_2026-11-01_to_2026-11-30.xlsx',
  generatedAt: '2026-12-10T12:18:00.000Z',
  filters: { fabric: null, colour: null, range: { from: '2026-11-01', to: '2026-11-30' } },
  inward: { rows },
});

test('inward register: headings, uncounted rows listed, totals for counted rows only', async () => {
  const { bytes, counts } = await buildFabricStoreWorkbook(inwardData(inwardRows));
  assert.equal(counts.rows, 3);
  const wb = await readBack(bytes);
  assert.deepEqual(wb.worksheets.map((s) => s.name), ['Inward Register']);
  const ws = wb.getWorksheet('Inward Register');
  assert.match(String(ws.getCell(2, 1).value), /Dates: 2026-11-01 to 2026-11-30/);
  assert.equal(ws.getRow(5).getCell(20).value, 'Counted in Stock');

  assert.equal(ws.getRow(6).getCell(3).value, 'B-1');
  assert.equal(ws.getRow(6).getCell(20).value, 'Yes');
  assert.equal(ws.getRow(7).getCell(20).value, 'No', 'uncounted row is listed and marked');
  assert.equal(ws.getRow(7).getCell(8).value, 'X', 'supplier kept');
  assert.equal(ws.getRow(7).getCell(11).value, '5 KG', 'a unit other than MTR or PCS gets its own column');

  const mtr = findRow(ws, 5, 'Total inward, counted rows (MTR)');
  const pcs = findRow(ws, 5, 'Total inward, counted rows (PCS)');
  assert.equal(mtr.row.getCell(9).value, 10000);
  assert.equal(pcs.row.getCell(10).value, 50, 'the KG row is excluded, PCS total is separate');
  assert.equal(findRow(ws, 5, 'Total inward, counted rows (KG)'), null, 'the uncounted KG row has no total');
});

test('inward register: received date is a date cell; empty range is a valid workbook', async () => {
  const { bytes } = await buildFabricStoreWorkbook(inwardData(inwardRows));
  const ws = (await readBack(bytes)).getWorksheet('Inward Register');
  const received = ws.getRow(6).getCell(12).value;
  assert.ok(received instanceof Date);
  assert.equal(received.toISOString().slice(0, 10), '2026-11-03');

  const empty = await buildFabricStoreWorkbook(inwardData([]));
  const emptyWs = (await readBack(empty.bytes)).getWorksheet('Inward Register');
  assert.ok(findRow(emptyWs, 5, 'Total inward, counted rows: none'));
});

test('rejects data that does not have the expected shape', async () => {
  await assert.rejects(buildFabricStoreWorkbook({ kind: 'fabric-stock', stock: { rows: 'nope' } }), /incomplete/);
  await assert.rejects(buildFabricStoreWorkbook({ kind: 'fabric-stock' }), /incomplete/);
  await assert.rejects(buildFabricStoreWorkbook({ kind: 'fabric-all', stock: { rows: [] } }), /incomplete/, 'Download All needs every report');
  await assert.rejects(buildFabricStoreWorkbook({ kind: 'bogus', rows: [] }), /Unknown Fabric Store report/);
});

test('Download All: one workbook with every report sheet, in order', async () => {
  const empty = { rows: [] };
  const { bytes, counts } = await buildFabricStoreWorkbook({
    kind: 'fabric-all',
    fileName: 'All_Fabric_Store_Reports_2026-12-01_to_2026-12-10.xlsx',
    generatedAt: '2026-12-10T12:18:00.000Z',
    filters: { range: { from: '2026-12-01', to: '2026-12-10' } },
    stock: { rows: stockRows, defectiveStockByUnit: {} },
    current: { rows: [], byType: [], openHolds: [], defectiveStockByUnit: {} },
    inward: { rows: inwardRows },
    issue: { rows: [], counts: [], sheets: [] },
    sheet: { rows: [], components: [], issues: [] },
    challan: { lines: [], totals: [] },
    defective: { rows: [], summary: { byDepartment: [], byFabric: [], byColour: [], byDate: [], mostFrequent: [] } },
    movement: { ...empty, totals: { in: {}, out: {} } },
  });
  assert.equal(counts.stockRows, 2);
  assert.equal(counts.inwardRows, 3);
  assert.equal(counts.rows, 5);
  const names = (await readBack(bytes)).worksheets.map((s) => s.name);
  assert.deepEqual(names.slice(0, 3), ['Stock Summary', 'Current Stock', 'Open Holds']);
  for (const name of ['Inward Register', 'Issue Register', 'Consumption Register', 'Sheet-wise Fabric', 'Challan-wise Fabric', 'Challan Totals', 'Defective Fabric', 'Defect Summary', 'Movement History']) {
    assert.ok(names.includes(name), name + ' sheet present');
  }
});
