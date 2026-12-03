import { colLabel, hexLabel, rowLabel } from '../core/coords';
import { hash2 } from '../core/rng';
import { TERRAIN_BENEFIT, TERRAIN_LABEL, type GameMap, type RenderSettings, type Terrain } from '../core/types';
import type { Layout } from './layout';
import { STYLES, hexToRgb, luminance } from './palette';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Pt = [number, number];

export function roadColors(rs: RenderSettings) {
  const r = STYLES[rs.style].road;
  return { fill: rs.roadColor || r.fill, casing: rs.roadOutline || r.casing };
}

export function frameColor(rs: RenderSettings) {
  return rs.frameColor || STYLES[rs.style].frame;
}

function fontFor(rs: RenderSettings, sizeMm: number, weight = '400', italic = false) {
  return `${italic ? 'italic ' : ''}${weight} ${sizeMm}px ${STYLES[rs.style].font}`;
}

/** Draw everything that is not per-pixel: grid lines, roads, labels, legend. ctx is in board mm. */
export function drawVectors(ctx: Ctx, map: GameMap, L: Layout, rs: RenderSettings) {
  const st = STYLES[rs.style];
  const W = rs.hexMm;
  const { geo, ox, oy } = L;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Roads.
  const roads = buildRoadPaths(map, L, rs.roadWinding);
  if (roads.length) {
    const path = new Path2D();
    for (const pl of roads) {
      path.moveTo(pl[0][0], pl[0][1]);
      for (let i = 1; i < pl.length; i++) path.lineTo(pl[i][0], pl[i][1]);
    }
    const rc = roadColors(rs);
    ctx.strokeStyle = rc.casing;
    ctx.lineWidth = st.road.casingW * W;
    ctx.stroke(path);
    ctx.strokeStyle = rc.fill;
    ctx.lineWidth = st.road.fillW * W;
    ctx.stroke(path);
  }

  // Grid lines (drawn after roads so area borders stay legible).
  if (rs.grid === 'lines' || rs.grid === 'bold' || rs.grid === 'ticks') {
    const path = new Path2D();
    for (let i = 0; i < L.grid.size; i++) {
      const cs = geo.corners(i);
      if (rs.grid === 'ticks') {
        for (let k = 0; k < 6; k++) {
          const [ax, ay] = cs[k];
          const [bx, by] = cs[(k + 1) % 6];
          const [px, py] = cs[(k + 5) % 6];
          const f = 0.22;
          path.moveTo(ax + ox + (px - ax) * f, ay + oy + (py - ay) * f);
          path.lineTo(ax + ox, ay + oy);
          path.lineTo(ax + ox + (bx - ax) * f, ay + oy + (by - ay) * f);
        }
      } else {
        path.moveTo(cs[0][0] + ox, cs[0][1] + oy);
        for (let k = 1; k < 6; k++) path.lineTo(cs[k][0] + ox, cs[k][1] + oy);
        path.closePath();
      }
    }
    ctx.globalAlpha = rs.gridOpacity;
    ctx.strokeStyle = st.grid.color;
    ctx.lineWidth = st.grid.width * W * (rs.grid === 'bold' ? 2.6 : rs.grid === 'ticks' ? 1.6 : 1);
    ctx.stroke(path);
    ctx.globalAlpha = 1;
  }

  // Hex labels.
  const inset = rs.grid === 'gapped' ? rs.gapMm / 2 : 0;
  const small = W * 0.072;
  if (rs.inHexCoords || rs.terrainNames || rs.benefitValues) {
    ctx.fillStyle = st.hexText;
    ctx.textAlign = 'center';
    for (let i = 0; i < L.grid.size; i++) {
      const [cx0, cy0] = geo.center(i);
      const cx = cx0 + ox,
        cy = cy0 + oy;
      const t = map.terrain[i];
      const topY = cy - geo.r + inset + small * 0.55;
      const botY = cy + geo.r - inset - small * 0.45;
      if (rs.inHexCoords) {
        ctx.font = fontFor(rs, small, '400');
        ctx.textBaseline = 'top';
        ctx.fillText(hexLabel(L.grid.col(i), L.grid.row(i), rs.coordFormat), cx, topY);
      }
      const parts: string[] = [];
      if (rs.terrainNames && t !== 'city') parts.push(TERRAIN_LABEL[t]);
      if (rs.benefitValues) parts.push(t === 'water' ? '—' : `+${TERRAIN_BENEFIT[t]}`);
      if (parts.length) {
        ctx.font = fontFor(rs, small, '400');
        ctx.textBaseline = 'bottom';
        ctx.fillText(parts.join(' · '), cx, botY);
      }
    }
  }

  // City names.
  if (rs.cityNames) {
    const size = W * 0.145;
    for (const c of map.cities) {
      const [cx0, cy0] = geo.center(c.hex);
      const name = st.cityText.upper ? c.name.toUpperCase() : c.name;
      ctx.font = fontFor(rs, size, st.cityText.weight, st.cityText.italic);
      let s = size;
      const wMax = W * 0.9;
      const tw = ctx.measureText(name).width;
      if (tw > wMax) s = (size * wMax) / tw;
      ctx.font = fontFor(rs, s, st.cityText.weight, st.cityText.italic);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = s * 0.28;
      ctx.strokeStyle = st.cityText.halo;
      ctx.strokeText(name, cx0 + ox, cy0 + oy);
      ctx.fillStyle = st.cityText.fill;
      ctx.fillText(name, cx0 + ox, cy0 + oy);
    }
  }

  drawFrameDecor(ctx, L, rs);
  if (L.legend) drawLegend(ctx, L, rs, map);
  ctx.restore();
}

