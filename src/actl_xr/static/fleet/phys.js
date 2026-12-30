// zero gravity with viscous drag, soft collisions, springs to home / workspace slots. Pure, fixed substeps; tests/js/phys.test.mjs.
export const PHYS = {
  drag: 2.5,
  home: 0.6,
  pulled: 9,
  restitution: 0.2,
  maxH: 1 / 120,
  maxSteps: 12,
  vMax: 4,
  throwMax: 2.5,
  rest: 1e-3,
  freeMax: 4, // m/s: a free (thrown) body may leave the hand at up to this speed
  settle: 0.03, // m/s: a free body slower than this has landed (its place is saved)
  flightMax: 15, // m/s: a ballistic pull may leave faster than vMax
  // A THROW flies a parabola under throwG x throwGScale; it starts braking only once it is well inside the far
  // region (farR + throwBrakeIn from the eye) or at the floor, with a soft brake (throwTau) during which the gravity fades with the same
  // time constant (it keeps curving down like a ball in air, then rests). (The user's space is zero-g): a release is a
  // throw only when it is at least `throwSpeed` fast, starts nearer than the far region AND moves AWAY from the user (its outward
  // component >= throwOut of its speed); slower, sideways or toward the user = the zero-g coast with viscous drag. A ray
  // (trigger) drag never throws.
  throwSpeed: 2.5, // m/s: a deliberate throw (a baseball / football release); the FLICK2 nudges and accidental flicks stay under it
  throwOut: 0.3, // the outward (away from the eye) share of the release velocity a throw needs
  throwG: 9.81, // m/s^2 ...
  throwGScale: 0.4, // ... times this for throws (a full g dropped them after a metre)
  throwTau: 0.5, // s: the throw's soft brake (velocity and gravity decay with this time constant; 0.25 before)
  throwBrakeIn: 0.3, // m: how far inside the far region the brake starts (not on approach; 1.0 past the shell's inner edge before)
  regionPad: 0.5, // m: the far region is the ball round the far spheres (their mean, their spread + this)
  throwMaxT: 6, // s: a throw that never meets the far region nor the floor is braked after this long
  floorGap: 0.1, // m: a falling body's bottom stays this far above the floor
  forceAmp: 1, // every grip release (throw, nudge, let-go velocity) is multiplied by this
  // the visible passage is slowed without shortening it. A released body (a throw or a zero-g coast) flies the path its
  // release velocity gives, `flightScale` times slower (velocity / k, gravity / k^2, drag / k: the same parabola or the same coast
  // length, k times the time), and never faster than `pathMax` along its path (before, a toward-the-user flick coasted at 4 m/s)
  flightScale: 1.6,
  pathMax: 3, // m/s
  throwForce: 1.25, // the throw's launch velocity (and its pathMax cap) x this, after the throw/coast decision
  // small flicks move a little (the response curve of responseSpeed) and a release that is not a throw travels at most
  // travelNear (in the user's space) / travelFar (elsewhere) metres
  curveK: 2,
  travelNear: 0.6,
  travelFar: 1.2,
};

export function body(id, pos, { r = 0.2, m = null, layer = 0, target = null } = {}) {
  const p = Array.isArray(pos) ? pos.slice(0, 3) : [0, 0, 0];
  return {
    id,
    layer,
    r: Number(r) || 0.2,
    m: m == null ? Math.max(0.05, (Number(r) || 0.2) ** 3 * 8) : Number(m),
    p,
    v: [0, 0, 0],
    t: (Array.isArray(target) ? target : p).slice(0, 3),
    k: PHYS.home,
    held: false,
    sleep: false,
    free: false,
    settled: false,
    flight: null,
    drag: null,
  };
}

export function setTarget(b, t, k = PHYS.home) {
  if (!b || !Array.isArray(t)) return;
  if (b.t[0] !== t[0] || b.t[1] !== t[1] || b.t[2] !== t[2] || b.k !== k) b.sleep = false;
  b.t[0] = t[0];
  b.t[1] = t[1];
  b.t[2] = t[2];
  b.k = k;
}

