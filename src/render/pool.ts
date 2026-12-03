import { RasterScene, type RasterJob, type RasterSceneData } from './raster';

interface Pending {
  resolve: (px: Uint8ClampedArray) => void;
  reject: (e: Error) => void;
}

/** A pool of raster workers sharing one "scene" (map + style) at a time. */
class RasterPool {
  private workers: Worker[] = [];
  private busy: boolean[] = [];
  private queue: { jobId: number; job: RasterJob; sceneId: number }[] = [];
  private pending = new Map<number, Pending>();
  private nextJob = 1;
  private sceneId = 0;
  private sceneKey = '';
  private fallback: RasterScene | null = null;

  constructor() {
    const n = Math.max(2, Math.min(8, (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4));
    if (typeof Worker === 'undefined') return;
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./raster.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (ev) => this.onDone(i, ev.data);
      w.onerror = (ev) => console.error('raster worker error', ev);
      this.workers.push(w);
      this.busy.push(false);
    }
  }

  get size() {
    return Math.max(1, this.workers.length);
  }

  /** Install a scene; cheap if identical to the current one. */
  setScene(data: RasterSceneData) {
    const key = sceneKey(data);
    if (key === this.sceneKey) return;
    this.sceneKey = key;
    this.sceneId++;
    // Jobs queued for an older scene are now meaningless.
    for (const q of this.queue) this.pending.get(q.jobId)?.reject(new Error('stale scene'));
    this.queue = [];
    if (!this.workers.length) {
      this.fallback = new RasterScene(data);
      return;
    }
    for (const w of this.workers) w.postMessage({ type: 'scene', id: this.sceneId, data });
  }

  render(job: RasterJob): Promise<Uint8ClampedArray> {
    if (!this.workers.length) return Promise.resolve(this.fallback!.render(job));
    return new Promise((resolve, reject) => {
      const jobId = this.nextJob++;
      this.pending.set(jobId, { resolve, reject });
      this.queue.push({ jobId, job, sceneId: this.sceneId });
      this.pump();
    });
  }

  private pump() {
    for (let i = 0; i < this.workers.length && this.queue.length; i++) {
      if (this.busy[i]) continue;
      const q = this.queue.shift()!;
      this.busy[i] = true;
      this.workers[i].postMessage({ type: 'job', jobId: q.jobId, sceneId: q.sceneId, job: q.job });
    }
  }

  private onDone(i: number, data: { jobId: number; pixels?: Uint8ClampedArray; error?: string }) {
    this.busy[i] = false;
    const p = this.pending.get(data.jobId);
    this.pending.delete(data.jobId);
    if (p) {
      if (data.pixels) p.resolve(data.pixels);
      else p.reject(new Error(data.error ?? 'render failed'));
    }
    this.pump();
  }
}

function sceneKey(d: RasterSceneData): string {
  let h = 0;
  for (let i = 0; i < d.terrain.length; i++) h = (Math.imul(h, 31) + d.terrain[i] * 7 + Math.floor(d.variation[i] * 1e6)) | 0;
  return [d.cols, d.rows, d.orientation, d.evenOffset, d.hexMm, d.ox, d.oy, d.boardW, d.boardH, d.style, d.grid, d.gapMm, d.texture, d.natural, d.roads.join(','), d.frame.join(','), d.seed, h].join('|');
}

let pool: RasterPool | null = null;
export function getPool() {
  if (!pool) pool = new RasterPool();
  return pool;
}
