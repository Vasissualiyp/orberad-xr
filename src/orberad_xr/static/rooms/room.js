import { ROOMQ } from '../kernel/quality.js';
import { yawQuat } from '../math/geom.js';
import { qmul, qrot } from '../math/near.js';
import { cleanName } from './tip.js';

export const ROOM_TIP_FWD = 0.06;

export const ROOM_TIP_DEFAULT = { grip: 0, fwd: ROOM_TIP_FWD };

export const ROOM = {
  minPointDist: 0.5,
  minOffLine: 0.3,
  checkCm: 5,
  approxMinH: 0.3,
  approxMismatchCm: 30, // a two-point approximate alignment needs both pairs this far apart (horizontally); a distance mismatch beyond this is warned
  notRoomCm: 10,
  floorWarnCm: 15,
  outlierCm: 5,
  boundsTol: 0.1,
  tipFwd: ROOM_TIP_FWD,
  objects: 48,
  // Capture steadiness (steadyPoint). A hand-held controller is never still, and the trigger press itself jerks it, so
  // the window ends pressLagMs BEFORE the press and is judged by spread and net drift, not by per-step speed.
  steadyMs: 300, // window length
  pressLagMs: 120, // the window ends this long before the press (the press jerk is excluded)
  steadySpread: 0.015, // m: every sample within this distance of the window mean (a 15 mm ball)
  steadySpeed: 0.15, // m/s: net drift, first third of the window to the last third
  steadyCoverMs: 100, // the first/last sample may sit this far inside the window edges
  steadyStaleMs: 400, // the newest sample may be this old at the press (tracking dead otherwise)
  wizIdleMs: 180000, // a wizard or placement with no capture and no tip movement for this long cancels itself
  kinds: ['cube', 'axes', 'ruler', 'grid', 'pillar', 'pin'],
};

export const IDENTITY = { q: [0, 0, 0, 1], t: [0, 0, 0] };

export const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

export const fin = (x) => typeof x === 'number' && Number.isFinite(x);

export const r4 = (v) => {
  const n = Math.round(Number(v) * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
};

const norm3 = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 0];
};

export const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export const qNorm = (q) => {
  if (!Array.isArray(q) || q.length !== 4 || !q.every(fin)) return [0, 0, 0, 1];
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return l > 1e-12 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1];
};

const qInv = (q) => [-q[0], -q[1], -q[2], q[3]];

export const posOf = (p) => (Array.isArray(p) ? p : p && Array.isArray(p.pos) ? p.pos : [0, 0, 0]);

export const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

export function apply(T, p) {
  const q = qNorm(T && T.q);
  const t = T && Array.isArray(T.t) ? T.t : [0, 0, 0];
  const v = Array.isArray(p) ? p : posOf(p);
  const r = qrot(q, v);
  return [r[0] + (Number(t[0]) || 0), r[1] + (Number(t[1]) || 0), r[2] + (Number(t[2]) || 0)];
}

export function applyRot(T, q) {
  const tq = qNorm(T && T.q);
  return qNorm(qmul(tq, qNorm(q)));
}

export function compose(A, B) {
  const aq = qNorm(A && A.q),
    bq = qNorm(B && B.q);
  const at = A && Array.isArray(A.t) ? A.t : [0, 0, 0];
  const bt = B && Array.isArray(B.t) ? B.t : [0, 0, 0];
  const rb = qrot(aq, bt);
  return {
    q: qNorm(qmul(aq, bq)),
    t: [rb[0] + (Number(at[0]) || 0), rb[1] + (Number(at[1]) || 0), rb[2] + (Number(at[2]) || 0)],
  };
}

export function invert(T) {
  const q = qNorm(T && T.q);
  const iq = qInv(q);
  const t = T && Array.isArray(T.t) ? T.t : [0, 0, 0];
  const rt = qrot(iq, [-t[0], -t[1], -t[2]]);
  return { q: iq, t: rt };
}

export function fromPose(pos, rot) {
  const p = Array.isArray(pos) ? pos.map(Number) : [0, 0, 0];
  return { q: qNorm(rot), t: [Number(p[0]) || 0, Number(p[1]) || 0, Number(p[2]) || 0] };
}

export function toPose(T) {
  const t = T && Array.isArray(T.t) ? T.t : [0, 0, 0];
  return { pos: t.slice(), rot: qNorm(T && T.q) };
}

