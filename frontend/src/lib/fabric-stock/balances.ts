import { prisma } from '@shubham/database';
import { cleanFabricName, normalizeFabricStockType } from '@/lib/fabric-stock';
import { isChallanMirror, loadStockBook } from '@/lib/fabric-stock-ledger';
import { challanStockLines, roundQty, summarizeBuckets } from '@/lib/fabric-stock-rules.mjs';
import { addTotals, totalsByUnit, unitOf } from '@/lib/challan-units.mjs';

/**
 * The one stock calculation for the Fabric Store. GET /api/fabric-store/total-stock (All Stock Balance) and the Admin
 * Fabric Store reports both call loadFabricStockView, so they cannot drift apart.
 *
 * Inputs, in the order the Fabric Store already uses them:
 * - FabricInward rows (received stock), via loadStockBook.
 * - StockLedgerEntry rows for department STORE (challan and manual outward postings), via loadStockBook.
 * - Fabric Store challans and legacy FabricOutward rows (outward register), via loadStockBook.
 * - DefectRecord rows with status OPEN for the Store, and defective-return challans (defective shelf).
 *
 * Nothing here writes to the database. Meters (MTR) and pieces (PCS) are separate buckets and are never added together.
 */

type Db = Parameters<typeof loadStockBook>[0];

export interface StockBucketRow {
  sNo: number;
  key: string;
  itemName: string;
  fabricType: string;
  colour: string | null;
  unit: string;
  totalInward: number;
  totalOutward: number;
  balance: number;
  shortfall: number;
  inwardCount: number;
  outwardCount: number;
  lastActivity: Date | string | null;
  status: 'IN_STOCK' | 'OUT_OF_STOCK';
}

export interface OutwardHistoryRow {
  id: string;
  date: Date | string;
  challanNumber: string;
  sourceDepartment: string;
  destination: string;
  itemName: string;
  colour: string | null;
  quantity: number;
  unit: string;
  fabricType: string;
}

export interface FabricStockView {
  /** One row per bucket, sorted by fabric, unit and colour, numbered before any filter is applied. */
  buckets: StockBucketRow[];
  summary: {
    overall: ReturnType<typeof summarizeBuckets>;
    undyed: ReturnType<typeof summarizeBuckets>;
    kora: ReturnType<typeof summarizeBuckets>;
    dyed: ReturnType<typeof summarizeBuckets>;
    defectiveStockPcs: number;
    defectiveStockByUnit: Record<string, number>;
  };
  /** Dated outward register (active Store challans and manual outwards), newest first. */
  outwardHistory: OutwardHistoryRow[];
}

