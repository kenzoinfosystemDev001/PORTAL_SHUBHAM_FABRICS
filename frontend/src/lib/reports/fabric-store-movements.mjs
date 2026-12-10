/**
 * Pure rules for the Fabric Store reports, Phase 2: issues, challan counts, production-sheet fabric, challan-wise
 * fabric, defective fabric and the stock movement history. No database, no Excel, no framework imports, so the
 * server report code and the unit tests (fabric-store-movements.test.mjs) run the same rules.
 *
 * Rules that hold everywhere in this file:
 * - MTR and PCS are never added together. Every quantity keeps its unit; totals are per unit.
 * - Records are joined by their database IDs (programId, challanId, item id). Design numbers are shown, never used to
 *   join, so two Production Sheets with the same design stay separate.
 * - Issued quantity is what left the Store. Nothing here treats an issue as consumed or cut: the MES records no
 *   cutting or consumption event, so consumption is reported as not recorded.
 * - No date or time is invented. A value the records do not hold stays empty.
 */

import { challanStockLines, cleanFabricName, fabricNameKey, normalizeFabricStockType, normalizeStockUnit, roundQty } from '../fabric-stock-rules.mjs';

// ---- Small helpers ------------------------------------------------------------------------------------------

const text = (value) => (value === undefined || value === null ? '' : String(value));
const personName = (p) => (p ? p.fullName || p.username || '' : '');
const time = (value) => (value ? new Date(value).getTime() : NaN);
const natural = (a, b) => text(a).localeCompare(text(b), undefined, { numeric: true, sensitivity: 'base' });

/** The unit a quantity is reported under: MTR, PCS, or the stored unit (upper case) for anything else. */
export function reportUnit(raw) {
  return normalizeStockUnit(raw) || (text(raw).trim().toUpperCase() || 'UNKNOWN');
}

/** Splits a quantity into the MTR / PCS / other-unit columns. Exactly one of them carries the quantity. */
export function unitColumns(unit, quantity) {
  const q = roundQty(Number(quantity) || 0);
  return {
    mtr: unit === 'MTR' ? q : null,
    pcs: unit === 'PCS' ? q : null,
    other: unit !== 'MTR' && unit !== 'PCS' ? q : null,
  };
}

/** Adds `quantity` to totals[unit]. Units are never mixed. */
export function addToUnit(totals, unit, quantity) {
  totals[unit] = roundQty((totals[unit] || 0) + (Number(quantity) || 0));
  return totals;
}

/** Case-insensitive partial match; an empty needle matches everything. */
export function containsText(value, needle) {
  const q = text(needle).trim().toLowerCase();
  return !q || text(value).toLowerCase().includes(q);
}

/** True when the instant falls in the window ({ gte, lt } Dates). No window means every instant. */
export function inWindow(value, window) {
  if (!window) return true;
  const t = time(value);
  return Number.isFinite(t) && t >= window.gte.getTime() && t < window.lt.getTime();
}

/** True when a record matches the common text filters. Missing filters match everything. */
export function matchesFilters(row, filters = {}) {
  if (!containsText(row.fabricName, filters.fabric)) return false;
  if (!containsText(row.colour, filters.colour)) return false;
  if (filters.sheet && !(containsText(row.programNumber, filters.sheet) || containsText(row.serialNo, filters.sheet))) return false;
  if (!containsText(row.designNumber, filters.design)) return false;
  if (filters.challanNumber && text(row.challanNumber).trim().toLowerCase() !== text(filters.challanNumber).trim().toLowerCase()) return false;
  if (filters.departmentCodes && filters.departmentCodes.length > 0) {
    const codes = new Set(filters.departmentCodes.map((c) => text(c).toUpperCase()));
    const touched = [row.fromDepartment, row.toDepartment, row.reportingDepartment, row.sourceDepartment, row.department]
      .filter(Boolean)
      .map((d) => text(d).toUpperCase());
    if (!touched.some((d) => codes.has(d))) return false;
  }
  return true;
}