export function kick(b, v, max = PHYS.throwMax) {
  if (!b || !Array.isArray(v)) return;
  const s = Math.hypot(v[0], v[1], v[2]);
  const f = s > max ? max / s : 1;
  b.v[0] = v[0] * f;
  b.v[1] = v[1] * f;
  b.v[2] = v[2] * f;
  b.sleep = false;
}

// A body let go or thrown is FREE: no spring pulls it anywhere (zero gravity, viscous drag only), so a throw away
// stays away. When it slows under `settle` it is `settled` (once): the caller saves where it is, then anchors it there.
export function release(b, v, max = PHYS.freeMax) {
  if (!b) return;
  b.free = true;
  b.settled = false;
  b.held = false;
  b.k = 0;
  b.drag = null;
  b.t[0] = b.p[0];
  b.t[1] = b.p[1];
  b.t[2] = b.p[2];
  kick(b, Array.isArray(v) ? v : [0, 0, 0], max);
}

// Alyx mode: a pull flies on a ballistic arc: real gravity `g` (m/s^2, down) for this body only, no drag, no spring,
// no collisions, from `p` with `v`. After `brakeAt` s (or once it falls to `stopY` on the way down) a very hard but finite damping
// (velocity time constant `tau`) stops it; under `settle` the flight ends: the body is free and settled (its place is saved) and
// floats in zero gravity again. The arc is integrated exactly (constant acceleration) and the brake switches inside a substep, so
// the landing does not depend on the frame rate.
export function launch(
  b,
  p,
  v,
  {
    g = 9.81,
    brakeAt = 1,
    tau = 0.1,
    stopY = -Infinity,
    floorY = -Infinity,
    eye = null,
    farR = Infinity,
    farOut = Infinity,
    gFade = false,
    vCap = Infinity,
    region = null,
    inset = 0,
  } = {},
) {
  if (!b || !Array.isArray(v)) return;
  if (Array.isArray(p)) {
    b.p[0] = p[0];
    b.p[1] = p[1];
    b.p[2] = p[2];
  }
  b.v[0] = v[0];
  b.v[1] = v[1];
  b.v[2] = v[2];
  b.held = false;
  b.sleep = false;
  b.free = false;
  b.settled = false;
  b.drag = null;
  b.flight = {
    g,
    left: Math.max(0, brakeAt),
    tau: Math.max(0.01, tau),
    stopY,
    floorY,
    eye: Array.isArray(eye) ? eye.slice(0, 3) : null,
    farR,
    farOut,
    braking: false,
    t: 0,
    bt: 0,
    why: null,
    gFade: !!gFade,
    vCap: vCap > 0 ? vCap : Infinity,
    region: region && Array.isArray(region.eye) ? region : null,
    inset: Math.max(0, Number(inset) || 0),
  };
}

// the FAR REGION, where the spheres sit. Its distance from the person is the far shell's (rMin .. rMax as before); its
// centre is the mean of the spheres OUTSIDE the user space (`groups`: [{pos, r}], the caller leaves out the user-space ones and the
// thrown one), its radius their spread + regionPad. No far sphere: the old shell about the eye (`fallback`). `out`: the outer cap
// (nothing flies past it).
export function farRegion(eye, groups = [], { rMin = 2, rMax = 3, outPad = 0.4, P = PHYS } = {}) {
  const e = Array.isArray(eye) ? eye.slice(0, 3) : [0, 1.6, 0];
  const list = (Array.isArray(groups) ? groups : []).filter(
    (g) => g && Array.isArray(g.pos) && g.pos.every(Number.isFinite),
  );
  if (!list.length)
    return { eye: e, c: e.slice(), R: Infinity, rIn: rMin, out: rMax + outPad, fallback: true };
  const c = [0, 1, 2].map((i) => list.reduce((a, g) => a + g.pos[i], 0) / list.length);
  const R =
    Math.max(...list.map((g) => dist3(g.pos, c) + Math.max(0, Number(g.r) || 0))) +
    (Number(P.regionPad) || 0);
  return {
    eye: e,
    c,
    R,
    rIn: rMin,
    out: Math.max(rMax + outPad, dist3(c, e) + R),
    fallback: false,
  };
}

