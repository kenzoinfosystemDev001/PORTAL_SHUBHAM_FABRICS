import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStockBook, addInward, applyMovement, stockKey, roundQty } from '../fabric-stock-rules.mjs';
import {
  matchesFabricFilters,
  isCountedInward,
  inwardBucketKey,
  lastInwardByBucket,
  widthsByBucket,
  stockSummaryRows,
  unitTotals,
  inwardRegisterRows,
} from './fabric-store-rules.mjs';

const ALL = { fabric: null, colour: null };
const inward = (over = {}) => ({
  id: over.id || 'i1',
  itemName: 'Cotton 60x60 Cambric',
  entryType: 'KORA',
  colour: 'Blue',
  unit: 'MTR',
  billQty: 100,
  billNo: 'B1',
  width: '58 inch',
  receivingDate: new Date('2026-12-01T00:00:00Z'),
  createdAt: new Date('2026-12-01T10:00:00Z'),
  supplierName: 'Supplier A',
  storageLocation: 'R1',
  rollNumber: '',
  batchNumber: '',
  remarks: '',
  ...over,
});

test('fabric and colour filters are case-insensitive partial matches', () => {
  const row = { itemName: 'Cotton 60x60 Cambric', colour: 'Royal Blue' };
  assert.equal(matchesFabricFilters(row, ALL), true);
  assert.equal(matchesFabricFilters(row, { fabric: 'cambric', colour: null }), true);
  assert.equal(matchesFabricFilters(row, { fabric: null, colour: 'BLUE' }), true);
  assert.equal(matchesFabricFilters(row, { fabric: null, colour: 'red' }), false);
});

test('only valid unit and positive quantity count in stock', () => {
  assert.equal(isCountedInward({ unit: 'MTR', billQty: 5 }), true);
  assert.equal(isCountedInward({ unit: 'PCS', billQty: 5 }), true);
  assert.equal(isCountedInward({ unit: 'MTR', billQty: 0 }), false);
  assert.equal(isCountedInward({ unit: 'KG', billQty: 5 }), false);
});

test('width is not part of the bucket key, so widths are listed per bucket', () => {
  const a = inward({ id: 'a', width: '58 inch' });
  const b = inward({ id: 'b', width: '44 inch' });
  assert.equal(inwardBucketKey(a), inwardBucketKey(b));
  const widths = widthsByBucket([a, b]);
  assert.deepEqual(widths.get(inwardBucketKey(a)), ['44 inch', '58 inch']);
});

test('latest counted inward is chosen by received date, then saved time', () => {
  const older = inward({ id: 'o', receivingDate: new Date('2026-11-30T00:00:00Z'), createdAt: new Date('2026-12-05T10:00:00Z') });
  const newer = inward({ id: 'n', receivingDate: new Date('2026-12-02T00:00:00Z'), createdAt: new Date('2026-12-02T09:00:00Z') });
  const sameDayLater = inward({ id: 's', receivingDate: new Date('2026-12-02T00:00:00Z'), createdAt: new Date('2026-12-02T15:00:00Z') });
  const notCounted = inward({ id: 'x', receivingDate: new Date('2026-12-09T00:00:00Z'), billQty: 0 });
  const last = lastInwardByBucket([older, newer, sameDayLater, notCounted]).get(inwardBucketKey(newer));
  assert.equal(last.receivedOn.toISOString(), '2026-12-02T00:00:00.000Z');
  assert.equal(last.recordedAt.toISOString(), '2026-12-02T15:00:00.000Z');
});

test('MTR and PCS stay in separate rows and separate totals', () => {
  const book = createStockBook();
  addInward(book, { fabric: 'Cambric', type: 'KORA', colour: 'Blue', unit: 'MTR', quantity: 100, date: new Date() });
  addInward(book, { fabric: 'Cambric', type: 'KORA', colour: 'Blue', unit: 'PCS', quantity: 40, date: new Date() });
  const buckets = Array.from(book.buckets.values()).map((b, i) => ({
    ...b, balance: Math.max(0, roundQty(b.totalInward - b.totalOutward)), status: 'IN_STOCK', sNo: i + 1,
  }));
  const rows = stockSummaryRows(buckets, [], ALL);
  assert.equal(rows.length, 2);
  assert.equal(unitTotals(rows, 'MTR', 'balance'), 100);
  assert.equal(unitTotals(rows, 'PCS', 'balance'), 40);
});

test('summary balance reconciles with the stock book for inward and issue movements', () => {
  const book = createStockBook();
  const received = inward({ billQty: 120 });
  addInward(book, { fabric: received.itemName, type: received.entryType, colour: received.colour, unit: 'MTR', quantity: 120, date: received.receivingDate });
  const key = stockKey({ fabric: received.itemName, type: received.entryType, colour: received.colour, unit: 'MTR' });
  applyMovement(book, key, { fabric: received.itemName, colour: received.colour, date: new Date() }, -45.5);
  const bucket = book.buckets.get(key);
  const expected = roundQty(bucket.totalInward - bucket.totalOutward);
  const rows = stockSummaryRows(
    Array.from(book.buckets.values()).map((b) => ({ ...b, balance: Math.max(0, roundQty(b.totalInward - b.totalOutward)), status: 'IN_STOCK' })),
    [received],
    ALL,
  );
  assert.equal(rows[0].balance, expected);
  assert.equal(rows[0].totalIssued, 45.5);
  assert.equal(rows[0].balance, 74.5);
});

test('inward register lists every row oldest first and marks uncounted rows', () => {
  const rows = [
    inward({ id: 'late', receivingDate: new Date('2026-12-05T00:00:00Z') }),
    inward({ id: 'early', receivingDate: new Date('2026-12-01T00:00:00Z') }),
    inward({ id: 'zero', receivingDate: new Date('2026-12-03T00:00:00Z'), billQty: 0 }),
  ];
  const out = inwardRegisterRows(rows, ALL);
  assert.deepEqual(out.map((r) => r.id), ['early', 'zero', 'late']);
  assert.deepEqual(out.map((r) => r.sNo), [1, 2, 3]);
  assert.deepEqual(out.map((r) => r.counted), [true, false, true]);
});

test('inward register filters by fabric and colour and keeps each entry separate', () => {
  const rows = [
    inward({ id: 'a', colour: 'Blue' }),
    inward({ id: 'b', colour: 'Red' }),
    inward({ id: 'c', colour: 'Blue', billQty: 50 }),
  ];
  const out = inwardRegisterRows(rows, { fabric: null, colour: 'blue' });
  assert.deepEqual(out.map((r) => r.id), ['a', 'c']);
});
