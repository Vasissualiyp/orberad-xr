// Gravity-glove targeting (cone + hysteresis), the carry, and the flick classifier on synthetic traces. No DOM; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../../src/orberad_xr/static/grab/gravity.js';
import * as A from '../../src/orberad_xr/static/grab/alyx.js';

const ray = (dir, origin = [0, 1.3, 0]) => ({ origin, dir });
const deg = (d) => (d * Math.PI) / 180;
const dirAt = (yawDeg, pitchDeg = 0) => [
  -Math.sin(deg(yawDeg)) * Math.cos(deg(pitchDeg)),
  Math.sin(deg(pitchDeg)),
  -Math.cos(deg(yawDeg)) * Math.cos(deg(pitchDeg)),
];
const at = (yawDeg, dist = 2.5, pitchDeg = 0) =>
  dirAt(yawDeg, pitchDeg).map((x, i) => [0, 1.3, 0][i] + x * dist);

test('the cone picks what is nearest to the pointing direction within 8 degrees, nothing outside it', () => {
  const cands = [
    { kind: 'agent', id: 'a', pos: at(0), r: 0.04 },
    { kind: 'agent', id: 'b', pos: at(5), r: 0.04 },
  ];
  assert.equal(G.coneTarget(ray(dirAt(1)), cands).id, 'a');
  assert.equal(G.coneTarget(ray(dirAt(4)), cands).id, 'b');
  assert.equal(G.coneTarget(ray(dirAt(-7)), cands).id, 'a'); // 7 degrees off: still in the cone
  assert.equal(G.coneTarget(ray(dirAt(-12)), cands), null); // outside it
  assert.equal(G.coneTarget(ray(dirAt(180)), cands), null); // behind the hand
});

test('pointing anywhere on a big sphere takes it; a precisely pointed orb inside wins over its sphere', () => {
  const cands = [
    { kind: 'group', id: 'g', pos: at(0), r: 0.6 },
    { kind: 'agent', id: 'a', pos: at(6), r: 0.05 },
  ];
  assert.equal(G.coneTarget(ray(dirAt(-11)), cands).id, 'g'); // 11 degrees off the centre, inside the sphere's 14 degree radius
  assert.equal(G.coneTarget(ray(dirAt(6.2)), cands).id, 'a'); // on the orb
  assert.equal(G.coneTarget(ray(dirAt(0)), cands).id, 'g'); // far from the orb: the sphere
  // a (targetable) agent pointed at within agentDeg (3) of its own edge wins over the sphere around it; it is kept
  assert.equal(G.coneTarget(ray(dirAt(3.5)), cands).id, 'a');
  assert.equal(G.coneTarget(ray(dirAt(2)), cands).id, 'g');
  assert.equal(
    G.coneTarget(ray(dirAt(2.6)), cands, { kind: 'agent', id: 'a' }).id,
    'a',
    'kept a little past agentDeg',
  );
});

test('hysteresis: the kept target stays until 11 degrees or until another is clearly better; an excluded one is skipped', () => {
  const cands = [
    { kind: 'agent', id: 'a', pos: at(0), r: 0.02 },
    { kind: 'agent', id: 'b', pos: at(6), r: 0.02 },
  ];
  const prev = { kind: 'agent', id: 'a' };
  assert.equal(G.coneTarget(ray(dirAt(3.5)), cands, prev).id, 'a'); // b is nearer now (2.5 vs 3.5) but not by switchDeg
  assert.equal(G.coneTarget(ray(dirAt(3.5)), cands, null).id, 'b'); // without history: the nearest
  assert.equal(G.coneTarget(ray(dirAt(6)), cands, prev).id, 'b'); // clearly better: switch
  const lone = [cands[0]];
  assert.equal(G.coneTarget(ray(dirAt(10)), lone, prev).id, 'a'); // 10 > 8 but < 11: kept
  assert.equal(G.coneTarget(ray(dirAt(10)), lone, null), null); // never taken at 10
  assert.equal(G.coneTarget(ray(dirAt(12)), lone, prev), null); // let go beyond 11
  assert.equal(G.coneTarget(ray(dirAt(0)), cands, null, new Set(['agent:a'])).id, 'b'); // the other hand holds a
});

