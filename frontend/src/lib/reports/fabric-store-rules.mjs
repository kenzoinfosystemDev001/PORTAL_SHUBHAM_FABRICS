/**
 * Pure rules for the Fabric Store reports (Phase 1). No database, no Excel, so the same checks run in the server
 * report code and in the unit tests. The stock balances themselves come from lib/fabric-stock/balances.ts.
 */

import { normalizeStockUnit, roundQty, stockKey } from '../fabric-stock-rules.mjs';

const containsText = (value, needle) => {
  const q = String(needle || '').trim().toLowerCase();
  return !q || String(value || '').toLowerCase().includes(q);
};

/** True when the row matches the fabric and colour filters (case-insensitive, partial match). */
export function matchesFabricFilters(row, filters) {
  return containsText(row.itemName, filters.fabric) && containsText(row.colour, filters.colour);
}

/** An inward row counts in stock only with a valid unit (MTR or PCS) and a positive quantity, as the stock book does. */
export function isCountedInward(row) {
  return Boolean(normalizeStockUnit(row.unit || 'MTR')) && Number(row.billQty) > 0;
}

/** The stock bucket an inward row belongs to (the same key the stock book uses). */
export function inwardBucketKey(row) {
  return stockKey({
    fabric: row.itemName,
    type: row.entryType,
    colour: row.colour,
    unit: normalizeStockUnit(row.unit || 'MTR') || row.unit,
  });
}

/** Most recent counted inward per bucket: by received date, then by the time the record was saved. */
export function lastInwardByBucket(rows) {
  const map = new Map();
  for (const row of rows) {
    if (!isCountedInward(row)) continue;
    const key = inwardBucketKey(row);
    const candidate = { receivedOn: new Date(row.receivingDate), recordedAt: new Date(row.createdAt) };
    const current = map.get(key);
    if (
      !current ||
      candidate.receivedOn.getTime() > current.receivedOn.getTime() ||
      (candidate.receivedOn.getTime() === current.receivedOn.getTime() && candidate.recordedAt.getTime() > current.recordedAt.getTime())
    ) {
      map.set(key, candidate);
    }
  }
  return map;
}

/** Distinct widths recorded on counted inward rows of each bucket. Widths are not part of the stock key. */
export function widthsByBucket(rows) {
  const map = new Map();
  for (const row of rows) {
    if (!isCountedInward(row)) continue;
    const width = String(row.width || '').trim();
    if (!width) continue;
    const key = inwardBucketKey(row);
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(width);
  }
  return new Map(Array.from(map.entries()).map(([key, set]) => [key, Array.from(set).sort()]));
}

/** Stock Summary rows for the filters, numbered in the order All Stock Balance uses. */
export function stockSummaryRows(buckets, inwardRows, filters) {
  const lastInward = lastInwardByBucket(inwardRows);
  const widths = widthsByBucket(inwardRows);
  return buckets
    .filter((b) => matchesFabricFilters({ itemName: b.itemName, colour: b.colour }, filters))
    .map((b, index) => {
      const last = lastInward.get(b.key);
      return {
        sNo: index + 1,
        key: b.key,
        fabricName: b.itemName,
        fabricType: b.fabricType,
        colour: b.colour,
        width: (widths.get(b.key) || []).join(', '),
        unit: b.unit,
        totalInward: b.totalInward,
        totalIssued: b.totalOutward,
        balance: b.balance,
        status: b.status,
        inwardCount: b.inwardCount,
        lastInwardDate: last ? last.receivedOn : null,
        lastInwardRecordedAt: last ? last.recordedAt : null,
        lastTransactionAt: b.lastActivity,
      };
    });
}

/** Total for one unit only. MTR and PCS are never added together. */
export function unitTotals(rows, unit, field) {
  return roundQty(rows.filter((r) => r.unit === unit).reduce((sum, r) => sum + (Number(r[field]) || 0), 0));
}

/** Inward register rows, oldest received first, filtered by fabric and colour (the date range is applied in the query). */
export function inwardRegisterRows(rows, filters) {
  return rows
    .filter((row) => matchesFabricFilters({ itemName: row.itemName, colour: row.colour }, filters))
    .map((row) => ({
      sNo: 0,
      id: row.id,
      billNo: row.billNo,
      entryType: row.entryType,
      fabricName: row.itemName,
      colour: row.colour,
      width: String(row.width || ''),
      supplier: String(row.supplierName || ''),
      unit: normalizeStockUnit(row.unit || 'MTR') || String(row.unit || ''),
      quantity: Number(row.billQty) || 0,
      receivedOn: new Date(row.receivingDate),
      recordedAt: new Date(row.createdAt),
      storageLocation: String(row.storageLocation || ''),
      rollNumber: String(row.rollNumber || ''),
      batchNumber: String(row.batchNumber || ''),
      remarks: String(row.remarks || ''),
      counted: isCountedInward(row),
    }))
    .sort((a, b) => a.receivedOn.getTime() - b.receivedOn.getTime() || a.recordedAt.getTime() - b.recordedAt.getTime())
    .map((row, index) => ({ ...row, sNo: index + 1 }));
}
