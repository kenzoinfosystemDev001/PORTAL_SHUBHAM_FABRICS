/**
 * Browser-side helpers for document images. The server decides who may add, view or delete images and checks every
 * file; these helpers only pre-check files so mistakes are caught before any upload starts.
 */

import { MAX_IMAGE_BYTES, MAX_IMAGES_PER_DOCUMENT, validateBatch, validateNewFile } from './rules.mjs';

export type DocumentImageKind = 'production-sheet' | 'challan';

export interface StagedImage {
  key: string;
  file: File;
  previewUrl: string;
}

export interface UploadFailure {
  /** Position of the file in the array passed to uploadDocumentImages. */
  index: number;
  fileName: string;
  error: string;
}

export interface UploadOutcome {
  saved: number;
  failures: UploadFailure[];
}

export const IMAGE_LIMIT_HINT = `JPG, PNG or WebP, up to ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB each, ${MAX_IMAGES_PER_DOCUMENT} images at most.`;

/** Checks picked files the same way the server does. Returns previews for the ones that pass. */
export function stageFiles(picked: File[], existingCount: number): { ok: true; staged: StagedImage[] } | { ok: false; error: string } {
  const batch = validateBatch(picked, existingCount);
  if (!batch.ok) return { ok: false, error: batch.error ?? 'These images cannot be added.' };
  for (const file of picked) {
    const check = validateNewFile({ fileName: file.name, mimeType: file.type, fileSize: file.size });
    if (!check.ok) return { ok: false, error: check.error ?? 'This image cannot be added.' };
  }
  return {
    ok: true,
    staged: picked.map((file) => ({ key: `${file.name}-${file.size}-${Math.random()}`, file, previewUrl: URL.createObjectURL(file) })),
  };
}

export function releaseStaged(items: StagedImage[]) {
  items.forEach((s) => URL.revokeObjectURL(s.previewUrl));
}

/** Sends one file to its signed S3 URL, reporting progress from 0 to 1. */
function sendToStorage(url: string, file: File, contentType: string, onProgress: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('The file could not be saved to storage. Try again.'));
    xhr.onerror = () => reject(new Error('Network error while uploading. Check the connection and try again.'));
    xhr.send(file);
  });
}

/**
 * Uploads files to a Production Sheet or Challan that already exists. Reserves one row per file on the server, sends
 * each file to private storage, then asks the server to confirm it. A failure on one file does not stop the others;
 * the failures are returned so the caller can show them and keep those files for a retry.
 * Throws only when the server refuses the whole batch (nothing was stored in that case).
 */
export async function uploadDocumentImages({
  kind,
  id,
  files,
  onProgress,
}: {
  kind: DocumentImageKind;
  id: string;
  files: File[];
  onProgress?: (percent: number) => void;
}): Promise<UploadOutcome> {
  const res = await fetch(`/api/documents/${kind}/${encodeURIComponent(id)}/images`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({ files: files.map((f) => ({ fileName: f.name, mimeType: f.type, fileSize: f.size })) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'The images could not be started.');
  if (!Array.isArray(data.uploads) || data.uploads.length !== files.length) {
    throw new Error('The server did not return upload addresses for every image. Try again.');
  }

  let saved = 0;
  const failures: UploadFailure[] = [];
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    const reserved = data.uploads[index];
    try {
      await sendToStorage(reserved.uploadUrl, file, reserved.contentType, (fraction) =>
        onProgress?.(Math.round(((index + fraction) / files.length) * 100)),
      );
      const confirm = await fetch(`/api/document-images/${reserved.imageId}/confirm`, { method: 'POST', cache: 'no-store' });
      const confirmed = await confirm.json().catch(() => ({}));
      if (!confirm.ok) throw new Error(confirmed.error || 'The file could not be saved.');
      saved++;
    } catch (err) {
      failures.push({ index, fileName: file.name, error: err instanceof Error ? err.message : 'The upload failed. Try again.' });
    }
    onProgress?.(Math.round(((index + 1) / files.length) * 100));
  }
  return { saved, failures };
}
