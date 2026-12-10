# Manual Test Checklist: Document Images (View, Download, Print)

Purpose: test the parts of the document image feature that automated checks could not cover: real department accounts, Admin access, real browsers and devices, and real print dialogs.

Already passed automatically (do not repeat unless something changes):
- TypeScript check.
- Chromium print window: image loads, aspect ratio kept, title set.
- Pop-up blocked notice with "Try printing again" and "Open image in a new tab".
- Unauthenticated requests to view, download, delete and upload image routes return 401.

## 0. Before you start

### 0.1 Use staging only

- Use the **staging** site and staging database only. Do not test on production.
- Do not create, change or delete production accounts.
- Do not use production documents for uploads.

### 0.2 Accounts you need

Use existing staging test accounts. Record the username only in the results table. Never write passwords into this checklist, the report, screenshots or chat.

| Code | Role needed | Department on account | Used for |
|---|---|---|---|
| A-PROG | Programming user | PROGRAMMING | Creating a Production Sheet with images; sending a Challan from Programming |
| A-STORE | Fabric Store user | STORE (Fabric Store) | Receiving from Programming; sending to Dyeing |
| A-DYE | Dyeing user | DYEING | Receiving from Fabric Store; sending to QC1 |
| A-QC1 | QC1 user | QC1 | Receiving from Dyeing |
| A-EMB | Embroidery user | EMBROIDERY | Unrelated department for negative tests |
| A-WASH | Washing user | WASHING | Unrelated department for negative tests |
| A-ADMIN | Administrator | Any | Admin access tests |

If a department has no staging account, mark its rows NOT TESTED in the results table and note the reason.

### 0.3 Test documents to prepare (staging data only)

- **PS-TEST-1**: a Production Sheet created by A-PROG with three images attached at creation (for example a portrait JPG, a landscape PNG and a larger phone photo of about 5 MB).
- **CH-FS-DY**: a Challan issued by A-STORE to DYEING with one image (issue flow: Fabric Store → Dyeing).
- **CH-DY-QC1**: a Challan issued by A-DYE to QC1 with one image (issue flow: Dyeing → QC1).
- **CH-PROG-FS**: a Challan issued by A-PROG to FABRIC STORE with one image (issue flow: Programming → Fabric Store).

Record the document numbers you actually create in the results table.

### 0.4 Test images to prepare

- `portrait.jpg`: portrait, about 1 MB.
- `landscape.png`: landscape, under 2 MB.
- `big-photo.jpg`: a real phone photo, 4 to 8 MB.
- `not-an-image.pdf` or `fake.jpg` (a text file renamed to .jpg): for negative upload tests.

### 0.5 Where things live in the app

- Production Sheet details: open the sheet from any department's list (Programming, Production History, Floor Board, Inventory, etc.). The **Images** panel is at the bottom of the sheet page.
- Challan details: open the challan from the department's Incoming, Outgoing, History or Received list. The **Images** panel is at the bottom of the challan page.
- Creating a sheet with images: Programming → Create Production Sheet → image picker near the sheet details.
- Issuing a challan with an image: the issue challan page for the department → image picker.

---

## 1. Production Sheet image visibility (all departments)

Rule to check: any signed-in user who can open PS-TEST-1 can see its three images. Admin sees them too.

### 1.1 Setup

1. Log in as **A-PROG**.
2. Create PS-TEST-1 with three images attached (portrait.jpg, landscape.png, big-photo.jpg).
3. Wait for the save to finish. Note any warning banner about images.
4. Refresh the page. The new sheet should show three images in the Images panel.

**PASS:** all three images listed with file names, uploader name and upload date.
**FAIL:** any image missing, a warning that images could not be saved, or the list stays empty after refresh.

### 1.2 Per-department visibility

Repeat for each row. Log in, open PS-TEST-1 from a list in that department, scroll to the Images panel.

| # | Account | Department | Expected: 3 images visible | Result (PASS/FAIL/NOT TESTED) | Notes |
|---|---|---|---|---|---|
| 1 | A-PROG | Programming | Yes | | |
| 2 | A-STORE | Fabric Store | Yes | | |
| 3 | A-DYE | Dyeing | Yes | | |
| 4 | A-QC1 | QC1 | Yes | | |
| 5 | (account) | Embroidery | Yes | | |
| 6 | (account) | Thread Cutting | Yes | | |
| 7 | (account) | QC2 | Yes | | |
| 8 | A-WASH | Washing | Yes | | |
| 9 | (account) | QC3 | Yes | | |
| 10 | (account) | Recutting | Yes | | |
| 11 | (account) | Stitching | Yes | | |
| 12 | (account) | Finishing | Yes | | |
| 13 | (account) | Steam Press | Yes | | |
| 14 | (account) | Final Check | Yes | | |
| 15 | (account) | Inventory | Yes | | |
| 16 | A-ADMIN | Admin | Yes | | |

