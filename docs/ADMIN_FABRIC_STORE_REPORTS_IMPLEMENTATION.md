# Admin Fabric Store Reports: Phase 1 Implementation

Scope: Phase 1 only. Fabric Stock Summary and Fabric Inward Register, with individual Excel downloads, in
Admin Console → Reports. Phases 2 to 4 (challan-wise, production-sheet-wise, defective, movement history, cutting
and consumption) are not started.

## 1. Stock source

The balances are the same calculation that **Inventory → All Stock Balance** shows, which is `GET
/api/fabric-store/total-stock`. That calculation now lives in one shared service,
`frontend/src/lib/fabric-stock/balances.ts` (`loadFabricStockView`). Both the All Stock Balance route and the Admin
report call it, so the two cannot drift apart.

Data sources, as the existing calculation uses them:

| Source | Used for |
| --- | --- |
| `FabricInward` | Received stock (`loadStockBook`, inward rows, quantity `billQty`) |
| `StockLedgerEntry` (department STORE, references CHALLAN / FABRIC_OUTWARD) | Posted issues and corrections |
| Fabric Store challans (`storeOutwardChallanWhere`) | Outward register; challan lines not yet posted |
| `FabricOutward` (legacy manual outwards) | Outward register; rows not mirrored by a challan |
| `DefectRecord` (department STORE, status OPEN) and defective-return challans | Store defective stock, by unit |

`FabricStockLedger` is **not** used for balances. Phase 1 does not sum it.

Rules applied (unchanged from the existing calculation):
- Stock is kept per bucket: fabric name, fabric type, colour and unit. MTR and PCS are never added together.
- Balance = total inward − total outward, floored at zero for display. A negative value is shown as `shortfall`.
- Inward rows count only with a valid unit (MTR or PCS) and a positive quantity.

## 2. Report calculation

**Stock Summary** (`lib/reports/fabric-store-report.ts`, `loadStockSummary`):
- Rows: one per bucket from the shared view, filtered by fabric and colour (case-insensitive, partial match).
- Totals: MTR and PCS separately, over the filtered rows (`unitTotals`).
- Last inward date: the latest counted FabricInward row for the bucket, by received date (`receivingDate`), then by
  saved time (`createdAt`).
- Last transaction: the bucket's last activity from the shared view.
- Width: the distinct widths recorded on counted inward rows of the bucket. Width is not part of the stock key, so a
  bucket can list several widths.
- Store defective stock: shown as a separate block, by unit. It is not split by fabric (see limitations).
- As of: the time of download. The date range does not apply to the Stock Summary.

**Inward Register** (`loadInwardRegister`):
- Rows: FabricInward rows whose `receivingDate` falls in the selected range (`rangeWindow`, factory time).
- The range is checked by the shared date rule (`validateRange`): both dates are required, start must not be after
  end, and the range may be at most 366 days. A longer history needs more than one download.
- Filtered by fabric and colour. Sorted oldest received first; each entry keeps its own row and S.No.
- Each row shows whether it is counted in stock. Uncounted rows (invalid unit or zero quantity) are listed, not hidden.
- Totals: MTR and PCS separately, counted rows only.

## 3. Dates and times

- Received date: `receivingDate`, shown as the inward date. It carries no time of day.
- Recorded time: `createdAt`, when the inward record was saved. This is the only time the system stores for an inward.
- Last transaction time: the time of the latest ledger or challan activity in the shared view.
- Excel and the screen use factory time (UTC+05:30, `FACTORY_OFFSET_MINUTES`).
- No historical times are created or inferred.

## 4. Excel workbooks

- `Fabric_Stock_Summary_as_of_<YYYY-MM-DD>.xlsx`: sheet "Stock Summary". Title, filter line, generated time, frozen
  header row, auto-filter, MTR and PCS totals, and the store defective block.
- `Fabric_Inward_Register_<from>_to_<to>.xlsx`: sheet "Inward Register". Title, filter line (including the received
  range), generated time, frozen header row, auto-filter, MTR and PCS totals of counted rows.
- Dates are real Excel dates with formats `dd-mm-yyyy` and `dd-mm-yyyy hh:mm`. Quantities use `#,##0.00`.

Downloads are generated on the server by `GET /api/admin/reports/export?kind=fabric-stock|fabric-inward[&from&to]
[&fabric][&colour]`. Each download is written to the audit log (`REPORT_EXPORTED`, or `REPORT_EXPORT_FAILED`).

## 5. Authorization and request handling

The export route first requires an Administrator (`requireUser(..., { admin: true })`), as the existing report exports
do. Unauthenticated requests get 401; a signed-in non-administrator gets 403 from the same check.

The Fabric Store kinds are dispatched **before** the shared report-request parser. That parser only accepts the
production, challans and complete kinds and requires a date range; running it first returned 400 for both Fabric Store
kinds. This was found during verification and fixed before this document was updated.

The Fabric Store section is rendered only in the Admin Console (`allowDepartmentChoice`). The `total-stock` route is
unchanged in its access rule (STORE or PROGRAMMING).

## 6. Files changed

