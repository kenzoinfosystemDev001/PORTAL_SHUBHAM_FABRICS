/**
 * Production Sheet Generator & Downloader
 * Shubham Fabrics India Pvt. Ltd. MES - Programming Department
 *
 * Implements the authentic factory floor traveler specification sheet
 * layout (Production Sheet format) with sub-style averages and multi-color breakdown grid.
 */
import { getCurrentUser, canViewClientCode, isAdminUser, isProgrammingUser } from '@/lib/rbac';
import { openDocumentWindow, printWhenReady, showDocumentWindowMessage } from '@/lib/print-window';
import { loadProgramDocument } from '@/lib/program-document';

import {
  escapeHtmlText,
  DEFAULT_SUB_STYLES,
  DEFAULT_BOTTOM_SUB_STYLES,
  DEFAULT_DUPATTA_SUB_STYLES,
  getDefaultSubStylesForCategory,
  widthInInches,
  extractSubStylesAndGrid,
  ComponentSheetData,
  getSubStyleUnits,
  getTotalPcsAverage,
  sumSubStyleRowQuantities,
  calculateSizeExpressionTotal,
  formatSizeExpressionTotal,
  calculateProductionMeasurementTotal,
  SWATCH_CLIP_PATH,
  FABRIC_COLOR_PALETTE,
  getSwatchColorHex,
  programMeta,
  productionSheetCategories,
  SubStyleAverageRow,
  SubStyleAverageUnit,
  SubStyleAverage,
  ProductionGridItem,
  SwatchItem,
  GarmentCategory,
} from '@/lib/production-sheet/model';
export {
  escapeHtmlText,
  DEFAULT_SUB_STYLES,
  DEFAULT_BOTTOM_SUB_STYLES,
  DEFAULT_DUPATTA_SUB_STYLES,
  getDefaultSubStylesForCategory,
  widthInInches,
  extractSubStylesAndGrid,
  getSubStyleUnits,
  getTotalPcsAverage,
  sumSubStyleRowQuantities,
  calculateSizeExpressionTotal,
  formatSizeExpressionTotal,
  calculateProductionMeasurementTotal,
  SWATCH_CLIP_PATH,
  FABRIC_COLOR_PALETTE,
  getSwatchColorHex,
  programMeta,
  productionSheetCategories,
} from '@/lib/production-sheet/model';
export type {
  ComponentSheetData,
  SubStyleAverageRow,
  SubStyleAverageUnit,
  SubStyleAverage,
  ProductionGridItem,
  SwatchItem,
  GarmentCategory,
} from '@/lib/production-sheet/model';

export function productionSheetCategoriesForViewer(program: any): GarmentCategory[] {
  const user = typeof window !== 'undefined' ? getCurrentUser() : null;
  return productionSheetCategories(program, { withUnforwarded: isProgrammingUser(user) || isAdminUser(user) });
}

