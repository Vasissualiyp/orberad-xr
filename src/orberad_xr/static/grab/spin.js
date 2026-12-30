// a sphere turned by its glass, three coupled layers lagging (shell 1, agents ~0.6, inner ~0.3). Pure, in place; tests/js/spin.test.mjs.
export const SPIN = {
  I: [1, 0.5, 0.25],
  c: [1.5, 0.6],
  d: [1.2, 0.7, 0.6],
  wMax: 8,
  maxH: 1 / 120,
  maxSteps: 12,
  rest: 2e-3,
};

// Ambient layered differential rotation and breathing, scaled in the scene (Tuning Sphere life)
// no autonomous turn. The layers' amplitude A (0..1) is excited only by the user: ambKick takes the angular speed the user
// gives a sphere (a turn, a carry = speed / radius, an agent dragged in it = dragW) to the saturating level 1 - exp(-w / kickW), and
// ambDecay lets it fall with the time constant decayS; below `floor` it is exactly 0 (nothing moves, inside or out).
export const AMB = {
  on: 1,
  rate: 0.06,
  inner: 1.7,
  breath: 0.02,
  breathS: 7,
  bobK: 1,
  easeS: 1.2,
  decayS: 4,
  kickW: 1.5,
  dragW: 1,
  floor: 0.02,
};

export function ambKick(A, w, P = AMB) {
  const a = Math.max(0, Math.min(1, Number(A) || 0)),
    ww = Math.max(0, Number(w) || 0);
  if (!ww || (P.on != null && !P.on)) return a;
  return Math.max(a, 1 - Math.exp(-ww / Math.max(1e-3, Number(P.kickW) || 1.5)));
}

export function ambDecay(A, dt, P = AMB) {
  const a =
    Math.max(0, Math.min(1, Number(A) || 0)) *
    Math.exp(-Math.max(0, Number(dt) || 0) / Math.max(1e-3, Number(P.decayS) || 4));
  return a < (Number(P.floor) || 0) ? 0 : a;
}

// the drawn weight W follows A down at once and up over easeS (the old resume after a grab); 0 while held
export const ambFollow = (W, A, dt, held, P = AMB) =>
  held
    ? 0
    : Math.min(
        Math.max(0, Number(A) || 0),
        (Number(W) || 0) + Math.max(0, Number(dt) || 0) / Math.max(1e-4, Number(P.easeS) || 1.2),
      );

// the angular speed of a quaternion step dq over dt (rad/s)
export const dqSpeed = (dq, dt) =>
  Array.isArray(dq) && dt > 0 ? (2 * Math.acos(Math.min(1, Math.abs(Number(dq[3]) || 0)))) / dt : 0;

const TAU = Math.PI * 2;

export function create() {
  return {
    q: [
      [0, 0, 0, 1],
      [0, 0, 0, 1],
      [0, 0, 0, 1],
    ],
    w: [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    held: false,
    hw: [0, 0, 0],
    sleep: true,
  };
}

function integrate(q, w, h) {
  const wx = w[0],
    wy = w[1],
    wz = w[2];
  const a = Math.hypot(wx, wy, wz) * h;
  if (a < 1e-12) return;
  const s = Math.sin(a / 2) / (a / h),
    c = Math.cos(a / 2);
  const dx = wx * s,
    dy = wy * s,
    dz = wz * s,
    dw = c;
  const x = q[0],
    y = q[1],
    z = q[2],
    qw = q[3];
  q[0] = dw * x + dx * qw + dy * z - dz * y;
  q[1] = dw * y - dx * z + dy * qw + dz * x;
  q[2] = dw * z + dx * y - dy * x + dz * qw;
  q[3] = dw * qw - dx * x - dy * y - dz * z;
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  q[0] /= n;
  q[1] /= n;
  q[2] /= n;
  q[3] /= n;
}

export function arcQuat(a, b) {
  const la = Math.hypot(a[0], a[1], a[2]) || 1,
    lb = Math.hypot(b[0], b[1], b[2]) || 1;
  const ax = a[0] / la,
    ay = a[1] / la,
    az = a[2] / la,
    bx = b[0] / lb,
    by = b[1] / lb,
    bz = b[2] / lb;
  const d = ax * bx + ay * by + az * bz;
  if (d > 1 - 1e-12) return [0, 0, 0, 1];
  if (d < -1 + 1e-9) {
    let px = -ay,
      py = ax,
      pz = 0;
    if (Math.hypot(px, py) < 1e-6) {
      px = 0;
      py = -az;
      pz = ay;
    }
    const n = Math.hypot(px, py, pz);
    return [px / n, py / n, pz / n, 0];
  }
  const cx = ay * bz - az * by,
    cy = az * bx - ax * bz,
    cz = ax * by - ay * bx;
  const w = 1 + d,
    n = Math.hypot(cx, cy, cz, w);
  return [cx / n, cy / n, cz / n, w / n];
}

export function omegaOf(dq, dt) {
  const w = Math.max(-1, Math.min(1, dq[3]));
  let ang = 2 * Math.acos(Math.abs(w));
  const s = Math.sqrt(Math.max(0, 1 - w * w));
  if (s < 1e-9 || !(dt > 0)) return [0, 0, 0];
  const sign = w < 0 ? -1 : 1;
  ang /= dt;
  return [(dq[0] / s) * ang * sign, (dq[1] / s) * ang * sign, (dq[2] / s) * ang * sign];
}

export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

const mag = (w) => Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2]);

