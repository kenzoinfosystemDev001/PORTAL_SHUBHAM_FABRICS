/**
 * Browser helpers shared by the report downloads. No imports, so they can be tested without a browser.
 */

export const XLSX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * True for a successful response that carries an .xlsx file.
 * @param {Response} res
 */
export function isSpreadsheetResponse(res) {
  return res.ok && (res.headers.get('Content-Type') || '').includes('spreadsheetml');
}

/**
 * True for a refusal (400, 401, 403, 404 and similar). These are never retried with the browser fallback.
 * @param {Response | null} res
 */
export function isRefusal(res) {
  return !!res && res.status >= 400 && res.status < 500;
}

/**
 * Reads a response body as JSON, or returns null when it is not JSON (for example an HTML error page).
 * @param {Response} res
 * @returns {Promise<Record<string, any> | null>}
 */
export async function readJson(res) {
  try {
    return JSON.parse(await res.text());
  } catch {
    return null;
  }
}

/**
 * Starts the browser download of `blob` and returns the file name used.
 * @param {Blob} blob
 * @param {string} fileName
 * @returns {string}
 */
export function saveFile(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return fileName;
}
