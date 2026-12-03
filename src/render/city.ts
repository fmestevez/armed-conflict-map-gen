/**
 * Procedural town model, sampled per pixel in hex-local units (hex width = 1, origin = hex centre).
 *
 *  - main streets follow the roads that enter the city, plus an optional ring road
 *  - an organic old-town core of irregular perimeter blocks with courtyards
 *  - districts around it, each with its own street-grid orientation, block size and use
 *    (residential lots, parks, industrial sheds)
 *  - building density falls off from the centre, from terraces to detached houses with gardens
 */
import type { Simplex } from '../core/noise';
import { hash2 } from '../core/rng';

export interface CitySample {
  /** 0..1 coverage of a minor street */
  street: number;
  /** 0..1 coverage of a main street (arterial / ring road) */
  major: number;
  /** 1 inside a building footprint */
  bld: number;
  /** per-building random value, for roof colours */
  roof: number;
  park: number;
  garden: number;
  industrial: number;
  plaza: number;
  /** 1 in the centre → 0 at the edge of town */
  density: number;
}

export function newCitySample(): CitySample {
  return { street: 0, major: 0, bld: 0, roof: 0, park: 0, garden: 0, industrial: 0, plaza: 0, density: 0 };
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const fract = (x: number) => x - Math.floor(x);

// Voronoi scratch results.
let vId = 0,
  vBorder = 0,
  vCx = 0,
  vCy = 0;
function voronoi(x: number, y: number, cell: number, salt: number) {
  const fx = x / cell,
    fy = y / cell;
  const ix = Math.floor(fx),
    iy = Math.floor(fy);
  let d1 = 9,
    d2 = 9,
    bx = 0,
    by = 0,
    bi = 0,
    bj = 0;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const cxh = ix + i,
        cyh = iy + j;
      const px = cxh + 0.15 + hash2(cxh, cyh, salt) * 0.7;
      const py = cyh + 0.15 + hash2(cxh, cyh, salt + 1) * 0.7;
      const dd = (px - fx) ** 2 + (py - fy) ** 2;
      if (dd < d1) {
        d2 = d1;
        d1 = dd;
        bx = px;
        by = py;
        bi = cxh;
        bj = cyh;
      } else if (dd < d2) d2 = dd;
    }
  vId = hash2(bi, bj, salt + 2);
  vBorder = (Math.sqrt(d2) - Math.sqrt(d1)) * cell * 0.5; // ≈ distance to the cell edge
  vCx = bx * cell;
  vCy = by * cell;
}

/**
 * @param lx,ly  position relative to the city hex centre, in hex widths
 * @param v      per-city random value
 * @param angles directions (radians) of the roads leaving the city
 * @param pxu    size of one pixel in hex widths (for anti-aliasing)
 */
export function sampleCity(lx: number, ly: number, v: number, angles: number[], pxu: number, noise: Simplex, out: CitySample) {
  const rad = Math.sqrt(lx * lx + ly * ly);
  const ox = v * 37.3,
    oy = v * 19.1;
  const px = lx + ox,
    py = ly + oy;
  const wob = noise.noise(px * 8, py * 8) * 0.04;
  const aa = Math.max(pxu, 0.0006);
  const line = (dist: number, w: number) => 1 - smooth(w - aa, w + aa, dist);

  out.street = out.major = out.bld = out.roof = out.park = out.garden = out.industrial = out.plaza = 0;
  out.density = clamp01(1.15 - (rad + wob) / 0.42);

  // Main streets along the incoming roads, gently curving.
  let major = 0;
  const n = angles.length;
  for (let k = 0; k < (n || 3); k++) {
    const a = n ? angles[k] : v * 6.283 + k * 2.1;
    const ca = Math.cos(a),
      sa = Math.sin(a);
    const along = lx * ca + ly * sa;
    if (along < -0.012) continue;
    const perp = -lx * sa + ly * ca + Math.sin(along * 16 + v * 40 + k) * 0.01 * Math.min(1, along * 6);
    major = Math.max(major, line(Math.abs(perp), 0.0075));
  }
  // Ring road around the old town in some cities.
  const coreR = 0.1 + fract(v * 5.9) * 0.05 + wob;
  if (fract(v * 7.3) > 0.45) {
    const ringR = 0.135 + fract(v * 5.9) * 0.05 + noise.noise(px * 2.5, py * 2.5) * 0.015;
    major = Math.max(major, line(Math.abs(rad - ringR), 0.0055));
  }
  out.major = major;

  // Central square.
  if (rad < 0.02 + fract(v * 3.7) * 0.014) {
    out.plaza = 1;
    return;
  }

  if (rad < coreR) {
    // Old town: irregular perimeter blocks around courtyards.
    voronoi(px, py, 0.034, 41);
    const b = vBorder;
    out.street = line(b, 0.0026);
    const depth = 0.008 + 0.004 * vId;
    if (b > 0.0026 && major < 0.5) {
      if (b < 0.0026 + depth) {
        out.bld = 1;
        const ang = Math.atan2(py - vCy, px - vCx);
        out.roof = hash2(Math.floor(vId * 1e6), Math.floor((ang + Math.PI) * 3.3), 9);
      } else out.garden = 1;
    }
    return;
  }

  // Districts.
  voronoi(px, py, 0.12, 43);
  const did = vId;
  out.street = line(vBorder, 0.0033);
  if (did < 0.1 && rad > coreR + 0.02) {
    out.park = 1;
    return;
  }
  const industrial = did > 0.86 && rad > coreR + 0.05;
  const th = did * Math.PI;
  const cs = Math.cos(th),
    sn = Math.sin(th);
  const u = lx * cs + ly * sn + did * 3;
  const w = -lx * sn + ly * cs + did * 7;
  // One density per district (taken at its centre) keeps each street grid straight.
  const dcx = vCx - ox,
    dcy = vCy - oy;
  const dens = clamp01(1.15 - Math.sqrt(dcx * dcx + dcy * dcy) / 0.42);
  const bu = industrial ? 0.07 : 0.036 + 0.02 * (1 - dens);
  const bw = industrial ? 0.05 : 0.026 + 0.008 * (1 - dens);
  const iu = Math.floor(u / bu),
    iw = Math.floor(w / bw);
  const fu = u / bu - iu,
    fw = w / bw - iw;
  const du = Math.min(fu, 1 - fu) * bu,
    dw = Math.min(fw, 1 - fw) * bw;
  out.street = Math.max(out.street, line(Math.min(du, dw), 0.0025));
  if (out.street > 0.5 || major > 0.5) return;

  const bh = hash2(iu, iw, Math.floor(did * 1e5));
  if (industrial) {
    out.industrial = 1;
    const m = 0.1 + bh * 0.08;
    if (fu > m && fu < 1 - m && fw > m && fw < 1 - m) {
      out.bld = 1;
      out.roof = bh;
    }
    return;
  }
  // Residential lots along both long sides of the block, gardens behind.
  const nl = 2 + Math.floor(bh * 3);
  const li = Math.floor(fu * nl);
  const lf = fu * nl - li;
  const lh = hash2(iu * 7 + li, iw, 77);
  if (lh < 0.25 + dens * 0.9) {
    const mU = 0.08 + 0.16 * (1 - dens);
    const front = fw < 0.5 ? fw : 1 - fw;
    const setback = 0.04 + 0.1 * (1 - dens);
    const depthF = 0.42 - 0.2 * (1 - dens);
    if (lf > mU && lf < 1 - mU && front > setback && front < setback + depthF) {
      out.bld = 1;
      out.roof = lh;
      return;
    }
  }
  out.garden = 1;
}
