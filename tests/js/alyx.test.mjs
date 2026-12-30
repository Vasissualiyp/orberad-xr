// the Alyx aim mode: hold still -> nothing, a hand shift / controller turn -> a proportional nudge, a flick up/back at
// the release -> a ballistic pull under g that comes to rest at the hand, nothing while still held. No DOM; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../../src/orberad_xr/static/grab/alyx.js';
import * as P from '../../src/orberad_xr/static/fleet/phys.js';

const HEAD = [0, 1.6, 0],
  HAND = [0.2, 1.2, -0.4];
const unit = (v) => {
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const UPBACK = unit([HEAD[0] - HAND[0], HEAD[1] - HAND[1] + 0.3, HEAD[2] - HAND[2]]);
function noise(seed) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return (x / 4294967296 - 0.5) * 0.002;
  };
}
// 90 Hz poses: position moving along `dir` at speed(tMs), pointing direction turning by yawRate (rad/s about +y) and pitchRate
function trace(
  dir,
  speed,
  ms,
  { seed = 7, from = HAND, yawRate = () => 0, pitchRate = () => 0, t0 = 0 } = {},
) {
  const n = noise(seed),
    out = [];
  let p = from.slice(),
    yaw = 0,
    pitch = -0.3;
  for (let t = 0; t <= ms + 1e-9; t += 1000 / 90) {
    const dt = 1 / 90;
    p = p.map((x, k) => x + dir[k] * speed(t) * dt);
    yaw += yawRate(t) * dt;
    pitch += pitchRate(t) * dt;
    out.push({
      t: t0 + Math.round(t * 1000) / 1000,
      p: p.map((x) => x + n()),
      d: [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)],
    });
  }
  return out;
}
const bell = (peak, t0, w) => (t) => peak * Math.exp(-(((t - t0) / w) ** 2));
const ramp = (total, ms) => (t) => (t < ms ? total / (ms / 1000) : 0); // moves `total` m in `ms`, then stands still
const startOf = (tr) => ({ p: tr[0].p, d: tr[0].d });

test('held still and let go: nothing happens (tracking noise is not a push)', () => {
  const tr = trace([1, 0, 0], () => 0, 1500, { seed: 3 });
  const r = A.release(tr.slice(-23), HEAD, startOf(tr), { dist: 2.5 });
  assert.equal(r.kind, null, JSON.stringify(r));
  assert.deepEqual(r.v, [0, 0, 0]);
});

test('a hand shifted left during the hold nudges left, in proportion; a controller turned left pushes left too', () => {
  const vs = [];
  for (const shift of [0.03, 0.06, 0.12]) {
    const tr = trace([-1, 0, 0], ramp(shift, 400), 900); // slow: no flick, then the hand stays there and lets go
    const r = A.release(tr.slice(-23), HEAD, startOf(tr), { dist: 2.5 });
    assert.equal(r.kind, 'nudge', JSON.stringify(r));
    assert.ok(
      r.v[0] < 0 &&
        Math.abs(r.v[1]) < 0.05 * Math.abs(r.v[0]) &&
        Math.abs(r.v[2]) < 0.05 * Math.abs(r.v[0]),
      JSON.stringify(r.v),
    );
    vs.push(-r.v[0]);
  }
  assert.ok(
    Math.abs(vs[1] / vs[0] - 2) < 0.15 && Math.abs(vs[2] / vs[0] - 4) < 0.3,
    'proportional: ' + vs,
  );
  near(vs[0], 0.03 * A.ALYX.posGain * A.ALYX.drag, 0.05);
  // turning the controller 6 degrees to the left (a yaw, the hand in place) pushes left by about dist x angle
  const turn = trace([1, 0, 0], () => 0, 900, {
    yawRate: (t) => (t < 300 ? (6 * Math.PI) / 180 / 0.3 : 0),
  });
  const rt = A.release(turn.slice(-23), HEAD, startOf(turn), { dist: 2.5 });
  assert.equal(rt.kind, 'nudge');
  assert.ok(rt.travel[0] < 0, JSON.stringify(rt));
  near(Math.hypot(...rt.travel), (2.5 * 6 * Math.PI) / 180, 0.03);
  // the flight covers the travel: a body released with v stops v / drag further on
  const b = P.body('g', [0, 1.4, -2.5]);
  P.release(b, rt.v);
  for (let i = 0; i < 900; i++) P.step(1 / 90, [b]);
  near(b.p[0], rt.travel[0], 0.02);
});