export function frameFromPoints(p1, p2) {
  const a = posOf(p1),
    b = posOf(p2);
  const dx = b[0] - a[0],
    dz = b[2] - a[2];
  const d3 = dist3(a, b);
  const h = Math.hypot(dx, dz);
  // yaw comes from the horizontal direction only: two points above each other (or nearly) say nothing about it
  if (d3 < ROOM.minPointDist || h < ROOM.minPointDist) throw new Error('too close');
  // yawQuat(theta) maps room +x to [cos, 0, -sin]; pick theta so it points along (dx, dz).
  const theta = Math.atan2(-dz, dx);
  return { q: yawQuat(theta), t: [a[0], 0, a[2]] };
}

export function roomPoints(T, sessPts) {
  const inv = invert(T);
  const list = Array.isArray(sessPts) ? sessPts : [];
  return list.map((p) => {
    if (Array.isArray(p)) return apply(inv, p);
    if (p && Array.isArray(p.pos)) return { ...p, pos: apply(inv, p.pos) };
    return apply(inv, [0, 0, 0]);
  });
}

export function checkPoints(pts) {
  const list = Array.isArray(pts) ? pts : [];
  if (list.length < 2) return 'too-few';
  const p1 = posOf(list[0]),
    p2 = posOf(list[1]);
  const edge = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]];
  const elen = Math.hypot(edge[0], edge[1], edge[2]);
  if (elen < ROOM.minPointDist || Math.hypot(edge[0], edge[2]) < ROOM.minPointDist)
    return 'too-close';
  if (list.length >= 3) {
    const p3 = posOf(list[2]);
    const v = [p3[0] - p1[0], p3[1] - p1[1], p3[2] - p1[2]];
    const cx = edge[1] * v[2] - edge[2] * v[1];
    const cy = edge[2] * v[0] - edge[0] * v[2];
    const cz = edge[0] * v[1] - edge[1] * v[0];
    const off = Math.hypot(cx, cy, cz) / elen;
    if (off < ROOM.minOffLine) return 'collinear';
  }
  return null;
}

export function solveYawT(roomPts, sessPts) {
  const ra = (Array.isArray(roomPts) ? roomPts : []).map(posOf);
  const sb = (Array.isArray(sessPts) ? sessPts : []).map(posOf);
  const n = Math.min(ra.length, sb.length);
  if (n < 2) throw new Error('need 2 points');
  let cax = 0,
    cay = 0,
    caz = 0,
    cbx = 0,
    cby = 0,
    cbz = 0;
  for (let i = 0; i < n; i++) {
    cax += ra[i][0];
    cay += ra[i][1];
    caz += ra[i][2];
    cbx += sb[i][0];
    cby += sb[i][1];
    cbz += sb[i][2];
  }
  cax /= n;
  cay /= n;
  caz /= n;
  cbx /= n;
  cby /= n;
  cbz /= n;
  let num = 0,
    den = 0;
  for (let i = 0; i < n; i++) {
    const ax = ra[i][0] - cax,
      az = ra[i][2] - caz;
    const bx = sb[i][0] - cbx,
      bz = sb[i][2] - cbz;
    num += az * bx - ax * bz;
    den += ax * bx + az * bz;
  }
  const theta = Math.atan2(num, den);
  const c = Math.cos(theta),
    s = Math.sin(theta);
  const rcaX = cax * c + caz * s;
  const rcaZ = -cax * s + caz * c;
  const T = {
    q: yawQuat(theta),
    t: [cbx - rcaX, cby - cay, cbz - rcaZ],
  };
  let sumSq = 0,
    max = 0;
  for (let i = 0; i < n; i++) {
    const p = apply(T, ra[i]);
    const d = dist3(p, sb[i]);
    sumSq += d * d;
    if (d > max) max = d;
  }
  const residualCm = Math.sqrt(sumSq / n) * 100;
  const maxCm = max * 100;
  const floorDyCm = T.t[1] * 100;
  return { T, residualCm, maxCm, floorDyCm };
}

