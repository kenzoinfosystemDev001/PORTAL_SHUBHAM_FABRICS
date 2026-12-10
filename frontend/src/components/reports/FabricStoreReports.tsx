'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, PackageSearch } from 'lucide-react';

/**
 * Admin Console → Reports → Fabric Store Reports. Eight Excel reports and one workbook with all of them.
 *
 * The date range, department and challan filters come from the Reports panel above (`query`); this section adds the
 * fabric filters. The two balance reports (Stock Summary, Current Stock Position) are always as of the download.
 *
 * Each download is built on the server (/api/admin/reports/export). When the server cannot build the file (the hosted
 * server can fail to load ExcelJS), the browser fetches the same records (/api/admin/reports/fabric-store) and builds
 * the identical workbook itself.
 */

type FabricStoreKind =
  | 'fabric-stock'
  | 'fabric-current'
  | 'fabric-inward'
  | 'fabric-issue'
  | 'fabric-sheet'
  | 'fabric-challan'
  | 'fabric-defective'
  | 'fabric-movement'
  | 'fabric-all';

const REPORTS: Array<{ kind: FabricStoreKind; label: string; count: (c: Record<string, number>) => string }> = [
  { kind: 'fabric-stock', label: 'Fabric Stock Summary', count: (c) => `${c.stockRows ?? 0} fabric rows` },
  { kind: 'fabric-inward', label: 'Fabric Inward Register', count: (c) => `${c.inwardRows ?? 0} inward entries` },
  { kind: 'fabric-issue', label: 'Fabric Issue & Consumption', count: (c) => `${c.issueLines ?? 0} issue lines, ${c.issueChallans ?? 0} challans` },
  { kind: 'fabric-sheet', label: 'Production Sheet-wise Fabric', count: (c) => `${c.sheetFabricRows ?? 0} sheet / fabric rows` },
  { kind: 'fabric-challan', label: 'Challan-wise Fabric', count: (c) => `${c.challans ?? 0} challans, ${c.challanLines ?? 0} lines` },
  { kind: 'fabric-defective', label: 'Defective Fabric', count: (c) => `${c.defectEvents ?? 0} defect events` },
  { kind: 'fabric-movement', label: 'Fabric Movement History', count: (c) => `${c.movements ?? 0} movements` },
  { kind: 'fabric-current', label: 'Current Stock Position', count: (c) => `${c.currentRows ?? 0} fabrics in stock` },
];

const DEFECT_STATUSES = ['OPEN', 'UNDER_REVIEW', 'REWORK', 'RE-CUT', 'SCRAP', 'RELEASED', 'CLOSED'];

interface Props {
  /** The query the Reports panel already builds (from, to, departments, direction, challanNumber). */
  query: string | null;
}

