'use client';

/**
 * MTR | PCS beside a quantity. The selected unit is the unit the quantity is stored in. When `onPick` is given and the
 * switch is not locked, the other unit can be chosen (the caller confirms and saves it); otherwise it only shows the
 * unit, and `lockedReason` says why it cannot change.
 */
export const UNIT_OPTIONS = ['MTR', 'PCS'] as const;

export function UnitSwitch({
  value,
  onPick,
  locked = false,
  lockedReason,
  label = 'Unit',
}: {
  value: string | null | undefined;
  onPick?: (unit: string) => void;
  locked?: boolean;
  lockedReason?: string;
  label?: string;
}) {
  const current = String(value || '').toUpperCase();
  const canPick = Boolean(onPick) && !locked;
  return (
    <div role="radiogroup" aria-label={label} title={!canPick ? lockedReason : undefined} className="inline-flex shrink-0 rounded-lg bg-neutral-100 p-0.5 ring-1 ring-neutral-200">
      {UNIT_OPTIONS.map((u) => {
        const selected = current === u;
        return (
          <button
            key={u}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={!selected && !canPick}
            onClick={() => !selected && canPick && onPick?.(u)}
            className={`min-w-[2.75rem] px-2 py-1.5 rounded-md text-xs font-semibold tabular-nums transition ${
              selected ? 'bg-white text-brand-800 shadow-xs ring-1 ring-brand-300 cursor-default' : canPick ? 'text-neutral-600 hover:text-neutral-900 cursor-pointer' : 'text-neutral-400 cursor-not-allowed'
            }`}
          >
            {u}
          </button>
        );
      })}
    </div>
  );
}