// the approximate alignment from TWO point pairs. Scale is fixed at 1 and gravity-up is fixed: only the yaw (the
// horizontal direction of the pair) and the translation are solved (solveYawT with two points: the midpoints meet, the residual is
// split evenly). Degenerate: when either pair's horizontal separation is < ROOM.approxMinH (0.3 m) the yaw is not defined, so it is
// refused ({ok:false, reason:'close'}) and the caller says so; a pair whose two distances differ by more than ROOM.approxMismatchCm
// is still solved (however poor the approximation), with `mismatchCm` for the prompt to show.
// `tilt` (the room's stored prior, tiltPrior) tilts the room points first, so a room known to be tilted
// predicts its ghosts with that tilt; the horizontal separation is judged on the tilted points.
export function approxFromTwo(roomPts, sessPts, tilt = null) {
  const tq = tiltQuat(tilt);
  const ra0 = (Array.isArray(roomPts) ? roomPts : []).slice(0, 2).map(posOf);
  const sb = (Array.isArray(sessPts) ? sessPts : []).slice(0, 2).map(posOf);
  if (
    ra0.length < 2 ||
    sb.length < 2 ||
    ![...ra0, ...sb].every((p) => p.length >= 3 && p.slice(0, 3).every(fin))
  )
    return { ok: false, reason: 'bad' };
  const ra = tilt ? ra0.map((p) => qrot(tq, p)) : ra0;
  const hr = Math.hypot(ra[1][0] - ra[0][0], ra[1][2] - ra[0][2]);
  const hs = Math.hypot(sb[1][0] - sb[0][0], sb[1][2] - sb[0][2]);
  if (hr < ROOM.approxMinH || hs < ROOM.approxMinH)
    return { ok: false, reason: 'close', hRoomM: hr, hSessM: hs };
  const s = solveYawT(ra, sb);
  const T = tilt ? compose(s.T, { q: tq, t: [0, 0, 0] }) : s.T;
  const mismatchCm = Math.abs(dist3(ra[0], ra[1]) - dist3(sb[0], sb[1])) * 100;
  return {
    ok: true,
    T,
    residualCm: s.residualCm,
    mismatchCm,
    floorDyCm: T.t[1] * 100,
    warn: mismatchCm > ROOM.approxMismatchCm,
    tilt: tilt || null,
  };
}

// ---- tilt, the full rigid fit and the two-point conditioning ---------------------------------------
// The room frame is assumed level (session up = room up: yaw + translation only). A room whose points were captured in a session whose
// reference space was not quite level (or a reference space that is not) carries a small TILT: a rotation about a horizontal axis.
// It is written as a rotation vector [rx, rz] in degrees about the room's x and z axes (y is always 0), the session transform being
// T = yaw-and-translation o tilt. With at least ROOM.tiltMinPts frame points the full rigid fit (6 DOF, Horn's quaternion) is compared
// with the level fit by an F test at 95 % (simulated: 4 % false tilts, a 1 degree tilt found 100 % at 1 cm touch noise): only a tilt the data really show (and <= ROOM.tiltMaxDeg) is taken, and it is stored in
// `aligned.tilt` as the room's tilt PRIOR, which every later level fit (the two-point approximation included) starts from.
Object.assign(ROOM, {
  tiltMinPts: 3,
  tiltMaxDeg: 3,
  tiltMinDeg: 0.1,
  approxGoodH: 0.8,
  approxLever: 2.5,
  approxSigmaCm: 1.5,
  approxWeakCm: 10,
});

// F(2, df) at 95 %: a rotation about a horizontal axis adds 2 parameters to the 4 of the level fit; df = 3n - 6
const F95 = { 3: 9.55, 6: 5.14, 9: 4.26, 12: 3.89, 15: 3.68, 18: 3.55, 21: 3.47, 24: 3.4 };

export const f95 = (df) => F95[df] || (df > 24 ? 3.3 : 9.55);

const deg = Math.PI / 180;

export function tiltQuat(tilt) {
  const v = Array.isArray(tilt) && tilt.length === 2 && tilt.every(fin) ? tilt : [0, 0];
  const rx = v[0] * deg,
    rz = v[1] * deg;
  const a = Math.hypot(rx, rz);
  if (a < 1e-12) return [0, 0, 0, 1];
  const s = Math.sin(a / 2) / a;
  return [rx * s, 0, rz * s, Math.cos(a / 2)];
}

// q = yaw * tilt: the tilt part ({vec: [rx, rz] degrees, deg: its angle}) and the yaw (radians)
export function tiltOf(q0) {
  const q = qNorm(q0);
  const up = qrot(qInv(q), [0, 1, 0]); // the session's up in room coordinates
  // the rotation taking `up` to +y: axis up x y = (-up.z, 0, up.x), angle acos(up.y)
  const ax = -up[2],
    az = up[0];
  const s = Math.hypot(ax, az);
  const ang = Math.atan2(s, up[1]);
  const vec = s < 1e-12 ? [0, 0] : [((ax / s) * ang) / deg, ((az / s) * ang) / deg];
  const yq = qmul(q, qInv(tiltQuat(vec)));
  return { vec, deg: ang / deg, yaw: 2 * Math.atan2(yq[1], yq[3]) };
}

