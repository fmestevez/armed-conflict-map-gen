import { HexGrid } from './hex';
import { cityName } from './names';
import { mulberry32 } from './rng';
import { roadKey, type GameMap, type Terrain } from './types';

/** Paint a terrain onto a hex. Painting over a city removes it; water removes the hex's roads. */
export function paintTerrain(map: GameMap, hex: number, t: Exclude<Terrain, 'city'>): GameMap {
  if (map.terrain[hex] === t) return map;
  const terrain = map.terrain.slice();
  terrain[hex] = t;
  const cities = map.cities.filter((c) => c.hex !== hex);
  let roads = map.roads;
  if (t === 'water') roads = roads.filter((k) => !k.split('-').map(Number).includes(hex));
  return { ...map, terrain, cities, roads };
}

export function hasRoad(map: GameMap, a: number, b: number) {
  return map.roads.includes(roadKey(a, b));
}

export function setRoad(map: GameMap, a: number, b: number, on: boolean): GameMap {
  const grid = new HexGrid(map.cols, map.rows, map.orientation, !!map.evenOffset);
  if (!grid.neighbors(a).includes(b)) return map;
  if (map.terrain[a] === 'water' || map.terrain[b] === 'water') return map;
  const key = roadKey(a, b);
  const has = map.roads.includes(key);
  if (has === on) return map;
  return { ...map, roads: on ? [...map.roads, key] : map.roads.filter((k) => k !== key) };
}

export function toggleCity(map: GameMap, hex: number): GameMap {
  const existing = map.cities.find((c) => c.hex === hex);
  if (existing) {
    const terrain = map.terrain.slice();
    terrain[hex] = 'fields';
    return { ...map, terrain, cities: map.cities.filter((c) => c !== existing) };
  }
  if (map.terrain[hex] === 'water') return map;
  const used = new Set(map.cities.map((c) => c.name));
  const rng = mulberry32((map.seed ^ (hex * 2654435761)) >>> 0);
  let name = cityName(rng);
  for (let i = 0; used.has(name) && i < 50; i++) name = cityName(rng);
  const terrain = map.terrain.slice();
  terrain[hex] = 'city';
  return { ...map, terrain, cities: [...map.cities, { hex, name }] };
}

export function renameCity(map: GameMap, hex: number, name: string): GameMap {
  return { ...map, cities: map.cities.map((c) => (c.hex === hex ? { ...c, name } : c)) };
}
