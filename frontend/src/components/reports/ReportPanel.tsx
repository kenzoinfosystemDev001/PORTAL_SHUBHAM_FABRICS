'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CalendarRange, Download, FileSpreadsheet, Loader2 } from 'lucide-react';
import { MES_DEPARTMENTS } from '@/lib/departments';
import { PRESETS, presetRange, validateRange } from '@/lib/reports/report-dates.mjs';
import type { ReportKind } from '@/lib/reports/report-scope';
import { FabricStoreReports } from '@/components/reports/FabricStoreReports';

type Preset = (typeof PRESETS)[number];
type Direction = 'all' | 'incoming' | 'outgoing';
type ChallanMode = 'issued' | 'incoming' | 'outgoing' | 'specific';

const CHALLAN_MODE_LABELS: Record<ChallanMode, string> = {
  issued: 'All Issued Challans',
  incoming: 'Incoming Challans',
  outgoing: 'Outgoing Challans',
  specific: 'Specific Challan',
};

const PRESET_LABELS: Record<Preset, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  last7: 'Last 7 Days',
  last30: 'Last 30 Days',
  thisMonth: 'This Month',
  previousMonth: 'Previous Month',
  custom: 'Custom Range',
};

interface SummaryResponse {
  range: { from: string; to: string };
  dateFields: { productionSheets: string; challans: string };
  departments: string[] | 'ALL';
  direction: Direction;
  counts: { productionSheets: number; challans: number; challanItems: number };
}

interface ReportPanelProps {
  /** When set, the export is limited to this department (department interfaces). */
  departmentCode?: string;
  /** Lets the Admin Console pick one department or all of them. */
  allowDepartmentChoice?: boolean;
}

