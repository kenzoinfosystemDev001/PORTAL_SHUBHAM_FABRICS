import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { protectionErrorResponse, wipeProtectionStatus } from '@/lib/wipe-protection-server';

export const dynamic = 'force-dynamic';

/** GET — whether the Wipe Protection Password is set up. Administrators only. Never returns the password or its hash. */
export async function GET(request: Request) {
  const { user, response } = await requireUser(request, { admin: true });
  if (!user) return response;
  try {
    return NextResponse.json(await wipeProtectionStatus());
  } catch (error) {
    console.error('Wipe protection status failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Could not read the Wipe Protection status.' }, { status: 500 });
  }
}