**PASS (per row):** the Images panel lists all three images, and each thumbnail loads.
**FAIL (per row):** missing images, broken thumbnails, or a permission error when opening the panel.
**NOT TESTED:** no account for that department. Write the reason in Notes.

### 1.3 Do not duplicate

After the tests, confirm no department got its own copy of the images:

- In the Images panel, every department should see the same three file names, same upload time and same uploader.
- Only one set of three images exists for PS-TEST-1.

**PASS:** identical lists everywhere.
**FAIL:** different counts, names or times between departments.

---

## 2. Challan image visibility (sender, receiver and Admin only)

Rule to check: a Challan image is visible to the **issuing (sending) department**, the **immediate receiving department**, and **Admin**. Downstream and unrelated departments must not see it.

> Final rule (confirmed by the owner): a Challan image is visible to the **sending department**, the **immediate receiving department** and **Admin**. Unrelated departments get no access. The expected results below follow this rule.

### 2.1 Challan CH-FS-DY (Fabric Store → Dyeing)

1. Log in as **A-STORE**. Issue a new challan to DYEING with `portrait.jpg` attached.
2. Log out.

Expected:

| # | Account | Department | Expected: image visible | Result | Notes |
|---|---|---|---|---|---|
| 1 | A-STORE | Fabric Store (sender) | Yes (view, download, print) | | |
| 2 | A-DYE | Dyeing (receiver) | Yes (view, download, print) | | |
| 3 | A-PROG | Programming | **No** | | |
| 4 | A-QC1 | QC1 | **No** | | |
| 5 | A-EMB | Embroidery | **No** | | |
| 6 | A-WASH | Washing | **No** | | |
| 7 | A-ADMIN | Admin | Yes | | |

Open CH-FS-DY from each department's list. For "No" rows, the image panel must not show the image, and the challan itself may show or hide per the existing challan rules.

### 2.2 Challan CH-DY-QC1 (Dyeing → QC1)

1. Log in as **A-DYE**. Issue a new challan to QC1 with `landscape.png` attached.
2. Log out.

| # | Account | Department | Expected | Result | Notes |
|---|---|---|---|---|---|
| 1 | A-DYE | Dyeing (sender) | Yes | | |
| 2 | A-QC1 | QC1 (receiver) | Yes | | |
| 3 | A-STORE | Fabric Store | **No** | | |
| 4 | A-PROG | Programming | **No** | | |
| 5 | A-EMB | Embroidery | **No** | | |
| 6 | A-ADMIN | Admin | Yes | | |

### 2.3 Check that a new challan does not inherit old permissions

Purpose: confirm that CH-DY-QC1 (issued later, to QC1) gives Fabric Store no access, even though Fabric Store was the sender of the earlier CH-FS-DY.

1. Log in as **A-STORE**. Open CH-DY-QC1 directly (from a link or the URL). Its image must not appear.
2. Log in as **A-STORE** and open CH-FS-DY. Its image must appear (Fabric Store is the sender).
3. Log in as **A-DYE**. Open CH-DY-QC1 (Dyeing is the sender): its image appears. Open CH-FS-DY (Dyeing is the receiver): its image appears.

**PASS:** each challan's image follows only its own sender, receiver and Admin.
**FAIL:** Fabric Store sees CH-DY-QC1's image, or any department sees an image of a challan it is neither sender, receiver nor Admin for.
Record the actual results in the Notes column of section 8.

---

## 3. Negative permission tests (direct access)

These tests check that the server refuses access, not only that the page hides it.

### 3.1 Direct image URL in the browser

For a challan image the unauthorized user must not see:

1. Log in as the **unauthorized** account (for example A-EMB for CH-FS-DY).
2. Open the image's view address in a new tab. The address looks like: `<staging site>/api/document-images/<image id>`. Get the image id from an authorized user's Images panel: right-click the thumbnail → "Copy image address", then read the id from the URL.
3. Expected: the page shows an error, or the browser shows "403" / "Image not found". **No image is displayed.**

**PASS:** no image shown.
**FAIL:** the image opens.

Repeat for the download address (add `?download=1`).

### 3.2 Browser console request (no page UI)

1. Log in as the unauthorized account (A-EMB).
2. Open the browser developer tools (F12), go to the Console tab, and paste:
   ```js
   fetch('/api/document-images/<image id>').then(r => console.log(r.status))
   ```
   Replace `<image id>` with the id from 3.1.
