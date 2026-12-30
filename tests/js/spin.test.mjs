// turning a group sphere by its glass, with lagging inner layers. No DOM; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../../src/orberad_xr/static/grab/spin.js';

const near = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);
const angleOf = (q) => 2 * Math.acos(Math.min(1, Math.abs(q[3])));
const yawStep = (rad) => [0, Math.sin(rad / 2), 0, Math.cos(rad / 2)];

test('arcQuat maps a to b; omegaOf recovers the angular velocity', () => {
  const q = W.arcQuat([1, 0, 0], [0, 0, -1]);
  const v = W.rotate(q, [1, 0, 0]);
  near(v[0], 0, 1e-9);
  near(v[2], -1, 1e-9);
  assert.deepEqual(W.arcQuat([0, 1, 0], [0, 2, 0]), [0, 0, 0, 1]);
  const opp = W.rotate(W.arcQuat([1, 0, 0], [-1, 0, 0]), [1, 0, 0]);
  near(opp[0], -1, 1e-9);
  const w = W.omegaOf(yawStep(0.02), 0.01);
  near(w[1], 2, 1e-6);
  near(w[0], 0, 1e-9);
});

test('the shell turns exactly with the hand; agents follow at about 0.6 of its rate and the inner cloud at about 0.3, lagging', () => {
  const st = W.create();
  const hz = 90,
    rate = 2; // rad/s about y
  const prev = [0, 0, 0];
  let first = null;
  for (let i = 0; i < hz * 4; i++) {
    W.step(st, 1 / hz, { dq: yawStep(rate / hz) });
    if (i === 3) first = st.w[1][1];
  }
  near(angleOf(st.q[0]) > 0 ? 1 : 0, 1, 0);
  near(st.hw[1], rate, 0.01, 'the hand rate');
  near(st.w[1][1] / rate, 0.6, 0.03, 'agents layer');
  near(st.w[2][1] / rate, 0.3, 0.03, 'inner layer');
  assert.ok(first < st.w[1][1] * 0.5, `lag: the agents start slower (${first})`);
  void prev;
});

test('release keeps the sphere spinning and it decays; the interior keeps turning a little after the shell stops', () => {
  const st = W.create();
  for (let i = 0; i < 180; i++) W.step(st, 1 / 90, { dq: yawStep(3 / 90) });
  W.step(st, 1 / 90, { release: true });
  near(st.w[0][1], 3, 0.1, 'released with the hand rate');
  const e0 = W.energy(st);
  let e = e0,
    stoppedShell = null;
  for (let i = 0; i < 90 * 20; i++) {
    W.step(st, 1 / 90, {});
    const e2 = W.energy(st);
    assert.ok(e2 <= e + 1e-12, `energy grew at ${i}: ${e} -> ${e2}`);
    e = e2;
    if (stoppedShell == null && Math.abs(st.w[0][1]) < 0.05)
      stoppedShell = { inner: Math.abs(st.w[2][1]) };
  }
  assert.ok(
    stoppedShell && stoppedShell.inner > 0.02,
    `the inner layer still turns when the shell has stopped: ${JSON.stringify(stoppedShell)}`,
  );
  assert.equal(st.sleep, true);
  for (const l of [0, 1, 2]) near(Math.hypot(...st.q[l]), 1, 1e-9, 'unit quaternion');
});

test('bounded: a violent hand is capped; reduced motion spins instantly with no inertia; no allocation across steps', () => {
  const st = W.create();
  for (let i = 0; i < 20; i++) W.step(st, 1 / 90, { dq: yawStep(1.5) });
  for (const l of [0, 1, 2]) assert.ok(Math.hypot(...st.w[l]) <= W.SPIN.wMax + 1e-9);
  assert.ok(Math.hypot(...st.hw) <= W.SPIN.wMax + 1e-9);
  const r = W.create();
  W.step(r, 1 / 90, { dq: yawStep(0.4), reduced: true });
  assert.deepEqual(r.q[1], r.q[0]);
  assert.deepEqual(r.q[2], r.q[0]);
  W.step(r, 1 / 90, { release: true, reduced: true });
  assert.deepEqual(r.w, [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]);
  const q1 = st.q[1],
    w1 = st.w[1];
  W.step(st, 1 / 90, {});
  assert.equal(st.q[1], q1);
  assert.equal(st.w[1], w1);
});

