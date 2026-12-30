// gravity-glove targeting (a cone, not a ray), the tether while held, and what a release does. Pure; tests/js/gravity.test.mjs.

export const GRAV = {
  coneDeg: 8, // a target is chosen within 8 degrees of where the controller points (its edge, for a big sphere)
  keepDeg: 11, // ... and kept until it leaves 11 degrees (hysteresis) or another is clearly better
  switchDeg: 2.5, // a new candidate must beat the kept one by this much
  edgeK: 0.8, // how much of a sphere's angular radius counts as "pointing at it"
  carryRate: 14, // s^-1: a held object follows its carry point with a little viscosity (no overshoot)
  carryMin: 0.4, // m: the carry point never comes nearer the hand than this (the stick / a pull brings it closer)
  agentDeg: 3, // a targetable agent pointed at within this (degrees past its own edge) wins over its sphere
};

// The flick and release classifier, every number in one place. The thresholds are lower than the earlier rule
// (1.5 m/s mean over 150 ms, 55 % along) because a real flick is short: the speed PEAKS for 40-80 ms and the hand is often already
// decelerating at release, so the instantaneous (or end-of-window mean) velocity misses it. Tuned on synthetic traces; the Debug log
// and the probe carry every decision so real traces can retune them.
export const FLICK2 = {
  bufferMs: 250, // ring buffer per hand: the last 250 ms of poses (position + pointing direction)
  windowMs: 180, // the motion that counts: the last 180 ms before the decision (release or the peak while held)
  smoothN: 3, // velocities are a moving mean over 3 frame-to-frame segments (~33 ms at 90 Hz): spikes from tracking noise go
  smoothMs: 33, // the velocity smoothing spans this many ms of segments (3 at 90 Hz, 1 at 30 Hz), at most smoothN
  minSamples: 4,
  pullSpeed: 0.9, // m/s: peak speed toward the head for a pull (Alyx: "yank it toward you")
  pullCos: 0.5, // the window's mean direction within 60 degrees of the head direction
  wristRate: 5, // rad/s: a wrist flick (the controller pitching up fast, the Alyx gesture) ...
  wristSpeed: 0.45, // ... counts as a pull with this much less linear speed toward the head ...
  wristCos: 0.3, // ... and a looser direction
  homeSpeed: 0.9, // m/s: peak speed away from the head to send a pulled object home
  homeCos: 0.5,
  band: 0.75, // hysteresis: a move toward the head above 75 % of a pull (or away above 75 % of home) is never a throw
  throwMin: 0.3, // m/s: a slower release is a plain let-go (it stays where it was carried)
  holdArm: 0.6, // while held: armed when the speed toward the head passes 60 % of pullSpeed ...
  holdDrop: 0.85, // ... and fired when it falls under 85 % of its peak (the peak has passed) with the peak above pullSpeed
  holdDisarm: 0.3, // ... disarmed when it falls under 30 % of pullSpeed without firing
  cooldownMs: 450,
};

const D2R = Math.PI / 180;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const len = (a) => Math.hypot(a[0], a[1], a[2]);

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

const okV = (v) => Array.isArray(v) && v.length >= 3 && fin(v[0]) && fin(v[1]) && fin(v[2]);

const r4 = (v) => Math.round(v * 1e4) / 1e4;

// How far (degrees) a candidate is from the pointing direction: the angle to its centre less most of its angular radius, so any spot
// on a big sphere counts; a tiny tie-break by the centre angle lets a precisely pointed orb win over the sphere around it.
export function coneScore(ray, c) {
  if (!ray || !okV(ray.origin) || !okV(ray.dir) || !c || !okV(c.pos)) return Infinity;
  const v = sub(c.pos, ray.origin),
    d = len(v),
    dl = len(ray.dir) || 1;
  if (d < 1e-6) return 0;
  const cos = Math.max(-1, Math.min(1, dot(v, ray.dir) / (d * dl)));
  if (cos <= 0) return Infinity; // behind the hand
  const ang = Math.acos(cos) / D2R;
  const rad = Math.asin(Math.min(1, Math.max(0, Number(c.r) || 0) / d)) / D2R;
  return Math.max(0, ang - rad * GRAV.edgeK) + ang * 0.01;
}