test('the carry: a locked object rides the ray at its distance and offset, with a little viscosity, anywhere (behind the user too)', () => {
  const pos = [0.1, 1.5, -2.5],
    r0 = ray([0, 0, -1], [0.1, 1.3, -0.3]);
  let st = G.carryStart(pos, r0);
  assert.ok(Math.abs(st.dist - 2.2) < 1e-9, st);
  assert.deepEqual(
    G.carryTarget(st, r0).map((x) => Math.round(x * 1e6) / 1e6),
    pos,
  );
  // the hand turns round to point behind: the target goes behind the user at the same distance
  const back = ray([0, 0, 1], [0.1, 1.3, 0.3]);
  const want = G.carryTarget(st, back);
  assert.ok(want[2] > 2.4, want);
  st = G.carryStep(st, back, 1 / 90);
  assert.ok(
    st.pos[2] > pos[2] && st.pos[2] < want[2],
    'damped: the first frame moves part of the way',
  );
  for (let i = 0; i < 200; i++) st = G.carryStep(st, back, 1 / 90);
  assert.ok(
    Math.hypot(st.pos[0] - want[0], st.pos[1] - want[1], st.pos[2] - want[2]) < 1e-3,
    'and arrives without overshoot',
  );
  // a lock on something right at the hand keeps it at least carryMin along the ray
  assert.equal(G.carryStart([0, 1.3, -0.1], ray([0, 0, -1], [0, 1.3, 0])).dist, G.GRAV.carryMin);
});

// ---- synthetic controller traces (90 Hz, a deterministic +-1 mm tracking noise) ------------------------------------------------
const HEAD = [0, 1.6, 0],
  HAND = [0.2, 1.2, -0.4];
const unit = (v) => {
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
};
const TOWARD = unit([HEAD[0] - HAND[0], HEAD[1] - HAND[1], HEAD[2] - HAND[2]]);
function noise(seed) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return (x / 4294967296 - 0.5) * 0.002;
  };
}
// a trace whose speed (m/s, along `dir`) follows `speed(tMs)`; optional pitch rate (rad/s) `wrist(tMs)`; `ms` long
function trace(dir, speed, ms, { seed = 7, wrist = () => 0, from = HAND } = {}) {
  const n = noise(seed),
    out = [];
  let p = from.slice(),
    pitch = -0.3;
  for (let t = 0; t <= ms + 1e-9; t += 1000 / 90) {
    const dt = 1 / 90;
    p = p.map((x, k) => x + dir[k] * speed(t) * dt);
    pitch += wrist(t) * dt;
    out.push({
      t: Math.round(t * 1000) / 1000,
      p: p.map((x) => x + n()),
      d: [0, Math.sin(pitch), -Math.cos(pitch)],
    });
  }
  return out;
}
const bell = (peak, t0, w) => (t) => peak * Math.exp(-(((t - t0) / w) ** 2));

test('a noisy flick toward the head pulls, even when the hand has almost stopped at the release', () => {
  // the speed peaks at 1.3 m/s for ~60 ms, then the hand decelerates: the last 50 ms are nearly still (the old mean-velocity rule missed it)
  const tr = trace(TOWARD, bell(1.3, 120, 35), 230);
  const r = G.classify(tr, HEAD);
  assert.equal(r.kind, 'pull', JSON.stringify(r));
  assert.ok(r.toward > 1.0 && r.cos > 0.9, JSON.stringify(r));
  // the earlier rule (mean velocity of the last 120 ms above 1.5 m/s) did not see it
  const v = [0, 1, 2].map(
    (k) =>
      (tr[tr.length - 1].p[k] - tr[tr.length - 12].p[k]) /
      ((tr[tr.length - 1].t - tr[tr.length - 12].t) / 1000),
  );
  assert.ok(v[0] * TOWARD[0] + v[1] * TOWARD[1] + v[2] * TOWARD[2] < 1.5);
});

