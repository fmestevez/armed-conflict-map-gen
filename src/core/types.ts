export type Terrain = 'fields' | 'forest' | 'hills' | 'city' | 'water';

export const TERRAINS: Terrain[] = ['fields', 'forest', 'hills', 'city', 'water'];

/** Defender terrain benefit, from the rules. */
export const TERRAIN_BENEFIT: Record<Terrain, number> = {
  fields: 1,
  forest: 2,
  hills: 3,
  city: 4,
  water: 0,
};

export const TERRAIN_LABEL: Record<Terrain, string> = {
  fields: 'Fields',
  forest: 'Forest',
  hills: 'Hills',
  city: 'City',
  water: 'Water',
};

export type Orientation = 'flat' | 'pointy';
export type ArtStyle = 'plain' | 'topographic' | 'satellite';
export type GridStyle = 'gapped' | 'lines' | 'bold' | 'ticks' | 'shade';
export type CoordFormat = 'A1' | '0101' | '1,1' | 'A-01';
export type WaterMode = 'lakes' | 'coast' | 'scattered' | 'none';
export type LegendPos = 'none' | 'right' | 'bottom';

export interface GenerationSettings {
  seed: number;
  cols: number;
  rows: number;
  orientation: Orientation;
  /** Relative weights of the non-city terrain types. */
  mix: { fields: number; forest: number; hills: number; water: number };
  /** 0 = noisy, 1 = large uniform regions */
  clumping: number;
  waterMode: WaterMode;
  cityCount: number;
  /** Extra road links beyond a spanning tree, 0..1 */
  roadDensity: number;
  /** Dead-end side roads, 0..1 */
  roadSpurs: number;
  /** Pick the most balanced of several candidate city/road layouts */
  balanceAware: boolean;
  players: number;
}

export interface RenderSettings {
  style: ArtStyle;
  /** Hex width across flats, in millimetres. */
  hexMm: number;
  marginMm: number;
  grid: GridStyle;
  gapMm: number;
  gridOpacity: number;
  texture: number;
  /** 0..1 — terrain spills organically across hex borders (visual only). */
  naturalEdges: number;
  roadWinding: number;
  frameColor: string; // '' = style default
  roadColor: string; // '' = style default
  roadOutline: string; // '' = style default
  edgeCoords: boolean;
  coordFormat: CoordFormat;
  inHexCoords: boolean;
  terrainNames: boolean;
  benefitValues: boolean;
  cityNames: boolean;
  legend: LegendPos;
  title: string;
  subtitle: string;
}

export type PrintMode = 'single' | 'tiled' | 'panels';
export type PaperSize = 'A4' | 'A3' | 'Letter' | 'Tabloid' | 'SRA3';

export interface PrintSettings {
  dpi: number;
  bleedMm: number;
  cropMarks: boolean;
  mode: PrintMode;
  paper: PaperSize;
  paperMarginMm: number;
  overlapMm: number;
  panelCols: number;
  panelRows: number;
}

export interface City {
  hex: number;
  name: string;
}

/** The generated (and possibly hand-edited) map content. */
export interface GameMap {
  cols: number;
  rows: number;
  orientation: Orientation;
  /** Shift even columns (flat) / rows (pointy) instead of odd ones, as on the original board. */
  evenOffset?: boolean;
  terrain: Terrain[];
  /** Per-hex random value in [0,1), used for elevation variety and texture variation. */
  variation: number[];
  /** Road connections as "a-b" with a < b (hex indices). */
  roads: string[];
  cities: City[];
  seed: number;
}

export const roadKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
