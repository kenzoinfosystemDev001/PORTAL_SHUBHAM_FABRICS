// Fabric Store workbooks: built, then read back and checked. Run: node --test src/lib/reports/fabric-store-workbook.test.mjs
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
    totalInward: 10000, totalIssued: 410, balance: 9590, status: 'IN_STOCK', inwardCount: 1,
    lastInwardDate: '2026-11-03T00:00:00.000Z', lastInwardRecordedAt: '2026-11-03T06:50:05.460Z', lastTransactionAt: '2026-12-10T12:14:40.570Z',
  },
  {
    sNo: 2, fabricName: 'TOWEL', fabricType: 'DYED', colour: 'WHITE', width: '', unit: 'PCS',
    totalInward: 50, totalIssued: 20, balance: 30, status: 'IN_STOCK', inwardCount: 2,
    lastInwardDate: null, lastInwardRecordedAt: null, lastTransactionAt: null,
  },
];

const stockData = (rows, defectiveStockByUnit = { PCS: 3 }) => ({
  kind: 'fabric-stock',
  fileName: 'Fabric_Stock_Summary_as_of_2026-12-10.xlsx',
  generatedAt: '2026-12-10T12:18:00.000Z',
  filters: { fabric: null, colour: null },
  rows,
  defectiveStockByUnit,
});

test('stock summary: sheet, headings, row values and MTR/PCS totals', async () => {
  const { bytes, counts } = await buildFabricStoreWorkbook(stockData(stockRows));
  assert.equal(counts.rows, 2);
  const wb = await readBack(bytes);
  assert.deepEqual(wb.worksheets.map((s) => s.name), ['Stock Summary']);
  const ws = wb.getWorksheet('Stock Summary');

  assert.match(String(ws.getCell(1, 1).value), /Fabric Stock Summary/);
  assert.match(String(ws.getCell(2, 1).value), /Fabric: All/);
  assert.deepEqual(
    ws.getRow(5).values.slice(1),
    ['S.No', 'Fabric Name', 'Fabric Type', 'Colour', 'Width', 'Unit', 'Total Inward', 'Total Issued', 'Available Balance', 'Status', 'Inward Entries', 'Last Inward Date', 'Last Inward Recorded', 'Last Transaction Date', 'Last Transaction Time'],
  );

  const mtr = ws.getRow(6).values;
  assert.equal(mtr[2], 'CHANDERI');
  assert.equal(mtr[4], 'KORA');
  assert.equal(mtr[6], 'MTR');
  assert.equal(mtr[7], 10000);
  assert.equal(mtr[8], 410);
  assert.equal(mtr[9], 9590);
  assert.equal(mtr[10], 'In stock');

  const totalMtr = findRow(ws, 2, 'Total MTR');
  const totalPcs = findRow(ws, 2, 'Total PCS');
  assert.ok(totalMtr && totalPcs, 'both unit totals are present');
  assert.equal(totalMtr.row.getCell(9).value, 9590, 'MTR balance total');
  assert.equal(totalPcs.row.getCell(9).value, 30, 'PCS balance total, never added to MTR');
  assert.equal(totalMtr.row.getCell(7).value, 10000);
  assert.equal(totalPcs.row.getCell(7).value, 50);

  const defective = findRow(ws, 2, 'Defective PCS');
  assert.ok(defective, 'store defective block lists PCS');
  assert.equal(defective.row.getCell(9).value, 3);
});

test('stock summary: a date is shown in factory time (UTC+05:30 wall clock)', async () => {
  const { bytes } = await buildFabricStoreWorkbook(stockData(stockRows));
  const ws = (await readBack(bytes)).getWorksheet('Stock Summary');
  const received = ws.getRow(6).getCell(12).value;
  assert.ok(received instanceof Date);
  // 2026-11-03 00:00 UTC is 05:30 on the same date in factory time.
  assert.equal(received.toISOString().slice(0, 10), '2026-11-03');
  assert.equal(received.toISOString().slice(11, 16), '05:30');
});

test('stock summary: empty report is still a valid workbook with zero totals', async () => {
  const { bytes, counts } = await buildFabricStoreWorkbook(stockData([], {}));
  assert.equal(counts.rows, 0);
  const ws = (await readBack(bytes)).getWorksheet('Stock Summary');
  assert.equal(findRow(ws, 2, 'Total MTR').row.getCell(9).value, 0);
  assert.equal(findRow(ws, 2, 'Total PCS').row.getCell(9).value, 0);
  assert.ok(findRow(ws, 2, 'None recorded'));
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
  rows,
  defectiveStockByUnit: {},
});

test('inward register: headings, uncounted rows listed, totals for counted rows only', async () => {
  const { bytes, counts } = await buildFabricStoreWorkbook(inwardData(inwardRows));
  assert.equal(counts.rows, 3);
  const wb = await readBack(bytes);
  assert.deepEqual(wb.worksheets.map((s) => s.name), ['Inward Register']);
  const ws = wb.getWorksheet('Inward Register');
  assert.match(String(ws.getCell(2, 1).value), /Received: 2026-11-01 to 2026-11-30/);
  assert.equal(ws.getRow(5).getCell(16).value, 'Counted in Stock');

  assert.equal(ws.getRow(6).getCell(2).value, 'B-1');
  assert.equal(ws.getRow(6).getCell(16).value, 'Yes');
  assert.equal(ws.getRow(7).getCell(16).value, 'No', 'uncounted row is listed and marked');
  assert.equal(ws.getRow(7).getCell(7).value, 'X', 'supplier kept');

  const mtr = findRow(ws, 4, 'Total inward MTR (counted rows)');
  const pcs = findRow(ws, 4, 'Total inward PCS (counted rows)');
  assert.equal(mtr.row.getCell(9).value, 10000);
  assert.equal(pcs.row.getCell(9).value, 50, 'the KG row is excluded, PCS total is separate');
});

test('inward register: received date is a date cell; empty range is a valid workbook', async () => {
  const { bytes } = await buildFabricStoreWorkbook(inwardData(inwardRows));
  const ws = (await readBack(bytes)).getWorksheet('Inward Register');
  const received = ws.getRow(6).getCell(10).value;
  assert.ok(received instanceof Date);
  assert.equal(received.toISOString().slice(0, 10), '2026-11-03');

  const empty = await buildFabricStoreWorkbook(inwardData([]));
  const emptyWs = (await readBack(empty.bytes)).getWorksheet('Inward Register');
  assert.equal(findRow(emptyWs, 4, 'Total inward MTR (counted rows)').row.getCell(9).value, 0);
});

test('rejects data that does not have the expected shape', async () => {
  await assert.rejects(buildFabricStoreWorkbook({ kind: 'fabric-stock', rows: 'nope' }), /incomplete/);
  await assert.rejects(buildFabricStoreWorkbook({ kind: 'bogus', rows: [] }), /Unknown Fabric Store report/);
});