const sheetInfo = (program) => ({
  programNumber: text(program?.programNumber),
  serialNo: text(program?.programSerialNo),
  designNumber: text(program?.designNumber),
});

// ---- Issue register ----------------------------------------------------------------------------------------

/**
 * One row per stock line of an active Fabric Store outward challan (the same lines and quantities the stock uses),
 * then one row per manual outward entry that is not a copy of a challan.
 *
 * @param challans  Store outward challans with items, program and people (issuedBy, receivedBy, createdBy).
 * @param programsById  Map of programId -> { programNumber, programSerialNo, designNumber } for line-level sheets.
 * @param postings  Map of "CHALLAN:<id>" / "FABRIC_OUTWARD:<id>" -> ledger rows ({ id, createdAt, quantity, actorName }).
 * @param manualOutwards  FabricOutward rows that count in stock (not challan copies, quantity above zero).
 */
export function issueRows(challans, programsById, postings, manualOutwards = []) {
  const rows = [];
  for (const challan of challans) {
    if (['DRAFT', 'CANCELLED'].includes(text(challan.status).toUpperCase())) continue;
    const posted = postings.get(`CHALLAN:${challan.id}`) || [];
    const itemsById = new Map((challan.items || []).map((item) => [item.id, item]));
    challanStockLines(challan).forEach((line, index) => {
      const item = line.itemId ? itemsById.get(line.itemId) : null;
      const programId = item?.programId || challan.programId || null;
      const program = (programId && programsById.get(programId)) || challan.program || null;
      const unit = reportUnit(line.unit);
      rows.push({
        rowId: `${challan.id}:${line.itemId || index}`,
        source: 'CHALLAN',
        challanId: challan.id,
        challanItemId: line.itemId || null,
        challanNumber: text(challan.challanNumber),
        challanType: text(challan.challanType),
        status: text(challan.status),
        fromDepartment: text(challan.fromDepartment),
        toDepartment: text(challan.toDepartment),
        programId,
        ...sheetInfo(program),
        fabricName: cleanFabricName(line.fabric) || text(line.fabric),
        fabricKey: fabricNameKey(line.fabric),
        fabricType: line.type,
        colour: text(line.colour),
        width: text(item?.width),
        style: text(item?.garmentCategory || item?.styleRef),
        unit,
        quantity: roundQty(line.quantity),
        ...unitColumns(unit, line.quantity),
        plannedPcs: item?.outwardPcs ?? null,
        average: item?.outwardAverage ?? item?.average ?? null,
        issuedBy: personName(challan.issuedBy) || personName(challan.createdBy),
        receivedBy: personName(challan.receivedBy),
        // The issue date is a calendar date (the form stores no time of day). The time is when the issue was
        // posted to the stock ledger, or for challans from before the ledger, when the challan was saved.
        issueDate: challan.issuedDate || challan.createdAt,
        issueDateSource: challan.issuedDate ? 'Issue date' : 'Challan saved',
        issueRecordedAt: posted[0]?.createdAt || challan.createdAt,
        issueTimeSource: posted.length > 0 ? 'Stock ledger posting' : 'Challan saved (before the stock ledger)',
        receivedAt: challan.receivedDate || null,
        postedToLedger: posted.length > 0,
        ledgerIds: posted.map((p) => p.id).join(', '),
        remarks: text(item?.remarks || challan.remarks),
      });
    });
  }
  for (const outward of manualOutwards) {
    const posted = postings.get(`FABRIC_OUTWARD:${outward.id}`) || [];
    const unit = reportUnit(outward.unit);
    rows.push({
      rowId: `outward:${outward.id}`,
      source: 'MANUAL_OUTWARD',
      challanId: null,
      challanItemId: null,
      challanNumber: text(outward.challanNumber),
      challanType: 'MANUAL OUTWARD',
      status: text(outward.destination).toUpperCase() === 'STOCK REMOVED' ? 'STOCK REMOVED' : 'ISSUED',
      fromDepartment: 'STORE',
      toDepartment: text(outward.destination),
      // A manual outward names a design as typed text only. It is not linked to a Production Sheet, so it is not
      // joined to one by design number.
      programId: null,
      programNumber: '',
      serialNo: '',
      designNumber: text(outward.designNumber),
      fabricName: cleanFabricName(outward.itemName) || text(outward.itemName),
      fabricKey: fabricNameKey(outward.itemName),
      fabricType: normalizeFabricStockType(outward.fabricType),
      colour: text(outward.colour),
      width: '',
      style: '',
      unit,
      quantity: roundQty(outward.issueQty),
      ...unitColumns(unit, outward.issueQty),
      plannedPcs: outward.issuePcsQty ?? null,
      average: outward.avgPerPcs ?? null,
      issuedBy: text(outward.inchargeName) || (posted[0]?.actorName ?? ''),
      receivedBy: '',
      issueDate: outward.date || outward.createdAt,
      issueDateSource: 'Outward date',
      issueRecordedAt: posted[0]?.createdAt || outward.createdAt,
      issueTimeSource: posted.length > 0 ? 'Stock ledger posting' : 'Outward saved (before the stock ledger)',
      receivedAt: null,
      postedToLedger: posted.length > 0,
      ledgerIds: posted.map((p) => p.id).join(', '),
      remarks: text(outward.remarks),
    });
  }
  return rows.sort(
    (a, b) => time(a.issueDate) - time(b.issueDate) || time(a.issueRecordedAt) - time(b.issueRecordedAt) || natural(a.challanNumber, b.challanNumber),
  );
}

