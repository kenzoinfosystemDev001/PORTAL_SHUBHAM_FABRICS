/**
 * Production Sheet data model, shared by the browser print/PDF view and the server Excel export.
 * Pure functions only (no browser or user access), so both produce the same figures.
 */

export interface SubStyleAverageRow {
  part: string;
  mtr: number | string;
}

export type SubStyleAverageUnit = 'MTR' | 'PCS';

export interface SubStyleAverage {
  name: string;
  /** Sum of the rows in meters ('' for a PCS section); the figure used for Total MTR everywhere. */
  average: number | string;
  /** Part / quantity rows entered under this section (sheets saved before rows existed have only `average`). */
  rows?: SubStyleAverageRow[];
  /** Unit of the rows' quantity; missing means MTR. PCS sections never count toward Total MTR. */
  unit?: SubStyleAverageUnit;
}

/** Units used by a set of sections; a sheet with no PCS sections reads as MTR only. */
export function getSubStyleUnits(subStyles: SubStyleAverage[]): { hasMtr: boolean; hasPcs: boolean } {
  const hasPcs = subStyles.some((s) => s.unit === 'PCS');
  const hasMtr = subStyles.some((s) => s.unit !== 'PCS');
  return { hasMtr: hasMtr || !hasPcs, hasPcs };
}

/** Total pieces across the PCS sections. */
export function getTotalPcsAverage(subStyles: SubStyleAverage[]): number {
  const sum = subStyles
    .filter((s) => s.unit === 'PCS')
    .reduce((acc, s) => acc + (sumSubStyleRowQuantities(s.rows) || 0), 0);
  return Math.round(sum * 100) / 100;
}

/** Sum of a section's row quantities in its own unit, or null when every row is blank. */
export function sumSubStyleRowQuantities(rows: SubStyleAverageRow[] | undefined): number | null {
  const filled = (rows || []).filter((row) => String(row.mtr ?? '').trim() !== '');
  if (filled.length === 0) return null;
  return Math.round(filled.reduce((acc: number, row) => acc + (Number(row.mtr) || 0), 0) * 100) / 100;
}

export interface ProductionGridItem {
  id?: string;
  color: string;
  pcs: number | string;
  mtr: number | string;
  subStyle?: string;
  subStyles?: string[];
  size?: string;
  sizes?: Record<string, string>;
  measurement?: string;
}

export function calculateSizeExpressionTotal(expression?: unknown): number | null {
  const value = String(expression || '').trim();
  if (!value || !/^(?:\d+(?:\.\d*)?|\.\d+)(?:\s*\+\s*(?:\d+(?:\.\d*)?|\.\d+))*$/.test(value)) {
    return null;
  }

  const total = value.split('+').reduce((sum, part) => sum + Number(part.trim()), 0);
  return Number.isFinite(total) ? total : null;
}

export function formatSizeExpressionTotal(total: number): string {
  return Number(total.toFixed(2)).toString();
}

export function calculateProductionMeasurementTotal(items: ProductionGridItem[]): number | null {
  let total = 0;
  let hasMeasurement = false;

  for (const row of items) {
    const subStyles = Array.isArray(row.subStyles) && row.subStyles.length > 0
      ? row.subStyles
      : row.subStyle
        ? String(row.subStyle).split(',').map((style) => style.trim()).filter(Boolean)
        : [];
    const expressions = subStyles.length > 0
      ? subStyles.map((style) => row.sizes?.[style] || '').filter((value) => String(value).trim())
      : [];
    if (expressions.length === 0 && String(row.size || row.sizes?.SIZE || '').trim()) {
      expressions.push(row.size || row.sizes?.SIZE || '');
    }

    if (expressions.length === 0) continue;

    let rowTotal = 0;
    for (const expression of expressions) {
      const expressionTotal = calculateSizeExpressionTotal(expression);
      if (expressionTotal === null) return null;
      rowTotal += expressionTotal;
    }

    total += rowTotal;
    hasMeasurement = true;
  }

  return hasMeasurement ? Math.round(total * 100) / 100 : null;
}

export interface SwatchItem {
  id?: string;
  name: string;
  color: string;
  isCustom?: boolean;
}

