// ---- crash reports. A crash (the page dies) never reaches the end-of-session upload, so a running page mirrors the last
// 200 log lines and the last error (message + stack, whole) to localStorage every few seconds and on visibilitychange / pagehide / the
// session's end, with a `clean: false` marker; a clean end clears it. The NEXT load of the headset page finds an unclean record and uploads it as a probe
// report (`previous session ended without a clean exit`), then forgets it. Pure (the store is passed in).
export const CRASH_KEY = 'xr-crash';

export const CRASH_LINES = 200;

export const MIRROR_MS = 3000;

export function errText(e) {
  if (!e) return { message: 'error', stack: '' };
  const err = e.error || e.reason || e;
  const message = String((err && err.message) || e.message || err || 'error');
  const stack = String((err && err.stack) || '');
  return { message: message.slice(0, 1000), stack: stack.slice(0, 4000) };
}

export function crashStart(store, { build = '', mode = '', now = Date.now() } = {}) {
  const rec = {
    v: 1,
    clean: false,
    build: String(build).slice(0, 16),
    mode: String(mode).slice(0, 12),
    started: now,
    at: now,
    lines: [],
    err: null,
  };
  try {
    store.setItem(CRASH_KEY, JSON.stringify(rec));
    return rec;
  } catch {
    return null;
  }
}

export function crashMirror(store, lines, { err = null, now = Date.now() } = {}) {
  try {
    const cur = JSON.parse(store.getItem(CRASH_KEY) || 'null');
    if (!cur || cur.clean) return false;
    cur.lines = (Array.isArray(lines) ? lines : [])
      .filter((x) => typeof x === 'string')
      .slice(-CRASH_LINES);
    if (err)
      cur.err = {
        message: String(err.message || '').slice(0, 1000),
        stack: String(err.stack || '').slice(0, 4000),
      };
    cur.at = now;
    store.setItem(CRASH_KEY, JSON.stringify(cur));
    return true;
  } catch {
    return false;
  }
}

export function crashClean(store) {
  try {
    store.removeItem(CRASH_KEY);
    return true;
  } catch {
    return false;
  }
}

export function crashPending(store) {
  try {
    const cur = JSON.parse(store.getItem(CRASH_KEY) || 'null');
    return cur && cur.v === 1 && cur.clean === false ? cur : null;
  } catch {
    return null;
  }
}

// the probe report for an unclean record: the server keeps the last 60 log lines (160 chars each) and the crash block (message 1000,
// stack 4000 chars, both cleaned of control characters, URL queries and token-like runs)
export function crashReport(rec) {
  const lines = Array.isArray(rec && rec.lines) ? rec.lines : [];
  return {
    note: 'previous session ended without a clean exit (build ' + ((rec && rec.build) || '?') + ')',
    mode: rec && ['ar', 'vr', 'preview', 'hello'].includes(rec.mode) ? rec.mode : null,
    log: lines.slice(-60),
    crash: {
      message: rec && rec.err ? rec.err.message : '',
      stack: rec && rec.err ? rec.err.stack : '',
      build: (rec && rec.build) || '',
      started: (rec && rec.started) || 0,
      last: (rec && rec.at) || 0,
      lines: lines.length,
    },
  };
}

// ---- what a frame costs. Panels count their canvas paints and texture uploads here (pixels too); the scene's frame
// loop times its parts and folds both into a 5 s summary (perfWindow), logged as a `perf` line and kept for the probe.
export const PERF_MS = 5000;

export const perfCount = { uploads: 0, uploadPx: 0, paints: 0, paintMs: 0 };

export function countUpload(px) {
  perfCount.uploads++;
  perfCount.uploadPx += Number(px) || 0;
}

export function countPaint(ms) {
  perfCount.paints++;
  perfCount.paintMs += Number(ms) || 0;
}

// `upload` (ms in the pre-upload step), `gpu` (a timer query now and then: a number or null, averaged over the samples
// that exist) and `deferred` (uploads the gate refused this frame) join the parts; `layers` is the last per-layer count the scene took
export function perfCreate() {
  return {
    t0: 0,
    n: 0,
    update: 0,
    physics: 0,
    scene: 0,
    render: 0,
    upload: 0,
    frame: 0,
    gpu: 0,
    gpuN: 0,
    deferred: 0,
    layers: null,
    zoomApplies: undefined,
    tileMpx: undefined,
    times: [],
    c0: { ...perfCount },
  };
}

