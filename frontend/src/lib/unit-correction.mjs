// Line unit correction: a received line carries one unit (MTR or PCS) and every quantity on it is in that unit.
// While nothing has been recorded on the line yet, its unit may be corrected (for example a cut entered as MTR that
// was really counted in pieces). The number is kept as it is and the change is audited; it is never converted.
// Once any quantity, HOLD, inspection, allocation or transfer exists, the unit is fixed.

export const LINE_UNITS = Object.freeze(['MTR', 'PCS']);

/** Counters that are all zero on a line where nothing has been recorded yet. */
export const ACTIVITY_FIELDS = Object.freeze([
  'takenQuantity',
  'processedQuantity',
  'defectQuantity',
  'heldQuantity',
  'transferredQuantity',
  'passedQuantity',
  'rejectedQuantity',
  'reworkQuantity',
  'rejectSentQuantity',
  'reworkSentQuantity',
  'stitchedPieces',
  'stitchedSentPieces',
]);

const unitOf = (value) => String(value ?? '').trim().toUpperCase();
const isWhole = (value) => value === null || value === undefined || Number.isInteger(Number(value));

/**
 * Departments whose lines may change unit. Finishing, Steam Press and Final QC receive finished garments in PCS by
 * rule, and Inventory holds stock; their lines never change unit. Stitching's own lines are cutting material and may.
 * @param {{ passUnit?: string, stitchedOutput?: boolean, garmentStock?: boolean }} cfg
 */
export function departmentAllowsUnitCorrection(cfg) {
  if (!cfg) return false;
  if (cfg.garmentStock) return false;
  if (cfg.passUnit && !cfg.stitchedOutput) return false;
  return true;
}

/** Departments whose lines keep the unit they were received in (finished garments and stock). */
export const UNIT_FIXED_DEPARTMENTS = Object.freeze(['FINISHING', 'STEAM_PRESS', 'FINAL_CHECK', 'INVENTORY']);

/** The same rule by department code, for screens (the server checks both). */
export function unitCorrectionAllowedFor(code) {
  return Boolean(code) && !UNIT_FIXED_DEPARTMENTS.includes(String(code).toUpperCase());
}

/**
 * Whether the line's unit can still change, from the line itself (counters, and the transfers, inspections and
 * allocations when loaded). The server adds the records it holds apart (HOLD history, stitched output, lines made from
 * this one) before it changes anything.
 * @param {any} item
 * @param {{ next?: string, extra?: { holds?: number, stitchedOutputs?: number, downstream?: number } }} [options]
 * @returns {{ ok: true, from: string, to: string | null } | { ok: false, code: string, error: string }}
 */
export function unitCorrectionCheck(item, options = {}) {
  const from = unitOf(item?.uom);
  const to = options.next === undefined ? null : unitOf(options.next);
  if (!item) return { ok: false, code: 'NOT_FOUND', error: 'Line not found.' };
  if (to !== null && !LINE_UNITS.includes(to)) return { ok: false, code: 'UNIT', error: 'Choose MTR or PCS.' };
  if (item.status === 'AWAITING_RECEIPT') return { ok: false, code: 'NOT_RECEIVED', error: 'Receive the line first; its unit can be corrected before any work is recorded.' };
  const extra = options.extra || {};
  const recorded =
    item.status !== 'RECEIVED' ||
    ACTIVITY_FIELDS.some((f) => Number(item[f] || 0) !== 0) ||
    ['transfers', 'inspections', 'allocations'].some((k) => Array.isArray(item[k]) && item[k].length > 0) ||
    ['holds', 'stitchedOutputs', 'downstream'].some((k) => Number(extra[k] || 0) > 0);
  if (recorded) {
    return { ok: false, code: 'RECORDED', error: `Work is already recorded on this line in ${from}, so its unit can no longer change.` };
  }
  if (to === null) return { ok: true, from, to };
  if (to === from) return { ok: true, from, to };
  if (to === 'PCS' && !(isWhole(item.receivedQuantity) && isWhole(item.expectedQuantity))) {
    return { ok: false, code: 'WHOLE', error: `${Number(item.receivedQuantity ?? item.expectedQuantity)} ${from} is not a whole number, so it cannot be recorded as pieces.` };
  }
  if (unitOf(item.receivedUnitQuantityUom) === to) {
    return {
      ok: false,
      code: 'SECOND_QUANTITY',
      error: `This line also records ${Number(item.receivedUnitQuantity)} ${to} as its second quantity; its unit cannot become ${to}.`,
    };
  }
  return { ok: true, from, to };
}

/**
 * A save names the unit its figures were entered in (the unit the screen showed). If the line's unit has changed
 * since, the figures are refused rather than read in the new unit. A request without a unit is read in the line's unit.
 * @returns {string | null} the error, or null
 */
export function unitMismatchError(item, sentUnit) {
  const sent = unitOf(sentUnit);
  if (!sent) return null;
  const now = unitOf(item?.uom);
  return sent === now ? null : `This line is now in ${now}; the figures were entered in ${sent}. Refresh and enter them again.`;
}

/** The unit the line was issued in, when it differs from the line's unit now (a corrected line). */
export function correctedFromUnit(item) {
  const issued = unitOf(item?.inboundChallan?.items?.find?.((l) => l.id === item?.inboundChallanItemId)?.uom);
  return issued && issued !== unitOf(item?.uom) ? issued : null;
}