3. Expected: status **403** (or 404). Not 200 or 302.

**PASS:** 403 or 404.
**FAIL:** 200 or 302.

Repeat with `/api/documents/challan/<challan id>/images` (expected 403) and for a Production Sheet image as a logged-out browser (expected 401).

### 3.3 Logged-out access

1. Log out completely.
2. Open an image address from any test document.
3. Expected: redirected to login, or 401. No image shown.

### 3.4 Upload by an unauthorized department

1. Log in as **A-EMB** (not the sender of any challan).
2. Open CH-FS-DY's Images panel. The upload control should be absent or refused.
3. In the console, try an upload with a fetch call to `/api/documents/challan/<challan id>/images/upload` (using a file input or FormData).

**PASS:** refused with 403 and no image saved.
**FAIL:** image accepted.

### 3.5 Delete (Admin only)

1. Log in as **A-PROG** (or any non-admin).
2. Open PS-TEST-1's Images panel.

**PASS:** no Delete button visible, and a delete request returns 401/403.
**FAIL:** Delete works for non-admin.

---

## 4. Download tests

Run for one Production Sheet image and one challan image.

1. Log in as an authorized account (A-PROG for PS-TEST-1; A-STORE for CH-FS-DY).
2. Click **Download** on `big-photo.jpg`.
3. Save the file. Check:
   - File name: should match the original name (`big-photo.jpg`), not a random id.
   - Opens correctly in the device's photo viewer.
   - File size matches the uploaded file within a few kilobytes. (Right-click the file → Properties on Windows; Get Info on Mac; file info in Android Files.)
   - Visual quality: zoom to 100% and compare with the original on the phone or laptop. No visible blocky compression that was not in the original.

**PASS:** correct name, opens, size matches, quality equal to the original.
**FAIL:** wrong name, will not open, size much smaller, or visibly reduced quality (note: photos above about 3.5 MB are automatically resized on upload, so expect a smaller, resized file for `big-photo.jpg`. Record the size and check it is still sharp at normal viewing size.)

Repeat for each device (see section 6).

---

## 5. Print tests

For each print test, use **portrait.jpg** (portrait) and **landscape.png** (landscape). Open the image in the Images panel first.

### 5.1 Print from a thumbnail (desktop Chrome)

1. Log in as A-PROG on desktop Chrome. Open PS-TEST-1.
2. Click **Print** under `portrait.jpg`.
3. Expected: a new window opens with only the image, then the print dialog appears.
4. In the print dialog, choose "Save as PDF" and print.
5. Open the PDF.

