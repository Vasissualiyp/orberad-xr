import { IDENTITY } from './room.js';
import { boundsSummary } from './solve.js';

export const ROOM_FEATURES = [
  'anchors',
  'hit-test',
  'plane-detection',
  'mesh-detection',
  'depth-sensing',
  'bounded-floor',
  'unbounded',
  'hand-tracking',
];

const API_KEYS = [
  'createAnchor',
  'trackedAnchors',
  'requestPersistentHandle',
  'persistentAnchors',
  'restorePersistentAnchor',
  'deletePersistentAnchor',
  'requestHitTestSource',
  'detectedPlanes',
  'detectedMeshes',
  'depthUsage',
  'boundsGeometry',
  'resetEvent',
];

const STRATEGIES = ['anchor', 'stage', 'calib', 'stage+check'];

const RESTARTS = ['none', 'page', 'browser', 'headset', 'other'];

const DEPTH_PREFS = () => ({
  usagePreference: ['cpu-optimized', 'gpu-optimized'],
  dataFormatPreference: ['luminance-alpha', 'float32'],
});

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

const r4 = (v) => {
  const n = Math.round(Number(v) * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
};

const r5 = (v) => {
  const n = Math.round(Number(v) * 100000) / 100000;
  return Object.is(n, -0) ? 0 : n;
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const intIn = (v, lo, hi) => (isNum(v) ? clamp(Math.round(v), lo, hi) : null);

function normQuat(q) {
  if (!Array.isArray(q) || q.length !== 4) return [0, 0, 0, 1];
  let n2 = 0;
  for (const v of q) {
    if (!isNum(v)) return [0, 0, 0, 1];
    n2 += v * v;
  }
  if (n2 < 1e-12) return [0, 0, 0, 1];
  const n = Math.sqrt(n2);
  return q.map((v) => r5(v / n));
}

function cleanPose(pose) {
  if (!isObj(pose)) return null;
  if (
    Array.isArray(pose.pos) &&
    Array.isArray(pose.rot) &&
    pose.pos.length === 3 &&
    pose.rot.length === 4
  ) {
    if (
      pose.pos.every(isNum) &&
      pose.rot.every(isNum) &&
      pose.pos.every((v) => Math.abs(v) <= 50)
    ) {
      return { pos: pose.pos.map(r4), rot: normQuat(pose.rot) };
    }
    return null;
  }
  const t = isObj(pose.transform) ? pose.transform : pose;
  const p = t.position || pose.position;
  const o = t.orientation || pose.orientation;
  if (
    p &&
    o &&
    ['x', 'y', 'z'].every((k) => isNum(p[k])) &&
    ['x', 'y', 'z', 'w'].every((k) => isNum(o[k]))
  ) {
    return { pos: [r4(p.x), r4(p.y), r4(p.z)], rot: normQuat([o.x, o.y, o.z, o.w]) };
  }
  const m = t.matrix || pose.matrix;
  if (m && typeof m.length === 'number' && m.length >= 16) {
    const px = Number(m[12]),
      py = Number(m[13]),
      pz = Number(m[14]);
    const m00 = Number(m[0]),
      m01 = Number(m[4]),
      m02 = Number(m[8]);
    const m10 = Number(m[1]),
      m11 = Number(m[5]),
      m12 = Number(m[9]);
    const m20 = Number(m[2]),
      m21 = Number(m[6]),
      m22 = Number(m[10]);
    if (![px, py, pz, m00, m01, m02, m10, m11, m12, m20, m21, m22].every(Number.isFinite))
      return null;
    let x, y, z, w;
    const trace = m00 + m11 + m22;
    if (trace > 0) {
      const s = Math.sqrt(trace + 1) * 2;
      w = 0.25 * s;
      x = (m21 - m12) / s;
      y = (m02 - m20) / s;
      z = (m10 - m01) / s;
    } else if (m00 > m11 && m00 > m22) {
      const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
      w = (m21 - m12) / s;
      x = 0.25 * s;
      y = (m01 + m10) / s;
      z = (m02 + m20) / s;
    } else if (m11 > m22) {
      const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
      w = (m02 - m20) / s;
      x = (m01 + m10) / s;
      y = 0.25 * s;
      z = (m12 + m21) / s;
    } else {
      const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
      w = (m10 - m01) / s;
      x = (m02 + m20) / s;
      y = (m12 + m21) / s;
      z = 0.25 * s;
    }
    return { pos: [r4(px), r4(py), r4(pz)], rot: normQuat([x, y, z, w]) };
  }
  return null;
}

function hasMember(obj, key) {
  if (!obj || (typeof obj !== 'object' && typeof obj !== 'function')) return false;
  try {
    if (key in obj) return true;
    return typeof obj[key] === 'function';
  } catch {
    return false;
  }
}

function protoHas(ctorName, key) {
  const C = typeof globalThis !== 'undefined' ? globalThis[ctorName] : undefined;
  if (typeof C !== 'function' || !C.prototype) return false;
  return hasMember(C.prototype, key);
}

function identityPose() {
  if (typeof XRRigidTransform === 'function') {
    try {
      return new XRRigidTransform({ x: 0, y: 0, z: 0, w: 1 });
    } catch {
      /* fall through */
    }
  }
  return IDENTITY;
}

export function msgOf(e, max = 120) {
  let s;
  if (e == null) s = '';
  else if (typeof e === 'string') s = e;
  else if (typeof e.message === 'string') s = e.message;
  else s = String(e);
  return s.slice(0, max);
}

function callWithTimeout(fn, timeoutMs) {
  const ms = Math.max(0, Number(timeoutMs) || 0);
  return new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      const err = new Error('timeout');
      err.timeout = true;
      reject(err);
    }, ms);
    try {
      Promise.resolve()
        .then(fn)
        .then(
          (v) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve(v);
          },
          (e) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            reject(e);
          },
        );
    } catch (e) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(e);
    }
  });
}

