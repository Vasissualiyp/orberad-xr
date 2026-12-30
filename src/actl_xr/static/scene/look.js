// Headset mode look: the pure part of the fleet's visuals. State -> aura, harness -> glyph cell, the ambient motion that
// the shaders draw AND the picker follows (one formula, two languages), ray-sphere picking with its priorities, the lite-mode switch.
// No DOM, clock, network or random; node-tested (tests/js/look.test.mjs).

// The graph's state vocabulary in 3D: `motion` is what the aura shader does, `badge` the glyph over the orb.
export const STATE_IDS = {
  idle: 0,
  working: 1,
  background: 2,
  needs_permission: 3,
  waiting_input: 4,
  done: 5,
  limited: 6,
  error: 7,
  dead: 8,
  stale: 9,
};

const AURA = {
  idle: { motion: 'breathe', tone: '#7d8698', badge: null, opacity: 1, dim: 0.55, desat: 0.6 },
  working: { motion: 'orbit', tone: '#6aa8ff', badge: null, opacity: 1, dim: 1, desat: 0 },
  background: { motion: 'dash', tone: '#5fd4e8', badge: null, opacity: 1, dim: 0.9, desat: 0 },
  needs_permission: { motion: 'ripple', tone: '#ff6b7a', badge: '!', opacity: 1, dim: 1, desat: 0 },
  waiting_input: { motion: 'ripple', tone: '#f5b454', badge: '?', opacity: 1, dim: 1, desat: 0 },
  done: { motion: 'breathe', tone: '#4fd68f', badge: 'check', opacity: 1, dim: 0.9, desat: 0 },
  limited: {
    motion: 'still',
    tone: '#a78bce',
    badge: 'hourglass',
    opacity: 1,
    dim: 0.6,
    desat: 0.55,
  },
  error: { motion: 'still', tone: '#ff6b7a', badge: 'x', opacity: 1, dim: 0.9, desat: 0 },
  dead: { motion: 'none', tone: '#7d8698', badge: null, opacity: 0.45, dim: 0.5, desat: 1 },
  stale: { motion: 'none', tone: '#7d8698', badge: null, opacity: 0.45, dim: 0.5, desat: 1 },
};

export const MOTION_IDS = { none: 0, still: 1, breathe: 2, orbit: 3, dash: 4, ripple: 5 };

export function auraOf(state, { reduced = false } = {}) {
  const key = Object.prototype.hasOwnProperty.call(AURA, state) ? state : 'idle';
  const a = AURA[key];
  // reduced motion keeps the shape of every aura (arc, ripple ring, dashes) but stops it moving
  return {
    state: key,
    id: STATE_IDS[key],
    ...a,
    motionId: MOTION_IDS[a.motion],
    moving: !reduced && a.motion !== 'none' && a.motion !== 'still',
  };
}

// One canvas atlas of 4 x 4 cells holds every glyph the fleet draws (drawn once): harness symbols in white (tinted with the host colour
// by the shader) and the state badges already coloured.
export const GLYPH_CELLS = [
  'claude',
  'opencode',
  'codex',
  'unknown',
  '!',
  '?',
  'check',
  'hourglass',
  'x',
  'crystal',
  'dot',
  'ring',
];

export const GLYPH_GRID = 4;

export function glyphCell(name) {
  const i = GLYPH_CELLS.indexOf(name);
  return i < 0 ? GLYPH_CELLS.indexOf('unknown') : i;
}

export function harnessCell(kind) {
  return glyphCell(kind === 'claude' || kind === 'opencode' || kind === 'codex' ? kind : 'unknown');
}

export function cellRect(i) {
  const g = GLYPH_GRID,
    x = i % g,
    y = Math.floor(i / g);
  return [x / g, 1 - (y + 1) / g, 1 / g, 1 / g]; // u0, v0, du, dv (v up, three's flipY canvas texture)
}

// A stable phase 0..1 per id (FNV-1a), so each orb and group moves out of step with its neighbours, the same on every load.
export function phaseOf(id) {
  let h = 0x811c9dc5;
  const s = String(id == null ? '' : id);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 10007) / 10007;
}

// Ambient motion in metres: a group drifts a little (<= 2 cm), each orb bobs (<= 0.8 cm). GLSL mirrors these exact formulas
// (DRIFT_GLSL), and the picker adds the same offsets, so the ray hits what is drawn.
export const DRIFT = {
  ax: 0.012,
  ay: 0.016,
  az: 0.01,
  fx: 0.21,
  fy: 0.27,
  fz: 0.17,
  bob: 0.008,
  fb: 0.9,
};

