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
import { PRODUCTION_SHEET_STYLE, PRODUCTION_SHEET_FIT_SCRIPT } from '@/lib/production-sheet/print-style';
import { code128BarsSvg, productionSheetBarcodeValue } from '@/lib/barcode';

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
  // Every Production Sheet page carries a scannable Code-128 barcode of the Production Sheet number.
  const barcodeValue = productionSheetBarcodeValue(program);
  const barcodeSvg = code128BarsSvg(barcodeValue, '62mm', '7mm');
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

    // Never drop a row: at least the 14 printed rows, more when the production has more colours.
    const rowCount = Math.max(TOTAL_GRID_ROWS, productionGrid.length);
    for (let i = 0; i < rowCount; i++) {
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
              <div class="box-input box-style">${safeActiveCategoryName}</div>
              <span class="label-bold" style="margin-left: 10px;">PATTERN:</span>
              <div class="box-input box-grow">${pattern || '-'}</div>
            </div>
            ${barcodeSvg ? `
            <div class="sheet-barcode" title="Production Sheet ${escapeHtmlText(barcodeValue)}">
              ${barcodeSvg}
              <div class="sheet-barcode-text">${escapeHtmlText(barcodeValue)}</div>
            </div>` : ''}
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
        
        <table class="production-grid">
          <colgroup>
            <col style="width: 17%;">
            <col style="width: 11%;">
            <col style="width: 10%;">
            <col style="width: 28%;">
            <col style="width: 17%;">
            <col style="width: 17%;">
          </colgroup>
          <thead>
            <tr>
              <th rowspan="2" class="col-color-header">COLOR</th>
              <th colspan="2">QTY</th>
              <th rowspan="2">SUB STYLE</th>
              <th rowspan="2">SIZE</th>
              <th rowspan="2">MEASUREMENT</th>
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

      <!-- FOOTER: NOTE, REMARKS, SWATCHES, SIGNATURE -->
      <div class="footer-block">
        <div class="footer-left">
          <div class="footer-note-row">
            <div class="footer-note-box">
              <div class="note-heading">NOTE:-</div>
              <div class="note-content">${noteText || ''}</div>
              ${noteQtyMtr || noteQtyPcs ? `<div class="note-content">${[
                noteQtyMtr ? `<b>QTY (MTR):</b> ${escapeHtmlText(noteQtyMtr)}` : '',
                noteQtyPcs ? `<b>QTY (PCS):</b> ${escapeHtmlText(noteQtyPcs)}` : '',
              ].filter(Boolean).join(' &nbsp;&nbsp; ')}</div>` : ''}
            </div>
            <div class="footer-note-box">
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
  <style>${PRODUCTION_SHEET_STYLE}</style>
</head>
<body>

  ${targetCategories.map((cat) => renderSingleSheet(cat)).join('\n')}
${PRODUCTION_SHEET_FIT_SCRIPT}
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
