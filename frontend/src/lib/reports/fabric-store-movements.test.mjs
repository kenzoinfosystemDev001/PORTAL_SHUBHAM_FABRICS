// Rule tests for the Fabric Store reports, Phase 2. Run: node --test frontend/src/lib/reports/fabric-store-movements.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  challanCountsBySheetFabric,
  challanFabricRows,
  defectRows,
  defectSummary,
  inWindow,
  issueRows,
  ledgerMovementRows,
  ledgerMovementType,
  matchesFilters,
  movementTotals,
  sheetFabricRows,
  sheetIssueTotals,
  statusEventRow,
} from './fabric-store-movements.mjs';

const program = (id, number, design) => ({ id, programNumber: number, programSerialNo: number, designNumber: design });
const P1 = program('p1', '101', 'D-7');
const P2 = program('p2', '102', 'D-7'); // same design as P1, different sheet
const programsById = new Map([P1, P2].map((p) => [p.id, p]));

let seq = 0;
const item = (over = {}) => ({ id: `i${++seq}`, itemDescription: 'CHANDERI — KORA', fabricCode: 'CHANDERI', colour: 'KORA', quantity: 40, uom: 'MTR', width: '58', programId: null, ...over });
const challan = (id, number, programId, items, over = {}) => ({
  id,
  challanNumber: number,
  challanType: 'FABRIC_ISSUE',
  status: 'RECEIVED',
  fromDepartment: 'STORE',
  toDepartment: 'DYEING',
  programId,
  program: programsById.get(programId),
  issuedDate: new Date('2026-12-05T12:00:00Z'),
  createdAt: new Date('2026-12-05T09:00:00Z'),
  items,
  ...over,
});

test('every line of a challan is its own issue row, quantities as on the stock lines', () => {
  const rows = issueRows([challan('c1', '13', 'p1', [item(), item(), item({ quantity: 20 })])], programsById, new Map());
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.mtr), [40, 40, 20]);
  assert.ok(rows.every((r) => r.programId === 'p1' && r.challanNumber === '13'));
});

test('draft and cancelled challans are not issues', () => {
  const rows = issueRows(
    [challan('c1', '1', 'p1', [item()], { status: 'DRAFT' }), challan('c2', '2', 'p1', [item()], { status: 'CANCELLED' })],
    programsById,
    new Map(),
  );
  assert.equal(rows.length, 0);
});

test('issue time comes from the stock-ledger posting; a challan before the ledger uses its save time and says so', () => {
  const posted = new Map([['CHALLAN:c1', [{ id: 'L1', createdAt: new Date('2026-12-05T10:15:00Z'), quantity: -40, actorName: 'A' }]]]);
  const [a] = issueRows([challan('c1', '1', 'p1', [item()])], programsById, posted);
  const [b] = issueRows([challan('c2', '2', 'p1', [item()])], programsById, new Map());
  assert.equal(a.issueRecordedAt.toISOString(), '2026-12-05T10:15:00.000Z');
  assert.equal(a.postedToLedger, true);
  assert.equal(b.issueRecordedAt.toISOString(), '2026-12-05T09:00:00.000Z');
  assert.match(b.issueTimeSource, /before the stock ledger/);
});

test('MTR and PCS stay in separate columns and separate totals', () => {
  const rows = issueRows([challan('c1', '1', 'p1', [item({ quantity: 10 }), item({ quantity: 5, uom: 'PCS' })])], programsById, new Map());
  assert.deepEqual(rows.map((r) => [r.mtr, r.pcs]), [[10, null], [null, 5]]);
  const counts = challanCountsBySheetFabric(rows);
  assert.equal(counts.length, 2);
  assert.deepEqual(counts.map((c) => [c.unit, c.quantity]).sort(), [['MTR', 10], ['PCS', 5]]);
});

test('a challan with many lines counts once per sheet and fabric; quantities are not repeated', () => {
  const rows = issueRows(
    [challan('c1', '13', 'p1', [item(), item(), item()]), challan('c2', '14', 'p1', [item({ quantity: 10 })])],
    programsById,
    new Map(),
  );
  const [g] = challanCountsBySheetFabric(rows);
  assert.equal(g.challanCount, 2);
  assert.equal(g.challanNumbers, '13, 14');
  assert.equal(g.quantity, 130);
  const [s] = sheetIssueTotals(rows);
  assert.equal(s.challanCount, 2);
  assert.equal(s.fabricCount, 1);
});

