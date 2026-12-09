import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@shubham/database';
import { requireUser } from '@/lib/auth/require-user';
import { passwordProblems } from '@/lib/wipe-protection-rules.mjs';
import { WipeProtectionError, protectionErrorResponse, storeWipeProtectionPassword, verifyWithLockout } from '@/lib/wipe-protection-server';

export const dynamic = 'force-dynamic';

/**
 * POST { action: 'create' | 'change' | 'reset', currentPassword?, loginPin?, newPassword, confirmPassword }
 *
 * - create: only when no password is set yet.
 * - change: needs the current Wipe Protection Password (checked with the lockout).
 * - reset:  needs the Super Admin's own login PIN (checked with the lockout), for a forgotten protection password.
 * Administrators only. The response never contains a password or a hash.
 */
export async function POST(request: Request) {
  const { user, response } = await requireUser(request, { admin: true });
  if (!user) return response;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = body?.action;
  if (action !== 'create' && action !== 'change' && action !== 'reset') {
    return NextResponse.json({ error: 'Choose what to do: create, change or reset the password.' }, { status: 400 });
  }
  const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
  const confirmPassword = typeof body?.confirmPassword === 'string' ? body.confirmPassword : '';
  if (!newPassword) return NextResponse.json({ error: 'Enter the new Wipe Protection Password.' }, { status: 400 });
  if (newPassword !== confirmPassword) {
    return NextResponse.json({ error: 'The new password and its confirmation do not match.' }, { status: 400 });
  }
  const problems = passwordProblems(newPassword);
  if (problems.length > 0) {
    return NextResponse.json({ error: `The password is not strong enough. ${problems.join(' ')}` }, { status: 400 });
  }

  const actor = { id: user.id, username: user.username };
  try {
    if (action === 'change') {
      const current = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
      if (!current) return NextResponse.json({ error: 'Enter the current Wipe Protection Password.' }, { status: 400 });
      await verifyWithLockout(actor, 'PASSWORD_CHANGE_ATTEMPT', 'current Wipe Protection Password', (hash) => bcrypt.compare(current, hash));
    }

    if (action === 'reset') {
      const pin = typeof body?.loginPin === 'string' ? body.loginPin : '';
      if (!pin) return NextResponse.json({ error: 'Enter your own login PIN to reset the password.' }, { status: 400 });
      const account = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
      const accountHash = account?.passwordHash ?? '';
      await verifyWithLockout(actor, 'PASSWORD_RESET_ATTEMPT', 'login PIN', () =>
        accountHash ? bcrypt.compare(pin, accountHash) : Promise.resolve(false),
      );
    }

    await storeWipeProtectionPassword(actor, newPassword, action);
    const message =
      action === 'create'
        ? 'Wipe Protection Password created.'
        : action === 'change'
          ? 'Wipe Protection Password changed.'
          : 'Wipe Protection Password reset.';
    return NextResponse.json({ message });
  } catch (error) {
    return protectionErrorResponse(error, 'Could not save the Wipe Protection Password. Nothing was changed.');
  }
}