/** Date-wise Excel exports for Administrators: range, quick filters, a summary, then the downloads. */
export function ReportPanel({ departmentCode, allowDepartmentChoice = false }: ReportPanelProps) {
  const initial = presetRange('thisMonth') || { from: '', to: '' };
  const [preset, setPreset] = useState<Preset>('thisMonth');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [chosenDepartment, setChosenDepartment] = useState<string>('ALL');
  // A department interface always exports its own department; the Admin Console uses the picker.
  const department = departmentCode || chosenDepartment;
  const [challanMode, setChallanMode] = useState<ChallanMode>('issued');
  const [challanNumber, setChallanNumber] = useState('');
  // Drafts and cancelled challans are never part of an export; the server applies that rule.
  const direction: Direction = challanMode === 'incoming' || challanMode === 'outgoing' ? challanMode : 'all';
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; type: 'error' | 'info' } | null>(null);

  const choosePreset = (value: Preset) => {
    setPreset(value);
    const range = presetRange(value);
    if (range) {
      setFrom(range.from);
      setTo(range.to);
    }
  };

  const validation = useMemo(() => validateRange(from, to) as { from: string; to: string } | { error: string }, [from, to]);
  const rangeError = 'error' in validation ? validation.error : null;

  const query = useMemo(() => {
    if ('error' in validation) return null;
    const params = new URLSearchParams({ from: validation.from, to: validation.to, departments: department, direction });
    if (challanMode === 'specific') params.set('challanNumber', challanNumber.trim());
    return params.toString();
  }, [validation, department, direction, challanMode, challanNumber]);

  useEffect(() => {
    if (!query) {
      setSummary(null);
      return;
    }
    let active = true;
    setLoadingSummary(true);
    setSummaryError(null);
    fetch(`/api/admin/reports/summary?${query}`, { cache: 'no-store' })
      .then(async (res) => {
        const data = await readJson(res);
        if (!res.ok || !data) throw new Error(data?.error || `The summary could not be loaded (server answered HTTP ${res.status}). Try again in a minute.`);
        if (active) setSummary(data as unknown as SummaryResponse);
      })
      .catch((err) => {
        if (active) {
          setSummary(null);
          setSummaryError(err instanceof Error ? err.message : 'The summary could not be loaded.');
        }
      })
      .finally(() => {
        if (active) setLoadingSummary(false);
      });
    return () => {
      active = false;
    };
  }, [query]);

  const download = async (kind: 'production' | 'challans' | 'complete') => {
    if (!query || downloading) return;
    setDownloading(kind);
    setMessage(null);
    try {
      let fileName: string;
      const res = await fetch(`/api/admin/reports/export?${query}&kind=${kind}`, { cache: 'no-store' }).catch(() => null);
      const isSheet = !!res?.ok && (res.headers.get('Content-Type') || '').includes('spreadsheetml');
      if (res && isSheet) {
        const named = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
        fileName = saveFile(await res.blob(), named?.[1] || `${kind}_report.xlsx`);
      } else if (res && res.status >= 400 && res.status < 500) {
        // A refusal (bad filter, signed out, not an administrator): say why, do not retry.
        const data = await readJson(res);
        throw new Error(data?.error || 'The Excel report could not be created.');
      } else {
        // The server could not build the file (on the hosted server ExcelJS can fail to load). Fetch the same
        // records as JSON and build the identical workbook here in the browser.
        console.warn(`Report export: server answered ${res ? `HTTP ${res.status}` : 'with a network error'}; building the file in the browser.`);
        fileName = await buildInBrowser(kind, query);
      }
      setMessage({ text: `Downloaded ${fileName}.`, type: 'info' });
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'The Excel report could not be created.', type: 'error' });
    } finally {
      setDownloading(null);
    }
  };

  const empty = summary && summary.counts.productionSheets === 0 && summary.counts.challans === 0;
  const hasChallanRecords = !!summary && summary.counts.challans > 0;
  const hasSheetRecords = !!summary && summary.counts.productionSheets > 0;
  const deptLabel = departmentCode
    ? MES_DEPARTMENTS.find((d) => d.code === departmentCode)?.name || departmentCode
    : department === 'ALL'
      ? 'All departments'
      : MES_DEPARTMENTS.find((d) => d.code === department)?.name || department;

  const field = 'h-9 px-2.5 rounded-lg border border-neutral-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30';

  return (
    <section aria-labelledby="report-panel-heading" className="space-y-5">
      <div>
        <h2 id="report-panel-heading" className="text-base font-semibold text-neutral-900 inline-flex items-center gap-2">
          <FileSpreadsheet className="w-5 h-5 text-brand-700" aria-hidden="true" />
          {departmentCode ? 'Download Reports' : 'Production & Challan Reports'}
        </h2>
        <p className="text-xs text-neutral-500 mt-1">
          Excel (.xlsx) reports for the selected dates. Both the start and end dates are included.
        </p>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick date filters">
          {PRESETS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => choosePreset(value)}
              aria-pressed={preset === value}
              className={`h-8 px-3 rounded-lg text-xs font-medium ${
                preset === value ? 'bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-100' : 'bg-white text-neutral-600 ring-1 ring-neutral-200 hover:bg-neutral-50'
              }`}
            >
              {PRESET_LABELS[value]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="block text-xs font-semibold text-neutral-700 mb-1">Start date</span>
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setPreset('custom');
                setFrom(e.target.value);
              }}
              className={field}
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-neutral-700 mb-1">End date</span>
            <input
              type="date"
              value={to}
              onChange={(e) => {
                setPreset('custom');
                setTo(e.target.value);
              }}
              className={field}
            />
          </label>
          {allowDepartmentChoice && (
            <label className="block">
              <span className="block text-xs font-semibold text-neutral-700 mb-1">Department</span>
              <select value={chosenDepartment} onChange={(e) => setChosenDepartment(e.target.value)} className={field}>
                <option value="ALL">All departments</option>
                {MES_DEPARTMENTS.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className="block text-xs font-semibold text-neutral-700 mb-1">Challans</span>
            <select value={challanMode} onChange={(e) => setChallanMode(e.target.value as ChallanMode)} className={field}>
              {(Object.keys(CHALLAN_MODE_LABELS) as ChallanMode[]).map((mode) => (
                <option key={mode} value={mode}>
                  {CHALLAN_MODE_LABELS[mode]}
                </option>
              ))}
            </select>
          </label>
          {challanMode === 'specific' && (
            <label className="block">
              <span className="block text-xs font-semibold text-neutral-700 mb-1">Challan No</span>
              <input
                value={challanNumber}
                onChange={(e) => setChallanNumber(e.target.value)}
                placeholder="e.g. CH-2026-0001"
                maxLength={64}
                className={field}
              />
            </label>
          )}
        </div>
        {challanMode === 'specific' && !challanNumber.trim() && (
          <p className="text-xs text-neutral-600">Enter the challan number to export that one challan.</p>
        )}
        {rangeError && (
          <p role="alert" className="text-xs font-medium text-danger-700">
            {rangeError}
          </p>
        )}
      </div>

      <div className="rounded-xl ring-1 ring-neutral-200 bg-white p-4 space-y-2 text-sm">
        <p className="text-xs font-semibold text-neutral-700 inline-flex items-center gap-1.5">
          <CalendarRange className="w-3.5 h-3.5" aria-hidden="true" /> Summary before download
        </p>
        {loadingSummary && <p className="text-xs text-neutral-500">Counting records…</p>}
        {summaryError && (
          <p role="alert" className="text-xs font-medium text-danger-700">
            {summaryError}
          </p>
        )}
        {summary && (
          <dl className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-2 text-xs">
            <div>
              <dt className="text-neutral-500">Date range</dt>
              <dd className="font-medium text-neutral-900">
                {summary.range.from.split('-').reverse().join('-')} to {summary.range.to.split('-').reverse().join('-')}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-neutral-500">Date field used</dt>
              <dd className="font-medium text-neutral-900">
                Sheets: {summary.dateFields.productionSheets}. Challans: {summary.dateFields.challans}.
              </dd>
            </div>
            <div>
              <dt className="text-neutral-500">Departments</dt>
              <dd className="font-medium text-neutral-900">{deptLabel}</dd>
            </div>
            <div>
              <dt className="text-neutral-500">Challans selected</dt>
              <dd className="font-medium text-neutral-900">{CHALLAN_MODE_LABELS[challanMode]}{challanMode === 'specific' && challanNumber.trim() ? `: ${challanNumber.trim()}` : ''}</dd>
            </div>
            <div>
              <dt className="text-neutral-500">Production Sheets</dt>
              <dd className="font-semibold tabular-nums text-neutral-900">{summary.counts.productionSheets}</dd>
            </div>
            <div>
              <dt className="text-neutral-500">Challans</dt>
              <dd className="font-semibold tabular-nums text-neutral-900">{summary.counts.challans}</dd>
            </div>
            <div>
              <dt className="text-neutral-500">Challan items</dt>
              <dd className="font-semibold tabular-nums text-neutral-900">{summary.counts.challanItems}</dd>
            </div>
          </dl>
        )}
        {empty && (
          <p className="text-xs text-accent-800 bg-accent-50 ring-1 ring-accent-200 rounded-md px-3 py-2">
            No Production Sheets or challans match this date range and filter. Choose another range to export.
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => download('production')} disabled={!hasSheetRecords || !!downloading} className={btn}>
          {downloading === 'production' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
          Production Sheets (Excel)
        </button>
        <button type="button" onClick={() => download('challans')} disabled={!hasChallanRecords || !!downloading} className={btn}>
          {downloading === 'challans' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
          Challans (Excel)
        </button>
        <button
          type="button"
          onClick={() => download('complete')}
          disabled={(!hasSheetRecords && !hasChallanRecords) || !!downloading}
          className={btn}
        >
          {downloading === 'complete' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
          {departmentCode ? 'Complete Department Report (Excel)' : 'Download All Reports (Excel)'}
        </button>
      </div>

      {allowDepartmentChoice && <FabricStoreReports query={query} />}

      {message && (
        <p role={message.type === 'error' ? 'alert' : 'status'} className={`text-xs font-medium ${message.type === 'error' ? 'text-danger-700' : 'text-brand-800'}`}>
          {message.text}
        </p>
      )}
    </section>
  );
}

const btn =
  'inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-sm font-semibold text-white bg-brand-700 hover:bg-brand-800 disabled:opacity-50 disabled:cursor-not-allowed';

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
async function buildInBrowser(kind: ReportKind, query: string): Promise<string> {
  const res = await fetch(`/api/admin/reports/data?${query}&kind=${kind}`, { cache: 'no-store' });
  const data = await readJson(res);
  if (!res.ok || !data) {
    throw new Error(data?.error || `The report data could not be loaded (server answered HTTP ${res.status}). Try again in a minute.`);
  }
  const { buildReportInBrowser } = await import('@/lib/reports/assemble-report');
  const bytes = await buildReportInBrowser(kind, data.scope, data.sheets, data.challans);
  return saveFile(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), data.fileName || `${kind}_report.xlsx`);
}