export const SWATCH_CLIP_PATH = 'polygon(0% 4%, 4% 0%, 8% 4%, 12% 0%, 16% 4%, 20% 0%, 24% 4%, 28% 0%, 32% 4%, 36% 0%, 40% 4%, 44% 0%, 48% 4%, 52% 0%, 56% 4%, 60% 0%, 64% 4%, 68% 0%, 72% 4%, 76% 0%, 80% 4%, 84% 0%, 88% 4%, 92% 0%, 96% 4%, 100% 0%, 96% 4%, 100% 8%, 96% 12%, 100% 16%, 96% 20%, 100% 24%, 96% 28%, 100% 32%, 96% 36%, 100% 40%, 96% 44%, 100% 48%, 96% 52%, 100% 56%, 96% 60%, 100% 64%, 96% 68%, 100% 72%, 96% 76%, 100% 80%, 96% 84%, 100% 88%, 96% 92%, 100% 96%, 96% 100%, 100% 96%, 96% 100%, 92% 96%, 88% 100%, 84% 96%, 80% 100%, 76% 96%, 72% 100%, 68% 96%, 64% 100%, 60% 96%, 56% 100%, 52% 96%, 48% 100%, 44% 96%, 40% 100%, 36% 96%, 32% 100%, 28% 96%, 24% 100%, 20% 96%, 16% 100%, 12% 96%, 8% 100%, 4% 96%, 0% 100%, 4% 96%, 0% 92%, 4% 88%, 0% 84%, 4% 80%, 0% 76%, 4% 72%, 0% 68%, 4% 64%, 0% 60%, 4% 56%, 0% 52%, 4% 48%, 0% 44%, 4% 40%, 0% 36%, 4% 32%, 0% 28%, 4% 24%, 0% 20%, 4% 16%, 0% 12%, 4% 8%, 0% 4%)';

export const FABRIC_COLOR_PALETTE: Record<string, string> = {
  camel: '#D4BAA1',
  khaki: '#C3B091',
  beige: '#D9C5B2',
  cream: '#FFFDD0',
  ivory: '#FFFFF0',
  white: '#F8FAFC',
  offwhite: '#FAF9F6',
  'off-white': '#FAF9F6',
  black: '#18181B',
  grey: '#6B7280',
  gray: '#6B7280',
  charcoal: '#374151',
  brown: '#5C4033',
  chocolate: '#3D2314',
  tan: '#D2B48C',
  fawn: '#C8A97E',
  navy: '#1E2530',
  'dark navy': '#161E2E',
  'navy blue': '#1E3A8A',
  blue: '#2563EB',
  'royal blue': '#1D4ED8',
  'sky blue': '#7DD3FC',
  cyan: '#06B6D4',
  teal: '#0D9488',
  turquoise: '#14B8A6',
  indigo: '#4338CA',
  sage: '#9BB19D',
  'dusty sage': '#9BB19D',
  'sage green': '#94A684',
  olive: '#888448',
  'olive mustard': '#857F43',
  'olive green': '#556B2F',
  green: '#15803D',
  'bottle green': '#0F4D2A',
  'dark green': '#0B3D20',
  mint: '#A7F3D0',
  emerald: '#059669',
  pista: '#A2C579',
  mehndi: '#606C38',
  red: '#DC2626',
  maroon: '#6B1124',
  wine: '#5B172B',
  burgundy: '#5B172B',
  pink: '#F472B6',
  'baby pink': '#FBCFE8',
  'dusty rose': '#C98B96',
  peach: '#FDBA74',
  coral: '#FB7185',
  magenta: '#BE185D',
  purple: '#7E22CE',
  violet: '#6D28D9',
  lavender: '#C084FC',
  plum: '#4A154B',
  yellow: '#EAB308',
  mustard: '#CA8A04',
  gold: '#D97706',
  orange: '#EA580C',
  rust: '#B45309',
  copper: '#B87333',
  lemon: '#FEF08A',
};

