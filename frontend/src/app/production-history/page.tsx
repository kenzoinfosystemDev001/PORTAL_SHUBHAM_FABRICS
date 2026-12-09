'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  History,
  Search,
  Filter,
  RefreshCw,
  Printer,
  Download,
  Eye,
  Send,
  Calendar,
  Layers,
  FileText,
  CheckCircle2,
  Clock,
  AlertCircle,
  Tag,
  ArrowRight,
  ChevronRight,
  Truck,
  Droplet,
  Scissors,
  FileSpreadsheet,
  X
} from 'lucide-react';
import { api } from '@/lib/api';
import { DocumentActionButtons } from '@/components/common/DocumentActionButtons';
import { departmentName } from '@/lib/workflow-views';

/** A challan's quantity per unit from its lines, e.g. "120 MTR · 40 PCS" (units are never added together). */
function challanQuantity(challan: any) {
  const totals: Record<string, number> = {};
  for (const item of challan.items || []) totals[item.uom || 'PCS'] = (totals[item.uom || 'PCS'] || 0) + (Number(item.quantity) || 0);
  const parts = Object.entries(totals)
    .filter(([, q]) => q > 0)
    .map(([u, q]) => `${q.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${u}`);
  return parts.length ? parts.join(' · ') : '—';
}

export default function ProductionHistoryPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [programs, setPrograms] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [selectedDyeing, setSelectedDyeing] = useState('ALL');
  const [selectedPriority, setSelectedPriority] = useState('ALL');
  const [expandedProgramId, setExpandedProgramId] = useState<string | null>(null);

  const fetchHistory = async () => {
    try {
      setLoading(true);
      const data = await api.getPrograms();
      setPrograms(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to load production history:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedUser = localStorage.getItem('subham_mes_user');
      if (!savedUser) {
        router.push('/login');
        return;
      }
    }
    fetchHistory();
  }, [router]);

  // Client-side instant filter across all fields
  const filteredPrograms = useMemo(() => {
    return programs.filter((p) => {
      // Status filter
      if (selectedStatus !== 'ALL') {
        if (selectedStatus === 'IN_PRODUCTION' && !(p.status === 'ISSUED' || p.status === 'IN_PRODUCTION')) {
          return false;
        }
        if (selectedStatus === 'READY' && !(p.status === 'READY_FOR_ISSUE' || p.status === 'APPROVED')) {
          return false;
        }
        if (selectedStatus === 'DRAFT' && p.status !== 'DRAFT') {
          return false;
        }
        if (selectedStatus === 'COMPLETED' && p.status !== 'COMPLETED') {
          return false;
        }
      }

      // Dyeing requirement filter
      if (selectedDyeing !== 'ALL') {
        const req = Boolean(p.fabricDyeingRequired);
        if (selectedDyeing === 'YES' && !req) return false;
        if (selectedDyeing === 'NO' && req) return false;
      }

      // Priority filter
      if (selectedPriority !== 'ALL') {
        const priority = (p.priority || p.clientPriority || 'NORMAL').toUpperCase();
        if (priority !== selectedPriority) return false;
      }

      // Text Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const serial = (p.programSerialNo || p.programNumber || '').toLowerCase();
        const client = (p.clientName || p.buyerName || '').toLowerCase();
        const design = (p.designNumber || p.designName || '').toLowerCase();
        const wilcom = (p.wilcomDesignNumber || '').toLowerCase();
        const style = (p.mainStyle || p.styleCode || '').toLowerCase();
        const fabric = (p.fabricName || '').toLowerCase();
        const color = (p.fabricColor || '').toLowerCase();
        const pattern = (p.pattern || '').toLowerCase();

        // Also search in associated challan numbers
        const challanMatch = (p.challans || []).some((c: any) =>
          (c.challanNumber || '').toLowerCase().includes(q)
        );

        const textMatch =
          serial.includes(q) ||
          client.includes(q) ||
          design.includes(q) ||
          wilcom.includes(q) ||
          style.includes(q) ||
          fabric.includes(q) ||
          color.includes(q) ||
          pattern.includes(q) ||
          challanMatch;

        if (!textMatch) return false;
      }

      return true;
    });
  }, [programs, searchQuery, selectedStatus, selectedDyeing, selectedPriority]);

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  /**
   * The listed sheets as an Excel file built in the browser (one row per sheet, the details shown on this screen).
   * Used when the server cannot build the full workbook, so the download never depends on the server's Excel code.
   */
  const downloadListedSheetsInBrowser = async (fileName: string) => {
    const XLSX = await import('xlsx');
    const date = (value: any) => (value ? new Date(value) : null);
    const rows = filteredPrograms.map((p) => ({
      'Serial No': p.programSerialNo || '',
      'Production Sheet No': p.programNumber || '',
      Status: p.status || '',
      Dyeing: p.fabricDyeingRequired ? 'Dyeing Required' : 'Direct Embroidery',
      Priority: p.priority || p.clientPriority || '',
      'Client / Buyer': p.clientName || p.buyerName || '',
      'Client Code': p.clientCode || '',
      'Order No': p.orderNumber || '',
      'Design No': p.designNumber || p.designName || '',
      'Wilcom Design No': p.wilcomDesignNumber || '',
      Style: p.mainStyle || p.styleCode || '',
      Pattern: p.pattern || '',
      Fabric: p.fabricName || '',
      Colour: p.fabricColor || '',
      Quantity: p.colorQuantity ?? p.targetQuantity ?? '',
      Unit: p.quantityMeasurement || 'PCS',
      'Sheet Date': date(p.programDate),
      'Delivery Date': date(p.deliveryDate),
      'Production Sheets': p.sheetCount ?? '',
      Challans: (p.challans || []).length,
      'Challan Numbers': (p.challans || []).map((c: any) => c.challanNumber).filter(Boolean).join(', '),
      Remarks: p.remarks || '',
    }));
    const sheet = XLSX.utils.json_to_sheet(rows, { cellDates: true, dateNF: 'dd-mm-yyyy' });
    sheet['!cols'] = [12, 18, 15, 18, 10, 22, 12, 14, 14, 18, 16, 14, 26, 30, 10, 8, 12, 12, 10, 9, 30, 30].map((wch) => ({ wch }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Production History');
    XLSX.writeFile(book, fileName, { cellDates: true });
  };

  /**
   * Downloads the sheets currently listed (filters and search applied) as one Excel file, one row per sheet.
   * First asks the server for the full workbook (three tabs). If the server fails (an error status, a network error or
   * an answer that is not an Excel file), the Production History tab is built in the browser instead, and the server's
   * answer is logged to the browser console for diagnosis. Refusals (sign in, no access, bad request) are shown as is.
   */
  const handleExportExcel = async () => {
    if (filteredPrograms.length === 0) return;
    setExportError('');
    setExporting(true);
    const fileName = `Production_History_${new Date().toISOString().slice(0, 10)}.xlsx`;
    try {
      const statusLabels: Record<string, string> = { DRAFT: 'Draft', READY: 'Ready for Issue', IN_PRODUCTION: 'In Production / Issued', COMPLETED: 'Completed' };
      const filters = [
        searchQuery.trim() && `Search: "${searchQuery.trim()}"`,
        selectedStatus !== 'ALL' && `Status: ${statusLabels[selectedStatus] || selectedStatus}`,
        selectedDyeing !== 'ALL' && `Dyeing: ${selectedDyeing === 'YES' ? 'Yes (Dyeing)' : 'No (Embroidery)'}`,
        selectedPriority !== 'ALL' && `Priority: ${selectedPriority}`,
      ].filter(Boolean).join('   |   ');

      let blob: Blob | null = null;
      try {
        const res = await fetch('/api/programs/export', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: filteredPrograms.map((p) => p.id), filters: filters || 'All Production Sheets' }),
        });
        if (res.status >= 400 && res.status < 500) {
          const json = await res.json().catch(() => ({}));
          throw Object.assign(new Error(json.error || `The Excel file was refused (HTTP ${res.status}).`), { refused: true });
        }
        const type = res.headers.get('content-type') || '';
        if (res.ok && type.includes('spreadsheetml')) {
          blob = await res.blob();
        } else {
          const body = await res.text().catch(() => '');
          console.error(`Production History export: server answered HTTP ${res.status} (${type || 'no content type'}). Building the file in the browser instead.`, body.slice(0, 2000));
        }
      } catch (serverError: any) {
        if (serverError?.refused) throw serverError;
        console.error('Production History export: the server could not be reached. Building the file in the browser instead.', serverError);
      }

      if (!blob) {
        await downloadListedSheetsInBrowser(fileName);
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setExportError(err?.message || 'Could not create the Excel file.');
    } finally {
      setExporting(false);
    }
  };

  // Overall metrics
  const totalPrograms = programs.length;
  const inProductionCount = programs.filter(
    (p) => p.status === 'ISSUED' || p.status === 'IN_PRODUCTION'
  ).length;
  const completedCount = programs.filter((p) => p.status === 'COMPLETED').length;
  const dyeingCount = programs.filter((p) => p.fabricDyeingRequired).length;

  return (
    <div className="min-h-screen bg-neutral-50 pl-0 md:pl-64 pb-16">
      {/* HEADER BAR */}
      <header className="bg-white border-b border-neutral-200/80 sticky top-0 z-30 px-4 sm:px-8 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-neutral-700 block">
            PROGRAMMING DEPARTMENT · ARCHIVE &amp; TRACEABILITY
          </span>
          <h1 className="text-xl font-bold text-neutral-900 flex items-center gap-2">
            <History className="w-5 h-5 text-accent-700" />
            <span>Production History</span>
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchHistory}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-neutral-600 bg-neutral-100 hover:bg-neutral-200 rounded-md transition"
            title="Reload History"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={loading || exporting || filteredPrograms.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 border border-brand-200 rounded-md transition disabled:opacity-50 disabled:cursor-not-allowed"
            title="Download the listed Production Sheets as an Excel file (filters and search applied)"
          >
            <FileSpreadsheet className={`w-3.5 h-3.5 ${exporting ? 'animate-pulse' : ''}`} />
            <span>{exporting ? 'Preparing…' : `Download Excel (${filteredPrograms.length})`}</span>
          </button>

          <Link
            href="/my-work/create-production-sheet"
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-md shadow-xs transition"
          >
            <span>+ New Sheet</span>
          </Link>
        </div>
      </header>

      {/* MAIN CONTAINER */}
      <main className="p-4 sm:p-8 max-w-7xl mx-auto space-y-6">
        
        {/* TOP SUMMARY STATS */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white border border-neutral-200/90 rounded-lg p-3.5 shadow-xs">
            <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 block">
              Total Production Records
            </span>
            <p className="text-2xl font-bold text-neutral-900 mt-1">{totalPrograms}</p>
            <span className="text-[10px] text-neutral-500 mt-0.5 block">Lifetime technical sheets</span>
          </div>

          <div className="bg-white border border-neutral-200/90 rounded-lg p-3.5 shadow-xs">
            <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600 block">
              Active In Plant
            </span>
            <p className="text-2xl font-bold text-brand-600 mt-1">{inProductionCount}</p>
            <span className="text-[10px] text-neutral-500 mt-0.5 block">Store / Dyeing / Dyeing QC</span>
          </div>

          <div className="bg-white border border-neutral-200/90 rounded-lg p-3.5 shadow-xs">
            <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600 block">
              Dyeing Route
            </span>
            <p className="text-2xl font-bold text-brand-600 mt-1">{dyeingCount}</p>
            <span className="text-[10px] text-neutral-500 mt-0.5 block">Required dyeing process</span>
          </div>

          <div className="bg-white border border-neutral-200/90 rounded-lg p-3.5 shadow-xs">
            <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-700 block">
              Completed Orders
            </span>
            <p className="text-2xl font-bold text-neutral-900 mt-1">{completedCount}</p>
            <span className="text-[10px] text-neutral-500 mt-0.5 block">Fully audited &amp; closed</span>
          </div>
        </section>

        {/* SEARCH AND FILTER BAR */}
        <div className="bg-white border border-neutral-200/90 rounded-xl p-4 shadow-xs space-y-3">
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            {/* SEARCH INPUT */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-9 py-2 bg-neutral-50 border border-neutral-200 rounded-lg text-xs text-neutral-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-500 hover:text-neutral-600 rounded"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* STATUS FILTER */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-neutral-500 whitespace-nowrap">Status:</span>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="px-2.5 py-2 bg-neutral-50 border border-neutral-200 rounded-lg text-xs text-neutral-900 font-medium focus:bg-white focus:outline-none"
              >
                <option value="ALL">All Statuses</option>
                <option value="DRAFT">Draft</option>
                <option value="READY">Ready for Issue</option>
                <option value="IN_PRODUCTION">In Production / Issued</option>
                <option value="COMPLETED">Completed</option>
              </select>
            </div>

            {/* DYEING FILTER */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-neutral-500 whitespace-nowrap">Dyeing:</span>
              <select
                value={selectedDyeing}
                onChange={(e) => setSelectedDyeing(e.target.value)}
                className="px-2.5 py-2 bg-neutral-50 border border-neutral-200 rounded-lg text-xs text-neutral-900 font-medium focus:bg-white focus:outline-none"
              >
                <option value="ALL">All</option>
                <option value="YES">Yes (Dyeing)</option>
                <option value="NO">No (Embroidery)</option>
              </select>
            </div>

            {/* PRIORITY FILTER */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-neutral-500 whitespace-nowrap">Priority:</span>
              <select
                value={selectedPriority}
                onChange={(e) => setSelectedPriority(e.target.value)}
                className="px-2.5 py-2 bg-neutral-50 border border-neutral-200 rounded-lg text-xs text-neutral-900 font-medium focus:bg-white focus:outline-none"
              >
                <option value="ALL">All</option>
                <option value="URGENT">Urgent</option>
                <option value="HIGH">High</option>
                <option value="NORMAL">Normal</option>
                <option value="LOW">Low</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-neutral-500 pt-1 border-t border-neutral-100">
            <span>
              Showing <strong className="text-neutral-900">{filteredPrograms.length}</strong> of{' '}
              <strong className="text-neutral-900">{programs.length}</strong> production history records
              {exportError && (
                <span role="alert" className="ml-3 text-red-700 font-semibold">
                  {exportError}
                </span>
              )}
            </span>
            {(searchQuery || selectedStatus !== 'ALL' || selectedDyeing !== 'ALL' || selectedPriority !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedStatus('ALL');
                  setSelectedDyeing('ALL');
                  setSelectedPriority('ALL');
                }}
                className="text-brand-700 hover:underline font-semibold"
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>

        {/* RESULTS TABLE */}
        <div className="bg-white border border-neutral-200/90 rounded-xl shadow-xs overflow-hidden">
          {loading ? (
            <div className="p-16 text-center text-xs text-neutral-500">Loading production history archive…</div>
          ) : filteredPrograms.length === 0 ? (
            <div className="p-16 text-center space-y-3">
              <Layers className="w-10 h-10 text-neutral-700 mx-auto" />
              <p className="text-xs font-semibold text-neutral-700">No matching production records found</p>
              <p className="text-[11px] text-neutral-500 max-w-sm mx-auto">
                Try searching with different terms (Serial number, Wilcom design number, buyer, or fabric).
              </p>
            </div>
          ) : (
            <div className="divide-y divide-neutral-100">
              {filteredPrograms.map((prog) => {
                const isExpanded = expandedProgramId === prog.id;
                const challans = prog.challans || [];
                const isDraft = prog.status === 'DRAFT';
                const isReady = prog.status === 'READY_FOR_ISSUE' || prog.status === 'APPROVED';
                const isIssued = prog.status === 'ISSUED' || prog.status === 'IN_PRODUCTION';
                const hasDyeing = Boolean(prog.fabricDyeingRequired);

                return (
                  <div key={prog.id} className="transition hover:bg-neutral-50/50">
                    {/* PRIMARY ROW */}
                    <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      
                      {/* IDENTIFIERS & DESIGN PREVIEW */}
                      <div className="flex items-start sm:items-center gap-3.5">
                        {/* IMAGE / THUMBNAIL */}
                        <div className="w-14 h-14 rounded-lg bg-neutral-100 border border-neutral-200 overflow-hidden flex items-center justify-center shrink-0">
                          {prog.wilcomDesignPhoto || prog.baseDesignPhoto ? (
                            <img
                              src={prog.wilcomDesignPhoto || prog.baseDesignPhoto}
                              alt={prog.designNumber || 'Design'}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <FileText className="w-6 h-6 text-neutral-500" />
                          )}
                        </div>

                        {/* CORE SPEC INFO */}
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-sm text-neutral-900">
                              {prog.programSerialNo || prog.programNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${
                                isDraft
                                  ? 'bg-accent-100 text-accent-800'
                                  : isReady
                                  ? 'bg-brand-100 text-brand-800'
                                  : isIssued
                                  ? 'bg-accent-100 text-accent-800'
                                  : 'bg-brand-100 text-brand-800'
                              }`}
                            >
                              {prog.status}
                            </span>
                            {hasDyeing ? (
                              <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-brand-100 text-brand-800 border border-brand-200">
                                Dyeing Required
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-neutral-100 text-neutral-700 border border-neutral-200">
                                Direct Embroidery
                              </span>
                            )}
                          </div>

                          <div className="text-xs text-neutral-700 mt-1 flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-neutral-900">
                              {prog.clientName || prog.buyerName || 'Direct Client'}
                            </span>
                            {prog.clientCode && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-accent-800 bg-accent-50 px-1.5 py-0.5 rounded border border-accent-200">
                                <span>{prog.clientCode}</span>
                              </span>
                            )}
                            <span className="text-neutral-700">·</span>
                            <span>
                              Design: <strong className="text-neutral-900">{prog.designNumber || prog.designName || 'Standard'}</strong>
                            </span>
                            {prog.wilcomDesignNumber && (
                              <span className="font-mono text-brand-700 font-semibold text-[11px]">
                                (Wilcom: {prog.wilcomDesignNumber})
                              </span>
                            )}
                            <span className="text-neutral-700">·</span>
                            <span>
                              Style: <strong className="text-neutral-900">{prog.mainStyle || prog.styleCode || '—'}</strong>
                            </span>
                          </div>

                          <div className="text-[11px] text-neutral-500 mt-0.5 flex items-center gap-2 flex-wrap">
                            <span>
                              Fabric: <strong className="text-neutral-700">{prog.fabricName || 'Standard'}</strong>
                            </span>
                            <span>·</span>
                            <span>
                              Color: <strong className="text-neutral-700">{prog.fabricColor || 'Natural'}</strong>
                            </span>
                            <span>·</span>
                            <span>
                              Qty:{' '}
                              <strong className="text-neutral-900 font-mono">
                                {prog.colorQuantity || prog.targetQuantity} {prog.quantityMeasurement || 'PCS'}
                              </strong>
                            </span>
                            <span>·</span>
                            <span>
                              Delivery:{' '}
                              <strong className="text-neutral-700">
                                {prog.deliveryDate ? new Date(prog.deliveryDate).toLocaleDateString() : '—'}
                              </strong>
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* ACTIONS & CHALLANS BADGE */}
                      <div className="flex items-center gap-2 flex-wrap lg:justify-end">
                        {/* LIFECYCLE CHALLANS TOGGLE */}
                        <button
                          type="button"
                          onClick={() => setExpandedProgramId(isExpanded ? null : prog.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-700 transition"
                        >
                          <Truck className="w-3.5 h-3.5 text-brand-600" />
                          <span>Challans ({challans.length})</span>
                          <ChevronRight
                            className={`w-3.5 h-3.5 text-neutral-500 transition-transform ${
                              isExpanded ? 'rotate-90' : ''
                            }`}
                          />
                        </button>

                        <DocumentActionButtons
                          program={prog}
                          size="xs"
                        />
                        {/* ISSUE CHALLAN (IF READY) */}
                        {isReady && (
                          <Link
                            href={`/my-work/issue-challan?programId=${prog.id}`}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-md bg-brand-50 hover:bg-brand-100 text-brand-700 border border-brand-200 transition"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Issue Challan</span>
                          </Link>
                        )}
                        <Link
                          href={`/programs/${prog.id}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-md bg-brand-600 hover:bg-brand-700 text-white shadow-xs transition"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Details</span>
                        </Link>
                      </div>
                    </div>

                    {/* EXPANDABLE CHALLANS LIFECYCLE TRAIL */}
                    {isExpanded && (
                      <div className="bg-neutral-50 border-t border-neutral-200/80 p-4 text-xs">
                        <div className="flex items-center justify-between pb-2 mb-3 border-b border-neutral-200">
                          <span className="font-bold text-neutral-900 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5 text-neutral-500" />
                            <span>Challans Lifecycle Trail for {prog.programSerialNo || prog.programNumber}</span>
                          </span>
                          <span className="text-[11px] text-neutral-500">
                            Every challan issued for this production, newest first
                          </span>
                        </div>

                        {challans.length === 0 ? (
                          <div className="p-4 text-center text-neutral-500 bg-white border border-neutral-200 rounded-lg">
                            No dispatch challans have been created for this production sheet yet.
                            {isReady && (
                              <div className="mt-2">
                                <Link
                                  href={`/my-work/issue-challan?programId=${prog.id}`}
                                  className="text-brand-700 hover:underline font-semibold"
                                >
                                  Issue the first challan →
                                </Link>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {challans.map((c: any) => (
                              <div
                                key={c.id}
                                className="bg-white border border-neutral-200 rounded-lg p-3 space-y-1.5 shadow-2xs hover:border-brand-300 transition"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="font-mono font-bold text-neutral-900 text-xs">
                                    {c.challanNumber}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-neutral-100 text-neutral-700">
                                    {c.status}
                                  </span>
                                </div>
                                <div className="text-[11px] text-neutral-600 flex items-center justify-between">
                                  <span>Route:</span>
                                  <span className="font-medium text-neutral-900">
                                    {departmentName(c.fromDepartment)} → {departmentName(c.toDepartment)}
                                  </span>
                                </div>
                                <div className="text-[11px] text-neutral-600 flex items-center justify-between">
                                  <span>Quantity:</span>
                                  <span className="font-mono font-semibold text-neutral-900">
                                    {challanQuantity(c)}
                                  </span>
                                </div>
                                <div className="text-[11px] text-neutral-600 flex items-center justify-between">
                                  <span>Date:</span>
                                  <span>{c.issuedDate ? new Date(c.issuedDate).toLocaleDateString('en-GB') : '—'}</span>
                                </div>
                                <div className="pt-2 border-t border-neutral-100 flex items-center justify-end">
                                  <DocumentActionButtons
                                    challan={c}
                                    program={prog}
                                    size="xs"
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

      </main>
    </div>
  );
}
