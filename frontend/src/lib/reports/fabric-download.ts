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

export type FabricReportKind = 'fabric-stock' | 'fabric-inward';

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
  if (!data || data.kind !== kind || !Array.isArray(data.rows) || typeof data.fileName !== 'string') {
    throw new Error('The report data was incomplete, so no file was created. Try again.');
  }

  const { bytes } = await deps.buildWorkbook(data);
  const fileName = deps.saveFile(new Blob([bytes as unknown as BlobPart], { type: XLSX_CONTENT_TYPE }), data.fileName);
  return { fileName, via: 'browser' };
}