const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

// the pull is narrow: a BIG flick within 25 degrees of up (tilted 20 degrees toward the head); everything else nudges
const AX = A.flickAxis(HAND, HEAD);
const offAxis = (deg, side = [1, 0, 0]) =>
  unit(
    AX.map(
      (x, i) => x * Math.cos((deg * Math.PI) / 180) + side[i] * Math.sin((deg * Math.PI) / 180),
    ),
  );
test('only a big flick straight up (or up and back) pulls; small, off-axis and sideways flicks nudge; the decision is logged', () => {
  const big = trace([0, 1, 0], bell(2.6, 110, 35), 220, { t0: 1000 });
  const r = A.release(big.slice(-23), HEAD, startOf(big), { dist: 2.5 });
  assert.equal(r.kind, 'pull', JSON.stringify(r));
  assert.ok(r.off <= A.ALYX.coneDeg && r.toward >= A.ALYX.flickSpeed, JSON.stringify(r));
  assert.equal(
    A.release(trace(UPBACK, bell(2.6, 110, 35), 220).slice(-23), HEAD, startOf(big), { dist: 2.5 })
      .kind === 'pull',
    (Math.acos(
      Math.max(
        -1,
        Math.min(
          1,
          UPBACK.reduce((s, x, i) => s + x * AX[i], 0),
        ),
      ),
    ) *
      180) /
      Math.PI <=
      25,
  );
  assert.equal(typeof A.holdFlick, 'undefined', 'the Alyx mode has no flick while held');
  // a SMALL flick up (an earlier pull threshold at 1.4 m/s) is now a nudge, upward
  const small = trace([0, 1, 0], bell(1.4, 110, 35), 220);
  const rs = A.release(small.slice(-23), HEAD, startOf(small), { dist: 2.5 });
  assert.equal(rs.kind, 'nudge', JSON.stringify(rs));
  assert.ok(rs.v[1] > 0 && Math.abs(rs.v[0]) < 0.2 * rs.v[1], JSON.stringify(rs.v));
  // up-left 40 degrees off the axis, as fast as the pull: a nudge up-left
  const ul = trace(offAxis(40, [-1, 0, 0]), bell(2.6, 110, 35), 220);
  const rul = A.release(ul.slice(-23), HEAD, startOf(ul), { dist: 2.5 });
  assert.equal(rul.kind, 'nudge', JSON.stringify(rul));
  assert.ok(Math.abs(rul.off - 40) < 3 && rul.v[0] < 0 && rul.v[1] > 0, JSON.stringify(rul));
  // just inside the cone (20 degrees off) still pulls
  const in20 = trace(offAxis(20, [1, 0, 0]), bell(2.6, 110, 35), 220);
  assert.equal(A.release(in20.slice(-23), HEAD, startOf(in20), { dist: 2.5 }).kind, 'pull');
  // a big flick sideways: a fast impulse that way, capped
  const side = trace([1, 0, 0], bell(4, 110, 35), 220);
  const rside = A.release(side.slice(-23), HEAD, startOf(side), { dist: 2.5 });
  assert.equal(rside.kind, 'nudge');
  assert.ok(
    rside.v[0] > 2 && Math.hypot(...rside.v) <= A.ALYX.maxTravel * A.ALYX.drag + 1e-6,
    JSON.stringify(rside),
  );
  // small flicks in all six directions just move it that way
  for (const d of [
    [0, 1, 0],
    [0, -1, 0],
    [-1, 0, 0],
    [1, 0, 0],
    unit([-HAND[0], 0, -HAND[2]]),
    unit([HAND[0], 0, HAND[2]]),
  ]) {
    const tr = trace(d, bell(1.0, 110, 35), 220);
    const rr = A.release(tr.slice(-23), HEAD, startOf(tr), { dist: 2.5 });
    assert.equal(rr.kind, 'nudge', JSON.stringify([d, rr]));
    assert.ok(
      rr.v.reduce((s, x, i) => s + x * d[i], 0) > 0.8 * Math.hypot(...rr.v),
      JSON.stringify([d, rr.v]),
    );
  }
  // slow up/back = nudge; away from the head of a pulled object = home, of a home one = nudge
  const slow = trace(UPBACK, ramp(0.1, 500), 900);
  assert.equal(A.release(slow.slice(-23), HEAD, startOf(slow), { dist: 2.5 }).kind, 'nudge');
  const away = trace(
    UPBACK.map((x) => -x),
    bell(1.4, 110, 35),
    220,
  );
  assert.equal(
    A.release(away.slice(-23), HEAD, startOf(away), { dist: 0.8, pulled: true }).kind,
    'home',
  );
  assert.equal(A.release(away.slice(-23), HEAD, startOf(away), { dist: 2.5 }).kind, 'nudge');
  // the wrist alone never pulls any more
  const wrist = trace(UPBACK, bell(0.6, 110, 35), 220, { pitchRate: bell(9, 110, 30) });
  assert.notEqual(A.release(wrist.slice(-23), HEAD, startOf(wrist), { dist: 2.5 }).kind, 'pull');
  assert.match(
    A.alyxLine('right', r),
    /^right alyx pull \(flick\) peak [\d.]+ up [\d.]+ off \d+deg/,
  );
  assert.match(A.alyxLine('right', rul), / off 4\ddeg/);
});

