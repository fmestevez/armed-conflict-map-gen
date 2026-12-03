import { HexGeometry, HexGrid } from '../core/hex';
import type { GameMap, RenderSettings } from '../core/types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  grid: HexGrid;
  geo: HexGeometry;
  /** Board coordinate = grid coordinate + offset. */
  ox: number;
  oy: number;
  board: Rect;
  /** Area occupied by the hexes, in board coordinates. */
  gridRect: Rect;
  legend: Rect | null;
}

export function computeLayout(map: Pick<GameMap, 'cols' | 'rows' | 'orientation' | 'evenOffset'>, rs: RenderSettings): Layout {
  const grid = new HexGrid(map.cols, map.rows, map.orientation, !!map.evenOffset);
  const geo = new HexGeometry(grid, rs.hexMm);
  const labelSpace = rs.edgeCoords ? Math.max(5, rs.hexMm * 0.2) + 2 : 0;
  const m = Math.max(rs.marginMm, labelSpace + 2);
  const gw = geo.maxX - geo.minX;
  const gh = geo.maxY - geo.minY;

  let legend: Rect | null = null;
  let extraW = 0;
  let extraH = 0;
  if (rs.legend === 'right') {
    extraW = Math.max(55, rs.hexMm * 1.9);
    legend = { x: m + gw + Math.max(m * 0.6, 6), y: m, w: extraW, h: gh };
    extraW += Math.max(m * 0.6, 6);
  } else if (rs.legend === 'bottom') {
    extraH = Math.max(28, rs.hexMm * 0.95);
    legend = { x: m, y: m + gh + Math.max(m * 0.6, 6), w: gw, h: extraH };
    extraH += Math.max(m * 0.6, 6);
  }

  const board = { x: 0, y: 0, w: gw + 2 * m + extraW, h: gh + 2 * m + extraH };
  return {
    grid,
    geo,
    ox: m - geo.minX,
    oy: m - geo.minY,
    board,
    gridRect: { x: m, y: m, w: gw, h: gh },
    legend,
  };
}

export const MM_PER_INCH = 25.4;
