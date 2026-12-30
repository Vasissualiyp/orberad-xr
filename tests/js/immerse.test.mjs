// the agent size cap, the double press detector, the saved sizes / place and the expand -> walk -> shrink -> throw -> pull -> expand sequence
import test from 'node:test';
import assert from 'node:assert/strict';
import * as im from '../../src/orberad_xr/static/grab/immerse.js';
import { D } from '../../src/orberad_xr/static/kernel/dims.js';

const near = (a, b, e = 1e-3) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
const near3 = (a, b, e = 1e-3) => a.forEach((v, i) => near(v, b[i], e));
const QI = [0, 0, 0, 1];
const reset = () =>
  Object.assign(im.IMM, {
    agentMaxM: 0.14,
    dblGripMs: 350,
    tapMs: 400,
    pendMs: 400,
    stillM: 0.012,
    animMs: 400,
    bigR: 2.0,
    immR: 1.25,
    atMax: 0.9,
  });

test('the cap: below it nothing changes, above it the item stops at agentMaxM', () => {
  reset();
  const K = im.capK();
  near(K, 0.14 / D.orbR);
  assert.equal(im.IMM.agentMaxM, 0.14); // the inside cap is 2.5x smaller than the earlier 0.35 m
  assert.equal(im.capScale(1), 1);
  assert.equal(im.capScale(2.5), 2.5);
  assert.equal(im.capScale(40), K);
  near(im.itemRadius(D.orbR, 1), D.orbR);
  near(im.itemRadius(D.orbR, 12), 0.14); // the largest sphere: the orb is no bigger than the cap
  near(im.itemRadius(D.orbHit * 1.2, 100), D.orbHit * 1.2 * K);
  im.IMM.agentMaxM = 0.2;
  near(im.itemRadius(D.orbR, 12), 0.2);
  assert.equal(im.capScale(NaN), 1);
  reset();
});

test('big scale for a sphere: the radius becomes bigR, clamped to the scale range', () => {
  reset();
  near(im.bigScaleFor(0.4), 5);
  near(im.bigScaleFor(0.05), 40); // the scale range goes to 150, so a small sphere gets the full bigR too
  im.IMM.bigR = 30;
  near(im.bigScaleFor(0.2), 150);
  im.IMM.bigR = 2; // the biggest bigR on the smallest groups: the ceiling
  assert.ok(im.isExpanded(0.4, 5));
  assert.ok(!im.isExpanded(0.4, 2));
});

test('double press: a tap then a second press inside the window toggles; outside it does not', () => {
  reset();
  const st = im.tapCreate();
  assert.deepEqual(im.tapPress(st, { key: 'g:a', pos: [0, 0, 0], now: 1000 }), {
    act: 'pend',
    key: 'g:a',
  });
  assert.deepEqual(im.tapRelease(st, { now: 1100 }), { consumed: false, tap: true });
  assert.equal(im.tapPress(st, { key: 'g:a', pos: [0, 0, 0], now: 1300 }).act, 'toggle');
  assert.deepEqual(im.tapRelease(st, { now: 1380 }), { consumed: true, tap: false });
  // the toggle consumed the pair: a third press starts a new first press
  assert.equal(im.tapPress(st, { key: 'g:a', now: 1500 }).act, 'pend');
  im.tapRelease(st, { now: 1560 });
  // too late
  assert.equal(im.tapPress(st, { key: 'g:a', now: 1560 + 351 }).act, 'pend');
  im.tapRelease(st, { now: 2000 });
  // another target
  assert.equal(im.tapPress(st, { key: 'g:b', now: 2100 }).act, 'pend');
  // a target-less press resets
  im.tapRelease(st, { now: 2150 });
  assert.equal(im.tapPress(st, { key: null, now: 2200 }).act, 'pass');
  assert.equal(im.tapPress(st, { key: 'g:b', now: 2250 }).act, 'pend');
});