test('a carried sphere: the agents and the inner cloud trail behind the glass and catch up', async () => {
  const S = await import('../../src/orberad_xr/static/grab/spin.js');
  const tr = S.trailCreate();
  S.trailStep(tr, [0, 1.5, -2], 1 / 90);
  // the shell moves right at 0.4 m/s for 0.5 s
  let c = [0, 1.5, -2];
  for (let i = 0; i < 45; i++) {
    c = [c[0] + 0.4 / 90, c[1], c[2]];
    S.trailStep(tr, c, 1 / 90, { radius: 0.5 });
  }
  assert.ok(tr.o[1][0] < -0.005, `agents lag behind: ${tr.o[1][0]}`);
  assert.ok(tr.o[2][0] < tr.o[1][0], 'the inner cloud lags more (softer spring)');
  assert.deepEqual(tr.o[0], [0, 0, 0], 'the glass itself never lags');
  assert.ok(Math.abs(tr.o[2][0]) <= S.TRAIL.max * 0.5 + 1e-9, 'capped');
  // it stops: they catch up and come to rest at the centre
  for (let i = 0; i < 90 * 3; i++) S.trailStep(tr, c, 1 / 90, { radius: 0.4 });
  assert.ok(Math.hypot(...tr.o[1]) < 1e-3 && Math.hypot(...tr.o[2]) < 1e-3, JSON.stringify(tr.o));
  assert.equal(tr.sleep, true);
  // a big jump (a drop) is capped; reduced motion: no lag at all
  S.trailStep(tr, [c[0] + 3, c[1], c[2]], 1 / 90, { radius: 0.4 });
  assert.ok(Math.hypot(...tr.o[1]) <= S.TRAIL.max * 0.4 + 1e-9);
  S.trailStep(tr, [c[0] + 3, c[1], c[2]], 1 / 90, { radius: 0.4, reduced: true });
  assert.deepEqual(tr.o, [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]);
});

// ---- ambient layered rotation and breathing -------------------------------

test('ambientRates turns layers 1 and 2 about the axis by w1*t and w2*t, layer 0 untouched', () => {
  const axis = [0, 1, 0];
  const r = W.ambientRates(0.2, 1);
  near(r.w1, W.AMB.rate, 1e-12);
  near(r.w2, W.AMB.rate * W.AMB.inner, 1e-12);
  const rn = W.ambientRates(0.8, 1);
  near(rn.w1, -W.AMB.rate, 1e-12);
  near(rn.w2, -W.AMB.rate * W.AMB.inner, 1e-12);
  assert.deepEqual(W.ambientRates(0.2, 0), { w1: 0, w2: 0 });
  assert.deepEqual(W.ambientRates(0.2, 1, { ...W.AMB, on: 0 }), { w1: 0, w2: 0 });

  const st = W.create();
  const t = 1.25;
  for (let i = 0; i < 5; i++) W.step(st, t / 5, { ambient: { w1: r.w1, w2: r.w2, axis } });
  assert.deepEqual(st.q[0], [0, 0, 0, 1], 'layer 0 is untouched');
  const v = [1, 0, 0];
  const q1 = W.rotate(st.q[1], v),
    e1 = W.rotate(yawStep(r.w1 * t), v);
  const q2 = W.rotate(st.q[2], v),
    e2 = W.rotate(yawStep(r.w2 * t), v);
  for (let i = 0; i < 3; i++) {
    near(q1[i], e1[i], 1e-6, 'layer 1');
    near(q2[i], e2[i], 1e-6, 'layer 2');
  }
  assert.equal(st.sleep, false, 'ambient keeps the spin stepping');
  for (const l of [0, 1, 2]) near(Math.hypot(...st.q[l]), 1, 1e-9);
});

test('ambient works along a tilted axis, rigid turns still compose, reduced and W 0 do nothing', () => {
  const axis = [0, Math.SQRT1_2, Math.SQRT1_2];
  const st = W.create();
  W.step(st, 0.5, { ambient: { w1: 1, w2: 2, axis } });
  const th = 0.5;
  const qe = [0, axis[1] * Math.sin(th / 2), axis[2] * Math.sin(th / 2), Math.cos(th / 2)];
  const got = W.rotate(st.q[1], [1, 0, 0]),
    want = W.rotate(qe, [1, 0, 0]);
  for (let i = 0; i < 3; i++) near(got[i], want[i], 1e-6, 'tilted axis');
  // a rigid turn (two-hand) puts every layer on layer 0 and zeroes inertia
  const rg = W.create();
  W.step(rg, 1 / 90, { dq: yawStep(0.2), rigid: true });
  assert.deepEqual(rg.q[1], rg.q[0]);
  assert.deepEqual(rg.q[2], rg.q[0]);
  W.step(rg, 1 / 90, { dq: yawStep(0.1), rigid: true });
  assert.deepEqual(rg.q[1], rg.q[0]);
  assert.deepEqual(rg.q[2], rg.q[0]);
  // reduced motion: no ambient and layers snap to the glass
  const rd = W.create();
  W.step(rd, 0.5, { ambient: { w1: 1, w2: 2, axis: [0, 1, 0] }, reduced: true });
  assert.deepEqual(rd.q[0], [0, 0, 0, 1]);
  assert.deepEqual(rd.q[1], rd.q[0]);
  assert.deepEqual(rd.q[2], rd.q[0]);
  // W 0 (zero rates): nothing moves, the spin stays asleep
  const z = W.create();
  const before = JSON.stringify(z.q);
  W.step(z, 0.5, { ambient: { w1: 0, w2: 0, axis: [0, 1, 0] } });
  assert.equal(JSON.stringify(z.q), before);
  assert.equal(z.sleep, true);
});

