'use client';

import React, { useState } from 'react';
import { fetchJson, fmtQty, FIELD } from '@/components/workflow/WorkflowUi';
import { UnitSwitch } from '@/components/common/UnitSwitch';
import { receivedBasis } from '@/lib/work-items.mjs';
import { correctedFromUnit, unitCorrectionAllowedFor, unitCorrectionCheck } from '@/lib/unit-correction.mjs';
import type { WorkflowView } from '@/lib/workflow-views';

/**
 * The unit of one received line, shown as MTR | PCS beside every quantity entered on it. Every quantity on the line is
 * in this one unit. While nothing is recorded on the line its unit can be corrected (confirmed, saved on the server,
 * audited, never converted); afterwards the switch only shows the unit.
 */
export function useLineUnit(flow: WorkflowView, item: any, onSaved: (item: any, message: string) => void) {
  const [pending, setPending] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rule = unitCorrectionAllowedFor(flow.code) ? unitCorrectionCheck(item) : { ok: false as const, error: `${flow.label} lines keep the unit they were received in.` };
  const locked = !rule.ok;
  const lockedReason = rule.ok ? undefined : rule.error;
  const unit = String(item?.uom || '').toUpperCase();

  const save = async () => {
    if (!pending) return;
    setSaving(true);
    setError(null);
    try {
      const body = await fetchJson(`${flow.api}/items/${item.id}/unit`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uom: pending, reason }),
      });
      setPending(null);
      setReason('');
      onSaved(body.data, body.message || `${item.itemNumber} is in ${pending}.`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    setPending(null);
    setReason('');
    setError(null);
  };

  const received = receivedBasis(item);
  return {
    unit,
    /** Whole pieces for PCS; decimals for MTR. */
    step: unit === 'PCS' ? 1 : ('any' as const),
    correctedFrom: correctedFromUnit(item),
    /** The editable switch, for the quantity that starts the work (taken in, processed, inspected). */
    picker: <UnitSwitch value={unit} onPick={setPending} locked={locked} lockedReason={lockedReason} />,
    /** The same unit, shown only (quantities that follow from the first). */
    display: <UnitSwitch value={unit} locked lockedReason={locked ? lockedReason : 'Change the unit beside the first quantity.'} />,
    confirm: pending ? (
      <div className="rounded-xl border border-brand-200 bg-brand-50 p-4 space-y-3">
        <p className="text-sm font-semibold text-neutral-900">
          Change this line from {unit} to {pending}?
        </p>
        <p className="text-xs text-neutral-700">
          {fmtQty(received, unit)} becomes {fmtQty(received, pending)}. The number is not converted.
        </p>
        {error && <p className="text-xs font-semibold text-danger-700">{error}</p>}
        <label className="block">
          <span className="text-xs font-semibold text-neutral-600">Reason</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={`${FIELD} mt-1`} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={save} disabled={saving} className="px-4 py-2 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-60">
            Change to {pending}
          </button>
          <button type="button" onClick={cancel} disabled={saving} className="px-4 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-semibold text-neutral-700 hover:bg-neutral-50">
            Cancel
          </button>
        </div>
      </div>
    ) : null,
  };
}
