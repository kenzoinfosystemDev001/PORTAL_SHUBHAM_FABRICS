// Material types of the garment chain: Recutting -> Stitching -> Finishing -> Steam Press -> Final QC.
// Pure rules, no database or framework imports (used by the server workflow and the screens).
//
// CUTTING_PIECES: fabric pieces cut by Recutting and sent to Stitching. Quantities keep their cut unit (MTR or PCS).
// STITCHED_CLOTHES: garments completed by Stitching and carried on from Finishing. Always counted in PCS.
//
// The two are never merged: each challan type belongs to exactly one material type, and a stitched-clothes
// hand-off refuses any line that is not in PCS (a metre line is cutting fabric, never a garment).

export const MATERIAL_TYPE = Object.freeze({
  CUTTING_PIECES: 'CUTTING_PIECES',
  STITCHED_CLOTHES: 'STITCHED_CLOTHES',
});

export const STITCHED_CLOTHES_UNIT = 'PCS';

const MATERIAL_BY_CHALLAN_TYPE = Object.freeze({
  RECUTTING_TO_STITCHING: MATERIAL_TYPE.CUTTING_PIECES,
  STITCHING_TO_FINISHING: MATERIAL_TYPE.STITCHED_CLOTHES,
  FINISHING_TO_STEAM_PRESS: MATERIAL_TYPE.STITCHED_CLOTHES,
  STEAM_PRESS_TO_FINAL_CHECK: MATERIAL_TYPE.STITCHED_CLOTHES,
});

/** Material type a challan carries, from its challan type. Null for every other challan type (historical or unrelated). */
export function materialTypeOf(challanType) {
  return MATERIAL_BY_CHALLAN_TYPE[String(challanType || '')] ?? null;
}

/** Name shown on screens and printed challans. */
export function materialLabel(material) {
  return material === MATERIAL_TYPE.STITCHED_CLOTHES ? 'Stitched Clothes' : material === MATERIAL_TYPE.CUTTING_PIECES ? 'Cutting Pieces' : '';
}

/**
 * Error for a line that may not leave as this material, or null when it may.
 * Stitched clothes are PCS only; cutting pieces keep their own MTR / PCS and are not checked here.
 * @returns {string | null}
 */
export function stitchedClothesUnitError(material, uom) {
  if (material !== MATERIAL_TYPE.STITCHED_CLOTHES) return null;
  if (uom === STITCHED_CLOTHES_UNIT) return null;
  return `Stitched clothes are counted in ${STITCHED_CLOTHES_UNIT}. A ${uom || 'non-piece'} line is cutting fabric and cannot be sent as stitched garments.`;
}
