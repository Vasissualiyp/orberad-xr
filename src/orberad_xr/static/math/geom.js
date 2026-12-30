import { D, ROTFILTER, USER } from '../kernel/dims.js';
import { qinv, qmul } from './near.js';

export const TAU = Math.PI * 2;

const SPACE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

export const finite = (x) => typeof x === 'number' && Number.isFinite(x);

export const r4 = (v) => {
  const n = Math.round(Number(v) * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
};

export const cloneSpace = (s) => (isObj(s) ? { ...s } : s);

export function rotateYVec(v, ang) {
  const c = Math.cos(ang),
    s = Math.sin(ang);
  const x = v[0],
    y = v[1],
    z = v[2];
  return [x * c + z * s, y, -x * s + z * c];
}

function normYaw(a) {
  let r = Number(a);
  if (!Number.isFinite(r)) r = 0;
  r = ((((r + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  if (r <= -Math.PI + 1e-12) r = Math.PI;
  return r;
}

export function place(pos, rot = [0, 0, 0, 1], space = 'local-floor') {
  const p = Array.isArray(pos)
    ? pos.map((v) => (typeof v === 'number' ? v : Number(v)))
    : [0, 0, 0];
  const r = Array.isArray(rot)
    ? rot.map((v) => (typeof v === 'number' ? v : Number(v)))
    : [0, 0, 0, 1];
  return { pos: p, rot: r, space: cloneSpace(space === undefined ? 'local-floor' : space) };
}

export function validPlace(p) {
  if (!isObj(p)) return false;
  if (!Array.isArray(p.pos) || p.pos.length !== 3) return false;
  for (const v of p.pos) if (!finite(v) || Math.abs(v) > 50) return false;
  if (p.rot !== undefined) {
    if (!Array.isArray(p.rot) || p.rot.length !== 4) return false;
    let n2 = 0;
    for (const v of p.rot) {
      if (!finite(v)) return false;
      n2 += v * v;
    }
    if (Math.sqrt(n2) < 1e-6) return false;
  }
  if (p.space !== undefined) {
    const s = p.space;
    if (typeof s === 'string') {
      if (s !== 'local-floor') return false;
    } else if (isObj(s)) {
      const ks = Object.keys(s);
      if (ks.length !== 1) return false;
      const k = ks[0];
      if (k === 'room') {
        if (typeof s[k] !== 'string' || !/^r-[0-9a-f]{8}$/.test(s[k])) return false;
      } else {
        if (k !== 'anchor' && k !== 'calib') return false;
        if (typeof s[k] !== 'string' || !SPACE_ID_RE.test(s[k])) return false;
      }
    } else return false;
  }
  return true;
}

export function yawQuat(yaw) {
  const a = Number(yaw) || 0;
  return [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
}

export function yawOf(q) {
  if (!Array.isArray(q) || q.length !== 4) return 0;
  const [x, y, z, w] = q;
  return normYaw(Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + x * x)));
}

// Facing: yaw toward the head and a slight pitch toward the eyes (half the elevation, at most 15 degrees).
export function facingYaw(pos, head) {
  const h = Array.isArray(head) ? head : [0, D.eye, 0];
  const dx = h[0] - pos[0],
    dz = h[2] - pos[2];
  return Math.abs(dx) < 1e-12 && Math.abs(dz) < 1e-12 ? 0 : Math.atan2(dx, dz);
}

export function facingPitch(pos, head) {
  const h = Array.isArray(head) ? head : [0, D.eye, 0];
  const dy = h[1] - pos[1],
    hz = Math.hypot(h[0] - pos[0], h[2] - pos[2]);
  return Math.max(-0.26, Math.min(0.26, Math.atan2(dy, Math.max(1e-6, hz)) * 0.5));
}

export function facingQuat(pos, head) {
  return ypQuat(facingYaw(pos, head), facingPitch(pos, head));
}

// yaw about +y, then a tilt that turns the panel normal (+z) up by `pitch`
export function ypQuat(yaw, pitch) {
  const y = Number(yaw) || 0,
    p = -(Number(pitch) || 0);
  // R = Ry(y) * Rx(p): a panel's normal (+z) turned up toward eyes above it
  const cy = Math.cos(y / 2),
    sy = Math.sin(y / 2),
    cp = Math.cos(p / 2),
    sp = Math.sin(p / 2);
  return [r4(cy * sp), r4(sy * cp), r4(-sy * sp), r4(cy * cp)];
}

// Exponential smoothing of an angle toward a target (rate per second), the short way round.
export function smoothAngle(cur, target, rate, dt) {
  let d = target - cur;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return cur + d * (1 - Math.exp(-Math.max(0, rate) * Math.max(0, dt)));
}

// Unit directions spread evenly on a sphere (Fibonacci / golden angle about the vertical axis).
export function fibSphere(n) {
  const count = Math.max(0, Math.floor(Number(n) || 0));
  const out = [];
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const th = i * 2.399963229728653;
    out.push([rad * Math.cos(th), y, rad * Math.sin(th)]);
  }
  return out;
}

export function userSpace(eyeDist, radius, U = USER) {
  const r = Math.max(0, Number(radius) || 0);
  return Number.isFinite(eyeDist) && (eyeDist <= U.reach || eyeDist < r || eyeDist - r <= U.surfM);
}

// May an agent be a target of its own? Only in the user space of its group (eyeDist / radius: that group's sphere now); an agent
// pulled out on its own is its own object (eyeDist / radius: its own orb). A master agent is its project's crystal: always.
export function agentTargetable({ master = false, eyeDist = Infinity, radius = 0 } = {}) {
  return !!master || userSpace(eyeDist, radius);
}

export function dist3(a, b) {
  const dx = (a[0] || 0) - (b[0] || 0);
  const dy = (a[1] || 0) - (b[1] || 0);
  const dz = (a[2] || 0) - (b[2] || 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function facing(pos, headPos) {
  const dx = headPos[0] - pos[0];
  const dz = headPos[2] - pos[2];
  if (Math.abs(dx) < 1e-12 && Math.abs(dz) < 1e-12) return [0, 0, 0, 1];
  return yawQuat(Math.atan2(dx, dz));
}

export function clampPanel(pos, headPos) {
  const dx = pos[0] - headPos[0];
  let dy = pos[1] - headPos[1];
  const dz = pos[2] - headPos[2];
  const h = Math.hypot(dx, dz);
  const r = Math.hypot(h, dy);
  const dist = Math.min(D.panelMaxDist, Math.max(D.panelMinDist, r));
  const minE = (D.pitchMinDeg * Math.PI) / 180;
  const maxE = (D.pitchMaxDeg * Math.PI) / 180;
  let elev;
  if (h < 1e-12) elev = dy >= 0 ? Math.PI / 2 : -Math.PI / 2;
  else elev = Math.atan2(dy, h);
  elev = Math.max(minE, Math.min(maxE, elev));
  const az = h < 1e-12 ? 0 : Math.atan2(dx, dz);
  const nh = dist * Math.cos(elev);
  const ny = dist * Math.sin(elev);
  const nx = nh * Math.sin(az);
  const nz = nh * Math.cos(az);
  return [r4(headPos[0] + nx), r4(headPos[1] + ny), r4(headPos[2] + nz)];
}

const yawOfHome = (home) => {
  if (typeof home === 'number') return home;
  return home && Number.isFinite(Number(home.yaw)) ? Number(home.yaw) : 0;
};

const posOfHome = (home) => {
  const p = home && typeof home === 'object' && Array.isArray(home.pos) ? home.pos : null;
  return p && p.length === 3 && p.every(finite) ? p : [0, 0, 0];
};

// world = R(yaw) * local + pos; `pos` is an in-session view origin (never saved, the server's home holds only a yaw).
export function worldToLocal(p, home) {
  const o = posOfHome(home);
  return rotateYVec([p[0] - o[0], p[1] - o[1], p[2] - o[2]], -yawOfHome(home));
}

export function localToWorld(p, home) {
  const o = posOfHome(home),
    r = rotateYVec(p, yawOfHome(home));
  return [r[0] + o[0], r[1] + o[1], r[2] + o[2]];
}

// "Recenter / Bring to me": the space's forward is where the head looks now and its origin is under the head.
export function recenterHome(headPos, headYaw) {
  const hp = Array.isArray(headPos) ? headPos : [0, D.eye, 0];
  return { yaw: normYaw(headYaw), pos: [r4(hp[0]), 0, r4(hp[2])] };
}

// v carried from the ray frame of direction a to that of direction b: a frame with no roll (forward, right = forward x up, its up), so
// a yaw of the controller turns v by exactly that yaw about the vertical and a pitch tilts it about the ray's right axis; a (nearly)
// vertical ray falls back to the shortest rotation from a to b
export function rotBetween(a, b, v) {
  const nz = (x) => {
    const l = Math.hypot(x[0], x[1], x[2]);
    return l > 1e-12 ? x.map((c) => c / l) : null;
  };
  const f0 = nz(a),
    f1 = nz(b);
  if (!f0 || !f1) return v.slice(0, 3);
  const frame = (f) => {
    const r = nz([-f[2], 0, f[0]]);
    return r
      ? [f, r, [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]]
      : null;
  };
  const A = frame(f0),
    B = frame(f1);
  if (A && B) {
    const c = A.map((e) => e[0] * v[0] + e[1] * v[1] + e[2] * v[2]);
    return [0, 1, 2].map((i) => B[0][i] * c[0] + B[1][i] * c[1] + B[2][i] * c[2]);
  }
  const c = f0[0] * f1[0] + f0[1] * f1[1] + f0[2] * f1[2];
  let ax = [
      f0[1] * f1[2] - f0[2] * f1[1],
      f0[2] * f1[0] - f0[0] * f1[2],
      f0[0] * f1[1] - f0[1] * f1[0],
    ],
    qw = 1 + c;
  if (qw < 1e-9) {
    ax = Math.abs(f0[0]) < 0.9 ? [0, -f0[2], f0[1]] : [-f0[2], 0, f0[0]];
    qw = 0;
  }
  const n = Math.hypot(ax[0], ax[1], ax[2], qw),
    x = ax[0] / n,
    y = ax[1] / n,
    z = ax[2] / n,
    q = qw / n;
  const tx = 2 * (y * v[2] - z * v[1]),
    ty = 2 * (z * v[0] - x * v[2]),
    tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + q * tx + (y * tz - z * ty),
    v[1] + q * ty + (z * tx - x * tz),
    v[2] + q * tz + (x * ty - y * tx),
  ];
}

// the panel's centre when it is scaled by k about a grab point: the centre's offset from the grab point (`off`) scales by k
export const scaleAbout = (off, k) => (Array.isArray(off) ? off.map((v) => r4(v * k)) : off);

// A dropped panel travels from where it stood to the ghost's place: eased position and a quaternion slerp, t in 0..1.
export function tweenPlace(from, to, t) {
  const k = Math.max(0, Math.min(1, Number(t) || 0));
  const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; // ease in-out
  const a = from.pos,
    b = to.pos;
  const pos = [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e];
  const qa = from.rot || [0, 0, 0, 1];
  let qb = to.rot || [0, 0, 0, 1];
  let c = qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3];
  if (c < 0) {
    qb = qb.map((x) => -x);
    c = -c;
  }
  let wa, wb;
  if (c > 0.9995) {
    wa = 1 - e;
    wb = e;
  } else {
    const th = Math.acos(c),
      s = Math.sin(th);
    wa = Math.sin((1 - e) * th) / s;
    wb = Math.sin(e * th) / s;
  }
  const q = [0, 1, 2, 3].map((i) => qa[i] * wa + qb[i] * wb);
  const l = Math.hypot(...q) || 1;
  return { ...to, pos, rot: q.map((x) => x / l) };
}

const qdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

const qnormed = (q) => {
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  return n > 1e-12 ? [q[0] / n, q[1] / n, q[2] / n, q[3] / n] : null;
};

const qok = (q) =>
  Array.isArray(q) && q.length === 4 && q.every(Number.isFinite) && qnormed(q) !== null;

export function rotBegin(qCtrl, qSphere) {
  if (!qok(qCtrl) || !qok(qSphere)) return null;
  const c = qnormed(qCtrl);
  return { rel: qmul(qinv(c), qnormed(qSphere)), f: c };
}

// -> {st, dq, target}: dq is null for bad input (the state is kept). dt in seconds.
export function rotFollow(st, qCtrl, qCur, dt = 1 / 90, P = ROTFILTER) {
  if (!st || !qok(qCtrl) || !qok(qCur)) return { st, dq: null, target: null };
  let q = qnormed(qCtrl);
  if (qdot(q, st.f) < 0) q = q.map((x) => -x);
  const hz = Number(P && P.cutoffHz);
  const a = hz > 0 && dt > 0 ? 1 - Math.exp(-2 * Math.PI * hz * dt) : 1;
  const f = qnormed(st.f.map((v, i) => v + (q[i] - v) * a)) || q;
  let target = qnormed(qmul(f, st.rel));
  let cur = qnormed(qCur);
  if (qdot(target, cur) < 0) target = target.map((x) => -x);
  let dq = qmul(target, qinv(cur));
  if (dq[3] < 0) dq = dq.map((x) => -x);
  return { st: { rel: st.rel, f }, dq: qnormed(dq), target };
}