function capW(w, m) {
  const s = Math.hypot(w[0], w[1], w[2]);
  if (s > m) {
    const f = m / s;
    w[0] *= f;
    w[1] *= f;
    w[2] *= f;
  }
}

export function step(st, dt, input = {}) {
  const t = Math.max(0, Number(dt) || 0);
  const inp = input || {};
  const P = SPIN;
  if (inp.dq) {
    const q0 = st.q[0],
      dq = inp.dq;
    const x = q0[0],
      y = q0[1],
      z = q0[2],
      w = q0[3];
    q0[0] = dq[3] * x + dq[0] * w + dq[1] * z - dq[2] * y;
    q0[1] = dq[3] * y - dq[0] * z + dq[1] * w + dq[2] * x;
    q0[2] = dq[3] * z + dq[0] * y - dq[1] * x + dq[2] * w;
    q0[3] = dq[3] * w - dq[0] * x - dq[1] * y - dq[2] * z;
    const n = Math.hypot(q0[0], q0[1], q0[2], q0[3]) || 1;
    q0[0] /= n;
    q0[1] /= n;
    q0[2] /= n;
    q0[3] /= n;
    if (inp.rigid) {
      // the two-hand gesture turns the whole sphere as one body: every layer takes the same turn, no layer keeps or
      // gains an angular velocity (the insides never spin relative to the glass, and nothing is left spinning at the release)
      for (let l = 1; l < 3; l++) {
        const q = st.q[l],
          a = q[0],
          b = q[1],
          c = q[2],
          d = q[3];
        q[0] = dq[3] * a + dq[0] * d + dq[1] * c - dq[2] * b;
        q[1] = dq[3] * b - dq[0] * c + dq[1] * d + dq[2] * a;
        q[2] = dq[3] * c + dq[0] * b - dq[1] * a + dq[2] * d;
        q[3] = dq[3] * d - dq[0] * a - dq[1] * b - dq[2] * c;
        const m = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
        q[0] /= m;
        q[1] /= m;
        q[2] /= m;
        q[3] /= m;
      }
      for (let l = 0; l < 3; l++) st.w[l][0] = st.w[l][1] = st.w[l][2] = 0;
      st.hw[0] = st.hw[1] = st.hw[2] = 0;
    } else if (t > 0) {
      const om = omegaOf(dq, t);
      for (let k = 0; k < 3; k++) st.hw[k] = st.hw[k] * 0.5 + om[k] * 0.5;
      capW(st.hw, P.wMax);
    }
    st.held = true;
    st.sleep = false;
  }
  if (inp.release && st.held) {
    st.held = false;
    st.w[0][0] = st.hw[0];
    st.w[0][1] = st.hw[1];
    st.w[0][2] = st.hw[2];
    st.hw[0] = st.hw[1] = st.hw[2] = 0;
  }
  if (inp.reduced) {
    for (let l = 1; l < 3; l++) for (let k = 0; k < 4; k++) st.q[l][k] = st.q[0][k];
    for (let l = 0; l < 3; l++) st.w[l][0] = st.w[l][1] = st.w[l][2] = 0;
    st.sleep = !st.held;
    st.still = st.sleep;
    return st;
  }
  if (!t) return st;
  const amb = inp.ambient;
  const ax =
    amb &&
    Array.isArray(amb.axis) &&
    amb.axis.length >= 3 &&
    [amb.axis[0], amb.axis[1], amb.axis[2]].every(Number.isFinite)
      ? amb.axis
      : null;
  const aw1 = amb ? Number(amb.w1) || 0 : 0;
  const aw2 = amb ? Number(amb.w2) || 0 : 0;
  const ambActive = aw1 !== 0 || aw2 !== 0;
  const ambOn = !!(ax && ambActive);
  if (!st.sleep) {
    const n = Math.min(P.maxSteps, Math.max(1, Math.ceil(t / P.maxH - 1e-9)));
    const h = Math.min(t, P.maxSteps * P.maxH) / n;
    const w0 = st.w[0],
      w1 = st.w[1],
      w2 = st.w[2];
    for (let s = 0; s < n; s++) {
      if (st.held) {
        w0[0] = st.hw[0];
        w0[1] = st.hw[1];
        w0[2] = st.hw[2];
      }
      for (let k = 0; k < 3; k++) {
        const t01 = P.c[0] * (w0[k] - w1[k]),
          t12 = P.c[1] * (w1[k] - w2[k]);
        if (!st.held) w0[k] -= (t01 / P.I[0]) * h;
        w1[k] += ((t01 - t12) / P.I[1]) * h;
        w2[k] += (t12 / P.I[2]) * h;
        if (!st.held) w0[k] *= Math.exp((-P.d[0] / P.I[0]) * h);
        w1[k] *= Math.exp((-P.d[1] / P.I[1]) * h);
        w2[k] *= Math.exp((-P.d[2] / P.I[2]) * h);
      }
      capW(w0, P.wMax);
      capW(w1, P.wMax);
      capW(w2, P.wMax);
      if (!st.held) integrate(st.q[0], w0, h);
      integrate(st.q[1], w1, h);
      integrate(st.q[2], w2, h);
    }
    if (!st.held && mag(w0) < P.rest && mag(w1) < P.rest && mag(w2) < P.rest) {
      for (let l = 0; l < 3; l++) st.w[l][0] = st.w[l][1] = st.w[l][2] = 0;
      st.sleep = true;
    }
  }
  if (ambOn) {
    // Ambient differential rotation is kinematic: layers 1 and 2 turn about the ambient axis, layer 0 untouched
    integrate(st.q[1], [ax[0] * aw1, ax[1] * aw1, ax[2] * aw1], t);
    integrate(st.q[2], [ax[0] * aw2, ax[1] * aw2, ax[2] * aw2], t);
  }
  st.still = st.sleep; // the physics alone is at rest (the hook's `spinning` ignores the kinematic ambient turn)
  if (ambActive) st.sleep = false;
  return st;
}

