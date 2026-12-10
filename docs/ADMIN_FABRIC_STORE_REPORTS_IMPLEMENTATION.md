# Admin Fabric Store Reports: Implementation

Admin Console → Reports → **Fabric Store Reports**. Eight reports, each with its own Excel download, and one
workbook with all of them ("Download All Fabric Store Reports"). Phase 1 (Stock Summary, Inward Register) was
committed in ceb35c6; this document covers the complete section.

No database migration, no schema change and no data change was made. Every report reads existing records only.

## 1. Reports

| # | Report | Kind | Excel file | Sheets |
| --- | --- | --- | --- | --- |
| 1 | Fabric Stock Summary | `fabric-stock` | `Fabric_Stock_Summary_as_of_<date>.xlsx` | Stock Summary |
| 2 | Fabric Inward Register | `fabric-inward` | `Fabric_Inward_Register_<from>_to_<to>.xlsx` | Inward Register |
| 3 | Fabric Issue & Consumption | `fabric-issue` | `Fabric_Issue_and_Consumption_<from>_to_<to>.xlsx` | Issue Register, Consumption Register, Challans per Sheet & Fabric, Sheet Issue Totals |
| 4 | Production Sheet-wise Fabric | `fabric-sheet` | `Fabric_by_Production_Sheet_<from>_to_<to>.xlsx` | Sheet-wise Fabric, Sheet Components, Sheet Fabric Issues |
| 5 | Challan-wise Fabric | `fabric-challan` | `Fabric_by_Challan_<from>_to_<to>.xlsx` | Challan-wise Fabric, Challan Totals |
| 6 | Defective Fabric | `fabric-defective` | `Defective_Fabric_<from>_to_<to>.xlsx` | Defective Fabric, Defect Summary |
| 7 | Fabric Movement & Transaction History | `fabric-movement` | `Fabric_Movement_History_<from>_to_<to>.xlsx` | Movement History |
| 8 | Current Stock Position | `fabric-current` | `Fabric_Current_Stock_Position_as_of_<date>.xlsx` | Current Stock, Open Holds |
| – | All of the above | `fabric-all` | `All_Fabric_Store_Reports_<from>_to_<to>.xlsx` | every sheet above |

Every sheet has: company and report title (row 1), the filters used (row 2), generated time (row 3), a note (row 4),
a frozen header row with auto-filter (row 5), real Excel dates (`dd-mm-yyyy`, `dd-mm-yyyy hh:mm`), quantities as
`#,##0.00`, and totals with MTR and PCS on separate lines under their own columns.

## 2. Data sources (existing schema only)

| Source | Used for |
| --- | --- |
| `loadFabricStockView` (`lib/fabric-stock/balances.ts`) | All balances. The same calculation as Inventory → All Stock Balance |
| `FabricInward` | Inward register; inward side of stock |
| `StockLedgerEntry` (department STORE) | Issue times, posting actor, movement history (balance before/after), returns to stock |
| `Challan` + `ChallanItem` (Fabric Store outward, `storeOutwardChallanWhere`) | Issues; challans not yet posted to the ledger |
| `Challan` + `ChallanItem` (all departments) | Challan-wise report |
| `FabricOutward` | Legacy manual outwards before the ledger |
| `Program`, `ProgramFabric`, program components (`sheetParts`) | Production sheet requirements and components |
| `DefectRecord`, challan defective quantity, `ReworkTransaction` | Defective report |
| `DepartmentHold` and its events | Open holds, status-only movement events |

