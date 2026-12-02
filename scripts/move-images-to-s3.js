// Moves images stored in the database (storageProvider = 'DATABASE') to the private S3 bucket, so the database
// stays small: fabric photos, garment images and branding images. Each image is uploaded first; only then is its
// row switched to S3 and its bytes cleared, so an interrupted run loses nothing and can simply be run again.
// Garment and branding images stored in Cloudinary (storageProvider = 'CLOUDINARY') are downloaded from their
// Cloudinary URL and moved the same way (their version goes up, so browsers stop using cached Cloudinary links).
// The Cloudinary copies are left in place; delete them in Cloudinary once the portal shows the images.
//
// Run it on the EC2 server (it has the database URL in backend/.env), after the S3 variables are set in Amplify
// and the migration 20261202_fabric_photos_s3.sql is applied (node scripts/apply-appearance-migrations.js):
//
//   mkdir -p ~/s3tool && (cd ~/s3tool && npm init -y >/dev/null && npm install @aws-sdk/client-s3@3.1166.0)
//   cd ~/PORTAL_SHUBHAM_FABRICS
//   S3_BUCKET=... S3_REGION=us-east-2 S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... \
//     node scripts/move-images-to-s3.js --dry-run      # counts only
//   (same variables) node scripts/move-images-to-s3.js  # moves them
//
// Flags: --dry-run   only count what would move
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const DRY_RUN = process.argv.includes('--dry-run');
const BATCH = 20;

function loadEnvFile(file) {
  try {
    require(require.resolve('dotenv', { paths: [path.join(root, 'backend'), root] })).config({ path: file });
  } catch {
    /* dotenv missing: rely on the environment */
  }
}
if (!process.env.DATABASE_URL) loadEnvFile(path.join(root, 'backend', '.env'));

function requireFrom(name, extraDirs) {
  const paths = [root, ...extraDirs, path.join(process.env.HOME || '', 's3tool')];
  return require(require.resolve(name, { paths }));
}

const { PrismaClient } = require(path.join(root, 'packages', 'database', 'dist', 'generated', 'client'));
const { S3Client, PutObjectCommand, DeleteObjectCommand } = requireFrom('@aws-sdk/client-s3', [path.join(root, 'frontend')]);