test('a press that moves or lasts is a grab, never a tap; a slow press neither', () => {
  reset();
  const st = im.tapCreate();
  im.tapPress(st, { key: 'g:a', pos: [0, 1, 0], now: 0 });
  assert.equal(im.tapFrame(st, { pos: [0.005, 1, 0], now: 50 }), null); // jitter within stillM
  assert.equal(im.tapFrame(st, { pos: [0.02, 1, 0], now: 60 }), 'begin'); // moved: the grab starts
  assert.deepEqual(im.tapRelease(st, { now: 500 }), { consumed: false, tap: false });
  im.tapPress(st, { key: 'g:a', pos: [0, 1, 0], now: 1000 });
  assert.equal(im.tapFrame(st, { pos: [0, 1, 0], now: 1000 + im.IMM.pendMs }), 'begin'); // held > pendMs
  assert.equal(im.tapPress(st, { key: 'g:a', pos: [0, 1, 0], now: 1500 }).act, 'pend'); // no tap was left behind
  // a press that outlived tapMs without beginning (a frame loop that stalled) is not a tap
  const s2 = im.tapCreate();
  im.tapPress(s2, { key: 'g:a', pos: [0, 0, 0], now: 0 });
  assert.deepEqual(im.tapRelease(s2, { now: 500 }), { consumed: false, tap: false });
});

test('a press whose hand or sphere moved is a grab even when it was short', () => {
  reset();
  const st = im.tapCreate();
  im.tapPress(st, { key: 'g:a', pos: [0, 0, 0], now: 0 });
  assert.deepEqual(im.tapRelease(st, { now: 100, still: false }), { consumed: false, tap: false });
  assert.equal(im.tapPress(st, { key: 'g:a', now: 200 }).act, 'pend'); // no tap was kept: a second press is a first press
});

test('records are bounded and merged', () => {
  assert.equal(im.clean(null), null);
  assert.deepEqual(im.clean({ small: 1, big: 9999, at: [0, 0.2, 5], yaw: 7, home: [1, 2, 3] }), {
    small: 1,
    big: 150,
    at: [0, 0.2, 1.5],
    yaw: im.clean({ yaw: 7 }).yaw,
    home: [1, 2, 3],
  });
  assert.equal(im.clean({ at: [1, 2] }), null);
  assert.deepEqual(im.merge({ small: 1, big: 5 }, { at: [0, 0, 0.3] }), {
    small: 1,
    big: 5,
    at: [0, 0, 0.3],
  });
});

// the world of one sphere: base radius r, centre c, orientation q; the user stands at head
const play = (a) => {
  let f;
  for (let t = 0; t <= im.IMM.animMs + 100; t += 20) {
    f = im.frame(a, a.t0 + t);
  }
  return f;
};

test('expand: ends at the big scale with the entry point under the head; the sizes and place are stored', () => {
  reset();
  const r = 0.4,
    centre = [0, 1.4, -0.6],
    head = [0, 1.6, 0],
    entry = [0.1, 1.5, -0.3];
  const a = im.begin({
    dir: 'expand',
    scale: 1,
    r,
    centre,
    q: QI,
    head,
    headYaw: 0,
    entry,
    saved: null,
    now: 0,
  });
  const f0 = im.frame(a, 0);
  near3(f0.centre, centre, 1e-3); // starts exactly where it is
  near(f0.s, 1);
  const f = play(a);
  assert.ok(f.done);
  near(f.s, im.bigScaleFor(r));
  near(r * f.s, 2.0, 1e-2);
  // the user (the head) is where the entry point was in the sphere's frame: head = centre + at * R
  const rec = im.finish(a, null);
  near3(im.userAt(f.centre, QI, r * f.s, rec.at), head, 2e-3);
  near(rec.small, 1);
  near(rec.big, 5);
  near3(rec.home, centre);
  // the head is inside the big sphere
  assert.ok(Math.hypot(...head.map((v, i) => v - f.centre[i])) < r * f.s);
});

