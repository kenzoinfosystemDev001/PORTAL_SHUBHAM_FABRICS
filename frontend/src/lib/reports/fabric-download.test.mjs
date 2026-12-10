// Fallback behaviour for Fabric Store downloads. Run (Node 22.18+ or 23.6+, which load .ts): node --test src/lib/reports/fabric-download.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downloadFabricReport } from './fabric-download.ts';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const FILE = 'Fabric_Stock_Summary_as_of_2026-12-10.xlsx';

const xlsxResponse = () =>
  new Response('PK-zip-bytes', { status: 200, headers: { 'Content-Type': XLSX, 'Content-Disposition': `attachment; filename="${FILE}"` } });
const jsonResponse = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const htmlResponse = (status) => new Response('<html><body>Internal Server Error</body></html>', { status, headers: { 'Content-Type': 'text/html' } });

const dataPayload = {
  kind: 'fabric-stock',
  fileName: FILE,
  generatedAt: '2026-12-10T12:18:00.000Z',
  filters: { fabric: null, colour: null },
  stock: { rows: [{ sNo: 1, fabricName: 'CHANDERI', unit: 'MTR', balance: 9590 }], defectiveStockByUnit: {} },
  counts: { stockRows: 1, rows: 1 },
};

/** Routes each URL to a response: `routes(url)` returns a Response, or null for a network error. */
function harness(routes) {
  const requested = [];
  const saved = [];
  const built = [];
  const deps = {
    fetch: async (url) => {
      requested.push(url);
      return routes(url);
    },
    saveFile: (blob, name) => {
      saved.push({ name, type: blob.type });
      return name;
    },
    buildWorkbook: async (data) => {
      built.push(data);
      return { bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]) };
    },
    warn: () => {},
  };
  return { deps, requested, saved, built };
}

const QUERY = 'from=2026-12-01&to=2026-12-10&departments=ALL&direction=all';

test('server builds the file: one download, no browser build, no data request', async () => {
  const h = harness((url) => (url.startsWith('/api/admin/reports/export') ? xlsxResponse() : assert.fail('unexpected ' + url)));
  const result = await downloadFabricReport('fabric-stock', QUERY, h.deps);
  assert.deepEqual(result, { fileName: FILE, via: 'server' });
  assert.equal(h.saved.length, 1);
  assert.equal(h.built.length, 0);
  assert.equal(h.requested.length, 1);
});

test('HTTP 500 from the server falls back to the browser build from the data route: exactly one .xlsx saved', async () => {
  const h = harness((url) => (url.includes('/reports/export') ? htmlResponse(500) : jsonResponse(200, dataPayload)));
  const result = await downloadFabricReport('fabric-stock', QUERY, h.deps);
  assert.deepEqual(result, { fileName: FILE, via: 'browser' });
  assert.equal(h.built.length, 1);
  assert.equal(h.built[0].kind, 'fabric-stock');
  assert.equal(h.saved.length, 1, 'exactly one download');
  assert.equal(h.saved[0].name, FILE);
  assert.equal(h.saved[0].type, XLSX, 'saved blob is the workbook type, never the HTML error page');
  assert.match(h.requested[1], /\/api\/admin\/reports\/data\?.*kind=fabric-stock/);
});

test('HTTP 503 with an HTML body also falls back', async () => {
  const h = harness((url) => (url.includes('/reports/export') ? htmlResponse(503) : jsonResponse(200, dataPayload)));
  const result = await downloadFabricReport('fabric-stock', QUERY, h.deps);
  assert.equal(result.via, 'browser');
  assert.equal(h.saved.length, 1);
});

test('network error on the export falls back to the browser build', async () => {
  const h = harness((url) => (url.includes('/reports/export') ? null : jsonResponse(200, dataPayload)));
  const result = await downloadFabricReport('fabric-stock', QUERY, h.deps);
  assert.equal(result.via, 'browser');
  assert.equal(h.saved.length, 1);
});

test('a 200 answer that is not a spreadsheet falls back and never saves the HTML', async () => {
  const h = harness((url) => (url.includes('/reports/export') ? htmlResponse(200) : jsonResponse(200, dataPayload)));
  const result = await downloadFabricReport('fabric-stock', QUERY, h.deps);
  assert.equal(result.via, 'browser');
  assert.equal(h.saved[0].type, XLSX);
});

