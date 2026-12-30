// Why a two-point approximate alignment can put the other points far off, measured with a seeded
// simulator of made-up rooms: a ground-truth session frame (yaw + translation, optionally a small
// tilt), controller noise per coordinate, the level-only two-point predictor against the one with a
// tilt prior learned by an earlier full alignment, and the conditioning of the pair.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../src/orberad_xr/static/rooms/math.js';
import { step } from '../../src/orberad_xr/static/rooms/wiz.js';
import { initial } from '../../src/orberad_xr/static/rooms/wizsolve.js';
import { yawQuat } from '../../src/orberad_xr/static/math/geom.js';
import { weakRoom, wideRoom } from './gen/rooms.mjs';

// a badly conditioned room (points 3 and 4 far from the first pair) and a well conditioned one
const WEAK = weakRoom();
const GOOD = wideRoom();

// the tilt of the tilted sessions, degrees about x and z
const TX = 1.1,
  TZ = -0.7;

function rng(seed) {
  let s = seed >>> 0;
  const u = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s + 0.5) / 4294967296;
  };
  return { u, g: () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()) };
}
const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const pct = (a, f) => {
  const b = a.slice().sort((x, y) => x - y);
  return b[Math.min(b.length - 1, Math.floor(b.length * f))] * 100;
};
function session(r, pts, tilt, sigma) {
  const T = R.compose(
    { q: yawQuat(r.u() * 2 * Math.PI), t: [r.u() * 4 - 2, (r.u() - 0.5) * 0.06, r.u() * 4 - 2] },
    { q: R.tiltQuat(tilt), t: [0, 0, 0] },
  );
  const truth = pts.map((p) => R.apply(T, p));
  return { truth, meas: truth.map((p) => p.map((v) => v + sigma * r.g())) };
}
// error of every ghost (points 3..n) predicted from the first two, the old way (level) and with the prior an earlier full
// alignment of the same room (all its points, other noise) stored
function simulate(pts, tilt, sigma, { trials = 600, seed = 1 } = {}) {
  const r = rng(seed);
  const old = [],
    neu = [],
    three = [],
    threeNew = [];
  let learned = 0;
  for (let k = 0; k < trials; k++) {
    const A = session(r, pts, tilt, sigma);
    const full = R.solveBest(pts, A.meas, null);
    const prior = full.model === 'tilt' ? full.tilt : null;
    if (prior) learned++;
    const B = session(r, pts, tilt, sigma);
    const o = R.approxFromTwo(pts.slice(0, 2), B.meas.slice(0, 2));
    const n = R.approxFromTwo(pts.slice(0, 2), B.meas.slice(0, 2), prior);
    for (let i = 2; i < pts.length; i++) {
      old.push(d3(R.apply(o.T, pts[i]), B.truth[i]));
      neu.push(d3(R.apply(n.T, pts[i]), B.truth[i]));
    }
    if (pts.length > 3) {
      const s3 = R.solveYawT(pts.slice(0, 3), B.meas.slice(0, 3));
      const s3n = R.solveBest(pts.slice(0, 3), B.meas.slice(0, 3), prior);
      for (let i = 3; i < pts.length; i++) {
        three.push(d3(R.apply(s3.T, pts[i]), B.truth[i]));
        threeNew.push(d3(R.apply(s3n.T, pts[i]), B.truth[i]));
      }
    }
  }
  return {
    learned: learned / trials,
    old: { med: pct(old, 0.5), p90: pct(old, 0.9) },
    neu: { med: pct(neu, 0.5), p90: pct(neu, 0.9) },
    three: { med: pct(three, 0.5) },
    threeNew: { med: pct(threeNew, 0.5) },
  };
}

