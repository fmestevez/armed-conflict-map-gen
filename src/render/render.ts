import type { GameMap, RenderSettings } from '../core/types';
import { drawVectors, frameColor } from './draw';
import type { Layout, Rect } from './layout';
import { hexToRgb } from './palette';
import { getPool } from './pool';
import { TERRAIN_CODE, type RasterSceneData } from './raster';

export function sceneData(map: GameMap, L: Layout, rs: RenderSettings): RasterSceneData {
  return {
    cols: map.cols,
    rows: map.rows,
    orientation: map.orientation,
    evenOffset: !!map.evenOffset,
    hexMm: rs.hexMm,
    ox: L.ox,
    oy: L.oy,
    boardW: L.board.w,
    boardH: L.board.h,
    terrain: Uint8Array.from(map.terrain.map((t) => TERRAIN_CODE[t])),
    variation: Float32Array.from(map.variation),
    style: rs.style,
    grid: rs.grid,
    gapMm: rs.gapMm,
    texture: rs.texture,
    natural: rs.naturalEdges,
    roads: Int32Array.from(map.roads.flatMap((k) => k.split('-').map(Number))),
    frame: hexToRgb(frameColor(rs)),
    seed: map.seed,
  };
}

let fontsReady: Promise<void> | null = null;
export function ensureFonts(): Promise<void> {
  if (!fontsReady) {
    const specs = [
      '400 20px "Special Elite"',
      '400 20px "EB Garamond"',
      '700 20px "EB Garamond"',
      '400 20px "Roboto Condensed"',
      '700 20px "Roboto Condensed"',
    ];
    fontsReady = Promise.all(specs.map((s) => document.fonts.load(s).catch(() => []))).then(() => undefined);
  }
  return fontsReady;
}

export interface RenderOptions {
  /** Called with 0..1 */
  onProgress?: (p: number) => void;
  isCancelled?: () => boolean;
  /** Skip the vector layer (for debugging). */
  rasterOnly?: boolean;
}

export class CancelledError extends Error {
  constructor() {
    super('cancelled');
  }
}

/**
 * Render a board region (in mm) at `ppm` pixels per mm into a canvas.
 * Pixel (0,0) corresponds to board point (region.x, region.y).
 */
export async function renderRegion(
  map: GameMap,
  rs: RenderSettings,
  L: Layout,
  region: Rect,
  ppm: number,
  opts: RenderOptions = {},
  canvas: HTMLCanvasElement = document.createElement('canvas'),
): Promise<HTMLCanvasElement> {
  await ensureFonts();
  const width = Math.max(1, Math.round(region.w * ppm));
  const height = Math.max(1, Math.round(region.h * ppm));
  const pool = getPool();
  pool.setScene(sceneData(map, L, rs));

  const img = new ImageData(width, height);
  const rowsPer = Math.max(16, Math.min(Math.ceil(height / (pool.size * 3)), Math.floor(600_000 / width)));
  const jobs: Promise<void>[] = [];
  let done = 0;
  for (let y = 0; y < height; y += rowsPer) {
    const h = Math.min(rowsPer, height - y);
    jobs.push(
      pool
        .render({ x0: region.x, y0: region.y + y / ppm, ppm, width, height: h })
        .then((px) => {
          img.data.set(px, y * width * 4);
          done += h;
          opts.onProgress?.(done / height);
        }),
    );
  }
  await Promise.all(jobs);
  if (opts.isCancelled?.()) throw new CancelledError();

  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.putImageData(img, 0, 0);
  if (!opts.rasterOnly) {
    ctx.setTransform(ppm, 0, 0, ppm, -region.x * ppm, -region.y * ppm);
    drawVectors(ctx, map, L, rs);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  return canvas;
}