test('the pull flies a ballistic arc under g and comes to rest at the hand (within 5 cm) for many start places', () => {
  const eye = HEAD;
  const starts = [
    [0, 1.4, -2.5],
    [1.8, 2.6, -1.5],
    [-2.5, 0.6, -0.5],
    [0.5, 3.2, 2.5],
    [0.2, 1.0, -1.4],
    [-6, 2, -5],
  ];
  const hands = [
    [0.25, 1.15, -0.45],
    [-0.3, 1.3, -0.2],
    [0.1, 0.4, -0.1],
  ];
  for (const hand of hands) {
    const to = A.catchPoint(hand, eye);
    const dE = dist(to, eye);
    assert.ok(
      dE >= A.ALYX.near - 1e-3 && dE <= A.ALYX.far + 1e-3 && to[1] >= A.ALYX.floorMin,
      JSON.stringify(to),
    );
    for (const from of starts) {
      const L = A.ballistic(from, to, { eyeY: eye[1] });
      assert.ok(L.T >= A.ALYX.tAdjMin - 1e-3 && L.T <= A.ALYX.tAdjMax + 1e-3);
      // the pure arc reaches its aim (5 cm under the target, see ballistic) at T
      assert.ok(dist(A.arcAt(from, L.v, L.T, L.g), L.aim) < 1e-3);
      assert.ok(dist(L.aim, to) < 0.05);
      // the apex: under g the vertical speed is gone after vy / g, at the height vy^2 / 2g above the start
      if (L.v[1] > 0) {
        const ta = L.v[1] / L.g,
          top = A.arcAt(from, L.v, ta, L.g);
        near(top[1], from[1] + L.v[1] ** 2 / (2 * L.g), 1e-3);
        assert.ok(
          top[1] >= Math.max(from[1], to[1]) - 0.06,
          'the apex is above both ends (a real arc)',
        );
      }
      // the physics: integrated at 72 / 90 / 120 Hz with the brake, it stops at the hand and is then a settled free body
      for (const hz of [72, 90, 120]) {
        const b = P.body('g', from);
        P.launch(b, from, L.v, { g: L.g, brakeAt: L.brakeAt, tau: L.tau, stopY: L.stopY });
        let t = 0,
          apex = -Infinity;
        while (b.flight && t < 4) {
          P.step(1 / hz, [b]);
          t += 1 / hz;
          apex = Math.max(apex, b.p[1]);
        }
        assert.equal(b.flight, null, 'the flight ended');
        assert.ok(b.free && b.settled, 'it is a settled free body: the controller saves its place');
        assert.ok(dist(b.p, to) < 0.05, `${hz} Hz from ${from} to ${to}: ${b.p}`);
        assert.ok(t < L.T + 0.6, 'it stops relatively abruptly: ' + t);
        if (L.v[1] > 0) assert.ok(apex <= from[1] + L.v[1] ** 2 / (2 * L.g) + 1e-3);
      }
    }
  }
});