test('a slow tether is a let-go, a sideways nudge is a throw that way, a throw away sends home, a still hand lets go', () => {
  assert.equal(
    G.classify(
      trace(TOWARD, () => 0.2, 300),
      HEAD,
    ).kind,
    null,
  );
  const side = G.classify(trace([1, 0, 0], bell(0.8, 130, 50), 220, { seed: 3 }), HEAD);
  assert.equal(side.kind, 'throw', JSON.stringify(side));
  assert.ok(
    side.v[0] > 0.5 && Math.abs(side.v[1]) < 0.15 && Math.abs(side.v[2]) < 0.15,
    JSON.stringify(side),
  );
  const away = G.classify(
    trace(
      TOWARD.map((x) => -x),
      bell(1.4, 120, 40),
      200,
      { seed: 11 },
    ),
    HEAD,
  );
  assert.equal(away.kind, 'home', JSON.stringify(away));
  assert.equal(
    G.classify(
      trace([0, 0, 0], () => 0, 250, { seed: 5 }),
      HEAD,
    ).kind,
    null,
    'tracking noise alone is nothing',
  );
  // a throw up and out (not toward the head) keeps flying
  const up = G.classify(trace(unit([0.3, 1, -0.5]), bell(1.6, 120, 40), 200), HEAD);
  assert.equal(up.kind, 'throw', JSON.stringify(up));
});

test('a wrist flick pulls with less arm speed; a near-flick toward the face is never a throw at it (the band)', () => {
  const wrist = G.classify(
    trace(TOWARD, bell(0.6, 120, 35), 200, { wrist: bell(9, 120, 30) }),
    HEAD,
  );
  assert.equal(wrist.kind, 'pull', JSON.stringify(wrist));
  assert.equal(wrist.why, 'wrist');
  const noWrist = G.classify(trace(TOWARD, bell(0.6, 120, 35), 200), HEAD);
  assert.notEqual(noWrist.kind, 'pull', JSON.stringify(noWrist));
  const near = G.classify(trace(TOWARD, bell(0.78, 120, 40), 200), HEAD);
  assert.equal(near.kind, null, JSON.stringify(near));
  assert.equal(near.why, 'near pull');
});

test('the flick while the grip is held fires once, right after the speed toward the head peaked; a slow move never fires', () => {
  const tr = trace(TOWARD, bell(1.3, 120, 35), 300);
  let st = {},
    fired = [];
  for (let i = 1; i <= tr.length; i++) {
    const r = G.holdFlick(st, tr.slice(Math.max(0, i - 23), i), HEAD, { now: tr[i - 1].t });
    st = r.st;
    if (r.fire) fired.push([r.fire, tr[i - 1].t]);
  }
  assert.equal(fired.length, 1, JSON.stringify(fired));
  assert.equal(fired[0][0], 'pull');
  assert.ok(
    fired[0][1] > 120 && fired[0][1] < 200,
    'fired shortly after the peak at 120 ms: ' + fired[0][1],
  );
  for (const sp of [0.3, 0.5]) {
    const slow = trace(TOWARD, () => sp, 400);
    let s2 = {};
    for (let i = 1; i <= slow.length; i++) {
      const r = G.holdFlick(s2, slow.slice(Math.max(0, i - 23), i), HEAD);
      s2 = r.st;
      assert.equal(r.fire, null);
    }
  }
  // away from the head fires only when allowed (a pulled object)
  const away = trace(
    TOWARD.map((x) => -x),
    bell(1.4, 120, 35),
    300,
  );
  for (const allowHome of [false, true]) {
    let s3 = {},
      got = null;
    for (let i = 1; i <= away.length; i++) {
      const r = G.holdFlick(s3, away.slice(Math.max(0, i - 23), i), HEAD, { allowHome });
      s3 = r.st;
      if (r.fire) got = r.fire;
    }
    assert.equal(got, allowHome ? 'home' : null);
  }
});

test('the ring buffer keeps 250 ms; every decision has a log line', () => {
  const tr = [];
  for (let t = 0; t < 1000; t += 11) G.pushTrace(tr, { t, p: [0, 1, 0] });
  assert.ok(tr[tr.length - 1].t - tr[0].t <= G.FLICK2.bufferMs);
  const line = G.flickLine('right', G.classify(trace(TOWARD, bell(1.3, 120, 35), 230), HEAD));
  assert.match(
    line,
    /^right pull \(toward\) peak \d\.\d\d to \d\.\d\d away \d\.\d\d cos [01]\.\d\d wrist/,
  );
});

