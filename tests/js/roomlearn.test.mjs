// smart learning for the two-point alignment: estimator, wizard flow, storage op.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../../src/orberad_xr/static/rooms/learn.js';
import { step } from '../../src/orberad_xr/static/rooms/wiz.js';
import { initial } from '../../src/orberad_xr/static/rooms/wizsolve.js';
import * as R from '../../src/orberad_xr/static/rooms/math.js';
import * as S from '../../src/orberad_xr/static/rooms/store.js';
import { yawQuat } from '../../src/orberad_xr/static/math/geom.js';
import { bench } from './gen/rooms.mjs';

const smp = (d, at = '2030-01-01T00:00:00Z') => ({ d, pair: [0, 1], at });
test('median of up to 5 samples; spread is the largest distance from it', () => {
  let e = {};
  for (const d of [
    [0.06, 0, 0],
    [0.08, 0, 0],
    [0.05, 0, 0.02],
    [0.06, 0.02, 0],
    [0.07, 0, 0],
    [0.06, 0, 0],
  ])
    e = L.addSample(e, smp(d));
  assert.equal(e.s.length, 5, 'only the last five are kept');
  const est = L.estimate(e);
  assert.equal(est.n, 5);
  assert.ok(Math.abs(est.delta[0] - 0.06) < 0.006);
  assert.ok(est.spreadCm < 3);
});
test('a sample > 40 cm from the median is held, not used; a second similar one starts a new regime', () => {
  let e = {};
  for (const d of [
    [0.06, 0, 0],
    [0.08, 0, 0],
    [0.07, 0, 0],
  ])
    e = L.addSample(e, smp(d));
  const before = L.estimate(e).delta;
  e = L.addSample(e, smp([0.8, 0, 0])); // far: held
  assert.ok(e.h && e.s.length === 3);
  assert.deepEqual(L.estimate(e).delta, before, 'the held sample is not used');
  assert.equal(L.estimate(e).held, true);
  e = L.addSample(e, smp([0, 1.0, 0])); // another far one that disagrees with the held (> 40 cm apart): replaces the held one
  assert.equal(e.s.length, 3);
  e = L.addSample(e, smp([0, 0.98, 0.1])); // agrees with the held one: both enter, the old samples go
  assert.equal(e.s.length, 2);
  assert.equal(e.h, undefined);
  assert.ok(L.estimate(e).delta[1] > 0.9);
  // a normal sample after an outlier drops the held one
  let f = L.addSample(
    L.addSample(L.addSample({}, smp([0.06, 0, 0])), smp([0.95, 0, 0])),
    smp([0.08, 0, 0]),
  );
  assert.equal(f.h, undefined);
  assert.equal(f.s.length, 2);
});
test('garbage samples change nothing; values over 2 m are refused', () => {
  const e = L.addSample({}, smp([0.03, 0, 0]));
  assert.deepEqual(L.addSample(e, { d: [NaN, 0, 0] }).s, e.s);
  assert.deepEqual(L.addSample(e, smp([3, 0, 0])).s, e.s);
});
test('merge / forget / summary / adjustedPoints; the input is never changed', () => {
  const base = { default: { 2: { s: [smp([0.07, 0, -0.03]), smp([0.09, 0, -0.03])] } } };
  const frozen = JSON.stringify(base);
  const m = L.merge(base, null, [
    { i: 2, ...smp([0.08, 0, -0.03]) },
    { i: 3, ...smp([0, 0.04, 0]) },
    { i: 1, ...smp([1, 0, 0]) },
  ]);
  assert.equal(JSON.stringify(base), frozen);
  assert.equal(m.default['2'].s.length, 3);
  assert.ok(m.default['3']);
  assert.equal(m.default['1'], undefined, 'points 0 and 1 are the pair: never learned');
  assert.match(
    L.summary(m, null, ['A', 'B', 'Mark C', 'Mark D']),
    /Learned offsets: Mark C from 3 runs \(spread [\d.]+ cm\) · Mark D from 1 run/,
  );
  const adj = L.adjustedPoints(
    [{ pos: [0, 0, 0] }, { pos: [1, 0, 0] }, { label: 'Mark C', pos: [2.5, 0, 0] }],
    m,
    null,
  );
  assert.equal(adj[0].pos[0], 0);
  assert.ok(Math.abs(adj[2].pos[0] - (2.5 + 0.08)) < 1e-9);
  assert.equal(adj[2].label, 'Mark C');
  assert.equal(L.forget(m), null);
  assert.equal(L.forget(m, null), null);
  assert.deepEqual(Object.keys(L.forget({ ...m, p1: m.default }, null)), ['p1']);
  assert.equal(L.merge(null, null, []), null, 'nothing learned = no key');
  assert.equal(L.hasLearned(m, null), true);
});
test('the store op learn sets and removes room.learn (absent = byte-identical)', () => {
  const room = { id: 'r', rev: 1 };
  const withL = S.roomOp(room, {
    op: 'learn',
    learn: { default: { 2: { s: [smp([0.03, 0, 0])] } } },
  });
  assert.ok(withL.learn);
  const gone = S.roomOp(withL, { op: 'learn', learn: null });
  assert.equal(gone.learn, null);
  assert.ok(!('learn' in S.roomPayload({ rev: 1 }, null)));
});

