import { prisma } from '@shubham/database';
import { LEGACY_METRE_DEPARTMENTS, resolveLegacyMetre } from '@/lib/legacy-metre.mjs';

// Database side of the legacy metre rule (lib/legacy-metre.mjs): reads the recorded transfer history only. Nothing
// here writes, and nothing from the request is used as proof.

export type LegacyMetreStatus = { eligible: boolean; code: string; reason: string; chain: string[] };

const LINE_SELECT = {
  id: true,
  itemNumber: true,
  departmentCode: true,
  uom: true,
  origin: true,
  reworkSourceItemId: true,
  inboundChallanId: true,
  inboundChallanItemId: true,
} as const;

type Db = Pick<typeof prisma, 'departmentWorkItem' | 'challanItem' | 'departmentWorkTransfer'>;

/** A loader with per-call caches, so one request resolving many lines reads each record once. */
function loaderFor(db: Db) {
  const items = new Map<string, Promise<any>>();
  const lines = new Map<string, Promise<any>>();
  const transfers = new Map<string, Promise<any[]>>();
  return {
    item: (id: string) => {
      if (!items.has(id)) items.set(id, db.departmentWorkItem.findUnique({ where: { id }, select: LINE_SELECT }));
      return items.get(id)!;
    },
    inboundLine: (item: { inboundChallanItemId: string }) => {
      const id = item.inboundChallanItemId;
      if (!id) return Promise.resolve(null);
      if (!lines.has(id)) lines.set(id, db.challanItem.findUnique({ where: { id }, select: { id: true, uom: true, challanId: true } }));
      return lines.get(id)!;
    },
    transfersInto: (challanItemId: string) => {
      if (!transfers.has(challanItemId)) {
        transfers.set(
          challanItemId,
          db.departmentWorkTransfer.findMany({
            where: { challanItemId },
            select: {
              kind: true,
              uom: true,
              challanId: true,
              challan: { select: { challanType: true, fromDepartment: true, toDepartment: true } },
              workItem: { select: LINE_SELECT },
            },
          }),
        );
      }
      return transfers.get(challanItemId)!;
    },
  };
}

/** True for a line the legacy rule can apply to (not PCS, in a department on the legacy route). */
export function mayBeLegacyMetre(item: { uom?: string | null; departmentCode?: string | null }) {
  const unit = String(item.uom || '').toUpperCase();
  return Boolean(unit) && unit !== 'PCS' && LEGACY_METRE_DEPARTMENTS.includes(String(item.departmentCode || '').toUpperCase());
}

/** Proven legacy status of each line that may be one (PCS lines and other departments are left out). */
export async function legacyMetreStatuses(lines: Array<any>, db: Db = prisma): Promise<Map<string, LegacyMetreStatus>> {
  const loader = loaderFor(db);
  const out = new Map<string, LegacyMetreStatus>();
  for (const line of lines) {
    if (!line || out.has(line.id) || !mayBeLegacyMetre(line)) continue;
    out.set(line.id, await resolveLegacyMetre(line, loader));
  }
  return out;
}

/** The lines with `legacyMetre` added where it applies, for the screens (a hint there; the server checks again). */
export async function withLegacyMetre<T extends { id: string }>(lines: T[], db: Db = prisma): Promise<Array<T & { legacyMetre?: LegacyMetreStatus }>> {
  const statuses = await legacyMetreStatuses(lines, db);
  return lines.map((l) => (statuses.has(l.id) ? { ...l, legacyMetre: statuses.get(l.id) } : l));
}
