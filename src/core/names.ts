import type { Rng } from './rng';

// Syllable-based generator producing invented, vaguely European-sounding town names.
const STARTS = [
  'Al', 'Bar', 'Bel', 'Bor', 'Bran', 'Car', 'Cas', 'Dor', 'Dra', 'Dun', 'El', 'Fal', 'Gor', 'Gra', 'Hal',
  'Hei', 'Kar', 'Kel', 'Kle', 'Kor', 'Kyth', 'Lan', 'Lys', 'Mar', 'Mor', 'Nor', 'Neu', 'Ost', 'Pol', 'Rav',
  'Ros', 'Saar', 'Sal', 'Sten', 'Tor', 'Tra', 'Val', 'Ves', 'Vol', 'Wal', 'Zar', 'Bri', 'Otra', 'Lin', 'Tam',
];
const MIDDLES = ['', '', '', 'a', 'e', 'i', 'o', 'en', 'er', 'an', 'ov', 'ar', 'el', 'is', 'ad', 'ol'];
const ENDS = [
  'berg', 'burg', 'stad', 'vik', 'grad', 'ovo', 'ice', 'ava', 'ona', 'heim', 'dorf', 'mark', 'ton', 'ford',
  'gard', 'holm', 'rick', 'thal', 'ano', 'ino', 'eron', 'ka', 'sk', 'mir', 'lav', 'polis', 'wick', 'feld',
  'ovka', 'ala', 'enz', 'au', 'by', 'mund',
];

export function cityName(rng: Rng): string {
  const pick = (a: string[]) => a[Math.floor(rng() * a.length)];
  for (;;) {
    let s = pick(STARTS) + pick(MIDDLES) + pick(ENDS);
    s = s.replace(/([aeiou])\1+/g, '$1').replace(/([^aeiou])\1\1+/g, '$1$1');
    if (s.length >= 5 && s.length <= 11) return s;
  }
}

export function cityNames(count: number, rng: Rng): string[] {
  const out = new Set<string>();
  let guard = 0;
  while (out.size < count && guard++ < 1000) out.add(cityName(rng));
  return [...out];
}
