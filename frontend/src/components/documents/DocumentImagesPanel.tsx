'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Loader2, Printer, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react';
import {
  releaseStaged,
  uploadDocumentImages,
  type DocumentImageKind,
  type StagedImage,
} from '@/lib/document-images/client';
import { DocumentImagePicker } from './DocumentImagePicker';
import { printImage } from '@/lib/document-images/print';

/**
 * Photos and scans attached to one Production Sheet or Challan, shown on the detail page. The server decides who may
 * add, view or delete images; the panel only shows what the server allows.
 */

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

interface Props {
  kind: DocumentImageKind;
  id: string;
  title?: string;
}

const formatSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const formatWhen = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

export function DocumentImagesPanel({ kind, id, title }: Props) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [staged, setStaged] = useState<StagedImage[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [busyDelete, setBusyDelete] = useState<string | null>(null);
  const [printBlocked, setPrintBlocked] = useState<{ url: string; title: string } | null>(null);
  const uploading = useRef(false);
  const stagedRef = useRef<StagedImage[]>([]);
  stagedRef.current = staged;

  // Each load gets a number; only the newest one may update the panel. Without this, a slow response for the
  // previous document could arrive last and show its images under the current document.
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const res = await fetch(`/api/documents/${kind}/${encodeURIComponent(id)}/images`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (seq !== loadSeq.current) return;
      if (!res.ok) throw new Error(data.error || 'The images could not be loaded.');
      setListing(data as Listing);
      setLoadError(null);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setLoadError(err instanceof Error ? err.message : 'The images could not be loaded.');
    }
  }, [kind, id]);

  useEffect(() => {
    // Show nothing from the previous document while this one loads.
    setListing(null);
    setLoadError(null);
    setViewing(null);
    void load();
    return () => {
      loadSeq.current++;
    };
  }, [load]);

  // Release preview URLs when the panel is left.
  useEffect(() => () => releaseStaged(stagedRef.current), []);

  const upload = async () => {
    if (uploading.current || staged.length === 0) return;
    uploading.current = true;
    setError(null);
    setNotice(null);
    setProgress(0);
    const files = staged;
    try {
      const outcome = await uploadDocumentImages({ kind, id, files: files.map((s) => s.file), onProgress: setProgress });
      const failedIndexes = new Set(outcome.failures.map((f) => f.index));
      // Saved files leave the list; failed ones stay so they can be retried.
      releaseStaged(files.filter((_, i) => !failedIndexes.has(i)));
      setStaged(files.filter((_, i) => failedIndexes.has(i)));
      if (outcome.failures.length > 0) {
        setError(outcome.failures.map((f) => `"${f.fileName}": ${f.error}`).join(' '));
      }
      if (outcome.saved > 0) setNotice(outcome.saved === 1 ? 'Image saved.' : `${outcome.saved} images saved.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The upload failed. Try again.');
    } finally {
      uploading.current = false;
      setProgress(null);
      await load();
    }
  };

  const runPrint = (url: string, title: string) => {
    setPrintBlocked(null);
    const result = printImage(url, title);
    if (result === 'blocked') setPrintBlocked({ url, title });
    if (result === 'failed') setError(`"${title}" could not be opened for printing. Try the Download action instead.`);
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

  const busy = progress !== null;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby={`images-${kind}-${id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`images-${kind}-${id}`} className="text-sm font-bold uppercase tracking-wide text-slate-800">
          {heading}
        </h3>
        {listing && (
          <span className="text-xs font-semibold text-slate-500">
            {images.length} of {listing.maxImages} image{images.length === 1 ? '' : 's'}
            {' · '}
            {listing.maxImages - images.length > 0
              ? `${listing.maxImages - images.length} more can be added`
              : 'limit reached'}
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
          <DocumentImagePicker staged={staged} onChange={setStaged} existingCount={images.length} disabled={busy} />
          {staged.length > 0 && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-3">
              {busy && (
                <div className="space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress ?? 0}>
                    <div className="h-full bg-brand-600 transition-all" style={{ width: `${progress}%` }} />
                  </div>
                  <p className="text-xs text-slate-600">Uploading… {progress}%</p>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void upload()}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:cursor-wait disabled:opacity-60"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {busy ? 'Saving…' : `Save ${staged.length === 1 ? 'image' : `${staged.length} images`}`}
                </button>
                <button type="button" onClick={() => { releaseStaged(staged); setStaged([]); }} disabled={busy} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200 disabled:opacity-50">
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
      {printBlocked && (
        <div role="alert" className="mt-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">Your browser blocked the print window.</p>
          <p className="mt-1">
            Allow pop-ups for this site and try again, or open the image directly and print it from there.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => runPrint(printBlocked.url, printBlocked.title)}
              className="rounded bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
            >
              Try printing again
            </button>
            <a href={printBlocked.url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-brand-700 underline">
              Open image in a new tab
            </a>
            <button type="button" onClick={() => setPrintBlocked(null)} className="text-xs text-amber-900 underline">
              Dismiss
            </button>
          </div>
        </div>
      )}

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
                    <button
                      type="button"
                      onClick={() => runPrint(image.viewUrl, image.fileName)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                    >
                      <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                      Print
                    </button>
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
              <button type="button" onClick={() => runPrint(current.viewUrl, current.fileName)} className="rounded p-2 hover:bg-white/10" aria-label="Print image">
                <Printer className="h-5 w-5" aria-hidden="true" />
              </button>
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
