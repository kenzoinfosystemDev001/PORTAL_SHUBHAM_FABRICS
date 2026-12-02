import { randomUUID } from 'crypto';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * Private image storage in Amazon S3.
 *
 * Configured by S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY (AWS Amplify does not allow
 * environment variables that start with "AWS_"). When they are not all set, callers keep their previous
 * storage (the database), so the app works the same without S3.
 *
 * The bucket stays private: images are only reachable through the app's own routes, which check the signed-in
 * user first and then redirect to a short-lived signed URL.
 */

export const STORAGE_S3 = 'S3';
/** How long a signed image URL stays valid. Responses that redirect to one are cached for less than this. */
export const SIGNED_URL_SECONDS = 3600;
export const SIGNED_REDIRECT_CACHE = `private, max-age=${SIGNED_URL_SECONDS - 600}`;

function s3Config() {
  const bucket = process.env.S3_BUCKET?.trim();
  const region = process.env.S3_REGION?.trim();
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();
  // Optional, for S3-compatible test servers only; leave unset for Amazon S3.
  const endpoint = process.env.S3_ENDPOINT?.trim() || undefined;
  return bucket && region && accessKeyId && secretAccessKey ? { bucket, region, accessKeyId, secretAccessKey, endpoint } : null;
}

export function isS3Configured(): boolean {
  return s3Config() !== null;
}

let cached: { client: S3Client; bucket: string; signature: string } | null = null;
function s3() {
  const config = s3Config();
  if (!config) throw new Error('S3 storage is not configured.');
  const signature = `${config.bucket}|${config.region}|${config.accessKeyId}|${config.endpoint || ''}`;
  if (!cached || cached.signature !== signature) {
    cached = {
      client: new S3Client({
        region: config.region,
        credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
        ...(config.endpoint ? { endpoint: config.endpoint, forcePathStyle: true } : {}),
      }),
      bucket: config.bucket,
      signature,
    };
  }
  return cached;
}

const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

/** A new, unguessable object key such as "fabric-photos/<programId>/<uuid>.jpg". */
export function newImageKey(prefix: string, mimeType: string, scope?: string | null): string {
  const safeScope = scope ? `${String(scope).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)}/` : '';
  return `${prefix}/${safeScope}${randomUUID()}.${EXTENSIONS[mimeType] || 'bin'}`;
}

/** Uploads an image. Throws when S3 rejects it, so callers never record an object that was not stored. */
export async function putImage(key: string, bytes: Uint8Array, mimeType: string): Promise<void> {
  const { client, bucket } = s3();
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: bytes,
      ContentType: mimeType,
      ContentLength: bytes.length,
      CacheControl: 'private, max-age=31536000, immutable',
      ServerSideEncryption: 'AES256',
    }),
  );
}

/** Best-effort removal of a replaced or deleted image; failures are logged, never thrown. */
export async function deleteImage(key: string | null | undefined): Promise<void> {
  if (!key || !isS3Configured()) return;
  try {
    const { client, bucket } = s3();
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  } catch (error) {
    console.warn('S3 delete failed for', key, error);
  }
}

/** A signed GET URL for a private object, valid for SIGNED_URL_SECONDS. */
export async function signedImageUrl(key: string): Promise<string> {
  const { client, bucket } = s3();
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: SIGNED_URL_SECONDS });
}

/** 302 to a signed URL for `key` (call only after the request has passed its access checks). */
export async function redirectToImage(key: string, extraHeaders: Record<string, string> = {}): Promise<Response> {
  return new Response(null, {
    status: 302,
    headers: { Location: await signedImageUrl(key), 'Cache-Control': SIGNED_REDIRECT_CACHE, ...extraHeaders },
  });
}