// how deep inside the far region a point is (< 0: outside): at least rIn from the eye AND within R of the centre
export function regionDepth(reg, p) {
  const a = dist3(p, reg.eye) - reg.rIn;
  return reg.R === Infinity ? a : Math.min(a, reg.R - dist3(p, reg.c));
}

const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// how far from p along the unit direction u the ball (c, r) is left (0 when p is already outside it)
function exitAlong(p, u, c, r) {
  const w = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
  const bq = w[0] * u[0] + w[1] * u[1] + w[2] * u[2],
    cq = w[0] * w[0] + w[1] * w[1] + w[2] * w[2] - r * r;
  if (cq >= 0) return 0;
  return -bq + Math.sqrt(bq * bq - cq);
}

// The release rule, pure: 'throw' (a parabola) or 'coast' (zero-g with drag) for a body at `pos`
// released with `v` (already amplified). `ray`: a trigger drag (always a coast). `near`: the body is in the user's space
// (math/geom.js userSpace): a carry there coasts UNLESS it is a real throw (at least throwSpeed and outward; it once
// coasted every release there, and a sphere in the hand is always there, so no hand throw ever flew). `region`: the far region
// (farRegion; else the shell farR about the eye): a release already inside it coasts.
export function releaseKind(
  pos,
  v,
  { eye = [0, 1.6, 0], farR = 2, ray = false, near = false, region = null, P = PHYS } = {},
) {
  const s = Math.hypot(v[0], v[1], v[2]);
  if (ray) return { kind: 'coast', why: 'ray', speed: s, out: 0 };
  const r = [pos[0] - eye[0], pos[1] - eye[1], pos[2] - eye[2]],
    d = Math.hypot(r[0], r[1], r[2]);
  const out = s > 1e-9 && d > 1e-6 ? (v[0] * r[0] + v[1] * r[1] + v[2] * r[2]) / (s * d) : 0;
  if (s < P.throwSpeed) return { kind: 'coast', why: near ? 'near' : 'slow', speed: s, out };
  if (region ? regionDepth(region, pos) >= 0 : d >= farR)
    return { kind: 'coast', why: 'far', speed: s, out };
  if (out < P.throwOut)
    return { kind: 'coast', why: out < 0 ? 'toward' : 'sideways', speed: s, out };
  return { kind: 'throw', why: 'away', speed: s, out };
}

