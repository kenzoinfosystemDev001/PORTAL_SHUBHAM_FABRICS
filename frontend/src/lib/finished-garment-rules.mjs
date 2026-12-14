// Finished garments: pure rules shared by the server and the screens. No database or framework imports.
// A finished garment is one complete garment, counted in PCS. Stitching substyles (TOP FRONT, TOP BACK ...) are never
// garments; they stay on the stitching lines.

/** Complete garment types. Extend this list to add a type; nothing else needs to change. */
export const GARMENT_TYPES = Object.freeze(['TOP', 'BOTTOM', 'DUPATTA', 'OTHER']);

/** Status values of a finished garment record. */
export const GARMENT_STATUSES = Object.freeze(['ACTIVE', 'VOID']);

/** Movement kinds recorded in the append-only history. Phase 2 adds more here. */
export const MOVEMENT_KINDS = Object.freeze(['CREATED', 'ISSUED', 'VOIDED']);

/** Words that name a stitching substyle, never a complete garment. */
const SUBSTYLE_WORDS = /\b(FRONT|BACK|SLEEVE|YOKE|NECK|PANEL|PIECE|PART)\b/i;

/** True when a name is a stitching substyle (for example "TOP FRONT") rather than a complete garment type. */
export function isSubstyleName(value) {
  const text = String(value ?? '').trim();
  if (!text) return false;
  return SUBSTYLE_WORDS.test(text) && !GARMENT_TYPES.includes(text.toUpperCase());
}

/**
 * Normalises a garment type. Returns the canonical type, or null when it is not a complete garment type
 * (substyles and unknown words are refused, never mapped).
 */
export function normalizeGarmentType(value) {
  const text = String(value ?? '').trim().toUpperCase();
  if (!text || isSubstyleName(text)) return null;
  return GARMENT_TYPES.includes(text) ? text : null;
}

/** A finished quantity: a whole number of pieces, greater than zero. */
export function validateCompletedPcs(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return { ok: false, error: 'Enter the completed quantity in PCS.' };
  const quantity = Number(raw);
  if (!Number.isFinite(quantity)) return { ok: false, error: 'The completed quantity must be a number of pieces.' };
  if (!Number.isInteger(quantity)) return { ok: false, error: 'The completed quantity must be a whole number of pieces.' };
  if (quantity <= 0) return { ok: false, error: 'The completed quantity must be greater than zero.' };
  return { ok: true, quantity };
}

/** Input check for creating a finished garment record. */
export function validateNewGarment(input) {
  const type = normalizeGarmentType(input?.garmentType);
  if (!type) {
    return { ok: false, error: `Choose a complete garment type: ${GARMENT_TYPES.join(', ')}. Stitching parts such as TOP FRONT are not garments.` };
  }
  const qty = validateCompletedPcs(input?.quantityPcs);
  if (!qty.ok) return qty;
  return { ok: true, garmentType: type, quantityPcs: qty.quantity };
}

/** PCS still available to issue from a finished garment record. */
export function availableToIssue(garment) {
  if (!garment || garment.status !== 'ACTIVE') return 0;
  return Math.max(0, Math.round((Number(garment.quantityPcs) || 0) - (Number(garment.issuedPcs) || 0)));
}

/**
 * Checks a quantity to issue from one garment record. Partial issue is allowed; over-issue and non-PCS
 * quantities are refused.
 */
export function validateIssueQuantity(garment, raw) {
  if (!garment) return { ok: false, error: 'Finished garment not found.' };
  if (garment.status !== 'ACTIVE') return { ok: false, error: `${garment.garmentNumber} is void and cannot be sent.` };
  const qty = validateCompletedPcs(raw);
  if (!qty.ok) return qty;
  const available = availableToIssue(garment);
  if (qty.quantity > available) {
    return { ok: false, error: `Only ${available} PCS of ${garment.garmentNumber} are available to send.` };
  }
  return { ok: true, quantity: qty.quantity };
}

/**
 * Checks a void. Only an active garment with nothing issued can be voided, and a reason is mandatory. The caller
 * must also check that the actor is an Admin.
 */
export function validateVoid(garment, reason) {
  if (!garment) return { ok: false, error: 'Finished garment not found.' };
  if (garment.status !== 'ACTIVE') return { ok: false, error: `${garment.garmentNumber} is already void.` };
  if (Number(garment.issuedPcs) > 0) {
    return { ok: false, error: `${garment.garmentNumber} has ${garment.issuedPcs} PCS sent downstream; it cannot be voided.` };
  }
  const text = String(reason ?? '').trim();
  if (!text) return { ok: false, error: 'Enter the reason for voiding this garment.' };
  if (text.length > 300) return { ok: false, error: 'The void reason must be 300 characters or fewer.' };
  return { ok: true, reason: text };
}
