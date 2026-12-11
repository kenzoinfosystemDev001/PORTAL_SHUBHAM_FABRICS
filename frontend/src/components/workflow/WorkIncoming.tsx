'use client';

import React, { useEffect, useState } from 'react';
import { userChallanRemarks } from '@/lib/challan-remarks.mjs';
import Link from 'next/link';
import { ChevronDown, ChevronRight, PackageCheck, Search, X } from 'lucide-react';
import {
  BTN_PRIMARY,
  BTN_QUIET,
  ChallanBarcode,
  DeadlineText,
  DocumentsButton,
  EmptyRow,
  FIELD,
  FabricStatusBadge,
  Notice,
  PageHeader,
  Panel,
  PriorityBadge,
  THEAD,
  WorkStatusBadge,
  fetchJson,
  fmtDate,
  fmtQty,
  challanRef,
  sheetRef,
} from '@/components/workflow/WorkflowUi';
import { departmentName, type WorkflowView } from '@/lib/workflow-views';
import { GarmentTag } from '@/components/recutting/RecuttingUi';
import { averageText, lineQuantitiesByUnit, linesTotalsMtrPcs, unitQuantityText } from '@/lib/challan-units.mjs';
import { garmentTotals } from '@/lib/stitched-clothes.mjs';
import { ReceiptLinesTable, initialReceiptValues, receiptUnits, receivedByUnit, type ReceiptRow, type ReceiptValues } from '@/components/challan/ReceiptLines';

type View = 'pending' | 'received' | 'all';
const VIEWS: Array<{ id: View; label: string }> = [
  { id: 'pending', label: 'To Receive' },
  { id: 'received', label: 'Received' },
  { id: 'all', label: 'All' },
];

/** A challan's lines as receiving rows: each work line with the challan line it came from. */
function receiptRows(challan: any, items: any[]): ReceiptRow[] {
  return items.map((i) => ({
    key: i.id,
    line: (challan.items || []).find((l: any) => l.id === i.inboundChallanItemId) || { quantity: i.expectedQuantity, uom: i.uom },
    fabricName: i.fabricName,
    colour: i.colour,
    received: receivedByUnit(i),
  }));
}

/** Total MTR and total PCS sent on the challan, each on its own. */
function MtrPcsTotals({ lines }: { lines: any[] }) {
  const t = linesTotalsMtrPcs(lines);
  return (
    <span className="block whitespace-nowrap">
      {fmtQty(t.MTR, 'MTR')}
      <span className="block">{fmtQty(t.PCS, 'PCS')}</span>
    </span>
  );
}

/**
 * Stitched clothes: garment-wise totals in PCS across the challans on screen, always TOP, BOTTOM, DUPATTA and OTHER.
 * Expected is what the challans carry; received is what has arrived; completed is what the department has finished;
 * pending is received less completed. Lines recorded in metres (sent before stitched output was counted in PCS) are
 * left out of every PCS figure and named underneath, in their own unit.
 */