test('several balls at once fly through each other and all land at their hands; a caught ball stops flying', () => {
  const a = P.body('a', [0, 1.4, -2.5]),
    b = P.body('b', [0.1, 1.45, -2.6]);
  const to = A.catchPoint([0.2, 1.15, -0.5], HEAD);
  for (const x of [a, b]) {
    const L = A.ballistic(x.p.slice(), to);
    P.launch(x, null, L.v, { g: L.g, brakeAt: L.brakeAt, tau: L.tau, stopY: L.stopY });
  }
  for (let i = 0; i < 300; i++) P.step(1 / 90, [a, b]);
  assert.ok(dist(a.p, to) < 0.05 + a.r + b.r && dist(b.p, to) < 0.05 + a.r + b.r);
  assert.ok(!a.flight && !b.flight);
  // the brake is hard but finite: the speed decays with the time constant tau (no instant stop)
  const c = P.body('c', [0, 1.4, -2.5]);
  P.launch(c, null, [0, 0, 3], { g: 9.81, brakeAt: 0, tau: 0.1 });
  P.step(0.1, [c]);
  near(Math.hypot(...c.v), 3 * Math.exp(-1), 1e-6);
});

test('the lean while held is tiny and bounded: the object stays put', () => {
  const p0 = [0, 1.4, -2.5];
  assert.deepEqual(A.leanPos(p0, HAND, HAND), p0);
  const l = A.leanPos(p0, HAND, [HAND[0] + 0.2, HAND[1], HAND[2]]);
  near(l[0], 0.016, 1e-9);
  const big = A.leanPos(p0, HAND, [HAND[0] + 2, HAND[1], HAND[2]]);
  near(dist(big, p0), A.ALYX.leanMax, 1e-9);
});

test('the arc is real gravity: second differences of y are -g dt^2, horizontal speed constant, the brake only at the end', () => {
  const from = [0.5, 1.5, -2.5],
    to = A.catchPoint([0.2, 1.2, -0.5], HEAD);
  const L = A.ballistic(from, to, { eyeY: 1.6 });
  const b = P.body('g', from);
  P.launch(b, from, L.v, { g: L.g, brakeAt: L.brakeAt, tau: L.tau, stopY: L.stopY });
  const dt = 1 / 90,
    ys = [],
    xs = [];
  for (let t = 0; t < L.brakeAt - 2 * dt && b.flight && !b.flight.braking; t += dt) {
    ys.push(b.p[1]);
    xs.push(b.p[0]);
    P.step(dt, [b]);
  }
  assert.ok(ys.length > 60, 'about a second of flight: ' + ys.length);
  for (let i = 1; i + 1 < ys.length; i++) {
    near(ys[i + 1] - 2 * ys[i] + ys[i - 1], -L.g * dt * dt, 1e-9); // the pull's own (time-stretched) g
    near(xs[i + 1] - 2 * xs[i] + xs[i - 1], 0, 1e-9);
  }
});

test('the flight is long enough to look like a lob: T 0.9 + 0.3 s/m clamped 1.2-1.9 s, the apex kept 0.3-1.2 m above the higher end', () => {
  near(A.flightTime([0, 1.5, -1], [0, 1.5, 0]), 1.2, 1e-9);
  near(A.flightTime([0, 1.5, -2], [0, 1.5, 0]), 1.5, 1e-9);
  near(A.flightTime([0, 1.5, -5], [0, 1.5, 0]), 1.9, 1e-9);
  const to = A.catchPoint([0.2, 1.2, -0.5], HEAD);
  for (const from of [
    [0, 1.3, -1.5],
    [0, 1.4, -2.5],
    [1.5, 2.6, -1.8],
    [0, 0.4, -1.2],
    [-3, 2, -3],
    [0, 3.2, -1],
  ]) {
    const L = A.ballistic(from, to);
    // the shape is chosen under g, the stretched flight aims a few cm higher (the brake's drop 0.5 g tau^2 under the smaller g)
    assert.ok(
      L.apex >= A.ALYX.apexMin - 0.05 && L.apex <= A.ALYX.apexMax + 0.05,
      JSON.stringify([from, L]),
    );
    assert.ok(L.T >= A.ALYX.pullTMin - 1e-9 && L.T <= A.ALYX.pullTMax + 1e-9, '1.6-2.2 s: ' + L.T);
  }
  // a pull from above (higher start) keeps the long time from the formula
  const down = A.ballistic([0, 2.6, -1.5], to);
  assert.ok(down.T >= 1.2, JSON.stringify(down));
  assert.match(
    A.alyxLine('left', { kind: 'pull', why: 'flick', v: [0, 0, 0], T: down.T, apex: down.apex }),
    / T [\d.]+ s apex [\d.]+ m$/,
  );
});

