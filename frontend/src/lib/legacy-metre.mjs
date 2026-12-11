// Legacy metre garments (decision 8.1, option a, extended to Inventory).
//
// Before stitched output was counted in PCS, Stitching sent its lines to Finishing in the unit they were cut in,
// often MTR. Those historical lines may finish their journey in that unit, unconverted:
//   Stitching -> Finishing -> Steam Press -> Final QC -> Inventory
// Every new garment transfer stays PCS-only. A line is a legacy metre line only when its recorded transfer history,
// written by the server when each challan was issued, proves it descends from a Stitching -> Finishing transfer made
// in that same unit. Its unit alone never makes it legacy, and nothing the client sends is taken as proof.
//
// Pure rules: the database is reached only through the `loader` passed in (lib/legacy-metre-server.ts in the app,
// plain objects in the tests).

const PCS = 'PCS';
// Inventory <- Final QC <- Steam Press <- Finishing is 4 steps; each Final QC rework loop adds 2.
const MAX_DEPTH = 24;

/**
 * Department -> the incoming routes a legacy line may have arrived on. `root` marks the first legacy step: the
 * Stitching line that sent the garments in metres, the step after which nothing older is needed.
 */
export const LEGACY_METRE_EDGES = Object.freeze({
  FINISHING: [{ from: 'STITCHING', challanType: 'STITCHING_TO_FINISHING', kind: 'PASS', root: true }],
  STEAM_PRESS: [
    { from: 'FINISHING', challanType: 'FINISHING_TO_STEAM_PRESS', kind: 'PASS' },
    // Final QC rework returned on a challan (earlier versions; rework is now routed without one, see below).
    { from: 'FINAL_CHECK', challanType: 'REWORK_RETURN', kind: 'REWORK' },
  ],
  FINAL_CHECK: [{ from: 'STEAM_PRESS', challanType: 'STEAM_PRESS_TO_FINAL_CHECK', kind: 'PASS' }],
  INVENTORY: [{ from: 'FINAL_CHECK', challanType: 'FINAL_CHECK_TO_INVENTORY', kind: 'PASS' }],
});

/** Department -> the QC department whose REWORK decision creates a rework line here directly (origin REWORK). */
export const LEGACY_METRE_REWORK_SOURCE = Object.freeze({ STEAM_PRESS: 'FINAL_CHECK' });

/** Departments where a legacy metre line can exist. */
export const LEGACY_METRE_DEPARTMENTS = Object.freeze(Object.keys(LEGACY_METRE_EDGES));

export const LEGACY_METRE_REASON = Object.freeze({
  ELIGIBLE: 'Legacy line: sent from Stitching in this unit before stitched garments were counted in pieces.',
  NOT_METRE: 'The line is in PCS; the legacy rule does not apply.',
  DEPARTMENT: 'Legacy metre lines exist only in Finishing, Steam Press, Final QC and Inventory.',
  NO_INBOUND: 'The incoming challan line this line came on was not found.',
  INBOUND_UNIT: 'The incoming challan line is in a different unit from this line.',
  NO_TRANSFER: 'No recorded transfer created the incoming challan line (it was not issued from a department workflow).',
  SEVERAL_TRANSFERS: 'More than one transfer claims the incoming challan line; the history is ambiguous.',
  ROUTE: 'The incoming challan line did not come on a route a legacy line can take.',
  TRANSFER_UNIT: 'The transfer that sent this line was not made in this unit.',
  REWORK_SOURCE: 'The rework line does not lead back to a Final QC line in this unit.',
  CYCLE: 'The transfer history loops back on itself.',
  TOO_DEEP: 'The transfer history is longer than any legacy route.',
});

const unitOf = (v) => String(v || '').trim().toUpperCase();

