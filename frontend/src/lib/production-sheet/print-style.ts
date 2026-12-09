/**
 * Production Sheet document styles.
 *
 * The sheet is a fixed A4 portrait page. Every size is fixed (millimetres or pixels), and nothing
 * reflows with the device width, so a sheet downloaded from a phone, tablet or desktop has the same
 * page size, positions, table widths and typography. The only screen-side adaptation is a visual
 * zoom-to-fit on narrow displays, which is switched off for printing and PDF output.
 */
import { ARIMO_FONT_FACES } from './print-fonts';
import { SWATCH_CLIP_PATH } from './model';

export const PRODUCTION_SHEET_STYLE = `
${ARIMO_FONT_FACES}

@page {
  size: A4 portrait;
  margin: 8mm 10mm;
}

* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
}

html {
  -webkit-text-size-adjust: 100%;
  text-size-adjust: 100%;
}

body {
  background-color: #f1f5f9;
  color: #000000;
  font-family: "Arimo PS", Arial, Helvetica, sans-serif;
  font-size: 11px;
  line-height: 1.2;
  padding: 16px;
}

/* One A4 sheet: 190mm wide (210mm page less 10mm margins each side), 280mm tall (297mm less 8mm margins, 1mm spare). */
.sheet-wrapper {
  width: 190mm;
  min-height: 280mm;
  margin: 0 auto 16px auto;
  background: #ffffff;
  border: 2px solid #000000;
  padding: 12px 18px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  page-break-after: always;
  break-after: page;
}
.sheet-wrapper:last-child {
  page-break-after: auto;
  break-after: auto;
}

.header-title {
  text-align: center;
  font-size: 22px;
  font-weight: 900;
  letter-spacing: 0.25em;
  margin-bottom: 8px;
  text-transform: uppercase;
  border-bottom: 1.5px solid #000000;
  padding-bottom: 4px;
}

/* HEADER META: two fixed columns side by side, never stacked. */
.top-meta-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 14px;
  margin-bottom: 12px;
}
.meta-col-left {
  flex: 0 0 102mm;
  min-width: 0;
}
.meta-col-right {
  flex: 0 0 76mm;
  min-width: 0;
}

.field-row,
.field-row-right {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.field-row-right {
  justify-content: flex-end;
}

/* Production Sheet barcode (Code-128 of the Production Sheet number), under the left header column. */
.sheet-barcode {
  margin-top: 6px;
  width: 62mm;
  line-height: 0;
}
.sheet-barcode svg {
  display: block;
}
.sheet-barcode-text {
  margin-top: 2px;
  font-family: "Courier New", Courier, monospace;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: 0.15em;
  text-align: center;
}

.label-bold {
  font-weight: 900;
  font-size: 13px;
  letter-spacing: 0.04em;
  white-space: nowrap;
  flex: 0 0 auto;
}

/* Value boxes have fixed widths and grow in height with their text, so long values wrap inside the box. */
.box-input {
  flex: 0 0 148px;
  width: 148px;
  min-height: 30px;
  border: 1.5px solid #000000;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.2;
  padding: 4px 6px;
  overflow-wrap: anywhere;
  background: #ffffff;
}
.box-input.box-style {
  flex: 0 0 96px;
  width: 96px;
  text-transform: uppercase;
}
.box-input.box-grow {
  flex: 1 1 0;
  width: auto;
  min-width: 0;
}

.box-serial {
  flex: 0 0 118px;
  width: 118px;
  min-height: 30px;
  border: 1.5px solid #000000;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  font-weight: 900;
  background: #ffffff;
  letter-spacing: 0.05em;
}

/* SUMMARY BOXES (3 UNIFORM BOXES) */
.summary-boxes-row {
  display: flex;
  gap: 10px;
  margin-bottom: 12px;
}
.summary-box {
  flex: 1 1 0;
  min-width: 0;
  border: 1.5px solid #000000;
  padding: 6px 10px;
  background: #ffffff;
  min-height: 48px;
}
.summary-box-label {
  font-size: 9px;
  font-weight: 900;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-bottom: 3px;
  color: #000000;
}
.summary-box-value {
  font-size: 11px;
  font-weight: 800;
  color: #000000;
  overflow-wrap: anywhere;
}

/* FABRIC & WIDTH BOX */
.fabric-section {
  margin-bottom: 14px;
}
.fabric-table {
  width: 100%;
  border-collapse: collapse;
  border: 1.5px solid #000000;
  table-layout: fixed;
}
.fabric-table td {
  border: 1.5px solid #000000;
  padding: 6px 10px;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.fabric-label {
  width: 110px;
  font-weight: 900;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}
.fabric-value {
  font-weight: 700;
}

/* AVERAGE SUB-STYLES TABLE */
.average-heading {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.05em;
  margin-bottom: 4px;
  text-transform: uppercase;
}
.average-table {
  width: 100%;
  border-collapse: collapse;
  border: 1.5px solid #000000;
  margin-bottom: 14px;
  text-align: center;
}
.average-table th,
.average-table td {
  border: 1.5px solid #000000;
  padding: 5px 4px;
  font-size: 11px;
  overflow-wrap: break-word;
}
.average-table th {
  font-weight: 900;
  background: #ffffff;
  letter-spacing: 0.04em;
}
.average-val-row td {
  height: 24px;
  font-weight: 700;
  font-size: 12px;
}
.average-empty-row td {
  height: 22px;
}

/* MAIN COLOR & SIZE BREAKDOWN TABLE: fixed column widths, identical on every device. */
.production-grid {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  border: 1.5px solid #000000;
  margin-bottom: 14px;
  text-align: center;
}
.production-grid th,
.production-grid td {
  border: 1.5px solid #000000;
  padding: 3px 3px;
  font-size: 11px;
  overflow-wrap: break-word;
}
.production-grid th {
  font-weight: 900;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  background: #ffffff;
}
.col-color-header {
  font-size: 13px;
  font-weight: 900;
}
.col-qty-pcs,
.col-qty-mtr {
  font-weight: 900;
}
.grid-data-row,
.grid-data-row td {
  height: 19px;
}
.grid-data-row td {
  font-weight: 700;
}
.cell-color {
  text-align: left;
  padding-left: 8px !important;
  font-weight: 800 !important;
}
.cell-number {
  font-family: inherit;
}
.cell-substyle {
  font-weight: 700;
  text-transform: uppercase;
  font-size: 10px;
}
.cell-size {
  font-weight: 800;
  font-size: 11px;
}
.size-total {
  color: #047857;
  font-size: 9px;
  font-weight: 900;
  margin-top: 2px;
}
.grid-total-row td {
  height: 24px;
  border: 1.5px solid #000000;
  padding: 3px 3px;
  background: #f1f5f9;
  font-weight: 900;
}
.grid-total-details {
  text-align: right;
}
.grid-total-details span + span {
  margin-left: 12px;
  color: #475569;
  font-size: 9px;
  font-style: italic;
}

/* FOOTER: NOTE, REMARKS, SWATCHES, SIGNATURE */
.footer-block {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 12px;
  padding-top: 6px;
}
.footer-left {
  flex: 0 0 62%;
  min-width: 0;
}
.footer-note-row {
  display: flex;
  gap: 10px;
  margin-bottom: 8px;
}
.footer-note-box {
  flex: 1 1 0;
  min-width: 0;
  border: 1.5px solid #000000;
  padding: 4px 6px;
  min-height: 40px;
}
.note-heading {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.04em;
  margin-bottom: 4px;
}
.note-content {
  font-size: 11px;
  color: #1f2937;
  margin-bottom: 6px;
  min-height: 18px;
  overflow-wrap: anywhere;
}

/* COLOR SWATCH SAMPLES */
.swatches-section {
  margin-top: 6px;
}
.swatches-title {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.04em;
  color: #1e3a8a;
  text-transform: uppercase;
  margin-bottom: 6px;
}
.swatches-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: flex-start;
}
.swatch-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
}
.fabric-swatch {
  width: 44px;
  height: 44px;
  position: relative;
  clip-path: ${SWATCH_CLIP_PATH};
  box-shadow: 0 1px 2px rgba(0,0,0,0.12);
}
.swatch-staple {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 14px;
  height: 2px;
  background-color: #334155;
  border-radius: 1px;
  box-shadow: 0 1px 1px rgba(0,0,0,0.4);
}
.swatch-empty-box {
  width: 44px;
  height: 44px;
  border: 1.5px dashed #64748b;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: #f8fafc;
}
.swatch-name {
  font-size: 8.5px;
  font-weight: 700;
  color: #334155;
  text-align: center;
  max-width: 46px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.footer-right {
  flex: 1 1 0;
  min-width: 0;
  text-align: center;
}
.signature-title {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.05em;
  margin-bottom: 24px;
}
.signature-line {
  border-bottom: 1.5px solid #000000;
  width: 100%;
  margin: 0 auto 4px auto;
}

/* PRINT / PDF: exact 1:1 scale, no screen zoom, no page chrome. */
@media print {
  html,
  body {
    background: #ffffff;
    padding: 0;
  }
  .sheet-wrapper {
    margin: 0;
    zoom: var(--print-zoom, 1) !important;
  }
}
`;

