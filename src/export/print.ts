import type { GameMap, PaperSize, PrintSettings, RenderSettings } from '../core/types';
import type { Layout, Rect } from '../render/layout';
import { MM_PER_INCH } from '../render/layout';
import { renderRegion } from '../render/render';

export const PAPER: Record<PaperSize, [number, number]> = {
  A4: [210, 297],
  A3: [297, 420],
  SRA3: [320, 450],
  Letter: [215.9, 279.4],
  Tabloid: [279.4, 431.8],
};

export interface Placement {
  region: Rect; // board mm
  x: number; // page mm
  y: number;
}

export interface PageSpec {
  w: number;
  h: number;
  placement: Placement;
  /** Trim box on the page (crop marks are drawn around it). */
  trim: Rect | null;
  label: string;
  /** Overlap guide positions on the page, for tiled output. */
  guidesX: number[];
  guidesY: number[];
}

export interface PrintPlan {
  pages: PageSpec[];
  cols: number;
  rows: number;
  note: string;
}

const SLUG = 10;

export function planPrint(L: Layout, p: PrintSettings): PrintPlan {
  const b = L.board;
  const bleed = p.bleedMm;
  const slug = p.cropMarks ? SLUG : 0;

  if (p.mode === 'single') {
    return {
      cols: 1,
      rows: 1,
      note: 'One sheet at full size: send this to a large-format printer or for mounting.',
      pages: [
        {
          w: b.w + 2 * (bleed + slug),
          h: b.h + 2 * (bleed + slug),
          placement: { region: { x: -bleed, y: -bleed, w: b.w + 2 * bleed, h: b.h + 2 * bleed }, x: slug, y: slug },
          trim: { x: slug + bleed, y: slug + bleed, w: b.w, h: b.h },
          label: 'Full board',
          guidesX: [],
          guidesY: [],
        },
      ],
    };
  }

  if (p.mode === 'panels') {
    const C = Math.max(1, p.panelCols),
      R = Math.max(1, p.panelRows);
    const pw = b.w / C,
      ph = b.h / R;
    const pages: PageSpec[] = [];
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++)
        pages.push({
          w: pw + 2 * (bleed + slug),
          h: ph + 2 * (bleed + slug),
          placement: { region: { x: c * pw - bleed, y: r * ph - bleed, w: pw + 2 * bleed, h: ph + 2 * bleed }, x: slug, y: slug },
          trim: { x: slug + bleed, y: slug + bleed, w: pw, h: ph },
          label: `Panel row ${r + 1}, col ${c + 1} of ${R}×${C}`,
          guidesX: [],
          guidesY: [],
        });
    return {
      cols: C,
      rows: R,
      note: `${C * R} panels of ${fmt(pw)} × ${fmt(ph)} mm, each with its own bleed — for folding or jigsaw-mounted boards.`,
      pages,
    };
  }

  // Tiled onto standard paper with overlap.
  const [pa, pb] = PAPER[p.paper];
  const total = { w: b.w + 2 * bleed, h: b.h + 2 * bleed };
  const option = (pw: number, ph: number) => {
    const cw = pw - 2 * p.paperMarginMm,
      ch = ph - 2 * p.paperMarginMm;
    const sx = cw - p.overlapMm,
      sy = ch - p.overlapMm;
    const nx = Math.max(1, Math.ceil((total.w - p.overlapMm) / sx));
    const ny = Math.max(1, Math.ceil((total.h - p.overlapMm) / sy));
    return { pw, ph, cw, ch, sx, sy, nx, ny };
  };
  const a = option(pa, pb),
    c = option(pb, pa);
  const o = a.nx * a.ny <= c.nx * c.ny ? a : c;
  const pages: PageSpec[] = [];
  for (let j = 0; j < o.ny; j++)
    for (let i = 0; i < o.nx; i++) {
      const rx = -bleed + i * o.sx,
        ry = -bleed + j * o.sy;
      const rw = Math.min(o.cw, total.w - i * o.sx),
        rh = Math.min(o.ch, total.h - j * o.sy);
      const gx: number[] = [],
        gy: number[] = [];
      if (i > 0) gx.push(p.paperMarginMm + p.overlapMm); // where the previous page ends
      if (i < o.nx - 1) gx.push(p.paperMarginMm + o.sx); // where the next page starts
      if (j > 0) gy.push(p.paperMarginMm + p.overlapMm);
      if (j < o.ny - 1) gy.push(p.paperMarginMm + o.sy);
      pages.push({
        w: o.pw,
        h: o.ph,
        placement: { region: { x: rx, y: ry, w: rw, h: rh }, x: p.paperMarginMm, y: p.paperMarginMm },
        // Board trim edge, if it falls on this page.
        trim: {
          x: p.paperMarginMm + (0 - rx),
          y: p.paperMarginMm + (0 - ry),
          w: b.w,
          h: b.h,
        },
        label: `Sheet ${j * o.nx + i + 1}/${o.nx * o.ny} · row ${j + 1}, col ${i + 1}`,
        guidesX: gx,
        guidesY: gy,
      });
    }
  return {
    cols: o.nx,
    rows: o.ny,
    note: `${o.nx * o.ny} ${p.paper} sheets (${o.nx}×${o.ny}, ${o.pw > o.ph ? 'landscape' : 'portrait'}) with ${p.overlapMm} mm overlap — for card stock you trim and join.`,
    pages,
  };
}