export function FabricStoreReports({ query }: Props) {
  const [fabric, setFabric] = useState('');
  const [colour, setColour] = useState('');
  const [sheet, setSheet] = useState('');
  const [design, setDesign] = useState('');
  const [movement, setMovement] = useState('');
  const [defectStatus, setDefectStatus] = useState('');
  const [stockStatus, setStockStatus] = useState('');
  const [busy, setBusy] = useState<FabricStoreKind | null>(null);
  const [message, setMessage] = useState<{ text: string; type: 'info' | 'error' } | null>(null);
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [countsError, setCountsError] = useState<string | null>(null);
  const [counting, setCounting] = useState(false);

  const params = useMemo(() => {
    if (!query) return null;
    const p = new URLSearchParams(query);
    p.delete('direction');
    const set = (name: string, value: string) => (value.trim() ? p.set(name, value.trim()) : p.delete(name));
    set('fabric', fabric);
    set('colour', colour);
    set('sheet', sheet);
    set('design', design);
    set('movement', movement);
    set('defectStatus', defectStatus);
    set('stockStatus', stockStatus);
    return p.toString();
  }, [query, fabric, colour, sheet, design, movement, defectStatus, stockStatus]);

  // Counts for every report, refreshed (from the latest committed data) when a filter changes.
  useEffect(() => {
    if (!params) {
      setCounts(null);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      setCounting(true);
      setCountsError(null);
      try {
        const res = await fetch(`/api/admin/reports/fabric-store?${params}&kind=fabric-all&purpose=summary`, { cache: 'no-store' });
        const data = await readJson(res);
        if (!res.ok || !data) throw new Error(data?.error || `The Fabric Store counts could not be loaded (server answered HTTP ${res.status}).`);
        if (active) setCounts(data.counts as Record<string, number>);
      } catch (err) {
        if (active) {
          setCounts(null);
          setCountsError(err instanceof Error ? err.message : 'The Fabric Store counts could not be loaded.');
        }
      } finally {
        if (active) setCounting(false);
      }
    }, 400);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [params]);

  const download = async (kind: FabricStoreKind) => {
    if (!params || busy) return;
    setBusy(kind);
    setMessage(null);
    try {
      let fileName: string;
      const res = await fetch(`/api/admin/reports/export?${params}&kind=${kind}`, { cache: 'no-store' }).catch(() => null);
      const isSheet = !!res?.ok && (res.headers.get('Content-Type') || '').includes('spreadsheetml');
      if (res && isSheet) {
        const named = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
        fileName = saveFile(await res.blob(), named?.[1] || `${kind}.xlsx`);
      } else if (res && res.status >= 400 && res.status < 500) {
        // A refusal (bad filter, signed out, not an administrator): say why, do not retry.
        const data = await readJson(res);
        throw new Error(data?.error || 'The Excel report could not be created.');
      } else {
        console.warn(`Fabric Store export: server answered ${res ? `HTTP ${res.status}` : 'with a network error'}; building the file in the browser.`);
        fileName = await buildInBrowser(kind, params);
      }
      setMessage({ text: `Downloaded ${fileName}.`, type: 'info' });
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
  const icon = (kind: FabricStoreKind) =>
    busy === kind ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />;

  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-4 space-y-4" aria-labelledby="fabric-store-reports-title">
      <div>
        <h2 id="fabric-store-reports-title" className="text-sm font-bold text-neutral-900 inline-flex items-center gap-2">
          <PackageSearch className="w-4 h-4 text-brand-700" aria-hidden="true" /> Fabric Store Reports
        </h2>
        <p className="text-xs text-neutral-600 mt-0.5">
          Uses the dates, department and challan chosen above. Stock Summary and Current Stock Position are balances as of the download. MTR and PCS are always
          shown separately. Cutting / consumption is not recorded in the MES, so issued fabric is never shown as consumed.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label className="space-y-1">
          <span className="text-xs font-semibold text-neutral-700">Fabric</span>
          <input className={input} value={fabric} onChange={(e) => setFabric(e.target.value)} placeholder="All fabrics" maxLength={80} />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold text-neutral-700">Colour</span>
          <input className={input} value={colour} onChange={(e) => setColour(e.target.value)} placeholder="All colours" maxLength={80} />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold text-neutral-700">Production Sheet / Serial No</span>
          <input className={input} value={sheet} onChange={(e) => setSheet(e.target.value)} placeholder="All sheets" maxLength={80} />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold text-neutral-700">Design No</span>
          <input className={input} value={design} onChange={(e) => setDesign(e.target.value)} placeholder="All designs" maxLength={80} />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold text-neutral-700">Movement history shows</span>
          <select className={input} value={movement} onChange={(e) => setMovement(e.target.value)}>
            <option value="">All transactions</option>
            <option value="stock">Stock movements only</option>
            <option value="status">Status-only events (holds, returns, defects)</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold text-neutral-700">Defect status</span>
          <select className={input} value={defectStatus} onChange={(e) => setDefectStatus(e.target.value)}>
            <option value="">All defects</option>
            {DEFECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold text-neutral-700">Stock status</span>
          <select className={input} value={stockStatus} onChange={(e) => setStockStatus(e.target.value)}>
            <option value="">All fabrics</option>
            <option value="in">In stock</option>
            <option value="out">Out of stock</option>
          </select>
        </label>
      </div>

      {counting && <p className="text-xs text-neutral-500">Counting Fabric Store records…</p>}
      {countsError && (
        <p role="alert" className="text-xs font-medium text-danger-700">
          {countsError}
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {REPORTS.map((r) => (
          <div key={r.kind} className="flex items-center justify-between gap-3 rounded-lg ring-1 ring-neutral-200 px-3 py-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-neutral-900">{r.label}</p>
              <p className="text-xs text-neutral-500 tabular-nums">{counts ? r.count(counts) : '—'}</p>
            </div>
            <button type="button" onClick={() => download(r.kind)} disabled={!params || !!busy} className={btn} aria-label={`Download ${r.label} (Excel)`}>
              {icon(r.kind)} Excel
            </button>
          </div>
        ))}
      </div>

      <button type="button" onClick={() => download('fabric-all')} disabled={!params || !!busy} className={btn}>
        {icon('fabric-all')} Download All Fabric Store Reports (Excel)
      </button>

      {message && (
        <p role={message.type === 'error' ? 'alert' : 'status'} className={`text-xs font-medium ${message.type === 'error' ? 'text-danger-700' : 'text-brand-800'}`}>
          {message.text}
        </p>
      )}
    </section>
  );
}

/** The JSON body of a response, or null when the server sent something else (such as an HTML error page). */
async function readJson(res: Response): Promise<Record<string, any> | null> {
  try {
    return JSON.parse(await res.text());
  } catch {
    return null;
  }
}

/** Starts the browser download of `blob` and returns the file name used. */
function saveFile(blob: Blob, fileName: string): string {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return fileName;
}

/** Fetches the report records and builds the same workbook as the server, in the browser. */
async function buildInBrowser(kind: FabricStoreKind, params: string): Promise<string> {
  const res = await fetch(`/api/admin/reports/fabric-store?${params}&kind=${kind}&purpose=download`, { cache: 'no-store' });
  const data = await readJson(res);
  if (!res.ok || !data) {
    throw new Error(data?.error || `The report data could not be loaded (server answered HTTP ${res.status}). Try again in a minute.`);
  }
  const { fabricStoreWorkbookBytes } = await import('@/lib/reports/fabric-store-workbook');
  const bytes = await fabricStoreWorkbookBytes(data);
  return saveFile(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), data.fileName || `${kind}.xlsx`);
}
