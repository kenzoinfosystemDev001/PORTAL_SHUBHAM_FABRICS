/**
 * Date ranges for the Production & Challan reports. Pure functions (no database, no network).
 *
 * Days are factory days in Asia/Kolkata (UTC+5:30, no daylight saving), so "Today" means the factory's today
 * wherever the server runs. Both ends of a range are included: a range from 1 Dec to 9 Dec covers all of 9 Dec.
 */

export const FACTORY_OFFSET_MINUTES = 330;
export const MAX_RANGE_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The factory's calendar day (YYYY-MM-DD) at the given instant. */
export function factoryDay(now = new Date()) {
  const shifted = new Date(now.getTime() + FACTORY_OFFSET_MINUTES * 60000);
  return shifted.toISOString().slice(0, 10);
}

/** Adds whole days to a YYYY-MM-DD string. */
export function addDays(day, delta) {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

/** The first and last day of the month that contains `day`. */
function monthBounds(day) {
  const [y, m] = day.split('-').map(Number);
  const first = `${y}-${String(m).padStart(2, '0')}-01`;
  const next = new Date(Date.UTC(y, m, 1));
  const last = addDays(next.toISOString().slice(0, 10), -1);
  return { first, last };
}

/** The named quick filters the Admin sees. `custom` takes the dates typed in. */
export const PRESETS = ['today', 'yesterday', 'last7', 'last30', 'thisMonth', 'previousMonth', 'custom'];

/** Resolves a quick filter to an inclusive { from, to } pair of factory days. */
export function presetRange(preset, now = new Date()) {
  const today = factoryDay(now);
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = addDays(today, -1);
      return { from: y, to: y };
    }
    case 'last7':
      return { from: addDays(today, -6), to: today };
    case 'last30':
      return { from: addDays(today, -29), to: today };
    case 'thisMonth':
      return { from: monthBounds(today).first, to: today };
    case 'previousMonth': {
      const prevLast = addDays(monthBounds(today).first, -1);
      return { from: monthBounds(prevLast).first, to: prevLast };
    }
    default:
      return null;
  }
}

/**
 * Validates a from/to pair from a request. Returns { from, to } or { error }.
 * Refuses malformed dates, impossible dates (such as 2026-02-31), reversed ranges, and ranges over MAX_RANGE_DAYS.
 */
export function validateRange(fromRaw, toRaw) {
  if (typeof fromRaw !== 'string' || typeof toRaw !== 'string' || !DAY_RE.test(fromRaw) || !DAY_RE.test(toRaw)) {
    return { error: 'Choose a start date and an end date (YYYY-MM-DD).' };
  }
  const from = new Date(`${fromRaw}T00:00:00.000Z`);
  const to = new Date(`${toRaw}T00:00:00.000Z`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from.toISOString().slice(0, 10) !== fromRaw || to.toISOString().slice(0, 10) !== toRaw) {
    return { error: 'One of the dates does not exist.' };
  }
  if (from > to) return { error: 'The start date must be on or before the end date.' };
  const days = Math.round((to - from) / DAY_MS) + 1;
  if (days > MAX_RANGE_DAYS) return { error: `Choose a range of ${MAX_RANGE_DAYS} days or fewer.` };
  return { from: fromRaw, to: toRaw };
}

/** The database window for an inclusive factory-day range: [start of from, start of the day after to). */
export function rangeWindow({ from, to }) {
  const start = new Date(new Date(`${from}T00:00:00.000Z`).getTime() - FACTORY_OFFSET_MINUTES * 60000);
  const endExclusive = new Date(new Date(`${addDays(to, 1)}T00:00:00.000Z`).getTime() - FACTORY_OFFSET_MINUTES * 60000);
  return { gte: start, lt: endExclusive };
}

/** The date field each report filters on, shown to the Admin and written into the workbook. */
export const DATE_FIELDS = {
  productionSheets: 'Production Sheet creation date (programDate)',
  challans: 'Challan creation date (createdAt, the same date the MES shows for a challan)',
};

/** Filename such as Production_Sheets_2026-12-01_to_2026-12-09.xlsx */
export function reportFileName(kind, { from, to }) {
  const base = { production: 'Production_Sheets', challans: 'Challans', complete: 'MES_Complete_Report' }[kind] || 'Report';
  return `${base}_${from}_to_${to}.xlsx`;
}