function sizeOf(value) {
  if (value == null) return 0;
  if (typeof value.size === 'number') return value.size;
  if (typeof value.length === 'number') return value.length;
  if (typeof value[Symbol.iterator] === 'function') {
    let n = 0;
    for (const _ of value) n++;
    return n;
  }
  return 0;
}

// base = page/hello.js's request dict. No room and not probe -> the very same object (byte-identical requests with no room).
export function sessionInit(base, { room, probe } = {}) {
  if (!room && !probe) return base;
  const src = isObj(base) ? base : {};
  const out = { ...src };
  if (Array.isArray(src.optionalFeatures)) out.optionalFeatures = src.optionalFeatures.slice();
  if (probe) {
    const extra = Array.isArray(src.optionalFeatures)
      ? src.optionalFeatures.filter((f) => !ROOM_FEATURES.includes(f))
      : [];
    out.optionalFeatures = ROOM_FEATURES.concat(extra);
    out.depthSensing = DEPTH_PREFS();
  } else if (room) {
    if (!Array.isArray(out.optionalFeatures)) out.optionalFeatures = [];
    if (!out.optionalFeatures.includes('anchors')) out.optionalFeatures.push('anchors');
  }
  return out;
}

// The `api` booleans (feature detection only: 'x' in obj / typeof).
export function apiPresence(session, frame) {
  return {
    createAnchor: hasMember(frame, 'createAnchor'),
    trackedAnchors: hasMember(frame, 'trackedAnchors'),
    requestPersistentHandle:
      protoHas('XRAnchor', 'requestPersistentHandle') ||
      hasMember(session, 'requestPersistentHandle') ||
      hasMember(frame, 'requestPersistentHandle'),
    persistentAnchors: hasMember(session, 'persistentAnchors'),
    restorePersistentAnchor: hasMember(session, 'restorePersistentAnchor'),
    deletePersistentAnchor: hasMember(session, 'deletePersistentAnchor'),
    requestHitTestSource: hasMember(session, 'requestHitTestSource'),
    detectedPlanes: hasMember(frame, 'detectedPlanes'),
    detectedMeshes: hasMember(frame, 'detectedMeshes'),
    depthUsage: hasMember(session, 'depthUsage'),
    boundsGeometry:
      protoHas('XRBoundedReferenceSpace', 'boundsGeometry') ||
      hasMember(session, 'boundsGeometry') ||
      hasMember(frame, 'boundsGeometry'),
    resetEvent:
      protoHas('XRReferenceSpace', 'onreset') ||
      protoHas('XRReferenceSpace', 'addEventListener') ||
      hasMember(session, 'resetEvent'),
  };
}

