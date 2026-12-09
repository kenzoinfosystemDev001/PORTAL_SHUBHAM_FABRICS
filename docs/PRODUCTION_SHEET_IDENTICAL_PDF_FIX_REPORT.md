# Production Sheet: Identical PDF on Every Device — Fix Report

Scope: the Production Sheet document for TOP, BOTTOM, DUPATTA and the ALL export. Challan documents, Excel exports and the rest of the MES are not changed by this fix.

## 1. Root cause

The Production Sheet is a self-contained HTML document. The user opens it on the device they downloaded it on and prints it (or saves it as PDF). The page layout was **fluid**: its size and its wrapping depended on the width of the window that rendered it.

Measured in the previous version (Chromium, 14 viewport widths from 320px to 1920px):

| Check | Result before the fix |
|---|---|
| Sheet width on screen | Equal to the window width (320px phone → 320px sheet; 1920px desktop → 1920px sheet). |
| Layout in the browser window at each width (print media) | 14 different layouts, one per width. Even at 1440px the PATTERN box dropped to its own row, unlike the reference. |
| Words split mid-word on a 320–430px phone | "Musta/rd", "BOTT/OM/TOTAL/S:", "Ice/blue", "20/mtr". |
| Notes and remarks | Squeezed into narrow boxes that wrap every few words. |
| Swatches | 3 per row on a phone, 8 per row on a desktop. |
| Printed PDF of the reference BOTTOM record (Chromium) | 2 pages at every width. |

In Chromium, the printed PDF bytes were identical across widths before the fix, because print uses the page width. The device dependence in this test therefore shows up on screen and in font fallback. A phone's own print engine could not be tested here (section 5).

Contributing causes:

1. **Flex-wrap and percentage-width header and footer rows.** Labels and boxes reflowed when the window narrowed, so the same record produced a different header on each device.
2. **Responsive table widths.** The breakdown grid used `auto` table layout with a scrollable frame. Column widths depended on the available width, and the grid could run past the sheet's right border.
3. **Arial-first font stack.** Windows has Arial; Android and most Linux systems do not, so they fall back to other fonts with different widths and line heights. Text wrapped differently on each device.
4. **No page-height control.** Nothing kept a sheet on one A4 page, so a sheet with a long tail could spill to a second page.
5. **Rows were silently dropped.** The generator rendered at most 14 grid rows, so a production with more colours lost rows from the printed sheet.

The previous fix (commit `3236138`) addressed the overlaps by making the rows wrap. That kept the phone layout usable, but it made the layout *more* responsive, which is the opposite of what this requirement needs. This fix replaces that approach for the Production Sheet.

## 2. What changed

### Fixed A4 layout (`frontend/src/lib/production-sheet/print-style.ts`, new)
- The sheet is **190mm wide × 280mm tall**: a 210mm A4 page less 10mm margins each side, and a 297mm page less 8mm margins top and bottom, with 1mm to spare. Every size is in millimetres or pixels.
- No `flex-wrap` in the header, summary or footer rows. Header columns are fixed at 102mm and 76mm; value boxes have fixed widths (148px, 96px, 118px) and only grow in height.
- The breakdown grid uses `table-layout: fixed` with fixed column proportions (COLOR 17%, MTR 11%, PCS 10%, SUB STYLE 28%, SIZE 17%, MEASUREMENT 17%) and no scroll frame.
- The footer is pinned to the bottom of the sheet, as in the reference.
- No `@media` rules for screen widths. The only media rule is `@media print`.

### Embedded font (`frontend/src/lib/production-sheet/print-fonts.ts`, new)
- Arimo (metrically identical to Arial, SIL Open Font License 1.1), Latin subset, regular, bold and italic, embedded as WOFF2 data. Every device now uses the same glyphs and line metrics. Source: `@fontsource/arimo` 5.3.1.
- Font stack: `"Arimo PS", Arial, Helvetica, sans-serif`.

### Page fit based on content, not device (same module)
- A sheet taller than one printable A4 page (281mm) is scaled to fit that page. The scale is computed from the sheet's own height, so the same record gets the same scale on every device. Normal sheets stay at 1:1.
- On screen only, a sheet narrower than the 190mm layout is zoomed to fit the window width. Printing and PDF output ignore this zoom.

### Generator (`frontend/src/lib/download-production-sheet.ts`)
- The inline `<style>` block (about 500 lines, duplicated in the generator) is replaced by the shared `PRODUCTION_SHEET_STYLE` module. TOP, BOTTOM, DUPATTA and ALL all use this one template.
- The grid renders `max(14, number of colours)` rows, so no colour is dropped.
- Header, summary and footer markup now use the fixed classes. Removed the `grid-scroll` wrapper and the inline widths.

### Regression tests (`frontend/src/lib/production-sheet/print-style.test.mjs`, new)
Seven `node:test` checks run with `node --test`. They read the source and enforce the rules above: 190mm fixed width, no screen breakpoints, no wrapping header rows, fixed grid table layout, print zoom driven only by the content-based variable, fonts embedded, shared stylesheet, and `max(14, colours)` row count.

## 3. Files

| File | Change |
|---|---|
| `frontend/src/lib/download-production-sheet.ts` | Uses shared style and fit script; fixed-class markup; fixed grid columns; all grid rows rendered. |
| `frontend/src/lib/production-sheet/print-style.ts` | New. Fixed A4 stylesheet, print rules, content-based page fit and screen-only zoom. |
| `frontend/src/lib/production-sheet/print-fonts.ts` | New. Embedded Arimo WOFF2 faces (OFL 1.1). |
| `frontend/src/lib/production-sheet/print-style.test.mjs` | New. Seven regression checks. |
| `docs/PRODUCTION_SHEET_IDENTICAL_PDF_FIX_REPORT.md` | This report. |
| `docs/production-sheet-identical-pdf/*.png` | Before/after on-screen screenshots of the BOTTOM sheet. |

