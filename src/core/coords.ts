import { colLetters } from './hex';
import type { CoordFormat } from './types';

const pad2 = (n: number) => String(n).padStart(2, '0');

export function hexLabel(col: number, row: number, f: CoordFormat): string {
  switch (f) {
    case 'A1':
      return `${colLetters(col)}${row + 1}`;
    case '0101':
      return `${pad2(col + 1)}${pad2(row + 1)}`;
    case '1,1':
      return `${col + 1},${row + 1}`;
    case 'A-01':
      return `${colLetters(col)}-${pad2(row + 1)}`;
  }
}

export function colLabel(col: number, f: CoordFormat): string {
  if (f === '0101') return pad2(col + 1);
  if (f === '1,1') return String(col + 1);
  return colLetters(col);
}

export function rowLabel(row: number, f: CoordFormat): string {
  if (f === '0101' || f === 'A-01') return pad2(row + 1);
  return String(row + 1);
}