/**
 * Fit script (runs when the file opens, on every device):
 * - Page zoom: a sheet taller than one printable A4 page (281mm) is scaled down to fit it. It is computed from the
 *   sheet itself, never from the device, so the same record prints the same way everywhere. Normal sheets stay at 1:1.
 * - Screen zoom: on windows narrower than the 190mm sheet, the sheet is scaled for viewing only. Printing ignores it.
 */
export const PRODUCTION_SHEET_FIT_SCRIPT = `
<script>
(function () {
  var SHEET_PX = 190 * 96 / 25.4;
  var PAGE_PX = 281 * 96 / 25.4 - 4;
  function pageZoom() {
    var sheets = document.querySelectorAll('.sheet-wrapper');
    for (var i = 0; i < sheets.length; i++) {
      var sheet = sheets[i];
      sheet.style.zoom = '';
      var h = sheet.offsetHeight;
      var z = h > PAGE_PX ? PAGE_PX / h : 1;
      sheet.style.setProperty('--print-zoom', z.toFixed(4));
      sheet.setAttribute('data-page-zoom', z.toFixed(4));
    }
    screenZoom();
  }
  function screenZoom() {
    var room = document.documentElement.clientWidth - 32;
    var sheets = document.querySelectorAll('.sheet-wrapper');
    for (var i = 0; i < sheets.length; i++) {
      var sheet = sheets[i];
      var z = Math.min(room < SHEET_PX ? room / SHEET_PX : 1, Number(sheet.getAttribute('data-page-zoom')) || 1);
      sheet.style.zoom = z < 1 ? z.toFixed(4) : '';
    }
  }
  pageZoom();
  window.addEventListener('resize', screenZoom);
  if (document.fonts && document.fonts.ready) { document.fonts.ready.then(pageZoom); }
})();
</script>`;
