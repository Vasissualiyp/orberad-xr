// approximate alignment from two points (pure solve, ghost prediction, confirmed vs predicted bookkeeping).
import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../../src/orberad_xr/static/rooms/wiz.js';
import { initial } from '../../src/orberad_xr/static/rooms/wizsolve.js';
import * as R from '../../src/orberad_xr/static/rooms/math.js';
import { yawQuat } from '../../src/orberad_xr/static/math/geom.js';
import { bench } from './gen/rooms.mjs';

const near = (a, b, tol = 1e-3) =>
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol, `${a} !~ ${b}`));
const ROOMPTS = bench();
const TRUE = { q: yawQuat(0.7), t: [1.5, 0.02, -0.8] };
const sess = (i) => R.apply(TRUE, ROOMPTS[i].pos);

function hold(st, pos, end) {
  for (let t = end - 700; t <= end; t += 50)
    st = step(st, { t: 'sample', pos, now: t, tracked: true }).st;
  return st;
}
function touch(st, pos, end) {
  const r = step(hold(st, pos, end), { t: 'capture', now: end });
  return r;
}
function twoPoints() {
  let st = initial('align', { calib: { points: ROOMPTS } });
  let r = touch(st, sess(0), 1000);
  st = r.st;
  assert.equal(r.fx.filter((f) => f.fx === 'approx').length, 0);
  r = touch(st, sess(1), 2000);
  return r;
}

test('approxFromTwo recovers the yaw and translation exactly and refuses nearly coincident points', () => {
  const r = R.approxFromTwo([ROOMPTS[0].pos, ROOMPTS[1].pos], [sess(0), sess(1)]);
  assert.ok(r.ok);
  near(R.apply(r.T, ROOMPTS[2].pos), sess(2));
  assert.ok(r.mismatchCm < 0.01);
  assert.equal(r.warn, false);
  // two room points 0.1 m apart horizontally (only vertically far): yaw is undefined
  const c = R.approxFromTwo(
    [
      [0, 0, 0],
      [0.1, 2, 0],
    ],
    [
      [0, 0, 0],
      [0.1, 2, 0],
    ],
  );
  assert.equal(c.ok, false);
  assert.equal(c.reason, 'close');
  assert.equal(R.approxFromTwo([[0, 0, 0]], [[0, 0, 0]]).ok, false);
  // a poor pair (distances 1 m apart) is still solved, with a warning
  const p = R.approxFromTwo(
    [
      [0, 0, 0],
      [2, 0, 0],
    ],
    [
      [0, 0, 0],
      [3, 0, 0],
    ],
  );
  assert.ok(p.ok && p.warn && Math.abs(p.mismatchCm - 100) < 0.01);
});

test('predictRest maps every stored point beyond the first two', () => {
  const g = R.predictRest(TRUE, ROOMPTS);
  assert.deepEqual(
    g.map((x) => x.i),
    [2, 3],
  );
  near(g[0].pos, sess(2));
});

test('statusOf shows an approximate alignment until it is finished', () => {
  const st = R.statusOf(
    { aligned: { strategy: 'calib', residual_cm: null, approx: true } },
    { code: 'calibrated', strategy: 'calib', T: R.IDENTITY },
  );
  assert.equal(st.text, '◎ approximate · refine');
  const ok = R.statusOf(
    { aligned: { strategy: 'calib', residual_cm: 1.5 } },
    { code: 'calibrated', strategy: 'calib', T: R.IDENTITY },
  );
  assert.equal(ok.text, '◎ calibrated 1.5 cm');
});

test('the second point asks; Yes pre-places the rest as ghosts and sets the frame', () => {
  const r = twoPoints();
  const ask = r.fx.find((f) => f.fx === 'approx');
  assert.equal(ask.phase, 'ask');
  assert.equal(r.st.stage, 'capture');
  const yes = step(r.st, { t: 'approx-yes' });
  const on = yes.fx.find((f) => f.fx === 'approx');
  assert.equal(on.phase, 'on');
  assert.deepEqual(
    on.ghosts.map((g) => g.i),
    [2, 3],
  );
  assert.equal(on.ghosts[0].label, '▶ Mark C'); // the ghost being placed carries the marker
  assert.equal(on.cur, 2);
  near(on.ghosts[0].pos, sess(2));
  near(R.apply(on.T, [0, 0, 0]), sess(0));
});

