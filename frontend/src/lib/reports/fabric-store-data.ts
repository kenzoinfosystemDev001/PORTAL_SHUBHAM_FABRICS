/**
 * Fabric Store report data (server only). Reads the database and returns the rows for one workbook.
 *
 * - Stock Summary balances come from loadFabricStockView, the same calculation as All Stock Balance. Nothing here
 *   sums FabricStockLedger.
 * - The Inward Register lists FabricInward rows. Only rows with a valid unit and a positive quantity are counted in
 *   stock (the rule the stock book uses); other rows are listed and marked "not counted".
 *
 * This module does not load ExcelJS. The workbook is built by fabric-store-workbook.ts, on the server for the export
 * route and in the browser for the fallback.
 */
import { prisma } from '@shubham/database';
import type { Prisma } from '@shubham/database';
import { loadFabricStockView, type StockBucketRow } from '@/lib/fabric-stock/balances';
import { factoryDay, rangeWindow } from './report-dates.mjs';
import { inwardRegisterRows, stockSummaryRows } from './fabric-store-rules.mjs';
import {
  FABRIC_STORE_REPORT_NAMES,
  type FabricStoreData,
  type FabricStoreFilters,
  type FabricStoreReportKind,
  type InwardRegisterRow,
  type StockSummaryRow,
} from './fabric-store-workbook';

type InwardRow = Prisma.FabricInwardGetPayload<object>;

/** Loads the Stock Summary: balances from the shared calculation, plus the inward dates from FabricInward. */
export async function loadStockSummary(filters: FabricStoreFilters) {
  const [view, inwardRows] = await Promise.all([
    loadFabricStockView(prisma),
    prisma.fabricInward.findMany({ orderBy: [{ receivingDate: 'asc' }, { createdAt: 'asc' }] }),
  ]);
  return {
    rows: stockSummaryRows(view.buckets as StockBucketRow[], inwardRows, filters) as StockSummaryRow[],
    defectiveStockByUnit: view.summary.defectiveStockByUnit,
  };
}

/** Loads the Inward Register for the received-date range. */
export async function loadInwardRegister(filters: FabricStoreFilters) {
  if (!filters.range) throw new Error('A date range is required for the inward register.');
  const rows: InwardRow[] = await prisma.fabricInward.findMany({
    where: { receivingDate: rangeWindow(filters.range) },
    orderBy: [{ receivingDate: 'asc' }, { createdAt: 'asc' }],
  });
  return { rows: inwardRegisterRows(rows, filters) as InwardRegisterRow[] };
}

/** The report data for one Fabric Store workbook, ready for JSON or for the workbook builder. */
export async function loadFabricStoreData(kind: FabricStoreReportKind, filters: FabricStoreFilters): Promise<FabricStoreData> {
  const generatedAt = new Date();
  if (kind === 'fabric-stock') {
    const { rows, defectiveStockByUnit } = await loadStockSummary(filters);
    return {
      kind,
      fileName: `${FABRIC_STORE_REPORT_NAMES[kind]}_as_of_${factoryDay(generatedAt)}.xlsx`,
      generatedAt,
      filters,
      rows,
      defectiveStockByUnit,
    };
  }
  if (!filters.range) throw new Error('A date range is required for the inward register.');
  const { rows } = await loadInwardRegister(filters);
  return {
    kind,
    fileName: `${FABRIC_STORE_REPORT_NAMES[kind]}_${filters.range.from}_to_${filters.range.to}.xlsx`,
    generatedAt,
    filters,
    rows,
    defectiveStockByUnit: {},
  };
}
