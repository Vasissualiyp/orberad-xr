// the per-ghost residual log of the approximate alignment and the data-driven uncertainty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../../src/orberad_xr/static/rooms/wiz.js';
import { initial } from '../../src/orberad_xr/static/rooms/wizsolve.js';
import * as R from '../../src/orberad_xr/static/rooms/math.js';
import { yawQuat } from '../../src/orberad_xr/static/math/geom.js';
import { bench } from './gen/rooms.mjs';

const ROOMPTS = bench();
const TRUE = { q: yawQuat(0.7), t: [1.5, 0.02, -0.8] };
const sess = (i) => R.apply(TRUE, ROOMPTS[i].pos);
function hold(st, pos, end) {
  for (let t = end - 700; t <= end; t += 50)
    st = step(st, { t: 'sample', pos, now: t, tracked: true }).st;
  return st;
}
const touch = (st, pos, end) => step(hold(st, pos, end), { t: 'capture', now: end });

test('confirming a ghost after a 10 degree yaw error emits a log fx whose angle is 10 +- 1 deg', () => {
  // the two touched session points carry a 10 deg yaw error about their midpoint (the two-point frame is 10 deg off there)
  const a0 = sess(0),
    b0 = sess(1);
  const mid = [(a0[0] + b0[0]) / 2, (a0[2] + b0[2]) / 2];
  const err = (10 * Math.PI) / 180;
  const q = yawQuat(err);
  const rot = (v) => R.apply({ q, t: [0, 0, 0] }, v);
  const rm = rot([mid[0], 0, mid[1]]);
  const T_err = { q, t: [mid[0] - rm[0], 0, mid[1] - rm[2]] };
  const a = R.apply(T_err, a0),
    b = R.apply(T_err, b0);
  let st = initial('align', { calib: { points: ROOMPTS } });
  st = touch(st, a, 1000).st;
  let r = touch(st, b, 2000);
  st = r.st;
  assert.equal(r.fx.find((f) => f.fx === 'approx').phase, 'ask');
  st = step(st, { t: 'approx-yes' }).st;
  // release ghost 2 where it really is (the true session point of Mark C)
  st = step(st, { t: 'edit-place', i: 2, pos: sess(2) }).st;
  r = step(st, { t: 'approx-confirm-cur' });
  const log = r.fx.find((f) => f.fx === 'log');
  assert.ok(log, JSON.stringify(r.fx));
  assert.match(log.text, /^approx ghost Mark C: err /);
  const m = /angle\s+(-?\d+(?:\.\d+)?)/.exec(log.text);
  assert.ok(m, log.text);
  const ang = Number(m[1]);
  assert.ok(Math.abs(Math.abs(ang) - 10) <= 1, `angle ${ang}: ${log.text}`);
  assert.match(log.text, /tip (cal|raw)/);
});

test('approxCondition uses the measured mismatch as a floor on the touch uncertainty', () => {
  const c0 = R.approxCondition(ROOMPTS, 1.5, 0);
  const c20 = R.approxCondition(ROOMPTS, 1.5, 20);
  assert.ok(c20.worstCm > c0.worstCm, JSON.stringify([c0, c20]));
  assert.ok(
    c20.unc.every((u, i) => u.cm > c0.unc[i].cm),
    JSON.stringify([c0.unc, c20.unc]),
  );
});