export function generateProductionSheetHtml(program: any, category: GarmentCategory | 'ALL' = 'ALL'): string {
  const currentUser = typeof window !== 'undefined' ? getCurrentUser() : null;
  const canSeeClientCode = canViewClientCode(currentUser) && Boolean(program.clientCode);

  const serialNo = program.programSerialNo || program.programNumber || '';
  const designNo = program.designNumber || program.designName || '';
  const dateVal = program.startDate || program.programDate 
    ? new Date(program.startDate || program.programDate).toLocaleDateString('en-GB') 
    : new Date().toLocaleDateString('en-GB');

  let meta: any = null;
  if (program.metadataJson) {
    try {
      meta = typeof program.metadataJson === 'string' ? JSON.parse(program.metadataJson) : program.metadataJson;
    } catch {}
  }

  // ALL: every Production Sheet of the production, one after another (as many as it has).
  const targetCategories: GarmentCategory[] = category === 'ALL' ? productionSheetCategories(program) : [category];

  const categoryName = category === 'TOP' || category === 'BOTTOM' || category === 'DUPATTA'
    ? category
    : extractSubStylesAndGrid(program, category).topName.trim() || 'INPUT';
  const categoryLabel = category === 'ALL' ? 'All Production Sheets' : categoryName;
  const safeCategoryLabel = escapeHtmlText(categoryLabel);
  const safeFilenameCategory = categoryLabel.replace(/[^a-z0-9_-]+/gi, '_');

  const renderSingleSheet = (activeCategory: GarmentCategory) => {
    const {
      subStylesWithAverages,
      productionGrid,
      swatches,
      topName,
      pattern,
      noteText,
      noteQtyMtr,
      noteQtyPcs,
      remarksText,
      totalMtrAverage,
      fabricName,
      fabricWidth,
    } = extractSubStylesAndGrid(program, activeCategory);
    const averageUnits = getSubStyleUnits(subStylesWithAverages);
    const totalPcsAverage = getTotalPcsAverage(subStylesWithAverages);
    const totalMtr = productionGrid.reduce((sum, row) => sum + (Number(row.mtr) || 0), 0);
    const totalPcs = productionGrid.reduce((sum, row) => sum + (Number(row.pcs) || 0), 0);
    const totalMeasurement = calculateProductionMeasurementTotal(productionGrid);
    const activeCategoryName = activeCategory === 'TOP' || activeCategory === 'BOTTOM' || activeCategory === 'DUPATTA'
      ? activeCategory
      : topName.trim() || 'INPUT';
    const safeActiveCategoryName = escapeHtmlText(activeCategoryName);

    // Generate 14 rows total (matching the paper sheet grid)
    const TOTAL_GRID_ROWS = 14;
    const gridRows: {
      color: string;
      pcs: string | number;
      mtr: string | number;
      subStyle?: string;
      subStyles?: string[];
      size?: string;
      sizes: Record<string, string>;
      measurement?: string;
    }[] = [];

    for (let i = 0; i < TOTAL_GRID_ROWS; i++) {
      if (i < productionGrid.length) {
        const item = productionGrid[i];
        let itemSubStyles = Array.isArray(item.subStyles) ? item.subStyles : [];
        if (itemSubStyles.length === 0 && item.subStyle) {
          itemSubStyles = String(item.subStyle).split(',').map((s) => s.trim()).filter(Boolean);
        }
        const itemSubStyleStr = itemSubStyles.length > 0 ? itemSubStyles.join(', ') : (item.subStyle || '');

        gridRows.push({
          color: item.color || '',
          pcs: item.pcs !== undefined ? item.pcs : '',
          mtr: item.mtr !== undefined ? item.mtr : '',
          subStyle: itemSubStyleStr,
          subStyles: itemSubStyles,
          size: item.size || item.sizes?.['SIZE'] || '',
          sizes: item.sizes || {},
          measurement: item.measurement || '',
        });
      } else {
        gridRows.push({
          color: '',
          pcs: '',
          mtr: '',
          subStyle: '',
          subStyles: [],
          size: '',
          sizes: {},
        });
      }
    }

    const deliveryDateVal = program.deliveryDate
      ? new Date(program.deliveryDate).toLocaleDateString('en-GB')
      : '';
    const priorityVal = program.clientPriority || program.priority || 'NORMAL';
    const dyeingVal = program.fabricDyeingRequired ? 'YES (Kora)' : 'NO (Pre-Dyed)';
    return `
    <div class="sheet-wrapper">
      <div>
        <!-- TITLE -->
        <div class="header-title">PRODUCTION SHEET &mdash; ${safeActiveCategoryName}</div>

        <!-- HEADER META: DESIGN NO, STYLE, PATTERN, DATE, SERIAL NO, DELIVERY DATE -->
        <div class="top-meta-row">
          <div class="meta-col-left">
            <div class="field-row">
              <span class="label-bold">DESIGN NUMBER:</span>
              <div class="box-input">${designNo}</div>
            </div>
            <div class="field-row" style="margin-top: 6px;">
              <span class="label-bold">STYLE:</span>
              <div class="box-input" style="width: 90px; text-transform: uppercase;">${safeActiveCategoryName}</div>
              <span class="label-bold" style="margin-left: 10px;">PATTERN:</span>
              <div class="box-input" style="flex: 1 1 120px; min-width: 0;">${pattern || '-'}</div>
            </div>
          </div>

          <div class="meta-col-right">
            <div class="field-row-right">
              <span class="label-bold">SERIAL NO.</span>
              <div class="box-serial">${serialNo}</div>
            </div>
            <div class="field-row-right" style="margin-top: 6px;">
              <span class="label-bold">DATE:</span>
              <div class="box-input">${dateVal}</div>
            </div>
            <div class="field-row-right" style="margin-top: 6px;">
              <span class="label-bold">DELIVERY DATE:</span>
              <div class="box-input">${deliveryDateVal || '-'}</div>
            </div>
          </div>
        </div>

        <!-- THREE UNIFORM SUMMARY BOXES: CLIENT NAME, PRIORITY, IS DYEING REQUIRED -->
        <div class="summary-boxes-row">
          <div class="summary-box">
            <div class="summary-box-label">CLIENT NAME</div>
            <div class="summary-box-value">${canSeeClientCode ? (program.clientName || 'Standard Client') : 'Confidential'}</div>
          </div>
          <div class="summary-box">
            <div class="summary-box-label">PRIORITY</div>
            <div class="summary-box-value">${priorityVal}</div>
          </div>
          <div class="summary-box">
            <div class="summary-box-label">IS DYEING REQUIRED?</div>
            <div class="summary-box-value">${dyeingVal}</div>
          </div>
        </div>

        <!-- FABRIC & WIDTH BOX -->
        <div class="fabric-section">
          <table class="fabric-table">
            <tr>
              <td class="fabric-label">FABRIC</td>
              <td class="fabric-value">${fabricName}</td>
            </tr>
            <tr>
              <td class="fabric-label">WIDTH</td>
              <td class="fabric-value">${fabricWidth}</td>
            </tr>
          </table>
        </div>

        <!-- AVERAGE TABLE (SUB STYLES & AVERAGES) -->
        <div class="average-heading">AVERAGE</div>
        <table class="average-table">
          <thead>
            <tr>
              ${subStylesWithAverages.map((s) => `<th>${s.name}</th>`).join('')}
              ${averageUnits.hasMtr ? '<th>TOTAL MTR</th>' : ''}
              ${averageUnits.hasPcs ? '<th>TOTAL PCS</th>' : ''}
            </tr>
          </thead>
          <tbody>
            <tr class="average-val-row">
              ${subStylesWithAverages.map((s) => {
                if (s.unit !== 'PCS') return `<td>${s.average ? Number(s.average).toFixed(2) : ''}</td>`;
                const pcs = sumSubStyleRowQuantities(s.rows);
                return `<td>${pcs !== null ? `${pcs} PCS` : ''}</td>`;
              }).join('')}
              ${averageUnits.hasMtr ? `<td style="font-weight: 900;">${totalMtrAverage > 0 ? totalMtrAverage.toFixed(2) : ''}</td>` : ''}
              ${averageUnits.hasPcs ? `<td style="font-weight: 900;">${totalPcsAverage > 0 ? totalPcsAverage : ''}</td>` : ''}
            </tr>
            <tr class="average-empty-row">
              ${subStylesWithAverages.map(() => `<td></td>`).join('')}
              ${averageUnits.hasMtr ? '<td></td>' : ''}
              ${averageUnits.hasPcs ? '<td></td>' : ''}
            </tr>
          </tbody>
        </table>

        <!-- PRODUCTION BREAKDOWN GRID -->
        <div class="average-heading" style="margin-top: 10px;">PRODUCTION BREAKDOWN</div>
        <div class="grid-scroll">
        <table class="production-grid">
          <thead>
            <tr>
              <th rowspan="2" class="col-color-header">COLOR</th>
              <th colspan="2">QTY</th>
              <th rowspan="2" style="width: 25%;">SUB STYLE</th>
              <th rowspan="2" style="width: 15%;">SIZE</th>
              <th rowspan="2" style="width: 15%;">MEASUREMENT</th>
            </tr>
            <tr>
              <th class="col-qty-mtr">MTR</th>
              <th class="col-qty-pcs">PCS</th>
            </tr>
          </thead>
          <tbody>
            ${gridRows.map((row) => `
              <tr class="grid-data-row">
                <td class="cell-color">${row.color}</td>
                <td class="cell-number">${row.mtr !== '' && row.mtr !== undefined ? row.mtr : ''}</td>
                <td class="cell-number">${row.pcs !== '' && row.pcs !== undefined ? row.pcs : ''}</td>
                <td class="cell-substyle">${row.subStyle || ''}</td>
                <td class="cell-size">
                  ${row.subStyles && row.subStyles.length > 1 && row.sizes ? row.subStyles.map(s => row.sizes[s] ? `${s}: ${row.sizes[s]}` : '').filter(Boolean).join('<br>') || row.size || '' : row.size || (row.subStyles?.[0] ? row.sizes?.[row.subStyles[0]] : '') || row.sizes?.['SIZE'] || ''}
                  ${calculateProductionMeasurementTotal([row]) !== null ? `<div class="size-total">TOTAL ${formatSizeExpressionTotal(calculateProductionMeasurementTotal([row])!)}</div>` : ''}
                </td>
                <td class="cell-size">${escapeHtmlText(row.measurement || '')}</td>
              </tr>
            `).join('')}
          </tbody>
          <tfoot>
            <tr class="grid-total-row">
              <td class="cell-color">${safeActiveCategoryName} TOTALS:</td>
              <td class="cell-number">${totalMtr > 0 ? totalMtr.toFixed(2) : ''}</td>
              <td class="cell-number">${totalPcs > 0 ? totalPcs : ''}</td>
              <td colspan="3" class="grid-total-details">
                <span>TOTAL MEASUREMENT: ${totalMeasurement !== null ? formatSizeExpressionTotal(totalMeasurement) : '—'}</span>
                ${totalMtrAverage > 0 ? `<span>Fabric consumption @ ${totalMtrAverage.toFixed(2)} Mtr/Pc</span>` : ''}
              </td>
            </tr>
          </tfoot>
        </table>
        </div>
      </div>

      <!-- FOOTER: NOTE, REMARKS, SWATCHES, SIGNATURE -->
      <div class="footer-block">
        <div class="footer-left">
          <div style="display: flex; gap: 10px; margin-bottom: 8px;">
            <div style="flex: 1; border: 1.5px solid #000; padding: 4px 6px; min-height: 40px; box-sizing: border-box;">
              <div class="note-heading">NOTE:-</div>
              <div class="note-content">${noteText || ''}</div>
              ${noteQtyMtr || noteQtyPcs ? `<div class="note-content">${[
                noteQtyMtr ? `<b>QTY (MTR):</b> ${escapeHtmlText(noteQtyMtr)}` : '',
                noteQtyPcs ? `<b>QTY (PCS):</b> ${escapeHtmlText(noteQtyPcs)}` : '',
              ].filter(Boolean).join(' &nbsp;&nbsp; ')}</div>` : ''}
            </div>
            <div style="flex: 1; border: 1.5px solid #000; padding: 4px 6px; min-height: 40px; box-sizing: border-box;">
              <div class="note-heading">REMARKS:-</div>
              <div class="note-content">${remarksText || ''}</div>
            </div>
          </div>

          <!-- COLOR SWATCHES -->
          <div class="swatches-section">
            <div class="swatches-title">COLOR SWATCHES:</div>
            <div class="swatches-row">
              ${swatches.length > 0
                ? swatches.map((s) => `
                  <div class="swatch-card">
                    <div class="fabric-swatch" style="background-color: ${s.color || '#e2e8f0'};">
                      <span class="swatch-staple"></span>
                    </div>
                    ${s.name ? `<span class="swatch-name" title="${s.name}">${s.name}</span>` : ''}
                  </div>
                `).join('')
                : `
                  <div class="swatch-card">
                    <div class="swatch-empty-box"><span class="swatch-staple"></span></div>
                    <span class="swatch-name">Attach Swatch</span>
                  </div>
                  <div class="swatch-card">
                    <div class="swatch-empty-box"><span class="swatch-staple"></span></div>
                    <span class="swatch-name">Attach Swatch</span>
                  </div>
                  <div class="swatch-card">
                    <div class="swatch-empty-box"><span class="swatch-staple"></span></div>
                    <span class="swatch-name">Attach Swatch</span>
                  </div>
                  <div class="swatch-card">
                    <div class="swatch-empty-box"><span class="swatch-staple"></span></div>
                    <span class="swatch-name">Attach Swatch</span>
                  </div>
                `
              }
            </div>
          </div>
        </div>

        <div class="footer-right">
          <div class="signature-title">SIGNATURE</div>
          <div class="signature-line"></div>
        </div>
      </div>

    </div>
    `;
  };



  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Production Sheet (${safeCategoryLabel}) - ${serialNo}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 8mm 10mm 8mm 10mm;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      background-color: #f1f5f9;
      color: #000000;
      font-family: Arial, "Helvetica Neue", Helvetica, sans-serif;
      font-size: 11px;
      line-height: 1.2;
      padding: 16px;
    }
    .no-print-bar {
      max-width: 210mm;
      margin: 0 auto 12px auto;
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #111827;
      color: #ffffff;
      padding: 8px 16px;
      border-radius: 6px;
      font-size: 12px;
    }
    .btn {
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 14px;
      border-radius: 4px;
      font-size: 12px;
      font-weight: 700;
      border: none;
      transition: opacity 0.15s;
    }
    .btn-primary {
      background: #2563eb;
      color: #ffffff;
    }
    .btn-outline {
      background: #374151;
      color: #ffffff;
    }
    .btn:hover {
      opacity: 0.9;
    }

    /* AUTHENTIC SPEC SHEET CONTAINER */
    .sheet-wrapper {
      max-width: 200mm;
      min-height: 280mm;
      margin: 0 auto;
      background: #ffffff;
      border: 2px solid #000000;
      padding: 16px 20px;
      position: relative;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }

    /* TOP HEADER: PRODUCTION SHEET (IN PLACE OF JBBJ) */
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

    /* Header fields wrap onto the next line when the page is narrow (phones), so labels and boxes never overlap. */
    .top-meta-row {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 6px 16px;
      margin-bottom: 12px;
    }

    .meta-col-left {
      flex: 1 1 260px;
      min-width: 0;
    }
    .meta-col-right {
      flex: 1 1 240px;
      min-width: 0;
      text-align: right;
    }

    .field-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 8px;
      margin-bottom: 8px;
    }
    .field-row-right {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: 6px 8px;
      margin-bottom: 8px;
    }

    .label-bold {
      font-weight: 900;
      font-size: 13px;
      letter-spacing: 0.04em;
      margin-right: 8px;
      white-space: nowrap;
    }

    /* Value boxes grow with their text, so a long value wraps inside the box instead of spilling over its border. */
    .box-input {
      border: 1.5px solid #000000;
      min-height: 30px;
      width: 140px;
      max-width: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
      font-size: 13px;
      font-weight: 700;
      font-family: inherit;
      line-height: 1.2;
      padding: 4px 6px;
      overflow-wrap: anywhere;
      background: #ffffff;
    }

    .box-serial {
      border: 1.5px solid #000000;
      height: 30px;
      width: 110px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
      font-weight: 900;
      background: #ffffff;
      letter-spacing: 0.05em;
    }

    .line-underline {
      border-bottom: 1.5px solid #000000;
      min-width: 190px;
      flex: 1;
      height: 22px;
      font-weight: 700;
      font-size: 13px;
      padding-left: 6px;
      display: flex;
      align-items: flex-end;
    }

    /* SUMMARY BOXES (3 UNIFORM BOXES) */
    .summary-boxes-row {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-bottom: 12px;
    }
    .summary-box {
      flex: 1 1 150px;
      min-width: 0;
      border: 1.5px solid #000000;
      padding: 6px 10px;
      background: #ffffff;
      min-height: 48px;
      box-sizing: border-box;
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
    }

    /* FABRIC & WIDTH BOX */
    .fabric-section {
      margin-bottom: 14px;
    }

    .fabric-table {
      width: 100%;
      border-collapse: collapse;
      border: 1.5px solid #000000;
    }
    .fabric-table td {
      border: 1.5px solid #000000;
      padding: 6px 10px;
      font-size: 12px;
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
    .average-table th, .average-table td {
      border: 1.5px solid #000000;
      padding: 5px 4px;
      font-size: 11px;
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

    /* MAIN COLOR & SIZE BREAKDOWN TABLE */
    .production-grid {
      width: 100%;
      border-collapse: collapse;
      border: 1.5px solid #000000;
      margin-bottom: 14px;
      text-align: center;
    }
    /* Narrow screens scroll this table sideways inside its own frame; words in headings are never split. */
    .grid-scroll {
      max-width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    .production-grid th, .production-grid td {
      border: 1.5px solid #000000;
      padding: 3.5px 3px;
      font-size: 11px;
    }
    .production-grid td {
      overflow-wrap: anywhere;
    }
    .production-grid th {
      min-width: max-content;
    }
    .production-grid th {
      font-weight: 900;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      background: #ffffff;
    }

    .col-color-header {
      width: 15%;
      font-size: 13px;
      font-weight: 900;
    }
    .col-qty-pcs {
      width: 9%;
      font-weight: 900;
    }
    .col-qty-mtr {
      width: 10%;
      font-weight: 900;
    }

    .grid-data-row {
      height: 25px;
    }
    .grid-data-row td {
      height: 25px;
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
      height: 28px;
      border: 1.5px solid #000000;
      padding: 3.5px 3px;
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

    /* FOOTER SECTION: NOTE, SWATCHES, SIGNATURE */
    .footer-block {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      padding-top: 6px;
    }

    .footer-left {
      width: 60%;
    }
    .note-heading {
      font-size: 12px;
      font-weight: 900;
      letter-spacing: 0.04em;
      margin-bottom: 8px;
    }
    .note-content {
      font-size: 11px;
      color: #1f2937;
      margin-bottom: 10px;
      min-height: 18px;
    }

    /* COLOR SWATCH SAMPLES */
    .swatches-section {
      margin-top: 8px;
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
      gap: 10px;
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
      clip-path: polygon(0% 4%, 4% 0%, 8% 4%, 12% 0%, 16% 4%, 20% 0%, 24% 4%, 28% 0%, 32% 4%, 36% 0%, 40% 4%, 44% 0%, 48% 4%, 52% 0%, 56% 4%, 60% 0%, 64% 4%, 68% 0%, 72% 4%, 76% 0%, 80% 4%, 84% 0%, 88% 4%, 92% 0%, 96% 4%, 100% 0%, 96% 4%, 100% 8%, 96% 12%, 100% 16%, 96% 20%, 100% 24%, 96% 28%, 100% 32%, 96% 36%, 100% 40%, 96% 44%, 100% 48%, 96% 52%, 100% 56%, 96% 60%, 100% 64%, 96% 68%, 100% 72%, 96% 76%, 100% 80%, 96% 84%, 100% 88%, 96% 92%, 100% 96%, 96% 100%, 100% 96%, 96% 100%, 92% 96%, 88% 100%, 84% 96%, 80% 100%, 76% 96%, 72% 100%, 68% 96%, 64% 100%, 60% 96%, 56% 100%, 52% 96%, 48% 100%, 44% 96%, 40% 100%, 36% 96%, 32% 100%, 28% 96%, 24% 100%, 20% 96%, 16% 100%, 12% 96%, 8% 100%, 4% 96%, 0% 100%, 4% 96%, 0% 92%, 4% 88%, 0% 84%, 4% 80%, 0% 76%, 4% 72%, 0% 68%, 4% 64%, 0% 60%, 4% 56%, 0% 52%, 4% 48%, 0% 44%, 4% 40%, 0% 36%, 4% 32%, 0% 28%, 4% 24%, 0% 20%, 4% 16%, 0% 12%, 4% 8%, 0% 4%);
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
      max-width: 55px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .footer-right {
      width: 32%;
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

    /* PRINT RULES */
    @media print {
      .grid-scroll {
        overflow: visible;
      }
      body {
        background: transparent;
        padding: 0;
      }
      .no-print-bar {
        display: none !important;
      }
      /* One sheet per printed page, on A4 or Letter: the box fits its content (no fixed height that
         pushes the notes / swatches / signature onto a second page) and the empty grid rows are shorter. */
      .sheet-wrapper {
        border: 2px solid #000000 !important;
        margin: 0;
        padding: 14px 18px;
        width: 100%;
        max-width: 100%;
        min-height: 0;
        justify-content: flex-start;
        gap: 14px;
        box-shadow: none;
        page-break-after: always;
        break-after: page;
      }
      .grid-data-row,
      .grid-data-row td {
        height: 20px;
      }
      .sheet-wrapper:last-child {
        page-break-after: auto;
        break-after: auto;
        margin-bottom: 0;
      }
    }
  </style>
</head>
<body>

  ${targetCategories.map((cat) => renderSingleSheet(cat)).join('\n')}
</body>
</html>`;
}

/**
 * Download Production Sheet as an offline HTML file
 */
export async function downloadProductionSheetHtml(program: any, category: GarmentCategory | 'ALL' = 'ALL') {
  try {
    const completeProgram = await loadProgramDocument(program);
    const html = generateProductionSheetHtml(completeProgram, category);
    const serialNo = completeProgram.programSerialNo || completeProgram.programNumber || 'PRG-SHEET';
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const categoryName = category === 'ALL' || category === 'TOP' || category === 'BOTTOM' || category === 'DUPATTA'
      ? category
      : extractSubStylesAndGrid(completeProgram, category).topName.trim() || 'INPUT';
    a.download = `Production_Sheet${category === 'ALL' ? 's_All' : `_${String(categoryName).replace(/[^a-z0-9_-]+/gi, '_')}`}_${serialNo}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The production sheet could not be downloaded.';
    window.alert(`Production sheet download failed: ${message}`);
  }
}

/**
 * Open print window for the Production Sheet
 */
export function printProductionSheet(program: any, category: GarmentCategory | 'ALL' = 'ALL') {
  const printWindow = openDocumentWindow('Production Sheet');
  if (printWindow) {
    void (async () => {
      try {
        const completeProgram = await loadProgramDocument(program);
        printWindow.document.open();
        printWindow.document.write(generateProductionSheetHtml(completeProgram, category));
        printWindow.document.close();
        printWhenReady(printWindow);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to print production sheet.';
        showDocumentWindowMessage(printWindow, 'Production Sheet', `Could not open the production sheet. ${message}`);
        window.alert(`Production sheet print failed: ${message}`);
      }
    })();
  } else {
    void downloadProductionSheetHtml(program, category);
  }
}

/**
 * Wilcom Form Re-exports (Backwards Compatibility)
 * Dedicated Wilcom implementation now resides in @/lib/download-wilcom.
 */
export {
  generateWilcomFormHtml,
  downloadWilcomFormHtml,
  printWilcomForm,
} from './download-wilcom';
