/**
 * Pure rules for the background Wipe All Data job. No database or Next.js imports, so the state logic is tested
 * with node --test.
 *
 * A job moves PENDING -> RUNNING -> COMPLETED, or RUNNING -> FAILED. COMPLETED and FAILED are final.
 * Only one job may be PENDING or RUNNING at a time; the database enforces this with a unique "activeKey" column
 * that is set while the job is active and cleared when it finishes.
 */
export const WIPE_JOB_STATUS = Object.freeze({
  PENDING: 'PENDING',
  RUNNING: 'RUNNING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
});

export const ACTIVE_KEY = 'ACTIVE';

/** A worker that claims a job holds it this long. A step that outlives it is re-run by the next worker (steps are idempotent). */
export const LEASE_SECONDS = 60;

/** One request advances the job for about this long, then returns so the request stays inside the host's time limit. */
export const STEP_BUDGET_MS = 15000;

export function isActiveStatus(status) {
  return status === WIPE_JOB_STATUS.PENDING || status === WIPE_JOB_STATUS.RUNNING;
}

/** Another step may start only while the request still has time left in its budget. */
export function shouldStartStep(startedAtMs, nowMs, budgetMs = STEP_BUDGET_MS) {
  return nowMs - startedAtMs < budgetMs;
}

/** The status after `completedSteps` of `stepCount` steps have committed. */
export function statusAfterProgress(completedSteps, stepCount) {
  return completedSteps >= stepCount ? WIPE_JOB_STATUS.COMPLETED : WIPE_JOB_STATUS.RUNNING;
}

/** Plain-language progress for the Admin Console. `stepLabel` is the label of the step that is next (or last run). */
export function describeProgress(status, completedSteps, stepCount, stepLabel = '') {
  if (status === WIPE_JOB_STATUS.COMPLETED) return 'All factory data has been deleted.';
  if (status === WIPE_JOB_STATUS.FAILED) {
    return `Stopped after ${completedSteps} of ${stepCount} steps. Some data may already be deleted. Check the server log, then run Wipe All Data again to finish.`;
  }
  if (status === WIPE_JOB_STATUS.PENDING) return 'Wipe accepted. Waiting to start.';
  return `Deleting ${stepLabel ? stepLabel.toLowerCase() : 'data'} (step ${Math.min(completedSteps + 1, stepCount)} of ${stepCount}).`;
}
