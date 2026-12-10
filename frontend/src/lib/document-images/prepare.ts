/**
 * Makes a picked photo small enough to send through the app server. Phone photos are often 3 to 8 MB, and the hosting
 * platform rejects request bodies above about 6 MB, so anything above the target is redrawn at a sensible size as a
 * JPEG. Smaller files are sent exactly as picked.
 */

import { MAX_PROXY_IMAGE_BYTES, RESIZE_MAX_SIDE_PX, RESIZE_START_QUALITY } from './rules.mjs';

/** Files at or below this size are sent unchanged. Kept under the proxy limit with room for the form overhead. */
export const TARGET_UPLOAD_BYTES = Math.floor(MAX_PROXY_IMAGE_BYTES * 0.85);
const MIN_QUALITY = 0.5;

const jpegName = (name: string) => {
  const base = name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9 ._-]+/g, '_').trim() || 'photo';
  return `${base}.jpg`;
};

async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      // Some browsers cannot decode through createImageBitmap; the element path below may still work.
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`"${file.name}" could not be read. Choose a JPG, PNG or WebP photo.`));
    };
    img.src = url;
  });
}

const sizeOf = (source: ImageBitmap | HTMLImageElement) =>
  source instanceof HTMLImageElement
    ? { width: source.naturalWidth, height: source.naturalHeight }
    : { width: source.width, height: source.height };

function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality));
}

/**
 * Returns the file unchanged when it is small enough, otherwise a JPEG redrawn to fit the upload limit. If the
 * redraw fails but the original already fits the server limit, the original is sent unchanged, so a photo is never
 * dropped just because this browser could not redraw it.
 */
export async function prepareForUpload(file: File): Promise<File> {
  if (file.size <= TARGET_UPLOAD_BYTES) return file;
  try {
    return await redrawForUpload(file);
  } catch (error) {
    if (file.size <= MAX_PROXY_IMAGE_BYTES) return file;
    throw error;
  }
}

async function redrawForUpload(file: File): Promise<File> {
  const source = await decode(file);
  try {
    const { width, height } = sizeOf(source);
    if (!width || !height) throw new Error(`"${file.name}" could not be read. Choose a JPG, PNG or WebP photo.`);

    const scale = Math.min(1, RESIZE_MAX_SIDE_PX / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This photo could not be prepared on this device. Try a smaller image.');
    // White behind transparent PNG areas, since JPEG has no transparency.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source as CanvasImageSource, 0, 0, canvas.width, canvas.height);

    let quality = RESIZE_START_QUALITY;
    let blob = await encode(canvas, quality);
    while (blob && blob.size > TARGET_UPLOAD_BYTES && quality > MIN_QUALITY) {
      quality = Math.max(MIN_QUALITY, Math.round((quality - 0.1) * 100) / 100);
      blob = await encode(canvas, quality);
    }
    if (!blob) throw new Error(`"${file.name}" could not be prepared. Try a smaller image.`);
    if (blob.size > MAX_PROXY_IMAGE_BYTES) {
      throw new Error(`"${file.name}" is still too large after resizing. Choose a smaller photo.`);
    }
    return new File([blob], jpegName(file.name), { type: 'image/jpeg' });
  } finally {
    if (typeof (source as ImageBitmap).close === 'function') (source as ImageBitmap).close();
  }
}