test('403 is a refusal: the message is shown, the fallback does not run, nothing is saved', async () => {
  const h = harness((url) => (url.includes('/reports/export') ? jsonResponse(403, { error: 'Administrator access is required.' }) : assert.fail('no fallback')));
  await assert.rejects(downloadFabricReport('fabric-stock', QUERY, h.deps), /Administrator access is required/);
  assert.equal(h.requested.length, 1, 'the data route is not requested');
  assert.equal(h.saved.length, 0);
});

test('401 is a refusal: no fallback', async () => {
  const h = harness((url) => (url.includes('/reports/export') ? jsonResponse(401, { error: 'Authentication required. Please sign in.' }) : assert.fail('no fallback')));
  await assert.rejects(downloadFabricReport('fabric-inward', QUERY + '&from=2026-01-01', h.deps), /Authentication required/);
  assert.equal(h.saved.length, 0);
});

test('400 (bad filter) is a refusal: no fallback', async () => {
  const h = harness((url) => (url.includes('/reports/export') ? jsonResponse(400, { error: 'Choose a start date and an end date (YYYY-MM-DD).' }) : assert.fail('no fallback')));
  await assert.rejects(downloadFabricReport('fabric-inward', QUERY, h.deps), /start date/);
  assert.equal(h.requested.length, 1);
});

test('both the server and the data route fail: an error is shown and no file is saved', async () => {
  const h = harness((url) => (url.includes('/reports/export') ? htmlResponse(500) : jsonResponse(500, { error: 'The report data could not be loaded. Try again.' })));
  await assert.rejects(downloadFabricReport('fabric-stock', QUERY, h.deps), /could not be loaded/);
  assert.equal(h.saved.length, 0);
  assert.equal(h.built.length, 0);
});

test('data route unreachable (network error) shows an error and saves nothing', async () => {
  const h = harness((url) => (url.includes('/reports/export') ? htmlResponse(500) : null));
  await assert.rejects(downloadFabricReport('fabric-stock', QUERY, h.deps), /network error/);
  assert.equal(h.saved.length, 0);
});

test('incomplete data (no rows) is rejected: no workbook is built and nothing is saved', async () => {
  const broken = { ...dataPayload, stock: { defectiveStockByUnit: {} } };
  const h = harness((url) => (url.includes('/reports/export') ? htmlResponse(500) : jsonResponse(200, broken)));
  await assert.rejects(downloadFabricReport('fabric-stock', QUERY, h.deps), /incomplete/);
  assert.equal(h.built.length, 0);
  assert.equal(h.saved.length, 0);
});

test('data for another report kind is rejected', async () => {
  const h = harness((url) => (url.includes('/reports/export') ? htmlResponse(500) : jsonResponse(200, { ...dataPayload, kind: 'fabric-inward' })));
  await assert.rejects(downloadFabricReport('fabric-stock', QUERY, h.deps), /incomplete/);
  assert.equal(h.saved.length, 0);
});

test('an unnamed server file gets the kind as its name', async () => {
  const h = harness((url) => (url.includes('/reports/export') ? new Response('x', { status: 200, headers: { 'Content-Type': XLSX } }) : null));
  const result = await downloadFabricReport('fabric-inward', QUERY, h.deps);
  assert.equal(result.fileName, 'fabric-inward.xlsx');
});

test('every Fabric Store report, and Download All, falls back the same way', async () => {
  const all = { kind: 'fabric-all', fileName: 'All.xlsx', stock: { rows: [] }, current: { rows: [] }, inward: { rows: [] }, issue: { rows: [] }, sheet: { rows: [] }, challan: { lines: [], totals: [] }, defective: { rows: [] }, movement: { rows: [] } };
  const h = harness((url) => (url.includes('/reports/export') ? htmlResponse(500) : jsonResponse(200, all)));
  const result = await downloadFabricReport('fabric-all', QUERY, h.deps);
  assert.deepEqual(result, { fileName: 'All.xlsx', via: 'browser' });
  const partial = { ...all, movement: undefined };
  const h2 = harness((url) => (url.includes('/reports/export') ? htmlResponse(500) : jsonResponse(200, partial)));
  await assert.rejects(downloadFabricReport('fabric-all', QUERY, h2.deps), /incomplete/);
  assert.equal(h2.saved.length, 0, 'a workbook missing a report is never saved');
});