// What a release does with velocity v: a throw flies a parabola under the scaled g and brakes well inside the far
// region or at the floor; anything else is the free zero-g coast (release). `amp`: the force amplifier (grip releases; 1 for a ray).
// Returns 'throw' or 'coast'.
// `curve: false`: a release that is already a measured travel (the Alyx hand-shift nudge) skips the response curve
// `region`: the far region (farRegion); the throw brakes once it is `throwBrakeIn` inside it, never earlier
export function fling(
  b,
  v,
  {
    eye = [0, 1.6, 0],
    farR = 2,
    farOut = Infinity,
    floorY = PHYS.floorGap,
    P = PHYS,
    ray = false,
    near = false,
    curve = true,
    region = null,
  } = {},
) {
  if (!b) return null;
  const k = ray || near ? 1 : Number(P.forceAmp) > 0 ? Number(P.forceAmp) : 1;
  const vv = (Array.isArray(v) ? v : [0, 0, 0]).map((x) => (Number(x) || 0) * k);
  const s = Math.hypot(vv[0], vv[1], vv[2]);
  const ts = Number(P.flightScale) > 0 ? Number(P.flightScale) : 1;
  const reg = region && Array.isArray(region.eye) ? region : null;
  if (
    releaseKind(b.p, vv, { eye: reg ? reg.eye : eye, farR, ray, near, region: reg, P }).kind ===
    'coast'
  ) {
    // a small flick moves a little: the response curve, then the travel cap (near / far), then the same coast length
    // (v / drag) in ts times the time
    const out = curve ? responseSpeed(s, P) : s,
      cap = (near ? P.travelNear : P.travelFar) * P.drag;
    const vo = s > 1e-9 ? vv.map((x) => (x / s) * Math.min(out, cap)) : [0, 0, 0];
    release(
      b,
      scaleTo(
        vo.map((x) => x / ts),
        P.pathMax,
      ),
      Infinity,
    );
    b.drag = P.drag / ts;
    return 'coast';
  }
  // the throw is a pure parabola: it leaves at most pathMax fast (slowed by ts), then nothing but the scaled gravity acts
  // on it (no drag, no speed cap: a per-step cap bent the parabola) until it is inside the far region
  const f = s > P.freeMax ? P.freeMax / s : 1;
  const tf = Number(P.throwForce) > 0 ? Number(P.throwForce) : 1;
  launch(
    b,
    null,
    scaleTo(
      vv.map((x) => (x * f * tf) / ts),
      P.pathMax * tf,
    ),
    {
      g: (P.throwG * P.throwGScale) / (ts * ts),
      brakeAt: P.throwMaxT * ts,
      tau: P.throwTau,
      floorY,
      eye: reg ? reg.eye : eye,
      farR: farR + P.throwBrakeIn,
      farOut,
      gFade: true,
      region: reg,
      inset: P.throwBrakeIn,
    },
  );
  return 'throw';
}

// The response curve: below the throw speed a release moves with vt (v / vt)^k (k = 2: 0.5 m/s is a drift, 1 m/s about
// 0.16 of the throw speed); at or above it, with its own speed (continuous at vt)
export function responseSpeed(s, P = PHYS) {
  const vt = Number(P.throwSpeed) > 0 ? Number(P.throwSpeed) : 2.5,
    k = Number(P.curveK) > 0 ? Number(P.curveK) : 1;
  const x = Math.max(0, Number(s) || 0);
  return x >= vt ? x : vt * Math.pow(x / vt, k);
}

// how far a coast released at `s` m/s travels (the response curve, the cap, the drag): for the tests and the table of values
export function coastTravel(s, { near = false, P = PHYS } = {}) {
  return Math.min(responseSpeed(s, P), (near ? P.travelNear : P.travelFar) * P.drag) / P.drag;
}

// v scaled down to at most `max` m/s
export function scaleTo(v, max) {
  const s = Math.hypot(v[0], v[1], v[2]);
  return s > max && s > 0 ? v.map((x) => (x * max) / s) : v.slice(0, 3);
}

