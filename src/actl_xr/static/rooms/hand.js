import { lineYaw } from '../grab/scale.js';
import { IDENTITY, apply, compose, invert } from './room.js';

export const HAND = { nearM: 0.15, farMaxM: 8, minYawLen: 0.05, eps: 1e-6 };

const TAU = Math.PI * 2;

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

const r4 = (v) => {
  const n = Math.round(Number(v) * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
};

const r5 = (v) => {
  const n = Math.round(Number(v) * 100000) / 100000;
  return Object.is(n, -0) ? 0 : n;
};

function normYaw(a) {
  let r = Number(a);
  if (!Number.isFinite(r)) r = 0;
  r = ((((r + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  if (r <= -Math.PI + 1e-12) r = Math.PI;
  return r;
}

function yawQuat(yaw) {
  const a = Number(yaw) || 0;
  return [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
}

function cloneT(T) {
  const t = T && Array.isArray(T.t) ? T.t : [0, 0, 0];
  const q = T && Array.isArray(T.q) ? T.q : [0, 0, 0, 1];
  return { q: q.slice(0, 4).map(Number), t: t.slice(0, 3).map(Number) };
}

function vec3(p) {
  const a = Array.isArray(p) ? p : [0, 0, 0];
  return [Number(a[0]) || 0, Number(a[1]) || 0, Number(a[2]) || 0];
}

export function yawOfQuat(q) {
  if (!Array.isArray(q) || q.length < 4) return 0;
  const [x, y, z, w] = q.map(Number);
  if (![x, y, z, w].every(Number.isFinite)) return 0;
  return normYaw(Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + x * x)));
}

export function rigidYaw(pos, q) {
  return { q: yawQuat(yawOfQuat(q)), t: vec3(pos) };
}

export function manualT(manual) {
  if (!manual || typeof manual !== 'object') return { q: [0, 0, 0, 1], t: [0, 0, 0] };
  const yaw = Number(manual.yaw);
  return { q: yawQuat(Number.isFinite(yaw) ? yaw : 0), t: vec3(manual.pos) };
}

export function withManual(baseT, manual) {
  if (!baseT) return null;
  return compose(baseT, manualT(manual));
}

export function manualOf(baseT, effT) {
  const base = baseT || IDENTITY;
  const d = compose(invert(base), effT || base);
  const rig = rigidYaw(d.t, d.q);
  return { pos: rig.t.map(r4), yaw: r5(yawOfQuat(rig.q)) };
}

export function gripFrame(grips) {
  const list = (Array.isArray(grips) ? grips : []).filter(
    (g) => g && Array.isArray(g.pos) && g.pos.length >= 3,
  );
  if (!list.length) return null;
  if (list.length === 1) {
    const g = list[0];
    return rigidYaw(g.pos, g.q || g.rot);
  }
  const sorted = list.slice(0, 2).map((g, i) => ({ g, i, hand: g.hand || '' }));
  sorted.sort((a, b) => {
    const al = a.hand === 'left' ? 0 : 1;
    const bl = b.hand === 'left' ? 0 : 1;
    return al - bl || a.i - b.i;
  });
  const left = sorted[0].g,
    right = sorted[1].g;
  const yaw = lineYaw(left.pos, right.pos, HAND.minYawLen);
  if (yaw == null) return null;
  const mid = [0, 1, 2].map((k) => ((Number(left.pos[k]) || 0) + (Number(right.pos[k]) || 0)) / 2);
  return { q: yawQuat(yaw), t: mid };
}

export function frameBegin(T0, grips) {
  const list = Array.isArray(grips) ? grips : [];
  return { T0: cloneT(T0 || IDENTITY), G0: gripFrame(list), n: list.length };
}

export function frameMove(st, grips) {
  if (!st || !st.T0) return st && st.T0 ? cloneT(st.T0) : cloneT(IDENTITY);
  const list = Array.isArray(grips) ? grips : [];
  if (list.length !== st.n || !st.G0) return cloneT(st.T0);
  const G = gripFrame(list);
  if (!G) return cloneT(st.T0);
  return compose(compose(G, invert(st.G0)), st.T0);
}

// the distance from a point to an object's FULL extent: its local box (min/max in the object frame), the point taken into that
// frame through the object's rotation. 0 inside the box. A grab at 0.2 m, 1.0 m or 1.9 m of a 2 m beam is as near as at its base.
export function boxDist(point, pos, rot, box) {
  const p = vec3(point),
    o = vec3(pos);
  const q = Array.isArray(rot) && rot.length >= 4 ? rot.slice(0, 4).map(Number) : [0, 0, 0, 1];
  const inv = [-q[0], -q[1], -q[2], q[3]];
  const v = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  const u = [inv[0], inv[1], inv[2]],
    w = inv[3];
  const cr = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const t = cr(u, v).map((x) => 2 * x);
  const c = cr(u, t);
  const l = [v[0] + w * t[0] + c[0], v[1] + w * t[1] + c[1], v[2] + w * t[2] + c[2]];
  if (!box || !Array.isArray(box.min) || !Array.isArray(box.max))
    return Math.hypot(l[0], l[1], l[2]);
  const d = [0, 1, 2].map((i) => Math.max(box.min[i] - l[i], 0, l[i] - box.max[i]));
  return Math.hypot(d[0], d[1], d[2]);
}

export function objBegin(objPose, grip, ray, dist) {
  const pose = objPose || {};
  const p0 = vec3(pose.pos);
  const rot0 =
    Array.isArray(pose.rot) && pose.rot.length >= 4
      ? pose.rot.slice(0, 4).map(Number)
      : [0, 0, 0, 1];
  const radius = fin(Number(pose.r)) ? Number(pose.r) : 0.1;
  if (grip && Array.isArray(grip.pos) && grip.pos.length >= 3) {
    const gp = vec3(grip.pos);
    const d = pose.box
      ? boxDist(gp, p0, rot0, pose.box)
      : Math.hypot(gp[0] - p0[0], gp[1] - p0[1], gp[2] - p0[2]);
    if (d <= HAND.nearM + (pose.box ? 0 : radius) + 1e-12) {
      return {
        mode: 'near',
        pos0: p0.slice(),
        rot0: rot0.slice(),
        yaw0: yawOfQuat(rot0),
        grip0: rigidYaw(gp, grip.q || grip.rot),
      };
    }
  }
  const r = ray || {};
  const o = vec3(r.origin);
  const dir = vec3(r.dir);
  const d = fin(Number(dist)) ? Number(dist) : 0;
  const hit = [0, 1, 2].map((k) => o[k] + dir[k] * d);
  const offset = [0, 1, 2].map((k) => p0[k] - hit[k]);
  return {
    mode: 'far',
    pos0: p0.slice(),
    rot0: rot0.slice(),
    yaw0: yawOfQuat(rot0),
    dist: d,
    offset,
  };
}

export function objMove(st, grip, ray) {
  if (!st) return null;
  if (st.mode === 'near') {
    if (!grip || !Array.isArray(grip.pos) || grip.pos.length < 3) {
      return { pos: st.pos0.slice(), rot: st.rot0.slice() };
    }
    const g = rigidYaw(grip.pos, grip.q || grip.rot);
    const D = compose(g, invert(st.grip0));
    const pos = apply(D, st.pos0);
    const rot = yawQuat(st.yaw0 + yawOfQuat(D.q));
    return { pos, rot };
  }
  if (!ray || !Array.isArray(ray.origin) || !Array.isArray(ray.dir)) {
    return { pos: st.pos0.slice(), rot: st.rot0.slice() };
  }
  const o = vec3(ray.origin),
    dir = vec3(ray.dir);
  const pos = [0, 1, 2].map((k) => o[k] + dir[k] * st.dist + st.offset[k]);
  return { pos, rot: st.rot0.slice() };
}

export function delta(T0, T1) {
  if (!T0 || !T1) return { cm: 0, deg: 0 };
  const a = vec3(T0.t),
    b = vec3(T1.t);
  const cm = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 100;
  const dy = normYaw(yawOfQuat(T1.q) - yawOfQuat(T0.q));
  const deg = (Math.abs(dy) * 180) / Math.PI;
  return { cm, deg };
}