test('a room with only two stored points never asks; a close pair explains instead', () => {
  let st = initial('align', { calib: { points: ROOMPTS.slice(0, 2) } });
  st = touch(st, sess(0), 1000).st;
  const r = touch(st, sess(1), 2000);
  assert.equal(r.fx.filter((f) => f.fx === 'approx').length, 0);
  // stored points 0.2 m apart: toast, no prompt, flow goes on
  const close = [
    { label: 'a', pos: [0, 0, 0] },
    { label: 'b', pos: [0.2, 0, 0] },
    { label: 'c', pos: [1, 0, 1] },
  ];
  st = initial('align', { calib: { points: close } });
  st = touch(st, [0, 0, 0], 1000).st;
  const q = touch(st, [0.2, 0, 0], 2000);
  assert.equal(q.fx.filter((f) => f.fx === 'approx').length, 0);
  assert.ok(q.fx.some((f) => f.fx === 'toast' && /less than 0.3 m/.test(f.text)));
  assert.equal(q.st.approx.phase, 'declined');
});

test('No keeps the old flow byte for byte', () => {
  const r = twoPoints();
  const no = step(r.st, { t: 'approx-no' });
  assert.equal(no.fx.find((f) => f.fx === 'approx').phase, 'off');
  let st = touch(no.st, sess(2), 3000).st;
  const last = touch(st, sess(3), 4000);
  assert.ok(
    last.fx.some((f) => f.fx === 'result'),
    'the last stored point solves by itself',
  );
  // a trigger capture while the prompt is open is a No
  const cap = touch(r.st, sess(2), 3000);
  assert.equal(cap.st.points.length, 3);
  assert.equal(cap.st.approx.phase, 'declined');
});

test('moving a ghost only drafts it; Confirm takes it into the solve and the frame is solved again', () => {
  let st = step(twoPoints().st, { t: 'approx-yes' }).st;
  // a trigger capture does nothing while the ghosts are out
  const cap = touch(st, sess(2), 3000);
  assert.equal(cap.st.points.length, 2);
  assert.ok(cap.fx.some((f) => f.fx === 'toast'));
  // release ghost 2 on its real place (3 cm off): moved, NOT confirmed, still a ghost at the new spot
  let r = step(st, { t: 'edit-place', i: 2, pos: [sess(2)[0] + 0.03, sess(2)[1], sess(2)[2]] });
  st = r.st;
  let ap = r.fx.find((f) => f.fx === 'approx');
  assert.deepEqual(ap.confirmed, []);
  assert.deepEqual(
    ap.ghosts.map((g) => g.i),
    [2, 3],
  );
  assert.equal(ap.ghosts[0].moved, true);
  near(ap.ghosts[0].pos, [sess(2)[0] + 0.03, sess(2)[1], sess(2)[2]]);
  assert.equal(
    r.fx.some((f) => f.fx === 'marker'),
    false,
  );
  // Done now would not use it
  assert.equal(step(st, { t: 'done' }).fx.find((f) => f.fx === 'result').perCm[2], null);
  // Confirm: it is confirmed where it was moved, the remaining ghost is still to place
  r = step(st, { t: 'approx-confirm-cur' });
  st = r.st;
  ap = r.fx.find((f) => f.fx === 'approx');
  assert.deepEqual(ap.confirmed, [2]);
  assert.deepEqual(
    ap.ghosts.map((g) => g.i),
    [3],
  );
  assert.equal(ap.cur, 3);
  assert.ok(r.fx.some((f) => f.fx === 'marker' && f.i === 2));
  assert.equal(
    r.fx.some((f) => f.fx === 'result'),
    false,
    'not the last one: no final alignment yet',
  );
  // Done: ghost 3 was never confirmed, so it is not in the solve (per-point residual null)
  r = step(st, { t: 'done' });
  const res = r.fx.find((f) => f.fx === 'result');
  assert.ok(res);
  assert.equal(res.perCm[3], null);
  assert.ok(res.perCm[2] > 0 && res.perCm[2] < 5);
});

test('every Confirm solves the frame again from all confirmed points, so the remaining ghosts move; the last Confirm runs the final alignment', () => {
  // the stored room is a little off from the real one: point 2 is shifted by 0.3 m along the wall in the real room
  const real = [
    sess(0),
    sess(1),
    R.apply(TRUE, [ROOMPTS[2].pos[0] + 0.3, 0, ROOMPTS[2].pos[2]]),
    R.apply(TRUE, [ROOMPTS[3].pos[0] + 0.3, ROOMPTS[3].pos[1], ROOMPTS[3].pos[2]]),
  ];
  let st = step(twoPoints().st, { t: 'approx-yes' }).st;
  let r = step(st, { t: 'edit-place', i: 2, pos: real[2] });
  st = r.st;
  const before = r.fx
    .find((f) => f.fx === 'approx')
    .ghosts.find((g) => g.i === 3)
    .pos.slice();
  r = step(st, { t: 'approx-confirm-cur' });
  st = r.st;
  const ap1 = r.fx.find((f) => f.fx === 'approx');
  const after = ap1.ghosts.find((g) => g.i === 3).pos;
  // the frame now fits points 0, 1 and 2: ghost 3 moved (it is no longer where the two-point frame put it)
  assert.ok(
    Math.hypot(after[0] - before[0], after[2] - before[2]) > 0.02,
    JSON.stringify([before, after]),
  );
  assert.equal(r.fx.filter((f) => f.fx === 'result').length, 0);
  // confirm the last one at its real place: the final alignment runs by itself
  st = step(st, { t: 'edit-place', i: 3, pos: real[3] }).st;
  r = step(st, { t: 'approx-confirm-cur' });
  const res = r.fx.find((f) => f.fx === 'result');
  assert.ok(res, 'auto final after the last confirm');
  assert.equal(r.st.stage, 'result');
  assert.ok(res.residualCm != null && res.residualCm < 40);
  assert.ok(res.perCm[2] != null && res.perCm[3] != null);
});

