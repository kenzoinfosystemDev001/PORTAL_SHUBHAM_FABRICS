// Applies the manual database migrations (packages/database/prisma/manual-migrations) that this version of
// the app needs, each ONCE: applied files are recorded in the "_manual_migrations" table, so later runs only
// check that table. A file is applied again only if its contents change (every file is re-runnable).
//
// Builds and deploys (AWS Amplify, EC2) never run it. Apply new migrations by hand BEFORE deploying the code
// that needs them, from the Shubham_Fabrics folder:
//   node scripts/apply-appearance-migrations.js
// The frontend server (npm run dev / npm run start) also runs it with --soft at startup, unless
// SKIP_AUTO_MIGRATIONS=1 is set (always set on Amplify; see frontend/src/instrumentation-node.ts).
//
// Flags:  --soft   never fail the caller (prints the problem and exits 0, so the app still starts)
//         --force  apply every file again
//
// All files are additive and re-runnable except 20261026_inventory_department.sql, which moves records from
// the department code PACKING to INVENTORY (see that file; it applies all-or-nothing).
// DATABASE_URL comes from the environment, else frontend/.env.local, else backend/.env, else packages/database/.env
// (apps/web/.env.local and apps/api/.env are still read, for checkouts that use the older folder names).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const MIGRATIONS_DIR = path.join(root, 'packages', 'database', 'prisma', 'manual-migrations');
const MIGRATIONS = [
  '20261024_deadline_alerts.sql',
  '20261024_production_fixes.sql',
  '20261025_department_images.sql',
  '20261025_branding_assets.sql',
  '20261025_app_settings.sql',
  '20261025_dyeing_workflow.sql',
  '20261025_department_work_items.sql',
  '20261025_threadcut_qc.sql',
  '20261025_recutting_allocation.sql',
  '20261025_stitching_production.sql',
  '20261025_work_item_source.sql',
  '20261026_inventory_packing.sql',
  '20261026_inventory_department.sql',
  '20261026_stock_imports.sql',
  '20261026_grn_unit.sql',
  '20261026_mtr_pcs_per_item.sql',
  '20261027_inward_bill_details.sql',
  '20261028_challan_item_average.sql',
  '20261028_qc_station_usernames.sql',
  '20261028_challan_number_per_department.sql',
  '20261028_incharge_name.sql',
  '20261028_shrinkage.sql',
  '20261028_fabric_photos.sql',
  '20261029_challan_item_unit_quantity.sql',
  '20261029_department_holds.sql',
  '20261029_received_unit_quantity.sql',
  '20261031_hold_balances.sql',
  '20261101_hold_details.sql',
  '20261030_challan_item_sheet_source.sql',
  '20261031_challan_item_width.sql',
  '20261102_remove_retired_users.sql',
  '20261102_station_account_names.sql',
  '20261102_fabric_stock_import_rerunnable.sql',
  '20261102_hot_path_indexes.sql',
  '20261103_hold_releases.sql',
  '20261103_remove_orphans_of_deleted_challans.sql',
  '20261104_rework_without_challan.sql',
  '20261104_outward_avg_pcs.sql',
  '20261106_shared_usernames.sql',
  '20261202_fabric_photos_s3.sql',
  '20261211_stitched_output.sql',
  '20261209_document_images.sql',
  '20261209_wipe_protection.sql',
  '20261214_inspection_second_quantity.sql',
  // Keep last: it deletes every role, including any an earlier file adds when re-applied.
  '20261102_remove_roles.sql',
];

const args = new Set(process.argv.slice(2));
const SOFT = args.has('--soft');
const FORCE = args.has('--force');

function fail(message) {
  console.error(`\n[migrations] ${message}`);
  if (SOFT) {
    console.error('[migrations] The app will start, but screens that need these tables will show a setup message.');
    console.error('[migrations] Fix the problem above, then run: node scripts/apply-appearance-migrations.js\n');
    process.exit(0);
  }
  process.exit(1);
}

function readDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const candidates = [
    path.join(root, 'frontend', '.env.local'),
    path.join(root, 'backend', '.env'),
    path.join(root, 'packages', 'database', '.env'),
    path.join(root, 'apps', 'web', '.env.local'),
    path.join(root, 'apps', 'api', '.env'),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const line = fs
      .readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .find((l) => /^\s*DATABASE_URL\s*=/.test(l));
    const value = line ? line.replace(/^\s*DATABASE_URL\s*=\s*/, '').trim().replace(/^['"]|['"]$/g, '') : '';
    if (value) return value;
  }
  return null;
}

const checksumOf = (file) => crypto.createHash('sha256').update(fs.readFileSync(path.join(MIGRATIONS_DIR, file))).digest('hex');

async function main() {
  const url = readDatabaseUrl();
  if (!url) return fail('DATABASE_URL is not set (environment, frontend/.env.local, backend/.env or packages/database/.env).');
  process.env.DATABASE_URL = url;

  let prisma;
  try {
    ({ prisma } = require(path.join(root, 'packages', 'database', 'dist', 'index.js')));
  } catch (error) {
    return fail(`The database package is not built (${error.message.split('\n')[0]}). Run: npm run build --workspace=packages/database`);
  }

  let applied;
  try {
    await prisma.$executeRawUnsafe(
      'CREATE TABLE IF NOT EXISTS "_manual_migrations" ("name" TEXT PRIMARY KEY, "checksum" TEXT NOT NULL, "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)',
    );
    const rows = await prisma.$queryRawUnsafe('SELECT "name", "checksum" FROM "_manual_migrations"');
    applied = new Map(rows.map((r) => [r.name, r.checksum]));
  } catch (error) {
    await prisma.$disconnect().catch(() => {});
    return fail(`Could not reach the database to check migrations: ${String(error.message).split('\n').filter(Boolean).slice(-1)[0]}`);
  }

  const pending = MIGRATIONS.filter((file) => FORCE || applied.get(file) !== checksumOf(file));
  if (pending.length === 0) {
    console.log(`[migrations] Database is up to date (${MIGRATIONS.length} migrations applied).`);
    await prisma.$disconnect();
    return;
  }

  console.log(`[migrations] Applying ${pending.length} migration(s) on ${new URL(url).host} ...`);
  for (const file of pending) {
    console.log(`\n> ${file}`);
    const result = spawnSync(
      'npx',
      ['prisma', 'db', 'execute', '--schema', 'prisma/schema.prisma', '--file', `prisma/manual-migrations/${file}`],
      { cwd: path.join(root, 'packages', 'database'), stdio: 'inherit', shell: true, env: { ...process.env, DATABASE_URL: url } },
    );
    if (result.status !== 0) {
      await prisma.$disconnect().catch(() => {});
      return fail(`${file} did not complete; nothing after it was applied.`);
    }
    await prisma.$executeRawUnsafe(
      'INSERT INTO "_manual_migrations" ("name", "checksum", "appliedAt") VALUES ($1, $2, CURRENT_TIMESTAMP) ON CONFLICT ("name") DO UPDATE SET "checksum" = EXCLUDED."checksum", "appliedAt" = EXCLUDED."appliedAt"',
      file,
      checksumOf(file),
    );
  }
  await prisma.$disconnect();
  console.log('\n[migrations] Done. The database matches this version of the app.');
}

main().catch((error) => fail(error && error.message ? error.message : String(error)));
