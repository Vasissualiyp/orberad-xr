import { FLICK2, motion } from './gravity.js';

export const ALYX = {
  // while held: the object leans by 8 % of the hand's displacement, at most 4 cm (cosmetic: it never follows the hand)
  lean: 0.08,
  leanMax: 0.04,
  // the nudge: travel = posGain x the hand's shift + turnGain x the object's distance x the turn of the pointing direction (radians),
  // so turning the controller a few degrees left pushes it left by about the arc the pointer swept; v = travel x drag (the free
  // flight of fleet/phys.js covers v / drag), at most maxTravel (the free flight's 4 m/s cap / drag 2.5)
  posGain: 4,
  turnGain: 1,
  maxTravel: 1.6,
  drag: 2.5,
  impulseMin: 0.8,
  impulseGain: 1, // m/s: a flick at least this fast nudges with at least its own peak speed
  deadPos: 0.015, // m: less hand shift than this ...
  deadTurnDeg: 2, // ... and less turn than this is a still release: nothing happens
  // the flick (at the release only; narrow, only a big yank up launches the arc). The reference direction is straight
  // up tilted `tiltDeg` toward the head (the Alyx flick: up and a little rearward); a PULL needs BOTH the peak speed along it over the
  // last 180 ms (FLICK2's window and ring buffer) >= flickSpeed AND the window's displacement within coneDeg of it. Anything weaker or
  // off the axis (up-left, sideways, down, toward, away) is a nudge.
  tiltDeg: 20, // degrees from vertical toward the head: straight up is 20 degrees off, up and back at 45 degrees is 25 off
  flickSpeed: 1.8, // m/s peak along the reference (was 0.9 along "toward the head + 0.6 up", which a small flick reached)
  coneDeg: 25, // the displacement within 25 degrees of the reference (was ~63)
  homeSpeed: 0.9,
  homeCos: 0.5, // a pulled object thrown away from the head goes home
  // the pull flight: a ballistic arc under real gravity to the hand (the releasing controller, kept 0.6-1.2 m from the eye).
  // slower than before (0.7-1.1 s looked like a dart): T = 0.9 s + 0.3 s per metre, 1.2-1.9 s; then the apex (above
  // the higher end) is kept at 0.3-1.2 m by adjusting T within tAdjMin..tAdjMax (under g the apex and T are tied: a level arc of
  // T s rises g T^2 / 8, so the 1.2 m cap holds a level pull to ~0.99 s; a pull from above or below gets the longer T)
  g: 9.81,
  gScale: 1, // the pull's gravity is g x gScale (the launch is solved under the scaled g, so it still lands at the hand)
  tMin: 1.2,
  tMax: 1.9,
  t0: 0.9,
  tPerM: 0.3,
  apexMin: 0.3,
  apexMax: 1.2,
  tAdjMin: 0.5,
  tAdjMax: 2.5,
  tau: 0.1, // s: the hard but finite brake at the end (velocity time constant)
  // the pull flies the arc above (its shape: apex 0.3-1.2 m) slower: T x timeScale, kept within pullTMin..pullTMax, under
  // the gravity that keeps the same shape (g (T0 / T)^2). Earlier it flew a level 3 m pull in ~1.0 s (a dart); now ~1.8 s.
  timeScale: 1.8,
  pullTMin: 1.6,
  pullTMax: 2.2,
  near: 0.6,
  far: 1.2,
  floorMin: 0.3,
  eyeMid: 0.5,
};

const D2R = Math.PI / 180;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const len = (a) => Math.hypot(a[0], a[1], a[2]);

const unit = (a) => {
  const l = len(a);
  return l > 1e-12 ? mul(a, 1 / l) : [0, 0, 0];
};

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

const okV = (v) => Array.isArray(v) && v.length >= 3 && fin(v[0]) && fin(v[1]) && fin(v[2]);

const r4 = (v) => Math.round(v * 1e4) / 1e4;

// the place an object leans to while held (it stays put otherwise)
export function leanPos(pos0, hand0, hand, P = ALYX) {
  const d = mul(sub(hand, hand0), P.lean),
    l = len(d);
  return add(pos0, l > P.leanMax ? mul(d, P.leanMax / l) : d);
}

// The nudge (pure): start / end poses {p, d} of the hand over the whole hold, the object's distance from the hand. Returns the
// velocity to release with ([0,0,0] for a still hand) and the travel it gives.
export function nudge(start, end, dist, P = ALYX) {
  if (!start || !end || !okV(start.p) || !okV(end.p))
    return { v: [0, 0, 0], travel: [0, 0, 0], still: true };
  const dp = sub(end.p, start.p);
  let dd = [0, 0, 0],
    ang = 0;
  if (okV(start.d) && okV(end.d)) {
    const a = unit(start.d),
      b = unit(end.d);
    ang = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
    dd = sub(b, a); // ~ the turn's direction x angle for small turns
  }
  if (len(dp) < P.deadPos && ang < P.deadTurnDeg * D2R)
    return { v: [0, 0, 0], travel: [0, 0, 0], still: true };
  let travel = add(mul(dp, P.posGain), mul(dd, P.turnGain * Math.max(0, Number(dist) || 0)));
  const tl = len(travel);
  if (tl > P.maxTravel) travel = mul(travel, P.maxTravel / tl);
  return { v: mul(travel, P.drag).map(r4), travel: travel.map(r4), still: false };
}

