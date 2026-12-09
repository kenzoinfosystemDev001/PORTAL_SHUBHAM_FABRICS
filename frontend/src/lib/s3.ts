import { randomUUID } from 'crypto';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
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

/**
 * A signed GET URL for a private object, valid for SIGNED_URL_SECONDS. With `downloadName`, S3 answers with an
 * attachment header, so the browser saves the file under that name.
 */
export async function signedImageUrl(key: string, options: { downloadName?: string } = {}): Promise<string> {
  const { client, bucket } = s3();
  const disposition = options.downloadName
    ? `attachment; filename="${options.downloadName.replace(/["\\]/g, '')}"`
    : undefined;
  return getSignedUrl(
    client,
    new GetObjectCommand({ Bucket: bucket, Key: key, ...(disposition ? { ResponseContentDisposition: disposition } : {}) }),
    { expiresIn: SIGNED_URL_SECONDS },
  );
}

/**
 * A signed PUT URL: the browser uploads the file straight to S3, so the image never passes through the app
 * server (whose request size is limited by the hosting platform). The Content-Type must match the upload.
 */
export async function presignedPutUrl(key: string, mimeType: string, expiresIn: number): Promise<string> {
  const { client, bucket } = s3();
  // Default bucket encryption (SSE-S3) applies to browser uploads, so no encryption header is signed here.
  return getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: mimeType }), { expiresIn });
}

/** Size and content type of a stored object, or null when it does not exist (yet). */
export async function headImage(key: string): Promise<{ size: number; contentType: string | null } | null> {
  const { client, bucket } = s3();
  try {
    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return { size: Number(head.ContentLength ?? -1), contentType: head.ContentType ?? null };
  } catch (error: any) {
    if (error?.name === 'NotFound' || error?.$metadata?.httpStatusCode === 404) return null;
    throw error;
  }
}

/** The first `count` bytes of a stored object (used to check its real file type). */
export async function readImageHead(key: string, count: number): Promise<Uint8Array> {
  const { client, bucket } = s3();
  const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=0-${count - 1}` }));
  const bytes = await response.Body?.transformToByteArray();
  return bytes ?? new Uint8Array(0);
}

/** 302 to a signed URL for `key` (call only after the request has passed its access checks). */
export async function redirectToImage(key: string, extraHeaders: Record<string, string> = {}): Promise<Response> {
  return new Response(null, {
    status: 302,
    headers: { Location: await signedImageUrl(key), 'Cache-Control': SIGNED_REDIRECT_CACHE, ...extraHeaders },
  });
}