/** Builds the Store stock view from the database, exactly as the All Stock Balance page has always calculated it. */
export async function loadFabricStockView(db: Db = prisma): Promise<FabricStockView> {
  // 1. Stock per fabric, type, colour and unit.
  const { book, storeChallans, manualOutwards } = await loadStockBook(db);

  // 2. Store shelf defects and defective-return challans.
  const defectiveRecords = await db.defectRecord.findMany({
    where: { departmentCode: 'STORE', status: 'OPEN' },
    select: { quantity: true, uom: true, challanId: true, challan: { select: { defectiveUnit: true, fabricUnit: true } } },
  });
  const defectiveReturnChallans = await db.challan.findMany({
    where: {
      toDepartment: 'STORE',
      defectivePieces: { gt: 0 },
      defectiveShelfLocation: { contains: 'DEF-SHELF-STORE', mode: 'insensitive' },
    },
    select: {
      id: true,
      defectivePieces: true,
      fabricUnit: true,
      defectiveUnit: true,
      items: { select: { quantity: true, uom: true } },
    },
  });

  const returnChallanIds = new Set(defectiveReturnChallans.map((challan) => challan.id));
  const defectiveStockByUnit: Record<string, number> = {};
  for (const record of defectiveRecords) {
    if (record.challanId && returnChallanIds.has(record.challanId)) continue;
    // Older records have no unit; they take their challan's unit. When nothing records it, the
    // quantity is reported under UNKNOWN for review rather than guessed as pieces.
    const unit = unitOf(record.uom) || unitOf(record.challan?.defectiveUnit) || unitOf(record.challan?.fabricUnit) || 'UNKNOWN';
    addTotals(defectiveStockByUnit, { [unit]: Number(record.quantity) || 0 });
  }
  for (const challan of defectiveReturnChallans) {
    // The header defect is in defectiveUnit (older rows: fabricUnit); otherwise each line in its own unit.
    const unit = unitOf(challan.defectiveUnit) || unitOf(challan.fabricUnit);
    addTotals(
      defectiveStockByUnit,
      Number(challan.defectivePieces) > 0 ? { [unit || 'UNKNOWN']: Number(challan.defectivePieces) } : totalsByUnit(challan.items, challan.fabricUnit),
    );
  }
  const defectiveTotal = defectiveStockByUnit.PCS || 0;

  // 3. Dated outward register: active Fabric Store challans and manual outward rows.
  const outwardHistory: OutwardHistoryRow[] = [];
  const challanNumbers = new Set(storeChallans.map((challan) => challan.challanNumber.trim().toLowerCase()));
  for (const ch of storeChallans) {
    if (['DRAFT', 'CANCELLED'].includes(ch.status)) continue;
    for (const line of challanStockLines(ch)) {
      outwardHistory.push({
        id: `challan-${ch.id}-${line.itemId || outwardHistory.length}`,
        date: ch.issuedDate || ch.createdAt,
        challanNumber: ch.challanNumber,
        sourceDepartment: ch.fromDepartment,
        destination: ch.toDepartment,
        itemName: cleanFabricName(line.fabric) || line.fabric,
        colour: line.colour,
        quantity: line.quantity,
        unit: String(line.unit).toUpperCase(),
        fabricType: line.type,
      });
    }
  }
  for (const outw of manualOutwards) {
    if (isChallanMirror(outw, challanNumbers) || !(Number(outw.issueQty) > 0)) continue;
    outwardHistory.push({
      id: `manual-${outw.id}`,
      date: outw.date || outw.createdAt,
      challanNumber: outw.challanNumber || '—',
      sourceDepartment: 'STORE',
      destination: outw.destination || '—',
      itemName: cleanFabricName(outw.itemName) || outw.itemName,
      colour: outw.colour,
      quantity: Number(outw.issueQty),
      unit: String(outw.unit).toUpperCase(),
      fabricType: normalizeFabricStockType(outw.fabricType),
    });
  }
  outwardHistory.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  // 4. Balances, one row per bucket; never combined across units.
  const sorted = Array.from(book.buckets.values()).sort((a, b) =>
    a.itemName.localeCompare(b.itemName) || a.unit.localeCompare(b.unit) || String(a.colour || '').localeCompare(String(b.colour || '')),
  );
  const buckets: StockBucketRow[] = sorted.map((it, idx) => {
    const balance = roundQty(it.totalInward - it.totalOutward);
    return {
      sNo: idx + 1,
      key: it.key,
      itemName: it.itemName,
      fabricType: it.fabricType,
      colour: it.colour,
      unit: it.unit,
      totalInward: it.totalInward,
      totalOutward: it.totalOutward,
      balance: Math.max(0, balance),
      shortfall: balance < 0 ? roundQty(-balance) : 0,
      inwardCount: it.inwardCount,
      outwardCount: it.outwardCount,
      lastActivity: it.lastActivity,
      status: balance > 0 ? ('IN_STOCK' as const) : ('OUT_OF_STOCK' as const),
    };
  });

  const allItems = Array.from(book.buckets.values());
  const undyedItems = allItems.filter((i) => i.fabricType === 'UNDYED');
  const dyedItems = allItems.filter((i) => i.fabricType === 'DYED');
  const summary = {
    overall: summarizeBuckets(allItems),
    undyed: summarizeBuckets(undyedItems),
    kora: summarizeBuckets(undyedItems), // backwards-compatibility alias for undyed
    dyed: summarizeBuckets(dyedItems),
    defectiveStockPcs: defectiveTotal,
    defectiveStockByUnit,
  };

  return { buckets, summary, outwardHistory };
}
