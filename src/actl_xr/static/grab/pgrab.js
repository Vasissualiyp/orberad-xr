import { D, STICK } from '../kernel/dims.js';
import { rotBetween } from '../math/geom.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const len = (a) => Math.hypot(a[0], a[1], a[2]);

const r5 = (v) => Math.round(v * 1e5) / 1e5;

function qrot(q, v) {
  const x = q[0],
    y = q[1],
    z = q[2],
    w = q[3];
  const tx = 2 * (y * v[2] - z * v[1]),
    ty = 2 * (z * v[0] - x * v[2]),
    tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
}

const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];

function qmul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

const yawOfDir = (d) => Math.atan2(-d[0], -d[2]); // 0 = looking down -Z, like math/geom.js yawOf

const qYaw = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];

export const PROT = { fullRot: 1 }; // Tuning panel.fullRot: 1 = the panel follows the controller's roll and pitch too, 0 = yaw only

const qYawOf = (q) => {
  const n = Math.hypot(q[1], q[3]);
  return n < 1e-6 ? null : 2 * Math.atan2(q[1], q[3]);
}; // the twist about the vertical

const qnorm = (q) => {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return q.map((x) => x / l);
};

// a quaternion turned about the vertical by `a` first (world -> local space: the home yaw)
export const yawed = (q, a) => qmul(qYaw(a), q);

const okRay = (r) => r && Array.isArray(r.origin) && Array.isArray(r.dir) && len(r.dir) > 1e-9;

// pose {pos, rot, width}; ray {origin, dir}; hit: the point grabbed (the ray's hit on the panel, or the hand on it for a near grab)
export function begin(pose, ray, hit) {
  if (!pose || !Array.isArray(pose.pos) || !okRay(ray) || !Array.isArray(hit)) return null;
  const rot = Array.isArray(pose.rot) ? pose.rot.slice(0, 4) : [0, 0, 0, 1],
    w = Number(pose.width) > 0 ? Number(pose.width) : 0.9;
  const loc = qrot(qinv(rot), sub(hit, pose.pos));
  const full = !!PROT.fullRot && Array.isArray(ray.rot) && ray.rot.length >= 4;
  return {
    ...(full
      ? {
          full: true,
          off: qnorm(qmul(qinv(qnorm(ray.rot)), rot)),
          prev: rot.slice(),
          locks: { y: false, t: false },
        }
      : {}),
    L: [loc[0] / w, loc[1] / w, loc[2] / w], // panel units (z: off the plane, kept as is)
    rot0: rot,
    w0: w,
    width: w,
    dir0: ray.dir.slice(0, 3),
    off0: sub(hit, ray.origin),
    push: 0,
    yaw0: yawOfDir(ray.dir),
  };
}

// the grab point now (world) for a ray
export function grabPoint(st, ray) {
  const o = rotBetween(st.dir0, ray.dir, st.off0),
    l = len(ray.dir);
  return [0, 1, 2].map((i) => ray.origin[i] + o[i] + (ray.dir[i] / l) * st.push);
}

// the yaw-only turn; a lock of the yaw holds the panel's orientation, re-based on a change of the lock
function yawRot(st, ray, lk) {
  const was = st.locks || { y: false, t: false };
  if (lk.y !== was.y || lk.t !== was.t) {
    if (st.prev) st.rot0 = st.prev;
    st.yaw0 = yawOfDir(ray.dir);
    st.locks = lk;
  }
  const rot = lk.y ? st.rot0 : qmul(qYaw(yawOfDir(ray.dir) - st.yaw0), st.rot0);
  st.prev = rot;
  return rot;
}

// the full turn: the controller's rotation since the grab applied to the panel, with the locks of the yaw and of the tilt
function fullRot(st, ray, lk) {
  const qc = qnorm(ray.rot),
    prev = st.prev || st.rot0,
    was = st.locks || { y: false, t: false };
  if (lk.y !== was.y || lk.t !== was.t) {
    // re-base on the last pose: nothing jumps when a lock is taken or let go
    st.yawFix = qYawOf(prev) ?? 0;
    st.rotFix = prev.slice();
    st.yawRef = yawOfDir(ray.dir);
    st.off = qnorm(qmul(qinv(qc), prev));
    st.locks = lk;
  }
  let R = qmul(qc, st.off);
  if (lk.y && lk.t) R = st.rotFix;
  else if (lk.y || lk.t) {
    const tw = qYawOf(R) ?? st.lastTw ?? 0;
    st.lastTw = tw;
    R = lk.y
      ? qmul(qYaw(st.yawFix), qmul(qYaw(-tw), R))
      : qmul(qYaw(yawOfDir(ray.dir) - st.yawRef), st.rotFix); // upright: the ray's yaw as in the old grab
  }
  R = qnorm(R);
  if (R[0] * prev[0] + R[1] * prev[1] + R[2] * prev[2] + R[3] * prev[3] < 0) R = R.map((x) => -x); // sign continuity
  st.prev = R;
  return R;
}

// the panel's pose now: {pos, rot, width, grab (the grab point, world)}
export function follow(st, ray, locks = null) {
  if (!st || !okRay(ray)) return null;
  const g = grabPoint(st, ray);
  const lk = { y: !!(locks && locks.y), t: !!(locks && locks.t) };
  const rot = st.full && Array.isArray(ray.rot) ? fullRot(st, ray, lk) : yawRot(st, ray, lk);
  const d = qrot(
    rot,
    st.L.map((x) => x * st.width),
  );
  return { pos: sub(g, d).map(r5), rot: rot.map(r5), width: r5(st.width), grab: g.map(r5) };
}

// the stick on a held panel: y < 0 (up) = farther / bigger. Distance only, or (trigger held) width only.
// Returns the new state and what changed.
export function stick(st, { y = 0, dt = 0, trig = false, minW = 0.3, maxW = 2.4 } = {}) {
  if (!st) return { st, moved: false };
  const yy = Number(y) || 0,
    t = Math.max(0, Number(dt) || 0);
  const live =
    Math.abs(yy) < STICK.dead
      ? 0
      : (Math.sign(yy) * (Math.abs(yy) - STICK.dead)) / (1 - STICK.dead);
  const out = { ...st };
  const dist = len(st.off0) + st.push;
  if (live && !trig) {
    // a panel held nearer than dragMin is never pushed out to it by a touch of the stick (no jump)
    const nd = Math.max(
      Math.min(D.dragMin, dist),
      Math.min(D.dragMax, dist - live * STICK.distRate * t),
    );
    out.push = st.push + (nd - dist);
  } else if (live)
    out.width = Math.max(minW, Math.min(maxW, st.width * Math.exp(-live * STICK.scaleRate * t)));
  return {
    st: out,
    moved: out.push !== st.push || out.width !== st.width,
    dist: len(st.off0) + out.push,
    scale: out.width / st.w0,
  };
}

// the panel-local grab point of a two-hand resize mapped through a pose
export function localToWorld(pose, L) {
  const w = Number(pose.width) > 0 ? Number(pose.width) : 0.9;
  const d = qrot(pose.rot || [0, 0, 0, 1], [L[0] * w, L[1] * w, (L[2] || 0) * w]);
  return [0, 1, 2].map((i) => pose.pos[i] + d[i]);
}
