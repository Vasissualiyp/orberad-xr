// steadyPoint: when a press of the trigger marks a point. Its numbers, each from both sides.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROOM, steadyPoint } from '../../src/orberad_xr/static/rooms/math.js';

const PRESS = 2000;
// one sample every 10 ms from `from` to `to`; at(t) gives its place
const track = (from, to, at = () => [1, 1, 1]) => {
  const out = [];
  for (let t = from; t <= to; t += 10) out.push({ t, pos: at(t) });
  return out;
};
const marks = (samples) => steadyPoint(samples, PRESS) !== null;

test('the window is the 300 ms that end 120 ms before the press', () => {
  assert.deepEqual(
    [ROOM.steadyMs, ROOM.pressLagMs, ROOM.steadyCoverMs, ROOM.steadyStaleMs],
    [300, 120, 100, 400],
  );
  assert.deepEqual(steadyPoint(track(1000, PRESS), PRESS), [1, 1, 1]);
  // a jump outside the window (1580 .. 1880) does not matter, one inside it does
  const jumpAt = (when) => track(1000, PRESS, (t) => [t === when ? 1.5 : 1, 1, 1]);
  assert.equal(marks(jumpAt(1570)), true);
  assert.equal(marks(jumpAt(1580)), false);
  assert.equal(marks(jumpAt(1880)), false);
  assert.equal(marks(jumpAt(1890)), true);
});

test('the samples must cover the window to 100 ms at each end', () => {
  assert.equal(marks(track(1680, PRESS)), true);
  assert.equal(marks(track(1690, PRESS)), false);
  assert.equal(marks(track(1000, 1780)), true);
  assert.equal(marks(track(1000, 1770)), false);
  // a hole at the end of the window, also with a fresh sample after it
  assert.equal(marks([...track(1000, 1770), { t: 1990, pos: [1, 1, 1] }]), false);
});

test('every sample is within 15 mm of the mean', () => {
  assert.equal(ROOM.steadySpread, 0.015);
  // to and fro about the same mean, so no drift
  const wobble = (r) => track(1000, PRESS, (t) => [1 + ((t / 10) % 2 ? r : -r), 1, 1]);
  assert.equal(marks(wobble(0.0135)), true);
  assert.equal(marks(wobble(0.0165)), false);
});

test('the drift is at most 0.15 m/s', () => {
  assert.equal(ROOM.steadySpeed, 0.15);
  // the spread rule alone would stop a drift over 0.1 m/s: widen it for this one
  const keep = ROOM.steadySpread;
  ROOM.steadySpread = 1;
  try {
    const drift = (v) => track(1000, PRESS, (t) => [1 + (v * (t - 1000)) / 1000, 1, 1]);
    assert.equal(marks(drift(0.14)), true);
    assert.equal(marks(drift(0.16)), false);
  } finally {
    ROOM.steadySpread = keep;
  }
});
