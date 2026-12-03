import type { ArtStyle, GridStyle, Terrain } from '../core/types';

export type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

export function luminance([r, g, b]: RGB) {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export interface StyleSpec {
  label: string;
  frame: string;
  /** Representative flat colour per terrain (legend swatches, UI). */
  swatch: Record<Terrain, string>;
  grid: { color: string; width: number /* × hex width */ };
  defaultGrid: GridStyle;
  road: { casing: string; fill: string; casingW: number; fillW: number; dash?: number[] };
  font: string;
  cityText: { fill: string; halo: string; weight: string; italic?: boolean; upper?: boolean };
  hexText: string;
  legend: { bg: string; fg: string; border: string };
}

export const STYLES: Record<ArtStyle, StyleSpec> = {
  plain: {
    label: 'Plain colours',
    frame: '#474b47',
    swatch: { fields: '#c9d77a', forest: '#5fa54b', hills: '#8b867a', city: '#cdc4b9', water: '#7aa3d0' },
    grid: { color: '#2b2f2b', width: 0.02 },
    defaultGrid: 'gapped',
    road: { casing: '#8d867c', fill: '#d9d3c9', casingW: 0.07, fillW: 0.048 },
    font: '"Special Elite", "Courier New", monospace',
    cityText: { fill: '#2a2a2a', halo: 'rgba(235,229,219,0.92)', weight: '400' },
    hexText: 'rgba(30,34,30,0.62)',
    legend: { bg: '#e9e4da', fg: '#2a2a2a', border: '#2b2f2b' },
  },
  topographic: {
    label: 'Topographic',
    frame: '#f3eedf',
    swatch: { fields: '#f6f1dc', forest: '#c7e0ad', hills: '#e9d6b4', city: '#efc3b9', water: '#acd0ec' },
    grid: { color: '#5a4636', width: 0.012 },
    defaultGrid: 'lines',
    road: { casing: '#2c2420', fill: '#e8643e', casingW: 0.04, fillW: 0.024 },
    font: '"EB Garamond", Garamond, Georgia, serif',
    cityText: { fill: '#1d1a17', halo: 'rgba(255,253,246,0.92)', weight: '700', italic: false, upper: true },
    hexText: 'rgba(70,50,35,0.7)',
    legend: { bg: '#fffdf6', fg: '#1d1a17', border: '#5a4636' },
  },
  satellite: {
    label: 'Satellite imagery',
    frame: '#151714',
    swatch: { fields: '#9aa257', forest: '#2f4a25', hills: '#7c7259', city: '#8d8a86', water: '#1c4a66' },
    grid: { color: '#f4f1e8', width: 0.012 },
    defaultGrid: 'lines',
    road: { casing: 'rgba(25,25,22,0.75)', fill: '#d3cbb8', casingW: 0.034, fillW: 0.02 },
    font: '"Roboto Condensed", "Arial Narrow", Arial, sans-serif',
    cityText: { fill: '#ffffff', halo: 'rgba(10,12,10,0.85)', weight: '700', upper: true },
    hexText: 'rgba(255,255,255,0.78)',
    legend: { bg: 'rgba(21,23,20,0.92)', fg: '#f2efe6', border: '#f4f1e8' },
  },
};

export const PLAYER_COLORS = [
  { name: 'Red', color: '#d23c32' },
  { name: 'Blue', color: '#2f6fd6' },
  { name: 'Yellow', color: '#e8c21c' },
  { name: 'Green', color: '#2c9a4a' },
  { name: 'White', color: '#f4f4f0' },
  { name: 'Black', color: '#222222' },
];
