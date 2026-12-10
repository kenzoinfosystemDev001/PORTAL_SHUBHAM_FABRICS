import { loadFabricStorePayload, payloadCounts, type FabricStoreFilters, type FabricStoreReportKind } from '@/lib/reports/fabric-store-data';
import { fabricStoreWorkbookBytes } from '@/lib/reports/fabric-store-workbook';

/**
 * Fabric Store reports for the Admin console, built on the server: the records come from fabric-store-data.ts and the
 * workbook from fabric-store-workbook.ts, the same builder the browser uses when the hosted server cannot load ExcelJS.
 * This module loads ExcelJS, so routes import it only when they build a file.
 */

export {
  AS_OF_KINDS,
  FABRIC_STORE_REPORT_KINDS,
  FABRIC_STORE_REPORT_NAMES,
  type FabricStoreFilters,
  type FabricStoreReportKind,
} from '@/lib/reports/fabric-store-data';

/** Builds one Fabric Store workbook (or the all-reports workbook) for the filters. Nothing is written. */
export async function buildFabricStoreReport(kind: FabricStoreReportKind, filters: FabricStoreFilters) {
  const payload = await loadFabricStorePayload(kind, filters);
  const bytes = await fabricStoreWorkbookBytes(payload);
  return { buffer: Buffer.from(bytes), counts: payloadCounts(payload) };
}
