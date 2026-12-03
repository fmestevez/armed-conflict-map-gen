/**
 * Per-pixel terrain painter. Pure computation (no DOM) so it can run inside Web Workers.
 * Everything is defined in world millimetres / hex units, so the image looks the same
 * at any resolution: the preview is just a low-DPI version of the print file.
 */
import { HexGeometry, HexGrid, axialRound, sideNormals } from '../core/hex';
import { Simplex } from '../core/noise';
import { hash2 } from '../core/rng';
import type { ArtStyle, GridStyle, Orientation } from '../core/types';
import { newCitySample, sampleCity } from './city';

export const T_FIELDS = 0,
  T_FOREST = 1,
  T_HILLS = 2,
  T_CITY = 3,
  T_WATER = 4;
export const TERRAIN_CODE = { fields: T_FIELDS, forest: T_FOREST, hills: T_HILLS, city: T_CITY, water: T_WATER };

export interface RasterSceneData {
  cols: number;
  rows: number;
  orientation: Orientation;
  evenOffset: boolean;
  hexMm: number;
  ox: number;
  oy: number;
  boardW: number;
  boardH: number;
  terrain: Uint8Array;
  variation: Float32Array;
  style: ArtStyle;
  grid: GridStyle;
  gapMm: number;
  texture: number;
  /** 0..1: how far terrain may spill across hex borders (render only; hex centres keep their terrain). */
  natural: number;
  /** Road connections as flat pairs of hex indices. */
  roads: Int32Array;
  frame: [number, number, number];
  seed: number;
}

export interface RasterJob {
  x0: number; // board mm of the region's left edge
  y0: number;
  ppm: number; // pixels per mm
  width: number; // px
  height: number; // px
}

// --- small colour helpers (module-level scratch to avoid allocations) ---
let R = 0,
  G = 0,
  B = 0;
const set = (c: number[]) => ((R = c[0]), (G = c[1]), (B = c[2]));
const mixTo = (c: number[], t: number) => {
  R += (c[0] - R) * t;
  G += (c[1] - G) * t;
  B += (c[2] - B) * t;
};
const mul = (f: number) => ((R *= f), (G *= f), (B *= f));
const fract = (x: number) => x - Math.floor(x);
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const hx = (s: string) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];

// --- Palettes used by the painter ---
const P = {
  plain: {
    fields: hx('#c9d77a'),
    fields2: hx('#b9cc63'),
    forest: hx('#5fa54b'),
    forest2: hx('#4b9140'),
    hills: hx('#8b867a'),
    hills2: hx('#a39d90'),
    city: hx('#d3cbc0'),
    cityStreet: hx('#9c938a'),
    cityMajor: hx('#e2ddd3'),
    cityGarden: hx('#dcd6c6'),
    cityBld: hx('#b5aa9c'),
    cityPark: hx('#9fc27a'),
    water: hx('#7aa3d0'),
    water2: hx('#90b5dd'),
  },
  topo: {
    fields: hx('#f6f1dc'),
    forest: hx('#c7e0ad'),
    forestDot: hx('#86b46a'),
    hills: hx('#ecdcbd'),
    city: hx('#efc3b9'),
    cityBlock: hx('#5a4640'),
    cityLight: hx('#f7e0d7'),
    cityStreet: hx('#fffaf2'),
    cityInd: hx('#7b6c73'),
    cityPark: hx('#cfe5b8'),
    water: hx('#acd0ec'),
    contour: hx('#a46a3c'),
    contourWater: hx('#4f88bd'),
  },
  sat: {
    crops: ['#8f9c4c', '#a9a65c', '#6f8a3a', '#b8a774', '#93a35a', '#7c8c45', '#c4b383', '#5e7c35', '#a0ad62', '#b5ad6a'].map(hx),
    hedge: hx('#3f5428'),
    forest: hx('#2d4823'),
    forest2: hx('#40602c'),
    forestDark: hx('#1c3018'),
    hillsDry: hx('#867a5b'),
    hillsScrub: hx('#5f6440'),
    hillsRock: hx('#a19784'),
    asphalt: hx('#55524d'),
    roofs: ['#9c5a43', '#a8a39a', '#bfb7a8', '#7b7873', '#8e4e3a', '#c9c3b5', '#6d6b66'].map(hx),
    park: hx('#4d6a31'),
    lawn: hx('#6d7b44'),
    tree: hx('#3a5226'),
    concrete: hx('#8a857b'),
    cityAsphalt: hx('#4e4c49'),
    cityMajor: hx('#64625d'),
    plaza: hx('#9a9285'),
    metal: ['#b7bbbe', '#8e959b', '#a3a7a0', '#c4c0b6'].map(hx),
    shallow: hx('#3e7f8b'),
    deep: hx('#0f2d47'),
  },
};

