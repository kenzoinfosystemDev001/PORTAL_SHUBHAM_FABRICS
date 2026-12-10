# Admin Reports: Excel Export HTTP 500 and Browser Fallback

> **Update (merge with the eight Fabric Store reports):** the Fabric Store fallback described here now covers all nine
> Fabric Store kinds. `fabric-download.ts` and the `/api/admin/reports/data` Fabric Store branch were widened, the data
> layout changed to one section per report, and the two test files were updated to match (45 tests pass). See
> docs/ADMIN_FABRIC_STORE_REPORTS_IMPLEMENTATION.md sections 6 and 8. The rest of this report is unchanged.

Status: implemented and verified locally. **Not committed, not pushed, not deployed.** The hosted AWS Amplify
failure is not confirmed (see section 2).

## Verification levels used below

- **Automated:** `node --test` runs in this repository (28 tests, all passing).
- **Local, live data:** the real route code run against the live database, read-only. Authentication and the
  audit write were replaced by stubs in a test harness only. Nothing was written to the database.
- **Local, real auth:** the real authentication code, with no session cookie.
- **Hosted:** not verified. No access to AWS Amplify or CloudWatch from this environment.

## 1. Existing architecture (before this change)

Frontend button → `GET /api/admin/reports/export?kind=production|challans|complete&...` (server builds the
.xlsx with ExcelJS) → on a server failure, `ReportPanel.tsx` `download()` calls
`GET /api/admin/reports/data?kind=...` (JSON records, same filters, same audit record) and builds the identical
workbook in the browser with `lib/reports/assemble-report.ts` (`buildReportInBrowser`).

Failures that trigger the fallback: any response that is not a spreadsheet and not a 4xx (so a 500, a 503, a
network error, or an HTML page). A 4xx (refusal, bad filter, not signed in) is shown as an error and never retried.

The Fabric Store downloads (`FabricStoreReports.tsx`) had no fallback and showed the error.

## 2. Hosted failure: investigation

- Commit `635ec04` (Sujal Kumar) records that on the hosted server every route that loads ExcelJS returned a bare
  HTML 500. The exception text was not captured.
- The route trace written by the build (`route.js.nft.json`) lists ExcelJS and its dependencies (`archiver`,
  `jszip`, `unzipper`, `saxes`, `fast-csv`, `@fast-csv/*`, and so on). The packages are included in the output.
- `next.config.mjs` lists `exceljs` in `serverExternalPackages`, so ExcelJS is required at run time from
  `node_modules`, not bundled.
- `outputFileTracingIncludes` uses paths relative to `frontend/` (`./node_modules/...`). Under the repository's npm
  workspace install (`npm ci` at the root, see `amplify.yml`), the packages are hoisted to the root `node_modules`,
  so those include globs match nothing locally. Tracing still picks up the packages, so this does not explain the
  failure by itself.
- `amplify.yml` installs with Node 22; this environment runs Node 24. Not tested on Node 22.

**Conclusion:** the hosted exception is **unconfirmed**. Candidate causes above are not verified. A fix that
depends on one of them would be a guess, so none was made. The fallback below does not depend on ExcelJS on the
server.

## 3. Workbook builders separated from the database

- `lib/reports/fabric-store-workbook.ts` (new, browser-safe): types, column layouts, formats, totals and both
  workbook builders. Imports only ExcelJS and pure helpers. No Prisma, no authentication code.
- `lib/reports/fabric-store-data.ts` (new, server only): the two database loaders
  (`loadStockSummary` on the shared `loadFabricStockView`, and `loadInwardRegister`) and `loadFabricStoreData`.
  It does not import ExcelJS.
- `lib/reports/fabric-store-report.ts` (removed): replaced by the two modules above. No other file imported it.

Workbook layouts and column order are unchanged. The builders now return bytes (`writeBuffer`) instead of a Node
`Buffer`, so they run in the browser.

## 4. Fallback implementation

- `lib/reports/browser-download.mjs` (new, pure): `isSpreadsheetResponse`, `isRefusal`, `readJson`, `saveFile`,
  `XLSX_CONTENT_TYPE`. `ReportPanel.tsx` now imports `readJson` and `saveFile` from here instead of defining them.
- `lib/reports/fabric-download.ts` (new): `downloadFabricReport(kind, query, deps)`.
  1. Calls the export route. A spreadsheet response is saved once (`via: 'server'`).
  2. A 4xx is a refusal: its message is shown, the fallback does not run, nothing is saved.
  3. Otherwise (5xx, network error, or a non-spreadsheet answer) it calls the data route. A failure there shows an
     error. A response that is not complete (no rows, wrong kind, no file name) is rejected and nothing is saved.
  4. Builds the workbook from that data in the browser and saves it once (`via: 'browser'`).
- `FabricStoreReports.tsx`: uses `downloadFabricReport`. The success message says when the file was built in the
  browser. Errors are shown; no success is shown on failure.
- `/api/admin/reports/data` (existing route): new Fabric Store branch, placed before the shared parser (same order as
  the export route). It returns the same rows, filters and audit record. The route does not call ExcelJS (checked in
  the build output: no call to the ExcelJS module from this route).

Authorization: both routes call `requireUser(..., { admin: true })` first. The browser fallback sends the same
session cookie; nothing is exposed without a session. No public endpoint was added.

