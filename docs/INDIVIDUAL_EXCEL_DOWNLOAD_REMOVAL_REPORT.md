# Individual Sheet Excel Download: Removal Report

Status: code change complete and type-checked. Production build: see section 6. Department-level export tests: NOT TESTED (no staging accounts were used in this task).

## 1. Why

The per-record "Download Excel" button for a single Production Sheet or Challan returned "The Excel file could not be created (error 500)". The owner decided not to keep this individual option. Department-level exports were left as they are.

## 2. Individual options removed

The option was one component, `RecordExcelButton`, mounted in these places:

| Where | File | What was removed |
|---|---|---|
| Production Sheet detail page, header | `frontend/src/app/programs/[id]/page.tsx` | The `RecordExcelButton` for the sheet, and the `showExcel={false}` prop it had passed to the action buttons |
| Challan detail page, header | `frontend/src/app/challans/[id]/page.tsx` | The `RecordExcelButton` for the challan, and the `showExcel={false}` prop |
| Shared document action buttons (used by Production History rows, Programming, Floor Board, Challan lists, Workflow, Transfer documents) | `frontend/src/components/common/DocumentActionButtons.tsx` | The Excel icon next to Download and Print for a sheet and for a challan, and the `showExcel` prop |
| Admin Console, production sheet rows | `frontend/src/app/admin/page.tsx` | The per-sheet Excel button |
| Admin Console, challan rows | `frontend/src/app/admin/page.tsx` | The per-challan Excel button |

The component file `frontend/src/components/reports/RecordExcelButton.tsx` was deleted, since nothing else imported it.

After the change, `grep` finds no reference to `RecordExcelButton` or `showExcel` in the frontend.

## 3. Department-level Excel options kept (unchanged)

- Production History header: "Download Excel (N)" (list export added by a previous commit). It exports the sheets currently listed.
- Fabric Store Inward, Inward by date, Total Stock.
- Shrinkage records.
- Admin Console panels: Fabric Store, Finished Goods, Quality Monitor, Reports.

No button label, position or behaviour of these was changed.

## 4. Backend endpoints left in place

These routes are no longer called by the frontend:

- `frontend/src/app/api/admin/excel/production-sheet/[id]/route.ts`
- `frontend/src/app/api/challans/[id]/excel/route.ts`

They were not deleted, because the brief asks for backend endpoints to stay unless they are proven unused and their removal is needed. They can be removed in a later change. Shared helpers (`frontend/src/lib/reports/record-export.ts`, `frontend/src/lib/production-sheet/excel-template.ts`, `frontend/src/lib/challan/excel-template.ts`) are still used by the department-level exports and were kept.

## 5. Verification

| Check | Result |
|---|---|
| Search for `RecordExcelButton`, `showExcel` in frontend | PASS: no references |
| Type check (`tsc --noEmit`) | PASS: exit 0 |
| Production build | PASS (section 6) |
| Department-level Excel export, per department | NOT TESTED: needs staging accounts |
| Downloaded Excel opens correctly | NOT TESTED |
| Production Sheet PDF and Challan PDF downloads | NOT TESTED in this task |
| Other document actions (print, download HTML, image panel) | NOT TESTED in this task; code paths untouched except the removed icon |

## 6. Production build

Result: PASS. `next build` (with a placeholder database URL, no real data) compiled, passed lint and type checks, generated the static pages and exited with code 0.

## 7. Branch and git state

- The change is on a new local branch `excel-individual-removal`, based on `origin/latest` (commit `b583a0b`). It is not committed.
- The local `latest` branch was not changed. It has commits that are not on `origin/latest` (a PWA commit and an earlier image commit that was re-applied to `origin/latest` under different hashes).
- `package.json` and generated Prisma files were left as they were and are not part of this change.

## 8. Remaining issues

- The error behind "error 500" on the single-record endpoint was not investigated. The endpoint is no longer reached from the UI.
- Department-level export tests in every department still need to be run on staging.
