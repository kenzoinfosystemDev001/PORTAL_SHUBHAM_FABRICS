import { DEPARTMENT_ACCESS, type DepartmentKey } from '@/lib/auth/department-map';

// The report types and pure helpers, with no database or server imports, so the browser can build a report
// workbook from the same code when the server cannot (see ReportPanel). report-data.ts re-exports all of this.

/**
 * Report scope rules.
 *
 * Department scope: a Production Sheet belongs to a department when its creator is in that department (Programming
 * creates sheets, so a sheet with no challan yet still appears for Programming), when a challan of that sheet went
 * to or from it, or when a work line of that sheet was held there. A challan belongs to a department as its sender (outgoing) or its
 * receiver (incoming). Historical department aliases (for example QC_WASHING) are matched through
 * DEPARTMENT_ACCESS, the same table the rest of the app uses.
 */

export const DEPARTMENT_KEYS = Object.keys(DEPARTMENT_ACCESS) as DepartmentKey[];

export type Direction = 'all' | 'incoming' | 'outgoing';

export interface ReportScope {
  range: { from: string; to: string };
  /** null means every department. */
  departments: DepartmentKey[] | null;
  direction: Direction;
  /** When set, only the challan with this number (within the other filters). */
  challanNumber: string | null;
  /** When set, the line under each sheet title (instead of the date range), e.g. the Production History filters. */
  label?: string;
}

export function codesFor(keys: DepartmentKey[]): string[] {
  return keys.flatMap((key) => [...(DEPARTMENT_ACCESS[key].codes as readonly string[])]);
}

/** Department keys from a list such as "STORE,QC1"; null for ALL. Throws on an unknown key. */
export function parseDepartments(raw: string | null): DepartmentKey[] | null {
  if (!raw || raw.trim().toUpperCase() === 'ALL') return null;
  const keys = raw.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const unknown = keys.filter((k) => !DEPARTMENT_KEYS.includes(k as DepartmentKey));
  if (unknown.length > 0) throw new ReportScopeError(`Unknown department: ${unknown.join(', ')}.`);
  if (keys.length === 0) return null;
  return [...new Set(keys)] as DepartmentKey[];
}

export class ReportScopeError extends Error {}

export interface PersonRef {
  username: string;
  fullName: string;
}

/** A Production Sheet with every scalar field, plus its child records. Field names match schema.prisma. */
export type SheetRecord = Record<string, any> & {
  id: string;
  programNumber: string;
  programDate: Date;
  metadataJson: string | null;
  customer: { name: string } | null;
  design: { code: string; name: string } | null;
  createdBy: (PersonRef & { departmentCode: string | null }) | null;
  approvedBy: PersonRef | null;
  departmentWorkItems: Array<{ departmentCode: string; status: string }>;
  fabrics: Array<Record<string, any>>;
  colours: Array<Record<string, any>>;
  sizes: Array<Record<string, any>>;
  specifications: Array<Record<string, any>>;
  bomItems: Array<Record<string, any>>;
  routes: Array<{ routeName: string; steps: Array<Record<string, any>> }>;
  _count: { challans: number };
};

/** A challan with every scalar field, its items, QC inspections and defects. Field names match schema.prisma. */
export type ChallanRecord = Record<string, any> & {
  id: string;
  challanNumber: string;
  fromDepartment: string;
  toDepartment: string;
  createdAt: Date;
  program: { programNumber: string; programSerialNo: string | null; designNumber: string | null; deliveryDate: Date };
  parentChallan: { challanNumber: string } | null;
  createdBy: PersonRef | null;
  issuedBy: PersonRef | null;
  receivedBy: PersonRef | null;
  approvedBy: PersonRef | null;
  items: Array<Record<string, any> & { program: { programNumber: string } | null }>;
  inspections: Array<Record<string, any> & { inspector: PersonRef | null; parameters: Array<Record<string, any>> }>;
  defects: Array<Record<string, any> & { detectedBy: PersonRef | null }>;
  shrinkageRecords: Array<Record<string, any>>;
  dyeingInboundOrders: Array<Record<string, any>>;
  dyeingQc1Orders: Array<Record<string, any>>;
  workItemsInbound: Array<Record<string, any>>;
};

