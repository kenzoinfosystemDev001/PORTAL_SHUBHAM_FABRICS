/**
 * Rules for images attached to a Production Sheet or a Challan. Pure functions only (no database, no S3), so the
 * same checks run on the server and are unit tested.
 */

export const DOCUMENT_KINDS = ['production-sheet', 'challan'];
export const DOCUMENT_TYPE = { 'production-sheet': 'PRODUCTION_SHEET', challan: 'CHALLAN' };

/** Most images one Production Sheet or Challan may hold, in total across all uploads. */
export const MAX_IMAGES_PER_DOCUMENT = 50;
/** Most images one upload request (one selection) may carry. Several requests may follow until the total is reached. */
export const MAX_IMAGES_PER_REQUEST = 10;

/** How many more images a document with `existingCount` images can take. Never negative. */
export function remainingImageCapacity(existingCount) {
  const count = Number.isFinite(Number(existingCount)) ? Math.max(0, Math.floor(Number(existingCount))) : 0;
  return Math.max(0, MAX_IMAGES_PER_DOCUMENT - count);
}
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/**
 * Largest file the server route accepts. Images travel through the app server (see server.ts), and the hosting
 * platform limits request bodies to about 6 MB, so the browser shrinks larger photos before sending them.
 */
export const MAX_PROXY_IMAGE_BYTES = 4 * 1024 * 1024;
/** Browser-side target for photos that are too large: the longest side and the JPEG quality to start from. */
export const RESIZE_MAX_SIDE_PX = 2400;
export const RESIZE_START_QUALITY = 0.85;
/** A signed upload URL is valid for this long; an upload not confirmed within the hour is cleaned up. */
export const UPLOAD_URL_SECONDS = 15 * 60;
export const PENDING_TTL_MS = 60 * 60 * 1000;

/** Accepted MIME types and the file extensions each one may carry. */
export const IMAGE_TYPES = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
};
export const ACCEPT_ATTRIBUTE = 'image/jpeg,image/png,image/webp';

const UUID_LIKE = /^[A-Za-z0-9-]{1,64}$/;

/** The real image type from the leading bytes. Null for anything that is not JPEG, PNG or WebP. */
export function sniffImageType(bytes) {
  if (!bytes || bytes.length < 3) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && // RIFF
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50 // WEBP
  ) {
    return 'image/webp';
  }
  return null;
}

/** A file name without folders and with only safe characters, ending in its real extension. */
export function safeFileName(name, mimeType) {
  const base = String(name || '')
    .split(/[\\/]/)
    .pop()
    .replace(/[^A-Za-z0-9 ._-]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  const fallback = `image.${(IMAGE_TYPES[mimeType] || ['bin'])[0]}`;
  return base && base !== '.' ? base : fallback;
}

/** Checks one file's declared name, type and size before any upload is allowed. */
export function validateNewFile({ fileName, mimeType, fileSize }) {
  if (typeof fileName !== 'string' || fileName.trim() === '' || fileName.length > 200) {
    return { ok: false, error: 'Each image needs a file name.' };
  }
  const extensions = IMAGE_TYPES[mimeType];
  if (!extensions) return { ok: false, error: 'Only JPG, PNG or WebP images can be attached.' };
  const extension = fileName.includes('.') ? fileName.split('.').pop().toLowerCase() : '';
  if (!extensions.includes(extension)) {
    return { ok: false, error: `"${safeFileName(fileName, mimeType)}" does not have a ${extensions.join(' or ')} extension.` };
  }
  if (!Number.isInteger(fileSize) || fileSize <= 0) return { ok: false, error: `"${safeFileName(fileName, mimeType)}" is empty.` };
  if (fileSize > MAX_IMAGE_BYTES) {
    return { ok: false, error: `"${safeFileName(fileName, mimeType)}" is larger than ${MAX_IMAGE_BYTES / (1024 * 1024)} MB.` };
  }
  return { ok: true };
}

/** Checks a whole upload request: how many files, and whether the document still has room. */
export function validateBatch(files, existingCount) {
  if (!Array.isArray(files) || files.length === 0) return { ok: false, error: 'Choose at least one image.' };
  if (files.length > MAX_IMAGES_PER_REQUEST) {
    return { ok: false, error: `Upload at most ${MAX_IMAGES_PER_REQUEST} images at a time.` };
  }
  if (existingCount + files.length > MAX_IMAGES_PER_DOCUMENT) {
    const room = Math.max(0, MAX_IMAGES_PER_DOCUMENT - existingCount);
    return {
      ok: false,
      error: room === 0
        ? `This document already has ${MAX_IMAGES_PER_DOCUMENT} images, the limit.`
        : `Only ${room} more image${room === 1 ? '' : 's'} can be added to this document.`,
    };
  }
  return { ok: true };
}

/** A private object key: one folder per document, one unguessable name per image. */
export function objectKey(kind, documentId, mimeType, uuid) {
  const type = DOCUMENT_TYPE[kind];
  if (!type) throw new Error('Unknown document kind.');
  if (!UUID_LIKE.test(String(documentId)) || !UUID_LIKE.test(String(uuid))) throw new Error('Invalid key part.');
  const extension = (IMAGE_TYPES[mimeType] || ['bin'])[0];
  return `document-images/${type}/${documentId}/${uuid}.${extension}`;
}

/** Name used when the image is downloaded. */
export function downloadName(fileName, mimeType) {
  return safeFileName(fileName, mimeType);
}

/** Checks the uploaded object after it reached S3: its size and its real type must match what was declared. */
export function verifyStoredObject({ declaredSize, declaredMime, storedSize, leadingBytes }) {
  if (storedSize !== declaredSize) return { ok: false, error: 'The uploaded file size does not match. Upload the image again.' };
  if (storedSize > MAX_IMAGE_BYTES) return { ok: false, error: 'The uploaded image is too large.' };
  const actual = sniffImageType(leadingBytes);
  if (actual !== declaredMime) return { ok: false, error: 'The uploaded file is not a valid image of the type chosen.' };
  return { ok: true };
}
