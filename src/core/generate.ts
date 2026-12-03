import { HexGeometry, HexGrid } from './hex';
import { Simplex } from './noise';
import { cityNames } from './names';
import { mulberry32, shuffle, type Rng } from './rng';
import { dijkstra } from './dijkstra';
import { analyzeBalance } from './balance';
import { roadKey, type City, type GameMap, type GenerationSettings, type Terrain } from './types';

export const DEFAULT_GENERATION: GenerationSettings = {
  seed: 1234,
  cols: 16,
  rows: 10,
  orientation: 'flat',
  mix: { fields: 34, forest: 28, hills: 22, water: 16 },
  clumping: 0.55,
  waterMode: 'coast',
  cityCount: 12,
  roadDensity: 0.45,
  roadSpurs: 0.5,
  balanceAware: true,
  players: 6,
};

export function generateMap(s: GenerationSettings): GameMap {
  const grid = new HexGrid(s.cols, s.rows, s.orientation);
  const rng = mulberry32(s.seed);
  const terrain = generateTerrain(grid, s, rng);
  const variation = Array.from({ length: grid.size }, () => rng());

  const base: GameMap = {
    cols: s.cols,
    rows: s.rows,
    orientation: s.orientation,
    terrain,
    variation,
    roads: [],
    cities: [],
    seed: s.seed,
  };

  const candidates = s.balanceAware ? 24 : 1;
  let best: GameMap | null = null;
  let bestScore = -Infinity;
  const names = cityNames(s.cityCount, mulberry32(s.seed ^ 0x5bd1e995));
  for (let k = 0; k < candidates; k++) {
    const crng = mulberry32((s.seed * 31 + k * 7919) >>> 0);
    const m = placeCitiesAndRoads(base, grid, s, crng, names);
    if (candidates === 1) return m;
    const score = analyzeBalance(m, s.players).overall;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best!;
}

/** Re-roll only the cities and roads, keeping the terrain (except old city hexes, which revert). */
export function rerollCitiesAndRoads(map: GameMap, s: GenerationSettings, seed: number, tries = 40): GameMap {
  const grid = new HexGrid(map.cols, map.rows, map.orientation, !!map.evenOffset);
  const terrain = map.terrain.map((t) => (t === 'city' ? 'fields' : t)) as Terrain[];
  const base: GameMap = { ...map, terrain, roads: [], cities: [] };
  const names = map.cities.length >= s.cityCount ? map.cities.map((c) => c.name) : cityNames(s.cityCount, mulberry32(seed));
  let best: GameMap | null = null;
  let bestScore = -Infinity;
  for (let k = 0; k < tries; k++) {
    const m = placeCitiesAndRoads(base, grid, s, mulberry32((seed * 131 + k * 104729) >>> 0), names);
    const score = analyzeBalance(m, s.players).overall;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best!;
}

/** Rebuild only the roads for the current terrain and cities. */
export function rerollRoads(map: GameMap, s: GenerationSettings, seed: number): GameMap {
  const grid = new HexGrid(map.cols, map.rows, map.orientation, !!map.evenOffset);
  const roads = buildRoads(grid, map.terrain, map.cities, s, mulberry32(seed));
  return { ...map, roads };
}

// ---------------------------------------------------------------------------

function generateTerrain(grid: HexGrid, s: GenerationSettings, rng: Rng): Terrain[] {
  const geo = new HexGeometry(grid, 1);
  const elevN = new Simplex(Math.floor(rng() * 1e9));
  const moistN = new Simplex(Math.floor(rng() * 1e9));
  const waterN = new Simplex(Math.floor(rng() * 1e9));
  const freq = 0.42 - 0.3 * s.clumping;
  const n = grid.size;

  const elev = new Float64Array(n);
  const moist = new Float64Array(n);
  const wet = new Float64Array(n);
  const coastSide = Math.floor(rng() * 8); // 4 sides + 4 corners
  const width = geo.maxX - geo.minX;
  const height = geo.maxY - geo.minY;

  for (let i = 0; i < n; i++) {
    const [x, y] = geo.center(i);
    elev[i] = elevN.fbm(x * freq, y * freq, 3);
    moist[i] = moistN.fbm(x * freq * 1.3 + 50, y * freq * 1.3, 3) + (rng() - 0.5) * 0.25 * (1 - s.clumping);
    let w = elev[i];
    if (s.waterMode === 'coast') {
      const u = (x - geo.minX) / width;
      const v = (y - geo.minY) / height;
      const side = [1 - u, u, 1 - v, v, (1 - u + 1 - v) / 2, (u + 1 - v) / 2, (1 - u + v) / 2, (u + v) / 2][coastSide];
      w = elev[i] * 0.45 - side * 1.6;
    } else if (s.waterMode === 'scattered') {
      w = waterN.fbm(x * 0.55, y * 0.55, 2) + elev[i] * 0.3;
    }
    wet[i] = w;
  }

  const mix = { ...s.mix };
  if (s.waterMode === 'none') mix.water = 0;
  const total = mix.fields + mix.forest + mix.hills + mix.water || 1;
  const nWater = Math.round((mix.water / total) * n);
  const nHills = Math.round((mix.hills / total) * n);
  const nForest = Math.round((mix.forest / total) * n);

  const terrain: Terrain[] = new Array(n).fill('fields');
  const byWet = [...Array(n).keys()].sort((a, b) => wet[a] - wet[b]);
  const isWater = new Uint8Array(n);
  for (let k = 0; k < nWater; k++) {
    terrain[byWet[k]] = 'water';
    isWater[byWet[k]] = 1;
  }
  const land = [...Array(n).keys()].filter((i) => !isWater[i]);
  land.sort((a, b) => elev[b] - elev[a]);
  for (let k = 0; k < Math.min(nHills, land.length); k++) terrain[land[k]] = 'hills';
  const rest = land.slice(nHills).sort((a, b) => moist[b] - moist[a]);
  for (let k = 0; k < Math.min(nForest, rest.length); k++) terrain[rest[k]] = 'forest';

  connectLand(grid, terrain);
  return terrain;
}

/** Ensure every land hex is reachable from every other by converting water hexes into land bridges. */
export function connectLand(grid: HexGrid, terrain: Terrain[]) {
  for (let guard = 0; guard < 50; guard++) {
    const comps = landComponents(grid, terrain);
    if (comps.length <= 1) return;
    comps.sort((a, b) => b.length - a.length);
    const main = new Set(comps[0]);
    const other = comps[1];
    // BFS from the other component through water to the main component.
    const prev = new Map<number, number>();
    const queue = [...other];
    for (const o of other) prev.set(o, -1);
    let hit = -1;
    while (queue.length && hit < 0) {
      const cur = queue.shift()!;
      for (const nb of grid.neighbors(cur)) {
        if (prev.has(nb)) continue;
        prev.set(nb, cur);
        if (main.has(nb)) {
          hit = nb;
          break;
        }
        queue.push(nb);
      }
    }
    if (hit < 0) return;
    let p = prev.get(hit)!;
    while (p >= 0 && terrain[p] === 'water') {
      terrain[p] = 'fields';
      p = prev.get(p)!;
    }
  }
}

export function landComponents(grid: HexGrid, terrain: Terrain[]): number[][] {
  const seen = new Uint8Array(grid.size);
  const out: number[][] = [];
  for (let i = 0; i < grid.size; i++) {
    if (seen[i] || terrain[i] === 'water') continue;
    const comp: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      comp.push(c);
      for (const nb of grid.neighbors(c)) {
        if (!seen[nb] && terrain[nb] !== 'water') {
          seen[nb] = 1;
          stack.push(nb);
        }
      }
    }
    out.push(comp);
  }
  return out;
}

function placeCitiesAndRoads(base: GameMap, grid: HexGrid, s: GenerationSettings, rng: Rng, names: string[]): GameMap {
  const terrain = base.terrain.slice();
  const cities = placeCities(grid, terrain, s.cityCount, rng, names);
  for (const c of cities) terrain[c.hex] = 'city';
  const roads = buildRoads(grid, terrain, cities, s, rng);
  return { ...base, terrain, cities, roads };
}

function edgeDistance(grid: HexGrid, i: number) {
  const c = grid.col(i);
  const r = grid.row(i);
  return Math.min(c, r, grid.cols - 1 - c, grid.rows - 1 - r);
}

function placeCities(grid: HexGrid, terrain: Terrain[], count: number, rng: Rng, names: string[]): City[] {
  const land = [...Array(grid.size).keys()].filter((i) => terrain[i] !== 'water');
  const chosen: number[] = [];
  const minDist = new Float64Array(grid.size).fill(Infinity);
  const target = Math.min(count, land.length);
  for (let k = 0; k < target; k++) {
    let best = -1;
    let bestScore = -Infinity;
    for (const i of land) {
      if (chosen.includes(i)) continue;
      const landNb = grid.neighbors(i).filter((n) => terrain[n] !== 'water').length;
      if (landNb < 2) continue;
      const dEdge = edgeDistance(grid, i);
      const spread = Math.min(minDist[i], dEdge * 2 + 1.5);
      const score = spread + rng() * 1.4 + landNb * 0.08 - (dEdge === 0 ? 0.6 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best < 0) break;
    chosen.push(best);
    for (const i of land) minDist[i] = Math.min(minDist[i], grid.distance(i, best));
  }
  return chosen.map((hex, k) => ({ hex, name: names[k] ?? `City ${k + 1}` }));
}

const BUILD_COST: Record<Terrain, number> = { fields: 1, forest: 1.7, hills: 2.6, city: 1.1, water: Infinity };

function findPath(grid: HexGrid, terrain: Terrain[], roads: Set<string>, from: number, to: number, rng: Rng): number[] | null {
  const jitter = new Float64Array(grid.size).map(() => 0.85 + rng() * 0.3);
  const { dist, prev } = dijkstra(
    grid.size,
    [from],
    (i) => grid.neighbors(i),
    (a, b) => {
      if (terrain[b] === 'water') return Infinity;
      if (roads.has(roadKey(a, b))) return 0.35;
      return BUILD_COST[terrain[b]] * jitter[b] + (terrain[b] === 'city' && b !== to ? 2.5 : 0);
    },
    to,
  );
  if (dist[to] === Infinity) return null;
  const path: number[] = [];
  for (let p = to; p >= 0; p = prev[p]) path.unshift(p);
  return path;
}

function buildRoads(grid: HexGrid, terrain: Terrain[], cities: City[], s: GenerationSettings, rng: Rng): string[] {
  const roads = new Set<string>();
  const hexes = cities.map((c) => c.hex);
  const k = hexes.length;
  if (k === 0) return [];

  // Candidate links: pairs sorted by distance; MST (Kruskal) first, then extras.
  const pairs: [number, number, number][] = [];
  for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) pairs.push([a, b, grid.distance(hexes[a], hexes[b])]);
  pairs.sort((x, y) => x[2] - y[2]);
  const parent = [...Array(k).keys()];
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const links: [number, number][] = [];
  const extras: [number, number][] = [];
  for (const [a, b] of pairs) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      parent[ra] = rb;
      links.push([a, b]);
    } else extras.push([a, b]);
  }
  // Extra links: near-neighbour pairs, chance scaled by density.
  const degree = new Array(k).fill(0);
  for (const [a, b] of links) (degree[a]++, degree[b]++);
  const nearest = extras.filter(([a, b]) => {
    const d = grid.distance(hexes[a], hexes[b]);
    const nnA = Math.min(...hexes.filter((_, j) => j !== a).map((h) => grid.distance(hexes[a], h)));
    return d <= nnA * 1.9 + 1;
  });
  for (const [a, b] of nearest) {
    const want = s.roadDensity * (degree[a] < 2 || degree[b] < 2 ? 1.3 : 0.9);
    if (rng() < want) {
      links.push([a, b]);
      degree[a]++;
      degree[b]++;
    }
  }

  links.sort((x, y) => grid.distance(hexes[x[0]], hexes[x[1]]) - grid.distance(hexes[y[0]], hexes[y[1]]));
  for (const [a, b] of links) {
    const path = findPath(grid, terrain, roads, hexes[a], hexes[b], rng);
    if (!path) continue;
    for (let i = 1; i < path.length; i++) roads.add(roadKey(path[i - 1], path[i]));
  }

  // Dead-end spurs winding into the countryside.
  const roadHexes = new Set<number>();
  for (const key of roads) for (const h of key.split('-')) roadHexes.add(+h);
  const spurCount = Math.round(s.roadSpurs * k * 1.1);
  const starts = shuffle([...roadHexes], rng);
  for (let sp = 0; sp < spurCount && sp < starts.length; sp++) {
    let cur = starts[sp];
    const len = 1 + Math.floor(rng() * 3);
    for (let step = 0; step < len; step++) {
      const opts = grid.neighbors(cur).filter((nb) => terrain[nb] !== 'water' && terrain[nb] !== 'city' && !roadHexes.has(nb));
      if (!opts.length) break;
      const nb = opts[Math.floor(rng() * opts.length)];
      roads.add(roadKey(cur, nb));
      roadHexes.add(nb);
      cur = nb;
    }
  }
  return [...roads];
}