// Ambient angular rates of layers 1 and 2 for a group phase and weight W (direction from the phase)
export function ambientRates(phase, W, P = AMB) {
  if (P.on != null && !P.on) return { w1: 0, w2: 0 };
  const dir = (Number(phase) || 0) < 0.5 ? 1 : -1;
  const w = Number(W) || 0;
  return { w1: P.rate * dir * w, w2: P.rate * P.inner * dir * w };
}

// Integrate the breathing phase by dt at weight W
export function breathStep(phi, dt, W, P = AMB) {
  if (P.on != null && !P.on) return phi;
  const t = Math.max(0, Number(dt) || 0);
  return (Number(phi) || 0) + ((TAU * t) / P.breathS) * (Number(W) || 0);
}

// Breathing scale of one layer (0: none)
export const breathOf = (phi, layer, W, P = AMB) =>
  (P.on != null && !P.on) || !layer
    ? 0
    : P.breath * (Number(W) || 0) * Math.sin(phi + (layer === 2 ? Math.PI / 2 : 0));

export function energy(st) {
  let e = 0;
  for (let l = 0; l < 3; l++)
    e += 0.5 * SPIN.I[l] * (st.w[l][0] ** 2 + st.w[l][1] ** 2 + st.w[l][2] ** 2);
  return e;
}

