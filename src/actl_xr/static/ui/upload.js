// the per-frame texture upload gate (pure; tests/js/upload.test.mjs). A texture upload (plus the mipmap
// generation) of a big canvas costs milliseconds inside the next render; painters ask `request(px)` first and, when refused, keep the
// paint and retry next frame, so several panels opened in one frame spread their uploads over frames instead of one long stall.
export const UPLOAD = { mpx: 4, count: 2 }; // per frame: at most 4 Mpx and 2 textures (Tuning raster.uploadMpx)

const S = { px: 0, n: 0, granted: 0, deferred: 0, total: 0, managed: false };

// the scene calls this once per frame before rendering
// (until the scene has called it once nothing manages the gate and every request is granted: a page without the scene loop never starves)
export function frame() {
  S.px = 0;
  S.n = 0;
  S.managed = true;
}

// true = go (counted); false = wait for the next frame. The first request of a frame is always granted (a texture bigger than the
// budget still goes, alone).
export function request(px) {
  const p = Math.max(0, Number(px) || 0);
  if (S.managed && S.n > 0 && (S.n >= UPLOAD.count || S.px + p > UPLOAD.mpx * 1e6)) {
    S.deferred++;
    return false;
  }
  S.n++;
  S.px += p;
  S.granted++;
  S.total += p;
  return true;
}

// { granted, deferred, px } since the last call, then reset
export function stats() {
  const out = { granted: S.granted, deferred: S.deferred, px: S.total };
  S.granted = 0;
  S.deferred = 0;
  S.total = 0;
  return out;
}
