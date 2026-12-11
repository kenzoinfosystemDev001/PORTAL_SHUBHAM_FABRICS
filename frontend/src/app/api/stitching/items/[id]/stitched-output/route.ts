import { WORKFLOWS, workflowHandlers } from '@/lib/work-items-server';

export const dynamic = 'force-dynamic';
const h = workflowHandlers(WORKFLOWS.STITCHING);
type Ctx = { params: Promise<{ id: string }> };

/** POST { quantity (whole PCS), remarks?, idempotencyKey? } — records garments stitched; the cut quantity is unchanged. */
export const POST = async (request: Request, { params }: Ctx) => h.recordStitchedOutput(request, (await params).id);
