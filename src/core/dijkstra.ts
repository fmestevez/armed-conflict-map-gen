/** Minimal binary min-heap keyed by number priority. */
export class MinHeap {
  private items: number[] = [];
  private prios: number[] = [];

  get length() {
    return this.items.length;
  }

  push(item: number, prio: number) {
    const it = this.items;
    const pr = this.prios;
    let i = it.length;
    it.push(item);
    pr.push(prio);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (pr[p] <= prio) break;
      it[i] = it[p];
      pr[i] = pr[p];
      i = p;
    }
    it[i] = item;
    pr[i] = prio;
  }

  pop(): [number, number] {
    const it = this.items;
    const pr = this.prios;
    const top: [number, number] = [it[0], pr[0]];
    const lastI = it.pop()!;
    const lastP = pr.pop()!;
    const n = it.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        let mp = lastP;
        if (l < n && pr[l] < mp) ((m = l), (mp = pr[l]));
        if (r < n && pr[r] < mp) ((m = r), (mp = pr[r]));
        if (m === i) break;
        it[i] = it[m];
        pr[i] = pr[m];
        i = m;
      }
      it[i] = lastI;
      pr[i] = lastP;
    }
    return top;
  }
}

/**
 * Generic Dijkstra over hex indices.
 * cost(a,b) returns the cost of stepping from a to b, or Infinity if impassable.
 */
export function dijkstra(
  size: number,
  sources: number[],
  neighbors: (i: number) => number[],
  cost: (a: number, b: number) => number,
  target = -1,
): { dist: Float64Array; prev: Int32Array; origin: Int32Array } {
  const dist = new Float64Array(size).fill(Infinity);
  const prev = new Int32Array(size).fill(-1);
  const origin = new Int32Array(size).fill(-1);
  const heap = new MinHeap();
  sources.forEach((s, k) => {
    dist[s] = 0;
    origin[s] = k;
    heap.push(s, 0);
  });
  while (heap.length) {
    const [cur, d] = heap.pop();
    if (d > dist[cur]) continue;
    if (cur === target) break;
    for (const nb of neighbors(cur)) {
      const c = cost(cur, nb);
      if (c === Infinity) continue;
      const nd = d + c;
      if (nd < dist[nb]) {
        dist[nb] = nd;
        prev[nb] = cur;
        origin[nb] = origin[cur];
        heap.push(nb, nd);
      }
    }
  }
  return { dist, prev, origin };
}