// What the release does (pure). `trace` is FLICK2's ring buffer ({t, p, d}), `head` the head position, `start` the hand pose at the
// lock ({p, d}), `dist` the object's distance from the hand, `pulled` whether it is in the workspace now.
// -> {kind: 'pull'|'home'|'nudge'|null, why, v (nudge), peak, cos, wrist, ...}
export function release(trace, head, start, { dist = 2, pulled = false } = {}, opts = {}) {
  const P = { ...ALYX, ...opts };
  const list = Array.isArray(trace) ? trace : [];
  const last = list.length ? list[list.length - 1] : null;
  const h = okV(head) ? head : [0, 1.6, 0];
  const base = { peak: 0, toward: 0, away: 0, cos: 0, wrist: 0, v: [0, 0, 0] };
  let fdir = null;
  if (last && okV(last.p)) {
    // the flick: motion() measures along (point - hand); a virtual point along the reference direction gives the Alyx axis
    const ref = flickAxis(last.p, h, P);
    const m = motion(list, add(last.p, ref), FLICK2);
    if (m) {
      const off = m.disp > 0.005 ? Math.acos(Math.max(-1, Math.min(1, m.cos))) / D2R : 180;
      const out = (kind, why, extra = {}) => ({
        ...base,
        kind,
        why,
        peak: r4(m.peak),
        toward: r4(m.toPeak),
        cos: r4(m.cos),
        off: Math.round(off * 10) / 10,
        wrist: r4(m.wrist),
        ...extra,
      });
      if (m.toPeak >= P.flickSpeed && off <= P.coneDeg) return out('pull', 'flick');
      base.off = Math.round(off * 10) / 10;
      base.toward = r4(m.toPeak);
      base.speed = r4(m.peak);
      fdir = m.dir;
      if (pulled) {
        const mh = motion(list, h, FLICK2);
        if (mh && mh.awayPeak >= P.homeSpeed && mh.cos <= -P.homeCos)
          return { ...out('home', 'away'), away: r4(mh.awayPeak), cos: r4(mh.cos) };
      }
    }
  }
  const n = nudge(start, last && okV(last.p) ? { p: last.p, d: last.d } : null, dist, P);
  if (n.still) return { ...base, kind: null, why: 'still' };
  // a fast flick that is not the pull (sideways, down, up-left, a weak yank) is a fast impulse along its own direction: at least
  // impulseGain x its peak speed, capped like every nudge
  let v = n.v,
    why = 'force';
  if (fdir && base.speed >= P.impulseMin) {
    const w = mul(fdir, base.speed * P.impulseGain);
    if (len(w) > len(v)) {
      v = w;
      why = 'flick';
    }
    const cap = P.maxTravel * P.drag;
    if (len(v) > cap) v = mul(v, cap / len(v));
    v = v.map(r4);
  }
  return { ...base, kind: 'nudge', why, v, travel: v.map((x) => r4(x / P.drag)), peak: r4(len(v)) };
}

// the flick's reference direction at the hand: straight up tilted tiltDeg toward the head (horizontally); straight up when the hand
// is right under the head
export function flickAxis(hand, head, P = ALYX) {
  const t = P.tiltDeg * D2R,
    hz = [head[0] - hand[0], 0, head[2] - hand[2]],
    l = len(hz);
  return l < 1e-6 ? [0, 1, 0] : [(hz[0] / l) * Math.sin(t), Math.cos(t), (hz[2] / l) * Math.sin(t)];
}

// Where a pull lands: the releasing controller, kept 0.6-1.2 m from the eye and off the floor
export function catchPoint(hand, eye, P = ALYX) {
  const e = okV(eye) ? eye : [0, 1.6, 0];
  let v = sub(okV(hand) ? hand : [e[0], e[1] - 0.4, e[2] - 0.6], e),
    d = len(v);
  if (d < 1e-6) {
    v = [0, -0.4, -0.6];
    d = len(v);
  }
  const want = Math.max(P.near, Math.min(P.far, d));
  const out = add(e, mul(v, want / d));
  out[1] = Math.max(out[1], P.floorMin);
  return out.map(r4);
}

export function flightTime(from, to, P = ALYX) {
  return Math.max(P.tMin, Math.min(P.tMax, P.t0 + P.tPerM * len(sub(to, from))));
}

// the apex of the arc from `from` to the aim in T s, above the higher of the two ends (0 when it never rises above them)
export function apexAbove(from, aim, T, g = ALYX.g) {
  const vy = (aim[1] - from[1]) / T + 0.5 * g * T;
  const top = vy > 0 && vy / g < T ? from[1] + (vy * vy) / (2 * g) : Math.max(from[1], aim[1]);
  return Math.max(0, top - Math.max(from[1], aim[1]));
}

