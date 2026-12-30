import { D } from '../kernel/dims.js';
import { qinv, qmul, qrot } from '../math/near.js';

// agentMaxM: the largest radius an agent / project head is drawn with inside a scaled sphere (the sphere itself keeps scaling);
// dblGripMs: the second grip press within this after the first release is a double press; tapMs: a press shorter than this that
// did not move more than stillM is a tap; pendMs: a press that has not moved after this is a plain grab (a grab that moves starts at
// once, so a long wait costs nothing); animMs: the size ease;
// bigR: the radius the immersive size gets the first time (m); immR: a sphere drawn this big or bigger counts as expanded;
// atMax: the user's saved place stays within this share of the radius (never on the glass).
export const IMM = {
  agentMaxM: 0.14,
  dblGripMs: 350,
  tapMs: 400,
  pendMs: 400,
  stillM: 0.012,
  animMs: 400,
  bigR: 2.0,
  immR: 1.25,
  atMax: 0.9,
};

export const SCALE_RANGE = { min: D.scaleMin, max: D.scaleMax }; // one range with fleet/layout.js clampScale and layouts.py (0.25 .. 150)

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

const r4 = (x) => Math.round(x * 1e4) / 1e4;

// ---- the size cap: an item (agent orb, project head, their rings / glyphs / names) is scaled by min(sphere scale, capK). Positions
// still scale with the sphere (the agents spread out), only the item's own size is capped, so the drawn orb, its hit radius and
// the grab padding all derive from this one number.
export const capK = (orbR = D.orbR) =>
  Math.max(1, IMM.agentMaxM / Math.max(0.005, Number(orbR) || D.orbR));

export const capScale = (s, K = capK()) => (fin(s) && s > 0 ? Math.min(s, K) : 1);

export const itemRadius = (r0, s, K = capK()) => r0 * capScale(s, K);

// ---- sizes
export const clampS = (s) =>
  r4(Math.max(SCALE_RANGE.min, Math.min(SCALE_RANGE.max, fin(Number(s)) ? Number(s) : 1)));

// the immersive scale for a sphere of base radius r: its radius becomes bigR (clamped to the scale range: a small sphere keeps the max)
export const bigScaleFor = (r) => clampS(IMM.bigR / Math.max(0.05, Number(r) || 0.2));

export const isExpanded = (r, s) => fin(r) && fin(s) && r * s >= IMM.immR;

// ---- vectors / angles
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

const lerp3 = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

const len3 = (a) => Math.hypot(a[0], a[1], a[2]);

export const wrap = (a) => {
  let x = a % (2 * Math.PI);
  if (x > Math.PI) x -= 2 * Math.PI;
  if (x <= -Math.PI) x += 2 * Math.PI;
  return x;
};

// the yaw of a quaternion's forward (-z): 0 facing -z, positive to the left
export const yawOf = (q) => {
  const f = qrot(q, [0, 0, -1]);
  return Math.atan2(-f[0], -f[2]);
};

export const yawQ = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];

export const clipAt = (v, max = IMM.atMax) => {
  const l = len3(v);
  return l > max && l > 1e-9 ? mul(v, max / l) : v.slice();
};

// a world point in the sphere's own frame, in radii (so the same number is right at every size)
export const unitAt = (centre, q, R, p) =>
  clipAt(mul(qrot(qinv(q), sub(p, centre)), 1 / Math.max(1e-6, R)));

// the centre that puts the sphere's own point `at` (radii) under the world point P
export const centreFor = (P, at, q, R) => sub(P, qrot(q, mul(at, R)));

// ---- the saved record: layout place field `immerse` {small, big, at, yaw, home} (xr.py norm_place mirrors the bounds)
export function clean(im) {
  if (!im || typeof im !== 'object') return null;
  const out = {};
  for (const k of ['small', 'big']) if (fin(im[k])) out[k] = clampS(im[k]);
  if (Array.isArray(im.at) && im.at.length === 3 && im.at.every(fin))
    out.at = im.at.map((v) => r4(Math.max(-1.5, Math.min(1.5, v))));
  if (fin(im.yaw)) out.yaw = r4(wrap(im.yaw));
  if (Array.isArray(im.home) && im.home.length === 3 && im.home.every(fin))
    out.home = im.home.map((v) => r4(Math.max(-50, Math.min(50, v))));
  return Object.keys(out).length ? out : null;
}

export const merge = (prev, patch) => clean({ ...(prev || {}), ...(patch || {}) });

// ---- the double press (per hand). `key` is the hovered target ('g:ID' to expand it, 'in:ID' inside an expanded one) or null.
export function tapCreate() {
  return { last: null, pend: null, consumed: false };
}