Check:
- Only the image appears. No app menus, buttons or page chrome.
- Image is not cropped and not stretched (compare to the original's proportions).
- Margins are visible on all sides (about 10 mm).
- The image fits on one page.

**PASS:** all checks true.
**FAIL:** wrong image, cropped/distorted image, app chrome visible, or no print dialog.

Repeat with `landscape.png`.

### 5.2 Print from the full-size viewer (desktop Chrome)

1. Open `landscape.png` in the viewer (click the thumbnail).
2. Click the printer icon in the top bar.
3. Same checks as 5.1.

### 5.3 Multiple images

1. In PS-TEST-1, print each of the three images one after another.
2. Each print must open the correct image. No image should print twice or be skipped.

### 5.4 Desktop Edge

Repeat 5.1 and 5.2 in Microsoft Edge. Record the Edge version.

### 5.5 Pop-up blocker (desktop Chrome and Edge)

1. In Chrome: Settings → Privacy and security → Site settings → Pop-ups and redirects → Block. Add the staging site to "Not allowed" if needed. Or block pop-ups for the site.
2. Open PS-TEST-1. Click **Print** on `portrait.jpg`.
3. Expected: a notice appears in the panel: "Your browser blocked the print window." with three options:
   - **Try printing again**: after you allow pop-ups for the site, this should open the print window.
   - **Open image in a new tab**: opens the image in a new tab; you can then print it from there.
   - **Dismiss**: removes the notice.
4. Check the notice does not say printing started.

**PASS:** notice shown, no false "started" message, each option works.
**FAIL:** no notice, nothing happens silently, or the notice appears but options do nothing.

Repeat in Edge.

---

## 6. Device tests

For each device, log in as A-PROG (for Production Sheet tests) and A-STORE (for challan tests). Use the same documents from section 0.3.

Record: device model, OS version, browser name and version.

### 6.1 Android Chrome (phone)

1. Open the staging site in Chrome. Log in.
2. Open PS-TEST-1. Scroll to the Images panel.
3. Check thumbnails load (portrait, landscape, big-photo).
4. Tap **Download** on `portrait.jpg`. Check the file appears in Downloads and opens.
5. Tap **Print** on `landscape.png`.
   - Expected: a new tab opens with the image, and Android's print preview appears.
   - Check: image not cropped, margins fine, print preview shows the image on one page.
   - Choose "Save as PDF" or a printer and note the result.
6. Test the pop-up blocker: Chrome menu → Settings → Site settings → Pop-ups → block for the site. Tap Print again. Expect the blocked notice. Test "Try printing again" after allowing pop-ups.

**PASS / FAIL:** per the criteria in sections 4 and 5. Note any platform limitation (for example, a print preview that scales the image down).

### 6.2 iPhone Safari

1. Open the staging site in Safari. Log in.
2. Open PS-TEST-1 and check thumbnails.
3. Tap **Download**. Check whether Safari saves the file to Files or shows it. Note the behaviour.
4. Tap **Print** on `landscape.png`.
   - Expected: a new tab opens with the image. Safari's share sheet (or print preview) should appear with Print.
   - Note: Safari sometimes does not start printing automatically when a new window is used. If nothing happens, record "print did not start automatically" and tap the share icon → Print.
5. Test the pop-up behaviour: Settings → Safari → Block Pop-ups (on). Tap Print. Expect the blocked notice. Test the three options.

**PASS / FAIL:** per the criteria. A manual Print from the share sheet still counts as PASS if the image prints correctly; record the extra step.

### 6.3 Tablet browsers

Repeat 6.1 on an Android tablet (Chrome), and 6.2 on an iPad (Safari). Check the layout of the Images panel fits the tablet screen in both portrait and landscape orientation.

**PASS:** panel usable, thumbnails and buttons do not overlap, print works or shows the blocked notice.

### 6.4 Desktop Chrome and Edge (real print dialogs)

Already covered in section 5. Confirm the print dialog shows the correct paper size (A4 or Letter, per your printer).

---

## 7. Aspect ratio and image quality

Use `portrait.jpg` and `landscape.png` in all print tests.

- Portrait image prints taller than wide, with the same proportion as the original.
- Landscape image prints wider than tall.
- Neither image is stretched, squashed or cropped.

**PASS:** proportions match the original on screen and in print.
**FAIL:** any visible distortion or cut-off edge.

---

## 8. Results table

Mark each row PASS, FAIL or NOT TESTED. For FAIL, write the observed behaviour and a screenshot file name in Notes.

| Section | Test | Account / device | Result | Notes / evidence |
|---|---|---|---|---|
| 1.2 | Programming sees PS-TEST-1 images | A-PROG, desktop | | |
| 1.2 | Fabric Store sees PS-TEST-1 images | A-STORE | | |
| 1.2 | Dyeing sees PS-TEST-1 images | A-DYE | | |
| 1.2 | QC1 sees PS-TEST-1 images | A-QC1 | | |
| 1.2 | Embroidery sees PS-TEST-1 images | | | |
| 1.2 | Thread Cutting sees PS-TEST-1 images | | | |
| 1.2 | QC2 sees PS-TEST-1 images | | | |
| 1.2 | Washing sees PS-TEST-1 images | A-WASH | | |
| 1.2 | QC3 sees PS-TEST-1 images | | | |
| 1.2 | Recutting sees PS-TEST-1 images | | | |
| 1.2 | Stitching sees PS-TEST-1 images | | | |
| 1.2 | Finishing sees PS-TEST-1 images | | | |
| 1.2 | Steam Press sees PS-TEST-1 images | | | |
| 1.2 | Final Check sees PS-TEST-1 images | | | |
| 1.2 | Inventory sees PS-TEST-1 images | | | |
| 1.2 | Admin sees PS-TEST-1 images | A-ADMIN | | |
| 1.3 | Same images everywhere, no copies | | | |
| 2.1 | CH-FS-DY: Fabric Store (sender) sees image | A-STORE | | |
| 2.1 | CH-FS-DY: Dyeing (receiver) sees image | A-DYE | | |
| 2.1 | CH-FS-DY: Programming cannot see | A-PROG | | |
| 2.1 | CH-FS-DY: QC1 cannot see | A-QC1 | | |
| 2.1 | CH-FS-DY: Embroidery cannot see | A-EMB | | |
| 2.1 | CH-FS-DY: Washing cannot see | A-WASH | | |
| 2.1 | CH-FS-DY: Admin sees | A-ADMIN | | |
| 2.2 | CH-DY-QC1: Dyeing (sender) sees | A-DYE | | |
| 2.2 | CH-DY-QC1: QC1 (receiver) sees | A-QC1 | | |
| 2.2 | CH-DY-QC1: Fabric Store cannot see | A-STORE | | |
| 2.2 | CH-DY-QC1: Programming cannot see | A-PROG | | |
| 2.2 | CH-DY-QC1: Embroidery cannot see | A-EMB | | |
| 2.2 | CH-DY-QC1: Admin sees | A-ADMIN | | |
| 2.3 | No inherited permissions | | | |
| 3.1 | Unauthorized user: direct view URL blocked | A-EMB | | |
| 3.1 | Unauthorized user: direct download URL blocked | A-EMB | | |
| 3.2 | Console fetch returns 403/404 for challan image | A-EMB | | |
| 3.2 | Console fetch returns 401 logged out | none | | |
| 3.3 | Logged-out access blocked | none | | |
| 3.4 | Unauthorized upload refused | A-EMB | | |
| 3.5 | Non-admin cannot delete | A-PROG | | |
| 4 | Download: name, opens, size, quality (desktop) | A-PROG | | |
| 5.1 | Print from thumbnail, Chrome desktop | A-PROG | | |
| 5.1 | Print portrait, Chrome desktop | A-PROG | | |
| 5.1 | Print landscape, Chrome desktop | A-PROG | | |
| 5.2 | Print from full-size viewer, Chrome desktop | A-PROG | | |
| 5.3 | Multiple images printed one by one | A-PROG | | |
| 5.4 | Print, Edge desktop | A-PROG | | |
| 5.5 | Pop-up blocked notice, Chrome | A-PROG | | |
| 5.5 | Pop-up blocked notice, Edge | A-PROG | | |
| 6.1 | Android Chrome: thumbnails load | phone model: | | |
| 6.1 | Android Chrome: download | | | |
| 6.1 | Android Chrome: print | | | |
| 6.1 | Android Chrome: pop-up blocked notice | | | |
| 6.2 | iPhone Safari: thumbnails load | iOS version: | | |
| 6.2 | iPhone Safari: download | | | |
| 6.2 | iPhone Safari: print | | | |
| 6.2 | iPhone Safari: pop-up blocked notice | | | |
| 6.3 | Android tablet: layout and print | tablet model: | | |
| 6.3 | iPad Safari: layout and print | iPadOS version: | | |
| 7 | Aspect ratio and quality preserved | | | |

---

## 9. How to update the verification report with actual results

After the tests:

1. Copy each row's result from section 8 into `docs/DOCUMENT_IMAGE_PRINT_VERIFICATION_REPORT.md`:
   - Replace the matching "NOT TESTED" rows in the device and browser table with PASS or FAIL.
   - Keep the reason column for any NOT TESTED row that remains.
2. Add a dated section titled **Manual results** with:
   - Date of testing.
   - Staging site address (not a secret; the URL is fine).
   - Accounts used by username and department only. Never write passwords.
   - Document numbers created (PS-TEST-1, CH-FS-DY, CH-DY-QC1, etc.).
   - Device and browser versions.
3. Attach screenshots or photos of key results as files under `docs/document-image-print-evidence/` and link them from the report. Do not include personal data or passwords in screenshots (blur or crop the top bar and any account name if it is personal).
4. Update the status line at the top of the report from "NOT TESTED" to the new overall status.

Do not change a row to PASS without a result from the test. If a test was skipped, leave it NOT TESTED and record why.

---

## 10. What is needed before authorizing commit and push

Before the commit and push can be authorized, the following must be complete and recorded in section 8:

1. **Real department accounts (staging):** at least Programming, Fabric Store, Dyeing, QC1, Admin. Section 1.2 rows for these must be PASS. Ideally all sixteen rows.
2. **Challan visibility:** sections 2.1 and 2.2 PASS, including the negative rows (Programming, QC1, Embroidery, Washing cannot see CH-FS-DY).
3. **Negative permission tests:** section 3 PASS.
4. **Desktop print:** section 5 PASS in Chrome, and in Edge (or Edge marked NOT TESTED with a reason).
5. **Pop-up blocker:** section 5.5 PASS in Chrome.
6. **At least one phone:** section 6.1 (Android Chrome) or 6.2 (iPhone Safari) PASS for view, download and print. The other may be NOT TESTED with a reason.
7. **Sender access:** confirmed as final. The sending department, the receiving department and Admin can view Challan images; unrelated departments cannot. Check this in sections 2.1 and 2.2 (the sender rows are PASS when the sender can see the image).

Once those are recorded, reply with the results (or a link to the updated report). I will then commit the print change and push to `main` as requested, without force.

Items that may stay NOT TESTED without blocking the push, if you record the reason: tablets, iPad Safari, and Edge.
