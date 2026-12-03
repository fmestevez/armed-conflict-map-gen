import { HexGrid } from './hex';
import { dijkstra } from './dijkstra';
import { mulberry32 } from './rng';
import { roadKey, TERRAIN_BENEFIT, type GameMap } from './types';

export interface CityStats {
  hex: number;
  name: string;
  /** Mean terrain benefit of land areas around the city (0–4). */
  ring: number;
  /** Movement distance to the nearest other city. */
  isolation: number;
  /** Hexes closer (by movement) to this city than to any other. */
  territory: number;
  roadLinks: number;
  landNeighbors: number;
  /** Combined strategic value, ~0.3 – 1.3 */
  value: number;
}

export interface Metric {
  key: string;
  label: string;
  score: number; // 0..100
  weight: number;
  detail: string;
}

export interface BalanceReport {
  overall: number;
  grade: string;
  metrics: Metric[];
  cities: CityStats[];
  /** Owner seat per city in the reference draft (-1 = unassigned). */
  draftOwners: number[];
  /** Mean strength of each seat across simulated drafts. */
  seatStrength: number[];
  /** For each hex: index of the closest city (by movement), -1 for water/unreachable. */
  territoryOf: Int16Array;
  citiesPerPlayer: number;
  warnings: string[];
}

/** Cities per player according to the rules (12 cities); generalised for other counts. */
export function citiesPerPlayer(cityCount: number, players: number) {
  if (players <= 0) return 0;
  return Math.floor(cityCount / players);
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const cv = (a: number[]) => {
  const m = mean(a);
  if (!m) return 0;
  return Math.sqrt(mean(a.map((x) => (x - m) ** 2))) / m;
};

export function analyzeBalance(map: GameMap, players: number): BalanceReport {
  const grid = new HexGrid(map.cols, map.rows, map.orientation, !!map.evenOffset);
  const { terrain } = map;
  const roads = new Set(map.roads);
  const warnings: string[] = [];
  const cityHexes = map.cities.map((c) => c.hex);
  const nC = cityHexes.length;

  // Movement cost, following the rules: roads are free-flowing, fields→fields is
  // possible for most infantry, other cross-country moves need the grey-dot units.
  const moveCost = (a: number, b: number) => {
    if (terrain[b] === 'water' || terrain[a] === 'water') return Infinity;
    if (roads.has(roadKey(a, b))) return 0.3;
    if (terrain[a] === 'fields' && terrain[b] === 'fields') return 1;
    return 1.6;
  };
  const nbrs = (i: number) => grid.neighbors(i);

  const landCount = terrain.filter((t) => t !== 'water').length;
  const empty: BalanceReport = {
    overall: 0,
    grade: '—',
    metrics: [],
    cities: [],
    draftOwners: [],
    seatStrength: [],
    territoryOf: new Int16Array(grid.size).fill(-1),
    citiesPerPlayer: 0,
    warnings: ['Place at least two cities to evaluate balance.'],
  };
  if (nC < 2) return empty;

  // Distances from every city.
  const distFrom = cityHexes.map((h) => dijkstra(grid.size, [h], nbrs, moveCost).dist);
  const multi = dijkstra(grid.size, cityHexes, nbrs, moveCost);
  const territoryOf = new Int16Array(grid.size).fill(-1);
  const territory = new Array(nC).fill(0);
  for (let i = 0; i < grid.size; i++) {
    if (multi.dist[i] < Infinity) {
      territoryOf[i] = multi.origin[i];
      territory[multi.origin[i]]++;
    }
  }

  const idealSpacing = Math.max(1.5, Math.sqrt(landCount / nC) * 1.1);
  const fairShare = landCount / nC;

  const cities: CityStats[] = map.cities.map((c, k) => {
    const land = grid.neighbors(c.hex).filter((n) => terrain[n] !== 'water');
    const ring = land.length ? mean(land.map((n) => TERRAIN_BENEFIT[terrain[n]])) : 0;
    let iso = Infinity;
    for (let j = 0; j < nC; j++) if (j !== k) iso = Math.min(iso, distFrom[k][cityHexes[j]]);
    const roadLinks = grid.neighbors(c.hex).filter((n) => roads.has(roadKey(c.hex, n))).length;
    const value =
      0.35 * clamp01(ring / 3) +
      0.25 * Math.min(1.5, (iso === Infinity ? idealSpacing * 1.5 : iso) / idealSpacing) +
      0.25 * Math.min(1.6, territory[k] / fairShare) +
      0.15 * (Math.min(roadLinks, 3) / 3);
    return { hex: c.hex, name: c.name, ring, isolation: iso, territory: territory[k], roadLinks, landNeighbors: land.length, value };
  });
  const values = cities.map((c) => c.value);

  // --- Draft simulation (snake order, as in "Assigning the Cities"). ---
  const P = Math.max(1, players);
  const perPlayer = citiesPerPlayer(nC, P);
  const nearDist = (k: number, set: number[]) => {
    let d = Infinity;
    for (const j of set) d = Math.min(d, distFrom[k][cityHexes[j]]);
    return d;
  };
  const runDraft = (noise: number, seed: number) => {
    const rng = mulberry32(seed);
    const owners = new Array(nC).fill(-1);
    const owned: number[][] = Array.from({ length: P }, () => []);
    const order: number[] = [];
    for (let round = 0; round < perPlayer; round++)
      for (let s = 0; s < P; s++) order.push(round % 2 === 0 ? s : P - 1 - s);
    for (const seat of order) {
      let best = -1;
      let bestScore = -Infinity;
      const others = owned.flatMap((o, s) => (s === seat ? [] : o));
      for (let k = 0; k < nC; k++) {
        if (owners[k] >= 0) continue;
        let sc = values[k];
        if (owned[seat].length) sc += 0.3 / (1 + nearDist(k, owned[seat]) / idealSpacing);
        if (others.length) sc -= 0.2 / (1 + nearDist(k, others) / idealSpacing);
        sc += (rng() - 0.5) * noise;
        if (sc > bestScore) ((bestScore = sc), (best = k));
      }
      owners[best] = seat;
      owned[seat].push(best);
    }
    const strength = owned.map((list, seat) => {
      if (!list.length) return 0;
      const others = owned.flatMap((o, s) => (s === seat ? [] : o));
      const base = mean(list.map((k) => values[k]));
      const cohesion =
        list.length > 1 ? mean(list.map((k) => 1 / (1 + nearDist(k, list.filter((j) => j !== k)) / idealSpacing))) : 0.5;
      const safety = others.length ? mean(list.map((k) => Math.min(2, nearDist(k, others) / idealSpacing))) : 1;
      return base + 0.25 * cohesion + 0.2 * safety;
    });
    return { owners, strength };
  };

  const reference = perPlayer > 0 ? runDraft(0, 1) : { owners: new Array(nC).fill(-1), strength: [] as number[] };
  const SIMS = 16;
  const seatStrength = new Array(P).fill(0);
  if (perPlayer > 0) {
    for (let s = 0; s < SIMS; s++) {
      const r = runDraft(0.15, 1000 + s);
      r.strength.forEach((v, i) => (seatStrength[i] += v / SIMS));
    }
  }

  // --- Metrics ---
  const metrics: Metric[] = [];

  const cityCv = cv(values);
  metrics.push({
    key: 'cities',
    label: 'City quality',
    score: Math.round(100 * clamp01(1 - cityCv * 2.2)),
    weight: 0.25,
    detail: `Cities differ in strategic value by ±${Math.round(cityCv * 100)}% (defensive ring, spacing, hinterland, roads).`,
  });

  if (perPlayer > 0) {
    const sMean = mean(seatStrength);
    const spread = sMean ? (Math.max(...seatStrength) - Math.min(...seatStrength)) / sMean : 0;
    metrics.push({
      key: 'draft',
      label: 'Draft fairness',
      score: Math.round(100 * clamp01(1 - spread * 2.5)),
      weight: 0.3,
      detail: `Simulated snake draft (${perPlayer} cities each): strongest vs weakest seat differ by ${Math.round(spread * 100)}%.`,
    });
  }

  const nn = cities.map((c) => c.isolation).filter((d) => d < Infinity);
  const nnCv = cv(nn);
  const minHex = Math.min(
    ...cityHexes.flatMap((a, i) => cityHexes.filter((_, j) => j > i).map((b) => grid.distance(a, b))),
  );
  metrics.push({
    key: 'spacing',
    label: 'City spacing',
    score: Math.round(100 * clamp01(1 - nnCv * 1.8) * (minHex <= 1 ? 0.6 : minHex === 2 ? 0.9 : 1)),
    weight: 0.15,
    detail: `Nearest-city distances vary by ±${Math.round(nnCv * 100)}%; closest pair is ${minHex} hex${minHex === 1 ? '' : 'es'} apart.`,
  });

  // Spatial symmetry: city value per half of the board, both axes.
  const halves = (axis: 'col' | 'row') => {
    const lim = axis === 'col' ? map.cols / 2 : map.rows / 2;
    let a = 0,
      b = 0;
    cities.forEach((c) => {
      const pos = (axis === 'col' ? grid.col(c.hex) : grid.row(c.hex)) + 0.5;
      if (Math.abs(pos - lim) < 0.01) {
        a += c.value / 2;
        b += c.value / 2;
      } else if (pos < lim) a += c.value;
      else b += c.value;
    });
    return a + b ? Math.abs(a - b) / (a + b) : 0;
  };
  const imbLR = halves('col');
  const imbTB = halves('row');
  const imb = Math.max(imbLR, imbTB);
  metrics.push({
    key: 'spatial',
    label: 'Board symmetry',
    score: Math.round(100 * clamp01(1 - imb * 2.5)),
    weight: 0.15,
    detail: `City strength split left/right ${pct(imbLR)}, top/bottom ${pct(imbTB)} off even.`,
  });

  // Connectivity.
  const roadNbrs = (i: number) => grid.neighbors(i).filter((n) => roads.has(roadKey(i, n)));
  const roadReach = dijkstra(grid.size, [cityHexes[0]], roadNbrs, () => 1).dist;
  const roadConnected = cityHexes.filter((h) => roadReach[h] < Infinity).length;
  const landReach = distFrom[0];
  const landConnected = cityHexes.filter((h) => landReach[h] < Infinity).length;
  const isolatedLand = terrain.reduce((n, t, i) => n + (t !== 'water' && landReach[i] === Infinity ? 1 : 0), 0);
  const noRoad = cities.filter((c) => c.roadLinks === 0);
  let conn = (roadConnected / nC) * 0.5 + (landConnected / nC) * 0.5;
  if (isolatedLand) conn *= 0.9;
  metrics.push({
    key: 'connect',
    label: 'Connectivity',
    score: Math.round(100 * conn),
    weight: 0.15,
    detail: `${roadConnected}/${nC} cities on one road network, ${landConnected}/${nC} reachable over land.`,
  });

  const wsum = metrics.reduce((s, m) => s + m.weight, 0);
  const overall = Math.round(metrics.reduce((s, m) => s + m.score * m.weight, 0) / wsum);

  // --- Warnings ---
  if (nC < P) warnings.push(`Only ${nC} cities for ${P} players — every player needs at least one.`);
  const leftover = nC - perPlayer * P;
  if (leftover > 0 && perPlayer > 0)
    warnings.push(`${leftover} cit${leftover === 1 ? 'y stays' : 'ies stay'} unassigned with ${P} players (as in the 5-player rules).`);
  if (landConnected < nC) warnings.push(`${nC - landConnected} cit${nC - landConnected === 1 ? 'y is' : 'ies are'} cut off by water.`);
  else if (isolatedLand) warnings.push(`${isolatedLand} land hex${isolatedLand === 1 ? ' is' : 'es are'} unreachable (surrounded by water).`);
  for (const c of noRoad) warnings.push(`${c.name} has no road connection.`);
  if (roadConnected < nC && noRoad.length < nC - roadConnected)
    warnings.push('The road network is split into separate parts.');
  for (let i = 0; i < nC; i++)
    for (let j = i + 1; j < nC; j++)
      if (grid.distance(cityHexes[i], cityHexes[j]) <= 1) warnings.push(`${map.cities[i].name} and ${map.cities[j].name} are adjacent.`);
  for (const c of cities) if (c.landNeighbors <= 2) warnings.push(`${c.name} has only ${c.landNeighbors} land neighbours — very easy to encircle.`);
  const vMean = mean(values);
  const strong = cities.filter((c) => c.value > vMean * 1.3);
  const weak = cities.filter((c) => c.value < vMean * 0.7);
  if (strong.length) warnings.push(`Unusually strong: ${strong.map((c) => c.name).join(', ')}.`);
  if (weak.length) warnings.push(`Unusually weak: ${weak.map((c) => c.name).join(', ')}.`);

  const grade = overall >= 90 ? 'A' : overall >= 80 ? 'B' : overall >= 70 ? 'C' : overall >= 55 ? 'D' : 'F';
  return {
    overall,
    grade,
    metrics,
    cities,
    draftOwners: reference.owners,
    seatStrength,
    territoryOf,
    citiesPerPlayer: perPlayer,
    warnings,
  };
}

function pct(x: number) {
  return `${Math.round(x * 100)}%`;
}
