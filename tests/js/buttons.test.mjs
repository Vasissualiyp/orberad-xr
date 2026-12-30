// the per-hand button binding table and state machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIONS,
  DEFAULT,
  BTN,
  createButtons,
  dpadOf,
  sample,
  merge,
  cleanLearned,
} from '../../src/orberad_xr/static/input/buttons.js';
import {
  physMap,
  cleanPhys,
  LOGICAL,
  assignPhys,
  migrateBtnMap,
} from '../../src/orberad_xr/static/input/logical.js';

const mkPad = (pressed) => ({
  buttons: Array.from({ length: 16 }, (_, i) => ({
    pressed: pressed.has(i),
    value: pressed.has(i) ? 1 : 0,
  })),
  axes: [0, 0, 0, 0],
});
const samp = (set, dpad = null) => ({ down: new Set(set), dpad });

test('DEFAULT has every ACTION on both hands; sources are well-formed', () => {
  for (const hand of ['left', 'right']) {
    for (const act of ACTIONS) {
      assert.ok(
        Array.isArray(DEFAULT[hand][act]) && DEFAULT[hand][act].length > 0,
        hand + ' ' + act,
      );
      for (const s of DEFAULT[hand][act]) {
        assert.ok(
          s.b != null || ['up', 'down', 'left', 'right'].includes(s.dpad),
          JSON.stringify(s),
        );
        if (s.b != null) assert.ok(Number.isInteger(s.b) && s.b >= 0 && s.b <= 15, s.b);
      }
    }
  }
  assert.ok(BTN.longMs >= 500 && BTN.longMs <= 1000 && BTN.logMax > 0);
});

test('short B release fires back; a 700 ms hold fires recentre once and no back', () => {
  const btns = createButtons({ table: DEFAULT, now: () => 0 });
  let r = btns.step('right', samp([5]), 0);
  assert.deepEqual(
    r.edges.map((e) => [e.src.b, e.down]),
    [[5, true]],
  );
  assert.equal(r.actions.lockUpright, true);
  r = btns.step('right', samp([5]), 120);
  assert.equal(r.actions.lockUpright, true, 'still held');
  r = btns.step('right', samp([]), 200);
  assert.equal(r.edges.length, 1);
  assert.equal(r.edges[0].down, false);
  assert.equal(r.edges[0].ms, 200);
  assert.deepEqual(
    r.fired.map((f) => f.action),
    ['back'],
  );

  r = btns.step('right', samp([5]), 1000);
  assert.equal(r.fired.length, 0, 'not long yet');
  r = btns.step('right', samp([5]), 1700);
  assert.deepEqual(
    r.fired.map((f) => f.action),
    ['recentre'],
    '700 ms hold fires recentre once',
  );
  r = btns.step('right', samp([5]), 1750);
  assert.equal(r.fired.length, 0, 'recentre fires once per press');
  r = btns.step('right', samp([]), 1800);
  assert.equal(r.fired.length, 0, 'release after a long hold fires nothing');
});

test('held levels talk / lockFace / lockUpright and a recentre-only source (stick click)', () => {
  const btns = createButtons({ table: DEFAULT, now: () => 0 });
  let r = btns.step('right', samp([4]), 0);
  assert.equal(r.actions.talk, true);
  assert.equal(r.actions.lockFace, true);
  assert.equal(r.actions.lockUpright, false);
  r = btns.step('right', samp([3]), 100);
  assert.equal(r.actions.talk, false);
  r = btns.step('right', samp([3]), 800);
  assert.deepEqual(
    r.fired.map((f) => f.action),
    ['recentre'],
  );
});

