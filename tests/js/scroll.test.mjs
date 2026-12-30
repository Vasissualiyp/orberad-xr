// kinetic chat scrolling. No DOM; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../src/orberad_xr/static/input/scroll.js';

const run = (st, secs, input = {}, hz = 90) => {
  let s = st;
  for (let i = 0; i < secs * hz; i++) s = K.step(s, 1 / hz, input);
  return s;
};

test('the stick eases in to a velocity and the text coasts out with friction after release', () => {
  let s = K.initial(5000);
  s = K.step(s, 1 / 90, { stick: -1 });
  assert.ok(s.vel > 0 && s.vel < K.SCROLL.stickSpeed * 0.2, `eases in: ${s.vel}`);
  s = run(s, 0.5, { stick: -1 });
  assert.ok(s.vel > K.SCROLL.stickSpeed * 0.95, `${s.vel}`);
  const p0 = s.pos,
    v0 = s.vel;
  s = K.step(s, 1 / 90, {});
  assert.ok(s.vel < v0 && s.vel > v0 * 0.9, 'coasts');
  s = run(s, 3, {});
  assert.equal(s.vel, 0);
  assert.ok(s.pos > p0 + (v0 / K.SCROLL.friction) * 0.9, `coasted ${s.pos - p0}`);
  // the stick forward (negative) scrolls toward older text (pos grows); back toward the end
  let b = run(K.initial(5000), 0.3, { stick: 1 });
  assert.equal(b.pos, 0, 'a stick never drives past the end');
});

test('a grab moves the text with the hand, a rubber band at the edges, a fling on release that settles', () => {
  let s = { ...K.initial(1000), pos: 500 };
  s = K.step(s, 1 / 90, { grab: 0 });
  for (let i = 1; i <= 9; i++) s = K.step(s, 1 / 90, { grab: -i * 20 }); // hand moving down: older text comes in
  assert.equal(s.pos, 680);
  s = K.step(s, 1 / 90, {}); // released while moving
  assert.ok(s.vel > 1000, `fling ${s.vel}`);
  s = run(s, 4, {});
  assert.ok(s.pos >= 0 && s.pos <= 1000 && s.vel === 0, JSON.stringify(s));
  // overscroll while held is damped (rubber band) and springs back after
  let o = { ...K.initial(1000), pos: 0 };
  o = K.step(o, 1 / 90, { grab: 0 });
  o = K.step(o, 1 / 90, { grab: 600 });
  assert.ok(o.pos < 0 && o.pos > -K.SCROLL.band, `band ${o.pos}`);
  o = run(o, 2, {});
  assert.equal(o.pos, 0);
  assert.equal(o.vel, 0);
});

test('a fling past the end bounces softly back; buttons give an impulse; resize keeps following the end', () => {
  let s = { ...K.initial(800), pos: 700, vel: 3000 };
  let maxOver = 0;
  for (let i = 0; i < 270; i++) {
    s = K.step(s, 1 / 90, {});
    maxOver = Math.max(maxOver, s.pos - 800);
  }
  assert.ok(maxOver > 0 && maxOver < 200, `overshoot ${maxOver}`);
  assert.equal(s.pos, 800);
  let b = K.step(K.initial(5000), 1 / 90, { impulse: 1 });
  assert.ok(b.vel > 1000);
  const end = K.resize(K.initial(100), 400, 300);
  assert.equal(end.pos, 0, 'at the end: follows new text');
  const mid = K.resize({ ...K.initial(100), pos: 50 }, 400, 300);
  assert.equal(mid.pos, 350, 'reading older text: the same lines stay in view');
});

test('stable at 72-120 Hz and pure (the input state is not changed)', () => {
  for (const hz of [72, 90, 120]) {
    const s0 = { ...K.initial(3000), pos: 1500, vel: 5000 };
    const frozen = JSON.stringify(s0);
    const s = run(s0, 5, {}, hz);
    assert.equal(JSON.stringify(s0), frozen);
    assert.ok(s.pos >= 0 && s.pos <= 3000 && s.vel === 0, `${hz}: ${JSON.stringify(s)}`);
  }
  assert.equal(K.moving(K.initial(10)), false);
  assert.equal(K.moving({ ...K.initial(10), vel: 3 }), true);
});
