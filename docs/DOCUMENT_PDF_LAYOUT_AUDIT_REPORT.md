# Document PDF Layout Audit Report

Scope: documents generated as HTML and printed or downloaded from the frontend. Test method: the real generator functions were bundled with esbuild and their HTML was rendered in Chromium (Playwright). Phone widths were measured on screen, and A4 output was produced with Chromium's print-to-PDF.

## 1. Rendering mechanisms found

| Mechanism | File | Used for |
|---|---|---|
| HTML string generator, downloaded as `.html` and printed | `frontend/src/lib/download-production-sheet.ts` | Production Sheets (TOP, BOTTOM, DUPATTA, custom styles) |
| HTML string generator, downloaded as `.html` and printed | `frontend/src/lib/download-challan.ts` | Challans (Production Sheet pages attached) |
| HTML string generator, downloaded as `.html` and printed | `frontend/src/lib/download-wilcom.ts` | Wilcom design forms |
| Print window helper | `frontend/src/lib/print-window.ts` | Opens and prints the generated HTML |
| Excel export (ExcelJS, server and client) | `frontend/src/lib/reports/*`, `frontend/src/lib/challan/excel-template.ts`, `frontend/src/lib/production-sheet/excel-template.ts` | Excel downloads (not HTML; not changed by this task) |

There is no server-side PDF library. "PDF" in this application means the HTML file printed or saved from the browser. The file the user downloads on Android is that HTML file.

## 2. Documents inspected and tested

| Document | Variant | Tested | Result |
|---|---|---|---|
| Production Sheet | DUPATTA (screenshot case) | Yes | Overlaps before fix at 360–430px; none after |
| Production Sheet | TOP | Yes | No overlaps or overflow after fix |
| Production Sheet | BOTTOM | Yes | No overlaps or overflow after fix; A4 output is 2 pages |
| Production Sheet | Stress case (long design number, pattern, fabric, client) | Yes | Long values wrap inside their boxes after fix |
| Challan | Normal (6 items) | Yes | Page overflow at 320–430px before fix; none after |
| Challan | Stress (long item text, remarks, reference) | Yes | No page overflow after fix; A4 output is 2 pages |
| Wilcom form | Normal and stress | Yes | Passed before and after (no change needed) |

**Not tested in this pass** (each needs its own sample data or a real authorised account):

- Excel downloads (Production Sheet, Challan, reports). Not HTML, so this layout fix does not touch them.
- Fabric Store inward and outward documents, stock and inventory reports, and QC inspection reports. These are rendered by panels and history pages (`qc1/my-work`, `dyeing/history`, `QualityMonitorPanel`, `FinishedGoodsPanel`, `ShrinkageRecords`, `RecuttingAllocationHistory`, `WorkHistory`). They were not generated or rendered here, and their layout is unchanged.
- `frontend/src/lib/barcode.ts`, which was not rendered.
- Uploaded image galleries and image downloads. Staging storage is disabled (no S3), so images cannot be uploaded there.

## 3. Root causes

### 3.1 Production Sheet header overlap (screenshot case)

- Header fields sat in two columns sized as percentages of the sheet (48% and 42%).
- Each field line used `nowrap` labels, fixed-width boxes (90px and 140px), and a `flex: 1` value box whose basis was 0.
- When the sheet shrinks to a phone width (288–358px of content), the content of a column is wider than the column. Nothing wraps, so the PATTERN label and its box run into the DATE column, and the design-number box runs into SERIAL NO.
- Value boxes had a fixed `height: 30px`, so any wrapped value spills past the border.

### 3.2 Production breakdown table

- Six columns with long unbreakable header words (MEASUREMENT, MTR, PCS) set a minimum table width of about 371px. On a 320px or 360px screen the table pushed the whole page sideways.

### 3.3 Challan page overflow on phones

- The header row, the three-column route strip, the three-column field grid, and the item table all had fixed column counts with no reflow.
- The item table had no scroll frame, so on a phone it forced the page wider than the screen.

### 3.4 Wilcom

- No problem found at any tested width.

## 4. Measured results

Measurement counts: `overlaps` = pairs of header elements whose boxes intersect; `textSpill` = value boxes whose content is larger than the box; `pastEdge` = elements extending beyond the visible width (excluding deliberate scroll frames); `docOverflow` = the page itself scrolls sideways; `pdfPages` = pages in the A4 PDF.

| Document | Width | Before | After |
|---|---|---|---|
| DUPATTA | 320 | not measured before the fix | overlaps 0, docOverflow false |
| DUPATTA | 360 | overlaps 4, docOverflow true | overlaps 0, docOverflow false |
| DUPATTA | 390 | overlaps 3 | 0 |
| DUPATTA | 430 | overlaps 3 | 0 |
| DUPATTA | 768 and up | 0 | 0 |
| All Production Sheet variants | 320–1440 | — | overlaps 0, textSpill 0, pastEdge 0, docOverflow false |
| All Production Sheet variants | A4 print | — | overlaps 0, pdfPages TOP 1, DUPATTA 1, BOTTOM 2, stress 1 |
| Challan normal | 320 / 360 / 390 / 430 | pastEdge 44/29/20/20, docOverflow true | pastEdge 0, docOverflow false |
| Challan stress | 320 / 360 / 390 / 430 | pastEdge 52/29/20/20, docOverflow true | pastEdge 0, docOverflow false |
| Challan normal and stress | 768 and up; A4 print | 0 | 0; pdfPages 1 and 2 |
| Wilcom normal and stress | 320–1440; A4 print | 0 | 0; pdfPages 1 |

Evidence screenshots (kept outside the repo, in the scratchpad):

- `scratchpad/render/out/before-390.png` (before fix, DUPATTA)
- `scratchpad/render/out/after-390.png` (after fix, DUPATTA)
- `scratchpad/render/out/stress-390.png` (after fix, long values)
- `scratchpad/render/out/stress-print.png` (A4 print layout, stress case)

The PDF files used for page counts are in `scratchpad/render/out/`.

## 5. Status

| Area | Status |
|---|---|
| Production Sheet header overlap (screenshot case) | PASS (measured, screen and print) |
| Production Sheet TOP / BOTTOM / DUPATTA / stress | PASS (measured, screen and print) |
| Production Sheet breakdown table on phones | PASS (scrolls inside its frame below ~370px) |
| Challan layout on phones | PASS (measured) |
| Challan print / A4 | PASS (measured) |
| Wilcom form | PASS (measured, no change) |
| Excel downloads | NOT TESTED |
| Fabric Store, stock, inventory, QC, history and shrinkage reports | NOT TESTED |
| Image galleries and downloads | NOT TESTED (no storage in staging) |
| Real Android or iPhone PDF viewer and download | NOT TESTED (Chromium emulation only) |
| Authenticated, department-specific downloads | NOT TESTED (no test accounts in staging at the time of this run) |

## 6. Limitations

- All document tests used Chromium with sample data built from the generator's expected shape. Real stored records were not used, because the staging database is empty.
- The screenshot file on the user's phone was downloaded before this fix. It still shows the old layout; download the document again after the fix is deployed.
- Measurements use DOM geometry. Visual inspection of the screenshots was done for the Production Sheet stress case and the phone view only.
