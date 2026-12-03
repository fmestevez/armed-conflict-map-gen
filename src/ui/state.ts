import { DEFAULT_GENERATION } from '../core/generate';
import type { GameMap, GenerationSettings, PrintSettings, RenderSettings } from '../core/types';

export const DEFAULT_RENDER: RenderSettings = {
  style: 'topographic',
  hexMm: 50,
  marginMm: 14,
  grid: 'ticks',
  gapMm: 2.4,
  gridOpacity: 0.85,
  texture: 0.7,
  naturalEdges: 1,
  roadWinding: 0.6,
  frameColor: '',
  roadColor: '',
  roadOutline: '',
  edgeCoords: true,
  coordFormat: 'A1',
  inHexCoords: false,
  terrainNames: true,
  benefitValues: false,
  cityNames: true,
  legend: 'right',
  title: 'Armed Conflict',
  subtitle: 'Custom map',
};

export const DEFAULT_PRINT: PrintSettings = {
  dpi: 300,
  bleedMm: 3,
  cropMarks: true,
  mode: 'single',
  paper: 'A3',
  paperMarginMm: 8,
  overlapMm: 8,
  panelCols: 2,
  panelRows: 2,
};

export interface SavedProject {
  version: 1;
  gen: GenerationSettings;
  render: RenderSettings;
  print: PrintSettings;
  map: GameMap;
  edited: boolean;
}

const KEY = 'acmg:project:v1';

export function loadProject(): Partial<SavedProject> | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    return parseProject(raw);
  } catch {
    return null;
  }
}

export function saveProject(p: SavedProject) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage full or unavailable */
  }
}

export function parseProject(raw: string): Partial<SavedProject> {
  const p = JSON.parse(raw);
  if (!p || typeof p !== 'object') throw new Error('Not a map file');
  const out: Partial<SavedProject> = {};
  if (p.gen) out.gen = { ...DEFAULT_GENERATION, ...p.gen, mix: { ...DEFAULT_GENERATION.mix, ...(p.gen.mix ?? {}) } };
  if (p.render) out.render = { ...DEFAULT_RENDER, ...p.render };
  if (p.print) out.print = { ...DEFAULT_PRINT, ...p.print };
  if (p.map && validMap(p.map)) out.map = p.map;
  out.edited = !!p.edited;
  return out;
}

function validMap(m: GameMap): boolean {
  return (
    Number.isInteger(m.cols) &&
    Number.isInteger(m.rows) &&
    Array.isArray(m.terrain) &&
    m.terrain.length === m.cols * m.rows &&
    Array.isArray(m.variation) &&
    m.variation.length === m.terrain.length &&
    Array.isArray(m.roads) &&
    Array.isArray(m.cities)
  );
}