/**
 * Whether `item` is a legacy metre garment line, proven from its transfer history.
 * @param {any} item work line: { id, itemNumber, departmentCode, uom, origin?, reworkSourceItemId?, inboundChallanId, inboundChallanItemId }
 * @param {{
 *   inboundLine: (item: any) => Promise<{ id: string, uom: string, challanId: string } | null>,
 *   transfersInto: (challanItemId: string) => Promise<Array<{ kind: string, uom: string, challanId: string, challan: { challanType: string, fromDepartment: string, toDepartment: string }, workItem: any }>>,
 *   item: (id: string) => Promise<any | null>,
 * }} loader
 * @returns {Promise<{ eligible: boolean, code: string, reason: string, chain: string[] }>}
 *   chain: item numbers from this line back to the Stitching line that sent it (when eligible), else as far as proven.
 */
export async function resolveLegacyMetre(item, loader) {
  const chain = [];
  const seen = new Set();
  const no = (code) => ({ eligible: false, code, reason: LEGACY_METRE_REASON[code], chain });
  const unit = unitOf(item?.uom);
  if (!unit || unit === PCS) return no('NOT_METRE');
  let line = item;
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    if (!line || seen.has(line.id)) return no('CYCLE');
    seen.add(line.id);
    chain.push(line.itemNumber || line.id);
    if (unitOf(line.uom) !== unit) return no('TRANSFER_UNIT');
    const dept = String(line.departmentCode || '').toUpperCase();
    const edges = LEGACY_METRE_EDGES[dept];
    if (!edges) return no('DEPARTMENT');

    // A rework line created directly by a QC decision: it is the QC line's garments, so that line must be legacy.
    if (line.origin === 'REWORK') {
      const sourceDept = LEGACY_METRE_REWORK_SOURCE[dept];
      const source = sourceDept && line.reworkSourceItemId ? await loader.item(line.reworkSourceItemId) : null;
      if (!source || String(source.departmentCode || '').toUpperCase() !== sourceDept || unitOf(source.uom) !== unit) return no('REWORK_SOURCE');
      line = source;
      continue;
    }

    const inbound = await loader.inboundLine(line);
    if (!inbound || inbound.challanId !== line.inboundChallanId) return no('NO_INBOUND');
    if (unitOf(inbound.uom) !== unit) return no('INBOUND_UNIT');
    const transfers = await loader.transfersInto(inbound.id);
    if (transfers.length === 0) return no('NO_TRANSFER');
    if (transfers.length > 1) return no('SEVERAL_TRANSFERS');
    const t = transfers[0];
    const edge = edges.find(
      (e) =>
        t.challanId === line.inboundChallanId &&
        t.challan?.challanType === e.challanType &&
        String(t.challan?.fromDepartment || '').toUpperCase() === e.from &&
        String(t.challan?.toDepartment || '').toUpperCase() === dept &&
        String(t.workItem?.departmentCode || '').toUpperCase() === e.from &&
        t.kind === e.kind,
    );
    if (!edge) return no('ROUTE');
    if (unitOf(t.uom) !== unit || unitOf(t.workItem?.uom) !== unit) return no('TRANSFER_UNIT');
    if (edge.root) {
      chain.push(t.workItem.itemNumber || t.workItem.id);
      return { eligible: true, code: 'ELIGIBLE', reason: LEGACY_METRE_REASON.ELIGIBLE, chain };
    }
    line = t.workItem;
  }
  return no('TOO_DEEP');
}

/**
 * Unit rule for a PASS challan whose destination takes garments in `passUnit` only.
 * Allowed: every line in passUnit; or every line a proven legacy metre line, all in one unit (a legacy challan).
 * Refused: any other line in another unit, and legacy lines mixed with PCS lines or with lines in another unit.
 * @param {string|null} unit header unit of the lines (MIXED when they differ)
 * @param {boolean[]} legacyFlags proven legacy status of each line
 * @returns {{ ok: true, legacy: boolean } | { ok: false, reason: 'UNIT' | 'MIXED_LEGACY' }}
 */
export function passUnitCheck(unit, passUnit, legacyFlags) {
  if (unit === passUnit) return { ok: true, legacy: false };
  const flags = Array.from(legacyFlags || []);
  if (flags.length > 0 && flags.every(Boolean)) {
    return unit && unit !== 'MIXED' ? { ok: true, legacy: true } : { ok: false, reason: 'MIXED_LEGACY' };
  }
  return { ok: false, reason: flags.some(Boolean) ? 'MIXED_LEGACY' : 'UNIT' };
}
