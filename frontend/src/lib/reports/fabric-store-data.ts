import type { Prisma } from '@shubham/database';
import { prisma } from '@shubham/database';
import { loadFabricStockView, type StockBucketRow } from '@/lib/fabric-stock/balances';
import { isChallanMirror, isStoreOutwardChallan, STOCK_REFERENCE, STORE_STOCK_DEPARTMENT, storeOutwardChallanWhere } from '@/lib/fabric-stock-ledger';
import { roundQty } from '@/lib/fabric-stock-rules.mjs';
import { factoryDay, rangeWindow } from '@/lib/reports/report-dates.mjs';
import { sheetParts } from '@/lib/reports/report-scope';
import { inwardRegisterRows, stockSummaryRows } from '@/lib/reports/fabric-store-rules.mjs';
import {
  challanCountsBySheetFabric,
  challanFabricRows,
  defectRows,
  defectSummary,
  inWindow,
  issueRows,
  ledgerMovementRows,
  matchesFilters,
  movementTotals,
  sheetFabricRows,
  sheetIssueTotals,
  sortMovements,
  statusEventRow,
} from '@/lib/reports/fabric-store-movements.mjs';

/**
 * Data for the Admin Fabric Store reports. Reads the database only; nothing here writes. It does not load ExcelJS,
 * so /api/admin/reports/fabric-store can return the same records as JSON for the browser to build the workbook when the
 * hosted server cannot build it.
 *
 * Sources (all existing tables; no new stock calculation):
 * - Balances: loadFabricStockView, the same calculation as Inventory -> All Stock Balance.
 * - Inward: FabricInward rows; the person who saved one is the actor of its stock-ledger receipt.
 * - Issues: active Fabric Store outward challans (the stock lines the balance uses) and manual outward rows.
 * - Movements: StockLedgerEntry rows of department STORE (every posted receipt, issue, return and correction with its
 *   balance after), documents from before the ledger, and status-only events (holds, returns, defects, rework).
 * - Defects: DefectRecord rows and challans with a defective quantity, counted once (see defectRows).
 */

export type FabricStoreReportKind =
  | 'fabric-stock'
  | 'fabric-current'
  | 'fabric-inward'
  | 'fabric-issue'
  | 'fabric-sheet'
  | 'fabric-challan'
  | 'fabric-defective'
  | 'fabric-movement'
  | 'fabric-all';

export const FABRIC_STORE_REPORT_KINDS: FabricStoreReportKind[] = [
  'fabric-stock',
  'fabric-current',
  'fabric-inward',
  'fabric-issue',
  'fabric-sheet',
  'fabric-challan',
  'fabric-defective',
  'fabric-movement',
  'fabric-all',
];

export const FABRIC_STORE_REPORT_NAMES: Record<FabricStoreReportKind, string> = {
  'fabric-stock': 'Fabric_Stock_Summary',
  'fabric-current': 'Fabric_Current_Stock_Position',
  'fabric-inward': 'Fabric_Inward_Register',
  'fabric-issue': 'Fabric_Issue_and_Consumption',
  'fabric-sheet': 'Fabric_by_Production_Sheet',
  'fabric-challan': 'Fabric_by_Challan',
  'fabric-defective': 'Defective_Fabric',
  'fabric-movement': 'Fabric_Movement_History',
  'fabric-all': 'All_Fabric_Store_Reports',
};

/** Kinds that are a balance at the time of download, so the date range does not apply. */
export const AS_OF_KINDS: FabricStoreReportKind[] = ['fabric-stock', 'fabric-current'];

export interface FabricStoreFilters {
  /** Case-insensitive text matched against the fabric name. Null or empty means every fabric. */
  fabric: string | null;
  /** Case-insensitive text matched against the colour. Null or empty means every colour. */
  colour: string | null;
  /** Event-date range (YYYY-MM-DD, both days included). Required by every report except the two balances. */
  range?: { from: string; to: string };
  /** Production Sheet number or serial number (partial match). */
  sheet?: string | null;
  /** Design number (partial match; shown and filtered, never used to join records). */
  design?: string | null;
  /** One challan number (exact, case-insensitive). */
  challanNumber?: string | null;
  /** Department codes (with their aliases): a row matches when it went to or from one of them. */
  departmentCodes?: string[] | null;
  /** Human label of the department filter, for the Excel filter line. */
  departmentLabel?: string | null;
  /** Movement history: 'stock' (stock movements only), 'status' (status-only events) or empty for all. */
  movement?: string | null;
  /** Defective report: a DefectRecord status (OPEN, CLOSED ...) or empty for all. */
  defectStatus?: string | null;
  /** Stock reports: 'in' (balance above zero), 'out' (no balance) or empty for all. */
  stockStatus?: string | null;
}

