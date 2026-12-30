import { get as pointItem } from '../kernel/points.js';

// A panel that is shown never spawns under (or over) a window that is already open.
//
// Every page opens at a fixed spot around the head (the menu 35 degrees left at 0.9 m, a mode's palette 30 degrees left at
// 1.0 m, the Room page straight ahead, ...). Two of them overlapped: the nearer quad took every ray, so the buttons of the one
// behind did not answer until it was dragged clear. The panel being shown is turned about the head (vertical axis, same distance
// and height, still facing the user) in steps until its angular box overlaps no open window. Pure: tests/js/spawn.test.mjs.

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const RAD = Math.PI / 180;

export const SPAWN = { marginDeg: 2, stepDeg: 6, maxDeg: 160 };

// a panel {pos:[x,y,z] (world), w, h (m)} seen from head [x,y,z]: azimuth (+ = to the right of -z), elevation, half extents
export function angularBox(head, p) {
  const dx = p.pos[0] - head[0],
    dy = p.pos[1] - head[1],
    dz = p.pos[2] - head[2];
  const rh = Math.hypot(dx, dz) || 1e-6;
  const r = Math.hypot(rh, dy) || 1e-6;
  const w = fin(p.w) && p.w > 0 ? p.w : 0.5,
    h = fin(p.h) && p.h > 0 ? p.h : 0.4;
  return {
    az: Math.atan2(dx, -dz),
    el: Math.atan2(dy, rh),
    aw: Math.atan2(w / 2, rh),
    ah: Math.atan2(h / 2, r),
    rh,
    dy,
  };
}

export function overlaps(a, b, marginDeg = SPAWN.marginDeg) {
  const m = marginDeg * RAD;
  return Math.abs(wrap(a.az - b.az)) < a.aw + b.aw + m && Math.abs(a.el - b.el) < a.ah + b.ah + m;
}

// the position of `p` turned by t radians about the head's vertical axis (t > 0 = to the user's right)
export function turnAbout(head, pos, t) {
  const dx = pos[0] - head[0],
    dz = pos[2] - head[2];
  const rh = Math.hypot(dx, dz),
    az = Math.atan2(dx, -dz) + t;
  return [head[0] + rh * Math.sin(az), pos[1], head[2] - rh * Math.cos(az)];
}

// -> {turn (radians, 0 = stays), pos, hits: [indices of the obstacles it overlapped at its spot]}; nothing clear within maxDeg: stays
export function clearTurn(head, cand, obstacles, opts = {}) {
  const P = { ...SPAWN, ...opts };
  if (!Array.isArray(head) || !cand || !Array.isArray(cand.pos))
    return { turn: 0, pos: cand && cand.pos, hits: [] };
  const obs = (obstacles || [])
    .filter((o) => o && Array.isArray(o.pos) && o.pos.every(fin))
    .map((o) => angularBox(head, o));
  const at = (t) => ({ ...angularBox(head, { ...cand, pos: turnAbout(head, cand.pos, t) }) });
  const c0 = at(0);
  const hits = obs.map((o, i) => (overlaps(c0, o, P.marginDeg) ? i : -1)).filter((i) => i >= 0);
  if (!hits.length) return { turn: 0, pos: cand.pos.slice(0, 3), hits };
  // try the side away from the (first) window it covers first, then the other side, growing the turn
  const away = wrap(c0.az - obs[hits[0]].az) >= 0 ? 1 : -1;
  const step = Math.max(1, P.stepDeg) * RAD,
    max = P.maxDeg * RAD;
  for (let t = step; t <= max + 1e-9; t += step) {
    for (const s of [away, -away]) {
      const c = at(s * t);
      if (!obs.some((o) => overlaps(c, o, P.marginDeg)))
        return { turn: s * t, pos: turnAbout(head, cand.pos, s * t), hits };
    }
  }
  return { turn: 0, pos: cand.pos.slice(0, 3), hits };
}

// the yaw quaternion [x, y, z, w] about +y by a (three.js convention: + = counterclockwise seen from above)
export function qYaw(a) {
  return [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
}

export function qMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

// a turn to the user's right (t > 0) is a negative three.js yaw
export function turnRot(rot, t) {
  return qMul(qYaw(-t), Array.isArray(rot) && rot.length >= 4 ? rot : [0, 0, 0, 1]);
}

// the windows that are turned clear when shown and that a shown window keeps clear of (registerPanel kinds). Not: the wrist pill,
// toasts, hints, hover tags, the small room prompt, and the dialogs that open ON their chat on purpose (confirm, new group).
export const SPAWN_KINDS = new Set(['menu', 'room', 'debug', 'tuning', 'movesets', 'shots']);

// a page kind of another plugin takes part when its xr.panels item says `spawn: true`
export const isSpawnKind = (k) =>
  SPAWN_KINDS.has(k) ||
  !!(typeof k === 'string' && pointItem('xr.panels', k) && pointItem('xr.panels', k).spawn);