test('tiltQuat / tiltOf round trip: q = yaw * tilt, the tilt is a rotation about a horizontal axis', () => {
  for (const [tilt, yaw] of [
    [[1.2, -0.7], 0.4],
    [[0, 2], -2.9],
    [[-0.3, 0], 1.7],
    [[0, 0], 0.2],
  ]) {
    const q = R.compose({ q: yawQuat(yaw), t: [0, 0, 0] }, { q: R.tiltQuat(tilt), t: [0, 0, 0] }).q;
    const t = R.tiltOf(q);
    assert.ok(
      Math.abs(t.vec[0] - tilt[0]) < 1e-6 && Math.abs(t.vec[1] - tilt[1]) < 1e-6,
      JSON.stringify(t),
    );
    assert.ok(Math.abs(t.deg - Math.hypot(...tilt)) < 1e-6);
    assert.ok(Math.abs(Math.atan2(Math.sin(t.yaw - yaw), Math.cos(t.yaw - yaw))) < 1e-6);
  }
});

test('fitRigid recovers an exact tilted frame; a straight line or two points is refused', () => {
  const T = R.compose(
    { q: yawQuat(2.1), t: [0.7, 0.03, -1.4] },
    { q: R.tiltQuat([1.5, -0.8]), t: [0, 0, 0] },
  );
  const f = R.fitRigid(
    WEAK,
    WEAK.map((p) => R.apply(T, p)),
  );
  assert.ok(f.residualCm < 1e-6, f.residualCm);
  for (const p of WEAK) assert.ok(d3(R.apply(f.T, p), R.apply(T, p)) < 1e-8);
  assert.equal(R.fitRigid(WEAK.slice(0, 2), WEAK.slice(0, 2)), null);
  assert.equal(
    R.fitRigid(
      [
        [0, 0, 0],
        [1, 0, 0],
        [2, 0, 0],
      ],
      [
        [0, 0, 0],
        [1, 0, 0],
        [2, 0, 0],
      ],
    ),
    null,
  );
});

test('solveBest takes the tilt only when the points show it (F test), stays level otherwise, and carries a prior', () => {
  const T = R.compose(
    { q: yawQuat(-0.6), t: [1, 0, 2] },
    { q: R.tiltQuat([TX, TZ]), t: [0, 0, 0] },
  );
  const exact = R.solveBest(
    WEAK,
    WEAK.map((p) => R.apply(T, p)),
  );
  assert.equal(exact.model, 'tilt');
  assert.ok(
    Math.abs(exact.tilt[0] - TX) < 1e-3 && Math.abs(exact.tilt[1] - TZ) < 1e-3,
    JSON.stringify(exact.tilt),
  );
  assert.ok(exact.fit.levelCm > 3 && exact.fit.fullCm < 1e-4, JSON.stringify(exact.fit));
  const level = R.solveBest(
    WEAK,
    WEAK.map((p) => R.apply({ q: yawQuat(0.3), t: [0, 0.02, 0] }, p)),
  );
  assert.equal(level.model, 'level');
  assert.equal(level.tilt, null);
  // two points: no fit at all, the prior is applied as given
  const two = R.solveBest(
    WEAK.slice(0, 2),
    WEAK.slice(0, 2).map((p) => R.apply(T, p)),
    [TX, TZ],
  );
  assert.equal(two.model, 'prior');
  assert.equal(two.fit, null);
  for (const p of WEAK) assert.ok(d3(R.apply(two.T, p), R.apply(T, p)) < 1e-6);
  // a tilt beyond tiltMaxDeg is not believed (a mismatched point, not a tilted floor)
  const big = R.compose({ q: yawQuat(0), t: [0, 0, 0] }, { q: R.tiltQuat([6, 0]), t: [0, 0, 0] });
  assert.notEqual(
    R.solveBest(
      WEAK,
      WEAK.map((p) => R.apply(big, p)),
    ).model,
    'tilt',
  );
  // noise only: a false tilt is rare (F at 95 %)
  const r = rng(5);
  let falses = 0;
  for (let k = 0; k < 400; k++)
    if (R.solveBest(WEAK, session(r, WEAK, [0, 0], 0.01).meas).model === 'tilt') falses++;
  assert.ok(falses / 400 < 0.08, falses);
});