test('the force vector: from the centre along the release velocity, scaled and capped; a pull points at the catch point, home at home', () => {
  const c = [0, 1.5, -2.5];
  assert.equal(A.forceArrow(c, { kind: null, v: [0, 0, 0] }), null, 'a still hold: no arrow');
  const n = A.forceArrow(c, { kind: 'nudge', v: [-1, 0, 0] });
  assert.deepEqual(n.origin, c);
  assert.deepEqual(n.dir, [-1, 0, 0]);
  assert.equal(n.kind, 'nudge');
  near(n.len, 1 * A.ARROW.k, 1e-9);
  near(A.forceArrow(c, { kind: 'nudge', v: [0.05, 0, 0] }).len, A.ARROW.min, 1e-9);
  near(A.forceArrow(c, { kind: 'throw', v: [0, 0, 9] }).len, A.ARROW.max, 1e-9);
  assert.equal(A.forceArrow(c, { kind: 'throw', v: [0, 3, 0] }).kind, 'nudge');
  const to = [0.2, 1.2, -0.5];
  const p = A.forceArrow(c, { kind: 'pull', v: [0, 0, 0] }, { to });
  const way = [to[0] - c[0], to[1] - c[1], to[2] - c[2]],
    wl = Math.hypot(...way);
  assert.equal(p.kind, 'pull');
  for (let i = 0; i < 3; i++) near(p.dir[i], way[i] / wl, 1e-4);
  const h = A.forceArrow([0, 1.2, -0.6], { kind: 'home' }, { home: c });
  assert.equal(h.kind, 'home');
  assert.ok(h.dir[2] < -0.9);
  // the release preview of a held shift gives the arrow the nudge would follow
  const tr = trace([-1, 0, 0], ramp(0.06, 400), 900);
  const r = A.release(tr.slice(-23), HEAD, startOf(tr), { dist: 2.5 });
  const a = A.forceArrow(c, r);
  assert.ok(a.dir[0] < -0.95 && a.kind === 'nudge', JSON.stringify(a));
});

// both hands are classified the same. The same flick done by the left hand and mirrored (x -> -x, a pose's pointing
// direction too) for the right hand gives the same decision, the same speeds and a mirrored velocity, for every gesture family;
// the log line names the hand.
const mirror = (tr) =>
  tr.map((s) => ({
    t: s.t,
    p: [-s.p[0], s.p[1], s.p[2]],
    d: s.d ? [-s.d[0], s.d[1], s.d[2]] : undefined,
  }));
