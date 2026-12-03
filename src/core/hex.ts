import type { Orientation } from './types';

const SQRT3 = Math.sqrt(3);
const AXIAL_DIRS: [number, number][] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

/**
 * Topology of an offset-coordinate hex grid.
 * Flat-top grids use "odd-q" (odd columns shifted down),
 * pointy-top grids use "odd-r" (odd rows shifted right).
 * With `evenOffset` the even columns/rows are the shifted ones instead ("even-q" / "even-r"),
 * as on the original Armed Conflict board.
 */
export class HexGrid {
  readonly size: number;
  private neighborCache: number[][];

  constructor(
    readonly cols: number,
    readonly rows: number,
    readonly orientation: Orientation,
    readonly evenOffset = false,
  ) {
    this.size = cols * rows;
    this.neighborCache = [];
    for (let i = 0; i < this.size; i++) this.neighborCache.push(this.computeNeighbors(i));
  }

  index(col: number, row: number) {
    return row * this.cols + col;
  }
  col(i: number) {
    return i % this.cols;
  }
  row(i: number) {
    return Math.floor(i / this.cols);
  }
  inBounds(col: number, row: number) {
    return col >= 0 && row >= 0 && col < this.cols && row < this.rows;
  }

  toAxial(col: number, row: number): [number, number] {
    const s = this.evenOffset ? 1 : -1;
    if (this.orientation === 'flat') return [col, row - (col + s * (col & 1)) / 2];
    return [col - (row + s * (row & 1)) / 2, row];
  }

  fromAxial(q: number, r: number): [number, number] {
    const s = this.evenOffset ? 1 : -1;
    if (this.orientation === 'flat') return [q, r + (q + s * (q & 1)) / 2];
    return [q + (r + s * (r & 1)) / 2, r];
  }

  axialOf(i: number): [number, number] {
    return this.toAxial(this.col(i), this.row(i));
  }

  /** Index from axial coords, or -1 if off-grid. */
  indexOfAxial(q: number, r: number): number {
    const [c, rr] = this.fromAxial(q, r);
    return this.inBounds(c, rr) ? this.index(c, rr) : -1;
  }

  private computeNeighbors(i: number): number[] {
    const [q, r] = this.axialOf(i);
    const out: number[] = [];
    for (const [dq, dr] of AXIAL_DIRS) {
      const n = this.indexOfAxial(q + dq, r + dr);
      if (n >= 0) out.push(n);
    }
    return out;
  }

  neighbors(i: number): number[] {
    return this.neighborCache[i];
  }

  distance(a: number, b: number): number {
    const [q1, r1] = this.axialOf(a);
    const [q2, r2] = this.axialOf(b);
    const dq = q1 - q2;
    const dr = r1 - r2;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
  }

  /** Number of in-grid neighbours a hex would have in an infinite grid minus off-grid ones. */
  isEdge(i: number) {
    return this.neighbors(i).length < 6;
  }
}

/** Geometry of a hex grid in millimetres. Hex centre of (col 0,row 0) is at the origin. */
export class HexGeometry {
  /** width across flats */
  readonly w: number;
  /** circumradius */
  readonly R: number;
  /** inradius */
  readonly r: number;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  private centers: Float64Array;

  constructor(
    readonly grid: HexGrid,
    hexMm: number,
  ) {
    this.w = hexMm;
    this.r = hexMm / 2;
    this.R = hexMm / SQRT3;
    this.centers = new Float64Array(grid.size * 2);
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (let i = 0; i < grid.size; i++) {
      const [q, r] = grid.axialOf(i);
      const [x, y] = this.axialToMm(q, r);
      this.centers[i * 2] = x;
      this.centers[i * 2 + 1] = y;
      for (const [cx, cy] of this.cornersAt(x, y)) {
        minX = Math.min(minX, cx);
        minY = Math.min(minY, cy);
        maxX = Math.max(maxX, cx);
        maxY = Math.max(maxY, cy);
      }
    }
    this.minX = minX;
    this.minY = minY;
    this.maxX = maxX;
    this.maxY = maxY;
  }

  get flat() {
    return this.grid.orientation === 'flat';
  }

  axialToMm(q: number, r: number): [number, number] {
    if (this.flat) return [this.R * 1.5 * q, this.w * (r + q / 2)];
    return [this.w * (q + r / 2), this.R * 1.5 * r];
  }

  center(i: number): [number, number] {
    return [this.centers[i * 2], this.centers[i * 2 + 1]];
  }

  /** Corners of a hex centred at (x,y) shrunk by `inset` mm measured perpendicular to the sides. */
  cornersAt(x: number, y: number, inset = 0): [number, number][] {
    const R = this.R - (inset * 2) / SQRT3;
    const out: [number, number][] = [];
    for (let k = 0; k < 6; k++) {
      const a = ((this.flat ? 0 : 30) + 60 * k) * (Math.PI / 180);
      out.push([x + R * Math.cos(a), y + R * Math.sin(a)]);
    }
    return out;
  }

  corners(i: number, inset = 0) {
    const [x, y] = this.center(i);
    return this.cornersAt(x, y, inset);
  }

  /** Fractional axial coordinates of a point in mm. */
  pointToAxialFrac(x: number, y: number): [number, number] {
    const R = this.R;
    if (this.flat) return [((2 / 3) * x) / R, ((-1 / 3) * x + (SQRT3 / 3) * y) / R];
    return [((SQRT3 / 3) * x - (1 / 3) * y) / R, ((2 / 3) * y) / R];
  }

  /** Axial hex containing point (x,y). */
  pointToAxial(x: number, y: number): [number, number] {
    const [fq, fr] = this.pointToAxialFrac(x, y);
    return axialRound(fq, fr);
  }

  /** Index of hex containing point, or -1. */
  hexAt(x: number, y: number): number {
    const [q, r] = this.pointToAxial(x, y);
    return this.grid.indexOfAxial(q, r);
  }

  /** Midpoint of the side shared by two neighbouring hexes. */
  edgeMid(a: number, b: number): [number, number] {
    const [ax, ay] = this.center(a);
    const [bx, by] = this.center(b);
    return [(ax + bx) / 2, (ay + by) / 2];
  }
}

export function axialRound(fq: number, fr: number): [number, number] {
  const fs = -fq - fr;
  let q = Math.round(fq);
  let r = Math.round(fr);
  const s = Math.round(fs);
  const dq = Math.abs(q - fq);
  const dr = Math.abs(r - fr);
  const ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return [q, r];
}

/** Unit normals of the three pairs of hex sides. */
export function sideNormals(orientation: Orientation): [number, number][] {
  const base = orientation === 'flat' ? 30 : 0;
  return [0, 1, 2].map((k) => {
    const a = (base + 60 * k) * (Math.PI / 180);
    return [Math.cos(a), Math.sin(a)] as [number, number];
  });
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export function colLetters(c: number): string {
  let s = '';
  let n = c;
  do {
    s = LETTERS[n % 26] + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}
