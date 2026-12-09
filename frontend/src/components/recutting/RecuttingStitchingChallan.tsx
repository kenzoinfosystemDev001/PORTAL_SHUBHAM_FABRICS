'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Plus, Send, Trash2 } from 'lucide-react';
import { ChallanNumberField, newSubmissionKey } from '@/components/challan/ChallanNumberField';
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  DocumentsButton,
  EmptyRow,
  FIELD,
  FabricStatusBadge,
  Notice,
  PageHeader,
  Panel,
  THEAD,
  fetchJson,
  fmtDate,
  fmtQty,
} from '@/components/workflow/WorkflowUi';
import { CategoryBadge } from '@/components/recutting/RecuttingUi';
import { AverageField, QuantityUnitField, averageError, quantityPairError, type QtyUnit } from '@/components/challan/AverageField';
import { CATEGORY_LABEL, GARMENT_CATEGORIES, categoryName, readyForStitching } from '@/lib/recutting.mjs';
import { distinct, incomingChallanOptions, sheetDesignLabel } from '@/lib/challan-sheets.mjs';
import { ProductionSheetQuickView } from '@/components/challan/ProductionSheetQuickView';
import { IncomingChallanPicker, SheetBreakdown } from '@/components/challan/IncomingChallanPicker';
import { releaseStaged, uploadDocumentImages, type StagedImage } from '@/lib/document-images/client';
import { DocumentImagePicker } from '@/components/documents/DocumentImagePicker';
import { DocumentImagesPanel } from '@/components/documents/DocumentImagesPanel';

/** An allocation as a line of its incoming challan (for the incoming challan picker). */
const asLine = (a: any) => ({
  ...a,
  inboundChallanId: a.workItem?.inboundChallanId,
  inboundChallan: a.workItem?.inboundChallan,
  programId: a.workItem?.programId,
  program: a.workItem?.program,
  fabricName: a.workItem?.fabricName,
  colour: a.workItem?.colour,
  uom: a.cutUom,
});

interface Row {
  key: string;
  allocationId: string;
  quantity: string;
  /** Unit of the Size: the allocation's cut unit unless the other one is chosen (then the line sends all still to send). */
  sizeUnit: QtyUnit;
  /** Optional Average of the entry, with its own MTR / PCS (never pre-selected). */
  average: string;
  averageUnit: QtyUnit;
  /** Required Unit quantity of the entry, with its own MTR / PCS. */
  unitQuantity: string;
  unitQuantityUom: QtyUnit;
  remarks: string;
  /** This line's fabric width; starts as the incoming line's width and may be changed. */
  width: string;
}

const newRow = (): Row => ({ key: Math.random().toString(36).slice(2), allocationId: '', quantity: '', sizeUnit: '', average: '', averageUnit: '', unitQuantity: '', unitQuantityUom: '', remarks: '', width: '' });

/** Fabric width of the incoming challan line an allocation's work line came from ('' when none). */
const sourceWidthOf = (a: any): string =>
  (a?.workItem?.inboundChallan?.items || []).find((l: any) => l.id === a?.workItem?.inboundChallanItemId)?.width || '';