export function GarmentTotalsStrip({ items }: { items: any[] }) {
  const { rows, total, notCounted } = garmentTotals(items);
  const metreText = Object.entries(notCounted.byUnit as Record<string, number>).map(([u, q]) => fmtQty(q, u)).join(' · ');
  return (
    <div className="px-4 sm:px-6 py-3 border-b border-neutral-200 overflow-x-auto" aria-label="Garment totals in pieces">
      <table className="w-full text-left text-xs min-w-[480px]">
        <thead className="text-neutral-500">
          <tr>
            <th className="py-1.5 pr-3 font-semibold">Stitched garments (PCS)</th>
            <th className="py-1.5 px-3 text-right font-semibold">Lines</th>
            <th className="py-1.5 px-3 text-right font-semibold">Expected</th>
            <th className="py-1.5 px-3 text-right font-semibold">Received</th>
            <th className="py-1.5 px-3 text-right font-semibold">Completed</th>
            <th className="py-1.5 pl-3 text-right font-semibold">Pending</th>
          </tr>
        </thead>
        <tbody>
          {[...rows, { category: 'Total', ...total }].map((r) => (
            <tr key={r.category} className={`border-t border-neutral-200 tabular-nums ${r.category === 'Total' ? 'font-bold text-neutral-900' : 'text-neutral-800'}`}>
              <td className="py-1.5 pr-3">{r.category}</td>
              <td className="py-1.5 px-3 text-right">{r.lines}</td>
              <td className="py-1.5 px-3 text-right">{fmtQty(r.expected, 'PCS')}</td>
              <td className="py-1.5 px-3 text-right">{fmtQty(r.received, 'PCS')}</td>
              <td className="py-1.5 px-3 text-right">{fmtQty(r.completed, 'PCS')}</td>
              <td className="py-1.5 pl-3 text-right">{fmtQty(r.pending, 'PCS')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {notCounted.lines > 0 && (
        <p className="mt-2 text-xs text-neutral-600">
          {notCounted.lines} {notCounted.lines === 1 ? 'line is' : 'lines are'} recorded in metres ({metreText}) and {notCounted.lines === 1 ? 'is' : 'are'} not counted as garments above. Metres are never converted to pieces.
        </p>
      )}
    </div>
  );
}

/** "Dyed", "Undyed" or "Dyed + Undyed" for a challan's lines. */
function FabricStatusSummary({ items }: { items: any[] }) {
  const kinds = Array.from(new Set(items.map((i) => i.fabricProcessingStatus).filter(Boolean)));
  if (kinds.length === 0) return <span className="text-neutral-400">—</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {kinds.map((k) => <FabricStatusBadge key={k} status={k} />)}
    </span>
  );
}

export function WorkIncoming({ flow }: { flow: WorkflowView }) {
  const [view, setView] = useState<View>('pending');
  const [search, setSearch] = useState('');
  const [challans, setChallans] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [receiving, setReceiving] = useState<any | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ view });
      if (search.trim()) params.set('search', search.trim());
      const body = await fetchJson(`${flow.api}/challans?${params}`);
      setChallans(body.data || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  return (
    <div className="min-h-screen bg-canvas pb-16">
      <PageHeader title="Incoming Challans" loading={loading} onRefresh={load} />

      <main className="p-4 sm:p-8 max-w-7xl mx-auto space-y-6">
        {error && <Notice kind="error" onClose={() => setError(null)}>{error}</Notice>}
        {success && <Notice kind="success" onClose={() => setSuccess(null)}>{success}</Notice>}

        <Panel
          title={`Challans to ${flow.label}`}
          count={challans.length}
          actions={
            <>
              <div role="tablist" className="inline-flex p-0.5 bg-neutral-100 rounded-lg">
                {VIEWS.map((v) => (
                  <button
                    key={v.id}
                    role="tab"
                    aria-selected={view === v.id}
                    onClick={() => setView(v.id)}
                    className={`px-3 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                      view === v.id ? 'bg-white text-brand-800 shadow-xs' : 'text-neutral-500 hover:text-neutral-900'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  load();
                }}
                className="relative"
              >
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Challan, sheet or design"
                  aria-label="Search challans"
                  className={`${FIELD} pl-9 md:w-64`}
                />
              </form>
            </>
          }
        >
          {flow.stitchedClothes && challans.length > 0 && <GarmentTotalsStrip items={challans.flatMap((c) => c.workItemsInbound || [])} />}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className={THEAD}>
                <tr>
                  <th className="py-3 pl-4 pr-2 w-8" />
                  <th className="py-3 px-3">Challan</th>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">From</th>
                  <th className="py-3 px-3">Production Sheet</th>
                  <th className="py-3 px-3">Design</th>
                  {!flow.stitchedClothes && <th className="py-3 px-3">Dyed / Undyed</th>}
                  <th className="py-3 px-3">Priority</th>
                  <th className="py-3 px-3">Delivery</th>
                  <th className="py-3 px-3 text-right">Sent (MTR / PCS)</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {!loading && challans.length === 0 && (
                  <EmptyRow colSpan={12} text={view === 'pending' ? 'No challans waiting to be received' : 'No challans found'} />
                )}
                {challans.map((ch) => {
                  const items: any[] = ch.workItemsInbound || [];
                  const awaiting = items.filter((i) => i.status === 'AWAITING_RECEIPT');
                  const open = expanded === ch.id;
                  return (
                    <React.Fragment key={ch.id}>
                      <tr className="hover:bg-neutral-50/60">
                        <td className="py-3 pl-4 pr-2">
                          <button
                            onClick={() => setExpanded(open ? null : ch.id)}
                            className="p-1 text-neutral-400 hover:text-neutral-900 rounded"
                            aria-label={open ? 'Hide items' : 'Show items'}
                            aria-expanded={open}
                          >
                            {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </button>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <Link href={`/challans/${ch.id}`} className="font-mono text-xs font-bold text-brand-800 hover:underline">
                            {ch.challanNumber}
                          </Link>
                          {/Released from HOLD/i.test(ch.remarks || '') && (
                            <span className="block mt-1 w-fit px-1.5 py-0.5 rounded text-[10px] font-semibold bg-accent-100 text-neutral-900" title={ch.remarks}>
                              From HOLD release{ch.parentChallan ? ` · Original ${ch.parentChallan.challanNumber}` : ''}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-xs text-neutral-600 whitespace-nowrap">{fmtDate(ch.issuedDate || ch.createdAt)}</td>
                        <td className="py-3 px-3 text-xs text-neutral-700 whitespace-nowrap">{departmentName(ch.fromDepartment)}</td>
                        <td className="py-3 px-3">
                          {ch.program ? (
                            <Link href={`/programs/${ch.program.id}`} className="font-mono text-xs font-semibold text-neutral-900 hover:underline">
                              {sheetRef(ch.program)}
                            </Link>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-3 px-3 text-xs text-neutral-700">{ch.program?.designNumber || ch.program?.wilcomDesignNumber || '—'}</td>
                        {!flow.stitchedClothes && <td className="py-3 px-3"><FabricStatusSummary items={items} /></td>}
                        <td className="py-3 px-3"><PriorityBadge priority={ch.priority} /></td>
                        <td className="py-3 px-3 text-xs whitespace-nowrap"><DeadlineText program={ch.program} /></td>
                        <td className="py-3 px-3 text-right text-xs font-semibold tabular-nums whitespace-nowrap">
                          <MtrPcsTotals lines={ch.items?.length ? ch.items : items.map((i) => ({ quantity: i.expectedQuantity, uom: i.uom }))} />
                        </td>
                        <td className="py-3 px-3">
                          {awaiting.length > 0 ? (
                            <WorkStatusBadge status="AWAITING_RECEIPT" />
                          ) : (
                            <span className="inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold bg-accent-100 text-neutral-900">Received</span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center justify-end gap-2">
                            <DocumentsButton programId={ch.program?.id} challanId={ch.id} />
                            {awaiting.length > 0 && (
                              <button onClick={() => setReceiving(ch)} className={BTN_PRIMARY}>
                                <PackageCheck className="w-3.5 h-3.5" />
                                <span>Receive</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-neutral-50/60">
                          <td colSpan={12} className="px-4 sm:px-6 py-4">
                            <div className="flex flex-col lg:flex-row gap-5">
                              <div className="shrink-0 space-y-2">
                                <ChallanBarcode value={ch.challanNumber} />
                                <p className="text-[11px] text-neutral-500">
                                  {flow.strictReceipt ? 'Department incharge' : 'Issued by'} {ch.issuedBy?.fullName || '—'}
                                  {ch.receivedBy ? ` · Received by ${ch.receivedBy.fullName} on ${fmtDate(ch.receivedDate, true)}` : ''}
                                </p>
                                {ch.parentChallan && (
                                  <p className="text-[11px] text-neutral-500">
                                    Previous challan <span className="font-mono">{ch.parentChallan.challanNumber}</span>
                                  </p>
                                )}
                                {userChallanRemarks(ch.remarks) && <p className="text-[11px] text-neutral-700 max-w-[240px]">Remarks: {userChallanRemarks(ch.remarks)}</p>}
                              </div>
                              <div className="flex-1 overflow-x-auto">
                                <table className="w-full text-left text-xs bg-white border border-neutral-200 rounded-xl overflow-hidden">
                                  <thead className={THEAD}>
                                    <tr>
                                      <th className="py-2.5 px-3">From</th>
                                      <th className="py-2.5 px-3">{flow.stitchedClothes ? 'Garment' : 'Fabric'}</th>
                                      {!flow.stitchedClothes && <th className="py-2.5 px-3">Colour</th>}
                                      {!flow.stitchedClothes && <th className="py-2.5 px-3">Dyed / Undyed</th>}
                                      {!flow.stitchedClothes && <th className="py-2.5 px-3 text-right">{flow.strictReceipt ? 'Dispatched' : 'Sent'} MTR</th>}
                                      <th className="py-2.5 px-3 text-right">{flow.strictReceipt ? 'Dispatched' : 'Sent'} PCS</th>
                                      {!flow.stitchedClothes && <th className="py-2.5 px-3 text-right">Received MTR</th>}
                                      <th className="py-2.5 px-3 text-right">Received PCS</th>
                                      {flow.strictReceipt && <th className="py-2.5 px-3 text-right">Pending Receipt</th>}
                                      <th className="py-2.5 px-3">Status</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-neutral-100">
                                    {items.map((i) => {
                                      const sent = lineQuantitiesByUnit(receiptRows(ch, [i])[0].line);
                                      const got = receivedByUnit(i);
                                      const qty = (q: number | null | undefined, u: string) => (q === null || q === undefined ? '—' : fmtQty(q, u));
                                      return (
                                      <tr key={i.id}>
                                        <td className="py-2.5 px-3 font-mono text-neutral-600">
                                          {i.sourceWorkItem ? <span className="block text-[11px]">{departmentName(i.sourceWorkItem.departmentCode)}{challanRef(i.sourceWorkItem) ? ` · ${challanRef(i.sourceWorkItem)}` : ''}</span> : !i.sourceAllocation && '—'}
                                          {i.sourceAllocation && <span className="block text-[11px] text-neutral-500">{i.sourceAllocation.allocationNumber}</span>}
                                        </td>
                                        {flow.stitchedClothes ? (
                                          <td className="py-2.5 px-3 font-semibold text-neutral-900">
                                            {[i.garmentCategory, i.styleRef].filter(Boolean).join(' · ') || i.fabricName}
                                            {senderNoteOf(ch, i) && <span className="block text-[11px] font-normal text-neutral-500 max-w-[260px]">{senderNoteOf(ch, i)}</span>}
                                          </td>
                                        ) : (
                                          <>
                                            <td className="py-2.5 px-3 font-semibold text-neutral-900">{i.fabricName}<GarmentTag item={i} /></td>
                                            <td className="py-2.5 px-3">
                                              {i.colour || '—'}
                                              {senderNoteOf(ch, i) && <span className="block text-[11px] text-neutral-500 max-w-[260px]">{senderNoteOf(ch, i)}</span>}
                                            </td>
                                            <td className="py-2.5 px-3"><FabricStatusBadge status={i.fabricProcessingStatus} /></td>
                                            <td className="py-2.5 px-3 text-right tabular-nums">{qty(sent.MTR, 'MTR')}</td>
                                          </>
                                        )}
                                        <td className="py-2.5 px-3 text-right tabular-nums">{qty(sent.PCS, 'PCS')}</td>
                                        {!flow.stitchedClothes && <td className="py-2.5 px-3 text-right tabular-nums">{qty(got?.MTR, 'MTR')}</td>}
                                        <td className="py-2.5 px-3 text-right tabular-nums">
                                          {qty(got?.PCS, 'PCS')}
                                          {i.receiptRemarks && <span className="block text-[11px] text-danger-700">{i.receiptRemarks}</span>}
                                        </td>
                                        {flow.strictReceipt && (
                                          <td className="py-2.5 px-3 text-right tabular-nums">{fmtQty(i.status === 'AWAITING_RECEIPT' ? i.expectedQuantity : 0, i.uom)}</td>
                                        )}
                                        <td className="py-2.5 px-3"><WorkStatusBadge status={i.status} next={flow.next} qc={Boolean(flow.qc)} dispatch={flow.dispatchWords} /></td>
                                      </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      </main>

      {receiving && (
        <ReceiveDialog
          flow={flow}
          challan={receiving}
          onClose={() => setReceiving(null)}
          onDone={(message) => {
            setReceiving(null);
            setSuccess(message);
            load();
          }}
        />
      )}
    </div>
  );
}

/** The sender's Average, Unit quantity, Remarks and Roll # for the challan line a work item came from (the line itself is never edited). */
function senderNoteOf(challan: any, item: any): string {
  const line = (challan.items || []).find((l: any) => l.id === item.inboundChallanItemId);
  if (!line) return '';
  const average = averageText(line);
  const unitQuantity = unitQuantityText(line);
  return [
    average !== '—' ? `Average ${average}` : null,
    unitQuantity !== '—' ? `Unit ${unitQuantity}` : null,
    line.width ? `Width ${line.width}` : null,
    line.rollNumber ? `Roll ${line.rollNumber}` : null,
    userChallanRemarks(line.remarks) || null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function ReceiveDialog({ flow, challan, onClose, onDone }: { flow: WorkflowView; challan: any; onClose: () => void; onDone: (message: string) => void }) {
  const lines: any[] = (challan.workItemsInbound || []).filter((i: any) => i.status === 'AWAITING_RECEIPT');
  const rows = receiptRows(challan, lines);
  // Strict receipt: the receiver counts and enters the actual quantity rather than confirming the dispatched one.
  const [values, setValues] = useState<ReceiptValues>(() => initialReceiptValues(rows, Boolean(flow.strictReceipt)));
  const [lineRemarks, setLineRemarks] = useState<Record<string, string>>({});
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body = await fetchJson(`${flow.api}/challans/${challan.id}/receive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          remarks,
          lines: rows.map((r) => {
            const { main, second } = receiptUnits(r.line);
            return {
              workItemId: r.key,
              receivedQuantity: main ? values[r.key]?.[main] ?? '' : '',
              receivedUnitQuantity: second ? values[r.key]?.[second] ?? '' : undefined,
              remarks: lineRemarks[r.key] || '',
            };
          }),
        }),
      });
      onDone(body.message);
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-neutral-900/50 p-3 overflow-y-auto" role="dialog" aria-modal="true">
      <form onSubmit={submit} className="bg-white rounded-2xl shadow-xl border border-neutral-200 w-full max-w-7xl">
        <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-neutral-900">Receive {flow.materialLabel ?? (flow.garments ? 'Garments' : flow.qc || flow.material ? 'Material' : 'Fabric')}</h3>
            <p className="text-xs text-neutral-500 font-mono">
              {challan.challanNumber} · {sheetRef(challan.program)} · from {departmentName(challan.fromDepartment)}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-neutral-500 hover:bg-neutral-100 rounded-lg" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && <Notice kind="error">{error}</Notice>}
          <p className="text-xs text-neutral-600">Check every fabric and colour below. Meters and pieces are received separately and never added together.</p>
          <ReceiptLinesTable
            challan={challan}
            rows={rows}
            values={values}
            onChange={(key, unit, value) => setValues((v) => ({ ...v, [key]: { ...v[key], [unit]: value } }))}
            extraHeader="Receipt Remarks"
            extraCell={(r) => (
              <input
                value={lineRemarks[r.key] || ''}
                onChange={(e) => setLineRemarks((m) => ({ ...m, [r.key]: e.target.value }))}
                maxLength={300}
                className={FIELD}
                aria-label={`Remarks for ${r.fabricName}`}
              />
            )}
          />
          <label className="block">
            <span className="text-xs font-semibold text-neutral-600">Challan remarks</span>
            <input value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={500} className={`${FIELD} mt-1`} />
          </label>
        </div>

        <div className="px-5 py-4 border-t border-neutral-200 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={BTN_QUIET}>
            Cancel
          </button>
          <button type="submit" disabled={saving || rows.length === 0} className={BTN_PRIMARY}>
            {saving ? 'Saving…' : 'Receive Challan'}
          </button>
        </div>
      </form>
    </div>
  );
}
