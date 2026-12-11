import React from 'react';

// Actions column used by the received-work tables. The primary action (Start / Continue / Inspect) sits on top,
// Delete sits below it on its own line with clear spacing, so the two never touch and a click on one cannot
// land on the other. The stack is vertical at every width; the table's own overflow-x-auto still scrolls it.

/** Primary action: solid blue button, same height and radius as the other row buttons. */
export const ROW_PRIMARY_CLASS =
  'inline-flex w-full items-center justify-center gap-1.5 min-h-[32px] px-3 py-1.5 rounded-md bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold whitespace-nowrap shadow-xs transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2';

/** Delete: outlined red button, visibly different from the blue primary action. */
export const ROW_DELETE_CLASS =
  'inline-flex w-full items-center justify-center gap-1.5 min-h-[32px] px-3 py-1.5 rounded-md border border-danger-300 bg-white text-danger-700 text-xs font-semibold whitespace-nowrap hover:bg-danger-50 hover:border-danger-500 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger-500 focus-visible:ring-offset-2';

/** Vertical stack for one row's actions: primary on top, Delete below. */
export function RowActionStack({ children }: { children: React.ReactNode }) {
  return <div className="flex min-w-[8.5rem] flex-col items-stretch gap-2">{children}</div>;
}