// one frame's parts (ms); returns the 5 s summary when the window closes, else null
export function perfFeed(acc, now, parts, frameMs) {
  if (!acc.t0) {
    acc.t0 = now;
    acc.c0 = { ...perfCount };
  }
  acc.n++;
  for (const k of ['update', 'physics', 'scene', 'render', 'upload', 'deferred'])
    acc[k] += Number(parts[k]) || 0;
  if (typeof parts.zoomApplies === 'number' && Number.isFinite(parts.zoomApplies))
    acc.zoomApplies = (acc.zoomApplies || 0) + parts.zoomApplies;
  if (typeof parts.tileMpx === 'number' && Number.isFinite(parts.tileMpx))
    acc.tileMpx = (acc.tileMpx || 0) + parts.tileMpx;
  if (typeof parts.gpu === 'number' && Number.isFinite(parts.gpu) && parts.gpu >= 0) {
    acc.gpu += parts.gpu;
    acc.gpuN++;
  }
  if (parts.layers && typeof parts.layers === 'object') acc.layers = parts.layers;
  acc.frame += Number(parts.work) || 0;
  if (Number.isFinite(frameMs) && frameMs > 0) acc.times.push(frameMs);
  const span = now - acc.t0;
  if (span < PERF_MS) return null;
  const n = acc.n || 1,
    s = span / 1000,
    c = perfCount,
    d = (k) => c[k] - acc.c0[k];
  const sorted = acc.times.slice().sort((a, b) => a - b);
  const p95 = sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
    : 0;
  const mean = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
  const r = (v) => Math.round(v * 100) / 100;
  const out = {
    update: r(Math.max(0, acc.update - d('paintMs')) / n),
    panels: r(d('paintMs') / n),
    physics: r(acc.physics / n),
    scene: r(acc.scene / n),
    render: r(acc.render / n),
    frame: r(acc.frame / n),
    uploadsPerS: r(d('uploads') / s),
    uploadMpxPerS: r(d('uploadPx') / 1e6 / s),
    paintsPerS: r(d('paints') / s),
    fps: mean ? r(1000 / mean) : 0,
    p95: r(p95),
    gpu: acc.gpuN ? r(acc.gpu / acc.gpuN) : null,
    upload: r(acc.upload / n),
    deferredPerS: r(acc.deferred / s),
    layers: acc.layers || null,
  };
  if (acc.zoomApplies != null) out.zoomApplies = Math.round(acc.zoomApplies);
  if (acc.tileMpx != null) out.tileMpx = r(acc.tileMpx);
  Object.assign(acc, perfCreate());
  return out;
}

export const perfLine = (p) =>
  'frame ' +
  p.frame +
  ' ms (update ' +
  p.update +
  ', panels ' +
  p.panels +
  ', physics ' +
  p.physics +
  ', scene ' +
  p.scene +
  ', render ' +
  p.render +
  (typeof p.upload === 'number' ? ', upload ' + p.upload : '') +
  (typeof p.gpu === 'number' ? ', gpu ' + p.gpu : '') +
  ') · ' +
  p.fps +
  ' fps p95 ' +
  p.p95 +
  ' ms · ' +
  p.paintsPerS +
  ' paints/s · ' +
  p.uploadsPerS +
  ' uploads/s ' +
  p.uploadMpxPerS +
  ' Mpx/s' +
  (p.deferredPerS ? ' · ' + p.deferredPerS + ' deferred/s' : '') +
  (p.layers ? ' · ' + layersLine(p.layers) : '') +
  (typeof p.zoomApplies === 'number' ? ' · ' + p.zoomApplies + ' zoom applies' : '') +
  (typeof p.tileMpx === 'number' ? ' · ' + p.tileMpx + ' Mpx tiles' : '');

// "fleet 40/12 panels 3/3 room -": meshes/draw calls per layer
export function layersLine(l) {
  return ['fleet', 'panels', 'room']
    .map((k) => k + ' ' + (l && l[k] ? l[k].meshes + '/' + l[k].calls : '-'))
    .join(' ');
}

// ---- GPU time of the main render through EXT_disjoint_timer_query_webgl2. One query on every `every`-th frame, read
// back a few frames later (never stalls); a missing extension, a disjoint result or a lost query give null. `take()` returns the last
// finished sample once (ms) or null.
export function createGpuTimer(gl, { every = 8 } = {}) {
  let ext = null;
  try {
    ext =
      gl && typeof gl.getExtension === 'function'
        ? gl.getExtension('EXT_disjoint_timer_query_webgl2')
        : null;
  } catch {
    ext = null;
  }
  const ok = !!(ext && typeof gl.createQuery === 'function');
  let pending = null,
    sample = null,
    n = 0,
    active = null;
  function poll() {
    if (!pending) return;
    try {
      if (!gl.getQueryParameter(pending, gl.QUERY_RESULT_AVAILABLE)) return;
      const bad = gl.getParameter(ext.GPU_DISJOINT_EXT);
      sample = bad ? null : Number(gl.getQueryParameter(pending, gl.QUERY_RESULT)) / 1e6;
      if (sample != null && !Number.isFinite(sample)) sample = null;
      gl.deleteQuery(pending);
    } catch {
      sample = null;
    }
    pending = null;
  }
  return {
    available: ok,
    begin() {
      if (!ok) return false;
      n++;
      poll();
      if (pending || active || n % every) return false;
      try {
        active = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, active);
        return true;
      } catch {
        active = null;
        return false;
      }
    },
    end() {
      if (!active) return;
      try {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        pending = active;
      } catch {
        /* ignore */
      }
      active = null;
    },
    take() {
      const s = sample;
      sample = null;
      return s;
    },
  };
}

// meshes and draw calls of a layer: the visible meshes under the given roots (a mesh with an instance count counts one call)
export function countLayer(roots) {
  let meshes = 0,
    calls = 0;
  const walk = (o) => {
    if (!o || o.visible === false) return;
    if (o.isMesh || o.isLine || o.isPoints) {
      const inst = o.isInstancedMesh ? o.count : 1;
      if (inst > 0) {
        meshes++;
        calls++;
      }
    }
    if (o.children) for (const c of o.children) walk(c);
  };
  for (const r of roots || []) walk(r);
  return { meshes, calls };
}