const fmt = (x: number) => (Math.round(x * 10) / 10).toString();

export interface ExportProgress {
  (fraction: number, message: string): void;
}

/** Render a board region at dpi in tiles and add it to the PDF. */
async function addRegion(
  doc: import('jspdf').jsPDF,
  map: GameMap,
  rs: RenderSettings,
  L: Layout,
  pl: Placement,
  dpi: number,
  onTile: () => void,
  quality: number,
) {
  const ppm = dpi / MM_PER_INCH;
  const tileMm = 2048 / ppm;
  const nx = Math.ceil(pl.region.w / tileMm - 1e-9);
  const ny = Math.ceil(pl.region.h / tileMm - 1e-9);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = pl.region.x + i * tileMm;
      const y = pl.region.y + j * tileMm;
      // Overlap interior tiles by one pixel to avoid hairline seams in some PDF viewers.
      const w = Math.min(tileMm, pl.region.w - i * tileMm) + (i < nx - 1 ? 1 / ppm : 0);
      const h = Math.min(tileMm, pl.region.h - j * tileMm) + (j < ny - 1 ? 1 / ppm : 0);
      const canvas = await renderRegion(map, rs, L, { x, y, w, h }, ppm);
      const data = canvas.toDataURL('image/jpeg', quality);
      doc.addImage(data, 'JPEG', pl.x + (x - pl.region.x), pl.y + (y - pl.region.y), canvas.width / ppm, canvas.height / ppm, undefined, 'NONE');
      canvas.width = canvas.height = 0;
      onTile();
    }
}

export function countTiles(plan: PrintPlan, dpi: number) {
  const tileMm = 2048 / (dpi / MM_PER_INCH);
  return plan.pages.reduce(
    (n, p) => n + Math.ceil(p.placement.region.w / tileMm - 1e-9) * Math.ceil(p.placement.region.h / tileMm - 1e-9),
    0,
  );
}

export async function exportPdf(
  map: GameMap,
  rs: RenderSettings,
  L: Layout,
  ps: PrintSettings,
  onProgress: ExportProgress,
): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const plan = planPrint(L, ps);
  const totalTiles = countTiles(plan, ps.dpi);
  let tiles = 0;
  let doc: import('jspdf').jsPDF | null = null;
  for (let pi = 0; pi < plan.pages.length; pi++) {
    const pg = plan.pages[pi];
    const orient = pg.w > pg.h ? 'landscape' : 'portrait';
    if (!doc) doc = new jsPDF({ unit: 'mm', format: [pg.w, pg.h], orientation: orient, compress: true });
    else doc.addPage([pg.w, pg.h], orient);
    onProgress(tiles / totalTiles, `Rendering page ${pi + 1} of ${plan.pages.length}…`);
    await addRegion(doc, map, rs, L, pg.placement, ps.dpi, () => {
      tiles++;
      onProgress(tiles / totalTiles, `Rendering page ${pi + 1} of ${plan.pages.length}…`);
    }, 0.93);
    drawPageMarks(doc, pg, ps, plan, L, rs);
  }
  onProgress(1, 'Writing PDF…');
  doc!.setProperties({ title: rs.title, subject: rs.subtitle, creator: 'Armed Conflict Map Generator' });
  return doc!.output('blob');
}

