'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, Image as ImageIcon } from 'lucide-react';
import { DocumentImagesPanel } from '@/components/documents/DocumentImagesPanel';

/**
 * Programming dashboard: the images attached to challans, grouped by design number and named after the sheet they
 * belong to (for example "Top Production Sheet", "Bottom Production Sheet"). Only challans whose images the signed-in
 * user may view are shown; the server answers 403 for the rest, and those are skipped quietly.
 */

interface Props {
  challans: any[];
}

const MAX_CHALLANS_CHECKED = 60;

/** "Top" sub-style gives "Top Production Sheet"; without one, fall back to the main style or the sheet number. */
export function sheetLabel(challan: any): string {
  const program = challan?.program || {};
  const base = (program.subStyle || '').trim() || (program.mainStyle || program.styleCode || '').trim();
  if (base) return `${base} Production Sheet`;
  return `${program.programSerialNo || program.programNumber || 'Production'} Sheet`;
}

export function ProgrammingChallanImages({ challans }: Props) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);

  const candidates = useMemo(() => challans.slice(0, MAX_CHALLANS_CHECKED), [challans]);

  useEffect(() => {
    let cancelled = false;
    if (candidates.length === 0) {
      setCounts({});
      return;
    }
    setLoading(true);
    Promise.all(
      candidates.map(async (ch) => {
        try {
          const res = await fetch(`/api/documents/challan/${encodeURIComponent(ch.id)}/images`, { cache: 'no-store' });
          if (!res.ok) return [ch.id, 0] as const;
          const data = await res.json().catch(() => ({}));
          return [ch.id, Number(data.count) || 0] as const;
        } catch {
          return [ch.id, 0] as const;
        }
      })
    ).then((pairs) => {
      if (cancelled) return;
      setCounts(Object.fromEntries(pairs));
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [candidates]);

  const withImages = candidates.filter((ch) => (counts[ch.id] || 0) > 0);

  // Group by design number, keeping the dashboard's own order (newest challans first).
  const groups = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const ch of withImages) {
      const key = ch.program?.designNumber || ch.program?.designName || 'No design number';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(ch);
    }
    return Array.from(map.entries());
  }, [withImages]);

  const panel = 'bg-white border border-neutral-200 rounded-2xl shadow-xs overflow-hidden';

  return (
    <section className={panel}>
      <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-bold text-neutral-900">Challan Images</h2>
          <span className="text-[11px] font-semibold tabular-nums bg-neutral-100 text-neutral-600 px-2 py-0.5 rounded-full">
            {withImages.length}
          </span>
        </div>
      </div>

      {loading && withImages.length === 0 ? (
        <div className="p-10 text-center text-xs text-neutral-500">Loading…</div>
      ) : withImages.length === 0 ? (
        <div className="p-10 text-center">
          <ImageIcon className="w-8 h-8 text-neutral-300 mx-auto" />
          <p className="text-sm font-medium text-neutral-500 mt-3">No challan images yet</p>
        </div>
      ) : (
        <div className="divide-y divide-neutral-100">
          {groups.map(([design, items]) => (
            <div key={design} className="px-5 py-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wide text-neutral-500">
                Design: <span className="font-mono text-neutral-900 normal-case tracking-normal">{design}</span>
              </h3>
              {items.map((ch) => (
                <details key={ch.id} className="group border border-neutral-200 rounded-xl">
                  <summary className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 cursor-pointer list-none">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                      <span className="text-sm font-semibold text-neutral-900">{sheetLabel(ch)}</span>
                      <Link
                        href={`/challans/${ch.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="font-mono text-xs font-bold text-brand-600 hover:underline"
                      >
                        {ch.challanNumber}
                      </Link>
                      <span className="text-[11px] text-neutral-500">
                        {counts[ch.id]} image{counts[ch.id] === 1 ? '' : 's'}
                      </span>
                    </div>
                    <ChevronDown className="w-4 h-4 text-neutral-400 transition group-open:rotate-180" />
                  </summary>
                  <div className="px-4 pb-4">
                    <DocumentImagesPanel kind="challan" id={ch.id} />
                  </div>
                </details>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