test('two sheets with the same design number stay separate', () => {
  const rows = issueRows([challan('c1', '1', 'p1', [item()]), challan('c2', '2', 'p2', [item({ quantity: 25 })])], programsById, new Map());
  const counts = challanCountsBySheetFabric(rows);
  assert.equal(counts.length, 2);
  assert.deepEqual(counts.map((c) => [c.programId, c.quantity]), [['p1', 40], ['p2', 25]]);
});

test('a line linked to another sheet is counted under that sheet, not the challan header sheet', () => {
  const rows = issueRows([challan('c1', '1', 'p1', [item({ programId: 'p2' })])], programsById, new Map());
  assert.equal(rows[0].programId, 'p2');
  assert.equal(rows[0].programNumber, '102');
});

test('a manual outward is never joined to a sheet by its typed design number', () => {
  const rows = issueRows([], programsById, new Map(), [{ id: 'o1', itemName: 'CHANDERI', issueQty: 12, unit: 'MTR', designNumber: 'D-7', date: new Date('2026-12-06T00:00:00Z'), createdAt: new Date('2026-12-06T08:00:00Z') }]);
  assert.equal(rows[0].programId, null);
  assert.equal(rows[0].designNumber, 'D-7');
});

test('sheet-wise rows compare required and issued in the same unit and report the status', () => {
  const sheets = [{ id: 'p1', programNumber: '101', programSerialNo: '101', designNumber: 'D-7', components: [{ category: 'TOP', enabled: true, fabricName: 'CHANDERI' }, { category: 'DUPATTA', enabled: false, fabricName: 'CHANDERI' }] }];
  const reqs = [{ programId: 'p1', fabricName: 'CHANDERI', colour: 'RED', requiredQuantity: 100, uom: 'MTR' }];
  const rows = issueRows([challan('c1', '1', 'p1', [item()]), challan('c2', '2', 'p1', [item({ quantity: 20 })])], programsById, new Map());
  const [row] = sheetFabricRows(sheets, reqs, rows);
  assert.equal(row.required, 100);
  assert.equal(row.issued, 60);
  assert.equal(row.toIssue, 40);
  assert.equal(row.challanCount, 2);
  assert.equal(row.status, 'Partly issued');
  assert.equal(row.components, 'TOP');
});

test('challan-wise: challan-level defective quantity appears once, on the totals row only', () => {
  const c = challan('c1', '1', 'p1', [item(), item(), item({ quantity: 5, uom: 'PCS' })], { defectivePieces: 3, defectiveUnit: 'PCS' });
  const { lines, totals } = challanFabricRows([c]);
  assert.equal(lines.length, 3);
  assert.ok(lines.every((l) => !('defective' in l)));
  assert.equal(totals.length, 1);
  assert.deepEqual([totals[0].mtr, totals[0].pcs, totals[0].defective, totals[0].defectiveUnit], [80, 5, 3, 'PCS']);
});

test('defects: a challan quantity is not added again when defect records exist for that challan', () => {
  const records = [{ id: 'd1', programId: 'p1', program: P1, challanId: 'c9', challan: { challanNumber: '9', fromDepartment: 'DYEING' }, departmentCode: 'QC1', itemDescription: 'CHANDERI', quantity: 4, uom: 'MTR', reason: 'Hole', status: 'OPEN', createdAt: new Date('2026-12-05T10:00:00Z'), reworks: [] }];
  const headers = [
    { id: 'c9', challanNumber: '9', programId: 'p1', program: P1, fromDepartment: 'DYEING', defectivePieces: 4, defectiveUnit: 'MTR', items: [item()], createdAt: new Date('2026-12-05T09:00:00Z') },
    { id: 'c10', challanNumber: '10', programId: 'p1', program: P1, fromDepartment: 'EMBROIDERY', defectivePieces: 2, defectiveUnit: 'PCS', items: [item()], createdAt: new Date('2026-12-06T09:00:00Z') },
  ];
  const rows = defectRows(records, headers);
  assert.equal(rows.length, 2);
  const summary = defectSummary(rows);
  assert.deepEqual(summary.byDepartment.map((d) => [d.key, d.mtr, d.pcs]), [['EMBROIDERY', 0, 2], ['QC1', 4, 0]]);
});

