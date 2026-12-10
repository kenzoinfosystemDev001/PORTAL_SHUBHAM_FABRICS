/**
 * Keeps base64 design photos out of JSON responses. A photo stored inline (a data: URL) is replaced by the
 * URL of /api/programs/:id/photo, which serves the image. Stored https URLs pass through unchanged.
 * Used by responses that carry a Production Sheet (the documents view), so one sheet with large photos
 * cannot push the response past the hosting platform's size limit.
 */

const PHOTO_KINDS = { wilcomDesignPhoto: 'wilcom', baseDesignPhoto: 'base' };

/** The URL a photo column should be sent as. */
export function photoUrlFor(id, kind, value, updatedAt) {
  if (!value) return value;
  if (!String(value).startsWith('data:')) return value;
  const version = updatedAt ? new Date(updatedAt).getTime() : 0;
  return `/api/programs/${id}/photo?kind=${kind}&v=${version}`;
}

const ENTRY_PHOTO_KEYS = ['photoUrl', 'photo', 'imageUrl', 'image'];

/** The URL of one Wilcom design's artwork (wilcomEntries[index]), served by /api/programs/:id/photo. */
export function entryPhotoUrl(id, index, updatedAt) {
  const version = updatedAt ? new Date(updatedAt).getTime() : 0;
  return `/api/programs/${id}/photo?kind=entry&index=${index}&v=${version}`;
}

/**
 * metadataJson with every inline image removed. The Wilcom and base photo keys become photo URLs; each Wilcom
 * design's inline artwork becomes its own photo URL (so the Wilcom modal still shows it); any other data: string
 * becomes null. Non-image metadata (sub-styles, grids, notes) is kept exactly as stored.
 * Returns '' when there is no metadata or it is not valid JSON.
 */
export function stripInlinePhotos(metadataJson, id, updatedAt) {
  if (!metadataJson) return '';
  let parsed;
  try {
    parsed = typeof metadataJson === 'string' ? JSON.parse(metadataJson) : metadataJson;
  } catch {
    return '';
  }
  if (parsed && Array.isArray(parsed.wilcomEntries)) {
    parsed = {
      ...parsed,
      wilcomEntries: parsed.wilcomEntries.map((entry, index) => {
        if (!entry || typeof entry !== 'object') return entry;
        const out = { ...entry };
        for (const key of ENTRY_PHOTO_KEYS) {
          if (typeof out[key] === 'string' && out[key].startsWith('data:')) out[key] = entryPhotoUrl(id, index, updatedAt);
        }
        return out;
      }),
    };
  }
  const walk = (value, key) => {
    if (typeof value === 'string') {
      if (!value.startsWith('data:')) return value;
      const kind = PHOTO_KINDS[key];
      return kind ? photoUrlFor(id, kind, value, updatedAt) : null;
    }
    if (Array.isArray(value)) return value.map((item) => walk(item, key));
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) out[k] = walk(v, k);
      return out;
    }
    return value;
  };
  return JSON.stringify(walk(parsed, undefined));
}