// The candidate the controller points at, or null. `prev` ({kind, id}) is kept while it stays within keepDeg and no other candidate
// beats it by switchDeg; `exclude` (a Set of 'kind:id') leaves out what the other hand already holds.
export function coneTarget(ray, cands, prev = null, exclude = null) {
  const list = Array.isArray(cands) ? cands : [];
  let best = null,
    bestS = Infinity,
    prevC = null,
    prevS = Infinity,
    agent = null,
    agentS = Infinity;
  for (const c of list) {
    if (!c || (exclude && exclude.has(c.kind + ':' + c.id))) continue;
    const s = coneScore(ray, c);
    if (prev && c.kind === prev.kind && c.id === prev.id) {
      prevC = c;
      prevS = s;
    }
    if (s < bestS) {
      best = c;
      bestS = s;
    }
    if (c.kind === 'agent' && s < agentS) {
      agent = c;
      agentS = s;
    }
  }
  // the sphere's whole disc scores 0 (+ a tiny centre tie-break), so an agent inside it lost to it unless it was hit dead
  // centre; an agent (only offered when targetable) pointed at within agentDeg of its own edge is the target, kept like any other
  if (agent && agentS <= GRAV.agentDeg) {
    if (
      prevC &&
      prevC.kind === 'agent' &&
      prevC !== agent &&
      prevS <= GRAV.agentDeg * 1.4 &&
      !(agentS < prevS - GRAV.switchDeg / 2)
    )
      return { kind: prevC.kind, id: prevC.id, score: r4(prevS) };
    return { kind: 'agent', id: agent.id, score: r4(agentS) };
  }
  if (prevC && prevC.kind === 'agent' && prevS <= GRAV.agentDeg * 1.4)
    return { kind: prevC.kind, id: prevC.id, score: r4(prevS) };
  if (prevC && prevS <= GRAV.keepDeg && !(bestS < prevS - GRAV.switchDeg))
    return { kind: prevC.kind, id: prevC.id, score: r4(prevS) };
  if (best && bestS <= GRAV.coneDeg) return { kind: best.kind, id: best.id, score: r4(bestS) };
  return null;
}

// The carry: a locked object rides the controller's ray like a remote grab (its distance along the ray and its offset
// from the ray kept from the lock), so the real sphere moves wherever the hand points, behind the user too; a little viscosity.
export function carryStart(pos, ray) {
  const v = sub(pos, ray.origin),
    dl = len(ray.dir) || 1,
    dir = ray.dir.map((x) => x / dl);
  const dist = Math.max(GRAV.carryMin, dot(v, dir));
  const off = [
    pos[0] - (ray.origin[0] + dir[0] * dist),
    pos[1] - (ray.origin[1] + dir[1] * dist),
    pos[2] - (ray.origin[2] + dir[2] * dist),
  ];
  return { dist, off, pos: pos.slice(0, 3) };
}

export function carryTarget(st, ray) {
  const dl = len(ray.dir) || 1;
  return [0, 1, 2].map((k) => ray.origin[k] + (ray.dir[k] / dl) * st.dist + st.off[k]);
}

export function carryStep(st, ray, dt) {
  const want = carryTarget(st, ray);
  const a = 1 - Math.exp(-GRAV.carryRate * Math.max(0, Math.min(0.1, Number(dt) || 0)));
  return { ...st, pos: st.pos.map((p, k) => p + (want[k] - p) * a) };
}