test('D-pad from standard gamepad buttons 12..15', () => {
  assert.equal(dpadOf(mkPad(new Set([12])), 2), 'up');
  assert.equal(dpadOf(mkPad(new Set([13])), 2), 'down');
  assert.equal(dpadOf(mkPad(new Set([14])), 2), 'left');
  assert.equal(dpadOf(mkPad(new Set([15])), 2), 'right');
  assert.equal(dpadOf(mkPad(new Set()), 2), null);
  const s = sample(mkPad(new Set([14])), 2);
  assert.equal(s.dpad, 'left');
  assert.ok(s.down.has(14), 'sample keeps all pressed indices');
  const btns = createButtons({ table: DEFAULT, now: () => 0 });
  btns.step('left', sample(mkPad(new Set([14])), 2), 0);
  const r = btns.step('left', sample(mkPad(new Set()), 2), 80);
  assert.deepEqual(
    r.fired.map((f) => [f.action, f.hand]),
    [['back', 'left']],
  );
});

test('D-pad from axes 0/1 only when stickPair === 2, never from the stick pair', () => {
  const pad = { buttons: [], axes: [0.8, 0, 0, 0] };
  assert.equal(dpadOf(pad, 2), 'right');
  assert.equal(dpadOf(pad, 0), null, 'axes 0/1 are the stick when the stick is there');
  assert.equal(dpadOf({ buttons: [], axes: [0, -0.8, 0, 0] }, 2), 'up');
  assert.equal(dpadOf({ buttons: [], axes: [-0.8, 0, 0, 0] }, 2), 'left');
  assert.equal(dpadOf({ buttons: [], axes: [0, 0.8, 0, 0] }, 2), 'down');
  assert.equal(dpadOf({ buttons: [], axes: [0.3, 0.3, 0, 0] }, 2), null);
  assert.equal(sample({ bombs: null, axes: [0.8, 0, 0, 0] }, 2).dpad, 'right');
});

test('sample reads all pressed indices up to 32 and dpad', () => {
  const buttons = Array.from({ length: 40 }, (_, i) => ({
    pressed: i === 6 || i === 31 || i === 35,
  }));
  const s = sample({ buttons, axes: [] }, 0);
  assert.deepEqual(
    [...s.down].sort((a, b) => a - b),
    [6, 31],
  );
  assert.equal(s.dpad, null);
  assert.deepEqual([...sample(null, 2).down], []);
});

test('learn(back) then press R6: learned().right.back[0] = {b: 6, short: true} and R6 fires back', () => {
  const btns = createButtons({ table: DEFAULT, now: () => 0 });
  btns.learn('back');
  btns.step('right', samp([6]), 0);
  btns.step('right', samp([]), 90);
  assert.deepEqual(btns.learned().right.back[0], { b: 6, short: true });
  assert.deepEqual(btns.learned().left, {});
  let r = btns.step('right', samp([6]), 100);
  assert.deepEqual(r.edges[0].src, { b: 6 });
  r = btns.step('right', samp([]), 200);
  assert.deepEqual(
    r.fired.map((f) => f.action),
    ['back'],
  );
  assert.equal(btns.learn(null), null, 'learn(null) cancels arming');
});

test('merge keeps defaults after learned ones; reset clears the learned sources', () => {
  const learned = { right: { back: [{ b: 6, short: true }] } };
  const m = merge(DEFAULT, learned);
  assert.deepEqual(m.right.back[0], { b: 6, short: true });
  assert.deepEqual(m.right.back[1], { b: 5, short: true });
  assert.deepEqual(m.right.talk, DEFAULT.right.talk);
  assert.deepEqual(m.left.back, DEFAULT.left.back);
  assert.notEqual(m.right.talk, DEFAULT.right.talk, 'fresh copies');
  const btns = createButtons({ table: DEFAULT, learned, now: () => 0 });
  assert.deepEqual(btns.learned().right.back[0], { b: 6, short: true });
  btns.learn('talk');
  btns.step('right', samp([7]), 0);
  btns.step('right', samp([]), 50);
  assert.deepEqual(btns.learned().right.talk[0], { b: 7 });
  assert.ok(btns.log().length > 0 && btns.log().length <= BTN.logMax + 2);
  btns.reset();
  assert.deepEqual(btns.learned(), { left: {}, right: {} });
  const r = btns.step('right', samp([6]), 100);
  assert.deepEqual(r.fired, [], 'the old learned R6 is gone');
  btns.step('right', samp([]), 150);
});