test('a small tilt makes the two-point ghosts miss by several cm; the learned prior brings them within 3 cm', () => {
  const s = simulate(WEAK, [TX, TZ], 0.005);
  // before (level only): the far ghosts miss by about the tilt angle x their lever, even with 5 mm touches
  assert.ok(s.old.med > 6, JSON.stringify(s.old));
  // the third point does not fix a tilt with the level-only solve either (the fourth ghost is still off)
  assert.ok(s.three.med > 5, JSON.stringify(s.three));
  // after: one earlier full alignment learned the tilt, and the two-point prediction is within 3 cm (median)
  assert.ok(s.learned > 0.95, String(s.learned));
  assert.ok(s.neu.med < 3, JSON.stringify(s.neu));
  assert.ok(s.threeNew.med < 2, JSON.stringify(s.threeNew));
});

test('without a tilt the weak pair is ill-conditioned: noise alone is amplified, and the pair is flagged weak', () => {
  const s = simulate(WEAK, [0, 0], 0.01);
  // yaw from a short horizontal baseline, ghosts several metres away
  assert.ok(s.old.med > 2 && s.old.p90 > 4.5, JSON.stringify(s.old));
  // the prior changes nothing when there is no tilt (rarely learned, then small)
  assert.ok(Math.abs(s.neu.med - s.old.med) < 0.5, JSON.stringify(s));
  const c = R.approxCondition(WEAK);
  assert.equal(c.weak, true);
  assert.ok(c.lever > 2.5 && c.worstCm > 10, JSON.stringify(c));
  assert.equal(c.unc.reduce((b, u) => (u.cm > b.cm ? u : b)).i, 2); // the far ghost (point 3) is the one to confirm first
});

test('a well-conditioned pair predicts every other point within 3 cm (5-10 mm touches), tilted or not once the prior is known', () => {
  for (const sigma of [0.005, 0.01]) {
    const flat = simulate(GOOD, [0, 0], sigma, { seed: 3 });
    assert.ok(flat.old.p90 < 3 && flat.neu.p90 < 3, JSON.stringify(flat));
    const tilted = simulate(GOOD, [0.8, 0.6], sigma, { seed: 4 });
    assert.ok(tilted.neu.med < 3, JSON.stringify(tilted));
  }
  assert.equal(R.approxCondition(GOOD).weak, false);
  // close together across the floor (0.6 m) is weak whatever the rest
  assert.equal(
    R.approxCondition([
      [0, 0, 0],
      [0.6, 1.5, 0],
      [0.3, 0, 0.3],
    ]).weak,
    true,
  );
});

// ---- the wizard: the prior is used, the conditioning is reported, an alignment that shows a tilt stores it
function hold(st, pos, end) {
  for (let t = end - 700; t <= end; t += 50)
    st = step(st, { t: 'sample', pos, now: t, tracked: true }).st;
  return st;
}
const touch = (st, pos, end) => step(hold(st, pos, end), { t: 'capture', now: end });
const CALIB = WEAK.map((pos, i) => ({ label: 'P' + (i + 1), pos, use: true }));
const TRUE = R.compose(
  { q: yawQuat(0.9), t: [0.4, 0.01, -0.6] },
  { q: R.tiltQuat([TX, TZ]), t: [0, 0, 0] },
);