test('defects: the reporting department is the record department; the source is the challan sender', () => {
  const [row] = defectRows([{ id: 'd1', programId: 'p1', program: P1, challanId: 'c9', challan: { challanNumber: '9', fromDepartment: 'DYEING' }, departmentCode: 'QC1', itemDescription: 'X', quantity: 1, uom: 'PCS', reason: 'r', status: 'REWORK', createdAt: new Date(), reworks: [{ id: 'w1', status: 'COMPLETED', outputGoodQuantity: 1, outputRejectQuantity: 0 }] }], []);
  assert.equal(row.reportingDepartment, 'QC1');
  assert.equal(row.sourceDepartment, 'DYEING');
  assert.equal(row.quantity, 1); // rework does not change the defect quantity
  assert.match(row.reworkRefs, /w1/);
});

test('movement history: previous stock = recorded balance after minus the movement; types follow the reference', () => {
  const docs = new Map([['CHALLAN:c1', { label: 'Challan 13', from: 'STORE', to: 'DYEING', challanNumber: '13' }]]);
  const [issue, back] = ledgerMovementRows(
    [
      { id: 'L1', referenceType: 'CHALLAN', referenceId: 'c1', entryType: 'ISSUE', itemCode: 'chanderi|UNDYED|kora|MTR', itemName: 'CHANDERI', colour: 'KORA', quantity: -320, balanceAfter: 9680, uom: 'MTR', createdAt: new Date(), actorName: 'A' },
      { id: 'L2', referenceType: 'CHALLAN', referenceId: 'c1', entryType: 'ADJUSTMENT', itemCode: 'chanderi|UNDYED|kora|MTR', itemName: 'CHANDERI', colour: 'KORA', quantity: 20, balanceAfter: 9700, uom: 'MTR', createdAt: new Date(), actorName: 'A' },
    ],
    docs,
  );
  assert.equal(issue.stockBefore, 10000);
  assert.equal(issue.stockAfter, 9680);
  assert.equal(issue.type, 'Fabric issue (challan)');
  assert.match(back.type, /Returned to stock/);
  assert.equal(ledgerMovementType({ referenceType: 'FABRIC_OUTWARD', entryType: 'ISSUE', quantity: -5 }, { destination: 'STOCK REMOVED' }), 'Authorized stock adjustment (stock removed)');
});

test('holds are status-only: they never enter the stock movement totals', () => {
  const rows = [
    { stockMovement: true, unit: 'MTR', quantity: -40 },
    { ...statusEventRow({ id: 'h1', source: 'hold', type: 'Hold placed', unit: 'MTR', quantity: 30, at: new Date() }) },
  ];
  const totals = movementTotals(rows);
  assert.deepEqual(totals, { in: {}, out: { MTR: 40 } });
  assert.equal(rows[1].stockBefore, null);
});

test('date window includes the start and excludes the end instant; filters match by text', () => {
  const w = { gte: new Date('2026-12-01T00:00:00Z'), lt: new Date('2026-12-02T00:00:00Z') };
  assert.equal(inWindow('2026-12-01T00:00:00Z', w), true);
  assert.equal(inWindow('2026-12-02T00:00:00Z', w), false);
  assert.equal(inWindow(null, w), false);
  assert.equal(matchesFilters({ fabricName: 'CHANDERI', colour: 'KORA', challanNumber: '13', fromDepartment: 'STORE' }, { fabric: 'chand', challanNumber: '13', departmentCodes: ['STORE'] }), true);
  assert.equal(matchesFilters({ fabricName: 'CHANDERI', fromDepartment: 'STORE', toDepartment: 'DYEING' }, { departmentCodes: ['QC1'] }), false);
});