// Try every optional WebXR call once; each result is {call, ok, ms, err}. Created objects are always deleted/cancelled.
export async function tryCalls(session, frame, refSpace, { now, timeoutMs = 3000 } = {}) {
  const clock = typeof now === 'function' ? now : Date.now;
  const nowMs = () => {
    try {
      const v = Number(clock());
      return Number.isFinite(v) ? v : Date.now();
    } catch {
      return Date.now();
    }
  };
  const clampMs = (v) => {
    const n = Math.round(Number(v) || 0);
    return Number.isFinite(n) ? clamp(n, 0, 60000) : 0;
  };
  const tried = [];
  const callName = (c) => String(c).slice(0, 40);
  const absent = (call) => {
    tried.push({ call: callName(call), ok: false, ms: 0, err: 'absent' });
  };
  const run = async (call, fn) => {
    const t0 = nowMs();
    try {
      const value = await callWithTimeout(fn, timeoutMs);
      tried.push({ call: callName(call), ok: true, ms: clampMs(nowMs() - t0), err: '' });
      return { ok: true, value };
    } catch (e) {
      const err = e && e.timeout ? 'timeout' : msgOf(e, 120);
      tried.push({ call: callName(call), ok: false, ms: clampMs(nowMs() - t0), err });
      return { ok: false, error: e };
    }
  };

  const rrs =
    session && typeof session.requestReferenceSpace === 'function'
      ? session.requestReferenceSpace.bind(session)
      : null;
  if (!rrs) {
    absent("requestReferenceSpace('bounded-floor')");
    absent("requestReferenceSpace('unbounded')");
  } else {
    await run("requestReferenceSpace('bounded-floor')", () => rrs('bounded-floor'));
    await run("requestReferenceSpace('unbounded')", () => rrs('unbounded'));
  }

  const createAnchor =
    frame && typeof frame.createAnchor === 'function' ? frame.createAnchor.bind(frame) : null;
  if (!createAnchor) {
    absent('frame.createAnchor');
  } else {
    const created = await run('frame.createAnchor', () => createAnchor(identityPose(), refSpace));
    if (created.ok) {
      const anchor = created.value;
      if (anchor && typeof anchor.requestPersistentHandle === 'function') {
        const handleRes = await run('anchor.requestPersistentHandle', () =>
          anchor.requestPersistentHandle(),
        );
        if (handleRes.ok) {
          const del =
            session && typeof session.deletePersistentAnchor === 'function'
              ? session.deletePersistentAnchor.bind(session)
              : null;
          if (!del) absent('session.deletePersistentAnchor');
          else await run('session.deletePersistentAnchor', () => del(handleRes.value));
        }
      } else {
        absent('anchor.requestPersistentHandle');
      }
      try {
        if (anchor && typeof anchor.delete === 'function') anchor.delete();
      } catch {
        /* ignore */
      }
    }
  }

  if (!hasMember(session, 'persistentAnchors')) {
    absent('session.persistentAnchors');
  } else {
    await run('session.persistentAnchors', () => sizeOf(session.persistentAnchors));
  }

  if (!session || typeof session.requestHitTestSource !== 'function') {
    absent('session.requestHitTestSource');
  } else {
    let viewer = refSpace;
    if (typeof session.requestReferenceSpace === 'function') {
      try {
        const v = await callWithTimeout(() => session.requestReferenceSpace('viewer'), timeoutMs);
        if (v) viewer = v;
      } catch {
        /* use the session reference space */
      }
    }
    const hit = await run('session.requestHitTestSource', () =>
      session.requestHitTestSource({ space: viewer }),
    );
    if (hit.ok) {
      try {
        if (hit.value && typeof hit.value.cancel === 'function') hit.value.cancel();
      } catch {
        /* ignore */
      }
    }
  }

  if (!hasMember(frame, 'detectedPlanes')) {
    absent('frame.detectedPlanes');
  } else {
    await run('frame.detectedPlanes', () => sizeOf(frame.detectedPlanes));
  }

  if (!hasMember(frame, 'detectedMeshes')) {
    absent('frame.detectedMeshes');
  } else {
    await run('frame.detectedMeshes', () => sizeOf(frame.detectedMeshes));
  }

  if (!hasMember(session, 'depthUsage')) {
    absent('session.depthUsage');
  } else {
    await run('session.depthUsage', () => session.depthUsage);
  }

  return tried;
}

// {n, area, perim, pose} for a bounded reference space and its origin pose in the session reference space; null when absent.
export function stageInfo(boundedSpace, pose) {
  if (!isObj(boundedSpace)) return null;
  let points;
  try {
    points = boundedSpace.boundsGeometry;
  } catch {
    return null;
  }
  if (!points || typeof points.length !== 'number' || points.length === 0) return null;
  const p = cleanPose(pose);
  if (!p) return null;
  const arr = [];
  for (const q of Array.from(points)) {
    if (!q) continue;
    const x = isNum(q.x) ? q.x : Array.isArray(q) && isNum(q[0]) ? q[0] : NaN;
    const z = isNum(q.z) ? q.z : Array.isArray(q) && isNum(q[1]) ? q[1] : NaN;
    if (Number.isFinite(x) && Number.isFinite(z)) arr.push({ x, z });
  }
  if (!arr.length) return null;
  let sum;
  try {
    sum = boundsSummary(arr);
  } catch {
    return null;
  }
  if (!sum || !isNum(sum.area) || !isNum(sum.perim)) return null;
  const n = isNum(sum.n) ? Math.round(sum.n) : arr.length;
  return {
    n: clamp(n, 0, 10000),
    area: r4(Math.max(0, sum.area)),
    perim: r4(Math.max(0, sum.perim)),
    pose: p,
  };
}