test('wizard: a full alignment of a tilted room stores aligned.tilt; the next two-point approximation predicts with it', () => {
  let st = initial('align', { calib: { points: CALIB } });
  let r = touch(st, R.apply(TRUE, WEAK[0]), 1000);
  st = r.st;
  r = touch(st, R.apply(TRUE, WEAK[1]), 2000);
  st = r.st;
  const ask = r.fx.find((f) => f.fx === 'approx');
  assert.equal(ask.phase, 'ask');
  assert.equal(ask.weak, true);
  assert.equal(ask.far, 2);
  assert.equal(ask.farLabel, 'P3');
  // hM: how far apart the first two points are across the floor
  assert.ok(Math.abs(ask.hM - Math.hypot(WEAK[1][0], WEAK[1][2])) < 0.02 && ask.worstCm > 10);
  st = step(st, { t: 'approx-no' }).st;
  r = touch(st, R.apply(TRUE, WEAK[2]), 3000);
  st = r.st;
  r = touch(st, R.apply(TRUE, WEAK[3]), 4000);
  st = r.st;
  const res = r.fx.find((f) => f.fx === 'result');
  assert.equal(res.model, 'tilt');
  assert.ok(
    Math.abs(res.tilt[0] - TX) < 0.01 && Math.abs(res.tilt[1] - TZ) < 0.01,
    JSON.stringify(res.tilt),
  );
  assert.ok(res.residualCm < 0.1, String(res.residualCm));
  const save = step(st, { t: 'accept', now: 5000 }).fx.find((f) => f.fx === 'save');
  assert.deepEqual(save.patch.aligned.tilt, res.tilt);

  // the next run (another session frame, same room tilt): two points, Yes, the ghosts land on the real points
  const TRUE2 = R.compose(
    { q: yawQuat(-2.2), t: [1.1, -0.02, 0.3] },
    { q: R.tiltQuat([TX, TZ]), t: [0, 0, 0] },
  );
  const room = { calib: { points: CALIB }, aligned: { ...save.patch.aligned } };
  for (const [rm, tol, far] of [
    [room, 0.005, false],
    [{ calib: { points: CALIB } }, 0.05, true],
  ]) {
    st = initial('align', rm);
    st = touch(st, R.apply(TRUE2, WEAK[0]), 1000).st;
    st = touch(st, R.apply(TRUE2, WEAK[1]), 2000).st;
    const on = step(st, { t: 'approx-yes' }).fx.find((f) => f.fx === 'approx');
    const errs = on.ghosts.map((g) => d3(g.pos, R.apply(TRUE2, WEAK[g.i])));
    if (far)
      assert.ok(Math.max(...errs) > tol, JSON.stringify(errs)); // without the prior (level only): off
    else {
      assert.ok(Math.max(...errs) < tol, JSON.stringify(errs));
      assert.deepEqual(on.tilt, res.tilt);
    }
  }
});

test('wizard: a level room stores no tilt and a stored prior survives an alignment that cannot test it', () => {
  const L = { q: yawQuat(0.2), t: [0, 0, 0] };
  let st = initial('align', { calib: { points: CALIB } });
  let r;
  for (let i = 0; i < 4; i++) {
    if (i === 2) st = step(st, { t: 'approx-no' }).st;
    r = touch(st, R.apply(L, WEAK[i]), 1000 * (i + 1));
    st = r.st;
  }
  assert.equal(r.fx.find((f) => f.fx === 'result').model, 'level');
  assert.equal(
    'tilt' in step(st, { t: 'accept', now: 9000 }).fx.find((f) => f.fx === 'save').patch.aligned,
    false,
  );
  // a two-point room (nothing to test the tilt with) keeps the prior it was given
  const two = {
    calib: { points: CALIB.slice(0, 2) },
    aligned: {
      at: '2030-01-05T00:00:00Z',
      strategy: 'calib',
      residual_cm: 1,
      floor_dy_cm: 0,
      tilt: [TX, TZ],
    },
  };
  st = initial('align', two);
  st = touch(st, R.apply(TRUE, WEAK[0]), 1000).st;
  r = touch(st, R.apply(TRUE, WEAK[1]), 2000);
  st = r.st;
  const res = r.fx.find((f) => f.fx === 'result');
  assert.equal(res.model, 'prior');
  for (const p of WEAK) assert.ok(d3(R.apply(res.T, p), R.apply(TRUE, p)) < 1e-6);
  assert.deepEqual(
    step(st, { t: 'accept', now: 3000 }).fx.find((f) => f.fx === 'save').patch.aligned.tilt,
    [TX, TZ],
  );
});
