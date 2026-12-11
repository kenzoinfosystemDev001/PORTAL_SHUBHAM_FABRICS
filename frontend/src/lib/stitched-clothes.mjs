// Stitched clothes: garments Stitching has actually completed, counted in PCS and kept apart from the cutting
// quantity the line was received in (MTR or PCS, never converted). Pure rules, no database or framework imports.
//
//   stitchedPieces      garments stitched so far (PCS), the sum of the StitchedOutputRecord entries
//   stitchedSentPieces  garments already sent to Finishing on Stitched Clothes challans (PCS)
//   available           stitchedPieces - stitchedSentPieces: what the next Stitched Clothes challan may carry

import { receivedBasis } from './work-items.mjs';

export const GARMENT_CATEGORIES = Object.freeze(['TOP', 'BOTTOM', 'DUPATTA', 'OTHERS']);

const round = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

/** Stitched garments not yet sent onward, in PCS. */
export function stitchedAvailable(item) {
  return round(Math.max(0, (Number(item?.stitchedPieces) || 0) - (Number(item?.stitchedSentPieces) || 0)));
}

/** Garment type of a line, grouped to the four categories the brief names. Anything unrecognised is OTHERS. */
export function garmentCategoryOf(item) {
  const c = String(item?.garmentCategory || '').trim().toUpperCase();
  return GARMENT_CATEGORIES.includes(c) ? c : 'OTHERS';
}

/**
 * Validates one stitched-output entry for a line (quantity in PCS).
 * Refused: not a whole piece, not above zero, a line not yet received, a line already transferred, a line on HOLD,
 * and (for lines received in PCS) more garments than were received.
 * @returns {{ ok: true, quantity: number, cumulative: number } | { ok: false, error: string }}
 */
export function validateStitchedOutputEntry(item, raw) {
  if (!item) return { ok: false, error: 'Work item not found.' };
  if (raw === undefined || raw === null || String(raw).trim() === '') return { ok: false, error: 'Enter the stitched quantity in PCS.' };
  const quantity = Number(raw);
  if (!Number.isFinite(quantity)) return { ok: false, error: 'Stitched quantity must be a number of pieces.' };
  if (!Number.isInteger(quantity)) return { ok: false, error: 'Stitched quantity must be a whole number of pieces.' };
  if (quantity <= 0) return { ok: false, error: 'Stitched quantity must be greater than zero.' };
  if (item.status === 'AWAITING_RECEIPT') return { ok: false, error: `${item.itemNumber || 'This line'} is not received yet.` };
  if (item.status === 'TRANSFERRED') return { ok: false, error: `${item.itemNumber || 'This line'} has been fully transferred.` };
  if ((Number(item.heldQuantity) || 0) > 0) return { ok: false, error: `${item.itemNumber || 'This line'} is on HOLD; release the HOLD before recording stitched garments.` };
  const cumulative = round((Number(item.stitchedPieces) || 0) + quantity);
  if (item.uom === 'PCS') {
    const received = receivedBasis(item);
    if (cumulative > received) {
      return { ok: false, error: `Only ${round(received - (Number(item.stitchedPieces) || 0))} more PCS can be recorded: ${received} PCS were received and ${round(item.stitchedPieces || 0)} are already stitched.` };
    }
  }
  return { ok: true, quantity, cumulative };
}

/**
 * Validates the lines of a Stitched Clothes challan: whole pieces, within each line's available garments, and a line
 * repeated on several entries may not exceed what it has. Every line is PCS; nothing is taken from a metre balance.
 * @param {Array<{ workItemId: string, quantity: unknown }>} lines
 * @param {Map<string, any>} itemsById
 * @returns {{ ok: true, total: number } | { ok: false, error: string }}
 */
export function validateStitchedTransferLines(lines, itemsById) {
  if (!Array.isArray(lines) || lines.length === 0) return { ok: false, error: 'Add at least one garment to send.' };
  const sent = new Map();
  let total = 0;
  for (const [index, line] of lines.entries()) {
    const n = index + 1;
    const item = itemsById.get(line.workItemId);
    if (!item) return { ok: false, error: `Line ${n}: work item not found.` };
    const name = item.itemNumber || item.fabricName || 'Garment';
    if ((Number(item.heldQuantity) || 0) > 0) return { ok: false, error: `Line ${n}: ${name} is on HOLD and cannot be sent.` };
    const quantity = Number(line.quantity);
    if (!Number.isFinite(quantity) || !Number.isInteger(quantity) || quantity <= 0) return { ok: false, error: `Line ${n}: enter a whole number of PCS greater than zero.` };
    const after = round((sent.get(line.workItemId) || 0) + quantity);
    sent.set(line.workItemId, after);
    const available = stitchedAvailable(item);
    if (after > available) return { ok: false, error: `Line ${n}: only ${available} PCS of ${name} are stitched and not yet sent.` };
    total = round(total + quantity);
  }
  return { ok: true, total };
}

/**
 * Garment-wise totals for a list of stitched-clothes lines, in PCS, one row per garment type (always the four).
 * expected: expectedQuantity (what the challan carries); received: receivedBasis; completed: processedQuantity
 * (finished by the department); pending: received - completed; sent: transferredQuantity. Nothing is rounded into
 * another garment type.
 *
 * Only lines recorded in PCS are garments. A line in any other unit (historical Stitching -> Finishing lines sent in
 * MTR before stitched output was recorded in PCS) is never added to a PCS total: it is returned in `notCounted`,
 * totalled in its own unit, so the screen can say so instead of showing metres as pieces.
 */
export function garmentTotals(items) {
  const zero = () => ({ lines: 0, expected: 0, received: 0, completed: 0, pending: 0, sent: 0 });
  const rows = GARMENT_CATEGORIES.map((category) => ({ category, ...zero() }));
  const byCat = new Map(rows.map((r) => [r.category, r]));
  const notCounted = { lines: 0, byUnit: {} };
  for (const item of items || []) {
    const uom = String(item?.uom || '').toUpperCase();
    if (uom !== 'PCS') {
      notCounted.lines += 1;
      const unit = uom || 'UNKNOWN';
      const qty = receivedBasis(item) || Number(item?.expectedQuantity) || 0;
      notCounted.byUnit[unit] = round((notCounted.byUnit[unit] || 0) + qty);
      continue;
    }
    const row = byCat.get(garmentCategoryOf(item));
    const received = receivedBasis(item);
    const completed = round(Math.min(received, Number(item.processedQuantity) || 0));
    row.lines += 1;
    row.expected = round(row.expected + (Number(item.expectedQuantity) || 0));
    row.received = round(row.received + received);
    row.completed = round(row.completed + completed);
    row.pending = round(row.pending + Math.max(0, round(received - completed)));
    row.sent = round(row.sent + (Number(item.transferredQuantity) || 0));
  }
  const total = rows.reduce(
    (acc, r) => ({
      lines: acc.lines + r.lines,
      expected: round(acc.expected + r.expected),
      received: round(acc.received + r.received),
      completed: round(acc.completed + r.completed),
      pending: round(acc.pending + r.pending),
      sent: round(acc.sent + r.sent),
    }),
    zero(),
  );
  return { rows, total, notCounted };
}