const bucket = process.env.S3_BUCKET;
const region = process.env.S3_REGION;
const accessKeyId = process.env.S3_ACCESS_KEY_ID;
const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set (and backend/.env has none).');
if (!DRY_RUN && !(bucket && region && accessKeyId && secretAccessKey)) {
  throw new Error('Set S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY (the same values as in Amplify).');
}

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const clean = (s) => String(s || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
const keyFor = (prefix, scope, mimeType) => `${prefix}/${clean(scope) ? `${clean(scope)}/` : ''}${crypto.randomUUID()}.${EXT[mimeType] || 'bin'}`;

// Same prefixes and scopes as the app (lib/s3.ts callers).
const TABLES = [
  { table: 'FabricPhoto', prefix: 'fabric-photos', scope: '"programId"' },
  { table: 'GarmentImage', prefix: 'garment-images', scope: '"programId"' },
  { table: 'BrandingAsset', prefix: 'branding', scope: 'lower("key")' },
];

async function main() {
  const prisma = new PrismaClient();
  const s3 = DRY_RUN ? null : new S3Client({ region, credentials: { accessKeyId, secretAccessKey } });
  let moved = 0;
  let movedBytes = 0;
  try {
    for (const { table, prefix, scope } of TABLES) {
      const exists = await prisma.$queryRawUnsafe(
        `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = 'storageKey') AS ok`,
        table,
      );
      if (!exists[0].ok) {
        console.log(`${table}: storage columns missing - apply the migrations first (node scripts/apply-appearance-migrations.js). Skipped.`);
        continue;
      }
      const [{ n, bytes }] = await prisma.$queryRawUnsafe(
        `SELECT count(*)::int AS n, COALESCE(sum(octet_length("imageData")), 0)::bigint AS bytes
           FROM "${table}" WHERE "storageProvider" = 'DATABASE' AND "imageData" IS NOT NULL`,
      );
      console.log(`${table}: ${n} image(s) in the database (${(Number(bytes) / 1048576).toFixed(1)} MB)`);
      if (DRY_RUN || n === 0) continue;

      let failed = new Set();
      for (;;) {
        const rows = await prisma.$queryRawUnsafe(
          `SELECT "id", "mimeType", ${scope} AS "scope" FROM "${table}"
            WHERE "storageProvider" = 'DATABASE' AND "imageData" IS NOT NULL AND NOT ("id" = ANY($1::text[]))
            ORDER BY "id" LIMIT ${BATCH}`,
          [...failed],
        );
        if (rows.length === 0) break;
        for (const row of rows) {
          const [{ imageData }] = await prisma.$queryRawUnsafe(`SELECT "imageData" FROM "${table}" WHERE "id" = $1`, row.id);
          const key = keyFor(prefix, row.scope, row.mimeType);
          try {
            await s3.send(new PutObjectCommand({
              Bucket: bucket, Key: key, Body: Buffer.from(imageData), ContentType: row.mimeType,
              CacheControl: 'private, max-age=31536000, immutable', ServerSideEncryption: 'AES256',
            }));
            const updated = await prisma.$executeRawUnsafe(
              `UPDATE "${table}" SET "storageProvider" = 'S3', "storageKey" = $1, "imageData" = NULL
                WHERE "id" = $2 AND "storageProvider" = 'DATABASE'`,
              key, row.id,
            );
            if (updated === 0) {
              await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => {});
            } else {
              moved += 1;
              movedBytes += imageData.length;
            }
          } catch (error) {
            failed.add(row.id);
            console.error(`  ${table} ${row.id}: not moved (${error.message}). Its database copy is kept.`);
          }
        }
        process.stdout.write(`  ${table}: ${moved} moved so far\r`);
      }
      console.log(`  ${table}: done${failed.size ? `, ${failed.size} left in the database (see errors above)` : ''}.      `);
    }

    // Cloudinary -> S3 (tables that can hold Cloudinary images).
    for (const { table, prefix, scope } of TABLES.filter((t) => t.table !== 'FabricPhoto')) {
      const rows = await prisma.$queryRawUnsafe(
        `SELECT "id", "mimeType", "imageUrl", ${scope} AS "scope" FROM "${table}"
          WHERE "storageProvider" = 'CLOUDINARY' AND "imageUrl" IS NOT NULL ORDER BY "id"`,
      );
      console.log(`${table}: ${rows.length} image(s) in Cloudinary`);
      if (DRY_RUN) continue;
      for (const row of rows) {
        try {
          const res = await fetch(row.imageUrl);
          if (!res.ok) throw new Error(`Cloudinary returned ${res.status}`);
          const type = (res.headers.get('content-type') || '').split(';')[0].trim();
          if (!type.startsWith('image/')) throw new Error(`not an image (${type || 'no content type'})`);
          const bytes = Buffer.from(await res.arrayBuffer());
          if (bytes.length === 0) throw new Error('empty image');
          const key = keyFor(prefix, row.scope, type);
          await s3.send(new PutObjectCommand({
            Bucket: bucket, Key: key, Body: bytes, ContentType: type,
            CacheControl: 'private, max-age=31536000, immutable', ServerSideEncryption: 'AES256',
          }));
          const updated = await prisma.$executeRawUnsafe(
            `UPDATE "${table}" SET "storageProvider" = 'S3', "storageKey" = $1, "imageUrl" = NULL, "imageData" = NULL,
                "mimeType" = $2, "fileSize" = $3, "version" = "version" + 1
              WHERE "id" = $4 AND "storageProvider" = 'CLOUDINARY'`,
            key, type, bytes.length, row.id,
          );
          if (updated === 0) {
            await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => {});
          } else {
            moved += 1;
            movedBytes += bytes.length;
            console.log(`  ${table} ${row.id}: moved from Cloudinary (${(bytes.length / 1024).toFixed(0)} KB)`);
          }
        } catch (error) {
          console.error(`  ${table} ${row.id}: not moved (${error.message}). It stays on Cloudinary.`);
        }
      }
    }
  } finally {
    await prisma.$disconnect();
  }
  console.log(DRY_RUN ? 'Dry run: nothing moved.' : `Moved ${moved} image(s), ${(movedBytes / 1048576).toFixed(1)} MB, to s3://${bucket}.`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
