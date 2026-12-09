'use client';

import React, { useState } from 'react';
import { Camera, ImagePlus, X } from 'lucide-react';
import { ACCEPT_ATTRIBUTE } from '@/lib/document-images/rules.mjs';
import { IMAGE_LIMIT_HINT, releaseStaged, stageFiles, type StagedImage } from '@/lib/document-images/client';

interface Props {
  staged: StagedImage[];
  onChange: (next: StagedImage[]) => void;
  /** Images already saved on the document (counts toward the limit). */
  existingCount: number;
  disabled?: boolean;
}

/**
 * Lets a user pick images before a document is saved. Nothing is uploaded here; the form uploads the staged files
 * after the document itself has been created.
 */
export function DocumentImagePicker({ staged, onChange, existingCount, disabled = false }: Props) {
  const [error, setError] = useState<string | null>(null);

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

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-800">
          <Camera className="h-4 w-4" aria-hidden="true" />
          Capture Photo
          <input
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
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-brand-300 bg-white px-3 py-2 text-sm font-semibold text-brand-800 hover:bg-brand-50">
          <ImagePlus className="h-4 w-4" aria-hidden="true" />
          Upload Image
          <input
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
        </label>
      </div>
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