const TAU = Math.PI * 2;

export function drift(phase, t, reduced = false) {
  if (reduced) return [0, 0, 0];
  const p = TAU * phase;
  return [
    DRIFT.ax * Math.sin(t * DRIFT.fx + p),
    DRIFT.ay * Math.sin(t * DRIFT.fy + p * 1.7),
    DRIFT.az * Math.sin(t * DRIFT.fz + p * 2.3),
  ];
}

export function bob(phase, t, reduced = false) {
  return reduced ? 0 : DRIFT.bob * Math.sin(t * DRIFT.fb + TAU * phase);
}

const f = (n) => Number(n).toFixed(4);

export const DRIFT_GLSL = `
vec3 xrDrift(float ph, float t) {
  float p = 6.2831853 * ph;
  return vec3(${f(DRIFT.ax)} * sin(t * ${f(DRIFT.fx)} + p), ${f(DRIFT.ay)} * sin(t * ${f(DRIFT.fy)} + p * 1.7), ${f(DRIFT.az)} * sin(t * ${f(DRIFT.fz)} + p * 2.3));
}
float xrBob(float ph, float t) { return ${f(DRIFT.bob)} * sin(t * ${f(DRIFT.fb)} + 6.2831853 * ph); }
`;

// ray picking fixes (nearer agent/project wins, the agent containing the beam start wins); 0 = the old priorities
export const PICK = { nearFirst: 1, originIn: 1 };

// the bob grows with the drawn item scale up to the cap (P is AMB from grab/spin.js)
export const bobScale = (s, capK, P) => 1 + (Math.min(s, capK) - 1) * P.bobK;

// ---- picking ---------------------------------------------------------------------------------------------------
// Distance along a unit ray to a sphere: the entry point, or the exit point when the origin is inside; null on a miss.
export function raySphere(o, d, c, r) {
  const ox = o[0] - c[0],
    oy = o[1] - c[1],
    oz = o[2] - c[2];
  const b = ox * d[0] + oy * d[1] + oz * d[2];
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const t0 = -b - sq,
    t1 = -b + sq;
  if (t0 >= 0) return t0;
  if (t1 >= 0) return t1;
  return null;
}

