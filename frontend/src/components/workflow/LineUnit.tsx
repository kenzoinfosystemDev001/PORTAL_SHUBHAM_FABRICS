'use client';

import React, { useState } from 'react';
import { fetchJson } from '@/components/workflow/WorkflowUi';
import { UnitSwitch } from '@/components/common/UnitSwitch';
import { correctedFromUnit, unitCorrectionAllowedFor, unitCorrectionCheck } from '@/lib/unit-correction.mjs';
import type { WorkflowView } from '@/lib/workflow-views';

/**
 * The unit of one received line, shown as MTR | PCS beside every quantity entered on it. Every quantity on the line is
 * in this one unit. While nothing is recorded on the line its unit can be corrected (confirmed, saved on the server,
 * audited, never converted); afterwards the switch only shows the unit.
 */
export function useLineUnit(flow: WorkflowView, item: any, onSaved: (item: any, message: string) => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rule = unitCorrectionAllowedFor(flow.code) ? unitCorrectionCheck(item) : { ok: false as const, error: `${flow.label} lines keep the unit they were received in.` };
  const locked = !rule.ok;
  const lockedReason = rule.ok ? undefined : rule.error;
  const unit = String(item?.uom || '').toUpperCase();

  // Picking a unit saves it at once; the server keeps the number as it is and records the change.
  const save = async (next: string) => {
    if (saving || next === unit) return;
    setSaving(true);
    setError(null);
    try {
      const body = await fetchJson(`${flow.api}/items/${item.id}/unit`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uom: next }),
      });
      onSaved(body.data, body.message || `${item.itemNumber} is in ${next}.`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return {
    unit,
    /** Whole pieces for PCS; decimals for MTR. */
    step: unit === 'PCS' ? 1 : ('any' as const),
    correctedFrom: correctedFromUnit(item),
    /** The editable switch, for the quantity that starts the work (taken in, processed, inspected). */
    picker: <UnitSwitch value={unit} onPick={save} locked={locked || saving} lockedReason={saving ? 'Saving…' : lockedReason} />,
    /** The same unit, shown only (quantities that follow from the first). */
    display: <UnitSwitch value={unit} locked lockedReason={locked ? lockedReason : 'Change the unit beside the first quantity.'} />,
    confirm: error ? <p className="text-xs font-semibold text-danger-700">{error}</p> : null,
  };
}