function flightStep(b, h, P) {
  const f = b.flight;
  let rest = h;
  if (!f.braking) {
    const dt = Math.min(rest, f.left);
    b.p[0] += b.v[0] * dt;
    b.p[2] += b.v[2] * dt;
    b.p[1] += b.v[1] * dt - 0.5 * f.g * dt * dt;
    b.v[1] -= f.g * dt;
    if (f.vCap < Infinity) {
      const vs = Math.hypot(b.v[0], b.v[1], b.v[2]);
      if (vs > f.vCap) for (let i = 0; i < 3; i++) b.v[i] *= f.vCap / vs;
    }
    f.left -= dt;
    f.t += dt;
    rest -= dt;
    if (f.left <= 1e-9 || (b.v[1] < 0 && b.p[1] <= f.stopY)) f.braking = true;
    // a throw: the far region or the floor ends the parabola
    if (b.p[1] < f.floorY) {
      b.p[1] = f.floorY;
      if (b.v[1] < 0) b.v[1] = 0;
      f.braking = true;
      f.why = 'floor';
    }
    if (f.region) {
      // the brake starts `inset` inside the far region; or once the body is as far from the eye as the region's centre
      // without having entered it (a throw beside it); or when the brake's own way (speed x tau) would carry it past the region's far
      // side or the outer cap. Never earlier: no drag, no early stop.
      const R = f.region,
        d = dist3(b.p, R.eye),
        sp = Math.hypot(b.v[0], b.v[1], b.v[2]),
        dep = regionDepth(R, b.p);
      const why =
        dep >= f.inset
          ? 'far'
          : d >= R.rIn + f.inset && d >= dist3(R.c, R.eye)
            ? 'beside'
            : d + sp * f.tau >= R.out
              ? 'cap'
              : null;
      if (why) {
        f.braking = true;
        f.why = f.why || why;
        // the brake's way (speed x tau) ends inside the region and the outer cap: tau is shortened to the room left along the flight
        if (sp > 1e-6) {
          const u = b.v.map((x) => x / sp);
          const room = Math.min(
            exitAlong(b.p, u, R.eye, R.out),
            R.R === Infinity ? Infinity : exitAlong(b.p, u, R.c, R.R),
          );
          if (room < Infinity) f.tau = Math.max(0.08, Math.min(f.tau, (0.8 * room) / sp));
        }
      }
    } else if (f.eye) {
      // the brake starts well inside the far region, or earlier when the brake's own way (speed x tau) would carry it past the outer
      // radius of the far shell
      const d = Math.hypot(b.p[0] - f.eye[0], b.p[1] - f.eye[1], b.p[2] - f.eye[2]);
      if (d >= f.farR || d + Math.hypot(b.v[0], b.v[1], b.v[2]) * f.tau >= f.farOut) {
        f.braking = true;
        f.why = f.why || 'far';
      }
    }
  }
  if (f.braking && rest > 0) {
    const e = Math.exp(-rest / f.tau),
      k = f.tau * (1 - e);
    // a throw's brake keeps a fading gravity (g e^(-t/tau)): it still curves down while it slows
    if (f.gFade) {
      const gb = f.g * Math.exp(-f.bt / f.tau);
      b.v[1] -= gb * rest;
      f.bt += rest;
    }
    for (let i = 0; i < 3; i++) {
      b.p[i] += b.v[i] * k;
      b.v[i] *= e;
    }
    if (b.p[1] < f.floorY) {
      b.p[1] = f.floorY;
      b.v[1] = Math.max(0, b.v[1]);
    }
    f.t += rest;
  }
  if (f.braking && Math.hypot(b.v[0], b.v[1], b.v[2]) < P.settle) {
    b.v[0] = b.v[1] = b.v[2] = 0;
    b.flight = null;
    b.free = true;
    b.settled = true;
    b.k = 0;
    b.t[0] = b.p[0];
    b.t[1] = b.p[1];
    b.t[2] = b.p[2];
  }
}

// a free body gets a target again (its saved place arrived): from now on the spring holds it there
export function anchor(b, t, k = PHYS.home) {
  if (!b) return;
  b.free = false;
  b.settled = false;
  b.drag = null;
  setTarget(b, t, k);
}