// Agents first (an orb inside a group's shell is never blocked by the shell): the nearest orb the ray passes within its hit radius,
// with a soft cone of `softDeg` for the small ones; then a project crystal; then the nearest group shell (its surface, or the far side
// when the eye is inside it). -> {kind, id, t, point} or null. Items: {id, pos, r}; groups use {id, pos, r} for the shell.
export function pickFleet(
  origin,
  dir,
  { agents = [], projects = [], groups = [], symbols = [] } = {},
  { maxT = 8, minHit = 0.045, softDeg = 3 } = {},
  P = PICK,
) {
  const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const d = [dir[0] / len, dir[1] / len, dir[2] / len];
  const at = (t) => [origin[0] + d[0] * t, origin[1] + d[1] * t, origin[2] + d[2] * t];
  const soft = Math.tan((softDeg * Math.PI) / 180);
  // an agent whose drawn orb contains the ray origin is hit at t = 0 and wins
  if (P.originIn) {
    let inside = null,
      insideD = Infinity;
    for (const a of agents) {
      if (a.skip) continue;
      const r = Number(a.r) || 0;
      if (!(r > 0)) continue;
      const ox = origin[0] - a.pos[0],
        oy = origin[1] - a.pos[1],
        oz = origin[2] - a.pos[2];
      const od = Math.hypot(ox, oy, oz);
      if (od > r) continue;
      if (
        od < insideD - 1e-12 ||
        (Math.abs(od - insideD) <= 1e-12 && inside && String(a.id) < String(inside.id))
      ) {
        inside = a;
        insideD = od;
      }
    }
    if (inside) return { kind: 'agent', id: inside.id, t: 0, point: inside.pos.slice() };
  }
  // the nearest shell along the ray and where the ray leaves it: an orb or crystal beyond that exit lies behind the glass and loses
  let bg = null,
    exit = Infinity;
  for (const g of groups) {
    if (g.skip) continue;
    const t = raySphere(origin, d, g.pos, g.r);
    if (t == null || t > maxT) continue;
    if (!bg || t < bg.t) {
      bg = { kind: 'group', id: g.id, t, point: at(t) };
      const ox = origin[0] - g.pos[0],
        oy = origin[1] - g.pos[1],
        oz = origin[2] - g.pos[2];
      const b2 = ox * d[0] + oy * d[1] + oz * d[2];
      exit =
        -b2 + Math.sqrt(Math.max(0, b2 * b2 - (ox * ox + oy * oy + oz * oz - g.r * g.r))) + 0.02;
    }
  }
  let best = null,
    bestEntry = 0;
  for (const a of agents) {
    if (a.skip) continue;
    const rx = a.pos[0] - origin[0],
      ry = a.pos[1] - origin[1],
      rz = a.pos[2] - origin[2];
    const t = rx * d[0] + ry * d[1] + rz * d[2];
    if (t < 0.05 || t > maxT || t > exit) continue;
    const perp = Math.sqrt(Math.max(0, rx * rx + ry * ry + rz * rz - t * t));
    const tol = Math.max(minHit, a.r || 0) + soft * t * 0.5;
    if (perp > tol) continue;
    const score = perp / tol + t * 0.02; // centred first, nearer breaks ties
    if (!best || score < best.score) {
      best = { score, kind: 'agent', id: a.id, t, point: a.pos.slice() };
      bestEntry = t - Math.sqrt(Math.max(0, tol * tol - perp * perp));
    }
  }
  const pickProject = () => {
    let bp = null;
    for (const p of projects) {
      if (p.skip) continue;
      const t = raySphere(origin, d, p.pos, Math.max(minHit, p.r || 0));
      if (t == null || t > maxT || t > exit) continue;
      if (!bp || t < bp.t) bp = { kind: 'project', id: p.id, t, point: at(t) };
    }
    return bp;
  };
  const pickSymbol = () => {
    // a crowded-out group's faint symbol is still a target, even seen from inside a scaled-up sphere
    let bs = null;
    for (const g of symbols) {
      const t = raySphere(origin, d, g.pos, Math.max(minHit, 0.06));
      if (t != null && t <= maxT && (!bs || t < bs.t))
        bs = { kind: 'group', id: g.id, t, point: at(t) };
    }
    return bs;
  };
  if (!P.nearFirst) {
    if (best) return { kind: best.kind, id: best.id, t: best.t, point: best.point };
    const bs = pickSymbol();
    if (bs) return bs;
    const bp = pickProject();
    if (bp) return bp;
    return bg;
  }
  // the best agent and best crystal compare entry points along the ray; a tie goes to the agent
  const bp = pickProject();
  if (best && (!bp || bestEntry <= bp.t))
    return { kind: best.kind, id: best.id, t: best.t, point: best.point };
  const bs = pickSymbol();
  if (bs) return bs;
  if (bp) return bp;
  return bg;
}

// ---- lite mode ------------------------------------------------------------------------------------------------
// Feed every frame's duration. When the p95 of the last second stays above `limitMs` for `holdMs`, the monitor turns lite on (no
// particles, no haze, half-rate auras) and stays there for the session. Evaluated at most every `everyMs`.
export function createLite({ limitMs = 16.5, holdMs = 3000, windowMs = 1000, everyMs = 250 } = {}) {
  const st = { lite: false, since: null, samples: [], lastEval: -Infinity, p95: 0 };
  return {
    feed(dtMs, nowMs) {
      if (!(dtMs > 0) || dtMs > 1000) return { lite: st.lite, changed: false, p95: st.p95 };
      st.samples.push([nowMs, dtMs]);
      while (st.samples.length && st.samples[0][0] < nowMs - windowMs) st.samples.shift();
      if (st.lite || nowMs - st.lastEval < everyMs)
        return { lite: st.lite, changed: false, p95: st.p95 };
      st.lastEval = nowMs;
      const v = st.samples.map((x) => x[1]).sort((a, b) => a - b);
      st.p95 = v.length ? v[Math.min(v.length - 1, Math.floor(v.length * 0.95))] : 0;
      if (v.length >= 10 && st.p95 > limitMs) {
        if (st.since == null) st.since = nowMs;
        if (nowMs - st.since >= holdMs) {
          st.lite = true;
          return { lite: true, changed: true, p95: st.p95 };
        }
      } else st.since = null;
      return { lite: false, changed: false, p95: st.p95 };
    },
    get lite() {
      return st.lite;
    },
    force(v) {
      st.lite = !!v;
    },
  };
}