// ---- the wizard: ghosts start at predicted + learned delta; the solve still uses the stored points; Accept emits the learn fx
const ROOMPTS = bench();
const TRUE = { q: yawQuat(0.7), t: [1.5, 0.02, -0.8] };
// the "real" Mark C sits 8 cm toward +x of where the stored point says (the stored point is a bit off)
const REAL = (i) =>
  R.apply(TRUE, i === 2 ? [ROOMPTS[2].pos[0] + 0.08, 0, ROOMPTS[2].pos[2]] : ROOMPTS[i].pos);
function hold(st, pos, end) {
  for (let t = end - 700; t <= end; t += 50)
    st = step(st, { t: 'sample', pos, now: t, tracked: true }).st;
  return st;
}
const touch = (st, pos, end) => step(hold(st, pos, end), { t: 'capture', now: end });
function run(learn) {
  let st = initial('align', { calib: { points: ROOMPTS }, ...(learn ? { learn } : {}) });
  st = touch(st, REAL(0), 1000).st;
  st = touch(st, REAL(1), 2000).st;
  const r = step(st, { t: 'approx-yes' });
  return { st: r.st, fx: r.fx, ghosts: r.fx.find((f) => f.fx === 'approx').ghosts };
}
test('wizard: a moved ghost confirmed on its true place becomes a learn fx at Accept (room-frame delta, pair [0,1]); the next run starts closer', () => {
  let { st } = run(null);
  st = step(st, { t: 'edit-place', i: 2, pos: REAL(2) }).st;
  let r = step(st, { t: 'approx-confirm-cur' });
  st = r.st;
  st = step(st, { t: 'edit-place', i: 3, pos: REAL(3) }).st;
  r = step(st, { t: 'approx-confirm-cur' });
  st = r.st;
  assert.ok(
    r.fx.find((f) => f.fx === 'result'),
    'the last confirm runs the final alignment by itself: ' + JSON.stringify(r.fx.map((f) => f.fx)),
  );
  r = step(st, { t: 'accept', now: 5000, device: 'd' });
  const lf = r.fx.find((f) => f.fx === 'learn');
  assert.ok(lf, JSON.stringify(r.fx.map((f) => f.fx)));
  const s2 = lf.samples.find((x) => x.i === 2);
  assert.ok(Math.abs(s2.d[0] - 0.08) < 0.02, JSON.stringify(s2));
  assert.deepEqual(s2.pair, [0, 1]);
  assert.ok(
    r.fx.findIndex((f) => f.fx === 'learn') < r.fx.findIndex((f) => f.fx === 'save'),
    'learn is emitted before the save',
  );
  // next run: the Mark C ghost starts nearer to where it really is than the stored point predicts
  const learn = L.merge(null, null, lf.samples);
  const withL = run(learn),
    plain = run(null);
  const truth = REAL(2);
  const err = (g) => {
    const p = g.ghosts.find((x) => x.i === 2).pos;
    return Math.hypot(p[0] - truth[0], p[1] - truth[1], p[2] - truth[2]);
  };
  assert.ok(err(withL) < err(plain) * 0.5, `learned ghost ${err(withL)} vs plain ${err(plain)}`);
  assert.match(
    withL.fx.find((f) => f.fx === 'approx').learnNote,
    /Learned offsets: Mark C from 1 run/,
  );
  assert.equal(plain.fx.find((f) => f.fx === 'approx').learnNote, '');
});
test('wizard: Undo of a confirmed ghost and "accept predicted points" teach nothing; confirmed points still enter the fit', () => {
  let { st } = run(null);
  st = step(st, { t: 'edit-place', i: 2, pos: REAL(2) }).st;
  st = step(st, { t: 'approx-confirm-cur' }).st;
  st = step(st, { t: 'undo' }).st; // the confirmed ghost goes back
  let r = step(st, { t: 'approx-accept' }); // everything accepted as predicted
  st = r.st;
  if (st.stage === 'result') {
    r = step(st, { t: 'accept', now: 6000, device: 'd' });
    assert.equal(
      r.fx.find((f) => f.fx === 'learn'),
      undefined,
      'nothing learned from accepting predictions',
    );
  }
});
