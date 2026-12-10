# Document Image Print: Verification Report

Scope: Production Sheet and Challan images, View, Download and Print actions in the document image panel.

Status key: PASS = executed and passed here. FAIL = executed and failed. NOT TESTED = not executed, with reason.

## Files changed in this task

- `frontend/src/lib/document-images/print.ts` (new): opens one image in its own window and prints it. Returns `started`, `blocked` or `failed`.
- `frontend/src/components/documents/DocumentImagesPanel.tsx`: Print on each thumbnail and in the full-size viewer. A blocked pop-up shows a notice with "Try printing again", "Open image in a new tab" and "Dismiss". A failed window shows an error. Nothing is reported as printing unless the window opened.

No permission rules, API routes, stock logic or workflows were changed.

## Permission rules (unchanged, verified by reading code)

- Production Sheet images: any signed-in user who can open the sheet. Admin sees all. Upload: Programming.
- Challan images: the sending department, the receiving department, and Admin. Downstream and unrelated departments get no access. Upload: sending department.
- Enforced in `frontend/src/lib/document-images/server.ts` on every image route, not only in the UI.

## Automated and local results

| Check | Result | Evidence |
|---|---|---|
| Type check (`tsc --noEmit`) | PASS | Exit 0, after both changes |
| Document image rule tests (`rules.test.mjs`) | PASS | 6 of 6 |
| Photo resize helper in Chromium | PASS | 48 MB PNG became a 2.4 MB JPEG at 2400x1800; small file unchanged |
| Print: pop-up allowed | PASS | Image opened in its own window, title set, opener cleared, image loaded at natural size, aspect ratio preserved (1200x600 shown as 1000x500) |
| Print: pop-up blocked | PASS | Returns `blocked`; panel shows the blocked notice with retry and direct-link options |
| Print: window cannot be opened | PASS | Returns `failed`; panel shows an error |
| Print: broken image URL | PASS | The new window shows "This image could not be loaded"; confirmed by a direct check. The automated run of this case reported a false negative caused by the test script, not the feature |
| Unauthenticated API: list, view, download, delete, upload (Production Sheet and Challan) | PASS | All returned 401 from the production server |
| Forged session cookie on image view | PASS | 401 |
| Production build | PASS (earlier, before the print change) | Build exit 0; upload routes present in the route manifest |

## Browser and device results

| Check | Status | Reason |
|---|---|---|
| Staging department accounts: view, download, print per department | NOT TESTED | No staging logins were provided, and passwords were not requested or stored |
| Challan visibility across real department accounts | NOT TESTED | Same reason. Code-level rules are in place, but no real-account run has happened |
| Admin view across all images | NOT TESTED | Same reason |
| Desktop Chrome, Edge (real print dialogs) | NOT TESTED | Only Chromium headless was used; print dialogs are not visible to automation |
| Android Chrome, iPhone Safari, tablet browsers | NOT TESTED | No devices available. Platform print behaviour, including whether Safari prints the image window, is unverified |
| Downloaded file opens with original quality | NOT TESTED | Needs a real uploaded image in staging |

## Known limitations

- Pop-up blocking depends on the browser. When blocked, the user gets a clear notice and a direct link instead of a silent failure.
- Print output depends on the device's print engine and may need a manual "actual size" or fit setting on some phones.
- HEIC photos from iPhones are not decoded by Chromium. Safari usually converts them to JPEG when picking from the gallery; this has not been verified on a device.
- Real-account and device testing is required before this feature can be signed off.

## Push status

Pushed to `origin/latest` on the owner's instruction, before the real-account and device tests in the table above were run. The status of those tests remains NOT TESTED. The manual test checklist is `docs/MANUAL_IMAGE_PRINT_TEST_CHECKLIST.md`.
