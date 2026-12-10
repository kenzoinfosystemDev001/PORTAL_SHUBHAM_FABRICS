'use client';

import React, { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { saveFile } from '@/lib/reports/browser-download.mjs';
import { downloadFabricReport, type FabricReportKind } from '@/lib/reports/fabric-download';

/**
 * Admin Console → Reports → Fabric Store Reports. Two separate Excel downloads: the Stock Summary (current
 * balances, the same calculation as All Stock Balance) and the Inward Register (received dates in the range above).
 * The Stock Summary is always as of the time of download; the date range applies to the inward register only.
 * If the server cannot build a workbook, the browser builds it from the same authorized data.
 */

interface Props {
  /** The date-range query the Reports panel already builds (from, to and the other common filters). */
  query: string | null;
}

export function FabricStoreReports({ query }: Props) {
  const [fabric, setFabric] = useState('');
  const [colour, setColour] = useState('');
  const [busy, setBusy] = useState<FabricReportKind | null>(null);
  const [message, setMessage] = useState<{ text: string; type: 'info' | 'error' } | null>(null);

  const download = async (kind: FabricReportKind) => {
    if (!query || busy) return;
    setBusy(kind);
    setMessage(null);
    try {
      const params = new URLSearchParams(query);
      params.delete('kind');
      if (fabric.trim()) params.set('fabric', fabric.trim());
      if (colour.trim()) params.set('colour', colour.trim());
      const result = await downloadFabricReport(kind, params.toString(), {
        fetch: (url) => fetch(url, { cache: 'no-store' }).catch(() => null),
        saveFile,
        buildWorkbook: async (data) => {
          const { buildFabricStoreWorkbook } = await import('@/lib/reports/fabric-store-workbook');
          return buildFabricStoreWorkbook(data as Parameters<typeof buildFabricStoreWorkbook>[0]);
        },
        warn: (text) => console.warn(text),
      });
      setMessage({
        text: result.via === 'browser' ? `Downloaded ${result.fileName} (built in the browser; the server could not build it).` : `Downloaded ${result.fileName}.`,
        type: 'info',
      });
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'The Excel report could not be created.', type: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const input =
    'h-9 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20';
  const btn =
    'inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-sm font-semibold text-white bg-brand-700 hover:bg-brand-800 disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-4 space-y-4" aria-labelledby="fabric-store-reports-title">
      <div>
        <h2 id="fabric-store-reports-title" className="text-sm font-bold text-neutral-900">Fabric Store Reports</h2>
        <p className="text-xs text-neutral-600 mt-0.5">
          Stock Summary shows current balances (as of the download). Inward Register uses the received-date range above. MTR and PCS are always shown separately.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="text-xs font-semibold text-neutral-700">Fabric (optional)</span>
          <input className={input} value={fabric} onChange={(e) => setFabric(e.target.value)} placeholder="All fabrics" />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold text-neutral-700">Colour (optional)</span>
          <input className={input} value={colour} onChange={(e) => setColour(e.target.value)} placeholder="All colours" />
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => download('fabric-stock')} disabled={!query || !!busy} className={btn}>
          {busy === 'fabric-stock' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
          Fabric Stock Summary (Excel)
        </button>
        <button type="button" onClick={() => download('fabric-inward')} disabled={!query || !!busy} className={btn}>
          {busy === 'fabric-inward' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
          Fabric Inward Register (Excel)
        </button>
      </div>

      {message && (
        <p role={message.type === 'error' ? 'alert' : 'status'} className={`text-xs font-medium ${message.type === 'error' ? 'text-danger-700' : 'text-brand-800'}`}>
          {message.text}
        </p>
      )}
    </section>
  );
}