export class RasterScene {
  readonly grid: HexGrid;
  readonly geo: HexGeometry;
  private n1: Simplex;
  private n2: Simplex;
  private normals: [number, number][];
  private cityAngles: number[][];
  private pxu = 0.001;
  private curHex = 0;
  private cs = newCitySample();
  private cs2 = newCitySample();
  private latX0 = 0;
  private latY0 = 0;
  private latStep = 1;
  private latW = 0;
  private latH = 0;
  private latBase: Float32Array = new Float32Array(0);
  private latAmp: Float32Array = new Float32Array(0);
  private latDepth: Float32Array = new Float32Array(0);

  constructor(readonly d: RasterSceneData) {
    this.grid = new HexGrid(d.cols, d.rows, d.orientation, d.evenOffset);
    this.geo = new HexGeometry(this.grid, d.hexMm);
    this.n1 = new Simplex(d.seed ^ 0x1234567);
    this.n2 = new Simplex(d.seed ^ 0x7654321);
    this.normals = sideNormals(d.orientation);
    this.cityAngles = Array.from({ length: this.grid.size }, () => [] as number[]);
    for (let k = 0; k + 1 < d.roads.length; k += 2) {
      const a = d.roads[k],
        b = d.roads[k + 1];
      if (a >= this.grid.size || b >= this.grid.size) continue;
      const [ax, ay] = this.geo.center(a);
      const [bx, by] = this.geo.center(b);
      this.cityAngles[a].push(Math.atan2(by - ay, bx - ax));
      this.cityAngles[b].push(Math.atan2(ay - by, ax - bx));
    }
    if (d.style !== 'plain') this.buildLattice();
  }

