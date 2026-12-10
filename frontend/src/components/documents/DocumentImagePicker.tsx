'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, X } from 'lucide-react';
import { ACCEPT_ATTRIBUTE } from '@/lib/document-images/rules.mjs';
import { IMAGE_LIMIT_HINT, releaseStaged, stageFiles, type StagedImage } from '@/lib/document-images/client';

interface Props {
  staged: StagedImage[];
  onChange: (next: StagedImage[]) => void;
  /** Images already saved on the document (counts toward the limit). */
  existingCount: number;
  disabled?: boolean;
  /**
   * "buttons" (default): two labelled buttons, Capture Photo and Upload Image.
   * "camera": one camera icon; the user then chooses Take photo or Choose from device.
   */
  mode?: 'buttons' | 'camera';
}

/**
 * Lets a user pick images before a document is saved. Nothing is uploaded here; the form uploads the staged files
 * after the document itself has been created.
 */
export function DocumentImagePicker({ staged, onChange, existingCount, disabled = false, mode = 'buttons' }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const captureRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  // Closes the camera menu when the user clicks anywhere else.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  const add = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const result = stageFiles(Array.from(files), existingCount + staged.length);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onChange([...staged, ...result.staged]);
  };

  const remove = (key: string) => {
    const gone = staged.find((s) => s.key === key);
    if (gone) releaseStaged([gone]);
    onChange(staged.filter((s) => s.key !== key));
  };

  const captureInput = (
    <input
      ref={captureRef}
      type="file"
      accept={ACCEPT_ATTRIBUTE}
      capture="environment"
      className="sr-only"
      disabled={disabled}
      onChange={(e) => {
        add(e.target.files);
        e.target.value = '';
      }}
    />
  );
  const uploadInput = (
    <input
      ref={uploadRef}
      type="file"
      accept={ACCEPT_ATTRIBUTE}
      multiple
      className="sr-only"
      disabled={disabled}
      onChange={(e) => {
        add(e.target.files);
        e.target.value = '';
      }}
    />
  );

  return (
    <div className="space-y-3">
      {mode === 'camera' ? (
        <div ref={wrapRef} className="relative inline-block">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            disabled={disabled}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Add production sheet images"
            title="Add images"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-brand-700 text-white shadow-sm hover:bg-brand-800 disabled:opacity-50"
          >
            <Camera className="h-5 w-5" aria-hidden="true" />
          </button>
          {menuOpen && (
            <div role="menu" className="absolute left-0 z-20 mt-2 w-56 overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-lg">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  captureRef.current?.click();
                }}
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold text-neutral-800 hover:bg-brand-50"
              >
                <Camera className="h-4 w-4 text-brand-700" aria-hidden="true" />
                Take photo
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  uploadRef.current?.click();
                }}
                className="flex w-full items-center gap-2 border-t border-neutral-100 px-3 py-2.5 text-left text-sm font-semibold text-neutral-800 hover:bg-brand-50"
              >
                <ImagePlus className="h-4 w-4 text-brand-700" aria-hidden="true" />
                Choose from device
              </button>
            </div>
          )}
          {captureInput}
          {uploadInput}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-800">
            <Camera className="h-4 w-4" aria-hidden="true" />
            Capture Photo
            {captureInput}
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-brand-300 bg-white px-3 py-2 text-sm font-semibold text-brand-800 hover:bg-brand-50">
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            Upload Image
            {uploadInput}
          </label>
        </div>
      )}
      <p className="text-xs text-slate-500">{IMAGE_LIMIT_HINT}</p>

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}

      {staged.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {staged.map((s) => (
            <div key={s.key} className="relative min-w-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.previewUrl} alt={`Preview of ${s.file.name}`} className="h-24 w-full rounded-md object-cover" />
              <button
                type="button"
                onClick={() => remove(s.key)}
                disabled={disabled}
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
      )}
    </div>
  );
}