test('breathStep integrates the phase, breathOf is 0 on layer 0 and pi/2 ahead on layer 2', () => {
  near(W.breathStep(0.2, 1, 1), 0.2 + (2 * Math.PI) / W.AMB.breathS, 1e-12);
  assert.equal(W.breathStep(0.2, 1, 0), 0.2);
  assert.equal(W.breathStep(0.2, 1, 1, { ...W.AMB, on: 0 }), 0.2);
  assert.equal(W.breathOf(0.5, 0, 1), 0);
  near(W.breathOf(0.5, 1, 1), W.AMB.breath * Math.sin(0.5), 1e-12);
  near(W.breathOf(0.5, 2, 1), W.AMB.breath * Math.cos(0.5), 1e-12);
  assert.equal(W.breathOf(0.5, 1, 0), 0);
  assert.equal(W.breathOf(0.5, 1, 1, { ...W.AMB, on: 0 }), 0);
});

// ---- the ambient turn is an excitation that only the user starts and that dies away -------------------------
const ang = (a, b) =>
  (2 *
    Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) *
    180) /
  Math.PI;
// one frame of the scene's driver (the scene's stepBodies): decay, kick by the user's angular speed, follow, step
function drive(st, S, dt, uw = 0, held = false) {
  S.A = W.ambKick(W.ambDecay(S.A, dt), uw);
  S.W = W.ambFollow(S.W, S.A, dt, held);
  W.step(st, dt, S.W > 0 ? { ambient: { ...W.ambientRates(0.2, S.W), axis: [0, 1, 0] } } : {});
}

test('kick and decay maths: saturating, exponential, exactly 0 below the floor', () => {
  assert.equal(W.ambKick(0, 0), 0);
  assert.ok(Math.abs(W.ambKick(0, W.AMB.kickW) - (1 - Math.exp(-1))) < 1e-12);
  assert.ok(W.ambKick(0, 100) <= 1 && W.ambKick(0, 100) > 0.999);
  assert.equal(W.ambKick(0.9, 0.1), 0.9, 'a slow turn never lowers what is there');
  assert.ok(W.ambKick(0.2, 3) > W.ambKick(0.2, 1), 'monotone in the speed');
  assert.ok(Math.abs(W.ambDecay(1, W.AMB.decayS) - Math.exp(-1)) < 1e-12);
  assert.equal(W.ambDecay(0.0205, 0.1), 0, 'below the floor: exactly 0');
  assert.ok(W.ambDecay(0.03, 0.1) > 0.02);
  assert.equal(W.ambKick(0, 5, { ...W.AMB, on: 0 }), 0);
  assert.equal(W.ambFollow(0.5, 1, 0.1, true), 0, 'held: no turn');
  assert.equal(W.ambFollow(0.8, 0.3, 0.01, false), 0.3, 'down at once with A');
  assert.ok(Math.abs(W.ambFollow(0, 1, 0.12, false) - 0.1) < 1e-12, 'up over easeS');
  assert.ok(Math.abs(W.dqSpeed([0, Math.sin(0.05), 0, Math.cos(0.05)], 0.1) - 1) < 1e-9);
});

test('an untouched sphere is exactly still for 10 s (no autonomous turn, no breathing)', () => {
  const st = W.create(),
    S = { A: 0, W: 0 };
  const q0 = st.q.map((q) => q.slice());
  for (let t = 0; t < 10; t += 1 / 72) drive(st, S, 1 / 72);
  for (let l = 0; l < 3; l++) assert.equal(ang(q0[l], st.q[l]), 0, `layer ${l}`);
  assert.equal(S.W, 0);
  assert.equal(W.breathOf(1.1, 1, S.W), 0);
});

test('a user turn excites the layers, they slow below 0.5 deg/s within 3 x decayS and then stop', () => {
  const st = W.create(),
    S = { A: 0, W: 0 },
    dt = 1 / 72;
  for (let t = 0; t < 0.5; t += dt) drive(st, S, dt, 2, true); // a 2 rad/s turn while held: no ambient turn yet
  assert.ok(S.A > 0.7 && S.W === 0, JSON.stringify(S));
  const rate = () => {
    const a = st.q[2].slice();
    drive(st, S, dt);
    return ang(a, st.q[2]) / dt;
  };
  let peak = 0,
    t = 0;
  for (; t < 2; t += dt) peak = Math.max(peak, rate());
  assert.ok(peak > 2, `excited: ${peak} deg/s`);
  for (; t < 3 * W.AMB.decayS; t += dt) rate();
  assert.ok(rate() < 0.5, 'slow after 3 decay times');
  for (; t < 6 * W.AMB.decayS; t += dt) rate();
  assert.equal(S.A, 0);
  assert.equal(S.W, 0);
  const q1 = st.q.map((q) => q.slice());
  for (let k = 0; k < 720; k++) drive(st, S, dt);
  for (let l = 0; l < 3; l++) assert.equal(ang(q1[l], st.q[l]), 0, 'stopped');
});