// ---- the flick classifier -------------------------------------------------------------------------------------
// A trace is [{t (ms), p: [x, y, z], d?: [x, y, z] (pointing direction)}], oldest first, in the space of `head`.
export function pushTrace(trace, s, P = FLICK2) {
  trace.push(s);
  while (trace.length && s.t - trace[0].t > P.bufferMs) trace.shift();
  return trace;
}

const pitchOf = (d) => Math.asin(Math.max(-1, Math.min(1, d[1] / (len(d) || 1))));

// the motion of the last windowMs: smoothed segment velocities, the peaks toward / away from the head, the mean direction, the wrist
export function motion(trace, head, P = FLICK2) {
  const list = (Array.isArray(trace) ? trace : []).filter((s) => s && fin(s.t) && okV(s.p));
  if (list.length < 2) return null;
  const tEnd = list[list.length - 1].t;
  const win0 = list.filter((s) => tEnd - s.t <= P.windowMs);
  const win = win0.length >= P.minSamples ? win0 : list.slice(-P.minSamples); // sparse frames: the last minSamples of the buffer
  if (win.length < P.minSamples || tEnd - win[0].t < 20) return null;
  const hand = win[win.length - 1].p;
  const h = okV(head) ? head : [0, 1.6, 0];
  const tl = len(sub(h, hand)) || 1,
    toward = sub(h, hand).map((x) => x / tl);
  const seg = [];
  for (let i = 1; i < win.length; i++) {
    const dt = (win[i].t - win[i - 1].t) / 1000;
    if (dt <= 1e-4) continue;
    seg.push({
      v: sub(win[i].p, win[i - 1].p).map((x) => x / dt),
      t: win[i].t,
      dt: dt * 1000,
      w:
        win[i].d && win[i - 1].d && okV(win[i].d) && okV(win[i - 1].d)
          ? (pitchOf(win[i].d) - pitchOf(win[i - 1].d)) / dt
          : 0,
    });
  }
  if (!seg.length) return null;
  const dts = seg.map((s) => s.dt).sort((a, b) => a - b);
  const med = dts[Math.floor(dts.length / 2)] || 11;
  const smoothMs = Number(P.smoothMs) > 0 ? Number(P.smoothMs) : 33;
  const n = Math.max(1, Math.min(P.smoothN, seg.length, Math.round(smoothMs / med)));
  let peak = 0,
    peakV = [0, 0, 0],
    toPeak = -Infinity,
    awayPeak = -Infinity,
    wrist = 0,
    lastAlong = 0;
  for (let i = 0; i + n <= seg.length; i++) {
    const v = [0, 0, 0];
    let w = 0;
    for (let k = i; k < i + n; k++) {
      for (let j = 0; j < 3; j++) v[j] += seg[k].v[j] / n;
      w += seg[k].w / n;
    }
    const sp = len(v),
      al = dot(v, toward);
    if (sp > peak) {
      peak = sp;
      peakV = v;
    }
    if (al > toPeak) toPeak = al;
    if (-al > awayPeak) awayPeak = -al;
    if (w > wrist) wrist = w;
    lastAlong = al;
  }
  const disp = sub(win[win.length - 1].p, win[0].p),
    dl = len(disp);
  const cos = dl > 0.005 ? dot(disp, toward) / dl : 0;
  const dir =
    dl > 0.005 ? disp.map((x) => x / dl) : peak > 1e-9 ? peakV.map((x) => x / peak) : [0, 0, 0];
  return {
    peak,
    toPeak: Math.max(0, toPeak),
    awayPeak: Math.max(0, awayPeak),
    cos,
    dir,
    wrist,
    lastAlong,
    disp: dl,
    toward,
  };
}