test('a learned map from prefs is validated (bad indices, unknown actions and odd sources are dropped)', () => {
  const bad = {
    right: {
      back: [
        { b: 6, short: true },
        { b: 40 },
        { b: '7' },
        { dpad: 'north' },
        null,
        { dpad: 'left', long: 'yes' },
      ],
      fly: [{ b: 2 }],
    },
    left: 'x',
  };
  assert.deepEqual(cleanLearned(bad), {
    right: { back: [{ b: 6, short: true }, { dpad: 'left' }] },
  });
  assert.deepEqual(cleanLearned(null), {});
  assert.deepEqual(cleanLearned([1]), {});
  const btns = createButtons({ table: DEFAULT, learned: bad, now: () => 0 });
  assert.deepEqual(btns.learned().right, { back: [{ b: 6, short: true }, { dpad: 'left' }] });
});

// ---- logical buttons, physMap, teach and btnMap migration --------------------------------
test('physMap: taught overrides PHYS_DEFAULT per logical button; null skips a button', () => {
  const p0 = physMap(null);
  assert.deepEqual(p0['R.A'], [{ hand: 'right', b: 4 }]);
  assert.deepEqual(p0['R.X'], [{ hand: 'left', b: 4, ifNoDpad: true }]);
  assert.deepEqual(p0['L.UP'], [{ hand: 'left', dpad: 'up' }]);
  const p1 = physMap({ 'R.A': { hand: 'right', b: 6 }, 'R.B': null, L: { bad: true } });
  assert.deepEqual(p1['R.A'], [{ hand: 'right', b: 6 }]);
  assert.deepEqual(p1['R.B'], []);
  assert.deepEqual(p1['R.Y'], [{ hand: 'left', b: 5, ifNoDpad: true }], 'other defaults stay');
  assert.deepEqual(
    cleanPhys({
      'R.A': { hand: 'right', b: 40 },
      'R.B': { hand: 'up', b: 4 },
      'R.X': { hand: 'left', dpad: 'north' },
      'L.UP': { hand: 'left', dpad: 'up' },
      nope: 1,
    }),
    { 'L.UP': { hand: 'left', dpad: 'up' } },
  );
});

test('teach keeps a duplicate physical button as an alias and says which buttons share it (never refused)', () => {
  assert.ok(LOGICAL.includes('R.A') && LOGICAL.includes('R.Y'));
  let r = assignPhys({}, 'R.Y', 'right', { b: 5 });
  assert.equal(r.ok, true);
  r = assignPhys(r.taught, 'R.A', 'right', { b: 5 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.also, ['R.Y']);
  assert.deepEqual(r.taught['R.A'], { hand: 'right', b: 5 });
  r = assignPhys({ 'R.Y': { hand: 'right', b: 5 } }, 'R.A', 'right', { b: 4 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.taught, { 'R.Y': { hand: 'right', b: 5 }, 'R.A': { hand: 'right', b: 4 } });
  // a D-pad direction is a distinct physical source; another hand's index is distinct too
  assert.equal(
    assignPhys({ 'R.B': { hand: 'right', b: 5 } }, 'L.DOWN', 'left', { dpad: 'down' }).ok,
    true,
  );
  assert.equal(assignPhys({ 'R.B': { hand: 'right', b: 5 } }, 'L.X', 'left', { b: 5 }).ok, true);
});

test('migrateBtnMap: an old learned btnMap becomes logical physical assignments', () => {
  const mig = migrateBtnMap({
    right: { back: [{ b: 6, short: true }], talk: [{ b: 4 }] },
    left: { back: [{ dpad: 'left', long: false }], recentre: [{ b: 3, long: true }] },
  });
  assert.deepEqual(mig['R.B'], { hand: 'right', b: 6 });
  assert.deepEqual(mig['R.A'], { hand: 'right', b: 4 });
  assert.deepEqual(mig['L.LEFT'], { hand: 'left', dpad: 'left' });
  assert.deepEqual(mig['L.STICK'], { hand: 'left', b: 3 });
  assert.deepEqual(migrateBtnMap(null), {});
  assert.deepEqual(migrateBtnMap({ right: { back: [{ b: 99 }] } }), {});
});