function substep(h, bodies, P) {
  const n = bodies.length;
  const damp0 = Math.exp(-P.drag * h);
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    if (b.held || b.sleep) continue;
    if (b.flight) {
      flightStep(b, h, P);
      continue;
    }
    if (b.free) {
      b.t[0] = b.p[0];
      b.t[1] = b.p[1];
      b.t[2] = b.p[2];
    }
    const damp = b.drag > 0 ? Math.exp(-b.drag * h) : damp0; // a slowed coast has its own drag
    for (let k = 0; k < 3; k++) {
      b.v[k] = (b.v[k] - b.k * (b.p[k] - b.t[k]) * h) * damp;
    }
    const s = Math.hypot(b.v[0], b.v[1], b.v[2]);
    if (s > P.vMax) {
      const f = P.vMax / s;
      b.v[0] *= f;
      b.v[1] *= f;
      b.v[2] *= f;
    }
    for (let k = 0; k < 3; k++) b.p[k] += b.v[k] * h;
  }
  for (let i = 0; i < n; i++) {
    const a = bodies[i];
    for (let j = i + 1; j < n; j++) {
      const b = bodies[j];
      if (a.layer !== b.layer || (a.sleep && b.sleep) || a.flight || b.flight || a.ghost || b.ghost)
        continue; // ghost: a faint symbol
      const dx = b.p[0] - a.p[0],
        dy = b.p[1] - a.p[1],
        dz = b.p[2] - a.p[2];
      const need = a.r + b.r;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= need * need) continue;
      const d = Math.sqrt(d2);
      let nx = 1,
        ny = 0,
        nz = 0;
      if (d > 1e-9) {
        nx = dx / d;
        ny = dy / d;
        nz = dz / d;
      }
      const wa = a.held ? 0 : 1 / a.m,
        wb = b.held ? 0 : 1 / b.m,
        w = wa + wb;
      if (w <= 0) continue;
      const corr = (need - d) / w;
      a.p[0] -= nx * corr * wa;
      a.p[1] -= ny * corr * wa;
      a.p[2] -= nz * corr * wa;
      b.p[0] += nx * corr * wb;
      b.p[1] += ny * corr * wb;
      b.p[2] += nz * corr * wb;
      const vn = (b.v[0] - a.v[0]) * nx + (b.v[1] - a.v[1]) * ny + (b.v[2] - a.v[2]) * nz;
      if (vn < 0) {
        const j2 = (-(1 + P.restitution) * vn) / w;
        a.v[0] -= nx * j2 * wa;
        a.v[1] -= ny * j2 * wa;
        a.v[2] -= nz * j2 * wa;
        b.v[0] += nx * j2 * wb;
        b.v[1] += ny * j2 * wb;
        b.v[2] += nz * j2 * wb;
      }
      a.sleep = false;
      b.sleep = false;
    }
  }
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    if (b.held || b.sleep || b.flight) continue;
    if (b.free) {
      b.t[0] = b.p[0];
      b.t[1] = b.p[1];
      b.t[2] = b.p[2];
      // landed: it stops there (a slowed coast's low drag would otherwise creep past the place that is saved now)
      if (!b.settled && Math.hypot(b.v[0], b.v[1], b.v[2]) < P.settle) {
        b.settled = true;
        b.v[0] = b.v[1] = b.v[2] = 0;
      }
    }
    const off = Math.hypot(b.p[0] - b.t[0], b.p[1] - b.t[1], b.p[2] - b.t[2]);
    if (off < P.rest && Math.hypot(b.v[0], b.v[1], b.v[2]) < P.rest) {
      b.p[0] = b.t[0];
      b.p[1] = b.t[1];
      b.p[2] = b.t[2];
      b.v[0] = b.v[1] = b.v[2] = 0;
      b.sleep = true;
    }
  }
}

export function step(dt, bodies, params = PHYS) {
  const P = params === PHYS ? PHYS : { ...PHYS, ...params };
  const t = Math.max(0, Number(dt) || 0);
  if (!t || !Array.isArray(bodies) || !bodies.length) return false;
  let awake = false;
  for (let i = 0; i < bodies.length; i++)
    if (!bodies[i].sleep && !bodies[i].held) {
      awake = true;
      break;
    }
  if (!awake) return false;
  const nSteps = Math.min(P.maxSteps, Math.max(1, Math.ceil(t / P.maxH - 1e-9)));
  const h = Math.min(t, P.maxSteps * P.maxH) / nSteps;
  for (let s = 0; s < nSteps; s++) substep(h, bodies, P);
  return true;
}

export function energy(bodies) {
  let e = 0;
  for (const b of Array.isArray(bodies) ? bodies : []) {
    e += 0.5 * b.m * (b.v[0] ** 2 + b.v[1] ** 2 + b.v[2] ** 2);
    e +=
      0.5 * b.m * b.k * ((b.p[0] - b.t[0]) ** 2 + (b.p[1] - b.t[1]) ** 2 + (b.p[2] - b.t[2]) ** 2);
  }
  return e;
}
