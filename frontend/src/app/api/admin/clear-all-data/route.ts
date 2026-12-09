import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { requireUser } from '@/lib/auth/require-user';
import { WIPE_CONFIRM_PHRASE } from '@/lib/wipe-protection-rules.mjs';
import { protectionErrorResponse, verifyWithLockout } from '@/lib/wipe-protection-server';
import { advanceWipeJob, createWipeJob, getActiveWipeJob, getWipeJob } from '@/lib/wipe-job-server';

export const dynamic = 'force-dynamic';

/**
 * Wipe All Data, as a background job.
 *
 * POST checks, in order: an administrator session, the typed confirmation phrase, the Wipe Protection Password
 * (with lockout), and the administrator check again. It then queues a job and returns 202. Nothing is deleted in
 * the POST itself.
 *
 * GET (admin only) returns a job's status and advances it by one time-limited slice. The dialog polls it. Without
 * `jobId`, it returns the active job, if any, so an admin who reopens the dialog can resume progress.
 *
 * Nothing is deleted from S3, and the Wipe Protection configuration and WipeSecurityEvent records are kept.
 */
export async function POST(request: Request) {
  const { user: authUser, response: authResponse } = await requireUser(request, { admin: true });
  if (!authUser) return authResponse;
  const body = await request.json().catch(() => null);
  if (body?.confirm !== WIPE_CONFIRM_PHRASE) {
    return NextResponse.json({ error: `Type "${WIPE_CONFIRM_PHRASE}" to confirm wiping all factory data.` }, { status: 400 });
  }
  const protectionPassword = typeof body?.protectionPassword === 'string' ? body.protectionPassword : '';
  if (!protectionPassword) {
    return NextResponse.json({ error: 'Enter the Wipe Protection Password.' }, { status: 400 });
  }
  const actor = { id: authUser.id, username: authUser.username };

  try {
    await verifyWithLockout(actor, 'WIPE_PASSWORD_CHECK', 'Wipe Protection Password', (hash) => bcrypt.compare(protectionPassword, hash));
  } catch (error) {
    return protectionErrorResponse(error, 'Could not check the Wipe Protection Password. Nothing was deleted.');
  }

  // Authorization is checked again right before the job is queued.
  const recheck = await requireUser(request, { admin: true });
  if (!recheck.user) return recheck.response;

  try {
    const result = await createWipeJob(actor);
    if (!result.ok) {
      return NextResponse.json(
        { error: 'A wipe is already in progress. Open Wipe All Data to see its progress.', jobId: result.activeJobId },
        { status: 409 },
      );
    }
    return NextResponse.json({ accepted: true, job: result.job, message: 'Wipe accepted. Progress is shown below.' }, { status: 202 });
  } catch (error) {
    return protectionErrorResponse(error, 'Could not start the wipe. Nothing was deleted.');
  }
}

export async function GET(request: Request) {
  const { user, response } = await requireUser(request, { admin: true });
  if (!user) return response;

  const jobId = new URL(request.url).searchParams.get('jobId');
  try {
    const job = jobId ? await getWipeJob(jobId) : await getActiveWipeJob();
    if (!job) return NextResponse.json({ job: null });
    const advanced = job.status === 'PENDING' || job.status === 'RUNNING' ? await advanceWipeJob(job.id) : job;
    return NextResponse.json({ job: advanced ?? job });
  } catch (error) {
    console.error('Could not read the wipe job:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Could not read the wipe progress. Check the server log.' }, { status: 500 });
  }
}
