'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, Download, ImagePlus, Loader2, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react';
import {
  ACCEPT_ATTRIBUTE,
  MAX_IMAGES_PER_DOCUMENT,
  MAX_IMAGE_BYTES,
  validateBatch,
  validateNewFile,
} from '@/lib/document-images/rules.mjs';

/**
 * Photos and scans attached to one Production Sheet or Challan. The server decides who may add, view or delete
 * images; the panel only shows what the server allows. Uploads go straight to private S3 storage with a signed URL,
 * then the server checks each file and marks it saved.
 */

type DocumentKind = 'production-sheet' | 'challan';

interface ImageItem {
  id: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: string;
  uploadedBy: string | null;
  viewUrl: string;
  downloadUrl: string;
}

interface Listing {
  images: ImageItem[];
  maxImages: number;
  maxBytes: number;
  canUpload: boolean;
  canDelete: boolean;
  storageReady: boolean;
}

interface Staged {
  key: string;
  file: File;
  previewUrl: string;
}

interface Props {
  kind: DocumentKind;
  id: string;
  title?: string;
}

const formatSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const formatWhen = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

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

export function DocumentImagesPanel({ kind, id, title }: Props) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [staged, setStaged] = useState<Staged[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [busyDelete, setBusyDelete] = useState<string | null>(null);
  const uploading = useRef(false);
  const stagedRef = useRef<Staged[]>([]);
  stagedRef.current = staged;

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/documents/${kind}/${encodeURIComponent(id)}/images`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'The images could not be loaded.');
      setListing(data as Listing);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'The images could not be loaded.');
    }
  }, [kind, id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Release preview URLs when the panel is left.
  useEffect(() => () => stagedRef.current.forEach((s) => URL.revokeObjectURL(s.previewUrl)), []);

  const clearStaged = () => {
    setStaged((current) => {
      current.forEach((s) => URL.revokeObjectURL(s.previewUrl));
      return [];
    });
  };

  /** Adds the chosen files to the preview list after the same checks the server makes. */
  const choose = (files: FileList | null) => {
    if (!files || files.length === 0 || !listing) return;
    setError(null);
    setNotice(null);
    const picked = Array.from(files);
    const existing = (listing.images?.length ?? 0) + staged.length;
    const batch = validateBatch(picked, existing);
    if (!batch.ok) {
      setError(batch.error ?? 'These images cannot be added.');
      return;
    }
    for (const file of picked) {
      const check = validateNewFile({ fileName: file.name, mimeType: file.type, fileSize: file.size });
      if (!check.ok) {
        setError(check.error ?? 'This image cannot be added.');
        return;
      }
    }
    setStaged((current) => [
      ...current,
      ...picked.map((file) => ({ key: `${file.name}-${file.size}-${Math.random()}`, file, previewUrl: URL.createObjectURL(file) })),
    ]);
  };

  const removeStaged = (key: string) => {
    setStaged((current) => {
      const gone = current.find((s) => s.key === key);
      if (gone) URL.revokeObjectURL(gone.previewUrl);
      return current.filter((s) => s.key !== key);
    });
  };

  const upload = async () => {
    if (uploading.current || staged.length === 0) return;
    uploading.current = true;
    setError(null);
    setNotice(null);
    setProgress(0);
    const files = staged;
    try {
      const res = await fetch(`/api/documents/${kind}/${encodeURIComponent(id)}/images`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ files: files.map((s) => ({ fileName: s.file.name, mimeType: s.file.type, fileSize: s.file.size })) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'The upload could not be started.');

      for (let index = 0; index < files.length; index++) {
        const item = files[index];
        const reserved = data.uploads[index];
        await sendToStorage(reserved.uploadUrl, item.file, reserved.contentType, (fraction) =>
          setProgress(Math.round(((index + fraction) / files.length) * 100)),
        );
        const confirm = await fetch(`/api/document-images/${reserved.imageId}/confirm`, { method: 'POST', cache: 'no-store' });
        const confirmed = await confirm.json().catch(() => ({}));
        if (!confirm.ok) throw new Error(confirmed.error || `"${item.file.name}" could not be saved.`);
      }
      clearStaged();
      setNotice(files.length === 1 ? 'Image saved.' : `${files.length} images saved.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The upload failed. Try again.');
    } finally {
      uploading.current = false;
      setProgress(null);
      await load();
    }
  };

  const remove = async (image: ImageItem) => {
    if (!window.confirm(`Delete "${image.fileName}"? This cannot be undone.`)) return;
    setBusyDelete(image.id);
    setError(null);
    try {
      const res = await fetch(`/api/document-images/${image.id}`, { method: 'DELETE', cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'The image could not be deleted.');
      setViewing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The image could not be deleted.');
    } finally {
      setBusyDelete(null);
    }
  };

  const images = listing?.images ?? [];
  const heading = title ?? (kind === 'production-sheet' ? 'Production Sheet Images' : 'Challan Images');
  const current = viewing !== null ? images[viewing] : null;

  useEffect(() => {
    if (viewing === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setViewing(null);
        setZoomed(false);
      } else if (event.key === 'ArrowLeft') {
        setViewing((i) => (i !== null && i > 0 ? i - 1 : i));
        setZoomed(false);
      } else if (event.key === 'ArrowRight') {
        setViewing((i) => (i !== null && i < images.length - 1 ? i + 1 : i));
        setZoomed(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewing, images.length]);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby={`images-${kind}-${id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`images-${kind}-${id}`} className="text-sm font-bold uppercase tracking-wide text-slate-800">
          {heading}
        </h3>
        {listing && (
          <span className="text-xs font-semibold text-slate-500">
            {images.length} of {listing.maxImages} image{images.length === 1 ? '' : 's'}
          </span>
        )}
      </div>

      {loadError && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {loadError}{' '}
          <button type="button" onClick={() => void load()} className="font-semibold underline">
            Try again
          </button>
        </p>
      )}

      {listing && listing.storageReady === false && (
        <p className="mt-2 text-xs text-amber-700">Image storage is not set up on this server yet, so images cannot be added.</p>
      )}

      {listing?.canUpload && listing.storageReady && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-800">
              <Camera className="h-4 w-4" aria-hidden="true" />
              Capture Photo
              <input
                type="file"
                accept={ACCEPT_ATTRIBUTE}
                capture="environment"
                className="sr-only"
                disabled={uploading.current || progress !== null}
                onChange={(e) => {
                  choose(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-brand-300 bg-white px-3 py-2 text-sm font-semibold text-brand-800 hover:bg-brand-50">
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              Upload Image
              <input
                type="file"
                accept={ACCEPT_ATTRIBUTE}
                multiple
                className="sr-only"
                disabled={uploading.current || progress !== null}
                onChange={(e) => {
                  choose(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <p className="text-xs text-slate-500">
            JPG, PNG or WebP, up to {Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB each, {MAX_IMAGES_PER_DOCUMENT} images at most.
          </p>

          {staged.length > 0 && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-3">
              <p className="text-xs font-semibold text-slate-700">Ready to save ({staged.length})</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {staged.map((s) => (
                  <div key={s.key} className="relative min-w-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={s.previewUrl} alt={`Preview of ${s.file.name}`} className="h-24 w-full rounded-md object-cover" />
                    <button
                      type="button"
                      onClick={() => removeStaged(s.key)}
                      disabled={progress !== null}
                      className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-slate-700 shadow hover:text-red-700 disabled:opacity-50"
                      aria-label={`Remove ${s.file.name}`}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <p className="mt-1 truncate text-[11px] text-slate-600" title={s.file.name}>
                      {s.file.name}
                    </p>
                  </div>
                ))}
              </div>
              {progress !== null && (
                <div className="space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                    <div className="h-full bg-brand-600 transition-all" style={{ width: `${progress}%` }} />
                  </div>
                  <p className="text-xs text-slate-600">Uploading… {progress}%</p>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void upload()}
                  disabled={progress !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:cursor-wait disabled:opacity-60"
                >
                  {progress !== null && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {progress !== null ? 'Saving…' : `Save ${staged.length === 1 ? 'image' : `${staged.length} images`}`}
                </button>
                <button type="button" onClick={clearStaged} disabled={progress !== null} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200 disabled:opacity-50">
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && <p className="mt-2 text-sm text-emerald-700">{notice}</p>}

      <div className="mt-4">
        {!listing && !loadError && <p className="text-sm text-slate-500">Loading images…</p>}
        {listing && images.length === 0 && <p className="text-sm text-slate-500">No images attached yet.</p>}
        {images.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {images.map((image, index) => (
              <li key={image.id} className="min-w-0 overflow-hidden rounded-lg border border-slate-200">
                <button type="button" onClick={() => { setViewing(index); setZoomed(false); }} className="block w-full" aria-label={`View ${image.fileName}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image.viewUrl} alt={image.fileName} loading="lazy" className="h-28 w-full object-cover" />
                </button>
                <div className="space-y-1 p-2">
                  <p className="truncate text-xs font-semibold text-slate-800" title={image.fileName}>{image.fileName}</p>
                  <p className="truncate text-[11px] text-slate-500">
                    {formatWhen(image.uploadedAt)}
                    {image.uploadedBy ? ` · ${image.uploadedBy}` : ''}
                  </p>
                  <p className="text-[11px] text-slate-500">{formatSize(image.fileSize)}</p>
                  <div className="flex items-center gap-2 pt-1">
                    <a href={image.downloadUrl} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline">
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Download
                    </a>
                    {listing?.canDelete && (
                      <button
                        type="button"
                        onClick={() => void remove(image)}
                        disabled={busyDelete === image.id}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:underline disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {current && viewing !== null && (
        <div role="dialog" aria-modal="true" aria-label={current.fileName} className="fixed inset-0 z-50 flex flex-col bg-black/90">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-white">
            <p className="min-w-0 truncate text-sm">
              {viewing + 1} / {images.length} · {current.fileName}
            </p>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setZoomed((z) => !z)} className="rounded p-2 hover:bg-white/10" aria-label={zoomed ? 'Zoom out' : 'Zoom in'}>
                {zoomed ? <ZoomOut className="h-5 w-5" aria-hidden="true" /> : <ZoomIn className="h-5 w-5" aria-hidden="true" />}
              </button>
              <a href={current.downloadUrl} className="rounded p-2 hover:bg-white/10" aria-label="Download original">
                <Download className="h-5 w-5" aria-hidden="true" />
              </a>
              {listing?.canDelete && (
                <button type="button" onClick={() => void remove(current)} className="rounded p-2 hover:bg-white/10" aria-label="Delete image">
                  <Trash2 className="h-5 w-5" aria-hidden="true" />
                </button>
              )}
              <button type="button" onClick={() => { setViewing(null); setZoomed(false); }} className="rounded p-2 hover:bg-white/10" aria-label="Close">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto">
            {viewing > 0 && (
              <button type="button" onClick={() => { setViewing(viewing - 1); setZoomed(false); }} className="absolute left-2 z-10 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Previous image">
                <ChevronLeft className="h-6 w-6" aria-hidden="true" />
              </button>
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={current.viewUrl}
              alt={current.fileName}
              onClick={() => setZoomed((z) => !z)}
              className={zoomed ? 'max-w-none cursor-zoom-out' : 'max-h-full max-w-full cursor-zoom-in object-contain'}
              style={zoomed ? { width: '200%' } : undefined}
            />
            {viewing < images.length - 1 && (
              <button type="button" onClick={() => { setViewing(viewing + 1); setZoomed(false); }} className="absolute right-2 z-10 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Next image">
                <ChevronRight className="h-6 w-6" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
