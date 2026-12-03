import { describe, expect, it } from "vitest";
import {
  DEFAULT_GENERATION,
  generateMap,
  landComponents,
} from "../src/core/generate";
import { analyzeBalance } from "../src/core/balance";
import { HexGeometry, HexGrid } from "../src/core/hex";

describe("hex grid", () => {
  for (const o of ["flat", "pointy"] as const)
    for (const even of [false, true]) {
      it(`${o}${even ? " (even offset)" : ""}: neighbours are symmetric and point lookup round-trips`, () => {
        const g = new HexGrid(9, 7, o, even);
        const geo = new HexGeometry(g, 30);
        for (let i = 0; i < g.size; i++) {
          for (const n of g.neighbors(i)) {
            expect(g.neighbors(n)).toContain(i);
            expect(g.distance(i, n)).toBe(1);
            const [ax, ay] = geo.center(i);
            const [bx, by] = geo.center(n);
            expect(Math.hypot(ax - bx, ay - by)).toBeCloseTo(30, 5);
          }
          const [x, y] = geo.center(i);
          expect(geo.hexAt(x + 3, y - 4)).toBe(i);
        }
        // Which columns (flat) or rows (pointy) sit lower / further right.
        const shifted =
          o === "flat"
            ? geo.center(g.index(0, 0))[1] > geo.center(g.index(1, 0))[1]
            : geo.center(g.index(0, 0))[0] > geo.center(g.index(0, 1))[0];
        expect(shifted).toBe(even);
      });
    }
});

describe("generation", () => {
  it("produces connected land, correct city count and roads to every city", () => {
    for (let seed = 1; seed <= 20; seed++) {
      for (const waterMode of [
        "lakes",
        "coast",
        "scattered",
        "none",
      ] as const) {
        const s = {
          ...DEFAULT_GENERATION,
          seed,
          waterMode,
          balanceAware: false,
        };
        const m = generateMap(s);
        const g = new HexGrid(m.cols, m.rows, m.orientation);
        expect(landComponents(g, m.terrain).length).toBe(1);
        expect(m.cities.length).toBe(12);
        expect(new Set(m.cities.map((c) => c.name)).size).toBe(12);
        const b = analyzeBalance(m, DEFAULT_GENERATION.players);
        expect(b.metrics.find((x) => x.key === "connect")!.score).toBe(100);
      }
    }
  });

  it("balance-aware generation scores at least as well", () => {
    let plain = 0,
      aware = 0;
    for (let seed = 1; seed <= 10; seed++) {
      plain += analyzeBalance(
        generateMap({ ...DEFAULT_GENERATION, seed, balanceAware: false }),
        DEFAULT_GENERATION.players,
      ).overall;
      aware += analyzeBalance(
        generateMap({ ...DEFAULT_GENERATION, seed }),
        DEFAULT_GENERATION.players,
      ).overall;
    }
    console.log("avg plain", plain / 10, "aware", aware / 10);
    expect(aware).toBeGreaterThanOrEqual(plain);
  });

  it("report sample", () => {
    const m = generateMap(DEFAULT_GENERATION);
    const b = analyzeBalance(m, DEFAULT_GENERATION.players);
    console.log(
      b.overall,
      b.grade,
      b.metrics.map((x) => `${x.label}:${x.score}`).join(" "),
      b.warnings,
      b.seatStrength.map((x) => x.toFixed(3)),
    );
    const t0 = performance.now();
    generateMap({ ...DEFAULT_GENERATION, cols: 40, rows: 28, cityCount: 24 });
    console.log("large gen ms", performance.now() - t0);
  });
});

import { planPrint } from "../src/export/print";
import { computeLayout } from "../src/render/layout";
import { DEFAULT_PRINT, DEFAULT_RENDER } from "../src/ui/state";

describe("print planning", () => {
  const m = generateMap({ ...DEFAULT_GENERATION, balanceAware: false });
  const L = computeLayout(m, DEFAULT_RENDER);
  it("single sheet = board + bleed + slug", () => {
    const p = planPrint(L, {
      ...DEFAULT_PRINT,
      mode: "single",
      bleedMm: 3,
      cropMarks: true,
    });
    expect(p.pages).toHaveLength(1);
    expect(p.pages[0].w).toBeCloseTo(L.board.w + 26, 5);
    expect(p.pages[0].trim!.w).toBeCloseTo(L.board.w, 5);
  });
  it("panels tile the board exactly", () => {
    const p = planPrint(L, {
      ...DEFAULT_PRINT,
      mode: "panels",
      panelCols: 3,
      panelRows: 2,
      bleedMm: 0,
      cropMarks: false,
    });
    expect(p.pages).toHaveLength(6);
    const area = p.pages.reduce(
      (s, pg) => s + pg.placement.region.w * pg.placement.region.h,
      0,
    );
    expect(area).toBeCloseTo(L.board.w * L.board.h, 3);
  });
  it("tiled pages cover the whole board and fit the paper", () => {
    const ps = {
      ...DEFAULT_PRINT,
      mode: "tiled" as const,
      paper: "A4" as const,
    };
    const p = planPrint(L, ps);
    for (const pg of p.pages) {
      expect(pg.placement.x + pg.placement.region.w).toBeLessThanOrEqual(
        pg.w - ps.paperMarginMm + 1e-6,
      );
      expect(pg.placement.y + pg.placement.region.h).toBeLessThanOrEqual(
        pg.h - ps.paperMarginMm + 1e-6,
      );
    }
    const maxX = Math.max(
      ...p.pages.map((pg) => pg.placement.region.x + pg.placement.region.w),
    );
    const maxY = Math.max(
      ...p.pages.map((pg) => pg.placement.region.y + pg.placement.region.h),
    );
    expect(maxX).toBeCloseTo(L.board.w + ps.bleedMm, 5);
    expect(maxY).toBeCloseTo(L.board.h + ps.bleedMm, 5);
  });
});
