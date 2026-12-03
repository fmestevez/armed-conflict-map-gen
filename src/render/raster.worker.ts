/// <reference lib="webworker" />
import { RasterScene, type RasterJob, type RasterSceneData } from './raster';

let sceneId = -1;
let scene: RasterScene | null = null;

type Msg =
  | { type: 'scene'; id: number; data: RasterSceneData }
  | { type: 'job'; jobId: number; sceneId: number; job: RasterJob };

self.onmessage = (ev: MessageEvent<Msg>) => {
  const msg = ev.data;
  if (msg.type === 'scene') {
    sceneId = msg.id;
    scene = new RasterScene(msg.data);
    return;
  }
  if (!scene || msg.sceneId !== sceneId) {
    (self as DedicatedWorkerGlobalScope).postMessage({ jobId: msg.jobId, error: 'stale scene' });
    return;
  }
  const pixels = scene.render(msg.job);
  (self as DedicatedWorkerGlobalScope).postMessage({ jobId: msg.jobId, pixels }, [pixels.buffer]);
};
