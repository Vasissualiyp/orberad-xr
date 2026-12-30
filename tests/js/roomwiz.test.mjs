// xrroomwiz pure state machine, one test per event/rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../../src/orberad_xr/static/rooms/wiz.js';
import { initial } from '../../src/orberad_xr/static/rooms/wizsolve.js';
import * as R from '../../src/orberad_xr/static/rooms/math.js';
import { yawQuat, yawOf } from '../../src/orberad_xr/static/math/geom.js';
import { staggered } from './gen/rooms.mjs';

const approx = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} !~ ${b}`);

// Feed steady samples at `pos` from (end - 700) ms to end (the capture window ends 120 ms before the press), then return the state and the clock.
function hold(st, pos, end = 1000) {
  for (let t = end - 700; t <= end; t += 50) {
    st = step(st, { t: 'sample', pos, now: t, tracked: true }).st;
  }
  return { st, now: end };
}

function captureAt(st, pos, end) {
  const h = hold(st, pos, end);
  const r = step(h.st, { t: 'capture', now: h.now });
  return { st: r.st, fx: r.fx, now: h.now };
}

function createReady(points) {
  let st = initial('create', {});
  const fxs = [];
  let clock = 1000;
  for (const p of points) {
    const r = captureAt(st, p, clock);
    st = r.st;
    fxs.push(...r.fx);
    clock += 500;
  }
  return { st, fxs, clock };
}

test('initial: modes, needs, labels and predicted ghosts', () => {
  let st = initial('create', {});
  assert.equal(st.mode, 'create');
  assert.equal(st.stage, 'capture');
  assert.deepEqual(st.points, []);
  assert.equal(st.tracked, true);
  assert.equal(st.result, null);

  const pts = [
    { label: 'Mark A', pos: [0, 0, 0] },
    { label: 'Mark B', pos: [2.4, 0, 0] },
    { label: 'Mark C', pos: [0.6, 0, -1.2] },
  ];
  st = initial('align', { calib: { points: pts } });
  assert.equal(st.need, 3);
  assert.deepEqual(st.labels, ['Mark A', 'Mark B', 'Mark C']);
  const pred = { q: yawQuat(0.5), t: [1, 0, 0] };
  st = initial('align', { calib: { points: pts }, pred });
  const r = step(st, { t: 'sample', pos: [0, 1.5, 0], now: 10, tracked: true });
  const ghosts = r.fx.filter((f) => f.fx === 'ghost');
  assert.equal(ghosts.length, 3);
  assert.deepEqual(ghosts[0], { fx: 'ghost', i: 0, pos: R.apply(pred, pts[0].pos) });
  assert.equal(step(st, { t: 'cancel' }).fx.filter((f) => f.fx === 'ghost').length, 0);

  st = initial('check', { calib: { points: pts } });
  assert.equal(st.need, 1);
  assert.equal(st.mode, 'check');
  st = initial('remark', {});
  assert.equal(st.need, 1);
  assert.equal(st.mode, 'remark');
});

test('sample + capture: Hold still without steady samples, Tracking lost when untracked', () => {
  let st = initial('create', {});
  let r = step(st, { t: 'capture', now: 500 });
  assert.deepEqual(r.fx, [{ fx: 'toast', text: 'Hold still' }]);
  assert.equal(r.st.points.length, 0);

  // short / moving samples are not steady
  st = step(st, { t: 'sample', pos: [0, 0, 0], now: 0, tracked: true }).st;
  st = step(st, { t: 'sample', pos: [0.5, 0, 0], now: 100, tracked: true }).st;
  r = step(st, { t: 'capture', now: 100 });
  assert.deepEqual(r.fx, [{ fx: 'toast', text: 'Hold still' }]);

  // tracking lost
  st = step(st, { t: 'sample', pos: [0, 0, 0], now: 200, tracked: false }).st;
  assert.equal(st.tracked, false);
  assert.deepEqual(st.samples, []);
  r = step(st, { t: 'capture', now: 200 });
  assert.deepEqual(r.fx, [{ fx: 'toast', text: 'Tracking lost' }]);
  assert.equal(r.st.points.length, 0);

  // the input state is never mutated
  const rv = step(st, { t: 'sample', pos: [1, 1, 1], now: 300, tracked: true });
  assert.deepEqual(st.samples, []);
  assert.equal(rv.st.samples.length, 1);
});

test('label selects the NEXT point name only (one shot); a label after a capture renames nothing', () => {
  let st = initial('create', {});
  assert.equal(st.nextLabel, '');
  st = step(st, { t: 'label', text: 'Mark A' }).st;
  assert.equal(st.nextLabel, 'Mark A');
  assert.equal(st.label, '', 'the old sticky field is no longer written');
  let h = hold(st, [0, 0, 0], 1000);
  let r = step(h.st, { t: 'capture', now: h.now });
  st = r.st;
  assert.equal(st.points[0].label, 'Mark A');
  assert.equal(st.nextLabel, '');
  assert.deepEqual(
    r.fx.find((f) => f.fx === 'marker'),
    { fx: 'marker', i: 0, pos: [0, 0, 0], label: 'Mark A' },
  );
  // the next capture has no type: its label is '' (Point 2 when saved)
  h = hold(st, [2.4, 0, 0], 1500);
  r = step(h.st, { t: 'capture', now: h.now });
  st = r.st;
  assert.equal(st.points[1].label, '');
  assert.equal(r.fx.find((f) => f.fx === 'marker').label, '');
  // a label event after captures names the next one, never the placed points
  st = step(st, { t: 'label', text: 'Mark E' }).st;
  assert.equal(st.points[0].label, 'Mark A');
  assert.equal(st.points[1].label, '');
  assert.equal(st.nextLabel, 'Mark E');
  // '' clears the selection
  st = step(st, { t: 'label', text: '' }).st;
  assert.equal(st.nextLabel, '');
  // control characters are dropped and long labels truncated
  st = step(st, { t: 'label', text: 'bad\u0001' + 'x'.repeat(60) }).st;
  assert.equal(st.nextLabel.length, 40);
  assert.ok(!st.nextLabel.includes('\u0001'));
  // label is a no-op in other modes
  const al = initial('align', {
    calib: {
      points: [
        { label: 'A', pos: [0, 0, 0] },
        { label: 'B', pos: [1, 0, 0] },
      ],
    },
  });
  const same = step(al, { t: 'label', text: 'Other' }).st;
  assert.deepEqual(same.points, []);
  assert.equal(same.nextLabel, '');
});

test('create: capture markers, undo, Done checks points, saves calib and emits result', () => {
  let st = initial('create', {});
  let clock = 1000;
  const pts = [
    [0, 0, 0],
    [2.4, 0, 0],
    [0.6, 0.2, -1.2],
  ];
  const markers = [];
  for (const p of pts) {
    const r = captureAt(st, p, clock);
    st = r.st;
    const m = r.fx.find((f) => f.fx === 'marker');
    assert.ok(m);
    assert.equal(m.i, markers.length);
    assert.deepEqual(m.pos, p);
    markers.push(m);
    clock += 500;
  }
  assert.equal(st.points.length, 3);

  // undo removes the last point
  let r = step(st, { t: 'undo' });
  assert.equal(r.st.points.length, 2);
  assert.deepEqual(r.fx, []);
  st = r.st;

  // too close on Done -> toast, no save
  let close = initial('create', {});
  close = captureAt(close, [0, 0, 0], 1000).st;
  close = captureAt(close, [0.3, 0, 0], 1500).st;
  r = step(close, { t: 'done' });
  assert.equal(r.fx.length, 1);
  assert.equal(r.fx[0].fx, 'toast');
  assert.equal(r.st.result, null);

  // collinear on Done -> toast, no save
  let line = initial('create', {});
  line = captureAt(line, [0, 0, 0], 1000).st;
  line = captureAt(line, [2.4, 0, 0], 1500).st;
  line = captureAt(line, [1, 0, 0.1], 2000).st;
  r = step(line, { t: 'done' });
  assert.equal(r.fx.length, 1);
  assert.equal(r.fx[0].fx, 'toast');

  // too few on Done
  let one = initial('create', {});
  one = captureAt(one, [0, 0, 0], 1000).st;
  r = step(one, { t: 'done' });
  assert.equal(r.fx.length, 1);
  assert.equal(r.fx[0].fx, 'toast');

  // valid Done: marker result + save calib patch
  st = r2st(st);
  r = step(st, { t: 'done' });
  const res = r.fx.find((f) => f.fx === 'result');
  const save = r.fx.find((f) => f.fx === 'save');
  assert.ok(res);
  assert.ok(save);
  approx(res.residualCm, 0, 1e-9);
  assert.equal(res.quality, 'good');
  assert.equal(res.floorDyCm, 0);
  // point 1 at the room origin, +x toward point 2
  approx(Math.hypot(res.roomPts[0][0], res.roomPts[0][2]), 0, 1e-4);
  approx(res.roomPts[1][2], 0, 1e-4);
  assert.ok(res.roomPts[1][0] > 0);
  const calib = save.patch.calib;
  assert.equal(calib.points.length, 2);
  assert.equal(typeof calib.created, 'string');
  assert.deepEqual(
    calib.points.map((p) => p.pos),
    res.roomPts,
  );
  assert.deepEqual(Object.keys(save.patch), ['calib']);
  assert.equal(r.st.stage, 'result');
});

function r2st(st) {
  // helper to restore the 2-point state after undo (fresh deterministic path)
  let out = initial('create', {});
  out = captureAt(out, [0, 0, 0], 1000).st;
  out = captureAt(out, [2.4, 0, 0], 1500).st;
  return out;
}

test('align: needs enough points; solves 3 and 2 points; 2 of 3 has null residual', () => {
  const roomPts = staggered().slice(0, 3);
  const truth = { q: yawQuat(0.6), t: [0.3, 0.05, -0.4] };
  const room = { calib: { points: roomPts } };
  let st = initial('align', room);
  // too few
  let r = step(st, { t: 'done' });
  assert.equal(r.fx[0].fx, 'toast');
  assert.equal(r.st.result, null);

  // 3 points: the capture of the last stored point solves by itself
  let clock = 1000;
  let lastFx = null;
  for (const p of roomPts) {
    const sess = R.apply(truth, p.pos);
    const c = captureAt(st, sess, clock);
    st = c.st;
    lastFx = c.fx;
    assert.ok(c.fx.some((f) => f.fx === 'marker' && f.i === st.points.length - 1));
    clock += 500;
  }
  assert.ok(lastFx.some((f) => f.fx === 'result'));
  const res = lastFx.find((f) => f.fx === 'result');
  assert.ok(res);
  assert.equal(st.stage, 'result');
  approx(res.residualCm, 0, 1e-6);
  assert.equal(res.quality, 'good');
  approx(res.floorDyCm, 5, 1e-6);
  approx(yawOf(res.T.q), 0.6, 1e-6);
  assert.deepEqual(
    res.T.t.map((v) => Math.round(v * 1000) / 1000),
    [300, 50, -400].map((v) => v / 1000),
  );
  // accept saves aligned + fingerprint then closes
  r = step(st, { t: 'accept', now: 5000 });
  const save = r.fx.find((f) => f.fx === 'save');
  assert.ok(save);
  assert.equal(save.patch.aligned.strategy, 'calib');
  approx(save.patch.aligned.residual_cm, 0, 1e-6);
  approx(save.patch.aligned.floor_dy_cm, 5, 1e-6);
  assert.equal(typeof save.patch.aligned.at, 'string');
  assert.ok('fingerprint' in save.patch);
  const close = r.fx.find((f) => f.fx === 'close');
  assert.ok(close);
  assert.equal(r.st.stage, 'done');

  // 2 of 3 points: Done skips the 3rd with a 2-point solve, residual null
  let st2 = initial('align', room);
  clock = 1000;
  for (const p of roomPts.slice(0, 2)) {
    const c = captureAt(st2, R.apply(truth, p.pos), clock);
    st2 = c.st;
    clock += 500;
  }
  r = step(st2, { t: 'done' });
  const res2 = r.fx.find((f) => f.fx === 'result');
  assert.ok(res2);
  assert.equal(res2.residualCm, null);
  assert.equal(res2.quality, null);
  approx(res2.floorDyCm, 5, 1e-6);
  assert.equal(r.st.stage, 'result');
});

test('4 stored points auto-solve on the 4th; a 5th capture toasts; a refused solve says press Done', () => {
  const roomPts = staggered();
  const truth = { q: yawQuat(0.4), t: [0.2, 0, -0.5] };
  const room = { calib: { points: roomPts } };
  let st = initial('align', room);
  assert.equal(st.need, 4);
  let clock = 1000,
    last = null;
  for (const p of roomPts) {
    const c = captureAt(st, R.apply(truth, p.pos), clock);
    st = c.st;
    last = c.fx;
    clock += 500;
  }
  assert.ok(
    last.some((f) => f.fx === 'result'),
    'the 4th capture solves without Done',
  );
  assert.equal(st.stage, 'result');
  assert.equal(st.result.residualCm < 0.05, true);
  // a 5th capture adds no point and toasts Accept or Redo
  const c5 = captureAt(st, R.apply(truth, roomPts[0].pos), clock);
  assert.equal(c5.st.points.length, 4);
  assert.deepEqual(
    c5.fx.filter((f) => f.fx === 'toast'),
    [{ fx: 'toast', text: 'All 4 points touched: Accept or Redo' }],
  );
  // refused solve (only one frame point): stays in capture and says press Done
  const badRoom = { calib: { points: staggered().map((p, i) => ({ ...p, use: i === 0 })) } };
  let s2 = initial('align', badRoom);
  let last2 = null;
  clock = 1000;
  for (const p of badRoom.calib.points) {
    const c = captureAt(s2, R.apply(truth, p.pos), clock);
    s2 = c.st;
    last2 = c.fx;
    clock += 500;
  }
  assert.equal(s2.stage, 'capture');
  assert.equal(s2.result, null);
  assert.ok(
    last2.some((f) => f.fx === 'toast' && f.text === 'All 4 points touched: press Done'),
    JSON.stringify(last2),
  );
  // another capture beyond the stored count without a result toasts press Done
  const c5b = captureAt(s2, R.apply(truth, roomPts[0].pos), clock);
  assert.equal(c5b.st.points.length, 4);
  assert.ok(c5b.fx.some((f) => f.fx === 'toast' && f.text === 'All 4 points touched: press Done'));
});

test('accept on a poor alignment needs a second press', () => {
  const roomPts = [
    { label: 'A', pos: [0, 0, 0] },
    { label: 'B', pos: [2.4, 0, 0] },
    { label: 'C', pos: [1.2, 0, -2.2] },
  ];
  const room = { calib: { points: roomPts } };
  let st = initial('align', room);
  const sessPts = [
    [0, 0, 0],
    [2.4, 0, 0],
    [1.2 + 0.9, 0, -2.2], // poor is above 20 cm, so this one is ~60 cm off
  ];
  let clock = 1000;
  let last = null;
  for (const p of sessPts) {
    const c = captureAt(st, p, clock);
    st = c.st;
    last = c.fx;
    clock += 500;
  }
  // the last capture solved by itself
  const res = last.find((f) => f.fx === 'result');
  assert.equal(res.quality, 'poor');
  let r = step(st, { t: 'accept' });
  // first accept only arms
  assert.equal(
    r.fx.some((f) => f.fx === 'save'),
    false,
  );
  assert.equal(
    r.fx.some((f) => f.fx === 'close'),
    false,
  );
  assert.equal(r.st.acceptArmed, true);
  // second accept saves
  const r2 = step(r.st, { t: 'accept' });
  assert.ok(r2.fx.some((f) => f.fx === 'save'));
  assert.ok(r2.fx.some((f) => f.fx === 'close'));
});

test('redo clears points and result; cancel closes', () => {
  let st = initial('create', {});
  st = captureAt(st, [0, 0, 0], 1000).st;
  st = captureAt(st, [2.4, 0, 0], 1500).st;
  let r = step(st, { t: 'done' });
  assert.equal(r.st.stage, 'result');
  r = step(r.st, { t: 'redo' });
  assert.deepEqual(r.fx, []);
  assert.equal(r.st.points.length, 0);
  assert.equal(r.st.result, null);
  assert.equal(r.st.stage, 'capture');
  r = step(r.st, { t: 'cancel' });
  assert.deepEqual(r.fx, [{ fx: 'close' }]);
  assert.equal(r.st.closed, true);
});

test('check: one point succeeds under 5 cm and fails above', () => {
  const room = {
    name: 'Room A',
    calib: { points: [{ label: 'Mark A', pos: [0, 0, 0] }] },
    pred: { q: [0, 0, 0, 1], t: [1, 0, 0] },
  };
  // predicted spot is [1, 0, 0]
  let st = initial('check', room);
  let c = captureAt(st, [1.03, 0, 0], 1000);
  let res = c.fx.find((f) => f.fx === 'result');
  assert.ok(res);
  approx(res.residualCm, 3, 1e-6);
  assert.equal(res.quality, 'good');
  assert.ok(c.fx.some((f) => f.fx === 'marker' && f.i === 0));
  assert.equal(c.st.stage, 'result');

  // 8 cm: fails with a toast, no result
  st = initial('check', room);
  c = captureAt(st, [1.08, 0, 0], 1000);
  assert.equal(
    c.fx.some((f) => f.fx === 'result'),
    false,
  );
  const toast = c.fx.find((f) => f.fx === 'toast');
  assert.ok(toast);
  assert.match(toast.text, /cm/);
  assert.equal(c.st.result, null);

  // > 10 cm: "does not look like"
  st = initial('check', room);
  c = captureAt(st, [1.2, 0, 0], 1000);
  const toast2 = c.fx.find((f) => f.fx === 'toast');
  assert.match(toast2.text, /does not look like Room A/);
  assert.equal(
    c.fx.some((f) => f.fx === 'result'),
    false,
  );
});

test('remark: one point gives room coordinates through T, accept closes without saving', () => {
  const pred = { q: yawQuat(0.5), t: [0.5, 0, 0] };
  const room = {
    id: 'o-111111',
    kind: 'pin',
    pos: [0.1, 0.2, 0.3],
    rot: [0, 0, 0, 1],
    predT: pred,
  };
  let st = initial('remark', room);
  const sess = R.apply(pred, [0.1, 0.2, 0.3]);
  const c = captureAt(st, sess, 1000);
  const res = c.fx.find((f) => f.fx === 'result');
  assert.ok(res);
  assert.equal(res.residualCm, null);
  assert.equal(res.roomPts.length, 1);
  approx(res.roomPts[0][0], 0.1, 1e-6);
  approx(res.roomPts[0][1], 0.2, 1e-6);
  approx(res.roomPts[0][2], 0.3, 1e-6);
  const r = step(c.st, { t: 'accept' });
  assert.deepEqual(r.fx, [{ fx: 'close' }]);
  assert.equal(r.st.closed, true);
});

test('create accept saves aligned + fingerprint and closes', () => {
  let { st } = createReady([
    [0, 0, 0],
    [2.4, 0, 0],
    [0.6, 0, -1.2],
  ]);
  let r = step(st, { t: 'done', now: 4000 });
  assert.equal(r.fx.filter((f) => f.fx === 'save').length, 1);
  assert.ok(r.fx.find((f) => f.fx === 'save').patch.calib);
  r = step(r.st, {
    t: 'accept',
    now: 4000,
    fingerprint: { floor_y: 0, stage: null, bounds: null },
  });
  const save = r.fx.find((f) => f.fx === 'save');
  assert.ok(save);
  assert.deepEqual(Object.keys(save.patch).sort(), ['aligned', 'fingerprint']);
  assert.equal(save.patch.aligned.strategy, 'calib');
  assert.deepEqual(save.patch.fingerprint, { floor_y: 0, stage: null, bounds: null });
  assert.ok(r.fx.some((f) => f.fx === 'close'));
});
