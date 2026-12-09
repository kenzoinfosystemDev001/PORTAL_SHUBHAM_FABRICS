'use client';

import React, { useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, Loader2 } from 'lucide-react';
import { getCurrentUser, isAdminUser } from '@/lib/rbac';

type RecordKind = 'production-sheet' | 'challan';

interface RecordExcelButtonProps {
  kind: RecordKind;
  id: string;
  /** "icon" for table rows; "button" for detail pages (shows the words). */
  variant?: 'icon' | 'button';
}

/** Production Sheets are administrator-only. Challans are also offered to members of the challan's departments. */
const endpointFor = (kind: RecordKind, id: string) =>
  kind === 'challan'
    ? `/api/challans/${encodeURIComponent(id)}/excel`
    : `/api/admin/excel/production-sheet/${encodeURIComponent(id)}`;
const LABEL: Record<RecordKind, string> = {
  'production-sheet': 'Production Sheet',
  challan: 'Challan',
};
const TIMEOUT_MS = 60000;

/**
 * "Download Excel" for one Production Sheet or one Challan. The endpoints check access, so hiding the button is not
 * what protects the data. A second click is ignored while a download is running.
 */
export function RecordExcelButton({ kind, id, variant = 'icon' }: RecordExcelButtonProps) {
  const [canDownload, setCanDownload] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set synchronously, so two clicks in the same tick cannot start two downloads.
  const running = useRef(false);

  useEffect(() => {
    const user = getCurrentUser();
    setCanDownload(kind === 'challan' ? user !== null : isAdminUser(user));
  }, [kind]);

  if (!canDownload) return null;

  const download = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(endpointFor(kind, id), {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `The Excel file could not be created (error ${res.status}).`);
      }
      const named = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = named?.[1] || `${kind}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      const timedOut = err instanceof DOMException && err.name === 'AbortError';
      setError(timedOut ? 'The download took too long. Try again.' : err instanceof Error ? err.message : 'The Excel file could not be created.');
    } finally {
      window.clearTimeout(timer);
      running.current = false;
      setBusy(false);
    }
  };

  const text = `Download Excel`;
  const title = `${text} (${LABEL[kind]})`;

  if (variant === 'button') {
    return (
      <span className="inline-flex flex-col items-start gap-1">
        <button
          type="button"
          onClick={download}
          disabled={busy}
          title={title}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-sm font-semibold text-white bg-brand-700 hover:bg-brand-800 disabled:opacity-60 disabled:cursor-wait"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />}
          <span>{busy ? 'Preparing…' : text}</span>
        </button>
        {error && (
          <span role="alert" className="text-xs font-medium text-danger-700">
            {error}
          </span>
        )}
      </span>
    );
  }

  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        onClick={download}
        disabled={busy}
        title={busy ? 'Preparing Excel…' : title}
        aria-label={title}
        className="p-1 text-brand-700 hover:text-brand-900 hover:bg-brand-50 rounded disabled:opacity-60 disabled:cursor-wait"
      >
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />}
      </button>
      {error && (
        <span role="alert" className="mt-0.5 max-w-[220px] text-right text-[11px] font-medium text-danger-700">
          {error}
        </span>
      )}
    </span>
  );
}
