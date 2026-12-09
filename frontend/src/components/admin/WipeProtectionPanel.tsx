'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { PasswordInput } from '@/components/common/PasswordInput';
import { passwordProblems, PASSWORD_MIN_LENGTH } from '@/lib/wipe-protection-rules.mjs';

type Mode = 'create' | 'change' | 'reset';

interface Status {
  configured: boolean;
  updatedAt: string | null;
  lockedMinutes: number;
}

/**
 * Admin Console section: set up, change or reset the Wipe All Data protection password. The password is sent once to
 * the backend, which stores only a bcrypt hash. It is never shown again, stored in the browser, or returned by the server.
 */
export function WipeProtectionPanel({ onNotify }: { onNotify: (text: string, type?: 'success' | 'error') => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('create');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loginPin, setLoginPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await fetch('/api/admin/wipe-protection', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load the status.');
      setStatus(data);
      setLoadError(null);
      setMode(data.configured ? 'change' : 'create');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load the status.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const clearForm = () => {
    setCurrent('');
    setNext('');
    setConfirm('');
    setLoginPin('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !status) return;
    setFormError(null);
    if (next !== confirm) {
      setFormError('The new password and its confirmation do not match.');
      return;
    }
    const problems = passwordProblems(next);
    if (problems.length > 0) {
      setFormError(`The password is not strong enough. ${problems.join(' ')}`);
      return;
    }
    setBusy(true);
    const body: Record<string, string> = { action: mode, newPassword: next, confirmPassword: confirm };
    if (mode === 'change') body.currentPassword = current;
    if (mode === 'reset') body.loginPin = loginPin;
    try {
      const res = await fetch('/api/admin/wipe-protection/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'The password could not be saved. Nothing was changed.');
      clearForm();
      onNotify(data.message || 'Wipe Protection Password saved.');
      await load();
    } catch (err) {
      clearForm();
      setFormError(err instanceof Error ? err.message : 'The password could not be saved. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return <p role="alert" className="text-sm text-danger-700">{loadError}</p>;
  }
  if (!status) {
    return (
      <div className="flex items-center gap-2 text-sm text-neutral-500">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading protection status…
      </div>
    );
  }

  return (
    <section aria-labelledby="wipe-protection-heading" className="max-w-2xl space-y-5">
      <header className="flex items-start gap-3">
        <ShieldCheck className="w-6 h-6 text-brand-700 mt-0.5" aria-hidden="true" />
        <div>
          <h2 id="wipe-protection-heading" className="text-base font-semibold text-neutral-900">
            Wipe All Data Protection
          </h2>
          <p className="text-xs text-neutral-500 mt-0.5">
            The Wipe All Data action needs this password. It is stored only as a secure hash and is never shown again.
          </p>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-3 rounded-lg ring-1 ring-neutral-200 bg-white p-3">
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-1 rounded-md ${
            status.configured ? 'bg-brand-50 text-brand-800' : 'bg-accent-50 text-accent-800'
          }`}
        >
          {status.configured && <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
          {status.configured ? 'Configured' : 'Not Configured'}
        </span>
        {status.configured && status.updatedAt && (
          <span className="text-xs text-neutral-500">Last changed {new Date(status.updatedAt).toLocaleString('en-IN')}</span>
        )}
        {status.lockedMinutes > 0 && (
          <span className="text-xs font-medium text-danger-700">
            Locked after failed attempts. Try again in {status.lockedMinutes} minute{status.lockedMinutes === 1 ? '' : 's'}.
          </span>
        )}
      </div>

      {status.configured && (
        <div role="tablist" aria-label="Password action" className="flex flex-wrap gap-1">
          {(
            [
              ['change', 'Change password'],
              ['reset', 'Reset with login PIN'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => {
                setMode(value);
                setFormError(null);
                clearForm();
              }}
              className={`h-8 px-3 rounded-lg text-xs font-medium ${
                mode === value ? 'bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-100' : 'text-neutral-600 hover:bg-neutral-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={submit} autoComplete="off" className="space-y-4 rounded-xl ring-1 ring-neutral-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-neutral-800 inline-flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-brand-700" aria-hidden="true" />
          {mode === 'create' ? 'Create Wipe Protection Password' : mode === 'change' ? 'Change Wipe Protection Password' : 'Reset with your login PIN'}
        </h3>

        {mode === 'change' && <PasswordField label="Current Wipe Protection Password" value={current} onChange={setCurrent} />}
        {mode === 'reset' && (
          <>
            <p className="text-xs text-neutral-500">Use this when the protection password is forgotten. Enter your own login PIN to set a new one.</p>
            <PasswordField label="Your login PIN" value={loginPin} onChange={setLoginPin} />
          </>
        )}
        <PasswordField label="New Wipe Protection Password" value={next} onChange={setNext} hint={`At least ${PASSWORD_MIN_LENGTH} characters, with uppercase, lowercase, a number and a special character. No spaces.`} />
        <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} />

        {formError && (
          <p role="alert" className="text-xs font-medium text-danger-700">
            {formError}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-sm font-semibold text-white bg-brand-700 hover:bg-brand-800 disabled:opacity-50"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>{mode === 'create' ? 'Create password' : mode === 'change' ? 'Change password' : 'Reset password'}</span>
          </button>
        </div>
      </form>
    </section>
  );
}

function PasswordField({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-neutral-700 mb-1">{label}</span>
      <PasswordInput
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="new-password"
        spellCheck={false}
        required
        className="w-full h-10 pl-3 pr-10 rounded-lg border border-neutral-300 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30"
      />
      {hint && <span className="block text-[11px] text-neutral-500 mt-1">{hint}</span>}
    </label>
  );
}