function drawFrameDecor(ctx: Ctx, L: Layout, rs: RenderSettings) {
  const W = rs.hexMm;
  const frame = hexToRgb(frameColor(rs));
  const ink = luminance(frame) > 0.5 ? '#2a2723' : '#e9e5da';
  const g = L.gridRect;
  if (rs.style === 'topographic') {
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.35;
    const pad = Math.min(2.5, (L.gridRect.x - (rs.edgeCoords ? W * 0.2 : 0)) / 2);
    ctx.strokeRect(g.x - pad, g.y - pad, g.w + 2 * pad, g.h + 2 * pad);
  }
  if (!rs.edgeCoords) return;
  const { geo, ox, oy, grid } = L;
  const size = Math.max(3, W * 0.13);
  ctx.fillStyle = ink;
  ctx.font = fontFor(rs, size, '700');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const gap = Math.max(3, W * 0.2) / 2 + 1;
  for (let c = 0; c < grid.cols; c++) {
    const [x] = geo.center(grid.index(c, 0));
    const s = colLabel(c, rs.coordFormat);
    ctx.fillText(s, x + ox, g.y - gap);
    ctx.fillText(s, x + ox, g.y + g.h + gap);
  }
  for (let r = 0; r < grid.rows; r++) {
    const [, y] = geo.center(grid.index(0, r));
    const s = rowLabel(r, rs.coordFormat);
    ctx.fillText(s, g.x - gap, y + oy);
    const [, y2] = geo.center(grid.index(grid.cols - 1, r));
    ctx.fillText(s, g.x + g.w + gap, y2 + oy);
  }
}

