/**
 * Browser-side helpers for document images. The server decides who may add, view or delete images and checks every
 * file; these helpers only pre-check files so mistakes are caught before any upload starts.
 */

import { MAX_IMAGE_BYTES, validateBatch, validateNewFile } from './rules.mjs';
import { prepareForUpload } from './prepare';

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

export const IMAGE_LIMIT_HINT = `JPG, PNG or WebP, up to ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB each. Large photos are resized automatically.`;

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

/** Sends one prepared file to the app server, reporting progress from 0 to 1. Resolves once the server has saved it. */
function sendFile(url: string, file: File, onProgress: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      let body: { error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText || '{}');
      } catch {
        body = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(body.error || `The image could not be saved (error ${xhr.status}). Try again.`));
    };
    xhr.onerror = () => reject(new Error('Network error while uploading. Check the connection and try again.'));
    xhr.ontimeout = () => reject(new Error('The upload timed out. Check the connection and try again.'));
    xhr.timeout = 120_000;
    const form = new FormData();
    form.append('file', file, file.name);
    xhr.send(form);
  });
}

/**
 * Uploads files to a Production Sheet or Challan that already exists. Each photo is shrunk if it is too large, then
 * sent through the app server, which stores it privately and writes its row in one step. A failure on one file does
 * not stop the others; the failures are returned so the caller can show them and keep those files for a retry.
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
  const url = `/api/documents/${kind}/${encodeURIComponent(id)}/images/upload`;
  let saved = 0;
  const failures: UploadFailure[] = [];
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    try {
      const ready = await prepareForUpload(file);
      await sendFile(url, ready, (fraction) => onProgress?.(Math.round(((index + fraction) / files.length) * 100)));
      saved++;
    } catch (err) {
      failures.push({ index, fileName: file.name, error: err instanceof Error ? err.message : 'The upload failed. Try again.' });
    }
    onProgress?.(Math.round(((index + 1) / files.length) * 100));
  }
  return { saved, failures };
}