export function rotate(q, v, out = [0, 0, 0]) {
  const x = q[0],
    y = q[1],
    z = q[2],
    w = q[3];
  const vx = v[0],
    vy = v[1],
    vz = v[2];
  const tx = 2 * (y * vz - z * vy),
    ty = 2 * (z * vx - x * vz),
    tz = 2 * (x * vy - y * vx);
  out[0] = vx + w * tx + (y * tz - z * ty);
  out[1] = vy + w * ty + (z * tx - x * tz);
  out[2] = vz + w * tz + (x * ty - y * tx);
  return out;
}

// A moved sphere's insides trail behind its glass (the Sun-style lag of the turn, now for position): the agents
// (layer 1) and the inner cloud (layer 2) are each a damped spring to the shell's centre in the shell's frame, so when the glass is
// carried they lag a few centimetres and catch up, slightly underdamped. The offset is capped at `max` x the drawn radius. Pure, in
// place; tests/js/spin.test.mjs.
export const TRAIL = {
  k: [0, 120, 50],
  zeta: 0.7,
  max: 0.2,
  rest: 1e-4,
  maxH: 1 / 120,
  maxSteps: 12,
};

export function trailCreate() {
  return {
    c: null,
    o: [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    w: [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    sleep: true,
  };
}

export function trailStep(tr, centre, dt, { radius = 0.3, reduced = false } = {}) {
  const P = TRAIL;
  const c = centre;
  if (!tr.c) {
    tr.c = [c[0], c[1], c[2]];
    return false;
  }
  const dx = c[0] - tr.c[0],
    dy = c[1] - tr.c[1],
    dz = c[2] - tr.c[2];
  tr.c[0] = c[0];
  tr.c[1] = c[1];
  tr.c[2] = c[2];
  const movedC = Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 1e-7;
  if (reduced) {
    const any = tr.o.some((o) => o[0] || o[1] || o[2]);
    for (let l = 0; l < 3; l++) {
      tr.o[l][0] = tr.o[l][1] = tr.o[l][2] = 0;
      tr.w[l][0] = tr.w[l][1] = tr.w[l][2] = 0;
    }
    tr.sleep = true;
    return any;
  }
  if (!movedC && tr.sleep) return false;
  const t = Math.max(0, Math.min(P.maxSteps * P.maxH, Number(dt) || 0));
  const n = Math.max(1, Math.ceil(t / P.maxH - 1e-9));
  const h = t / n;
  const cap = Math.max(0.005, P.max * (Number(radius) || 0.3));
  let awake = false;
  for (let l = 1; l < 3; l++) {
    const o = tr.o[l],
      w = tr.w[l],
      k = P.k[l],
      cd = 2 * P.zeta * Math.sqrt(k);
    // the layer stays where it was in space while the shell jumps: its offset takes the whole step at once
    o[0] -= dx;
    o[1] -= dy;
    o[2] -= dz;
    for (let s = 0; s < n && h > 0; s++) {
      for (let j = 0; j < 3; j++) {
        w[j] += (-k * o[j] - cd * w[j]) * h;
        o[j] += w[j] * h;
      }
    }
    const m = Math.hypot(o[0], o[1], o[2]);
    if (m > cap) {
      const f = cap / m;
      o[0] *= f;
      o[1] *= f;
      o[2] *= f;
    }
    if (m > P.rest || Math.hypot(w[0], w[1], w[2]) > P.rest * 10) awake = true;
    else {
      o[0] = o[1] = o[2] = 0;
      w[0] = w[1] = w[2] = 0;
    }
  }
  tr.sleep = !awake && !movedC;
  return true;
}