// T from flightTime, then moved (bisection, the apex grows with T) until the apex is within apexMin..apexMax
export const gOf = (P = ALYX) => P.g * (Number(P.gScale) > 0 ? Number(P.gScale) : 1);

export function arcTime(from, aim, P = ALYX) {
  let T = flightTime(from, aim, P);
  const f = (t) => apexAbove(from, aim, t, gOf(P));
  const solve = (lo, hi, want) => {
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (f(m) > want) hi = m;
      else lo = m;
    }
    return (lo + hi) / 2;
  };
  if (f(T) > P.apexMax) T = f(P.tAdjMin) >= P.apexMax ? P.tAdjMin : solve(P.tAdjMin, T, P.apexMax);
  else if (f(T) < P.apexMin)
    T = f(P.tAdjMax) <= P.apexMin ? P.tAdjMax : solve(T, P.tAdjMax, P.apexMin);
  return T;
}

// The launch (pure): the velocity that brings a body from `from` to `to` in T seconds under gravity g (down) and the brake that
// stops it there: the brake starts tau before T; braking from p(T - tau) with v(T - tau) and no gravity travels v x tau, which is the
// ballistic way less the drop 0.5 g tau^2, so the arc is aimed that much under the target and the body comes to rest AT the target.
// stopY (10 cm under the target: a safety net, the user's mid height before, which braked a slow arc to a low hand early)
// brakes it earlier if it ever falls there first.
export function ballistic(from, to, { eyeY = 1.6, P = ALYX, T = null } = {}) {
  const g0 = gOf(P);
  let g = g0,
    t = T;
  if (!t) {
    const T0 = arcTime(from, [to[0], to[1] - 0.5 * g0 * P.tau * P.tau, to[2]], P);
    const ts = Number(P.timeScale) > 0 ? Number(P.timeScale) : 1;
    t = ts === 1 ? T0 : Math.max(P.pullTMin, Math.min(P.pullTMax, T0 * ts));
    g = g0 * (T0 / t) ** 2; // the same arc, traversed in t
  }
  const aim = [to[0], to[1] - 0.5 * g * P.tau * P.tau, to[2]];
  const v = [0, 1, 2].map((i) => (aim[i] - from[i]) / t + (i === 1 ? 0.5 * g * t : 0));
  return {
    v: v.map(r4),
    T: r4(t),
    apex: r4(apexAbove(from, aim, t, g)),
    brakeAt: r4(Math.max(0, t - P.tau)),
    tau: P.tau,
    g: r4(g),
    stopY: r4(to[1] - 0.1),
    aim: aim.map(r4),
  };
}

// the ballistic position at time t (for the tests and the debug log)
export function arcAt(from, v, t, g = ALYX.g) {
  return [from[0] + v[0] * t, from[1] + v[1] * t - 0.5 * g * t * t, from[2] + v[2] * t];
}

// one line for the Debug panel and the probe log
export function alyxLine(hand, r) {
  const f = (x) => (Number(x) || 0).toFixed(2);
  return (
    hand +
    ' alyx ' +
    (r.kind || 'still') +
    ' (' +
    (r.why || '') +
    ') peak ' +
    f(r.peak) +
    ' up ' +
    f(r.toward) +
    ' off ' +
    (r.off != null ? Math.round(r.off) : '-') +
    'deg away ' +
    f(r.away) +
    ' cos ' +
    f(r.cos) +
    ' wrist ' +
    f(r.wrist) +
    (r.kind === 'nudge' ? ' v ' + r.v.map(f).join(',') : '') +
    (r.T ? ' T ' + f(r.T) + ' s apex ' + f(r.apex) + ' m' : '')
  );
}

// The force vector drawn from the centre of a group held by the grip (Alyx and Gravity): what the release would do
// NOW. `res` is a release preview (alyx.release, or gravity.classify in Gravity: kind pull | home | nudge | throw | null, v);
// `to` where a pull would land, `home` where home is. -> {origin, dir (unit), len (m), kind: 'nudge'|'pull'|'home'} or null (a still
// hold: no arrow). The length is the velocity scaled by `k` (a pull or a send-home: by the way to go), min..max for readability.
export const ARROW = { k: 0.3, min: 0.06, max: 0.6, wayK: 0.4 };

export function forceArrow(centre, res, { to = null, home = null } = {}, A = ARROW) {
  if (!okV(centre) || !res || !res.kind) return null;
  const clampL = (l) => Math.max(A.min, Math.min(A.max, l));
  if ((res.kind === 'pull' && okV(to)) || (res.kind === 'home' && okV(home))) {
    const way = sub(res.kind === 'pull' ? to : home, centre),
      l = len(way);
    if (l < 1e-6) return null;
    return {
      origin: centre.slice(0, 3),
      dir: mul(way, 1 / l).map(r4),
      len: r4(clampL(l * A.wayK)),
      kind: res.kind,
    };
  }
  const v = okV(res.v) ? res.v : [0, 0, 0],
    s = len(v);
  if (s < 1e-6) return null;
  return {
    origin: centre.slice(0, 3),
    dir: mul(v, 1 / s).map(r4),
    len: r4(clampL(s * A.k)),
    kind: 'nudge',
  };
}
