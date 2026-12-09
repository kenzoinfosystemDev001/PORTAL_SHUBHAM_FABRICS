import { NextResponse } from 'next/server';
import { prisma } from '@shubham/database';
import type { AuthenticatedUser } from '@/lib/auth/require-user';
import { parseDepartments, ReportScopeError, type Direction, type ReportScope } from '@/lib/reports/report-data';
import { validateRange } from '@/lib/reports/report-dates.mjs';
import { type ReportKind, REPORT_KINDS } from '@/lib/reports/build-report';

/** Reads and validates the common query: from, to, departments, direction (and kind for exports). */
export function parseReportRequest(
  url: URL,
  options: { kind?: boolean } = {},
): { scope: ReportScope; kind: ReportKind | null } | { error: string } {
  const range = validateRange(url.searchParams.get('from') || '', url.searchParams.get('to') || '') as
    | { from: string; to: string }
    | { error: string };
  if ('error' in range) return { error: range.error };

  let departments;
  try {
    departments = parseDepartments(url.searchParams.get('departments'));
  } catch (error) {
    if (error instanceof ReportScopeError) return { error: error.message };
    throw error;
  }

  const rawDirection = (url.searchParams.get('direction') || 'all').toLowerCase();
  if (rawDirection !== 'all' && rawDirection !== 'incoming' && rawDirection !== 'outgoing') {
    return { error: 'Direction must be all, incoming or outgoing.' };
  }

  let kind: ReportKind | null = null;
  if (options.kind) {
    const raw = url.searchParams.get('kind') || '';
    if (!REPORT_KINDS.includes(raw as ReportKind)) return { error: 'Choose a report: production, challans or complete.' };
    kind = raw as ReportKind;
  }

  // The complete report always carries both directions, so its direction filter does not apply.
  const direction: Direction = kind === 'complete' ? 'all' : (rawDirection as Direction);

  const challanNumber = (url.searchParams.get('challanNumber') || '').trim();
  if (challanNumber.length > 64 || (challanNumber && !/^[A-Za-z0-9][A-Za-z0-9\-_/.]*$/.test(challanNumber))) {
    return { error: 'Challan number may contain only letters, digits, dash, underscore, slash and dot (up to 64 characters).' };
  }

  return { scope: { range, departments, direction, challanNumber: challanNumber || null }, kind };
}

/** Writes the audit row for an export or summary. Stores the filters and counts, never any secret. */
export async function auditReport(
  actor: AuthenticatedUser,
  action: 'REPORT_EXPORTED' | 'REPORT_EXPORT_FAILED' | 'REPORT_SUMMARY_VIEWED',
  entityId: string,
  details: Record<string, unknown>,
) {
  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action,
      entity: 'Report',
      entityId,
      afterState: JSON.stringify({ ...details, at: new Date().toISOString() }),
    },
  });
}

export function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}