// a grip press: 'toggle' (the second press of a double: nothing else may start), 'pend' (the first press: the grab waits for a move or
// pendMs), 'pass' (not a candidate: the grab starts as always)
export function tapPress(st, { key = null, pos = null, now = 0 } = {}) {
  if (!key) {
    st.last = null;
    st.pend = null;
    return { act: 'pass' };
  }
  if (st.last && st.last.key === key && now - st.last.t <= IMM.dblGripMs) {
    st.last = null;
    st.pend = null;
    st.consumed = true;
    return { act: 'toggle', key };
  }
  st.last = null;
  st.pend = { key, pos: Array.isArray(pos) ? pos.slice() : null, t0: now };
  return { act: 'pend', key };
}

// each frame while a press is pending: 'begin' once it moved or was held long enough (the grab starts then), else null
export function tapFrame(st, { pos = null, now = 0 } = {}) {
  const p = st.pend;
  if (!p) return null;
  const moved = p.pos && Array.isArray(pos) ? len3(sub(pos, p.pos)) > IMM.stillM : false;
  if (moved || now - p.t0 >= IMM.pendMs) {
    st.pend = null;
    return 'begin';
  }
  return null;
}

// the grip let go: {consumed} (the release of a toggle press), {tap} (a short still press: remembered for the second press)
export function tapRelease(st, { now = 0, still = true } = {}) {
  if (st.consumed) {
    st.consumed = false;
    return { consumed: true, tap: false };
  }
  const p = st.pend;
  st.pend = null;
  if (p && still && now - p.t0 <= IMM.tapMs) {
    st.last = { key: p.key, t: now };
    return { consumed: false, tap: true };
  }
  return { consumed: false, tap: false };
}

// ---- the animation. input: {dir: 'expand'|'shrink', scale, r (the base radius), centre, q, head, headYaw, entry (expand: the point
// under the controller), saved (the stored immerse), now}. Returns the state `frame` steps and the record `finish` stores.
export function begin(o) {
  const saved = clean(o.saved) || {};
  const r = Number(o.r) || 0.2,
    S0 = clampS(o.scale),
    q = o.q.slice();
  const R0 = r * S0;
  const expand = o.dir === 'expand';
  const S1 = expand
    ? clampS(saved.big != null ? saved.big : bigScaleFor(r))
    : clampS(saved.small != null ? saved.small : 1);
  const from = expand ? o.entry || o.head : o.head;
  const at0 = unitAt(o.centre, q, R0, from);
  const at1 = expand && saved.at ? clipAt(saved.at) : at0;
  const sphereYaw = yawOf(q);
  const yaw1 = expand && fin(saved.yaw) ? wrap((o.headYaw || 0) - saved.yaw) : sphereYaw; // the sphere's yaw to end with
  return {
    dir: o.dir,
    t0: o.now || 0,
    S0,
    S1,
    r,
    at0,
    at1,
    P0: from.slice(),
    P1: o.head.slice(),
    home: !expand && saved.home ? saved.home.slice() : null,
    q,
    prevE: 0,
    dyaw: wrap(yaw1 - sphereYaw),
    keep: { small: expand ? S0 : S1, big: expand ? S1 : S0 },
    headYaw: o.headYaw || 0,
    sphereYaw0: sphereYaw,
    c0: o.centre.slice(),
    // what a shrink remembers: where the user stood in the sphere and how they faced it
    leave: expand
      ? { at: at1, yaw: fin(saved.yaw) ? saved.yaw : wrap((o.headYaw || 0) - sphereYaw) }
      : { at: at0, yaw: wrap((o.headYaw || 0) - sphereYaw) },
  };
}

const ease = (t) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

// one step at time `now` -> {s, centre, dq (a turn to apply to the sphere this frame, or null), done}. The user's point stays under
// their head (expand: from the controller's point to the head), a shrink ends at the remembered small place when there is one.
export function frame(a, now) {
  const t = (now - a.t0) / Math.max(1, IMM.animMs);
  const e = ease(t);
  const s = a.S0 * Math.pow(a.S1 / a.S0, e);
  let dq = null;
  if (Math.abs(a.dyaw) > 1e-4 && e > a.prevE) {
    dq = yawQ(a.dyaw * (e - a.prevE));
    a.q = qmul(dq, a.q);
  }
  a.prevE = e;
  const at = lerp3(a.at0, a.at1, e);
  const P = lerp3(a.P0, a.P1, a.dir === 'expand' ? e : 0);
  let centre = centreFor(P, at, a.q, a.r * s);
  if (a.home) centre = lerp3(centre, a.home, e);
  return { s: r4(s), centre: centre.map(r4), dq, done: t >= 1 };
}

// what is stored when it ends: the sizes, the user's place (where they stand in it) and, from an expand, `home` (where the small sphere was)
export function finish(a, prev) {
  const patch = { small: a.keep.small, big: a.keep.big, at: a.leave.at, yaw: a.leave.yaw };
  if (a.dir === 'expand') patch.home = a.c0;
  return merge(prev, patch);
}

// the place the user stands at after an expand ends: the hold the end state is checked against
export const userAt = (centre, q, R, at) => add(centre, qrot(q, mul(at, R)));
