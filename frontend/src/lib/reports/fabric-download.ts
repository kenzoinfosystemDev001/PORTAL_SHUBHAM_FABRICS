/**
 * Downloads a Fabric Store workbook: the server builds it first; the browser builds it from the same authorized data
 * only when the server fails with a server error (HTTP 5xx, a network error, or a non-spreadsheet answer).
 *
 * Refusals (400, 401, 403, 404) are reported as they are and never trigger the fallback. No file is saved unless it
 * was built from a complete data response, so an HTML error page can never be saved as an .xlsx.
 *
 * The network and save functions are passed in, so the fallback can be tested without a browser.
 */
import { XLSX_CONTENT_TYPE, isRefusal, isSpreadsheetResponse, readJson } from './browser-download.mjs';

export type FabricReportKind =
  | 'fabric-stock'
  | 'fabric-current'
  | 'fabric-inward'
  | 'fabric-issue'
  | 'fabric-sheet'
  | 'fabric-challan'
  | 'fabric-defective'
  | 'fabric-movement'
  | 'fabric-all';

/** The sections of the report data each kind must carry, and the list in each section that must be an array. */
export const FABRIC_STORE_SECTIONS: Record<FabricReportKind, Array<[section: string, list: string]>> = {
  'fabric-stock': [['stock', 'rows']],
  'fabric-current': [['current', 'rows']],
  'fabric-inward': [['inward', 'rows']],
  'fabric-issue': [['issue', 'rows']],
  'fabric-sheet': [['sheet', 'rows']],
  'fabric-challan': [['challan', 'lines'], ['challan', 'totals']],
  'fabric-defective': [['defective', 'rows']],
  'fabric-movement': [['movement', 'rows']],
  'fabric-all': [],
};
FABRIC_STORE_SECTIONS['fabric-all'] = (Object.keys(FABRIC_STORE_SECTIONS) as FabricReportKind[])
  .filter((k) => k !== 'fabric-all')
  .flatMap((k) => FABRIC_STORE_SECTIONS[k]);

/** True when `data` is complete report data for `kind` (every section present, every list an array). */
export function isCompleteFabricStoreData(data: any, kind?: string): boolean {
  if (!data || typeof data !== 'object' || !(data.kind in FABRIC_STORE_SECTIONS)) return false;
  if (kind && data.kind !== kind) return false;
  return FABRIC_STORE_SECTIONS[data.kind as FabricReportKind].every(([section, list]) => Array.isArray(data[section]?.[list]));
}

/** Row counts per report, for the audit record and the on-screen summary. `rows` is the sum of them. */
export function payloadCounts(payload: Record<string, any>) {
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
  counts.rows = Object.values(counts).reduce((s, n) => s + n, 0);
  return counts;
}

export interface FabricDownloadDeps {
  /** Resolves to the response, or null when the request could not be made at all. */
  fetch: (url: string) => Promise<Response | null>;
  /** Saves the file and returns the name used. */
  saveFile: (blob: Blob, fileName: string) => string;
  /** Builds the workbook bytes from the data route's JSON. */
  buildWorkbook: (data: Record<string, any>) => Promise<{ bytes: Uint8Array }>;
  /** Optional log line for the fallback (the browser console in the app). */
  warn?: (message: string) => void;
}

export interface FabricDownloadResult {
  fileName: string;
  via: 'server' | 'browser';
}

/** `query` holds the filters already in the Reports panel (from, to, ...), without `kind`. */
export async function downloadFabricReport(kind: FabricReportKind, query: string, deps: FabricDownloadDeps): Promise<FabricDownloadResult> {
  const exportRes = await deps.fetch(`/api/admin/reports/export?${query}&kind=${kind}`);

  if (exportRes && isSpreadsheetResponse(exportRes)) {
    const named = /filename="([^"]+)"/.exec(exportRes.headers.get('Content-Disposition') || '');
    const fileName = deps.saveFile(await exportRes.blob(), named?.[1] || `${kind}.xlsx`);
    return { fileName, via: 'server' };
  }

  if (isRefusal(exportRes)) {
    const data = await readJson(exportRes as Response);
    throw new Error(data?.error || 'The Excel report could not be created.');
  }

  // A server failure: 5xx, a network error, or an answer that is not a spreadsheet.
  const reason = exportRes ? `HTTP ${exportRes.status}` : 'a network error';
  deps.warn?.(`Fabric Store export: the server answered ${reason}; building the file in the browser.`);

  const dataRes = await deps.fetch(`/api/admin/reports/data?${query}&kind=${kind}`);
  if (!dataRes || !dataRes.ok) {
    const data = dataRes ? await readJson(dataRes) : null;
    const status = dataRes ? `HTTP ${dataRes.status}` : 'a network error';
    throw new Error(data?.error || `The report data could not be loaded (server answered ${status}). Try again in a minute.`);
  }

  const data = await readJson(dataRes);
  if (!isCompleteFabricStoreData(data, kind) || typeof data?.fileName !== 'string') {
    throw new Error('The report data was incomplete, so no file was created. Try again.');
  }

  const { bytes } = await deps.buildWorkbook(data);
  const fileName = deps.saveFile(new Blob([bytes as unknown as BlobPart], { type: XLSX_CONTENT_TYPE }), data.fileName);
  return { fileName, via: 'browser' };
}