export function getSwatchColorHex(name?: string, fallback?: string): string {
  if (!name || !name.trim()) return fallback || '#CBD5E1';
  const clean = name.trim().toLowerCase();
  if (FABRIC_COLOR_PALETTE[clean]) return FABRIC_COLOR_PALETTE[clean];

  for (const [key, hex] of Object.entries(FABRIC_COLOR_PALETTE)) {
    if (clean.includes(key) || key.includes(clean)) {
      return hex;
    }
  }

  if (fallback) return fallback;

  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = clean.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash % 360);
  return `hsl(${hue}, 40%, 55%)`;
}

export type GarmentCategory = 'TOP' | 'BOTTOM' | 'DUPATTA' | 'OTHER' | (string & {});

export function programMeta(program: any): any {
  if (!program?.metadataJson) return null;
  try {
    return typeof program.metadataJson === 'string' ? JSON.parse(program.metadataJson) : program.metadataJson;
  } catch {
    return null;
  }
}

/**
 * The Production Sheets of one production, in the order they were created: the components
 * Programming forwarded to the floor (any number: TOP, BOTTOM, DUPATTA, custom styles). Older
 * records without a forwarding list use their enabled components; a production with no component
 * data is the single TOP sheet. `withUnforwarded` adds enabled sheets that were not forwarded.
 */
export function productionSheetCategories(program: any, { withUnforwarded = false } = {}): GarmentCategory[] {
  const meta = programMeta(program);
  const components = meta?.components && typeof meta.components === 'object' ? meta.components : null;
  if (!components || Object.keys(components).length === 0) return ['TOP'];
  const enabled = Object.keys(components).filter((k) => components[k]?.enabled !== false);
  const list: string[] | null = Array.isArray(meta.forwardedComponents) ? meta.forwardedComponents : null;
  const forwarded = enabled.filter((k) => (list ? list.includes(k) : components[k]?.forwarded !== false));
  const base = forwarded.length > 0 ? forwarded : enabled;
  const all = withUnforwarded ? [...base, ...enabled.filter((k) => !base.includes(k))] : base;
  return all.length > 0 ? all : ['TOP'];
}

/** The sheets the signed-in user may open: forwarded ones, plus unforwarded drafts for Programming and Admin. */

export function escapeHtmlText(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}

export interface ComponentSheetData {
  enabled: boolean;
  forwarded: boolean;
  category: GarmentCategory;
  styleName: string;
  pattern?: string;
  fabricName: string;
  fabricWidth: string;
  subStyles: SubStyleAverage[];
  productionGrid: ProductionGridItem[];
  swatches?: SwatchItem[];
  note?: string;
  /** Fabric quantity requested alongside the note; either, both or neither may be filled. */
  noteQtyMtr?: number | string;
  noteQtyPcs?: number | string;
  /** Unit chosen for the note quantity; the value itself is stored in noteQtyMtr or noteQtyPcs. */
  noteQtyUnit?: string;
  remarks?: string;
  totalMtrAverage?: number;
  totalPieces?: number;
  totalFabricMeters?: number;
}

export const DEFAULT_SUB_STYLES: SubStyleAverage[] = [
  { name: 'FRONT', average: '' },
  { name: 'BACK', average: '' },
  { name: 'SLEEVE', average: '' },
  { name: 'COLLAR', average: '' },
  { name: 'GHERA', average: '' },
  { name: 'PATTI', average: '' },
];

export const DEFAULT_BOTTOM_SUB_STYLES: SubStyleAverage[] = [
  { name: 'FRONT', average: '' },
  { name: 'BACK', average: '' },
  { name: 'BELT', average: '' },
  { name: 'POCKET', average: '' },
  { name: 'BOTTOM', average: '' },
  { name: 'PATTI', average: '' },
];

export const DEFAULT_DUPATTA_SUB_STYLES: SubStyleAverage[] = [
  { name: 'BODY', average: '' },
  { name: 'PALLU', average: '' },
  { name: 'BORDER', average: '' },
  { name: 'CORNER', average: '' },
  { name: 'LACE', average: '' },
  { name: 'TASSEL', average: '' },
];