function StitchingChallanContent() {
  const params = useSearchParams();
  const [allocations, setAllocations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // A link may open this page for one incoming challan (?challanId=) or one sheet (?programId=, a filter).
  const sheetFilter = params.get('programId') || '';
  const [sourceIds, setSourceIds] = useState<string[]>(() => (params.get('challanId') ? [params.get('challanId') as string] : []));
  const [category, setCategory] = useState((params.get('category') || '').toUpperCase());
  const [challanNumber, setChallanNumber] = useState('');
  const [numberError, setNumberError] = useState<string | null>(null);
  const [challanDate, setChallanDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');
  const [rows, setRows] = useState<Row[]>([newRow()]);
  const [submissionKey, setSubmissionKey] = useState(newSubmissionKey);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<any | null>(null);
  // Photos chosen on this form. They are uploaded only after the challan record exists.
  const [challanImages, setChallanImages] = useState<StagedImage[]>([]);
  const [challanImageNotice, setChallanImageNotice] = useState<string | null>(null);
  const [incharge, setIncharge] = useState('');

  useEffect(() => {
    try {
      const u = JSON.parse(localStorage.getItem('subham_mes_user') || 'null');
      setIncharge(u?.fullName || u?.username || '');
    } catch {}
  }, []);

  const load = async () => {
    setLoading(true);
    try {
      // Every open allocation: the ones with cut quantity to issue fill the form; the rest say why nothing is ready.
      const body = await fetchJson('/api/recutting/allocations?open=1');
      setAllocations(body.data || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  // Step 1: incoming challans whose lines have cut quantity not yet issued. Nothing is selected for the user.
  const lines = useMemo(
    () => allocations.map(asLine).filter((a) => readyForStitching(a) > 0 && (!sheetFilter || a.programId === sheetFilter)),
    [allocations, sheetFilter],
  );
  const options = useMemo(() => incomingChallanOptions(lines, readyForStitching), [lines]);
  useEffect(() => {
    if (loading) return;
    setSourceIds((ids) => {
      const next = ids.filter((id) => options.some((o) => o.id === id));
      return next.length === ids.length ? ids : next;
    });
  }, [options, loading]);
  const selectedOptions = options.filter((o) => sourceIds.includes(o.id));
  const hasSource = sourceIds.length > 0;
  // Step 2: only allocations of the selected incoming challans' lines (of any Production Sheet on them).
  const choices = lines.filter((a) => sourceIds.includes(a.inboundChallanId) && (!category || a.category === category));
  const byId = (id: string) => lines.find((a) => a.id === id);
  const chooseSources = (ids: string[]) => {
    setSourceIds(ids);
    setRows([newRow()]);
  };

  const updateRow = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const choose = (key: string, allocationId: string) => {
    const a = byId(allocationId);
    updateRow(key, { allocationId, quantity: a ? String(readyForStitching(a)) : '', sizeUnit: a?.cutUom === 'MTR' || a?.cutUom === 'PCS' ? a.cutUom : '', width: sourceWidthOf(a) });
  };

  const filled = rows.filter((r) => r.allocationId);
  const totals = filled.reduce<Record<string, number>>((acc, r) => {
    const a = byId(r.allocationId);
    const unit = r.sizeUnit || a?.cutUom;
    if (a && unit) acc[unit] = (acc[unit] || 0) + (Number(r.quantity) || 0);
    return acc;
  }, {});
  const allocationRefs = filled.map((r) => byId(r.allocationId)?.allocationNumber).filter(Boolean);
  const chosenSheets = distinct(selectedOptions.flatMap((o) => o.sheets.map((s: any) => sheetDesignLabel(s))));
  const breakdownRows = filled
    .map((r) => ({ r, a: byId(r.allocationId) }))
    .filter((x) => x.a)
    .map(({ r, a }) => ({
      key: r.key,
      program: a.program,
      fabric: `${a.fabricName} (${categoryName(a)}${a.styleRef ? ` ${a.styleRef}` : ''})`,
      colour: a.colour,
      quantity: Number(r.quantity) || 0,
      uom: a.cutUom,
      source: a.inboundChallan?.challanNumber || null,
    }));

  /**
   * Uploads staged photos once the challan record exists. Photos that fail stay staged; the challan itself is already saved.
   */
  const attachChallanImages = async (challanId: string) => {
    const files = challanImages;
    setChallanImageNotice(null);
    try {
      const outcome = await uploadDocumentImages({ kind: 'challan', id: challanId, files: files.map((s) => s.file) });
      const failed = new Set(outcome.failures.map((f) => f.index));
      releaseStaged(files.filter((_, i) => !failed.has(i)));
      setChallanImages(files.filter((_, i) => failed.has(i)));
      if (outcome.failures.length > 0) {
        setChallanImageNotice(
          `The challan was issued, but ${outcome.failures.length} image${outcome.failures.length === 1 ? '' : 's'} could not be saved (${outcome.failures
            .map((f) => f.fileName)
            .join(', ')}). Add them again from the Challan Images section below.`,
        );
      }
    } catch (err: any) {
      setChallanImageNotice(`The challan was issued, but the images could not be uploaded: ${err?.message || 'try again'}. Add them again from the Challan Images section below.`);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNumberError(null);
    if (!hasSource) return setError('Select the incoming challan this challan is issued from.');
    if (!challanNumber.trim()) return setNumberError('Challan Number is required.');
    if (filled.length === 0) return setError('Add at least one item.');
    const entryError = (r: Row) => averageError(r.average, r.averageUnit) || quantityPairError(r.unitQuantity, r.unitQuantityUom, 'Unit quantity', true);
    const bad = filled.findIndex((r) => entryError(r));
    if (bad >= 0) return setError(`Item ${bad + 1}: ${entryError(filled[bad])}.`);
    setSubmitting(true);
    try {
      const body = await fetchJson('/api/recutting/stitching-challans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: submissionKey,
          challanNumber: challanNumber.trim(),
          issuedDate: challanDate,
          remarks,
          sourceChallanIds: sourceIds,
          lines: filled.map((r) => ({
            allocationId: r.allocationId,
            quantity: r.quantity,
            uom: r.sizeUnit || undefined,
            ...(r.average.trim() !== '' ? { average: r.average, averageUnit: r.averageUnit } : {}),
            unitQuantity: r.unitQuantity,
            unitQuantityUom: r.unitQuantityUom,
            remarks: r.remarks,
            width: r.width,
          })),
        }),
      });
      if (challanImages.length > 0 && body.data?.id) {
        await attachChallanImages(body.data.id);
      }
      setIssued(body.data);
      setChallanNumber('');
      setRows([newRow()]);
      setRemarks('');
      setSubmissionKey(newSubmissionKey());
      load();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      if (err.body?.field === 'challanNumber') setNumberError(err.message);
      else setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas pb-16">
      <PageHeader title="Generate Stitching Challan" loading={loading} onRefresh={load}>
        <Link href="/recutting/my-work/issued-challans" className={BTN_SECONDARY}>
          Issued Challans
        </Link>
      </PageHeader>

      <main className="p-4 sm:p-8 max-w-7xl mx-auto space-y-6">
        <ProductionSheetQuickView
          sheets={(selectedOptions.length ? selectedOptions : options).flatMap((o) => o.sheets)}
          title={selectedOptions.length ? "Production Sheet" : "Production Sheets with work to issue"}
          emptyText="No Production Sheet has anything to issue yet."
        />
        {issued && (
          <Notice kind="success" onClose={() => setIssued(null)}>
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Challan <span className="font-mono font-semibold">{issued.challanNumber}</span> issued to Stitching.
              </span>
              <DocumentsButton programId={issued.programId} challanId={issued.id} />
            </div>
          </Notice>
        )}
        {issued && challanImageNotice && <Notice kind="error" onClose={() => setChallanImageNotice(null)}>{challanImageNotice}</Notice>}
        {issued?.id && <DocumentImagesPanel kind="challan" id={issued.id} />}
        {error && <Notice kind="error" onClose={() => setError(null)}>{error}</Notice>}
        {!loading && !error && !allocations.some((a) => readyForStitching(a) > 0) && (
          allocations.length > 0 ? (
            <Notice kind="error">
              Nothing is ready for Stitching: {allocations.length} open allocation{allocations.length === 1 ? ' has' : 's have'} no cut quantity waiting to be issued. Record the cut quantity first.{' '}
              <Link href="/recutting/my-work/allocation-history?open=1" className="font-semibold underline">Open allocations</Link>
            </Notice>
          ) : (
            <Notice kind="success">
              Everything cut so far has been issued to Stitching; nothing is waiting.{' '}
              <Link href="/recutting/my-work/issued-challans" className="font-semibold underline">View Issued Challans</Link>
              {' · '}
              <Link href="/recutting/my-work/allocation" className="font-semibold underline">Allocate more fabric</Link>
            </Notice>
          )
        )}

        <IncomingChallanPicker options={options} selected={sourceIds} onChange={chooseSources} loading={loading} availableLabel="Cut, not issued" />

        <form onSubmit={submit} className="space-y-6">
          <Panel title="2. Challan">
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <ChallanNumberField value={challanNumber} onChange={setChallanNumber} error={numberError} />
              <label className="block">
                <span className="text-xs font-semibold text-neutral-600">Challan date</span>
                <input type="date" value={challanDate} onChange={(e) => setChallanDate(e.target.value)} required className={`${FIELD} mt-1`} />
              </label>
              <ReadOnly label="Incoming challans" value={selectedOptions.map((o) => o.challan?.challanNumber).filter(Boolean).join(', ') || '—'} />
              <label className="block">
                <span className="text-xs font-semibold text-neutral-600">Garment category</span>
                <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${FIELD} mt-1`}>
                  <option value="">All categories</option>
                  {GARMENT_CATEGORIES.map((c) => <option key={c} value={c}>{(CATEGORY_LABEL as Record<string, string>)[c]} only</option>)}
                </select>
              </label>
              <ReadOnly label="Source" value="Recutting" />
              <ReadOnly label="Destination" value="Stitching" />
              <ReadOnly label="Production Sheets" value={chosenSheets.join(', ') || '—'} />
              <ReadOnly label="Allocation refs" value={allocationRefs.join(', ') || '—'} />
              <ReadOnly label="Issued by" value={incharge || '—'} />
              <label className="block">
                <span className="text-xs font-semibold text-neutral-600">Remarks</span>
                <input value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={500} className={`${FIELD} mt-1`} />
              </label>
            </div>
          </Panel>

          <Panel
            title="3. Category / Style / Color / Fabric / Measurement"
            count={filled.length}
            actions={
              <button type="button" onClick={() => setRows((rs) => [...rs, newRow()])} disabled={!hasSource || rows.length >= choices.length} className={BTN_SECONDARY}>
                <Plus className="w-3.5 h-3.5" />
                <span>Add item</span>
              </button>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className={THEAD}>
                  <tr>
                    <th className="py-3 px-4 min-w-[240px]">Allocation</th>
                    <th className="py-3 px-3">Production Sheet</th>
                    <th className="py-3 px-3">Category</th>
                    <th className="py-3 px-3">Style</th>
                    <th className="py-3 px-3">Colour</th>
                    <th className="py-3 px-3">Fabric</th>
                    <th className="py-3 px-3">Dyed / Undyed</th>
                    <th className="py-3 px-3 text-right">Ready</th>
                    <th className="py-3 px-3 min-w-[220px]">Size</th>
                    <th className="py-3 px-3 min-w-[200px]">Average</th>
                    <th className="py-3 px-3 min-w-[200px]">Unit</th>
                    <th className="py-3 px-3 min-w-[120px]">Width</th>
                    <th className="py-3 px-3 min-w-[140px]">Remarks</th>
                    <th className="py-3 px-3"><span className="sr-only">Remove</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {!hasSource && <EmptyRow colSpan={15} text="Select an incoming challan above to add its cut allocations" />}
                  {hasSource &&
                    rows.map((r) => {
                      const a = byId(r.allocationId);
                      const taken = new Set(rows.filter((x) => x.key !== r.key).map((x) => x.allocationId));
                      const otherUnit = Boolean(a && r.sizeUnit && r.sizeUnit !== a.cutUom);
                      const over = a && !otherUnit && Number(r.quantity) > readyForStitching(a);
                      return (
                        <tr key={r.key}>
                          <td className="py-2.5 px-4">
                            <select value={r.allocationId} onChange={(e) => choose(r.key, e.target.value)} className={FIELD} aria-label="Allocation">
                              <option value="">Choose a cut allocation</option>
                              {choices.filter((x) => !taken.has(x.id)).map((x) => (
                                <option key={x.id} value={x.id}>
                                  {sheetDesignLabel(x.program)} · {x.allocationNumber} · {categoryName(x)}{x.styleRef ? ` · ${x.styleRef}` : ''} · {x.workItem?.colour || '—'} · {fmtQty(readyForStitching(x), x.cutUom)}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-xs">{a ? sheetDesignLabel(a.program) : '—'}</td>
                          <td className="py-2.5 px-3">{a ? <CategoryBadge category={a.category} otherName={a.otherName} /> : '—'}</td>
                          <td className="py-2.5 px-3 text-neutral-800">{a?.styleRef || '—'}</td>
                          <td className="py-2.5 px-3 text-neutral-700">{a?.workItem?.colour || '—'}</td>
                          <td className="py-2.5 px-3 font-semibold text-neutral-900">{a?.workItem?.fabricName || '—'}</td>
                          <td className="py-2.5 px-3">{a ? <FabricStatusBadge status={a.workItem?.fabricProcessingStatus} /> : '—'}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{a ? fmtQty(readyForStitching(a), a.cutUom) : '—'}</td>
                          <td className="py-2.5 px-3">
                            <QuantityUnitField
                              label="Size"
                              value={r.quantity}
                              unit={r.sizeUnit}
                              onValue={(quantity) => updateRow(r.key, { quantity })}
                              onUnit={(sizeUnit) =>
                                // Back in the cut unit the quantity is checked against the cut balance again; start from it.
                                updateRow(r.key, sizeUnit === a?.cutUom ? { sizeUnit, quantity: String(readyForStitching(a)) } : { sizeUnit, quantity: '' })
                              }
                              required={Boolean(a)}
                              disabled={!a}
                              min="0.001"
                              max={a && !otherUnit ? readyForStitching(a) : undefined}
                              inputClassName={`${FIELD} text-right ${over ? 'border-danger-500' : ''}`}
                            />
                            {otherUnit && a && (
                              <span className="block mt-1 text-[11px] text-neutral-600 max-w-[220px]">
                                Cut in {a.cutUom}: this line sends all {fmtQty(readyForStitching(a), a.cutUom)} still to send of {a.allocationNumber}. Enter the {r.sizeUnit} Stitching receives; units are never converted.
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <AverageField average={r.average} averageUnit={r.averageUnit} onChange={(patch) => updateRow(r.key, patch)} disabled={!a} />
                          </td>
                          <td className="py-2.5 px-3">
                            <QuantityUnitField
                              label="Unit quantity"
                              value={r.unitQuantity}
                              unit={r.unitQuantityUom}
                              onValue={(unitQuantity) => updateRow(r.key, { unitQuantity })}
                              onUnit={(unitQuantityUom) => updateRow(r.key, { unitQuantityUom })}
                              required={Boolean(a)}
                              disabled={!a}
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              value={r.width}
                              onChange={(e) => updateRow(r.key, { width: e.target.value })}
                              maxLength={40}
                              placeholder="e.g. 44 Inch"
                              disabled={!a}
                              className={FIELD}
                              aria-label="Fabric width"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <input value={r.remarks} onChange={(e) => updateRow(r.key, { remarks: e.target.value })} maxLength={300} className={FIELD} aria-label="Remarks" />
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : [newRow()]))}
                              className="p-2 text-neutral-400 hover:text-danger-600 hover:bg-danger-50 rounded-lg"
                              aria-label="Remove item"
                              title="Remove item"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-4 border-t border-neutral-200 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-neutral-900">Challan Images (optional)</h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Photos are uploaded after the challan is issued. Only the sending and receiving departments and Admin can view them.
                </p>
              </div>
              <DocumentImagePicker staged={challanImages} onChange={setChallanImages} existingCount={0} disabled={submitting} />
            </div>
            <div className="px-5 py-4 border-t border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-sm text-neutral-600">
                Total to stitch:{' '}
                <span className="font-semibold text-neutral-900 tabular-nums">{Object.entries(totals).map(([u, q]) => fmtQty(q, u)).join(' · ') || '—'}</span>
              </span>
              <button type="submit" disabled={submitting || !hasSource} className={BTN_PRIMARY}>
                <Send className="w-3.5 h-3.5" />
                <span>{submitting ? 'Issuing…' : 'Issue Challan'}</span>
              </button>
            </div>
          </Panel>

          <SheetBreakdown title="4. Review: Production Sheet breakdown" rows={breakdownRows} />
        </form>
      </main>
    </div>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-xs font-semibold text-neutral-600">{label}</span>
      <div className="mt-1 h-9 px-3 flex items-center bg-neutral-50 border border-neutral-200 rounded-lg text-sm text-neutral-700 truncate">{value}</div>
    </div>
  );
}

export function RecuttingStitchingChallan() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-canvas" />}>
      <StitchingChallanContent />
    </Suspense>
  );
}
