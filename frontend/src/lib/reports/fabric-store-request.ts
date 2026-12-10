import { DEPARTMENT_ACCESS } from '@/lib/auth/department-map';
import { factoryDay, validateRange } from '@/lib/reports/report-dates.mjs';
import { codesFor, parseDepartments, ReportScopeError } from '@/lib/reports/report-scope';
import {
  AS_OF_KINDS,
  FABRIC_STORE_REPORT_KINDS,
  FABRIC_STORE_REPORT_NAMES,
  type FabricStoreFilters,
  type FabricStoreReportKind,
} from '@/lib/reports/fabric-store-data';

/** True when `kind` is one of the Fabric Store report kinds. */
export function isFabricStoreKind(kind: string): kind is FabricStoreReportKind {
  return (FABRIC_STORE_REPORT_KINDS as string[]).includes(kind);
}

const MAX_TEXT = 80;
const textParam = (url: URL, name: string) => {
  const value = (url.searchParams.get(name) || '').trim();
  return value ? value.slice(0, MAX_TEXT) : null;
};

/**
 * Reads the Fabric Store report query: kind, the event-date range (every report except the two balances), and the
 * optional filters (fabric, colour, sheet, design, challanNumber, departments, movement, defectStatus, stockStatus).
 */
export function parseFabricStoreRequest(url: URL): { kind: FabricStoreReportKind; filters: FabricStoreFilters } | { error: string } {
  const kind = url.searchParams.get('kind') || '';
  if (!isFabricStoreKind(kind)) return { error: 'Choose a Fabric Store report.' };

  let range: { from: string; to: string } | undefined;
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';
  if (!AS_OF_KINDS.includes(kind) || from || to) {
    const checked = validateRange(from, to) as { from: string; to: string } | { error: string };
    if ('error' in checked) {
      if (!AS_OF_KINDS.includes(kind)) return { error: checked.error };
    } else {
      range = checked;
    }
  }

  let departmentCodes: string[] | null = null;
  let departmentLabel: string | null = null;
  try {
    const keys = parseDepartments(url.searchParams.get('departments'));
    if (keys) {
      departmentCodes = codesFor(keys);
      departmentLabel = keys.join(', ');
    }
  } catch (error) {
    if (error instanceof ReportScopeError) return { error: error.message };
    throw error;
  }

  const challanNumber = textParam(url, 'challanNumber');
  if (challanNumber && !/^[A-Za-z0-9][A-Za-z0-9\-_/.]*$/.test(challanNumber)) {
    return { error: 'Challan number may contain only letters, digits, dash, underscore, slash and dot.' };
  }
  const movement = textParam(url, 'movement');
  if (movement && movement !== 'stock' && movement !== 'status') return { error: 'Movement filter must be stock or status.' };
  const stockStatus = textParam(url, 'stockStatus');
  if (stockStatus && stockStatus !== 'in' && stockStatus !== 'out') return { error: 'Stock filter must be in or out.' };
  const defectStatus = textParam(url, 'defectStatus');
  if (defectStatus && !/^[A-Z_-]{2,20}$/.test(defectStatus)) return { error: 'Unknown defect status.' };

  return {
    kind,
    filters: {
      fabric: textParam(url, 'fabric'),
      colour: textParam(url, 'colour'),
      ...(range ? { range } : {}),
      sheet: textParam(url, 'sheet'),
      design: textParam(url, 'design'),
      challanNumber,
      departmentCodes,
      departmentLabel,
      movement,
      defectStatus,
      stockStatus,
    },
  };
}

/** The download name: the report, the range (or "as of" today for a balance), and a single department when chosen. */
export function fabricStoreFileName(kind: FabricStoreReportKind, filters: FabricStoreFilters) {
  const dept = filters.departmentLabel && !filters.departmentLabel.includes(',') ? `${filters.departmentLabel}_` : '';
  const when = filters.range && !AS_OF_KINDS.includes(kind) ? `${filters.range.from}_to_${filters.range.to}` : `as_of_${factoryDay()}`;
  return `${dept}${FABRIC_STORE_REPORT_NAMES[kind]}_${when}.xlsx`;
}

/** The audit details of a Fabric Store export: the filters, never any secret. */
export function fabricStoreAuditDetails(kind: FabricStoreReportKind, filters: FabricStoreFilters) {
  return {
    kind,
    from: filters.range?.from ?? null,
    to: filters.range?.to ?? null,
    fabric: filters.fabric || 'ALL',
    colour: filters.colour || 'ALL',
    sheet: filters.sheet || null,
    design: filters.design || null,
    challanNumber: filters.challanNumber || null,
    departments: filters.departmentLabel || 'ALL',
    movement: filters.movement || null,
    defectStatus: filters.defectStatus || null,
    stockStatus: filters.stockStatus || null,
  };
}

export const ALL_DEPARTMENT_KEYS = Object.keys(DEPARTMENT_ACCESS);