Joins are always by ID: challan line → `programId` (else the challan's `programId`) → Program. Design numbers are
printed but never used to join. A manual outward with a typed design number is not linked to any sheet.

No second stock ledger was created and `FabricStockLedger` (roll / batch) is not used, as in Phase 1.

## 3. Calculation per report

**Stock Summary.** One row per bucket (fabric, type, colour, unit) from the shared view. Total inward, total issued
(net of ledger corrections), returned to stock (positive non-inward ledger postings for the bucket), available
stock, in/out-of-stock status, inward entries, widths on inward, last inward and last transaction. As of download.

**Current Stock Position.** Buckets with stock, available MTR and PCS in separate columns, totals by fabric type, and
open department holds (status only: a hold does not change stock).

**Inward Register.** FabricInward rows whose received date is in the range. Recorded By is the actor of the ledger
posting for that inward (FabricInward has no "received by" field). Ledger corrections posted for the inward are
counted and listed. Uncounted rows (bad unit, zero quantity) are shown and marked.

**Issue & Consumption.** One row per Store outward challan line (quantities exactly as the stock book counts them,
`challanStockLines`), plus pre-ledger manual outwards. Draft and cancelled challans are excluded. The issue is in the
range when its issue date is. Issued MTR / PCS / other units in separate columns. **Consumed / Cut is "Not recorded"**:
the MES has no cutting or consumption record, so nothing is inferred from issues. The Consumption Register sheet says
so and is empty. Challans per Sheet & Fabric counts each challan once per sheet and fabric, however many lines it has.

**Production Sheet-wise.** Sheets created in the range, and sheets with fabric issued in the range. For each sheet and
required fabric (`ProgramFabric`): required quantity, issued quantity in the same unit, still to issue, challans, first
and last issue, departments, status (Not issued / Partly issued / Fully issued / Issued more than required). Figures
are the sheet's whole history, so they do not change with where the range cuts. Two sheets with the same design
number stay separate rows.

**Challan-wise.** Every challan line, all departments, created in the range, not draft or cancelled. Challan Totals
has one row per challan; a challan-level defective quantity appears there once and never per line.

**Defective.** DefectRecord rows, plus challan-header defective quantities for challans with no DefectRecord (so a
defect is not counted twice). Reporting department = the record's department; source department = the department
that sent the challan. Rework is shown as references and status; it never adds quantity. Summary by department, by
fabric and most frequent fabrics.

**Movement History.** Every STORE stock-ledger posting (inward, issue, correction, removal, return), with stock before
(= balance after − movement) and stock after as recorded by the ledger. Before-ledger documents are listed with
"Record source: before the stock ledger" and no balance. Status-only events (holds, returns to the Store, defects,
rework) are listed with "Changes Stock: No" and never enter the totals.

## 4. Dates and times

| Report | Date that decides the range |
| --- | --- |
| Inward Register | `receivingDate` (received date) |
| Issue / Sheet issues | challan `issuedDate` |
| Production Sheet-wise | `programDate` (sheet created) or an issue in the range |
| Challan-wise | challan `createdAt` (the date the MES shows) |
| Defective | defect `createdAt` |
| Movement History | ledger posting `createdAt` (or the document time for pre-ledger rows) |
| Stock Summary, Current Stock | none: as of the download |

Factory time is UTC+05:30. The range includes both dates and may be at most 366 days. A challan `issuedDate` has no
time of day, so the issue time is the first stock-ledger posting for the challan; a challan saved before the ledger
existed uses its save time and the "Time Source" column says so. No time is invented.

## 5. Filters

From the Reports panel: date range, department(s), specific challan. In the Fabric Store section: fabric, colour,
production sheet / serial number, design number, movement type (all / stock movements / status-only), defect status,
stock status (in / out). Text filters are case-insensitive partial matches. Each sheet's row 2 lists the filters used.

## 6. API and authorization

- `GET /api/admin/reports/export?kind=fabric-…&from&to[&filters]` builds the .xlsx on the server (ExcelJS loaded
  lazily inside the request).
- `GET /api/admin/reports/data?kind=fabric-…&from&to[&filters]` returns the records as JSON for the browser to build
  the file (the same route the Production and Challan reports use for their fallback). Audited like an export.
- `GET /api/admin/reports/fabric-store?kind=…` returns record counts for the screen (not an export, no audit).

All three require an Administrator (`requireUser(request, { admin: true })`): 401 without a session, 403 for a
non-administrator. Requests are validated by `parseFabricStoreRequest` (unknown kind, missing or reversed dates, range
over 366 days, bad challan number or filter value → 400). Every download (server or browser) is written to the audit
log as `REPORT_EXPORTED` with the filters and counts, or `REPORT_EXPORT_FAILED`. Responses are `no-store`. No
credentials or storage URLs are returned.

**Browser fallback.** The hosted (Amplify) server fails to load ExcelJS and answered with an HTML 500
("The Excel report could not be created"). The section now tries the server first; on a 5xx, a network error or a
non-spreadsheet answer it fetches the JSON records and builds the identical workbook in the browser
(`fabric-store-workbook.ts`). A 4xx (bad filter, signed out) shows the server's message instead. The logic is the
shared `downloadFabricReport` (`lib/reports/fabric-download.ts`, from main commit c702edb), widened to all nine kinds.
It refuses data that is missing any report section (`isCompleteFabricStoreData`), so a partial file is never saved.

## 7. Files

New:
- `frontend/src/lib/reports/fabric-store-movements.mjs`: pure rules for issues, sheets, challans, defects, movements.
- `frontend/src/lib/reports/fabric-store-data.ts`: database loaders and the report payloads (no ExcelJS).
- `frontend/src/lib/reports/fabric-store-workbook.ts`: the workbook builder, shared by server and browser.
- `frontend/src/lib/reports/fabric-store-request.ts`: request parsing, file names, audit details.
- `frontend/src/app/api/admin/reports/fabric-store/route.ts`: record counts for the screen.
- `frontend/src/lib/reports/fabric-store-movements.test.mjs`: rule tests.

Changed:
- `frontend/src/lib/reports/fabric-download.ts` (from c702edb): all nine kinds; completeness check; `payloadCounts`.
- `frontend/src/app/api/admin/reports/data/route.ts` (Fabric Store branch from c702edb): all nine kinds, shared parser.
- `frontend/src/lib/reports/fabric-download.test.mjs`, `fabric-store-workbook.test.mjs` (from c702edb): updated to the
  eight-report data and column layout; each original check kept; Download All checks added.
- `frontend/src/lib/reports/fabric-store-report.ts`: now a thin server wrapper over data + workbook.
- `frontend/src/app/api/admin/reports/export/route.ts`: all nine Fabric Store kinds through the shared parser.
- `frontend/src/components/reports/FabricStoreReports.tsx`: eight reports, Download All, filters, counts, fallback.
- `frontend/src/lib/reports/fabric-store-rules.mjs`: stock rows carry their bucket key.
- `frontend/src/lib/fabric-stock-ledger.ts`: `storeOutwardChallanWhere` exported (unchanged logic).
- `.gitignore`: one more narrow exception, for `fabric-store-movements.test.mjs`.

Unchanged: the Production Sheets, Challans and Complete reports, their date filters, department workflow, stock
calculation rules, the All Stock Balance route.

## 8. Verification (2026-12-10, local portal on the live database, read-only)

| Check | Result |
| --- | --- |
| Automated tests (four files, see below) | PASS: 45 of 45 |
| TypeScript (`tsc --noEmit`) | PASS |
| Production build (`next build`) | PASS: exit 0 |
| Server export, all nine kinds | PASS: HTTP 200, valid .xlsx, correct file names |
| Request without dates for a range report | PASS: 400 "Choose a start date and an end date" |
| Excel read-back (Download All) | PASS: every sheet present, frozen header, auto-filter, MTR/PCS totals |
| Admin screen counts | PASS: shown for every report |
| Browser fallback with the server export forced to fail (HTML 500) | PASS: all eight reports and Download All downloaded, built in the browser, within a few bytes of the server files |

Live reconciliation: one bucket (CHANDERI, UNDYED, KORA, MTR). Inward 10,000, issued 410, available 9,590 in the
Stock Summary, Current Stock and the shared view. The Issue Register totals 410 MTR (challans 13: 320, 456: 60,
679: 30), equal to the three STORE ledger ISSUE postings, whose balance-after runs 9,680 → 9,620 → 9,590 in the
Movement History. Challan 13 has eight lines and is counted as one challan.

Tests: `fabric-download.test.mjs` (14), `fabric-store-workbook.test.mjs` (8), `fabric-store-rules.test.mjs` (8),
`fabric-store-movements.test.mjs` (15). The first two import `.ts` files, so `node --test` needs Node 22.18+ or
23.6+; on Node 20 they were run after transpiling with the project's TypeScript.

After merging main (c702edb) the checks above were repeated: every kind through `/export` and `/data` (200, same
counts), 401 for all three routes without a session, Production / Challans / Complete exports and data still 200,
and in the browser, with `/export` forced to answer an HTML 500, all eight reports, Download All and the existing
Production Sheets download were built in the browser and saved.

## 9. Limitations (need a decision or a schema change)

- **Cutting / consumption is not recorded anywhere.** Recording it needs a new table and screens; not done without
  approval. Reports show issued quantity only and label consumption "Not recorded".
- **Returns to the Store are not added to stock** under the current stock rules. They are listed as status events.
- **Defects are not linked to a fabric bucket**, so defective stock cannot be split by fabric in the balances.
- **Challan issue date has no time**; the ledger posting time is used (section 4).
- **FabricInward has no "received by"**; the ledger posting actor is shown as Recorded By.
- **No opening stock** is stored.
- **On screen, only counts are shown**; the rows are in the Excel files.
- **Range:** at most 366 days per download.

## 10. Manual checks still needed

1. After deployment, download each report from the hosted Admin Console (the hosted server is expected to use the
   browser fallback).
2. Open the workbooks in Excel desktop (they were read back with a library).
3. Sign in as a non-administrator and confirm the two routes return 403.
4. Compare the Stock Summary with Inventory → All Stock Balance on screen.