Not changed: `download-challan.ts`, Excel exports, `package.json` and the generated Prisma client (both left uncommitted as before).

## 4. Verification

Method: the generator was bundled and run against six test records. Each record was opened in Chromium at each of the 14 viewport widths (320, 360, 375, 390, 430, 600, 768, 820, 1024, 1280, 1366, 1440, 1600, 1920). Widths up to 820px used a mobile profile (touch, 2× device pixel ratio). Each document was printed to PDF with `preferCSSPageSize`, and the DOM geometry of every element in the sheet was recorded.

Records:
- `ref-bottom`: the reference screenshot's data (design 3241, serial 404, 8 colours, notes and remarks).
- `ref-top`, `ref-dupatta`: the same record as a TOP sheet and a DUPATTA sheet.
- `all-three`: the ALL export (TOP, BOTTOM and DUPATTA together).
- `stress-24-colours`: 24 colour rows.
- `stress-long-text`: long notes and remarks, long sub-style list and a long pattern name.

### Results

| Record | Pages per width | PDF page size | Distinct PDF content across 14 widths | Distinct print geometry across 14 widths | Clipped boxes | Font loaded | Screen horizontal overflow |
|---|---|---|---|---|---|---|---|
| ref-bottom | 1 | A4 (594.96 × 841.92 pt) | 1 | 1 | 0 | yes | none |
| ref-top | 1 | A4 | 1 | 1 | 0 | yes | none |
| ref-dupatta | 1 | A4 | 1 | 1 | 0 | yes | none |
| all-three (3 sheets) | 3 (one per sheet) | A4 | 1 | 1 | 0 | yes | none |
| stress-24-colours | 1 (scaled to 87% to fit) | A4 | 1 | 1 | 0 | yes | none |
| stress-long-text | 1 | A4 | 1 | 1 | 0 | yes | none |

"Distinct PDF content" compares the PDF after removing creation and modification dates and the file ID. Those three values were the only differences found.

Automated checks: `node --test src/lib/production-sheet/print-style.test.mjs` → 7 of 7 pass. `tsc --noEmit` on the frontend → 0 errors.

### Before and after (BOTTOM, 390px screen)

| Before (`before-screen-390.png`) | After (`after-screen-390.png`) |
|---|---|
| Stacked header, split words, 3 swatches per row, narrow notes column, grid running past the border. | Same layout as the reference: header in two rows, whole words, 8 swatches on one row, notes and remarks side by side, full-width grid inside the border. |

The on-screen window still changes size on a phone, but the sheet inside it is now the same fixed layout, scaled to fit the window.

Screenshots: `docs/production-sheet-identical-pdf/before-screen-390.png`, `before-screen-1440.png`, `after-screen-390.png`, `after-screen-1440.png`.

Visual comparison with the reference screenshot: the header fields, summary boxes, fabric and average rows, the 14-row grid with totals, notes, remarks, swatches and signature are all present and in the reference order. Layout and proportions match closely. It is not pixel-identical, because the sample's sub-style text and fonts differ slightly from the screenshot.

## 5. PASS / FAIL / NOT TESTED

| Item | Result | Notes |
|---|---|---|
| Fixed A4 page, identical PDF content across 14 widths (Chromium) | PASS | Emulated devices only. |
| One sheet per A4 page, no spill to page 2 | PASS | Reference data; 24-colour stress is scaled to fit. |
| No clipped text or boxes | PASS | Checked by DOM measurement on every sheet. |
| No horizontal overflow on screen | PASS | Checked at 320–1920px. |
| Dynamic data (no hardcoded values) | PASS | Every value comes from the record; the reference data was only used as sample input. |
| TOP, BOTTOM, DUPATTA, ALL | PASS | Same template for all four. |
| Grid rows never dropped | PASS | 24-colour stress shows all 24 rows. |
| Embedded font loads on all devices | PASS (Chromium) | Real Android and iOS fonts not checked on hardware. |
| Regression tests (`node --test`) | PASS | 7 of 7. |
| TypeScript check | PASS | 0 errors. |
| Real phones and tablets (Android Chrome, iOS Safari print) | NOT TESTED | No devices available. Phone print engines are not Chromium. |
| Real phone PDF viewer | NOT TESTED | |
| Byte-identical PDF across different browsers | NOT TESTED | Each browser's print engine writes its own PDF. The layout is identical; the file bytes are not guaranteed to be. |
| Pixel-level comparison of PDF rasters against the reference | NOT TESTED | Compared DOM geometry and PDF content hashes instead. |
| Challan documents | NOT TESTED | Out of scope; still use the responsive rules from commit `3236138`. |
| Excel downloads | NOT TESTED | Not touched by this change. |

## 6. Limits and follow-ups

- The download is still an HTML file that the device prints or saves as PDF. A phone's print dialog decides the final PDF, so the layout is fixed but the file is produced by the device's browser. If the business needs a byte-identical PDF from every device, the file should be generated on the server with one headless-browser renderer. That is a separate change; it is not implemented here.
- Sheets with more than 14 colours, or with very long notes, are scaled down slightly to fit one page (for example, 24 colours print at 87%). A very long note can make the scale noticeably smaller. Splitting a sheet across pages would change the layout for those records, which was not requested.
- Real-device checks are still needed. The fastest one: download a BOTTOM sheet on an Android phone and an iPhone, print to PDF, and compare with the emulated output in `docs/production-sheet-identical-pdf/`.