  /** Smooth elevation field: per-hex base heights blended with a gaussian kernel on a coarse lattice. */
  private buildLattice() {
    const { d, grid, geo } = this;
    const W = d.hexMm;
    const n = grid.size;
    // Water depth = steps from land.
    const depth = new Float32Array(n).fill(0);
    const queue: number[] = [];
    for (let i = 0; i < n; i++) if (d.terrain[i] !== T_WATER) queue.push(i);
    const seen = new Uint8Array(n);
    queue.forEach((i) => (seen[i] = 1));
    while (queue.length) {
      const c = queue.shift()!;
      for (const nb of grid.neighbors(c))
        if (!seen[nb]) {
          seen[nb] = 1;
          depth[nb] = depth[c] + 1;
          queue.push(nb);
        }
    }
    const base = new Float32Array(n);
    const amp = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = d.variation[i];
      switch (d.terrain[i]) {
        case T_FIELDS:
          base[i] = 30 + 25 * v;
          amp[i] = 10;
          break;
        case T_FOREST:
          base[i] = 60 + 45 * v;
          amp[i] = 24;
          break;
        case T_HILLS:
          base[i] = 170 + 120 * v;
          amp[i] = 95;
          break;
        case T_CITY:
          base[i] = 34;
          amp[i] = 3;
          break;
        default:
          base[i] = -6 - 14 * Math.min(depth[i], 4);
          amp[i] = 4;
      }
    }
    const step = W / 5;
    this.latStep = step;
    this.latX0 = -W * 1.5;
    this.latY0 = -W * 1.5;
    this.latW = Math.ceil((d.boardW + W * 3) / step) + 2;
    this.latH = Math.ceil((d.boardH + W * 3) / step) + 2;
    const size = this.latW * this.latH;
    this.latBase = new Float32Array(size);
    this.latAmp = new Float32Array(size);
    this.latDepth = new Float32Array(size);
    const sigma2 = (0.5 * W) ** 2;
    for (let j = 0; j < this.latH; j++) {
      for (let i = 0; i < this.latW; i++) {
        const gx = this.latX0 + i * step - d.ox;
        const gy = this.latY0 + j * step - d.oy;
        const [q0, r0] = geo.pointToAxial(gx, gy);
        let sw = 0,
          sb = 0,
          sa = 0,
          sd = 0;
        for (let dq = -2; dq <= 2; dq++)
          for (let dr = -2; dr <= 2; dr++) {
            if (Math.abs(dq + dr) > 2) continue;
            const h = grid.indexOfAxial(q0 + dq, r0 + dr);
            if (h < 0) continue;
            const [cx, cy] = geo.center(h);
            const w = Math.exp(-((gx - cx) ** 2 + (gy - cy) ** 2) / sigma2);
            sw += w;
            sb += w * base[h];
            sa += w * amp[h];
            sd += w * (d.terrain[h] === T_WATER ? depth[h] : -1);
          }
        const k = j * this.latW + i;
        if (sw > 1e-6) {
          this.latBase[k] = sb / sw;
          this.latAmp[k] = sa / sw;
          this.latDepth[k] = sd / sw;
        }
      }
    }
  }

  private lat(arr: Float32Array, x: number, y: number) {
    const fx = (x - this.latX0) / this.latStep;
    const fy = (y - this.latY0) / this.latStep;
    let i = Math.floor(fx),
      j = Math.floor(fy);
    if (i < 0) i = 0;
    if (j < 0) j = 0;
    if (i > this.latW - 2) i = this.latW - 2;
    if (j > this.latH - 2) j = this.latH - 2;
    const tx = clamp01(fx - i),
      ty = clamp01(fy - j);
    const k = j * this.latW + i;
    const a = arr[k] + (arr[k + 1] - arr[k]) * tx;
    const b = arr[k + this.latW] + (arr[k + this.latW + 1] - arr[k + this.latW]) * tx;
    return a + (b - a) * ty;
  }

  /** Elevation in metres at a board position (world mm). */
  elevation(x: number, y: number): number {
    const W = this.d.hexMm;
    const X = x / W,
      Y = y / W;
    const base = this.lat(this.latBase, x, y);
    const amp = this.lat(this.latAmp, x, y);
    const n = this.n1.fbm(X * 2.2, Y * 2.2, 5) * 0.55 + (this.n2.ridged(X * 1.7 + 30, Y * 1.7, 4) * 2 - 1) * 0.45;
    return base + amp * n;
  }

  render(job: RasterJob): Uint8ClampedArray {
    const { d, geo, grid } = this;
    const { width, height, ppm } = job;
    const out = new Uint8ClampedArray(width * height * 4);
    const W = d.hexMm;
    const style = d.style;
    const needElev = style !== 'plain';
    // Slopes are measured over a fixed physical distance so shading looks the same at any DPI.
    const hPx = Math.max(1, Math.round(W * 0.012 * ppm));
    const pad = hPx;
    const pw = width + 2 * pad;
    const elev = needElev ? new Float32Array(pw * (height + 2 * pad)) : null;
    if (elev) {
      for (let py = -pad; py < height + pad; py++)
        for (let px = -pad; px < width + pad; px++) {
          const x = job.x0 + (px + 0.5) / ppm;
          const y = job.y0 + (py + 0.5) / ppm;
          elev[(py + pad) * pw + px + pad] = this.elevation(x, y);
        }
    }
    const frame = d.frame;
    const gapHalf = d.grid === 'gapped' ? d.gapMm / 2 : 0;
    const aa = 0.6 / ppm;
    const [n0, n1, n2] = this.normals;
    const r = geo.r;
    const tex = d.texture;
    const nat = d.natural;
    this.pxu = 1 / (ppm * W);
    const exag = (W / 10000) * 18; // vertical exaggeration for hill shading
    const lx = -0.5,
      ly = -0.5,
      lz = 0.7071;

    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const x = job.x0 + (px + 0.5) / ppm;
        const y = job.y0 + (py + 0.5) / ppm;
        const gx = x - d.ox;
        const gy = y - d.oy;
        const [fq, fr] = geo.pointToAxialFrac(gx, gy);
        const [q, rr] = axialRound(fq, fr);
        const h = grid.indexOfAxial(q, rr);
        const o = (py * width + px) * 4;
        if (h < 0) {
          out[o] = frame[0];
          out[o + 1] = frame[1];
          out[o + 2] = frame[2];
          out[o + 3] = 255;
          continue;
        }
        const [cx, cy] = geo.center(h);
        const dx = gx - cx,
          dy = gy - cy;
        const edgeDist =
          r - Math.max(Math.abs(dx * n0[0] + dy * n0[1]), Math.abs(dx * n1[0] + dy * n1[1]), Math.abs(dx * n2[0] + dy * n2[1]));
        const X = x / W,
          Y = y / W;
        let t = d.terrain[h];
        let v = d.variation[h];
        let th = h;
        let lxu = dx / W,
          lyu = dy / W,
          edu = edgeDist / W;
        if (nat > 0) {
          // Domain warp near the borders only: the inner part of every hex always shows its own terrain.
          const fall = 1 - smooth(0, 0.6 * r, edgeDist);
          if (fall > 0) {
            const amp = nat * 0.26 * W * fall;
            const wx = this.n1.fbm(X * 2.6 + 101.3, Y * 2.6, 3) * amp;
            const wy = this.n2.fbm(X * 2.6, Y * 2.6 + 57.9, 3) * amp;
            const ht = geo.hexAt(gx + wx, gy + wy);
            if (ht >= 0 && ht !== h) {
              t = d.terrain[ht];
              v = d.variation[ht];
              th = ht;
              const [tcx, tcy] = geo.center(ht);
              lxu = (gx - tcx) / W;
              lyu = (gy - tcy) / W;
              edu = 0;
            }
          }
          // Towns get an irregular outline instead of filling the hex; farmland around them.
          if (t === T_CITY) {
            const rad = Math.sqrt(lxu * lxu + lyu * lyu);
            const ang = Math.atan2(lyu, lxu);
            const wob = this.n1.noise(Math.cos(ang) * 1.3 + v * 50, Math.sin(ang) * 1.3) * 0.09 + this.n2.noise(X * 9, Y * 9) * 0.03;
            const limit = 0.5 - nat * 0.16 + wob * nat;
            if (rad > limit) t = T_FIELDS;
            else edu = Math.min(edu || 1, limit - rad);
          }
        }

        // Elevation derived quantities.
        let e = 0,
          shade = 1,
          slope = 0;
        if (elev) {
          const k = (py + pad) * pw + px + pad;
          e = elev[k];
          const ex = ((elev[k + hPx] - elev[k - hPx]) * ppm) / (2 * hPx); // m per mm
          const ey = ((elev[k + hPx * pw] - elev[k - hPx * pw]) * ppm) / (2 * hPx);
          slope = Math.sqrt(ex * ex + ey * ey);
          const sx = ex * exag,
            sy = ey * exag;
          const s = (-sx * lx - sy * ly + lz) / Math.sqrt(sx * sx + sy * sy + 1);
          shade = Math.max(0.35, Math.min(1.3, s / lz));
          if (t === T_WATER) e = Math.min(e, -2);
          else e = Math.max(e, 2);
        }

        this.curHex = th;
        if (style === 'plain') this.plain(t, v, X, Y, lxu, lyu, edu, tex);
        else if (style === 'topographic') this.topo(t, v, X, Y, lxu, lyu, edu, e, slope, shade, ppm, tex, x, y);
        else this.satellite(t, v, X, Y, lxu, lyu, edu, e, shade, tex, x, y);

        // Grid treatments.
        if (d.grid === 'gapped') {
          const rim = 0.45 + W * 0.004;
          if (edgeDist < gapHalf + rim) mul(0.8 + 0.2 * smooth(gapHalf, gapHalf + rim, edgeDist));
          const a = clamp01((edgeDist - gapHalf) / aa + 0.5);
          if (a < 1) mixTo(frame, 1 - a);
        } else if (d.grid === 'shade') {
          const w = W * 0.12;
          if (edgeDist < w) {
            const k = 1 - edgeDist / w;
            mul(1 - 0.38 * k * k);
          }
        }
        out[o] = R;
        out[o + 1] = G;
        out[o + 2] = B;
        out[o + 3] = 255;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------------------
  // Shared patterns (all in hex units)

  /** Voronoi parcels: returns cell hash in [0,1); writes border closeness into this.border. */
  private border = 0;
  private parcel(X: number, Y: number, cell: number): number {
    const wx = X + this.n2.noise(X * 3, Y * 3) * 0.03;
    const wy = Y + this.n2.noise(X * 3 + 9, Y * 3) * 0.03;
    const fx = wx / cell,
      fy = wy / cell;
    const ix = Math.floor(fx),
      iy = Math.floor(fy);
    let d1 = 9,
      d2 = 9,
      id = 0;
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const cxh = ix + i,
          cyh = iy + j;
        const px = cxh + hash2(cxh, cyh, 11);
        const py = cyh + hash2(cxh, cyh, 23);
        const dd = (px - fx) ** 2 + (py - fy) ** 2;
        if (dd < d1) {
          d2 = d1;
          d1 = dd;
          id = hash2(cxh, cyh, 37);
        } else if (dd < d2) d2 = dd;
      }
    this.border = (Math.sqrt(d2) - Math.sqrt(d1)) * cell; // in hex units
    return id;
  }

  private citySample(lx: number, ly: number, v: number) {
    sampleCity(lx, ly, v, this.cityAngles[this.curHex], this.pxu, this.n1, this.cs);
    return this.cs;
  }

  // ---------------------------------------------------------------------------------------
  private plain(t: number, v: number, X: number, Y: number, lx: number, ly: number, ed: number, tex: number) {
    const c = P.plain;
    switch (t) {
      case T_FIELDS: {
        set(c.fields);
        if (tex > 0) {
          const id = this.parcel(X, Y, 0.2);
          mixTo(c.fields2, id * 0.55 * tex);
          if (this.border < 0.006) mul(1 - 0.06 * tex);
          mul(1 + this.n1.fbm(X * 4, Y * 4, 3) * 0.05 * tex);
        }
        break;
      }
      case T_FOREST: {
        set(c.forest);
        if (tex > 0) {
          const n = this.n1.fbm(X * 9, Y * 9, 4);
          mixTo(c.forest2, clamp01(0.5 + n) * 0.7 * tex);
          mul(1 + this.n2.noise(X * 40, Y * 40) * 0.05 * tex);
        }
        break;
      }
      case T_HILLS: {
        set(c.hills);
        if (tex > 0) {
          const rdg = this.n1.ridged(X * 3.2 + v * 10, Y * 3.2, 4);
          mixTo(c.hills2, smooth(0.55, 0.9, rdg) * 0.8 * tex);
          mul(1 - smooth(0.75, 0.95, rdg) * 0.12 * tex);
        }
        break;
      }
      case T_CITY: {
        const m = this.citySample(lx, ly, v);
        set(c.city);
        if (m.park) set(c.cityPark);
        else if (m.bld) {
          set(c.cityBld);
          if (tex > 0) mul(1 + (m.roof - 0.5) * 0.08 * tex);
        } else if (m.garden) mixTo(c.cityGarden, 0.6);
        mixTo(c.cityStreet, m.street * 0.9);
        mixTo(c.cityMajor, m.major);
        if (m.plaza) set(c.cityStreet);
        mixTo(c.fields, 1 - smooth(0, 0.025, ed));
        break;
      }
      default: {
        set(c.water);
        if (tex > 0) {
          const wv = Math.sin((Y * 38 + this.n1.noise(X * 3, Y * 6) * 3) * 1.0);
          mixTo(c.water2, smooth(0.6, 1, wv) * 0.5 * tex);
        }
      }
    }
    // Subtle paper grain over everything.
    if (tex > 0) mul(1 + this.n2.noise(X * 60, Y * 60) * 0.02 * tex);
  }

  // ---------------------------------------------------------------------------------------
  private topo(
    t: number, v: number, X: number, Y: number, lx: number, ly: number, ed: number,
    e: number, slope: number, shade: number, ppm: number, tex: number, x: number, y: number,
  ) {
    const c = P.topo;
    switch (t) {
      case T_FIELDS:
        set(c.fields);
        break;
      case T_FOREST: {
        set(c.forest);
        // Vegetation stipple: dots on a jittered lattice.
        const cell = 0.055;
        const fx = X / cell,
          fy = Y / cell;
        const ix = Math.floor(fx),
          iy = Math.floor(fy);
        const ddx = fx - ix - 0.3 - hash2(ix, iy, 71) * 0.4;
        const ddy = fy - iy - 0.3 - hash2(ix, iy, 73) * 0.4;
        const dist = Math.sqrt(ddx * ddx + ddy * ddy) * cell * this.d.hexMm; // mm
        mixTo(c.forestDot, (1 - smooth(0.16, 0.16 + 0.6 / ppm, dist)) * 0.8 * (0.4 + 0.6 * tex));
        break;
      }
      case T_HILLS:
        set(c.hills);
        break;
      case T_CITY: {
        const m = this.citySample(lx, ly, v);
        set(c.city);
        mixTo(c.cityLight, (1 - m.density) * 0.6);
        if (m.park) set(c.cityPark);
        else if (m.bld) set(m.industrial ? c.cityInd : c.cityBlock);
        mixTo(c.cityStreet, Math.max(m.street, m.major, m.plaza));
        mixTo(c.fields, 1 - smooth(0, 0.025, ed));
        return; // no contours or shading in built-up areas
      }
      default:
        set(c.water);
    }
    // Hypsometric hint + hillshade.
    if (t !== T_WATER) {
      mul(1 - clamp01((e - 120) / 600) * 0.12);
      mul(1 + (shade - 1) * (0.35 + 0.25 * tex));
    }
    // Contours.
    const water = t === T_WATER;
    const I = water ? 8 : 25;
    const idx = water ? 999 : 5;
    if (slope > 1e-4) {
      const lvl = e / I;
      const dist = (Math.abs(fract(lvl + 0.5) - 0.5) * I) / slope; // mm
      const isIndex = Math.abs(Math.round(lvl)) % idx === 0;
      const half = (isIndex ? 0.13 : 0.07) + 0.0;
      const spacing = I / slope;
      const fadeDense = smooth(0.18, 0.5, spacing); // hide lines where they would merge
      const a = (1 - smooth(half, half + 0.7 / ppm, dist)) * fadeDense;
      mixTo(water ? c.contourWater : c.contour, a * (isIndex ? 0.95 : 0.7));
    }
    void x;
    void y;
  }

  // ---------------------------------------------------------------------------------------
  private satellite(
    t: number, v: number, X: number, Y: number, lx: number, ly: number, ed: number,
    e: number, shade: number, tex: number, x: number, y: number,
  ) {
    const c = P.sat;
    const grain = this.n2.noise(X * 70, Y * 70);
    switch (t) {
      case T_FIELDS: {
        const id = this.parcel(X, Y, 0.13);
        set(c.crops[Math.floor(id * c.crops.length)]);
        const ang = id * Math.PI;
        const furrow = Math.sin((X * Math.cos(ang) + Y * Math.sin(ang)) * 260);
        mul(1 + furrow * 0.035 * tex);
        mul(1 + this.n1.fbm(X * 12, Y * 12, 3) * 0.12);
        if (this.border < 0.005) mixTo(c.hedge, (1 - this.border / 0.005) * 0.55);
        // Scattered copses.
        const copse = this.n1.fbm(X * 6 + 40, Y * 6, 3);
        if (copse > 0.42) mixTo(c.forest, smooth(0.42, 0.5, copse) * 0.9);
        mul(1 + (shade - 1) * 0.5);
        break;
      }
      case T_FOREST: {
        set(c.forest);
        const n = this.n1.fbm(X * 7, Y * 7, 4);
        mixTo(c.forest2, clamp01(0.5 + n) * 0.8);
        const canopy = this.n2.fbm(X * 55, Y * 55, 2);
        mixTo(c.forestDark, smooth(0.1, 0.5, canopy) * 0.6 * (0.5 + tex * 0.5));
        mul(1 + (shade - 1) * 0.8);
        break;
      }
      case T_HILLS: {
        set(c.hillsDry);
        const veg = this.n1.fbm(X * 5 + 11, Y * 5, 4) + (130 - e) / 400;
        mixTo(c.hillsScrub, smooth(-0.1, 0.35, veg) * 0.85);
        const rock = this.n2.ridged(X * 9, Y * 9, 3);
        mixTo(c.hillsRock, smooth(0.65, 0.95, rock) * 0.5);
        mul(1 + (shade - 1) * 0.9);
        break;
      }
      case T_CITY: {
        const m = this.citySample(lx, ly, v);
        if (m.plaza) set(c.plaza);
        else if (m.bld) {
          if (m.industrial) set(c.metal[Math.floor(m.roof * 997) % c.metal.length]);
          else set(c.roofs[Math.floor(m.roof * 997) % c.roofs.length]);
          mul(1 + this.n2.noise(X * 160, Y * 160) * 0.06);
        } else {
          if (m.park) {
            set(c.tree);
            mixTo(c.lawn, smooth(0.0, 0.4, this.n2.fbm(X * 50, Y * 50, 2)) * 0.6);
          } else if (m.industrial) set(c.concrete);
          else {
            set(c.lawn);
            mixTo(c.tree, smooth(0.05, 0.35, this.n2.fbm(X * 70 + 5, Y * 70, 2)) * 0.8);
          }
          // Cast shadows: light from the north-west.
          const sh = this.cs2;
          sampleCity(lx - 0.0035, ly - 0.0035, v, this.cityAngles[this.curHex], this.pxu, this.n1, sh);
          if (sh.bld && !m.street && !m.major) mul(0.55);
        }
        mixTo(c.cityAsphalt, m.street);
        mixTo(c.cityMajor, m.major);
        mixTo(c.crops[2], (1 - smooth(0.0, 0.03, ed)) * 0.6);
        break;
      }
      default: {
        const depth = clamp01(-e / 60);
        set(c.shallow);
        mixTo(c.deep, smooth(0, 1, depth));
        const wave = this.n1.fbm(X * 20, Y * 40, 3);
        mul(1 + wave * 0.06);
      }
    }
    mul(1 + grain * 0.05 * tex);
    void x;
    void y;
  }
}

export function renderStrip(scene: RasterScene, job: RasterJob) {
  return scene.render(job);
}
