import { WORKFLOWS, workflowHandlers } from '@/lib/work-items-server';

export const dynamic = 'force-dynamic';
const h = workflowHandlers(WORKFLOWS.THREAD_CUTTING);
type Ctx = { params: Promise<{ id: string }> };

/** PATCH { uom: MTR|PCS, reason? } — the line's unit, while nothing is recorded on it; never converted. Audited. */
export const PATCH = async (request: Request, { params }: Ctx) => h.correctUnit(request, (await params).id);