New:
- `frontend/src/lib/fabric-stock/balances.ts`: shared stock view (moved from the All Stock Balance route).
- `frontend/src/lib/reports/fabric-store-rules.mjs`: pure report rules.
- `frontend/src/lib/reports/fabric-store-report.ts`: loaders and Excel builders.
- `frontend/src/components/reports/FabricStoreReports.tsx`: Admin Console section.
- `frontend/src/lib/reports/fabric-store-rules.test.mjs`: rule tests.
- `docs/ADMIN_FABRIC_STORE_REPORTS_IMPLEMENTATION.md`: this file.

Changed:
- `frontend/src/app/api/fabric-store/total-stock/route.ts`: GET now calls the shared view. Its response is unchanged
  (verified, section 7). DELETE handler unchanged.
- `frontend/src/app/api/admin/reports/export/route.ts`: two Fabric Store kinds added, dispatched first (section 5).
  Existing kinds unchanged.
- `frontend/src/components/reports/ReportPanel.tsx`: renders the Fabric Store section for Administrators.
- `.gitignore`: one narrow exception that re-includes `frontend/src/lib/reports/fabric-store-rules.test.mjs`. The
  repository ignores `*.test.*` and `*.spec.*` by design ("Strict Prohibition on Testing"); this file is the only
  exception.

## 7. Verification (2026-12-10)

All checks below ran against the live database, read-only. Nothing was written: the export route's audit call was
replaced by a console print in the harness, and authentication was stubbed for the route harness only.

| Check | Result |
| --- | --- |
| Rule tests (`fabric-store-rules.test.mjs`) | PASS: 8 of 8 |
| TypeScript (`tsc --noEmit`) | PASS: exit 0 (after the route fix) |
| Production build (`next build`) | PASS earlier, before the route fix. **Not re-run after the fix** |
| Lint | NOT RUN: the project has no ESLint configuration |
| Export route, no session (real route) | PASS: 401 for fabric-stock, fabric-inward and production |
| Export route, signed-in non-admin | NOT RUN live: needs a non-admin login. Code path returns 403 |
| Export route, logic (stubbed auth and audit) | PASS: stock (all, filtered, no match) 200; inward with one-year range 200; inward without range 400; inward with reversed range 400; existing production report 200; unknown kind 400 |
| All Stock Balance, before and after the refactor | IDENTICAL: committed GET and refactored GET return the same JSON for 7 filter combinations |
| Excel read-back (both workbooks) | PASS: sheet names, title and filter lines, header row, frozen row 5, auto-filter, data rows and MTR/PCS totals all correct |

## 8. Live reconciliation (2026-12-10)

Live data at the time of the check: one FabricInward row (CHANDERI, colour KORA, undyed, MTR, 10,000, received
03-11-2026, saved 12:20 factory time). One stock bucket. Balance 9,590 MTR (inward 10,000, issued 410). No PCS stock.
No open Store defects recorded.

| Comparison | Result |
| --- | --- |
| Stock Summary rows against the shared view, row by row | 0 mismatches across 1 row |
| Stock Summary MTR totals against the shared view | Equal: inward 10,000, issued 410, balance 9,590 |
| Inward Register counted total against the raw FabricInward table | Equal: 10,000 MTR, one row, one counted row |
| Stock Summary and All Stock Balance | Same calculation; All Stock Balance JSON identical before and after (section 7) |

Not independently verified:

- The issued figure of 410 comes from the shared calculation (ten outward-history rows). I did not re-add those rows
  separately.
- The defective block shows "None recorded". I did not query the defect table directly: my attempt used a field name
  that does not exist and failed, so that result is unconfirmed.
- The on-screen All Stock Balance page was not viewed in a browser.

## 9. Limitations and missing data

- **Opening stock:** not stored anywhere; not reported.
- **Returned quantity:** the existing calculation does not keep returns as a separate figure, so the Stock Summary
  shows only total inward, total issued and balance.
- **Defective quantity per fabric:** defect records are not linked to a fabric bucket, so defective stock is shown
  only as a Store-level total by unit.
- **Width:** not part of the stock key. A bucket can combine several widths, and the summary lists them.
- **Received by:** FabricInward does not record who received the stock. The register has no such column.
- **Inward time:** only the save time (`createdAt`) exists; the received date has no time of day.
- **Inward register range:** at most 366 days per download.
- **Two stock stores exist:** `FabricStockLedger` (roll and batch) and the bucket calculation above. The reports use the
  bucket calculation, as approved. A reconciliation between the two is outside Phase 1.
- **Cutting and consumption:** not recorded anywhere. Phase 1 shows issued quantity only, labelled "Total Issued".

## 10. Manual checks still needed

1. Open Inventory → All Stock Balance and the Admin Stock Summary and compare the MTR and PCS totals and rows on screen.
2. Open both downloaded workbooks in Excel desktop (the contents were read back with a library, not opened in Excel).
3. Record a genuine inward through the app and confirm it appears in the Inward Register for its received date, with
   its saved time. Not done: it needs a signed-in session, and no production data was written for this check.
4. Sign in with a non-administrator account and confirm both export requests return 403.
