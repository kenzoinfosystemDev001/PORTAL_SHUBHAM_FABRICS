# Document PDF Layout Fix Report

Companion to `DOCUMENT_PDF_LAYOUT_AUDIT_REPORT.md`, which holds the measurements and the list of what was not tested.

## Issues found and fixed

| # | Issue | Root cause | Fix | Files | Routes / documents affected |
|---|---|---|---|---|---|
| 1 | PATTERN label overlaps its value and the DATE box; the design-number box overlaps SERIAL NO. | Header rows were fixed-width flex lines in percentage-width columns, with `nowrap` labels and fixed-width boxes. On phones the columns were narrower than their content. | Header rows and columns wrap (`flex-wrap`, `flex` basis, `min-width: 0`). The pattern box uses a flex basis instead of `flex: 1`. | `frontend/src/lib/download-production-sheet.ts` | Production Sheet (TOP, BOTTOM, DUPATTA, custom styles), in HTML download and print |
| 2 | Value boxes spill past their borders when text wraps (long design numbers, patterns). | Value boxes had a fixed `height: 30px`. | Value boxes use `min-height`, padding, and `overflow-wrap: anywhere`, so they grow with their text. | same | Production Sheet |
| 3 | Production breakdown table forces the page wider than a phone screen. | Six columns with long unbreakable header words. | The table sits in a `grid-scroll` frame that scrolls only inside itself, on screen. Header words are not split. The frame is visible in print. | same | Production Sheet |
| 4 | Three summary boxes (Client Name, Priority, Dyeing Required) run past the sheet at 320px. | Fixed three-column flex row. | The row wraps (`flex-wrap`, basis 150px). | same | Production Sheet |
| 5 | Challan page is wider than a phone screen at 320–430px. | Fixed multi-column header, route strip, field grid and garment grid; item table had no scroll frame. | Header wraps; route strip stacks, field grid is two columns, and garment grid uses `auto-fill`, all on screens 560px wide and below. Item table sits in a `table-scroll` frame (visible in print). Print layout unchanged. | `frontend/src/lib/download-challan.ts` | Challan (normal and with attached Production Sheets), HTML download and print |

## Verification

Chromium (Playwright) rendered the real generator output, bundled with esbuild, using sample data. Widths 320, 360, 390, 430, 768, 1024 and 1440 were measured; A4 print was produced with print-to-PDF. Measurements are in the audit report.

- Production Sheet (DUPATTA, TOP, BOTTOM, stress case): no header overlap, no text spill, no element past the edge, no page overflow at any width. Print: 1 page (DUPATTA, TOP, stress), 2 pages (BOTTOM).
- Challan (normal and stress): no page overflow and no element past the edge at any width. Print: 1 page (normal), 2 pages (stress).
- Wilcom: no change, still passes at every width.

Type-check (`tsc --noEmit`) on the frontend: passes with no errors after these changes.

## Business data and workflows

No business data, quantities, MTR/PCS values, field labels, or document fields were changed or removed. Only CSS and wrapping markup were changed in the generators. The generator functions have the same signatures and inputs.

## Files changed

- `frontend/src/lib/download-production-sheet.ts`: header layout, value boxes, breakdown-table scroll frame, summary-box wrapping, print rule for the frame.
- `frontend/src/lib/download-challan.ts`: table scroll frame, responsive header/route/field/garment rules (screen only, below 560px), print rule for the frame.

Not committed. Nothing was pushed or deployed.

## Remaining issues and limitations

- Excel downloads, Fabric Store documents, stock and inventory reports, QC inspection reports, history panels, shrinkage records and barcode labels were audited for file location only. They were not rendered or measured, so their status is NOT TESTED.
- No real Android or iPhone PDF viewer was used. Results come from Chromium rendering.
- Sample data only. Real staging records were not available for these documents.
- Images in the documents were not tested (storage disabled in staging).
- The downloaded file already on the phone still shows the old layout. Users need to download the document again once this change is deployed.
- A breakdown table that is wider than a phone scrolls sideways inside its frame. That is intentional and documented, but a person has to scroll the table to see its right-hand columns on narrow phones.