function strList(v, maxItems, maxLen) {
  const out = [];
  if (!Array.isArray(v)) return out;
  for (const item of v) {
    if (out.length >= maxItems) break;
    if (typeof item === 'string') out.push(item.slice(0, maxLen));
  }
  return out;
}

function cleanRoom(room) {
  if (!isObj(room) || !STRATEGIES.includes(room.strategy)) return null;
  const numOrNull = (v, lo, hi) => (isNum(v) ? r4(clamp(v, lo, hi)) : null);
  return {
    strategy: room.strategy,
    residual_cm: numOrNull(room.residual_cm, 0, 1000),
    floor_dy_cm: numOrNull(room.floor_dy_cm, -1000, 1000),
    stage_dcm: numOrNull(room.stage_dcm, 0, 10000),
    anchor_dcm: numOrNull(room.anchor_dcm, 0, 10000),
  };
}

// Assemble the `rooms` block: unknown keys dropped, strings/lists/numbers capped and type-checked.
export function roomsBlock(parts) {
  const src = isObj(parts) ? parts : {};
  const apiIn = isObj(src.api) ? src.api : {};
  const api = {};
  for (const k of API_KEYS) api[k] = apiIn[k] === true;

  const tried = [];
  if (Array.isArray(src.tried)) {
    for (const it of src.tried) {
      if (tried.length >= 24) break;
      if (!isObj(it) || typeof it.call !== 'string') continue;
      const ms = intIn(it.ms, 0, 60000);
      tried.push({
        call: it.call.slice(0, 40),
        ok: it.ok === true,
        ms: ms == null ? 0 : ms,
        err: typeof it.err === 'string' ? it.err.slice(0, 120) : '',
      });
    }
  }

  let stage = null;
  if (isObj(src.stage)) {
    const n = intIn(src.stage.n, 0, 10000);
    const area = isNum(src.stage.area) ? r4(clamp(src.stage.area, 0, 10000)) : null;
    const perim = isNum(src.stage.perim) ? r4(clamp(src.stage.perim, 0, 1000)) : null;
    const pose = isObj(src.stage.pose) ? cleanPose(src.stage.pose) : null;
    if (n != null && area != null && perim != null && pose) stage = { n, area, perim, pose };
  }

  const tipIn = isObj(src.tip) ? src.tip : {};
  const tip = { grip: tipIn.grip === true, fingertip: tipIn.fingertip === true };

  const drift = [];
  if (Array.isArray(src.drift)) {
    for (const it of src.drift) {
      if (drift.length >= 48) break;
      if (!isObj(it) || !STRATEGIES.includes(it.via)) continue;
      const n = intIn(it.n, 0, 1000);
      if (n == null || !isNum(it.cm) || !isNum(it.deg)) continue;
      const kind = typeof it.kind === 'string' ? it.kind.slice(0, 20) : null;
      if (kind == null) continue;
      drift.push({
        n,
        kind,
        cm: r4(clamp(it.cm, 0, 10000)),
        deg: r4(clamp(it.deg, 0, 180)),
        via: it.via,
      });
    }
  }

  return {
    requested: strList(src.requested, 16, 40),
    granted: strList(src.granted, 16, 40),
    api,
    tried,
    stage,
    resets: intIn(src.resets, 0, 1000) ?? 0,
    emulated: src.emulated === true,
    tip,
    room: cleanRoom(src.room),
    drift,
    restart: RESTARTS.includes(src.restart) ? src.restart : null,
  };
}

export function raceTimeout(promise, ms) {
  return new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        resolve(undefined);
      }
    }, ms);
    Promise.resolve(promise).then(
      (v) => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(v);
        }
      },
      () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(undefined);
        }
      },
    );
  });
}

export function reportInputs(session) {
  try {
    const sources = session && session.inputSources ? Array.from(session.inputSources) : [];
    return sources.slice(0, 4).map((s) => ({
      profiles: Array.isArray(s && s.profiles) ? s.profiles.slice(0, 6).map(String) : [],
      hand: !!(s && s.hand),
      handedness: String((s && s.handedness) || 'none'),
      buttons: s && s.gamepad && s.gamepad.buttons ? Math.min(32, s.gamepad.buttons.length) : 0,
      axes: s && s.gamepad && s.gamepad.axes ? Math.min(16, s.gamepad.axes.length) : 0,
    }));
  } catch {
    return [];
  }
}

export function reportLog(log) {
  try {
    if (!log || typeof log.tail !== 'function') return null;
    const lines = log.tail(60);
    return Array.isArray(lines) ? lines.slice(0, 60).map(String) : null;
  } catch {
    return null;
  }
}