test('sequence: expand -> walk -> shrink -> throw -> pull -> expand drops the user where they last stood', () => {
  reset();
  const r = 0.4,
    head = [0, 1.6, 0];
  let saved = null;
  // 1. expand from the hover point
  let a = im.begin({
    dir: 'expand',
    scale: 1,
    r,
    centre: [0, 1.4, -0.6],
    q: QI,
    head,
    headYaw: 0.3,
    entry: [0.1, 1.5, -0.3],
    saved,
    now: 0,
  });
  let f = play(a);
  saved = im.finish(a, saved);
  const atFirst = saved.at.slice();
  // 2. walk: the sphere frame moves 0.5 m toward -x around the user (the user walked +x through it)
  const walked = [f.centre[0] - 0.5, f.centre[1], f.centre[2]];
  // 3. shrink while standing there: the small size comes back, the small sphere returns to `home`, the new standing place is stored
  a = im.begin({
    dir: 'shrink',
    scale: f.s,
    r,
    centre: walked,
    q: QI,
    head,
    headYaw: 0.3,
    entry: null,
    saved,
    now: 0,
  });
  f = play(a);
  near(f.s, 1);
  near3(f.centre, saved.home, 1e-2); // ends where it was
  saved = im.finish(a, saved);
  assert.ok(Math.abs(saved.at[0] - atFirst[0]) > 0.2, 'the walk moved the standing place'); // the user walked through it
  const atWalked = saved.at.slice();
  assert.equal(saved.small, 1);
  near(saved.big, im.bigScaleFor(r));
  // 4. throw it away and pull it back (anywhere): the small sphere is somewhere else, hover point somewhere else
  const thrown = [0.2, 1.3, -0.9];
  a = im.begin({
    dir: 'expand',
    scale: 1,
    r,
    centre: thrown,
    q: QI,
    head,
    headYaw: 0.3,
    entry: [0.3, 1.2, -0.7],
    saved,
    now: 0,
  });
  f = play(a);
  // the user stands at the saved place in the sphere (the same at), whatever the hover point was
  near3(im.userAt(f.centre, QI, r * f.s, atWalked), head, 2e-3);
  near(f.s, saved.big);
  const again = im.finish(a, saved);
  near3(again.at, atWalked, 1e-3);
  near3(again.home, thrown); // the new small place is remembered for the next shrink
});

test('yaw: a saved facing is restored at the next expand (turn increments sum to the delta)', () => {
  reset();
  const saved = { small: 1, big: 5, at: [0.1, 0, 0.2], yaw: 0.5 };
  const a = im.begin({
    dir: 'expand',
    scale: 1,
    r: 0.4,
    centre: [0, 1.4, -0.6],
    q: QI,
    head: [0, 1.6, 0],
    headYaw: 1.0,
    entry: [0, 1.5, -0.3],
    saved,
    now: 0,
  });
  let turned = 0,
    f;
  for (let t = 0; t <= 600; t += 20) {
    f = im.frame(a, t);
    if (f.dq) turned += 2 * Math.asin(f.dq[1]);
  }
  near(turned, im.wrap(1.0 - 0.5 - 0), 1e-3); // sphere yaw ends at headYaw - saved.yaw
  near(im.yawOf(a.q), 0.5, 1e-3);
});

test('shrink without a remembered home stays pinned under the user', () => {
  reset();
  const r = 0.4,
    head = [0.2, 1.6, 0.1],
    big = 5;
  const centre = [0.5, 1.8, 0.3];
  const a = im.begin({
    dir: 'shrink',
    scale: big,
    r,
    centre,
    q: QI,
    head,
    headYaw: 0,
    saved: { small: 1, big },
    now: 0,
  });
  const f = play(a);
  near(f.s, 1);
  near3(im.userAt(f.centre, QI, r * f.s, a.at0), head, 2e-3); // the user stays put relative to the room
});

test('the cap is monotone in the sphere scale and in agentMaxM, never below the item own size', () => {
  reset();
  let prev = 0;
  for (let s = 0.25; s <= 12; s += 0.05) {
    const r = im.itemRadius(D.orbR, s);
    assert.ok(r >= prev - 1e-12, `${s}`);
    prev = r;
  }
  prev = 0;
  for (let m = 0.03; m <= 1.5; m += 0.01) {
    im.IMM.agentMaxM = m;
    const r = im.itemRadius(D.orbR, 12);
    assert.ok(r >= prev - 1e-12 && r >= D.orbR - 1e-12, `${m}`);
    prev = r;
  }
  im.IMM.agentMaxM = 0.03; // the lowest slider value: the cap is the item's own size (capK >= 1), it never shrinks an agent
  assert.equal(im.capK(), 1);
  near(im.itemRadius(D.orbR, 6), D.orbR);
  reset();
});