export function getDefaultSubStylesForCategory(category: GarmentCategory): SubStyleAverage[] {
  if (category === 'BOTTOM') return DEFAULT_BOTTOM_SUB_STYLES.map(s => ({ ...s }));
  if (category === 'DUPATTA') return DEFAULT_DUPATTA_SUB_STYLES.map(s => ({ ...s }));
  return DEFAULT_SUB_STYLES.map(s => ({ ...s }));
}

/** Fabric width is entered in inches: a plain number reads "58 inch"; text that already names its unit stays as typed. */
export function widthInInches(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  return /^\d+(\.\d+)?$/.test(raw) ? `${raw} inch` : raw;
}

export function extractSubStylesAndGrid(program: any, category: GarmentCategory = 'TOP'): {
  subStylesWithAverages: SubStyleAverage[];
  productionGrid: ProductionGridItem[];
  swatches: SwatchItem[];
  topName: string;
  pattern: string;
  serialNoCounter: string;
  noteText: string;
  noteQtyMtr: string;
  noteQtyPcs: string;
  remarksText: string;
  totalMtrAverage: number;
  clientCode?: string;
  fabricName: string;
  fabricWidth: string;
  category: GarmentCategory;
  allComponents?: Record<GarmentCategory, ComponentSheetData>;
  forwardedComponents: string[];
  isEnabled: boolean;
  isForwarded: boolean;
} {
  let subStylesWithAverages: SubStyleAverage[] = [];
  let productionGrid: ProductionGridItem[] = [];
  let swatches: SwatchItem[] = [];
  let topName = program.topName || program.mainStyle || program.styleCode || '';
  let pattern = program.pattern || '';
  let serialNoCounter = program.serialNoCounter || '';
  let noteText = program.note || program.comments || '';
  let noteQtyMtr = '';
  let noteQtyPcs = '';
  let remarksText = program.remarks || '';
  let clientCode = program.clientCode || '';
  let fabricName = program.fabricName || program.fabric || (program.fabrics?.[0]?.fabricName) || '';
  let fabricWidth = program.fabricWidth || (program.fabricWidthInches ? String(program.fabricWidthInches) : '') || '';
  let allComponents: Record<string, ComponentSheetData> | undefined;
  let forwardedComponents: string[] = ['TOP'];
  let isEnabled = true;
  let isForwarded = true;

  if (program.metadataJson) {
    try {
      const meta = typeof program.metadataJson === 'string' ? JSON.parse(program.metadataJson) : program.metadataJson;
      if (meta?.components) {
        allComponents = meta.components;
      }
      if (Array.isArray(meta?.forwardedComponents)) {
        forwardedComponents = meta.forwardedComponents;
      }
      if (meta?.clientCode) clientCode = meta.clientCode;
      if (meta?.serialNoCounter) serialNoCounter = meta.serialNoCounter;

      const comp = meta?.components?.[category];
      if (comp) {
        isEnabled = comp.enabled !== false;
        isForwarded = comp.forwarded !== false || forwardedComponents.includes(category);
        if (comp.styleName) topName = comp.styleName;
        if (comp.pattern) pattern = comp.pattern;
        if (comp.fabricName) fabricName = comp.fabricName;
        if (comp.fabricWidth) fabricWidth = comp.fabricWidth;
        if (Array.isArray(comp.subStyles) && comp.subStyles.length > 0) {
          subStylesWithAverages = comp.subStyles;
        }
        if (Array.isArray(comp.productionGrid) && comp.productionGrid.length > 0) {
          productionGrid = comp.productionGrid;
        }
        if (Array.isArray(comp.swatches) && comp.swatches.length > 0) {
          swatches = comp.swatches;
        }
        if (comp.note) noteText = comp.note;
        if (comp.noteQtyMtr !== undefined && comp.noteQtyMtr !== null) noteQtyMtr = String(comp.noteQtyMtr).trim();
        if (comp.noteQtyPcs !== undefined && comp.noteQtyPcs !== null) noteQtyPcs = String(comp.noteQtyPcs).trim();
        if (comp.remarks) remarksText = comp.remarks;
      } else {
        // Fallback for single sheet legacy metadata
        if (Array.isArray(meta?.subStylesWithAverages) && meta.subStylesWithAverages.length > 0) {
          subStylesWithAverages = meta.subStylesWithAverages;
        }
        if (Array.isArray(meta?.productionGrid) && meta.productionGrid.length > 0) {
          productionGrid = meta.productionGrid;
        }
        if (Array.isArray(meta?.swatches) && meta.swatches.length > 0) {
          swatches = meta.swatches;
        }
        if (meta?.topName) topName = meta.topName;
        if (meta?.note) noteText = meta.note;
      }
    } catch {}
  }

  // Fallback for subStylesWithAverages if not found
  if (subStylesWithAverages.length === 0) {
    let rawSubStyles: string[] = Array.isArray(program.subStyles) ? program.subStyles : [];
    if (rawSubStyles.length === 0 && program.subStyle) {
      rawSubStyles = String(program.subStyle).split(',').map((s) => s.trim()).filter(Boolean);
    }
    if (rawSubStyles.length > 0) {
      const defaultAvg = Number(program.fabricAverage) ? Number(program.fabricAverage) / rawSubStyles.length : 0.25;
      subStylesWithAverages = rawSubStyles.map((s) => ({
        name: s.toUpperCase(),
        average: Math.round(defaultAvg * 100) / 100,
      }));
    } else {
      subStylesWithAverages = getDefaultSubStylesForCategory(category);
    }
  }

  // Calculate sum of averages
  const totalMtrAverage = Math.round(
    subStylesWithAverages.reduce((acc, it) => acc + (Number(it.average) || 0), 0) * 100
  ) / 100;

  // Fallback for productionGrid from program.items or colours
  if (productionGrid.length === 0) {
    let programItems: any[] = Array.isArray(program.items) ? program.items : [];
    if (programItems.length === 0 && program.metadataJson) {
      try {
        const meta = typeof program.metadataJson === 'string' ? JSON.parse(program.metadataJson) : program.metadataJson;
        if (Array.isArray(meta?.items)) programItems = meta.items;
      } catch {}
    }

    if (programItems.length > 0) {
      productionGrid = programItems.map((it, idx) => {
        // A legacy item goes in the column of its own unit; meters are never shown as pieces.
        const isMtr = String(it.unit || '').toUpperCase() === 'MTR';
        const pcs = isMtr ? 0 : Number(it.measurement) || 0;
        const mtr = it.mtr !== undefined && it.mtr !== '' ? it.mtr : isMtr ? Number(it.measurement) || '' : '';
        const sizes: Record<string, string> = {};
        for (const sub of subStylesWithAverages) {
          sizes[sub.name] = it.fabricWidth || 'Free';
        }
        return {
          id: `row-${idx}`,
          color: String(it.color || `Color ${idx + 1}`),
          pcs: pcs || '',
          mtr: mtr || '',
          sizes,
        };
      });
    } else if (Array.isArray(program.colours) && program.colours.length > 0) {
      productionGrid = program.colours.map((c: any, idx: number) => {
        const pcs = Number(c.targetQuantity) || 0;
        const mtr = c.mtr !== undefined && c.mtr !== '' ? c.mtr : '';
        const sizes: Record<string, string> = {};
        return {
          id: `row-${idx}`,
          color: String(c.colorName || `Color ${idx + 1}`),
          pcs: pcs || '',
          mtr: mtr || '',
          sizes,
        };
      });
    }
  }

  // Derive swatches dynamically from productionGrid colors
  if (swatches.length === 0 && productionGrid.length > 0) {
    const uniqueColors = Array.from(
      new Set(
        productionGrid
          .map((r) => (r.color || '').trim())
          .filter(Boolean)
      )
    );
    swatches = uniqueColors.map((colorName) => ({
      name: colorName,
      color: getSwatchColorHex(colorName),
    }));
  }

  return {
    subStylesWithAverages,
    productionGrid,
    swatches,
    topName,
    pattern,
    serialNoCounter,
    noteText,
    noteQtyMtr,
    noteQtyPcs,
    remarksText,
    totalMtrAverage,
    clientCode,
    fabricName,
    fabricWidth: widthInInches(fabricWidth),
    category,
    allComponents,
    forwardedComponents,
    isEnabled,
    isForwarded,
  };
}

