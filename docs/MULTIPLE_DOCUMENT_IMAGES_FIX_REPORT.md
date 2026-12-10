# Multiple Document Images: Fix Report

Scope: images attached to Production Sheets and Challans (table `DocumentImage`, private S3 storage).

## 1. Root cause

**Display:** no display limit was found. The list endpoint (`GET /api/documents/[kind]/[id]/images`) returns every
stored image for the document, with no `take` or `slice`. The panel (`DocumentImagesPanel`) renders every returned
image. No code selects only the first or last image.

**Limit that blocked multiple images:** the upload cap was 10 images per document (`MAX_IMAGES_PER_DOCUMENT = 10`).
Once a document reached 10 images, further uploads were refused, so a document could never show more than 10.

**Database findings (read-only queries, no data changed):**

- Each production-sheet image row has `documentId` equal to its sheet's ID (`programId` also equals it). No image
  was linked to the wrong sheet.
- Two sheets were created since 9 December: `SERIAL 1` (TOP and BOTTOM enabled, 2 READY images) and serial `493`
  (TOP and DUPATTA enabled, 1 READY image). Each sheet holds every style in one record, so "TOP" and "DUPATTA" are not
  separate records.
- Four `PENDING` rows from 9 December (`Screenshot 2026-12-09 152236.png` x4) and one pending `138841.jpg` remain
  from the earlier upload method. They never became READY, so they are not shown. They were not deleted.
- Challan image rows are linked to their challan IDs.

**Storage findings:** S3 object keys are `document-images/<TYPE>/<documentId>/<uuid>.<ext>`, one unique UUID per image.
Keys cannot collide, and images are never grouped by design number or serial number.

**Race found during the audit (fixed):** `countImages` and the insert were separate steps, so two uploads at the same
time could both pass a count of 49.

## 2. Changes

| File | Change |
| --- | --- |
| `frontend/src/lib/document-images/rules.mjs` | `MAX_IMAGES_PER_DOCUMENT` 10 -> 50. `MAX_IMAGES_PER_REQUEST` stays 10. New `remainingImageCapacity()`. |
| `frontend/src/lib/document-images/server.ts` | `storeImageThroughServer` takes a per-document advisory lock inside its transaction, recounts, and refuses with `ImageLimitError` at 50. New `ImageLimitError` class. |
| `frontend/src/app/api/documents/[kind]/[id]/images/upload/route.ts` | Returns 400 with the limit message on `ImageLimitError`. `remaining` uses `remainingImageCapacity`. |
| `frontend/src/components/documents/DocumentImagesPanel.tsx` | Shows "N more can be added" or "limit reached". Ignores out-of-date responses when the document changes (race fix from an earlier step). |
| `frontend/src/lib/document-images/rules.test.mjs` | Tests for 10 per request, 50 across requests, rejecting the 51st, remaining capacity, and the message for a batch that would overflow. |

The panel and the server already apply the same limits to Production Sheets and Challans, because both use the same
`DocumentImagesPanel`, `validateBatch` and upload route.

## 3. Test results

| Check | Result |
| --- | --- |
| `node --test rules.test.mjs` | PASS: 9 tests, 0 failures |
| `node --test program-photo-urls.test.mjs` | PASS: 4 tests, 0 failures |
| TypeScript (`tsc --noEmit`) | PASS: exit 0 |
| Production build (`next build`) | PASS: exit 0 |
| Lint | NOT RUN: the project has no ESLint configuration; `next lint` stops at an interactive setup prompt |
| 10 images in one request | PASS (rule test) |
| 50 images across several requests | PASS (rule test). Database behaviour NOT TESTED |
| 51st image rejected | PASS (rule test). Server-side rejection NOT TESTED against a database |
| Concurrent uploads cannot exceed 50 | NOT TESTED. The advisory lock is in place but has not been exercised against Postgres. It needs a test database, which was not used so production data is untouched |
| Existing images stay intact after more uploads | NOT TESTED. Only the insert path changed; no test run |
| Every image shown when a sheet/challan opens (1, 5, 10, 20+) | NOT TESTED in a browser |
| Thumbnails, preview, view, download, print per image | NOT TESTED in a browser |
| Department and Admin permissions | NOT TESTED (no change to permission rules) |
| End-to-end scenarios A to H | NOT TESTED |

## 4. Existing records requiring attention

- Four PENDING `Screenshot 2026-12-09 152236.png` rows and one PENDING `138841.jpg` row (9 December, earlier upload
  method). They are not shown in any panel. Their S3 objects, if they exist, are unreferenced. Removal needs approval.
- Sheet `SERIAL 1` and sheet `493` each hold images that are correctly linked. The TOP image the user reported missing
  is not identifiable from the database alone, because a sheet does not record which image belongs to which style.

## 5. Not done in this change

- No commit, push or deploy.
- No production data was modified.
- No destructive migration.
- The browser and database test scenarios above still need to be run.