/**
 * Challan counts per Production Sheet and fabric. Each challan is counted once per sheet and fabric however many
 * lines it has, and each line's quantity is added once. Different units stay in different rows.
 */
export function challanCountsBySheetFabric(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!row.programId) continue;
    const key = `${row.programId}|${row.fabricKey}|${row.unit}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        programId: row.programId,
        programNumber: row.programNumber,
        serialNo: row.serialNo,
        designNumber: row.designNumber,
        fabricName: row.fabricName,
        unit: row.unit,
        challans: new Map(),
        colours: new Set(),
        departments: new Set(),
        lines: 0,
        quantity: 0,
        firstIssue: null,
        lastIssue: null,
      };
      groups.set(key, g);
    }
    if (row.challanId) g.challans.set(row.challanId, row.challanNumber);
    if (row.colour) g.colours.add(row.colour);
    if (row.toDepartment) g.departments.add(row.toDepartment);
    g.lines += 1;
    g.quantity = roundQty(g.quantity + row.quantity);
    if (!g.firstIssue || time(row.issueRecordedAt) < time(g.firstIssue)) g.firstIssue = row.issueRecordedAt;
    if (!g.lastIssue || time(row.issueRecordedAt) > time(g.lastIssue)) g.lastIssue = row.issueRecordedAt;
  }
  return [...groups.values()]
    .map((g) => ({
      programId: g.programId,
      programNumber: g.programNumber,
      serialNo: g.serialNo,
      designNumber: g.designNumber,
      fabricName: g.fabricName,
      unit: g.unit,
      challanCount: g.challans.size,
      challanNumbers: [...g.challans.values()].sort(natural).join(', '),
      lineCount: g.lines,
      quantity: g.quantity,
      ...unitColumns(g.unit, g.quantity),
      colours: [...g.colours].sort().join(', '),
      departments: [...g.departments].sort().join(', '),
      firstIssue: g.firstIssue,
      lastIssue: g.lastIssue,
    }))
    .sort((a, b) => natural(a.programNumber, b.programNumber) || natural(a.programId, b.programId) || natural(a.fabricName, b.fabricName) || natural(a.unit, b.unit));
}

/** Per Production Sheet: challans issued from the Store and the number of different fabrics issued. */
export function sheetIssueTotals(rows) {
  const sheets = new Map();
  for (const row of rows) {
    if (!row.programId) continue;
    let s = sheets.get(row.programId);
    if (!s) {
      s = { programId: row.programId, programNumber: row.programNumber, serialNo: row.serialNo, designNumber: row.designNumber, challans: new Set(), fabrics: new Set(), totals: {} };
      sheets.set(row.programId, s);
    }
    if (row.challanId) s.challans.add(row.challanId);
    s.fabrics.add(row.fabricKey);
    addToUnit(s.totals, row.unit, row.quantity);
  }
  return [...sheets.values()]
    .map((s) => ({
      programId: s.programId,
      programNumber: s.programNumber,
      serialNo: s.serialNo,
      designNumber: s.designNumber,
      challanCount: s.challans.size,
      fabricCount: s.fabrics.size,
      mtr: s.totals.MTR ?? 0,
      pcs: s.totals.PCS ?? 0,
      other: Object.entries(s.totals).filter(([u]) => u !== 'MTR' && u !== 'PCS').map(([u, q]) => `${q} ${u}`).join(', '),
    }))
    .sort((a, b) => natural(a.programNumber, b.programNumber) || natural(a.programId, b.programId));
}

// ---- Production Sheet-wise fabric ----------------------------------------------------------------------------

/** Issue status of one sheet / fabric / unit row. Compares quantities of the same unit only. */
export function fabricIssueStatus(required, issued) {
  if (required > 0 && issued <= 0) return 'Not issued';
  if (required > 0 && issued < required) return 'Partly issued';
  if (required > 0 && issued > required) return 'Issued more than required';
  if (required > 0) return 'Issued in full';
  if (issued > 0) return 'Issued (no requirement in this unit)';
  return 'No requirement or issue';
}

/**
 * One row per Production Sheet, fabric and unit: the requirement (ProgramFabric) beside what the Store issued for that
 * sheet. Sheets are kept apart by their ID; the components (TOP / BOTTOM / DUPATTA / OTHER) that name the fabric are
 * listed with it.
 *
 * @param sheets  [{ id, programNumber, programSerialNo, designNumber, createdAt, components: [{ category, enabled, fabricName }] }]
 * @param requirements  ProgramFabric rows [{ programId, fabricName, colour, requiredQuantity, uom }]
 * @param rows  Issue rows (issueRows), any sheets.
 */
export function sheetFabricRows(sheets, requirements, rows) {
  const out = [];
  for (const sheet of sheets) {
    const groups = new Map();
    const group = (fabricName, unit) => {
      const key = `${fabricNameKey(fabricName)}|${unit}`;
      if (!groups.has(key)) {
        groups.set(key, { fabricName: cleanFabricName(fabricName) || text(fabricName), fabricKey: fabricNameKey(fabricName), unit, required: 0, requirementColours: new Set(), issued: 0, challans: new Map(), departments: new Set(), firstIssue: null, lastIssue: null, lines: 0 });
      }
      return groups.get(key);
    };
    for (const req of requirements) {
      if (req.programId !== sheet.id) continue;
      const g = group(req.fabricName, reportUnit(req.uom));
      g.required = roundQty(g.required + (Number(req.requiredQuantity) || 0));
      if (req.colour) g.requirementColours.add(text(req.colour));
    }
    for (const row of rows) {
      if (row.programId !== sheet.id) continue;
      const g = group(row.fabricName, row.unit);
      g.issued = roundQty(g.issued + row.quantity);
      g.lines += 1;
      if (row.challanId) g.challans.set(row.challanId, { number: row.challanNumber, at: row.issueRecordedAt });
      if (row.toDepartment) g.departments.add(row.toDepartment);
      if (!g.firstIssue || time(row.issueRecordedAt) < time(g.firstIssue)) g.firstIssue = row.issueRecordedAt;
      if (!g.lastIssue || time(row.issueRecordedAt) > time(g.lastIssue)) g.lastIssue = row.issueRecordedAt;
    }
    const components = (sheet.components || []).filter((c) => c.enabled !== false && text(c.fabricName).trim());
    for (const g of [...groups.values()].sort((a, b) => natural(a.fabricName, b.fabricName) || natural(a.unit, b.unit))) {
      const challans = [...g.challans.values()].sort((a, b) => time(a.at) - time(b.at) || natural(a.number, b.number));
      out.push({
        programId: sheet.id,
        programNumber: text(sheet.programNumber),
        serialNo: text(sheet.programSerialNo),
        designNumber: text(sheet.designNumber),
        sheetCreatedAt: sheet.createdAt || null,
        components: components.filter((c) => fabricNameKey(c.fabricName) === g.fabricKey).map((c) => c.category).join(', '),
        fabricName: g.fabricName,
        requirementColours: [...g.requirementColours].join(' | '),
        unit: g.unit,
        required: g.required,
        issued: g.issued,
        toIssue: g.required > 0 ? roundQty(Math.max(0, g.required - g.issued)) : null,
        challanCount: g.challans.size,
        challanNumbers: challans.map((c) => c.number).join(', '),
        issueLines: g.lines,
        firstIssue: g.firstIssue,
        lastIssue: g.lastIssue,
        departments: [...g.departments].sort().join(', '),
        status: fabricIssueStatus(g.required, g.issued),
      });
    }
    if (groups.size === 0) {
      out.push({
        programId: sheet.id,
        programNumber: text(sheet.programNumber),
        serialNo: text(sheet.programSerialNo),
        designNumber: text(sheet.designNumber),
        sheetCreatedAt: sheet.createdAt || null,
        components: components.map((c) => `${c.category}: ${c.fabricName}`).join(', '),
        fabricName: '',
        requirementColours: '',
        unit: '',
        required: 0,
        issued: 0,
        toIssue: null,
        challanCount: 0,
        challanNumbers: '',
        issueLines: 0,
        firstIssue: null,
        lastIssue: null,
        departments: '',
        status: 'No fabric requirement or issue recorded',
      });
    }
  }
  return out;
}

// ---- Challan-wise fabric -------------------------------------------------------------------------------------

/**
 * One row per challan line (every department), plus one totals row per challan. Challan-level values (defective
 * quantity) are only on the totals row, so joining lines never repeats them.
 */
export function challanFabricRows(challans) {
  const lines = [];
  const totals = [];
  for (const challan of challans) {
    const program = challan.program || null;
    const unitTotals = {};
    (challan.items || []).forEach((item, index) => {
      const unit = reportUnit(item.uom || challan.fabricUnit);
      addToUnit(unitTotals, unit, item.quantity);
      const lineProgram = item.program || program;
      lines.push({
        challanId: challan.id,
        challanNumber: text(challan.challanNumber),
        lineNo: index + 1,
        itemId: item.id,
        createdAt: challan.createdAt,
        issueDate: challan.issuedDate || null,
        receivedAt: challan.receivedDate || null,
        fromDepartment: text(challan.fromDepartment),
        toDepartment: text(challan.toDepartment),
        programId: item.programId || challan.programId || null,
        ...sheetInfo(lineProgram),
        deliveryDate: program?.deliveryDate || null,
        fabricName: text(item.fabricCode || cleanFabricName(item.itemDescription) || item.itemDescription),
        itemDescription: text(item.itemDescription),
        colour: text(item.colour),
        width: text(item.width),
        style: text(item.garmentCategory || item.styleRef),
        unit,
        quantity: roundQty(item.quantity),
        ...unitColumns(unit, item.quantity),
        issuedBy: personName(challan.issuedBy),
        receivedBy: personName(challan.receivedBy),
        status: text(challan.status),
        parentChallanNumber: text(challan.parentChallan?.challanNumber),
        remarks: text(item.remarks),
      });
    });
    const defectUnit = reportUnit(challan.defectiveUnit || challan.fabricUnit);
    totals.push({
      challanId: challan.id,
      challanNumber: text(challan.challanNumber),
      createdAt: challan.createdAt,
      issueDate: challan.issuedDate || null,
      receivedAt: challan.receivedDate || null,
      fromDepartment: text(challan.fromDepartment),
      toDepartment: text(challan.toDepartment),
      programId: challan.programId || null,
      ...sheetInfo(program),
      lineCount: (challan.items || []).length,
      mtr: unitTotals.MTR ?? 0,
      pcs: unitTotals.PCS ?? 0,
      other: Object.entries(unitTotals).filter(([u]) => u !== 'MTR' && u !== 'PCS').map(([u, q]) => `${q} ${u}`).join(', '),
      defective: Number(challan.defectivePieces) > 0 ? roundQty(challan.defectivePieces) : null,
      defectiveUnit: Number(challan.defectivePieces) > 0 ? defectUnit : '',
      status: text(challan.status),
      parentChallanNumber: text(challan.parentChallan?.challanNumber),
      issuedBy: personName(challan.issuedBy),
      receivedBy: personName(challan.receivedBy),
    });
  }
  return { lines, totals };
}

// ---- Defective fabric ----------------------------------------------------------------------------------------

/**
 * Every defect event once. A DefectRecord is the event. A challan's header defective quantity is an event only when
 * no DefectRecord points at that challan (otherwise the records are its detail and adding both would double count).
 * Rework and later movements are listed beside the original event and never change its quantity.
 *
 * @param records  DefectRecord rows with program, challan (from/to, receivedBy, units, shelf) and reworks.
 * @param headerChallans  Challans with defectivePieces > 0, with items, program and receivedBy.
 * @param storeIssues  Issue rows, to list the Store challans that issued fabric to the same sheet.
 */
export function defectRows(records, headerChallans, storeIssues = []) {
  const issuesBySheet = new Map();
  for (const row of storeIssues) {
    if (!row.programId || !row.challanNumber) continue;
    if (!issuesBySheet.has(row.programId)) issuesBySheet.set(row.programId, new Set());
    issuesBySheet.get(row.programId).add(row.challanNumber);
  }
  const storeChallansFor = (programId) => [...(issuesBySheet.get(programId) || [])].sort(natural).join(', ');
  const withRecords = new Set(records.map((r) => r.challanId).filter(Boolean));
  const rows = [];
  for (const r of records) {
    const unit = reportUnit(r.uom || r.challan?.defectiveUnit || r.challan?.fabricUnit);
    rows.push({
      id: r.id,
      kind: 'Defect record',
      defectCode: text(r.defectCode),
      fabricName: text(r.itemDescription),
      colour: '',
      width: '',
      unit,
      quantity: roundQty(r.quantity),
      ...unitColumns(unit, r.quantity),
      reportingDepartment: text(r.departmentCode),
      sourceDepartment: text(r.challan?.fromDepartment),
      storeIssueChallans: storeChallansFor(r.programId),
      programId: r.programId || null,
      ...sheetInfo(r.program),
      challanId: r.challanId || null,
      challanNumber: text(r.challan?.challanNumber),
      severity: text(r.severity),
      reason: text(r.reason),
      reportedBy: personName(r.detectedBy),
      receivedBy: personName(r.challan?.receivedBy),
      at: r.createdAt,
      shelfStatus: text(r.challan?.defectiveShelfLocation),
      status: text(r.status),
      resolution: [text(r.resolutionNotes), r.resolvedAt ? 'resolved' : ''].filter(Boolean).join(' — '),
      resolvedAt: r.resolvedAt || null,
      reworkRefs: (r.reworks || []).map((w) => `${w.id} (${w.status}${w.outputGoodQuantity != null ? `, good ${w.outputGoodQuantity}, reject ${w.outputRejectQuantity ?? 0}` : ''})`).join('; '),
    });
  }
  for (const c of headerChallans) {
    if (!(Number(c.defectivePieces) > 0) || withRecords.has(c.id)) continue;
    const unit = reportUnit(c.defectiveUnit || c.fabricUnit);
    const fabrics = [...new Set((c.items || []).map((i) => text(i.fabricCode || cleanFabricName(i.itemDescription)).trim()).filter(Boolean))];
    const colours = [...new Set((c.items || []).map((i) => text(i.colour).trim()).filter(Boolean))];
    const widths = [...new Set((c.items || []).map((i) => text(i.width).trim()).filter(Boolean))];
    rows.push({
      id: `challan:${c.id}`,
      kind: 'Challan defective quantity',
      defectCode: '',
      // The header records one defective quantity for the whole challan; when its lines carry several fabrics the
      // quantity is not split between them.
      fabricName: fabrics.join(', '),
      colour: colours.join(', '),
      width: widths.join(', '),
      unit,
      quantity: roundQty(c.defectivePieces),
      ...unitColumns(unit, c.defectivePieces),
      reportingDepartment: text(c.fromDepartment),
      sourceDepartment: text(c.fromDepartment),
      storeIssueChallans: storeChallansFor(c.programId),
      programId: c.programId || null,
      ...sheetInfo(c.program),
      challanId: c.id,
      challanNumber: text(c.challanNumber),
      severity: '',
      reason: text(c.defectReason),
      reportedBy: personName(c.issuedBy) || personName(c.createdBy),
      receivedBy: personName(c.receivedBy),
      at: c.createdAt,
      shelfStatus: text(c.defectiveShelfLocation),
      status: text(c.status),
      resolution: '',
      resolvedAt: null,
      reworkRefs: '',
    });
  }
  return rows.sort((a, b) => time(a.at) - time(b.at) || natural(a.challanNumber, b.challanNumber));
}

/** Defective totals by department, fabric, colour and date, and the fabrics with the most defect events. */
export function defectSummary(rows, dayOf) {
  const by = (keyOf) => {
    const map = new Map();
    for (const row of rows) {
      const key = keyOf(row) || '(not recorded)';
      if (!map.has(key)) map.set(key, { key, events: 0, totals: {} });
      const g = map.get(key);
      g.events += 1;
      addToUnit(g.totals, row.unit, row.quantity);
    }
    return [...map.values()]
      .map((g) => ({ key: g.key, events: g.events, mtr: g.totals.MTR ?? 0, pcs: g.totals.PCS ?? 0, other: Object.entries(g.totals).filter(([u]) => u !== 'MTR' && u !== 'PCS').map(([u, q]) => `${q} ${u}`).join(', ') }))
      .sort((a, b) => natural(a.key, b.key));
  };
  const byFabric = by((r) => r.fabricName);
  return {
    byDepartment: by((r) => r.reportingDepartment),
    byFabric,
    byColour: by((r) => r.colour),
    byDate: by((r) => (dayOf ? dayOf(new Date(r.at)) : new Date(r.at).toISOString().slice(0, 10))),
    mostFrequent: [...byFabric].sort((a, b) => b.events - a.events || natural(a.key, b.key)).slice(0, 10),
  };
}

// ---- Movement history ----------------------------------------------------------------------------------------

/** The movement type of a Store stock-ledger row, from its reference and sign. */
export function ledgerMovementType(entry, document) {
  const ref = text(entry.referenceType).toUpperCase();
  const type = text(entry.entryType).toUpperCase();
  const q = Number(entry.quantity) || 0;
  if (ref === 'FABRIC_INWARD') return type === 'RECEIPT' ? 'Fabric inward' : q >= 0 ? 'Inward corrected (added)' : 'Inward corrected (reduced or removed)';
  if (ref === 'CHALLAN') return type === 'ISSUE' ? 'Fabric issue (challan)' : q > 0 ? 'Returned to stock (challan edited, cancelled or deleted)' : 'Additional issue (challan edited)';
  if (ref === 'FABRIC_OUTWARD') {
    const removed = text(document?.destination).toUpperCase() === 'STOCK REMOVED';
    if (type === 'ISSUE') return removed ? 'Authorized stock adjustment (stock removed)' : 'Fabric issue (manual outward)';
    return q > 0 ? 'Returned to stock (manual outward edited or deleted)' : 'Additional issue (manual outward edited)';
  }
  return `${type || 'Movement'} (${ref || 'unknown reference'})`;
}

/**
 * Movement rows from the Store stock ledger. Each row keeps its own signed quantity; the stock before it is the
 * recorded balance after it minus its own quantity (the same bucket, the same unit).
 *
 * @param entries  StockLedgerEntry rows (department STORE) with actorName.
 * @param documents  Map "REFTYPE:id" -> { label, from, to, programId, programNumber, serialNo, designNumber, challanNumber, destination, remarks }
 */
export function ledgerMovementRows(entries, documents) {
  return entries.map((entry) => {
    const doc = documents.get(`${entry.referenceType}:${entry.referenceId}`) || null;
    const unit = reportUnit(entry.uom);
    const quantity = roundQty(entry.quantity);
    const [fabricKeyPart, typePart] = text(entry.itemCode).split('|');
    return {
      id: entry.id,
      source: 'Stock ledger',
      stockMovement: true,
      type: ledgerMovementType(entry, doc),
      fabricName: text(entry.itemName) || fabricKeyPart,
      fabricType: text(typePart),
      colour: text(entry.colour),
      width: text(doc?.width),
      unit,
      quantity,
      ...unitColumns(unit, quantity),
      stockBefore: roundQty((Number(entry.balanceAfter) || 0) - quantity),
      stockAfter: roundQty(entry.balanceAfter),
      fromDepartment: text(doc?.from),
      toDepartment: text(doc?.to),
      programId: entry.programId || doc?.programId || null,
      programNumber: text(doc?.programNumber),
      serialNo: text(doc?.serialNo),
      designNumber: text(doc?.designNumber),
      challanId: doc?.challanId || null,
      challanNumber: text(doc?.challanNumber),
      reference: text(doc?.label) || `${entry.referenceType} ${entry.referenceId || ''}`.trim(),
      performedBy: text(entry.actorName),
      at: entry.createdAt,
      remarks: text(entry.notes),
    };
  });
}

/** Status-only rows (holds and releases, returns and defect transfers): listed in order, with no stock quantity. */
export function statusEventRow(event) {
  const unit = reportUnit(event.unit);
  return {
    id: event.id,
    source: event.source,
    stockMovement: false,
    type: event.type,
    fabricName: text(event.fabricName),
    fabricType: '',
    colour: text(event.colour),
    width: text(event.width),
    unit,
    quantity: roundQty(event.quantity),
    ...unitColumns(unit, event.quantity),
    stockBefore: null,
    stockAfter: null,
    fromDepartment: text(event.from),
    toDepartment: text(event.to),
    programId: event.programId || null,
    programNumber: text(event.programNumber),
    serialNo: text(event.serialNo),
    designNumber: text(event.designNumber),
    challanId: event.challanId || null,
    challanNumber: text(event.challanNumber),
    reference: text(event.reference),
    performedBy: text(event.performedBy),
    at: event.at,
    remarks: text(event.remarks),
  };
}

/** Movement history in time order (stock movements and status-only events together), oldest first. */
export function sortMovements(rows) {
  return [...rows].sort((a, b) => time(a.at) - time(b.at) || natural(a.id, b.id));
}

/** Totals per unit of the signed stock movements only (status-only rows are not stock). */
export function movementTotals(rows) {
  const totals = { in: {}, out: {} };
  for (const row of rows) {
    if (!row.stockMovement) continue;
    if (row.quantity >= 0) addToUnit(totals.in, row.unit, row.quantity);
    else addToUnit(totals.out, row.unit, -row.quantity);
  }
  return totals;
}
