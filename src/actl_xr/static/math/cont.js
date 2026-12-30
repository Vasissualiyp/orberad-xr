// The continuity glide — a seed delta (model-local) that keeps an item where it was drawn across a rebuild and
// decays as a critically damped spring (omega = 5.8 / (ms / 1000)). Pure; tests/js/cont.test.mjs.
export const CONT = { on: 1, ms: 400, maxM: 1.5, minM: 0.001 };

const r4 = (v) => {
  const n = Math.round(Number(v) * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
};

const len = (v) => Math.hypot(v[0], v[1], v[2]);

// The continuity glide state (per-key displacement d and velocity v).
export function create() {
  return { m: new Map() };
}

// Adds delta to the seed d (keeps v); ignored when too small/large or the glide is off.
export function seed(st, key, delta, P = CONT) {
  if (!st || !(st.m instanceof Map) || key == null) return;
  if (!P || !P.on || !(Number(P.ms) > 0)) return;
  if (!Array.isArray(delta) || delta.length < 3) return;
  const d = [Number(delta[0]), Number(delta[1]), Number(delta[2])];
  if (!d.every(Number.isFinite)) return;
  const l = len(d);
  if (!(l >= P.minM && l <= P.maxM)) return;
  const cur = st.m.get(key);
  if (cur) {
    cur.d[0] += d[0];
    cur.d[1] += d[1];
    cur.d[2] += d[2];
  } else {
    st.m.set(key, { d, v: [0, 0, 0] });
  }
}

// One critically damped step (analytic; exact for the linear vector spring), removes finished entries.
export function step(st, dt, P = CONT) {
  if (!st || !(st.m instanceof Map)) return false;
  if (!P || !P.on || !(Number(P.ms) > 0)) {
    st.m.clear();
    return false;
  }
  const sec = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (sec > 0) {
    const omega = 5.8 / (Number(P.ms) / 1000);
    const e = Math.exp(-omega * sec);
    for (const [key, entry] of [...st.m]) {
      const d = entry.d,
        v = entry.v;
      for (let k = 0; k < 3; k++) {
        const a = d[k];
        const b = v[k] + omega * a;
        const nd = (a + b * sec) * e;
        const nv = (b - omega * (a + b * sec)) * e;
        d[k] = nd;
        v[k] = nv;
      }
      if (len(d) < 1e-4 && len(v) < 1e-3) st.m.delete(key);
    }
  }
  return st.m.size > 0;
}

// The d vector (with non-enumerable d/v aliases for callers that read the entry) or null.
export const get = (st, key) => {
  const entry = st && st.m instanceof Map ? st.m.get(key) : null;
  if (!entry) return null;
  const d = entry.d;
  if (!Object.prototype.hasOwnProperty.call(d, 'd')) {
    try {
      Object.defineProperty(d, 'd', { value: d, enumerable: false, configurable: true });
      Object.defineProperty(d, 'v', { get: () => entry.v, enumerable: false, configurable: true });
    } catch {
      /* ignore */
    }
  }
  return d;
};

// Seeds for an item that stayed in the same body row but moved: delta = toLocal(b, layer', prev.drawn) - next.local.
export function seedsFrom(prev, next, toLocal, snap = new Set(), P = CONT) {
  if (!P || !P.on || !(Number(P.ms) > 0)) return [];
  if (!(prev instanceof Map) || !(next instanceof Map) || typeof toLocal !== 'function') return [];
  const out = [];
  for (const [key, p] of prev) {
    const n = next.get(key);
    if (!p || !n) continue;
    if (p.b !== n.b) continue;
    const snapped =
      snap && typeof snap.has === 'function'
        ? snap.has(key)
        : Array.isArray(snap) && snap.includes(key);
    if (snapped) continue;
    if (!Array.isArray(p.drawn)) continue;
    const local = Array.isArray(n.local) ? n.local : [0, 0, 0];
    let mapped;
    try {
      mapped = toLocal(n.b, n.layer, p.drawn);
    } catch {
      continue;
    }
    if (!Array.isArray(mapped) || mapped.length < 3) continue;
    const delta = [mapped[0] - local[0], mapped[1] - local[1], mapped[2] - local[2]];
    if (!delta.every(Number.isFinite)) continue;
    const l = len(delta);
    if (l >= P.minM && l <= P.maxM) out.push({ key, delta: delta.map(r4) });
  }
  return out;
}