export function tiltPrior(room) {
  const t = room && room.aligned && room.aligned.tilt;
  return Array.isArray(t) &&
    t.length === 2 &&
    t.every(fin) &&
    Math.hypot(t[0], t[1]) <= ROOM.tiltMaxDeg
    ? [t[0], t[1]]
    : null;
}

// alignment presets. `room.calib` is the default preset; `room.presets` holds up to PRESETS.max - 1 more point lists
// (room coordinates, up to PRESETS.points each) and `room.preset` names the one the room aligns with (absent = default).
export const PRESETS = { max: 4, points: 8 };

export const DEFAULT_PRESET = 'default';

const pointsOf = (c) => (c && Array.isArray(c.points) ? c.points : []);

export function presetList(room) {
  const r = room && typeof room === 'object' ? room : {};
  const out = [
    {
      id: DEFAULT_PRESET,
      name: 'Default',
      points: pointsOf(r.calib),
      created: r.calib ? r.calib.created : null,
      isDefault: true,
    },
  ];
  for (const e of Array.isArray(r.presets) ? r.presets : [])
    if (e && typeof e.id === 'string')
      out.push({
        id: e.id,
        name: String(e.name || e.id),
        points: pointsOf(e),
        created: e.created || null,
        isDefault: false,
      });
  return out;
}

export function activePresetId(room) {
  const id = room && room.preset;
  return typeof id === 'string' && presetList(room).some((p) => p.id === id) ? id : DEFAULT_PRESET;
}

// the room as the alignment sees it: the chosen preset's points stand in for `calib` (the default preset returns the room itself)
export function roomForPreset(room, id) {
  const pid = id === undefined ? activePresetId(room) : id;
  if (!room || pid === DEFAULT_PRESET) return room;
  const p = presetList(room).find((x) => x.id === pid);
  if (!p) return room;
  return { ...room, calib: { points: p.points, created: p.created }, preset: pid };
}

// each op returns a room patch ({presets, preset} or {calib}) or null when refused ({reason} in `why` of the second form)
export function presetName(room, name, exceptId) {
  const n = cleanName(name);
  if (!n) return null;
  return presetList(room).some((p) => p.id !== exceptId && p.name.toLowerCase() === n.toLowerCase())
    ? null
    : n;
}

export function nextPresetName(room) {
  for (let k = 2; k < 40; k++) {
    const n = presetName(room, 'Preset ' + k);
    if (n) return n;
  }
  return 'Preset';
}

export function presetAdd(room, name, points, created) {
  const extra = Array.isArray(room && room.presets) ? room.presets : [];
  const n = presetName(room, name);
  if (
    !n ||
    extra.length >= PRESETS.max - 1 ||
    !Array.isArray(points) ||
    points.length < 2 ||
    points.length > PRESETS.points
  )
    return null;
  let k = 1;
  while (extra.some((e) => e.id === 'p' + k)) k++;
  const id = 'p' + k;
  return { id, patch: { presets: [...extra, { id, name: n, points, created }] } };
}

export function presetRename(room, id, name) {
  const extra = Array.isArray(room && room.presets) ? room.presets : [];
  const n = presetName(room, name, id);
  if (!n || !extra.some((e) => e.id === id)) return null;
  return { presets: extra.map((e) => (e.id === id ? { ...e, name: n } : e)) };
}

export function presetDelete(room, id) {
  const extra = Array.isArray(room && room.presets) ? room.presets : [];
  if (!extra.some((e) => e.id === id)) return null;
  const patch = { presets: extra.filter((e) => e.id !== id) };
  if (activePresetId(room) === id) patch.preset = null;
  return patch;
}

export function presetSetPoints(room, id, points, created) {
  if (
    !Array.isArray(points) ||
    points.length < 2 ||
    points.length > (id === DEFAULT_PRESET ? 12 : PRESETS.points)
  )
    return null;
  if (id === DEFAULT_PRESET)
    return { calib: { points, created: created || (room.calib && room.calib.created) } };
  const extra = Array.isArray(room && room.presets) ? room.presets : [];
  if (!extra.some((e) => e.id === id)) return null;
  return {
    presets: extra.map((e) => (e.id === id ? { ...e, points, created: created || e.created } : e)),
  };
}

export function quality(residualCm) {
  if (!fin(residualCm)) return 'poor';
  if (residualCm <= ROOMQ.goodCm) return 'good';
  if (residualCm <= ROOMQ.okCm) return 'ok';
  return 'poor';
}
