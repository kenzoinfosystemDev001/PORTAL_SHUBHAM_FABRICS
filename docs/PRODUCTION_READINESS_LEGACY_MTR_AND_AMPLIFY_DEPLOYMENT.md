# Production readiness: legacy MTR garments and AWS Amplify deployment

Date: 11 Dec 2026. Status: **released to `main` at the owner's instruction**, after the production lineage check passed (R1) and the release was rebuilt on current `main` and re-tested (R2). The Amplify console settings (R3) are still unverified.

Earlier work, including the production backup, the migration and the first version of the legacy rule, is recorded in [STITCHED_CLOTHES_CHALLAN_WORKFLOW_IMPLEMENTATION.md](STITCHED_CLOTHES_CHALLAN_WORKFLOW_IMPLEMENTATION.md).

In this document:

- **Verified** means a command or test was run and its result is stated.
- **Assumed** means it was not checked.
- **Not performed** is stated wherever it applies.

## 1. Files changed and why

All files are under `PORTAL_SHUBHAM_FABRICS/`. Nothing has been committed.

| File | Change |
|---|---|
| `frontend/src/lib/legacy-metre.mjs` (new) | The legacy rule. `resolveLegacyMetre` proves a line legacy from its recorded transfer history; `passUnitCheck` is the unit rule for a challan. Pure functions with no database access. |
| `frontend/src/lib/legacy-metre.test.mjs` (new) | 13 unit tests for the rule. |
| `frontend/src/lib/legacy-metre-server.ts` (new) | Read-only database loader for the rule, cached per request. `withLegacyMetre` adds the proven status to API responses. |
| `frontend/src/lib/stitched-clothes.mjs`, `stitched-clothes.test.mjs` | Removed the first, shallow rule `isLegacyMetreGarmentLine` and its 2 tests, which `legacy-metre.*` replaces. |
| `frontend/src/lib/work-items-server.ts` | Steam Press → Final QC is now PCS-only on the server (`passUnit`). Every PCS-only transfer (Finishing, Steam Press, Final QC) checks unproven lines with the new rule, and the refusal names each line for Admin review. The Inventory receipt accepts proven legacy lines in their own unit; everything else stays PCS-only. Item and challan lists carry `legacyMetre` for the screens. |
| `frontend/src/lib/inventory-server.ts` | Every PCS figure (dashboard, Admin overview, per-sheet and per-design rows, 24-hour receipts) counts PCS records only. Records in another unit are reported apart as `ownUnit`. A record carries `packable`, and the packing lists hold PCS only. |
| `frontend/src/lib/inventory.mjs` | One new status label: `OWN_UNIT` ("Held in own unit (not packed in PCS)"). The packing rules are unchanged. |
| `frontend/src/components/workflow/WorkIssueChallan.tsx` | Uses the server's proven status instead of a client-side guess, and lists unproven lines "for administrator review" with the reason. |
| `frontend/src/components/inventory/InventoryUi.tsx`, `InventoryRecords.tsx`, `InventoryScreens.tsx` | Quantities shown in each record's own unit; per-unit challan totals; receipt in the line's unit (decimals allowed for MTR only); a "Legacy Garments Held in Metres" panel; no Send for Packing on MTR records. |
| `frontend/src/components/admin/FinishedGoodsPanel.tsx` | Legacy records listed apart from the PCS cards. |
| `frontend/src/middleware.ts` | Security: any page request carrying `mes-station-id`, `mes-station-pin`, `password` or `pin` is redirected (303, `no-store`) without them before anything renders. |
| `frontend/src/instrumentation-node.ts` | Never runs the migration runner on AWS Lambda (Amplify's server runtime), even if `SKIP_AUTO_MIGRATIONS` is missing. |
| `amplify.yml` | Always writes `SKIP_AUTO_MIGRATIONS=1` to `.env.production`. |
| `docs/STITCHED_CLOTHES_CHALLAN_WORKFLOW_IMPLEMENTATION.md` | Section 8.1 marked as superseded in part; checklist item 4 marked done. |
| This document | New. |

Changes made earlier on 11 Dec 2026 are also part of the release; see the other document, sections 2 and 9.9:

- stitched PCS workflow
- login form fix
- `FINISHING` in `scripts/setup-core-users.js`
- migration-runner list
- WIP report SQL

## 2. Legacy MTR eligibility logic

A line in Finishing, Steam Press, Final QC or Inventory whose unit is not PCS is a legacy line only when the server can walk its recorded history back to a Stitching line that sent garments in that same unit. Each step is checked against the database:

1. The line's incoming challan line exists, belongs to the line's incoming challan, and is in the line's unit.
2. Exactly one `DepartmentWorkTransfer` created that challan line. The database's `challanItemId` key already allows at most one.
3. That transfer is on an allowed route, in the line's unit, from a line in the same unit:

   | Department | Allowed route |
   |---|---|
   | Finishing | `STITCHING_TO_FINISHING` PASS from Stitching. This is the root of the chain. |
   | Steam Press | `FINISHING_TO_STEAM_PRESS` PASS from Finishing, or `REWORK_RETURN` REWORK from Final QC |
   | Final QC | `STEAM_PRESS_TO_FINAL_CHECK` PASS from Steam Press |
   | Inventory | `FINAL_CHECK_TO_INVENTORY` PASS from Final QC |

4. A Steam Press rework line created directly by a Final QC decision (origin `REWORK`) leads to its Final QC line, in the same unit.
5. The walk stops at the Stitching root (eligible). It refuses on any break, a loop, or more than 24 steps.

Why this closes the set:

- Stitching transfers are always written in PCS (`transferUom`, re-tested in section 7).
- The generic challan API refuses every route a department workflow owns (`api/challans`, `workflowIssuing`).
- So no line created after this release can have an MTR Stitching transfer behind it.

Nothing from the request counts as proof: no flag, field, parameter or screen state. A test sends `legacy: true` and `legacyMetre: {eligible: true}`, and they are ignored.

There is no general MTR bypass. A line that cannot be proven is refused, and the refusal and the screen name it with the reason for Admin review. Example: "LG-SPX-… (MTR) is not a proven legacy line: No recorded transfer created the incoming challan line (it was not issued from a department workflow). Ask an administrator to review it."

**Difference from the first version.** The first version, approved earlier on 11 Dec, accepted any Finishing MTR line on a `STITCHING_TO_FINISHING` challan line in MTR. The new rule also requires the Stitching transfer record. A line created outside the workflow, for example by hand or by the earlier Steam Press module (`INTER_DEPARTMENT`), is no longer accepted. See risk R1.

## 3. Department-by-department changes

| Department | Before this change | Now |
|---|---|---|
| Stitching → Finishing | PCS only (stitched garments) | Unchanged |
| Finishing → Steam Press | PCS only; legacy lines by challan type and unit | PCS only; legacy lines by proven history, on their own challan |
| Steam Press → Final QC | **No unit rule on the server** (any MTR line could pass) | PCS only; proven legacy lines in their own unit on their own challan |
| Final QC → Inventory | PCS only; MTR lines blocked for ever | PCS only; proven legacy passes in their own unit on their own challan |
| Final QC REJECT / REWORK | Routed when decided, in the line's unit | Unchanged; a rework line of a legacy line stays legacy |
| Inventory receipt | PCS only | PCS; proven legacy lines received in their own unit, decimals allowed, ledger entry in that unit |
| Inventory packing | PCS only (`validateSendForPacking`) | **Unchanged.** MTR records are held and traced, never packed in pieces. |
| Inventory and Admin totals | All records summed; MTR would have been counted as pieces | PCS records only; MTR reported apart by unit |

These are all unchanged: HOLD, inspections, partial transfers, idempotent replays, concurrency guards (optimistic `updateMany`), audit log, stock ledger, Production Sheet and line links, and garment categories.

Every screen named shows each line in its own unit. No MTR figure sits under a PCS heading or inside a PCS total.

## 4. Database schema assumptions

- No schema change. The release reads existing tables only: `DepartmentWorkItem`, `ChallanItem`, `DepartmentWorkTransfer`, `Challan`.
- It requires the columns that `20261211_stitched_output.sql` added. They are present on production (verified earlier today, other document 9.10).
- The test database's schema check at server start: "[schema-check] Database schema matches the app."
- **Assumed:** production's legacy lines were created by the department workflows, so the Stitching transfer record exists behind them. This has not been checked on production; see risk R1 and step 2 of section 12.

## 5. Production database writes

None in this phase.

With the owner's approval, the read-only lineage report (section 12, step 2) was run once against production. It ran inside a `READ ONLY` transaction that was rolled back.

| | Lines |
|---|---|
| Non-PCS lines | 15 |
| Open lines | 8 |
| Open and proven legacy | 8 |
| Open and not provable | 0 |

`FIN-2026-0008` and `SPR-2026-0001` to `SPR-2026-0007` each trace back to a Stitching line (`STI-2026-0001` to `STI-2026-0008`, Production Sheet 493). No open line will be held for Admin review.

## 6. Migrations

None executed. Neither the migration runner, `prisma db push`, nor `prisma migrate` was run anywhere in this phase.

The `_manual_migrations` record for `20261211_stitched_output.sql` is still missing on production, as before. The application does not need that record to work. No code reads it, and the startup check compares tables and columns, not that record.

## 7. Test results

All database tests ran on the local test database `mes_test` (embedded PostgreSQL 16), through the real login and API (`next dev` on port 3100 with `DATABASE_URL` overridden to the test database).

| Suite | Result | Notes |
|---|---|---|
| TypeScript type-check (`tsc --noEmit`) | Pass | |
| Unit tests, all 12 files (`node --test`) | **109 of 110 pass** | The one failure is `production-sheet/print-style.test.mjs` ("header, summary and table rows never wrap"). Those files are unmodified by this work; known and unrelated (other document 9.8). Not hidden, not changed. |
| Legacy rule unit tests (included above) | 13 of 13 | Full chain proven at every step; PCS never legacy; an MTR unit alone is not proof; a PCS Stitching transfer is never legacy; wrong route, kind or unit; upstream break; ambiguous history; rework stays legacy; wrong rework source; loop; client flags ignored; unit rule. |
| Legacy MTR chain API test | **41 of 41**, two clean runs | Details below the table. |
| Regression API test | **14 of 14** | Details below the table. |
| Browser test, headless Chromium | **12 of 12** | Details below the table. |
| Setup script on a fresh empty database | 2 of 2 | `FINISHING` created once; a second run changes nothing; an existing `FINISHING` with custom values is left unchanged. |

**Legacy MTR chain API test** (`api-mtr-chain-tests.cjs`, clean runs `MXIT52JQ` and `MXITID8X`):

- Finishing → Steam Press → Final QC → Inventory for a legacy line, with the PCS path alongside.
- Partial MTR transfer, 20 then 10 MTR.
- Over-transfer refused at Steam Press and at Final QC.
- HOLD refused.
- Duplicate request replayed (`replayed: true`, sent once).
- Two concurrent challans: exactly one succeeds (201 and 409).
- Mixed MTR and PCS refused at every stage.
- Unproven lines refused and named, at Steam Press and at the Inventory receipt.
- Rework of a legacy line stays legacy.
- Inventory receipt with a 0.5 MTR shortage; ledger in MTR; a receipt cannot be posted twice.
- Production Sheet and garment type kept end to end.
- Packing refuses MTR; packing of PCS works.
- Dashboard and Admin PCS totals equal the PCS-only database sum.
- Permissions refused for the wrong station and for non-admin users.
- No MTR Stitching → Finishing line created.
- Audit and ledger rows written.

**Regression API test** (`api-regression-tests.cjs`):

- Administrator reads 62 endpoints across all 14 department APIs (Embroidery through Inventory, plus Dyeing, QC1 and Fabric Store), all 200.
- Department guard: 403 for another station; 401 with no session.
- Stitching → Finishing on fresh rows:
  - nothing sent without stitched PCS
  - 6 PCS sent as a PCS challan line and a PCS transfer
  - MTR cutting quantity unchanged
  - over-send refused
  - the new Finishing line is PCS
- Login: wrong PIN gets 401; credential URLs are stripped (section 9); session and logout work.

**Browser test** (`browser-legacy-mtr.mjs`):

- Login before hydration, with JavaScript late and with JavaScript off (section 9).
- Steam Press issue screen names the unproven line for Admin review.
- Inventory dashboard shows the legacy panel in MTR.
- Inventory stock list shows MTR quantities and status, with no Send for Packing.
- Screenshots are in the scratchpad `shots` folder.

**First runs that failed, all disclosed.** In each case the test was corrected; the product was not changed except for the URL echo.

- **Chain test, first run (36 of 41).** It held only 20 of 30 MTR, and the existing HOLD rule lets processed pieces outside the HOLD leave. It also asked for 25 of 20 MTR, which finished-goods departments ignore by design: they always send exactly what is available. A missing `FINAL_CHECK` department row in the test database was added (test database only).
- **Regression test, first run (11 of 12).** Found that the login page echoed credentials from an old URL in the Next.js page payload. Fixed in `middleware.ts` (section 9).
- **Browser test, first run (11 of 12).** The check counted the test's own planted URL as a leak.

**Not performed:**

- A complete end-to-end run of Programming → Fabric Store → Dyeing → QC1 → Embroidery → Thread Cutting → QC2 → Washing → QC3 → Recutting → Stitching with new data. The upstream departments' code is unchanged by this work, apart from the item and challan list responses, which were smoke-tested for all of them. Stitching onward was tested in depth.
- Tests against production or against a deployed Amplify build.
- Load testing.

## 8. Build

- `npm run build` in `frontend/`, the command Amplify runs: **exit 0**. "Compiled successfully", static pages generated, `DATABASE_URL` overridden to the test database.
- The build regenerated the Prisma client. The frontend and `packages/database` copies are identical (`diff -rq`, no differences).
- **Not performed:** `npm ci` from a clean checkout, as Amplify's preBuild runs it. The local `node_modules` was used.

## 9. Authentication and security

| Check | Result |
|---|---|
| Login submits by POST | Verified. `form method="post" action="/login"`; a forced native submit navigates as `POST /login 200`. |
| Station ID and PIN never in the URL | Verified. Early click or Enter before hydration: address bar clean, and none of 13 requests carried them. |
| Sign In disabled until ready | Verified with JavaScript delayed and with JavaScript off. |
| Old credential URLs | **Fixed in this phase.** Previously the client removed them after load, but the server-rendered page still echoed them in the Next.js payload, and the sign-in redirect could copy them into `next=`. Now `middleware.ts` answers any page request carrying them with `303` to the clean URL (`no-store`, `no-referrer`), other parameters kept. Verified with and without JavaScript, on `/login` and on a deep page. |
| Normal sign in, session, logout | Verified (real login form; `/api/auth/me`; logout). |
| Wrong PIN | 401. |
| Logs | No logging of request bodies, PINs or passwords in the auth code (searched). The development server log contains two request lines with the test PIN: the test's own planted URLs from before the middleware fix. **Residual:** any request that arrives with credentials in its URL is still written to server and CDN access logs before the redirect. The app no longer creates such URLs. |
| Role-based access | Department guard and administrator-only routes re-tested (403 and 401). |

## 10. Amplify configuration review

Reviewed from the repository only. The Amplify console, branch settings and environment variables were **not** inspected: no AWS access was used, by design.

| Item | Finding |
|---|---|
| Build spec | `amplify.yml`. `appRoot: frontend`; preBuild `npm ci` at the root; build `npm run build`; artifacts `.next/**`; cache `node_modules`. |
| Build directory | `.next`. Correct for Next.js SSR on Amplify. |
| Environment variables | Copied into `.env.production` at build: `DATABASE_URL`, `AUTH_SECRET`, `SKIP_AUTO_MIGRATION*`, `JWT_SECRET`, `AUTH_SESSION_HOURS`, `CRON_SECRET`, `CLOUDINARY_*`, `S3_*`, `NEXT_PUBLIC_API_URL`, `FACTORY_TIME_ZONE`. `.env.production` and `.env.local` are git-ignored (verified). **Assumed set in the console:** all of them, especially `NEXT_PUBLIC_API_URL`, because `lib/api.ts` falls back to `http://localhost:3100/api` when it is unset. That fallback predates this work. |
| Database operations in the pipeline | None. `npm run build` runs `prebuild` (builds the shared packages, `prisma generate`), then `next build`. No `db push`, `migrate` or migration runner. |
| Startup migrations | `instrumentation-node.ts` runs the migration runner unless `SKIP_AUTO_MIGRATIONS=1`. Three guards now: the console variable (assumed set); `amplify.yml` always writing `SKIP_AUTO_MIGRATIONS=1` (new); and no runner on AWS Lambda (new). The runner script is also not in the `.next` artifact. |
| Setup script | Only `npm run db:seed` runs it, by hand. No build or start step does. |
| Ollama or local services | No reference in the frontend (searched). |
| Secrets in frontend code | No AWS keys in `frontend/src`. Public variables used: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` (not secret). |
| S3 | Unchanged by this work; objects stay private. |
| EC2 backend | `.github/workflows/deploy-api-ec2.yml` deploys the NestJS API on every push to `main` that touches `backend/**`, `packages/**` or the lock file. **This release touches `packages/database`** (schema, generated client, SQL files), so merging it to `main` will also redeploy the API. `infrastructure/ec2/deploy-native.sh` runs only `prisma generate` and `npm run build:ordered`; no database command (searched). |
| Architecture | Unchanged: Amplify (frontend), EC2 (API), RDS (database), private S3. |

## 11. Known issues and unresolved risks

- **R1. Resolved.** The production lineage report proved all 8 open lines (section 5). Earlier assessment, kept for the record: **production legacy lines were not yet proven (blocked deployment).** Steam Press → Final QC had no server unit rule before. After this release, production's 7 Steam Press MTR lines (105 MTR) and `FIN-2026-0008` (15 MTR) can move only if their history proves them legacy. If they were created outside the workflows, they would be refused until an administrator reviews them. Live work would stop where it moves today. The read-only lineage report (section 12, step 2) answers this before deployment. It needs approval to run against production.
- **R2. Resolved.** The release was rebuilt on current `main` in its own worktree with only this release's files plus the Department Received Fabric action layout fix, which the owner chose to include. The older local Fabric Store report files were left out because `main` has newer ones.

  Results on the release tree:
  - tsc: 0 errors
  - unit tests: 138 of 140 (the two failures are below)
  - `npm run build`: exit 0
  - production build server against `mes_test`:
    - chain test 41 of 41
    - regression test 14 of 14
    - browser test 12 of 12
    - no migration ran
    - schema check clean

  The two unit-test failures are `print-style`, which was failing before this work, and `main`'s own `fabric-store-workbook.test.mjs`, which this release doesn't touch. That test imports a `.ts` file through the `@/` path alias, which `node --test` cannot resolve.

  Earlier assessment, kept for the record: **release contents were not settled (blocked deployment).**
  - The working tree is on branch `excel-individual-removal`, which has diverged from `origin/main`: 11 commits ahead, 30 behind.
  - It holds uncommitted changes from other work that are not part of this release, for example the Fabric Store reports, `wipe-plan.mjs`, `DeleteRecordDialog.tsx` and `report-fields.mjs`.
  - Which branch Amplify builds is not known from the repository.
  - A release branch must be prepared from the current `main` with only the intended files, and re-tested. Committing and merging need approval.
- **R3. Amplify console settings not verified** (section 10). Mitigated for migrations by the new guards; not for `NEXT_PUBLIC_API_URL` or the secrets.
- **R4. Legacy MTR records in Inventory cannot be packed** (packing unchanged, as required). They stay held in MTR until the business decides how they leave Inventory.
- **R5. Rolling back after legacy MTR receipts.** The previous release sums every Inventory record. If this release receives MTR into Inventory and is then rolled back, the old dashboard would add MTR to its PCS totals. No data is wrong, only the old screen.
- **R6. `_manual_migrations` record missing** for `20261211_stitched_output.sql` on production. Not needed by the application. It matters only if someone runs the runner against production: it would re-apply the file, which is idempotent and was rehearsed, then write the record. Left as is, as instructed.
- **R7. Known unrelated unit-test failure** in `print-style.test.mjs` (section 7).
- **R8. Credentials that arrive in a URL are logged by server and CDN access logs** before the redirect (section 9).

## 12. Deployment steps (each needs separate approval)

1. Prepare the release branch from current `main`, containing only:
   - the files in section 1
   - the earlier stitched-output files listed in the other document

   Re-run the type-check, unit tests, chain, regression and browser tests, and `npm run build`. Commit, and open a pull request for review.
2. With approval, run the read-only lineage report against production:

   ```
   node legacy-lineage-report.mjs --target=prod --approved
   ```

   It runs in a read-only transaction that is rolled back.
   - If every open MTR line is proven: continue.
   - If not: decide each unproven line before deploying (Admin review). Deploying would hold those lines.
3. In the Amplify console, confirm:
   - the branch Amplify builds
   - `SKIP_AUTO_MIGRATIONS=1`
   - `NEXT_PUBLIC_API_URL`, `DATABASE_URL` (production RDS), `AUTH_SECRET` and the `S3_*` variables are set
4. Merge to the Amplify branch. Amplify builds and deploys. If the branch is `main`, the EC2 API workflow also runs (section 10).
5. Do not run any migration. The schema is already in place.

## 13. Post-deployment checklist

1. Amplify build log: "Compiled successfully"; no `[migrations]` lines in the server log; "[schema-check] Database schema matches the app."
2. Open `/login?mes-station-pin=x`: the address bar becomes `/login` (303). Sign in normally as one station.
3. Stitching: "Record stitched PCS" works; a Stitched Clothes Challan is PCS.
4. Finishing: `FIN-2026-0008` is offered as a legacy line (15 MTR, its own challan).
5. Steam Press: the 7 MTR lines are offered as legacy, or listed for Admin review if step 2 showed otherwise. PCS lines are unchanged.
6. Final QC: legacy MTR passes go on their own challan; PCS unchanged.
7. Inventory: PCS dashboard figures unchanged from before the deployment (compare against a screenshot taken beforehand); legacy MTR shown apart; Send for Packing works for PCS.
8. Admin, Finished Goods: totals match the Inventory dashboard.

## 14. Rollback procedure

- **Application:** redeploy the previous successful Amplify build (Amplify console, previous job, "Redeploy this version"), or revert the merge commit. The schema needs nothing: the previous release ignores the added columns and the new table.
- **Database:** nothing to roll back for this release; it writes no schema. The stitched-output migration's own rollback is in the other document, section 3.2, and is not needed for an application rollback.
- **Data written by this release** is in existing tables, through the normal workflows: transfers, receipts, ledger entries. It stays valid under the previous release (see R5 for the Inventory totals).
- **Backup:** the pre-migration backup (`C:\Users\PiyushSharma\shubham-db-backups\20261211-stitched-output\`) is a last resort only. Restoring it would discard everything recorded after 09:23 UTC on 11 Dec 2026. It was not deleted.