// What letting go does (pure): 'pull' (a flick toward the head), 'home' (a throw away from the head: a pulled object goes back),
// 'throw' (any other move: the object keeps the velocity `v` = mean direction x peak speed and flies on, zero gravity), or null (let
// go: it stays where it was carried). The `band` keeps a near-flick toward the head from being read as a throw at the face, and a
// weak throw away from a pulled object from being a sideways throw.
export function classify(trace, head, opts = {}) {
  const P = { ...FLICK2, ...opts };
  const m = motion(trace, head, P);
  if (!m)
    return {
      kind: null,
      why: 'no motion',
      peak: 0,
      toward: 0,
      away: 0,
      cos: 0,
      wrist: 0,
      v: [0, 0, 0],
    };
  const out = (kind, why) => ({
    kind,
    why,
    peak: r4(m.peak),
    toward: r4(m.toPeak),
    away: r4(m.awayPeak),
    cos: r4(m.cos),
    wrist: r4(m.wrist),
    v: kind === 'throw' ? m.dir.map((x) => r4(x * m.peak)) : [0, 0, 0],
  });
  if (m.toPeak >= P.pullSpeed && m.cos >= P.pullCos) return out('pull', 'toward');
  if (m.wrist >= P.wristRate && m.toPeak >= P.wristSpeed && m.cos >= P.wristCos)
    return out('pull', 'wrist');
  if (m.awayPeak >= P.homeSpeed && m.cos <= -P.homeCos) return out('home', 'away');
  if (m.cos >= P.pullCos && m.toPeak >= P.pullSpeed * P.band) return out(null, 'near pull');
  if (m.cos <= -P.homeCos && m.awayPeak >= P.homeSpeed * P.band && opts.pulled)
    return out(null, 'near home');
  if (m.peak < P.throwMin) return out(null, 'still');
  return out('throw', 'move');
}

// The flick while the grip is still held (Alyx fires on the motion, not on the release): call every frame; it returns 'pull' (or
// 'home' when `allowHome`) once, at the moment the speed toward (away from) the head has peaked. `st` is per hand, {} to start.
export function holdFlick(st, trace, head, { allowHome = false, now = 0 } = {}, opts = {}) {
  const P = { ...FLICK2, ...opts };
  const m = motion(trace, head, P);
  if (!m) return { fire: null, st: {} };
  const want = m.lastAlong,
    sign = want >= 0 ? 1 : -1,
    sp = Math.abs(want);
  const thr = sign > 0 ? P.pullSpeed : P.homeSpeed;
  let s = { ...st };
  if (!s.armed) {
    if (sp >= thr * P.holdArm && (sign > 0 || allowHome)) s = { armed: sign, best: sp, since: now };
    else if (sign > 0 && m.wrist >= P.wristRate && m.toPeak >= P.wristSpeed && m.cos >= P.wristCos)
      return { fire: 'pull', st: {}, why: 'wrist', m };
    return { fire: null, st: s };
  }
  if (sign === s.armed && sp > s.best) s.best = sp;
  const passed = sign !== s.armed || sp < s.best * P.holdDrop;
  if (passed) {
    const cosOk = s.armed > 0 ? m.cos >= P.pullCos : m.cos <= -P.homeCos;
    if (s.best >= thr && cosOk)
      return { fire: s.armed > 0 ? 'pull' : 'home', st: {}, why: 'peak', m, best: s.best };
    if (sp < thr * P.holdDisarm || sign !== s.armed) return { fire: null, st: {} };
  }
  return { fire: null, st: s };
}

// one line for the Debug panel and the probe log
export function flickLine(hand, r) {
  const f = (x) => (Number(x) || 0).toFixed(2);
  return (
    hand +
    ' ' +
    (r.kind || r.fire || 'let go') +
    ' (' +
    (r.why || '') +
    ') peak ' +
    f(r.peak != null ? r.peak : r.m && r.m.peak) +
    ' to ' +
    f(r.toward != null ? r.toward : r.m && r.m.toPeak) +
    ' away ' +
    f(r.away != null ? r.away : r.m && r.m.awayPeak) +
    ' cos ' +
    f(r.cos != null ? r.cos : r.m && r.m.cos) +
    ' wrist ' +
    f(r.wrist != null ? r.wrist : r.m && r.m.wrist)
  );
}
