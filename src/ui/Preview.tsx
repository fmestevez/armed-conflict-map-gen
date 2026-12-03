import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BalanceReport } from '../core/balance';
import { hexLabel } from '../core/coords';
import { hasRoad, paintTerrain, setRoad, toggleCity } from '../core/edit';
import { TERRAIN_BENEFIT, TERRAIN_LABEL, type GameMap, type RenderSettings, type Terrain } from '../core/types';
import type { Layout, Rect } from '../render/layout';
import { PLAYER_COLORS } from '../render/palette';
import { CancelledError, renderRegion } from '../render/render';
import { CityNameInput } from './CityNameInput';

export type Tool = 'inspect' | 'terrain' | 'road' | 'city';
export type Overlay = 'none' | 'draft' | 'territory';

interface Props {
  map: GameMap;
  rs: RenderSettings;
  layout: Layout;
  balance: BalanceReport;
  tool: Tool;
  brush: Exclude<Terrain, 'city'>;
  overlay: Overlay;
  onBeginEdit: () => void;
  onEdit: (m: GameMap) => void;
  onRenameCity: (hex: number, name: string) => void;
}

const TERRITORY_HUES = [0, 210, 45, 130, 280, 20, 180, 320, 90, 240, 60, 160];

export function Preview({ map, rs, layout, balance, tool, brush, overlay, onBeginEdit, onEdit, onRenameCity }: Props) {
  const [renaming, setRenaming] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const overRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 800, h: 600 });
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [hover, setHover] = useState<{ hex: number; x: number; y: number } | null>(null);
  const anchor = useRef<{ bx: number; by: number; cx: number; cy: number } | null>(null);
  const hoverHex = hover ? hover.hex : -1;
  const [scrollTick, setScrollTick] = useState(0);

  const board = layout.board;
  const fit = Math.min(box.w / board.w, box.h / board.h) * 0.97;
  const css = fit * zoom;
  const dpr = window.devicePixelRatio || 1;
  // The full-board image is capped; zoomed-in views get a sharp render of just the visible area.
  const cap = Math.sqrt(12e6 / (board.w * board.h));
  const ppm = Math.min(cap, 2 ** (Math.round(Math.log2(css * dpr) * 4) / 4));

  // Size the "fit" zoom from the outer frame, not the scrolling area: scrollbars appearing or
  // disappearing inside it must not change the fit, or zooming near the edge loops forever.
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth - 24, h: el.clientHeight - 24 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // --- Base render: latest-wins queue so painting never piles up work. ---
  const latest = useRef({ map, rs, layout, ppm });
  latest.current = { map, rs, layout, ppm };
  const running = useRef(false);
  const pending = useRef(false);
  const kick = useCallback(async () => {
    if (running.current) {
      pending.current = true;
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      const { map, rs, layout, ppm } = latest.current;
      const b = layout.board;
      // A stale frame is still drawn: during continuous painting it beats a frozen preview.
      const off = await renderRegion(map, rs, layout, { x: 0, y: 0, w: b.w, h: b.h }, ppm);
      const cv = baseRef.current;
      if (cv) {
        cv.width = off.width;
        cv.height = off.height;
        cv.getContext('2d')!.drawImage(off, 0, 0);
      }
    } catch (e) {
      if (!(e instanceof CancelledError) && !(e instanceof Error && e.message === 'stale scene')) console.error(e);
    } finally {
      running.current = false;
      if (pending.current) {
        pending.current = false;
        kick();
      } else setBusy(false);
    }
  }, []);
  useEffect(() => {
    kick();
  }, [map, rs, layout, ppm, kick]);

  // --- Detail render: only the visible part of the board, at screen resolution. ---
  const detailRef = useRef<HTMLCanvasElement>(null);
  const [detail, setDetail] = useState<Rect | null>(null);
  const needDetail = css * dpr > ppm * 1.1;
  const detailState = useRef({ running: false, pending: false, timer: 0 });
  const viewRef = useRef({ css, dpr, needDetail });
  viewRef.current = { css, dpr, needDetail };
  const renderDetail = useCallback(async () => {
    const st = detailState.current;
    if (st.running) {
      st.pending = true;
      return;
    }
    const el = scrollRef.current,
      bd = boardRef.current;
    const { css, dpr, needDetail } = viewRef.current;
    if (!el || !bd || !needDetail) {
      setDetail(null);
      return;
    }
    const { map, rs, layout } = latest.current;
    const b = layout.board;
    const margin = 0.15;
    const vw = el.clientWidth / css,
      vh = el.clientHeight / css;
    const x0 = Math.max(0, (el.scrollLeft - bd.offsetLeft) / css - vw * margin);
    const y0 = Math.max(0, (el.scrollTop - bd.offsetTop) / css - vh * margin);
    const region = { x: x0, y: y0, w: Math.min(b.w - x0, vw * (1 + 2 * margin)), h: Math.min(b.h - y0, vh * (1 + 2 * margin)) };
    if (region.w <= 0 || region.h <= 0) return;
    const dppm = Math.min(css * dpr, Math.sqrt(16e6 / (region.w * region.h)));
    st.running = true;
    setBusy(true);
    try {
      const off = await renderRegion(map, rs, layout, region, dppm);
      const cv = detailRef.current;
      if (cv && !st.pending) {
        cv.width = off.width;
        cv.height = off.height;
        cv.getContext('2d')!.drawImage(off, 0, 0);
        setDetail(region);
      }
    } catch (e) {
      if (!(e instanceof CancelledError) && !(e instanceof Error && e.message === 'stale scene')) console.error(e);
    } finally {
      st.running = false;
      if (st.pending) {
        st.pending = false;
        renderDetail();
      } else if (!running.current) setBusy(false);
    }
  }, []);
  const scheduleDetail = useCallback(() => {
    const st = detailState.current;
    clearTimeout(st.timer);
    st.timer = window.setTimeout(renderDetail, 160);
  }, [renderDetail]);
  useEffect(() => {
    scheduleDetail();
  }, [map, rs, layout, css, needDetail, scheduleDetail]);

  // Keep the board point under the cursor fixed while zooming.
  const boardRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const cssRef = useRef(css);
  cssRef.current = css;
  useLayoutEffect(() => {
    const a = anchor.current;
    const el = scrollRef.current;
    const bd = boardRef.current;
    if (!a || !el || !bd) return;
    el.scrollLeft = bd.offsetLeft + a.bx * css - a.cx;
    el.scrollTop = bd.offsetTop + a.by * css - a.cy;
    anchor.current = null;
  }, [css]);

  /** Zoom to z keeping the point at (cx, cy) — relative to the viewport — in place. */
  const zoomTo = (z: number, cx?: number, cy?: number) => {
    const el = scrollRef.current!;
    const bd = boardRef.current!;
    const nz = Math.max(0.5, Math.min(12, z));
    if (nz === zoomRef.current) return;
    const er = el.getBoundingClientRect();
    const px = cx ?? el.clientWidth / 2;
    const py = cy ?? el.clientHeight / 2;
    // Several wheel events can arrive before React re-renders: keep the first anchor.
    if (!anchor.current) {
      const br = bd.getBoundingClientRect();
      anchor.current = {
        bx: (er.left + px - br.left) / cssRef.current,
        by: (er.top + py - br.top) / cssRef.current,
        cx: px,
        cy: py,
      };
    }
    zoomRef.current = nz;
    setZoom(nz);
  };

  // Mouse wheel / trackpad pinch zoom around the cursor.
  useEffect(() => {
    const el = scrollRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const dy = Math.max(-120, Math.min(120, e.deltaY * unit));
      const k = e.ctrlKey ? 0.01 : 0.0022; // pinch gestures arrive as ctrl+wheel with small deltas
      const r = el.getBoundingClientRect();
      zoomTo(zoomRef.current * Math.exp(-dy * k), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Overlay (hover, draft/territory) ---
  useEffect(() => {
    // The overlay only covers the visible window, whatever the zoom.
    const cv = overRef.current!;
    const el = scrollRef.current!;
    const bd = boardRef.current!;
    const w = Math.round(el.clientWidth * dpr),
      h = Math.round(el.clientHeight * dpr);
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
      cv.style.width = `${el.clientWidth}px`;
      cv.style.height = `${el.clientHeight}px`;
    }
    const er = el.getBoundingClientRect(),
      br = bd.getBoundingClientRect();
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(css * dpr, 0, 0, css * dpr, (br.left - er.left) * dpr, (br.top - er.top) * dpr);
    const { geo, ox, oy } = layout;
    const hexPath = (i: number, inset = 0) => {
      const cs = geo.corners(i, inset);
      ctx.beginPath();
      cs.forEach(([x, y], k) => (k ? ctx.lineTo(x + ox, y + oy) : ctx.moveTo(x + ox, y + oy)));
      ctx.closePath();
    };

    if (overlay !== 'none' && balance.cities.length) {
      for (let i = 0; i < layout.grid.size; i++) {
        const owner = balance.territoryOf[i];
        if (owner < 0) continue;
        let fill: string;
        if (overlay === 'territory') fill = `hsla(${TERRITORY_HUES[owner % TERRITORY_HUES.length]}, 75%, 50%, 0.33)`;
        else {
          const seat = balance.draftOwners[owner];
          fill = seat >= 0 ? hexA(PLAYER_COLORS[seat % 6].color, 0.4) : 'rgba(120,120,120,0.35)';
        }
        hexPath(i);
        ctx.fillStyle = fill;
        ctx.fill();
      }
      const W = rs.hexMm;
      balance.cities.forEach((c, k) => {
        const [cx, cy] = geo.center(c.hex);
        const seat = balance.draftOwners[k];
        hexPath(c.hex, W * 0.03);
        ctx.lineWidth = W * 0.06;
        ctx.strokeStyle = overlay === 'draft' ? (seat >= 0 ? PLAYER_COLORS[seat % 6].color : '#888') : `hsl(${TERRITORY_HUES[k % 12]},75%,45%)`;
        ctx.stroke();
        const label = overlay === 'draft' ? `${seat >= 0 ? `P${seat + 1}` : 'free'} · ${Math.round(c.value * 100)}` : `${c.territory} hexes`;
        ctx.font = `700 ${W * 0.1}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const ty = cy + oy + W * 0.25;
        const tw = ctx.measureText(label).width + W * 0.08;
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(cx + ox - tw / 2, ty - W * 0.07, tw, W * 0.14);
        ctx.fillStyle = '#fff';
        ctx.fillText(label, cx + ox, ty);
      });
    }

    if (hoverHex >= 0 && tool !== 'inspect') {
      hexPath(hoverHex);
      ctx.lineWidth = Math.max(0.6, rs.hexMm * 0.03);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.stroke();
      ctx.lineWidth = Math.max(0.3, rs.hexMm * 0.012);
      ctx.strokeStyle = 'rgba(0,0,0,0.9)';
      ctx.stroke();
    }
  }, [overlay, balance, hoverHex, layout, css, dpr, board.w, board.h, rs.hexMm, tool, scrollTick, box]);

  // --- Pointer interaction ---
  const drag = useRef<{ mode: 'pan' | 'edit'; sx: number; sy: number; sl: number; st: number; last: number; roadOn?: boolean } | null>(null);
  const mapRef = useRef(map);
  mapRef.current = map;

  const hexAtEvent = (e: React.PointerEvent | React.MouseEvent) => {
    const r = boardRef.current!.getBoundingClientRect();
    const bx = (e.clientX - r.left) / css,
      by = (e.clientY - r.top) / css;
    return layout.geo.hexAt(bx - layout.ox, by - layout.oy);
  };

  const applyAt = (hex: number, first: boolean) => {
    const d = drag.current!;
    let m = mapRef.current;
    if (hex < 0) return;
    if (tool === 'terrain') m = paintTerrain(m, hex, brush);
    else if (tool === 'city') {
      if (first) m = toggleCity(m, hex);
    } else if (tool === 'road') {
      if (d.last >= 0 && d.last !== hex) {
        if (d.roadOn === undefined) d.roadOn = !hasRoad(m, d.last, hex);
        m = setRoad(m, d.last, hex, d.roadOn);
      }
    }
    d.last = hex;
    if (m !== mapRef.current) {
      mapRef.current = m;
      onEdit(m);
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const el = scrollRef.current!;
    (e.target as Element).setPointerCapture(e.pointerId);
    if (tool === 'inspect' || e.button === 1 || e.button === 2) {
      drag.current = { mode: 'pan', sx: e.clientX, sy: e.clientY, sl: el.scrollLeft, st: el.scrollTop, last: -1 };
      return;
    }
    const hex = hexAtEvent(e);
    if (hex < 0) return;
    onBeginEdit();
    drag.current = { mode: 'edit', sx: 0, sy: 0, sl: 0, st: 0, last: tool === 'road' ? hex : -1 };
    applyAt(hex, true);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const hex = hexAtEvent(e);
    const r = scrollRef.current!.getBoundingClientRect();
    setHover({ hex, x: e.clientX - r.left, y: e.clientY - r.top });
    const d = drag.current;
    if (!d) return;
    if (d.mode === 'pan') {
      const el = scrollRef.current!;
      el.scrollLeft = d.sl - (e.clientX - d.sx);
      el.scrollTop = d.st - (e.clientY - d.sy);
    } else if (hex !== d.last) applyAt(hex, false);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    // A click (not a drag) on a city with the Inspect tool opens the rename box.
    if (d && d.mode === 'pan' && tool === 'inspect' && e.button === 0 && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) {
      const hex = hexAtEvent(e);
      setRenaming(map.cities.some((c) => c.hex === hex) ? hex : null);
    }
  };
  const renameCity = renaming !== null ? map.cities.find((c) => c.hex === renaming) : undefined;

  const hovered = hover && hover.hex >= 0 ? hover.hex : -1;
  const hoverCity = hovered >= 0 ? balance.cities.find((c) => c.hex === hovered) : undefined;
  const cityIdx = hoverCity ? balance.cities.indexOf(hoverCity) : -1;
  const terrainOf: Terrain | undefined = hovered >= 0 ? map.terrain[hovered] : undefined;

  return (
    <div className="preview-wrap" ref={wrapRef}>
      <canvas ref={overRef} className="over" />
      <div
        className="preview"
        ref={scrollRef}
        onContextMenu={(e) => e.preventDefault()}
        onScroll={() => {
          setScrollTick((t) => t + 1);
          scheduleDetail();
        }}
      >
        <div className="board" ref={boardRef} style={{ width: board.w * css, height: board.h * css }}>
          <canvas ref={baseRef} className="base" style={{ width: board.w * css, height: board.h * css }} />
          <canvas
            ref={detailRef}
            className="detail"
            style={
              detail && needDetail
                ? { left: detail.x * css, top: detail.y * css, width: detail.w * css, height: detail.h * css }
                : { display: 'none' }
            }
          />
          <div
            className={`hit tool-${tool}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={() => setHover(null)}
            onDoubleClick={(e) => {
              if (tool === 'city') return; // the Cities tool uses clicks to add/remove
              const hex = hexAtEvent(e);
              if (map.cities.some((c) => c.hex === hex)) setRenaming(hex);
            }}
          />
          {renameCity &&
            (() => {
              const [cx, cy] = layout.geo.center(renameCity.hex);
              return (
                <div className="rename-pop" style={{ left: (cx + layout.ox) * css, top: (cy + layout.oy) * css }} onPointerDown={(e) => e.stopPropagation()}>
                  <span className="rename-label">Rename city</span>
                  <CityNameInput
                    key={renameCity.hex}
                    value={renameCity.name}
                    autoFocus
                    showDice
                    taken={map.cities.map((c) => c.name)}
                    onCommit={(name) => onRenameCity(renameCity.hex, name)}
                    onDone={() => setRenaming(null)}
                  />
                  <span className="rename-hint">Enter to save · Esc to cancel</span>
                </div>
              );
            })()}
        </div>
      </div>
        {hover && hovered >= 0 && terrainOf && !drag.current && (
          <div className="tooltip" style={{ left: hover.x + 16, top: hover.y + 16 }}>
            <b>{hexLabel(layout.grid.col(hovered), layout.grid.row(hovered), rs.coordFormat)}</b> · {TERRAIN_LABEL[terrainOf]}
            {terrainOf !== 'water' ? ` (defence +${TERRAIN_BENEFIT[terrainOf]})` : ' (impassable)'}
            {hoverCity && (
              <div className="tt-city">
                <b>{hoverCity.name}</b> — value {Math.round(hoverCity.value * 100)}
                <br />
                Ring {hoverCity.ring.toFixed(1)} · nearest city {Number.isFinite(hoverCity.isolation) ? hoverCity.isolation.toFixed(1) : '∞'} · hinterland {hoverCity.territory} · roads {hoverCity.roadLinks}
                {balance.draftOwners[cityIdx] >= 0 && <><br />Simulated draft: Player {balance.draftOwners[cityIdx] + 1}</>}
                {tool !== 'city' && <div className="tt-hint">{tool === 'inspect' ? 'Click' : 'Double-click'} to rename</div>}
              </div>
            )}
          </div>
        )}
      <div className="zoombar">
        <button onClick={() => zoomTo(zoom / 1.25)} title="Zoom out">−</button>
        <button onClick={() => setZoom(1)} title="Fit to window (scroll the mouse wheel to zoom)">{Math.round(zoom * 100)}%</button>
        <button onClick={() => zoomTo(zoom * 1.25)} title="Zoom in">+</button>
        {busy && <span className="spinner" title="Rendering" />}
      </div>
    </div>
  );
}

function hexA(hex: string, a: number) {
  const h = hex.replace('#', '');
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
}
