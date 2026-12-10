# Document Detail Page Layout Fix: Report

## Root cause

The Challan detail page header (`frontend/src/app/challans/[id]/page.tsx`) had a fixed height of 56px (`h-14`). Its action toolbar (Edit, History, Download Barcode, Print Sticker, and the Sheet / Challan / Wilcom groups) is wider than that row on most screens, so it wraps onto a second row. The second row spilled below the header's box. Because the header is sticky, the document scrolled under that spill, so the lower buttons were drawn over or cut by the document card.

This is a height problem, not a clipping of the page itself: the page scrolls normally, but the toolbar overflowed its own fixed box.

## Change

- The header row now uses `py-2 min-h-[3.5rem] flex flex-wrap gap-x-3 gap-y-2` in place of `h-14 flex items-center gap-3`.
- The header grows to fit its wrapped toolbar. No action was removed or changed, and no arbitrary margins or heights were added to the document.

## Files changed

- `frontend/src/app/challans/[id]/page.tsx` (one class string).
- `docs/DOCUMENT_DETAIL_PAGE_LAYOUT_FIX_REPORT.md` (this report).

## Audit of other detail pages

- Production Sheet detail (`frontend/src/app/programs/[id]/page.tsx`): header uses automatic height (`py-4`, flex-col on small screens). No fixed height, so no change needed.
- Other pages that render `DocumentActionButtons` (Floor Board, Production History, Programming, shared challan list): no fixed-height header found, so no change needed.
- The Challan detail page has a nested `<main>` inside the app shell's `<main>`. It is invalid HTML, but it does not clip content. It was left as is.

## Verification

| Check | Result | Evidence |
|---|---|---|
| Type check (`tsc --noEmit`) | PASS | exit 0 |
| Production build | PASS | exit 0 |
| Header overflow test, widths 320 to 1920 (Chromium, same toolbar classes and button count) | PASS | Before: header 56px, toolbar overflowed by 60px at 320px, 42px at 360px, 23px at 375 to 430px, 5px at 600 to 820px, 0px at 1024px and wider. After: 0px overflow at every width, no horizontal page scroll |
| Full Challan page in Chromium with real data, all widths and heights | NOT TESTED | Needs a signed-in staging account and data |
| Last Challan row and bottom content reachable | NOT TESTED | Same reason |
| Every toolbar action clickable after the change | NOT TESTED | Same reason |
| Other document pages, desktop and mobile | NOT TESTED | Same reason |

## Known limitations

- On phones (about 320 to 430px) the sticky header now takes about 150 to 185px of height, which is a noticeable share of the screen. Making the header non-sticky on small screens would reclaim it, but that changes navigation behaviour, so it was not done.
- The test used a simplified copy of the toolbar. The real toolbar has larger labels, so on some widths it may wrap onto three rows. The fix handles any number of rows.