type Payload = Record<string, any>;

/** Everything the reports read, loaded once per request (Download All reads it once for every sheet). */
interface Base {
  view: Awaited<ReturnType<typeof loadFabricStockView>>;
  inwards: Prisma.FabricInwardGetPayload<object>[];
  ledger: Array<Prisma.StockLedgerEntryGetPayload<{ include: { actor: { select: { fullName: true; username: true } } } }>>;
  storeChallans: any[];
  manualOutwards: Prisma.FabricOutwardGetPayload<object>[];
  programsById: Map<string, { id: string; programNumber: string; programSerialNo: string | null; designNumber: string | null; deliveryDate: Date; createdAt: Date; programDate: Date }>;
  postings: Map<string, Array<{ id: string; createdAt: Date; quantity: number; actorName: string }>>;
  issues: ReturnType<typeof issueRows>;
}

const PERSON = { select: { fullName: true, username: true } } as const;
const PROGRAM_REF = { select: { programNumber: true, programSerialNo: true, designNumber: true, deliveryDate: true, fabricName: true } } as const;

async function loadBase(): Promise<Base> {
  const [view, inwards, ledger, storeChallansRaw, manualOutwards, programs] = await Promise.all([
    loadFabricStockView(prisma),
    prisma.fabricInward.findMany({ orderBy: [{ receivingDate: 'asc' }, { createdAt: 'asc' }] }),
    prisma.stockLedgerEntry.findMany({
      where: { departmentCode: STORE_STOCK_DEPARTMENT },
      include: { actor: PERSON },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    prisma.challan.findMany({
      where: storeOutwardChallanWhere,
      include: { items: true, program: PROGRAM_REF, issuedBy: PERSON, receivedBy: PERSON, createdBy: PERSON },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.fabricOutward.findMany({ orderBy: { date: 'asc' } }),
    prisma.program.findMany({
      select: { id: true, programNumber: true, programSerialNo: true, designNumber: true, deliveryDate: true, createdAt: true, programDate: true },
    }),
  ]);
  const storeChallans = storeChallansRaw.filter(isStoreOutwardChallan);
  const programsById = new Map(programs.map((p) => [p.id, p]));

  const postings: Base['postings'] = new Map();
  for (const entry of ledger) {
    const key = `${entry.referenceType}:${entry.referenceId}`;
    if (!postings.has(key)) postings.set(key, []);
    postings.get(key)!.push({ id: entry.id, createdAt: entry.createdAt, quantity: entry.quantity, actorName: entry.actor?.fullName || entry.actor?.username || '' });
  }

  // Manual outward rows count when they are not a copy of a challan and have a quantity (the stock book's rule).
  const challanNumbers = new Set(storeChallans.map((c) => c.challanNumber.trim().toLowerCase()));
  const countedOutwards = manualOutwards.filter((o) => !isChallanMirror(o, challanNumbers) && Number(o.issueQty) > 0);
  const issues = issueRows(storeChallans, programsById, postings, countedOutwards);
  return { view, inwards, ledger, storeChallans, manualOutwards, programsById, postings, issues };
}

const windowOf = (filters: FabricStoreFilters) => (filters.range ? (rangeWindow(filters.range) as { gte: Date; lt: Date }) : null);

const stockStatusMatches = (balance: number, status: string | null | undefined) =>
  !status || (status === 'in' ? balance > 0 : status === 'out' ? balance <= 0 : true);

// ---- Stock Summary and Current Stock Position ----------------------------------------------------------------

function stockSummary(base: Base, filters: FabricStoreFilters) {
  // Returned quantities: positive ledger postings against issue documents (a challan or manual outward edited,
  // cancelled or deleted gives its stock back). They are already inside the balance; this column shows them.
  const returnedByKey: Record<string, number> = {};
  for (const entry of base.ledger) {
    if (entry.referenceType === STOCK_REFERENCE.INWARD || !(entry.quantity > 0)) continue;
    returnedByKey[entry.itemCode] = roundQty((returnedByKey[entry.itemCode] || 0) + entry.quantity);
  }
  const rows = (stockSummaryRows(base.view.buckets as StockBucketRow[], base.inwards, filters) as any[])
    .filter((row) => stockStatusMatches(row.balance, filters.stockStatus))
    .map((row, index) => ({ ...row, sNo: index + 1, returned: returnedByKey[row.key] ?? 0 }));
  return { rows, defectiveStockByUnit: base.view.summary.defectiveStockByUnit };
}

async function currentStock(base: Base, filters: FabricStoreFilters) {
  const { rows, defectiveStockByUnit } = stockSummary(base, { ...filters, stockStatus: filters.stockStatus || 'in' });
  const byType = (['UNDYED', 'DYED'] as const).map((type) => ({
    type,
    mtr: roundQty(rows.filter((r) => r.fabricType === type && r.unit === 'MTR').reduce((s, r) => s + r.balance, 0)),
    pcs: roundQty(rows.filter((r) => r.fabricType === type && r.unit === 'PCS').reduce((s, r) => s + r.balance, 0)),
    fabrics: rows.filter((r) => r.fabricType === type).length,
  }));
  // Department holds are status records in the departments (Dyeing, QC ...). They are listed, not subtracted from the
  // Fabric Store balance: Store stock leaves only through issues.
  const holds = await prisma.departmentHold.findMany({
    where: { status: { in: ['ON_HOLD', 'PARTIALLY_RELEASED', 'PARTIALLY_FORWARDED'] } },
    orderBy: { heldAt: 'asc' },
  });
  return {
    rows,
    byType,
    defectiveStockByUnit,
    openHolds: holds
      .map((h) => ({
        holdNumber: h.holdNumber,
        department: h.departmentCode,
        programId: h.programId,
        programNumber: h.productionSheetNumber,
        serialNo: h.serialNumber,
        designNumber: h.designNumber,
        challanNumber: h.challanNumber || '',
        fabricName: h.fabricName,
        colour: h.colour || '',
        unit: h.unit,
        holdQuantity: h.holdQuantity,
        remainingQuantity: h.remainingQuantity,
        reason: h.reasonOther || h.reason,
        status: h.status,
        heldBy: h.heldByName,
        heldAt: h.heldAt,
      }))
      .filter((h) => matchesFilters(h, { fabric: filters.fabric, colour: filters.colour })),
  };
}

// ---- Inward Register -----------------------------------------------------------------------------------------

function inwardRegister(base: Base, filters: FabricStoreFilters) {
  const window = windowOf(filters);
  const inRange = base.inwards.filter((row) => inWindow(row.receivingDate, window));
  const rows = (inwardRegisterRows(inRange, filters) as any[]).map((row) => {
    const posted = base.postings.get(`${STOCK_REFERENCE.INWARD}:${row.id}`) || [];
    // The receipt posting is the first ledger row of the inward; later rows are corrections (edits).
    return { ...row, recordedBy: posted[0]?.actorName || '', ledgerIds: posted.map((p) => p.id).join(', '), corrections: Math.max(0, posted.length - 1) };
  });
  return { rows };
}

// ---- Issue & Consumption -------------------------------------------------------------------------------------

function issueRegister(base: Base, filters: FabricStoreFilters) {
  const window = windowOf(filters);
  const rows = base.issues.filter((row) => inWindow(row.issueDate, window) && matchesFilters(row, filters));
  return { rows, counts: challanCountsBySheetFabric(rows), sheets: sheetIssueTotals(rows) };
}

// ---- Production Sheet-wise ------------------------------------------------------------------------------------

async function sheetReport(base: Base, filters: FabricStoreFilters) {
  const window = windowOf(filters);
  // Sheets created in the range, and sheets that had fabric issued in the range. Their totals are the whole history
  // of the sheet (every issue), so a sheet's figures do not depend on where the range cuts.
  const issuedInRange = new Set(base.issues.filter((r) => r.programId && inWindow(r.issueDate, window)).map((r) => String(r.programId)));
  const programs = await prisma.program.findMany({
    where: { OR: [{ programDate: window ?? undefined }, { id: { in: [...issuedInRange] } }] },
    select: { id: true, programNumber: true, programSerialNo: true, designNumber: true, createdAt: true, programDate: true, metadataJson: true },
    orderBy: [{ programDate: 'asc' }, { programNumber: 'asc' }],
  });
  const sheets = programs
    .map((p) => ({
      id: p.id,
      programNumber: p.programNumber,
      programSerialNo: p.programSerialNo,
      designNumber: p.designNumber,
      createdAt: p.createdAt,
      components: sheetParts(p.metadataJson).map((c) => ({
        category: c.category,
        enabled: c.enabled,
        fabricName: c.fabricName,
        fabricWidth: c.fabricWidth,
        plannedPcs: c.gridPcs,
        gridMtr: c.gridMtr,
        mtrAverage: c.mtrAverageTotal,
      })),
    }))
    .filter((s) => matchesFilters({ programNumber: s.programNumber, serialNo: s.programSerialNo, designNumber: s.designNumber }, { sheet: filters.sheet, design: filters.design }));
  const ids = sheets.map((s) => s.id);
  const requirements = await prisma.programFabric.findMany({
    where: { programId: { in: ids } },
    select: { programId: true, fabricName: true, colour: true, requiredQuantity: true, uom: true },
  });
  const sheetIssues = base.issues.filter((r) => r.programId && ids.includes(r.programId));
  const rows = sheetFabricRows(sheets, requirements, sheetIssues).filter((row: any) =>
    matchesFilters(row, { fabric: filters.fabric, challanNumber: null }),
  );
  const components = sheets.flatMap((s) =>
    s.components.map((c) => ({
      programId: s.id,
      programNumber: s.programNumber,
      serialNo: s.programSerialNo || '',
      designNumber: s.designNumber || '',
      ...c,
    })),
  );
  return { rows, components, issues: sheetIssues.filter((r) => matchesFilters(r, { fabric: filters.fabric, colour: filters.colour })) };
}

// ---- Challan-wise --------------------------------------------------------------------------------------------

async function challanReport(filters: FabricStoreFilters) {
  const window = windowOf(filters);
  const challans = await prisma.challan.findMany({
    where: {
      createdAt: window ?? undefined,
      status: { notIn: ['DRAFT', 'CANCELLED'] },
      ...(filters.challanNumber ? { challanNumber: { equals: filters.challanNumber.trim(), mode: 'insensitive' as const } } : {}),
      ...(filters.departmentCodes && filters.departmentCodes.length > 0
        ? { OR: [{ fromDepartment: { in: filters.departmentCodes } }, { toDepartment: { in: filters.departmentCodes } }] }
        : {}),
    },
    include: {
      items: { orderBy: { createdAt: 'asc' }, include: { program: PROGRAM_REF } },
      program: PROGRAM_REF,
      parentChallan: { select: { challanNumber: true } },
      issuedBy: PERSON,
      receivedBy: PERSON,
    },
    orderBy: [{ createdAt: 'asc' }, { challanNumber: 'asc' }],
  });
  const { lines, totals } = challanFabricRows(challans);
  const lineFilter = { fabric: filters.fabric, colour: filters.colour, sheet: filters.sheet, design: filters.design };
  const keptLines = lines.filter((l: any) => matchesFilters(l, lineFilter));
  const keptIds = new Set(keptLines.map((l: any) => l.challanId));
  const anyLineFilter = Boolean(filters.fabric || filters.colour);
  // A challan stays when one of its lines matches; with no fabric or colour filter, challans without lines stay too.
  const keptTotals = totals.filter((t: any) => keptIds.has(t.challanId) || (!anyLineFilter && matchesFilters(t, { sheet: filters.sheet, design: filters.design })));
  return { lines: keptLines, totals: keptTotals };
}

// ---- Defective -----------------------------------------------------------------------------------------------

async function defectiveReport(base: Base, filters: FabricStoreFilters) {
  const window = windowOf(filters);
  const [records, headerChallans] = await Promise.all([
    prisma.defectRecord.findMany({
      where: { createdAt: window ?? undefined, ...(filters.defectStatus ? { status: filters.defectStatus } : {}) },
      include: {
        program: PROGRAM_REF,
        challan: {
          select: { challanNumber: true, fromDepartment: true, toDepartment: true, defectiveShelfLocation: true, defectiveUnit: true, fabricUnit: true, receivedBy: PERSON },
        },
        detectedBy: PERSON,
        reworks: { select: { id: true, status: true, outputGoodQuantity: true, outputRejectQuantity: true, createdAt: true, completedAt: true } },
      },
      orderBy: { createdAt: 'asc' },
    }),
    filters.defectStatus
      ? Promise.resolve([])
      : prisma.challan.findMany({
          where: { createdAt: window ?? undefined, defectivePieces: { gt: 0 } },
          include: { items: true, program: PROGRAM_REF, issuedBy: PERSON, createdBy: PERSON, receivedBy: PERSON, _count: { select: { defects: true } } },
          orderBy: { createdAt: 'asc' },
        }),
  ]);
  // A challan whose defect records fall outside the range still has them: its header quantity is not an extra event.
  const challanIdsWithRecords = new Set(
    (
      await prisma.defectRecord.findMany({
        where: { challanId: { in: headerChallans.map((c: any) => c.id) } },
        select: { challanId: true },
      })
    ).map((r) => r.challanId),
  );
  const headers = headerChallans.filter((c: any) => !challanIdsWithRecords.has(c.id));
  const rows = defectRows(records, headers, base.issues).filter((r: any) => matchesFilters(r, filters));
  return { rows, summary: defectSummary(rows, factoryDay) };
}

// ---- Movement history ----------------------------------------------------------------------------------------

async function movementReport(base: Base, filters: FabricStoreFilters) {
  const window = windowOf(filters);
  const documents = new Map<string, any>();
  for (const row of base.inwards) {
    documents.set(`${STOCK_REFERENCE.INWARD}:${row.id}`, { label: `Inward bill ${row.billNo}`, from: row.supplierName || 'Supplier', to: 'STORE', width: row.width || '' });
  }
  for (const c of base.storeChallans) {
    const p = c.program;
    documents.set(`${STOCK_REFERENCE.CHALLAN}:${c.id}`, {
      label: `Challan ${c.challanNumber}`,
      from: c.fromDepartment,
      to: c.toDepartment,
      programId: c.programId,
      programNumber: p?.programNumber,
      serialNo: p?.programSerialNo,
      designNumber: p?.designNumber,
      challanId: c.id,
      challanNumber: c.challanNumber,
    });
  }
  for (const o of base.manualOutwards) {
    documents.set(`${STOCK_REFERENCE.OUTWARD}:${o.id}`, {
      label: `Manual outward ${o.challanNumber || o.itemName}`,
      from: 'STORE',
      to: o.destination || '',
      destination: o.destination || '',
      challanNumber: o.challanNumber || '',
      designNumber: o.designNumber || '',
    });
  }
  const ledgerRows = ledgerMovementRows(
    base.ledger.filter((e) => inWindow(e.createdAt, window)).map((e) => ({ ...e, actorName: e.actor?.fullName || e.actor?.username || '' })),
    documents,
  );

  // Documents recorded before the stock ledger existed still count in stock (the stock book reads them directly).
  // They are listed as movements; their balance before and after was never recorded.
  const legacy: any[] = [];
  for (const row of base.inwards) {
    if (base.postings.has(`${STOCK_REFERENCE.INWARD}:${row.id}`) || !inWindow(row.receivingDate, window)) continue;
    if (!(Number(row.billQty) > 0)) continue;
    legacy.push({
      ...statusEventRow({ id: `inward:${row.id}`, source: 'Inward entry (before the stock ledger)', type: 'Fabric inward', fabricName: row.itemName, colour: row.colour, width: row.width, unit: row.unit, quantity: row.billQty, from: row.supplierName, to: 'STORE', reference: `Inward bill ${row.billNo}`, at: row.createdAt, remarks: row.remarks }),
      stockMovement: true,
    });
  }
  for (const issue of base.issues) {
    if (issue.postedToLedger || !inWindow(issue.issueDate, window)) continue;
    legacy.push({
      ...statusEventRow({ id: `issue:${issue.rowId}`, source: 'Issue document (before the stock ledger)', type: issue.source === 'CHALLAN' ? 'Fabric issue (challan)' : 'Fabric issue (manual outward)', fabricName: issue.fabricName, colour: issue.colour, width: issue.width, unit: issue.unit, quantity: -issue.quantity, from: issue.fromDepartment, to: issue.toDepartment, programId: issue.programId, programNumber: issue.programNumber, serialNo: issue.serialNo, designNumber: issue.designNumber, challanId: issue.challanId, challanNumber: issue.challanNumber, reference: issue.challanNumber ? `Challan ${issue.challanNumber}` : 'Manual outward', performedBy: issue.issuedBy, at: issue.issueRecordedAt, remarks: issue.remarks }),
      stockMovement: true,
    });
  }

  // Status-only events: they change no Fabric Store stock under the current rules.
  const [holdEvents, returns, defects, reworks] = await Promise.all([
    prisma.departmentHoldEvent.findMany({
      where: { createdAt: window ?? undefined },
      include: { hold: { select: { holdNumber: true, departmentCode: true, programId: true, productionSheetNumber: true, serialNumber: true, designNumber: true, challanId: true, challanNumber: true, fabricName: true, colour: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.challan.findMany({
      where: { createdAt: window ?? undefined, toDepartment: { equals: 'STORE', mode: 'insensitive' }, NOT: { fromDepartment: { in: ['PROGRAMMING', 'PROGRAM', 'PROGRAMMER'] } }, status: { notIn: ['DRAFT', 'CANCELLED'] } },
      include: { items: true, program: PROGRAM_REF, createdBy: PERSON },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.defectRecord.findMany({
      where: { createdAt: window ?? undefined },
      include: { program: PROGRAM_REF, challan: { select: { challanNumber: true, fromDepartment: true } }, detectedBy: PERSON },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.reworkTransaction.findMany({
      where: { OR: [{ createdAt: window ?? undefined }, { completedAt: window ?? undefined }] },
      include: { program: PROGRAM_REF, operator: PERSON, defect: { select: { itemDescription: true, uom: true } } },
    }),
  ]);
  const holdLabel: Record<string, string> = { HOLD: 'Hold placed', RELEASE: 'Hold released', CLOSE: 'Hold closed', DECISION: 'Hold decision', DELETE: 'Hold removed (placed by mistake)' };
  const status: any[] = [];
  for (const e of holdEvents) {
    status.push(statusEventRow({ id: e.id, source: 'Department hold (status only)', type: holdLabel[e.action] || `Hold ${e.action}`, fabricName: e.hold.fabricName, colour: e.hold.colour, unit: e.unit, quantity: e.quantity, from: e.hold.departmentCode, to: e.hold.departmentCode, programId: e.hold.programId, programNumber: e.hold.productionSheetNumber, serialNo: e.hold.serialNumber, designNumber: e.hold.designNumber, challanId: e.hold.challanId, challanNumber: e.hold.challanNumber, reference: e.hold.holdNumber, performedBy: e.actorName, at: e.createdAt, remarks: e.remarks }));
  }
  for (const c of returns) {
    const defective = Number(c.defectivePieces) > 0;
    for (const item of c.items.length > 0 ? c.items : [null]) {
      status.push(statusEventRow({ id: `return:${c.id}:${item?.id || 'header'}`, source: 'Challan to Store (status only)', type: defective ? 'Defective fabric to Store shelf' : 'Fabric returned to Store', fabricName: item ? item.fabricCode || item.itemDescription : c.program?.fabricName, colour: item?.colour, width: item?.width, unit: item?.uom || c.fabricUnit, quantity: item ? item.quantity : c.fabricOut ?? c.fabricIn ?? 0, from: c.fromDepartment, to: c.toDepartment, programId: c.programId, programNumber: c.program?.programNumber, serialNo: c.program?.programSerialNo, designNumber: c.program?.designNumber, challanId: c.id, challanNumber: c.challanNumber, reference: `Challan ${c.challanNumber}${c.defectiveShelfLocation ? ` (${c.defectiveShelfLocation})` : ''}`, performedBy: c.createdBy?.fullName || c.createdBy?.username, at: c.createdAt, remarks: 'Not added to Fabric Store stock: under the current stock rules only inward entries add stock.' }));
    }
  }
  for (const d of defects) {
    status.push(statusEventRow({ id: d.id, source: 'Defect record (status only)', type: 'Defect / QC rejection recorded', fabricName: d.itemDescription, unit: d.uom || 'UNKNOWN', quantity: d.quantity, from: d.challan?.fromDepartment || d.departmentCode, to: d.departmentCode, programId: d.programId, programNumber: d.program?.programNumber, serialNo: d.program?.programSerialNo, designNumber: d.program?.designNumber, challanId: d.challanId, challanNumber: d.challan?.challanNumber, reference: d.defectCode, performedBy: d.detectedBy?.fullName || d.detectedBy?.username, at: d.createdAt, remarks: `${d.reason} (status ${d.status})` }));
  }
  for (const w of reworks) {
    const base = { fabricName: w.defect?.itemDescription, unit: w.defect?.uom || 'PCS', from: w.departmentCode, to: w.departmentCode, programId: w.programId, programNumber: w.program?.programNumber, serialNo: w.program?.programSerialNo, designNumber: w.program?.designNumber, reference: `Rework ${w.id} (defect ${w.defectId})`, performedBy: w.operator?.fullName || w.operator?.username };
    if (inWindow(w.createdAt, window)) status.push(statusEventRow({ ...base, id: `rework:${w.id}`, source: 'Rework (status only)', type: 'Rework started', quantity: w.inputQuantity, at: w.createdAt, remarks: `${w.operationName}${w.notes ? ` — ${w.notes}` : ''}` }));
    if (w.completedAt && inWindow(w.completedAt, window)) status.push(statusEventRow({ ...base, id: `rework-done:${w.id}`, source: 'Rework (status only)', type: 'Rework completed', quantity: w.outputGoodQuantity, at: w.completedAt, remarks: `Good ${w.outputGoodQuantity}, rejected ${w.outputRejectQuantity} (status ${w.status})` }));
  }

  let rows = sortMovements([...ledgerRows, ...legacy, ...status]).filter((r: any) => matchesFilters(r, filters));
  if (filters.movement === 'stock') rows = rows.filter((r: any) => r.stockMovement);
  if (filters.movement === 'status') rows = rows.filter((r: any) => !r.stockMovement);
  return { rows, totals: movementTotals(rows) };
}

// ---- Entry point ---------------------------------------------------------------------------------------------

/** The records of one Fabric Store report (or all of them), as plain data. Nothing is written. */
export async function loadFabricStorePayload(kind: FabricStoreReportKind, filters: FabricStoreFilters): Promise<Payload> {
  const base = await loadBase();
  const generatedAt = new Date();
  const out: Payload = { kind, filters, generatedAt };
  const want = (k: FabricStoreReportKind) => kind === k || kind === 'fabric-all';
  if (want('fabric-stock')) out.stock = stockSummary(base, filters);
  if (want('fabric-current')) out.current = await currentStock(base, filters);
  if (want('fabric-inward')) out.inward = inwardRegister(base, filters);
  if (want('fabric-issue')) out.issue = issueRegister(base, filters);
  if (want('fabric-sheet')) out.sheet = await sheetReport(base, filters);
  if (want('fabric-challan')) out.challan = await challanReport(filters);
  if (want('fabric-defective')) out.defective = await defectiveReport(base, filters);
  if (want('fabric-movement')) out.movement = await movementReport(base, filters);
  return out;
}

/** Row counts per report, for the audit record and the on-screen summary. */
export function payloadCounts(payload: Payload) {
  const counts: Record<string, number> = {};
  if (payload.stock) counts.stockRows = payload.stock.rows.length;
  if (payload.current) counts.currentRows = payload.current.rows.length;
  if (payload.inward) counts.inwardRows = payload.inward.rows.length;
  if (payload.issue) {
    counts.issueLines = payload.issue.rows.length;
    counts.issueChallans = new Set(payload.issue.rows.map((r: any) => r.challanId).filter(Boolean)).size;
  }
  if (payload.sheet) counts.sheetFabricRows = payload.sheet.rows.length;
  if (payload.challan) {
    counts.challans = payload.challan.totals.length;
    counts.challanLines = payload.challan.lines.length;
  }
  if (payload.defective) counts.defectEvents = payload.defective.rows.length;
  if (payload.movement) counts.movements = payload.movement.rows.length;
  return counts;
}