test('both hands: each hand has its own target, the second never takes what the first holds', () => {
  const cands = [
    { kind: 'group', id: 'g1', pos: at(-20), r: 0.3 },
    { kind: 'group', id: 'g2', pos: at(20), r: 0.3 },
  ];
  const left = G.coneTarget(ray(dirAt(-20), [-0.2, 1.3, 0]), cands);
  const right = G.coneTarget(
    ray(dirAt(20), [0.2, 1.3, 0]),
    cands,
    null,
    new Set([left.kind + ':' + left.id]),
  );
  assert.deepEqual([left.id, right.id], ['g1', 'g2']);
  // both point at g1: the right hand does not get it while the left holds it
  assert.equal(
    G.coneTarget(ray(dirAt(-20), [0.2, 1.3, 0]), cands, null, new Set(['group:g1'])),
    null,
  );
});

// the earlier smoothing (a fixed moving mean over smoothN segments) for comparison
function oldMotion(trace, head, P = G.FLICK2) {
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const okV = (v) => Array.isArray(v) && v.length >= 3 && fin(v[0]) && fin(v[1]) && fin(v[2]);
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const pitchOf = (d) => Math.asin(Math.max(-1, Math.min(1, d[1] / (len(d) || 1))));
  const list = (Array.isArray(trace) ? trace : []).filter((s) => s && fin(s.t) && okV(s.p));
  if (list.length < 2) return null;
  const tEnd = list[list.length - 1].t;
  const win = list.filter((s) => tEnd - s.t <= P.windowMs);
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
      w:
        win[i].d && win[i - 1].d && okV(win[i].d) && okV(win[i - 1].d)
          ? (pitchOf(win[i].d) - pitchOf(win[i - 1].d)) / dt
          : 0,
    });
  }
  if (!seg.length) return null;
  const n = Math.max(1, Math.min(P.smoothN, seg.length));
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

test('a 2.4 m/s up/back flick at 25 fps pulls now; at 90 Hz motion() is identical to the fixed smoothing', () => {
  const dir = A.flickAxis(HAND, HEAD);
  const base = HAND.slice(),
    step = 2.4 * 0.04;
  const pAt = (k) => base.map((x, i) => x + dir[i] * step * k);
  // 40 ms frames: 6 samples in 250 ms; speed 2.4 m/s for two frames, then still
  const ks = [0, 0, 1, 2, 2, 2];
  const tr = ks.map((k, i) => ({ t: i * 40, p: pAt(k) }));
  const old = oldMotion(tr, HEAD);
  assert.ok(
    !old || old.peak < 1.8,
    'the fixed smoothing flattened the peak: ' + (old ? old.peak : 'null'),
  );
  const m = G.motion(tr, HEAD);
  assert.ok(m && m.toPeak >= 1.8, 'new smoothing sees the peak: ' + JSON.stringify(m && m.toPeak));
  const rel = A.release(tr, HEAD, { p: tr[0].p, d: dir }, { dist: 2 });
  assert.equal(rel.kind, 'pull', JSON.stringify(rel));
  // sparse frames (3 samples inside windowMs, 4 in the buffer): the last minSamples of the buffer are used
  // hand base + 2 m/s along TOWARD at 70 ms frames (span 210 ms)
  const sparse = [0, 1, 2, 3].map((k) => ({
    t: k * 70,
    p: HAND.map((x, i) => x + TOWARD[i] * 2 * 0.07 * k),
  }));
  const ms = G.motion(sparse, HEAD);
  assert.ok(ms && Math.abs(ms.peak - 2) < 0.05, JSON.stringify(ms));
  // at 90 Hz the new smoothing is bit-identical to the fixed one
  for (const tr90 of [
    trace(TOWARD, bell(1.3, 120, 35), 230),
    trace(unit([0.3, 1, -0.5]), bell(1.6, 120, 40), 200),
    trace(TOWARD, () => 0.4, 300, { seed: 5 }),
  ]) {
    assert.deepEqual(G.motion(tr90, HEAD), oldMotion(tr90, HEAD));
  }
});
