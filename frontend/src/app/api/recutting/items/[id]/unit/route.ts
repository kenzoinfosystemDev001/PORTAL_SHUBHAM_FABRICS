import { recuttingHandlers as h } from '@/lib/recutting-server';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** PATCH { uom: MTR|PCS, reason? } — the line's unit, while nothing is recorded on it; never converted. Audited. */
export const PATCH = async (request: Request, { params }: Ctx) => h.correctUnit(request, (await params).id);
