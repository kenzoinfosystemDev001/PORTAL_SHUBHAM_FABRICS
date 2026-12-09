'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Trash2 } from 'lucide-react';
import { ModalShell } from '@/components/common/ModalShell';
import { PasswordInput } from '@/components/common/PasswordInput';
import { WIPE_CONFIRM_PHRASE } from '@/lib/wipe-protection-rules.mjs';

interface WipeAllDataDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called once the server reports the job COMPLETED, with the server's message. */
  onWiped: (message: string) => void;
  /** Opens the Wipe Protection section when no password has been set up yet. */
  onGoToSetup: () => void;
}

interface WipeJobView {
  id: string;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  stepIndex: number;
  stepCount: number;
  progress: string;
  error: string | null;
}

const POLL_MS = 2000;

function isActive(job: WipeJobView | null): boolean {
  return job?.status === 'PENDING' || job?.status === 'RUNNING';
}

/**
 * Wipe All Data. The form sends the request once; the server then runs the wipe as a background job, and this
 * dialog polls its progress until it completes or fails. Closing is disabled while a job is running. The password
 * is checked by the server, never here.
 */
export function WipeAllDataDialog({ isOpen, onClose, onWiped, onGoToSetup }: WipeAllDataDialogProps) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [phrase, setPhrase] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [job, setJob] = useState<WipeJobView | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Set synchronously on the first click, so a double click cannot send a second request.
  const submitRef = useRef(false);
  const onWipedRef = useRef(onWiped);
  onWipedRef.current = onWiped;

  const running = isActive(job);
  const busy = submitting || running;

  // On open: reset the form, check the password is set up, and resume an active job if one exists.
  useEffect(() => {
    if (!isOpen) return;
    setPassword('');
    setPhrase('');
    setError(null);
    setConfigured(null);
    setJob(null);
    let active = true;
    fetch('/api/admin/wipe-protection', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (active) setConfigured(Boolean(data?.configured));
      })
      .catch(() => {
        if (active) setError('Could not check the Wipe Protection Password. Try again.');
      });
    fetch('/api/admin/clear-all-data', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (active && isActive(data?.job ?? null)) setJob(data.job);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen]);

  // Poll the running job. Each poll also advances it on the server, by one time-limited slice.
  useEffect(() => {
    if (!isOpen || !job || !isActive(job)) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/clear-all-data?jobId=${encodeURIComponent(job.id)}`, { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !data.job) {
          setError(data.error || 'Could not read the wipe progress. Retrying.');
          setJob({ ...job });
          return;
        }
        setError(null);
        setJob(data.job);
        if (data.job.status === 'COMPLETED') {
          onWipedRef.current('All factory data successfully cleared. The database is ready for production.');
        }
      } catch {
        if (!cancelled) {
          setError('Lost contact with the server. Retrying.');
          setJob({ ...job });
        }
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, job]);

  if (!isOpen) return null;

  const canWipe = configured === true && password.length > 0 && phrase === WIPE_CONFIRM_PHRASE && !busy;

  const submit = async () => {
    if (!canWipe || submitRef.current) return;
    submitRef.current = true;
    setSubmitting(true);
    setError(null);
    const protectionPassword = password;
    // The typed secrets leave the form state as soon as they are sent.
    setPassword('');
    setPhrase('');
    try {
      const res = await fetch('/api/admin/clear-all-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: WIPE_CONFIRM_PHRASE, protectionPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 202 && data.job) {
        setJob(data.job);
      } else if (res.status === 409 && data.jobId) {
        // Another wipe is already running: show it instead of starting a second one.
        const resumed = await fetch(`/api/admin/clear-all-data?jobId=${encodeURIComponent(data.jobId)}`, { cache: 'no-store' });
        const resumedData = await resumed.json().catch(() => ({}));
        if (resumedData.job) setJob(resumedData.job);
        setError(data.error);
      } else {
        throw new Error(data.error || 'The wipe was not started. Nothing was deleted.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The wipe was not started. Nothing was deleted.');
    } finally {
      setSubmitting(false);
      submitRef.current = false;
    }
  };

  const failed = job?.status === 'FAILED';
  const completed = job?.status === 'COMPLETED';
  const percent = job && job.stepCount > 0 ? Math.round((job.stepIndex / job.stepCount) * 100) : 0;

  return (
    <ModalShell
      title={
        <span className="inline-flex items-center gap-2 text-danger-700">
          <AlertTriangle className="w-5 h-5" aria-hidden="true" /> Wipe All Data
        </span>
      }
      titleId="wipe-all-data-title"
      onClose={onClose}
      busy={busy}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="h-9 px-3 rounded-lg text-sm font-medium text-neutral-700 ring-1 ring-neutral-300 bg-white hover:bg-neutral-50 disabled:opacity-50"
          >
            {failed || completed ? 'Close' : 'Cancel'}
          </button>
          {!job && (
            <button
              type="button"
              onClick={submit}
              disabled={!canWipe}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-sm font-semibold text-white bg-danger-600 hover:bg-danger-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Trash2 className="w-4 h-4" aria-hidden="true" />}
              <span>{submitting ? 'Starting…' : 'Delete All Data'}</span>
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-4 text-sm text-neutral-700">
        {!job && (
          <div className="rounded-lg bg-danger-50 ring-1 ring-danger-200 p-3 text-danger-800">
            <p className="font-semibold">This permanently deletes the MES operational data.</p>
            <p className="mt-1 text-xs">
              Production sheets, challans, fabric store stock, dyeing orders, inventory, quality and defect records, and the
              audit log are removed. Users and departments are kept. Files in S3 are not deleted. This cannot be undone.
            </p>
          </div>
        )}

        {!job && configured === false && (
          <div className="rounded-lg bg-accent-50 ring-1 ring-accent-200 p-3 text-accent-800">
            <p>The Wipe Protection Password is not set up yet, so the wipe is blocked.</p>
            <button type="button" onClick={onGoToSetup} className="mt-2 text-xs font-semibold underline underline-offset-2 cursor-pointer">
              Set up the Wipe Protection Password
            </button>
          </div>
        )}

        {!job && (
          <>
            <label className="block">
              <span className="block text-xs font-semibold text-neutral-700 mb-1">Wipe Protection Password</span>
              <PasswordInput
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy || configured !== true}
                autoComplete="off"
                spellCheck={false}
                className="w-full h-10 pl-3 pr-10 rounded-lg border border-neutral-300 text-sm focus:outline-none focus:ring-2 focus:ring-danger-500/30 disabled:bg-neutral-100"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-semibold text-neutral-700 mb-1">
                Type <span className="font-mono">{WIPE_CONFIRM_PHRASE}</span> to confirm
              </span>
              <input
                value={phrase}
                onChange={(e) => setPhrase(e.target.value)}
                disabled={busy || configured !== true}
                autoComplete="off"
                spellCheck={false}
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-danger-500/30 disabled:bg-neutral-100"
              />
            </label>
          </>
        )}

        {job && (
          <div role="status" aria-live="polite" className="rounded-lg ring-1 p-3 space-y-2 ring-neutral-200 bg-neutral-50">
            <p className="flex items-center gap-2 font-semibold text-neutral-800">
              {running && <Loader2 className="w-4 h-4 animate-spin text-brand-700" aria-hidden="true" />}
              {completed && <CheckCircle2 className="w-4 h-4 text-brand-700" aria-hidden="true" />}
              {job.status === 'PENDING' ? 'Wipe accepted' : running ? 'Wipe in progress' : completed ? 'Wipe complete' : 'Wipe stopped'}
            </p>
            <p className="text-xs">{job.progress}</p>
            <div className="h-2 rounded-full bg-neutral-200 overflow-hidden" aria-hidden="true">
              <div className={`h-full ${failed ? 'bg-danger-600' : 'bg-brand-700'} transition-all`} style={{ width: `${percent}%` }} />
            </div>
            {running && <p className="text-[11px] text-neutral-500">Keep this window open. Closing is disabled until the wipe finishes.</p>}
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs font-medium text-danger-700">
            {error}
          </p>
        )}
      </div>
    </ModalShell>
  );
}