const mirrorPose = (q) => ({
  p: [-q.p[0], q.p[1], q.p[2]],
  d: q.d ? [-q.d[0], q.d[1], q.d[2]] : undefined,
});
test('mirrored traces: the left and the right hand get the same decision (pull, nudge, home, still, wrist), mirrored velocities', async () => {
  const G = await import('../../src/orberad_xr/static/grab/gravity.js');
  const LEFT = [-0.22, 1.15, -0.42];
  const axisL = A.flickAxis(LEFT, HEAD);
  const sideways = unit([-1, 0.1, 0]);
  const cases = [
    ['pull', trace(axisL, bell(2.6, 520, 45), 600, { from: LEFT, seed: 11 })],
    [
      'pull 20deg',
      trace(unit([axisL[0] + 0.25, axisL[1], axisL[2]]), bell(2.6, 520, 45), 600, {
        from: LEFT,
        seed: 12,
      }),
    ],
    ['small up', trace([0, 1, 0], bell(1.2, 520, 45), 600, { from: LEFT, seed: 13 })],
    ['sideways', trace(sideways, bell(2.4, 520, 45), 600, { from: LEFT, seed: 14 })],
    [
      'away',
      trace(unit([LEFT[0] - HEAD[0], 0, LEFT[2] - HEAD[2]]), bell(2.4, 520, 45), 600, {
        from: LEFT,
        seed: 15,
      }),
    ],
    ['still', trace([1, 0, 0], () => 0, 600, { from: LEFT, seed: 16 })],
    ['shift', trace([0, 0, -1], ramp(0.06, 300), 700, { from: LEFT, seed: 17 })],
    [
      'wrist',
      trace([0, 1, 0], bell(0.6, 520, 45), 600, {
        from: LEFT,
        seed: 18,
        pitchRate: (t) => (Math.abs(t - 520) < 60 ? 9 : 0),
        yawRate: (t) => (t < 300 ? 0.2 : 0),
      }),
    ],
  ];
  for (const [name, tr] of cases) {
    const w = tr.filter((s) => s.t >= tr[tr.length - 1].t - 250);
    for (const pulled of [false, true]) {
      const l = A.release(w, HEAD, startOf(tr), { dist: 2.4, pulled });
      const r = A.release(mirror(w), HEAD, mirrorPose(startOf(tr)), { dist: 2.4, pulled });
      assert.equal(r.kind, l.kind, name + ' ' + JSON.stringify([l, r]));
      for (const k of ['peak', 'toward', 'cos', 'off', 'wrist', 'away'])
        if (l[k] != null) near(r[k], l[k], 1e-3);
      near(r.v[0], -l.v[0], 1e-3);
      near(r.v[1], l.v[1], 1e-3);
      near(r.v[2], l.v[2], 1e-3);
      const gl = G.classify(w, HEAD, { pulled }),
        gr = G.classify(mirror(w), HEAD, { pulled });
      assert.equal(gr.kind, gl.kind, 'gravity ' + name);
      near(gr.v[0], -gl.v[0], 1e-3);
    }
  }
  assert.equal(
    A.release(cases[0][1].slice(-23), HEAD, startOf(cases[0][1]), { dist: 2.4 }).kind,
    'pull',
    'the left pull pulls',
  );
  assert.equal(
    A.release(mirror(cases[0][1].slice(-23)), HEAD, mirrorPose(startOf(cases[0][1])), { dist: 2.4 })
      .kind,
    'pull',
    'so does the right',
  );
  assert.match(
    A.alyxLine('right', { kind: 'pull', why: 'flick', peak: 2, toward: 2, off: 5, v: [0, 0, 0] }),
    /^right alyx pull/,
  );
  // the axis of a mirrored hand is the mirrored axis
  const aR = A.flickAxis([-LEFT[0], LEFT[1], LEFT[2]], HEAD);
  near(aR[0], -axisL[0], 1e-12);
  near(aR[1], axisL[1], 1e-12);
  near(aR[2], axisL[2], 1e-12);
});

// The cone and the tilt are tunable; the pull's gravity scale still lands it at the hand
test('a wider cone admits a flick 35 degrees off; the pull under a scaled g still comes to rest within 5 cm of the hand', () => {
  const ax = A.flickAxis(HAND, HEAD);
  const off35 = unit([ax[0] + Math.tan((35 * Math.PI) / 180), ax[1], ax[2]]);
  const tr = trace(off35, bell(2.6, 520, 45), 600, { seed: 21 }).slice(-23);
  assert.notEqual(A.release(tr, HEAD, startOf(tr), { dist: 2.4 }).kind, 'pull');
  assert.equal(A.release(tr, HEAD, startOf(tr), { dist: 2.4 }, { coneDeg: 45 }).kind, 'pull');
  for (const gScale of [0.3, 0.6, 1.2]) {
    const PP = { ...A.ALYX, gScale };
    for (const from of [
      [0.5, 1.2, -2.6],
      [-1.2, 2.2, -2],
      [0, 0.6, -3],
    ]) {
      const to = A.catchPoint([0.2, 1.1, -0.45], HEAD, PP);
      const L = A.ballistic(from, to, { eyeY: 1.6, P: PP });
      assert.ok(L.g <= 9.81 * gScale + 1e-9, 'the scaled g, stretched in time');
      const b = P.body('g', from);
      P.launch(b, from, L.v, { g: L.g, brakeAt: L.brakeAt, tau: L.tau, stopY: L.stopY });
      for (let i = 0; i < 900 && b.flight; i++) P.step(1 / 90, [b]);
      assert.ok(dist(b.p, to) < 0.05, gScale + ' ' + from + ' ' + dist(b.p, to));
    }
  }
});