/** Challan statuses that are not "issued": a draft has not been issued and a cancelled challan is void. */
export const NOT_ISSUED_STATUSES = ['DRAFT', 'CANCELLED'];

export type ReportKind = 'production' | 'challans' | 'complete';
export const REPORT_KINDS: ReportKind[] = ['production', 'challans', 'complete'];

export interface ReportCounts {
  productionSheets: number;
  challans: number;
  challanItems: number;
}

/**
 * The parts of one Production Sheet, one entry per garment component (TOP, BOTTOM, DUPATTA ...). A sheet saved
 * before components existed gives one entry from its top-level data. Components are never merged.
 */
export interface SheetPart {
  category: string;
  enabled: boolean;
  forwarded: boolean;
  styleName: string;
  pattern: string;
  fabricName: string;
  fabricWidth: string;
  subStyles: Array<{ name: string; average: string; unit: string }>;
  /** Sum of the sub-style averages in MTR (PCS sections are excluded, as on the sheet). */
  mtrAverageTotal: number | null;
  /** Sum of the production grid's pieces and MTR, as entered. */
  gridPcs: number | null;
  gridMtr: number | null;
  gridRows: Array<{ colour: string; subStyle: string; size: string; pcs: string; mtr: string }>;
  note: string;
  noteQtyMtr: string;
  noteQtyPcs: string;
  remarks: string;
}

const num = (value: unknown): number | null => {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const str = (value: unknown): string => (value === undefined || value === null ? '' : String(value));

export function sheetParts(metadataJson: string | null): SheetPart[] {
  let meta: any = null;
  try {
    meta = metadataJson ? JSON.parse(metadataJson) : null;
  } catch {
    meta = null;
  }
  const components: Record<string, any> | null = meta?.components && typeof meta.components === 'object' ? meta.components : null;
  const entries: Array<[string, any]> = components
    ? Object.entries(components)
    : [['TOP', { subStyles: meta?.subStylesWithAverages, productionGrid: meta?.productionGrid, styleName: meta?.topName, note: meta?.note }]];

  return entries.map(([category, comp]) => {
    const subStyleList: any[] = Array.isArray(comp?.subStyles) ? comp.subStyles : [];
    const grid: any[] = Array.isArray(comp?.productionGrid) ? comp.productionGrid : [];
    const mtrSections = subStyleList.filter((s) => s?.unit !== 'PCS');
    const mtrValues = mtrSections.map((s) => num(s?.average)).filter((v): v is number => v !== null);
    const gridPcs = grid.map((g) => num(g?.pcs)).filter((v): v is number => v !== null);
    const gridMtr = grid.map((g) => num(g?.mtr)).filter((v): v is number => v !== null);
    return {
      category,
      enabled: comp?.enabled !== false,
      forwarded: comp?.forwarded !== false,
      styleName: str(comp?.styleName),
      pattern: str(comp?.pattern),
      fabricName: str(comp?.fabricName),
      fabricWidth: str(comp?.fabricWidth),
      subStyles: subStyleList.map((s) => ({ name: str(s?.name), average: str(s?.average), unit: s?.unit === 'PCS' ? 'PCS' : 'MTR' })),
      mtrAverageTotal: mtrValues.length > 0 ? Math.round(mtrValues.reduce((a, b) => a + b, 0) * 1000) / 1000 : null,
      gridPcs: gridPcs.length > 0 ? gridPcs.reduce((a, b) => a + b, 0) : null,
      gridMtr: gridMtr.length > 0 ? Math.round(gridMtr.reduce((a, b) => a + b, 0) * 1000) / 1000 : null,
      gridRows: grid.map((g) => ({
        colour: str(g?.color),
        subStyle: str(g?.subStyle ?? (Array.isArray(g?.subStyles) ? g.subStyles.join(', ') : '')),
        size: str(g?.size),
        pcs: str(g?.pcs),
        mtr: str(g?.mtr),
      })),
      note: str(comp?.note),
      noteQtyMtr: str(comp?.noteQtyMtr),
      noteQtyPcs: str(comp?.noteQtyPcs),
      remarks: str(comp?.remarks),
    };
  });
}