test('Confirm without moving takes the predicted spot; confirming a point that was moved again after its confirm re-drafts it; undo order', () => {
  let st = step(twoPoints().st, { t: 'approx-yes' }).st;
  let r = step(st, { t: 'approx-confirm-cur' });
  st = r.st;
  assert.deepEqual(r.fx.find((f) => f.fx === 'approx').confirmed, [2]);
  near(st.approx.conf[2], sess(2));
  // a confirmed ghost gripped again: back to a draft, out of the solve
  r = step(st, { t: 'edit-place', i: 2, pos: [sess(2)[0] + 0.05, sess(2)[1], sess(2)[2]] });
  st = r.st;
  let ap = r.fx.find((f) => f.fx === 'approx');
  assert.deepEqual(ap.confirmed, []);
  assert.equal(ap.cur, 2);
  // undo drops the draft first, then the last confirm
  r = step(st, { t: 'undo' });
  assert.deepEqual(
    r.fx.find((f) => f.fx === 'approx').ghosts.map((g) => g.moved),
    [false, false],
  );
  r = step(r.st, { t: 'approx-confirm-cur' });
  r = step(r.st, { t: 'approx-confirm-cur' });
  assert.ok(
    r.fx.some((f) => f.fx === 'result'),
    'two confirms of two ghosts: final',
  );
  r = step(r.st, { t: 'undo' });
  assert.equal(r.st.stage, 'capture');
  assert.deepEqual(r.fx.find((f) => f.fx === 'approx').confirmed, [2]);
});

test('Done with no nudged point is the two-point solve; Accept predicted points confirms the rest explicitly', () => {
  const st = step(twoPoints().st, { t: 'approx-yes' }).st;
  const d = step(st, { t: 'done' });
  const r2 = d.fx.find((f) => f.fx === 'result');
  assert.equal(r2.residualCm, null);
  assert.equal(r2.perCm[2], null);
  const a = step(st, { t: 'approx-accept' });
  const res = a.fx.find((f) => f.fx === 'result');
  assert.ok(res);
  assert.ok(Math.abs(res.perCm[2]) < 0.2 && Math.abs(res.perCm[3]) < 0.2);
  assert.equal(a.fx.filter((f) => f.fx === 'marker').length, 2);
});

test('undo takes back the last confirmed ghost, then the approximation itself', () => {
  let st = step(twoPoints().st, { t: 'approx-yes' }).st;
  st = step(st, { t: 'edit-place', i: 2, pos: sess(2) }).st;
  st = step(st, { t: 'approx-confirm-cur' }).st;
  let r = step(st, { t: 'undo' });
  assert.deepEqual(
    r.fx.find((f) => f.fx === 'approx').ghosts.map((g) => g.i),
    [2, 3],
  );
  r = step(r.st, { t: 'undo' });
  assert.equal(r.fx.find((f) => f.fx === 'approx').phase, 'off');
  assert.equal(r.st.points.length, 1);
  assert.equal(r.st.approxAsked, false);
});

test('a nudged first point re-solves the frame and moves the remaining ghosts', () => {
  let st = step(twoPoints().st, { t: 'approx-yes' }).st;
  const r = step(st, { t: 'edit-place', i: 0, pos: [sess(0)[0] + 0.1, sess(0)[1], sess(0)[2]] });
  const ap = r.fx.filter((f) => f.fx === 'approx').pop();
  assert.equal(ap.phase, 'on');
  assert.ok(Math.hypot(ap.ghosts[0].pos[0] - sess(2)[0], ap.ghosts[0].pos[2] - sess(2)[2]) > 0.01);
});

test('create mode never asks (nothing is stored to predict from)', () => {
  let st = initial('create', {});
  const r = touch(st, [0, 1, 0], 1000);
  st = touch(r.st, [1, 1, 0], 2000).st;
  assert.equal(st.approx, null);
});