function drawPageMarks(doc: import('jspdf').jsPDF, pg: PageSpec, ps: PrintSettings, plan: PrintPlan, L: Layout, rs: RenderSettings) {
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.1);
  const bleed = ps.bleedMm;
  const mark = 5;
  const off = bleed + 1.5;
  const tiled = ps.mode === 'tiled';
  if (pg.trim && (ps.cropMarks || tiled)) {
    const t = pg.trim;
    const pageW = pg.w,
      pageH = pg.h;
    const xs = [t.x, t.x + t.w],
      ys = [t.y, t.y + t.h];
    const reg = pg.placement;
    const inRegionX = (x: number) => x >= reg.x - 0.01 && x <= reg.x + reg.region.w + 0.01;
    const inRegionY = (y: number) => y >= reg.y - 0.01 && y <= reg.y + reg.region.h + 0.01;
    for (const x of xs)
      for (const y of ys) {
        if (tiled && !(inRegionX(x) && inRegionY(y))) continue;
        const sx = x === t.x ? -1 : 1,
          sy = y === t.y ? -1 : 1;
        // Horizontal mark (outside along x), vertical mark (outside along y).
        const hx0 = x + sx * off,
          hx1 = x + sx * (off + mark);
        const vy0 = y + sy * off,
          vy1 = y + sy * (off + mark);
        if (hx1 >= 0 && hx1 <= pageW) doc.line(hx0, y, hx1, y);
        if (vy1 >= 0 && vy1 <= pageH) doc.line(x, vy0, x, vy1);
      }
  }
  if (tiled) {
    // Overlap guides in the margins.
    doc.setLineDashPattern([1, 1], 0);
    const m = ps.paperMarginMm;
    for (const gx of pg.guidesX) {
      doc.line(gx, 1, gx, m - 1);
      doc.line(gx, pg.h - m + 1, gx, pg.h - 1);
    }
    for (const gy of pg.guidesY) {
      doc.line(1, gy, m - 1, gy);
      doc.line(pg.w - m + 1, gy, pg.w - 1, gy);
    }
    doc.setLineDashPattern([], 0);
  }
  const showLabel = ps.cropMarks || tiled;
  if (showLabel) {
    doc.setFontSize(6);
    doc.setTextColor(60, 60, 60);
    const info = `${rs.title} — ${pg.label} — board ${fmt(L.board.w)}×${fmt(L.board.h)} mm — bleed ${ps.bleedMm} mm — ${ps.dpi} dpi`;
    const y = tiled ? Math.max(2.5, ps.paperMarginMm / 2) : 4;
    doc.text(info, tiled ? ps.paperMarginMm : SLUG + bleed + 8, y, { baseline: 'middle' });
  }
  void plan;
}

// ---------------------------------------------------------------------------------------

export function maxCanvasPixels(): number {
  const ua = navigator.userAgent;
  const safari = /Safari\//.test(ua) && !/Chrome\/|Chromium\//.test(ua);
  return safari ? 16_000_000 : 120_000_000;
}

export async function exportPng(map: GameMap, rs: RenderSettings, L: Layout, ps: PrintSettings, onProgress: ExportProgress): Promise<Blob> {
  const ppm = ps.dpi / MM_PER_INCH;
  const b = ps.bleedMm;
  const region = { x: -b, y: -b, w: L.board.w + 2 * b, h: L.board.h + 2 * b };
  const px = Math.round(region.w * ppm) * Math.round(region.h * ppm);
  if (px > maxCanvasPixels() || region.w * ppm > 32000 || region.h * ppm > 32000)
    throw new Error(
      `A ${Math.round(region.w * ppm)}×${Math.round(region.h * ppm)} px PNG is too large for this browser. Lower the DPI or use PDF export.`,
    );
  const canvas = await renderRegion(map, rs, L, region, ppm, { onProgress: (f) => onProgress(f * 0.9, 'Rendering…') });
  onProgress(0.92, 'Encoding PNG…');
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((bl) => (bl ? res(bl) : rej(new Error('PNG encoding failed'))), 'image/png'));
  return withPngDpi(blob, ps.dpi);
}

/** Insert a pHYs chunk so print software picks up the intended physical size. */
async function withPngDpi(blob: Blob, dpi: number): Promise<Blob> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const ppmUnits = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // 'pHYs'
  dv.setUint32(8, ppmUnits);
  dv.setUint32(12, ppmUnits);
  chunk[16] = 1;
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  // Insert right after IHDR (8-byte signature + 25-byte IHDR chunk).
  const at = 33;
  const out = new Uint8Array(buf.length + chunk.length);
  out.set(buf.subarray(0, at), 0);
  out.set(chunk, at);
  out.set(buf.subarray(at), at + chunk.length);
  return new Blob([out], { type: 'image/png' });
}

let crcTable: Uint32Array | null = null;
function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