function drawLegend(ctx: Ctx, L: Layout, rs: RenderSettings, map: GameMap) {
  const st = STYLES[rs.style];
  const box = L.legend!;
  const vertical = rs.legend === 'right';
  const terrains: Terrain[] = ['fields', 'forest', 'hills', 'city', 'water'];
  const present = terrains.filter((t) => map.terrain.includes(t));
  const entries = present.length + 1; // + road

  // Content sizing.
  const unit = vertical
    ? Math.min(box.w / 5.2, box.h / (entries * 1.25 + 5.5))
    : Math.min(box.h / 2.6, (box.w - rs.hexMm) / (entries * 4.2 + 9.5));
  // Horizontal layout: title block, evenly spread entries, scale bar.
  const entryW = vertical ? 0 : (box.w - unit - unit * 7 - (rs.hexMm + unit * 1.5)) / entries;
  const pad = unit * 0.5;
  ctx.save();
  ctx.fillStyle = st.legend.bg;
  ctx.strokeStyle = st.legend.border;
  ctx.lineWidth = Math.max(0.25, unit * 0.04);
  const contentH = vertical ? unit * (entries * 1.25 + 5.2) : box.h;
  const bx = box.x,
    by = vertical ? box.y + box.h - contentH : box.y;
  roundRect(ctx, bx, by, box.w, contentH, unit * 0.2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = st.legend.fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let x = bx + pad,
    y = by + pad;

  // Title block.
  const titleSize = unit * 0.62;
  ctx.font = fontFor(rs, titleSize, '700');
  const title = rs.title.toUpperCase();
  if (vertical) {
    ctx.textAlign = 'center';
    fitText(ctx, title, bx + box.w / 2, y + titleSize, box.w - 2 * pad, titleSize, rs, '700');
    ctx.font = fontFor(rs, unit * 0.42, '400');
    fitText(ctx, rs.subtitle, bx + box.w / 2, y + titleSize + unit * 0.7, box.w - 2 * pad, unit * 0.42, rs, '400');
    ctx.textAlign = 'left';
    y += unit * 1.9;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(x, y, box.w - 2 * pad, Math.max(0.2, unit * 0.03));
    ctx.globalAlpha = 1;
    y += unit * 0.5;
  } else {
    ctx.textBaseline = 'middle';
    const cy = by + box.h / 2;
    fitText(ctx, title, x, cy - unit * 0.42, unit * 6.4, titleSize, rs, '700');
    ctx.font = fontFor(rs, unit * 0.42, '400');
    fitText(ctx, rs.subtitle, x, cy + unit * 0.45, unit * 6.4, unit * 0.42, rs, '400');
    x += unit * 7;
    y = cy;
  }

  const sw = unit * 0.85; // swatch size
  const drawEntry = (draw: (sx: number, sy: number) => void, label: string, sub: string) => {
    if (vertical) {
      draw(x + sw / 2, y + sw / 2);
      ctx.textBaseline = 'alphabetic';
      const maxW = bx + box.w - pad - (x + sw + unit * 0.35);
      fitText(ctx, label, x + sw + unit * 0.35, y + sw * 0.45, maxW, unit * 0.42, rs, '700');
      ctx.globalAlpha = 0.8;
      fitText(ctx, sub, x + sw + unit * 0.35, y + sw * 0.95, maxW, unit * 0.3, rs, '400');
      ctx.globalAlpha = 1;
      y += unit * 1.25;
    } else {
      draw(x + sw / 2, y);
      ctx.textBaseline = 'middle';
      const maxW = entryW - sw - unit * 0.6;
      fitText(ctx, label, x + sw + unit * 0.3, y - unit * 0.2, maxW, unit * 0.42, rs, '700');
      ctx.globalAlpha = 0.8;
      fitText(ctx, sub, x + sw + unit * 0.3, y + unit * 0.28, maxW, unit * 0.3, rs, '400');
      ctx.globalAlpha = 1;
      x += entryW;
    }
  };
  for (const t of present) {
    drawEntry(
      (sx, sy) => {
        hexPath(ctx, sx, sy, sw / 2, rs.hexMm > 0 && L.grid.orientation === 'flat');
        ctx.fillStyle = st.swatch[t];
        ctx.fill();
        ctx.strokeStyle = st.legend.border;
        ctx.lineWidth = Math.max(0.2, unit * 0.035);
        ctx.stroke();
        ctx.fillStyle = st.legend.fg;
      },
      TERRAIN_LABEL[t],
      t === 'water' ? 'No benefit · impassable' : `Defender benefit ${TERRAIN_BENEFIT[t]}`,
    );
  }
  drawEntry(
    (sx, sy) => {
      ctx.beginPath();
      ctx.moveTo(sx - sw / 2, sy + sw * 0.25);
      ctx.bezierCurveTo(sx - sw * 0.1, sy + sw * 0.3, sx + sw * 0.1, sy - sw * 0.3, sx + sw / 2, sy - sw * 0.25);
      ctx.lineCap = 'round';
      ctx.strokeStyle = roadColors(rs).casing;
      ctx.lineWidth = sw * 0.24;
      ctx.stroke();
      ctx.strokeStyle = roadColors(rs).fill;
      ctx.lineWidth = sw * 0.15;
      ctx.stroke();
      ctx.fillStyle = st.legend.fg;
    },
    'Road',
    'Unlimited movement',
  );

  // Scale bar: one hex ≈ 10 km.
  const barW = rs.hexMm;
  let sx: number, sy: number;
  if (vertical) {
    sx = bx + (box.w - barW) / 2;
    sy = y + unit * 0.5;
  } else {
    sx = x + unit * 0.2;
    sy = by + box.h / 2 - unit * 0.1;
  }
  if (!vertical && sx + barW > bx + box.w - pad) sx = bx + box.w - pad - barW;
  ctx.fillStyle = st.legend.fg;
  const bh = Math.max(0.6, unit * 0.12);
  ctx.fillRect(sx, sy, barW / 2, bh);
  ctx.globalAlpha = 0.35;
  ctx.fillRect(sx + barW / 2, sy, barW / 2, bh);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = st.legend.fg;
  ctx.lineWidth = Math.max(0.15, unit * 0.025);
  ctx.strokeRect(sx, sy, barW, bh);
  ctx.font = fontFor(rs, unit * 0.32, '400');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('0', sx, sy + bh + unit * 0.12);
  ctx.fillText('5', sx + barW / 2, sy + bh + unit * 0.12);
  ctx.fillText('10 km', sx + barW, sy + bh + unit * 0.12);
  ctx.textBaseline = 'bottom';
  ctx.fillText('1 hex ≈ 10 km', sx + barW / 2, sy - unit * 0.1);
  ctx.restore();
}

function fitText(ctx: Ctx, text: string, x: number, y: number, maxW: number, size: number, rs: RenderSettings, weight: string) {
  ctx.font = fontFor(rs, size, weight);
  const w = ctx.measureText(text).width;
  if (w > maxW) ctx.font = fontFor(rs, (size * maxW) / w, weight);
  ctx.fillText(text, x, y);
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function hexPath(ctx: Ctx | Path2D, x: number, y: number, R: number, flat: boolean) {
  if ('beginPath' in ctx) ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = ((flat ? 0 : 30) + 60 * k) * (Math.PI / 180);
    const px = x + R * Math.cos(a),
      py = y + R * Math.sin(a);
    if (k === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

// ---------------------------------------------------------------------------------------
// Roads: each hex contributes curve pieces between the midpoints of its road sides.

const WIND: Record<Terrain, number> = { fields: 0.35, forest: 0.65, hills: 1, city: 0, water: 0 };

export function buildRoadPaths(map: GameMap, L: Layout, winding: number): Pt[][] {
  const { geo, grid, ox, oy } = L;
  const W = geo.w;
  const adj = new Map<number, number[]>();
  for (const key of map.roads) {
    const [a, b] = key.split('-').map(Number);
    if (a >= grid.size || b >= grid.size) continue;
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
  }
  const isCity = new Set(map.cities.map((c) => c.hex));
  const out: Pt[][] = [];
  const k = 0.32 * W;

  for (const [h, nbs] of adj) {
    const [cx0, cy0] = geo.center(h);
    const cx = cx0 + ox,
      cy = cy0 + oy;
    const jitter = isCity.has(h) ? 0 : 0.13 * W;
    const hub: Pt = [cx + (hash2(h, 1, map.seed) - 0.5) * 2 * jitter, cy + (hash2(h, 2, map.seed) - 0.5) * 2 * jitter];
    // Endpoints on shared sides, slid along the side by a per-side hash (same for both hexes).
    const ends = nbs.map((nb) => {
      const [mx, my] = geo.edgeMid(h, nb);
      const [nx0, ny0] = geo.center(nb);
      const nx = (nx0 - cx0) / W,
        ny = (ny0 - cy0) / W; // outward unit normal
      const lo = Math.min(h, nb),
        hi = Math.max(h, nb);
      const slide = (hash2(lo, hi, map.seed + 7) - 0.5) * 0.36 * geo.R * (isCity.has(lo) || isCity.has(hi) ? 0.3 : 1);
      // Tangent along the side; orient consistently by using the lower-index hex as reference.
      const [lx0, ly0] = geo.center(lo);
      const [hx0, hy0] = geo.center(hi);
      const tx = -(hy0 - ly0) / W,
        ty = (hx0 - lx0) / W;
      return { p: [mx + ox + tx * slide, my + oy + ty * slide] as Pt, n: [nx, ny] as Pt, nb };
    });
    const amp = winding * WIND[map.terrain[h]] * 0.12 * W;
    const seedFor = (a: number, b: number) => hash2(h * 7 + a, b, map.seed + 3);
    if (ends.length === 2 && !isCity.has(h)) {
      const [a, b] = ends;
      out.push(wiggle(cubic(a.p, sub(a.p, mulp(a.n, k)), sub(b.p, mulp(b.n, k)), b.p), amp, seedFor(a.nb, b.nb)));
    } else {
      for (const e of ends) {
        const c2: Pt = [hub[0] + (e.p[0] - hub[0]) * 0.3, hub[1] + (e.p[1] - hub[1]) * 0.3];
        let pts = wiggle(cubic(e.p, sub(e.p, mulp(e.n, k)), c2, hub), amp, seedFor(e.nb, -1));
        // In a city the road hands over to the town's own main street (drawn by the raster layer).
        if (isCity.has(h)) {
          const cut = 0.24 * W;
          const i = pts.findIndex((p) => Math.hypot(p[0] - cx, p[1] - cy) < cut);
          if (i > 1) pts = pts.slice(0, i);
        }
        out.push(pts);
      }
    }
  }
  return out;
}

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const mulp = (a: Pt, s: number): Pt => [a[0] * s, a[1] * s];

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n = 28): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      u = 1 - t;
    const a = u * u * u,
      b = 3 * u * u * t,
      c = 3 * u * t * t,
      d = t * t * t;
    out.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
  }
  return out;
}

/** Displace a polyline sideways with a smooth random signal that vanishes (with zero slope) at both ends. */
function wiggle(pts: Pt[], amp: number, seed: number): Pt[] {
  if (amp <= 0) return pts;
  const ph = [seed * 6.28, seed * 17.1, seed * 31.7];
  const n = pts.length - 1;
  return pts.map((p, i) => {
    if (i === 0 || i === n) return p;
    const t = i / n;
    const env = Math.sin(Math.PI * t) ** 2;
    const s = Math.sin(2 * Math.PI * 1.5 * t + ph[0]) * 0.6 + Math.sin(2 * Math.PI * 2.7 * t + ph[1]) * 0.3 + Math.sin(2 * Math.PI * 4.3 * t + ph[2]) * 0.15;
    const a = pts[i - 1],
      b = pts[i + 1];
    let tx = b[0] - a[0],
      ty = b[1] - a[1];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    return [p[0] - ty * s * amp * env, p[1] + tx * s * amp * env];
  });
}