Stock calculation: the data comes from `loadFabricStockView` (`lib/fabric-stock/balances.ts`). The browser
does not calculate balances.

## 5. Export actions

| Action | Server export | Browser fallback | Verified |
| --- | --- | --- | --- |
| Production Sheets (Excel) | existing, unchanged | existing (`ReportPanel`) | local, live: export 200 (earlier run); data route 200 |
| Challans (Excel) | existing, unchanged | existing (`ReportPanel`) | local, live: export 200, valid XLSX (72,539 bytes); data route 200 |
| Download All Reports (Excel), kind `complete` | existing, unchanged | existing (`ReportPanel`) | local, live: export 200, valid XLSX (95,136 bytes); data route 200 |
| Fabric Stock Summary (Excel) | new Fabric branch | new (`FabricStoreReports`) | local, live: export 200 (all, filtered, no-match); data route 200; browser-built file identical to server file |
| Fabric Inward Register (Excel) | new Fabric branch | new (`FabricStoreReports`) | local, live: export 200; data route 200; browser-built file identical to server file |

"Identical" means the cell values of the server-built and browser-built workbooks were compared after reading both
back: identical for both Fabric reports.

Production Sheets and Challans are not changed by this work except that `ReportPanel` now imports the two helpers.
Their fallback code path is unchanged. Their data route branch is unchanged.

## 6. Authorization

| Check | Result |
| --- | --- |
| No session, real authentication: all three kinds, export and data | 401 (verified locally) |
| Signed-in non-administrator | Not run live. The code returns 403 (`requireUser` with `admin: true`). Needs a non-administrator login to confirm |

## 7. Automated tests

Run with `node --test` on the three test files (the first two are new):

| File | Tests | Result |
| --- | --- | --- |
| `lib/reports/fabric-download.test.mjs` | 13 | pass: server success (one save, no fallback); HTTP 500 falls back and saves one `.xlsx`; HTTP 503 with HTML body; network error; 200 HTML answer; 403, 401 and 400 are refusals with no fallback; both fail, nothing saved; data route unreachable; incomplete data; wrong kind; unnamed file |
| `lib/reports/fabric-store-workbook.test.mjs` | 7 | pass: stock sheet headings, MTR/PCS rows and totals, defective block; factory-time date; empty report; `Date` and string `generatedAt`; inward headings, counted and uncounted rows, totals for counted rows only; date cell; invalid data rejected |
| `lib/reports/fabric-store-rules.test.mjs` (existing) | 8 | pass |

Total: 28 of 28 pass.

Not covered by automated tests: a real browser click, the React component, and the existing Production and Challan
fallback (the `ReportPanel` code path is unchanged).

## 8. Build and type checks

- `tsc --noEmit`: exit 0, zero errors (after all changes).
- `next build`: exit 0 (after all changes).

## 9. Files changed (on branch `fabric-export-fallback`, uncommitted)

Modified:
- `frontend/src/app/api/admin/reports/export/route.ts`: Fabric branch uses `fabric-store-data` and
  `fabric-store-workbook`; ExcelJS is loaded only for Fabric downloads.
- `frontend/src/app/api/admin/reports/data/route.ts`: Fabric branch (JSON).
- `frontend/src/components/reports/FabricStoreReports.tsx`: uses `downloadFabricReport`.
- `frontend/src/components/reports/ReportPanel.tsx`: imports `readJson` and `saveFile`; local copies removed.

Removed:
- `frontend/src/lib/reports/fabric-store-report.ts`.

New:
- `frontend/src/lib/reports/browser-download.mjs`
- `frontend/src/lib/reports/fabric-download.ts`
- `frontend/src/lib/reports/fabric-store-data.ts`
- `frontend/src/lib/reports/fabric-store-workbook.ts`
- `frontend/src/lib/reports/fabric-download.test.mjs` (git-ignored by `*.test.*`; see section 11)
- `frontend/src/lib/reports/fabric-store-workbook.test.mjs` (git-ignored by `*.test.*`; see section 11)
- `docs/ADMIN_REPORTS_EXCEL_EXPORT_500_FIX_REPORT.md` (this file)

Not touched: stock accounting, Prisma schema, migrations, `next.config.mjs`, `amplify.yml`, the `.gitignore`
exception from the previous commit, and the uncommitted work in the main checkout (`excel-individual-removal`).

## 10. Remaining verification steps (hosted)

1. Deploy `fabric-export-fallback` to a preview or to `main` after approval, then redeploy Amplify.
2. Open Admin Console → Reports on the hosted site. Download each of the five files and open each in Excel.
3. Confirm that, if the server returns 500, the browser fallback saves the file and the console shows the
   "building the file in the browser" line.
4. Capture the hosted server exception from CloudWatch for `/api/admin/reports/export` (if the server still fails).
   This would confirm or rule out the candidate causes in section 2.
5. Sign in with a non-administrator account and confirm both endpoints return 403.

## 11. Limitations

- The hosted root cause is not confirmed. The fallback removes the user-visible failure of the Fabric downloads and
  does not depend on ExcelJS on the server. The Production and Challan downloads already had this fallback.
- The browser fallback path is tested with a simulated 500 and with the same builder output, not in a real browser.
- The two new test files are git-ignored by the repository's `*.test.*` rule. Committing them needs an explicit
  decision, as with the earlier rule test (one narrow `.gitignore` exception exists for that file only).
