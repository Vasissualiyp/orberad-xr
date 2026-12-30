// the floating button clues module (pure parts).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/orberad_xr/static/ctl/clues.js';
import { physMap, AGENT_TABLE } from '../../src/orberad_xr/static/input/logical.js';
import { SAMPLE_TABLES as ST } from './fixtures/tables.mjs';

const LABELS = Object.freeze({
  level: 'B/X/Y: up / back',
  levelUp: 'Level up',
  levelDown: 'Level down',
  back: 'Back',
  talk: 'Hold: talk',
  hide: 'Hide',
  lock: 'Lock',
  undo: 'Undo',
  snapOff: 'Hold: no snap',
  menu: 'Menu',
  recentre: 'Hold: recentre',
});

test('CLUES defaults and anchors cover the logical buttons per hand', () => {
  assert.deepEqual(C.CLUES, { on: 1, show: 0, lookDeg: 28, size: 0.012, offM: 0.035, fadeMs: 200 });
  for (const prof of ['oculus-touch', 'generic']) {
    for (const hand of ['left', 'right']) {
      const a = C.ANCHORS[prof][hand];
      assert.ok(a && typeof a === 'object');
      for (const l of [
        'R.A',
        'R.B',
        'R.X',
        'R.Y',
        'L.UP',
        'L.DOWN',
        'L.LEFT',
        'L.RIGHT',
        'L.STICK',
        'R.STICK',
      ]) {
        assert.ok(Array.isArray(a[l]) && a[l].length === 3, prof + ' ' + hand + ' ' + l);
      }
    }
  }
});

test('cluesFor: one clue per physical button listing every gesture (press, hold: ..., grip: ...)', () => {
  // a sample table on the physical slots, untaught map (L.S1 = left 4, L.S2 = left 5)
  const L2 = { ...LABELS, redo: 'redo' };
  const list = C.cluesFor(ST.a, physMap(null), L2);
  const by = Object.fromEntries(list.map((c) => [c.logical, c]));
  assert.equal(by['R.A'].text, 'Hold: talk');
  assert.equal(by['R.B'].text, 'B/X/Y: up / back · hold: recentre');
  assert.equal(by['L.S1'].text, 'Undo · grip: redo');
  assert.equal(by['L.S2'].text, 'Hold: Lock · grip: no snap');
  assert.equal(by['L.S1'].hand, 'left');
  assert.ok(!by['R.X'] && !by['R.Y'] && !by['L.LEFT'], 'no logical-only clues');
  // logicals on one physical source give ONE clue (the first in table order, the live binding)
  const same = { ...physMap({ 'R.B': { hand: 'right', b: 5 } }), 'R.X': [{ hand: 'right', b: 5 }] };
  assert.deepEqual(
    C.cluesFor({ 'R.B:press': 'level', 'R.X:press': 'levelDown' }, same, LABELS).filter(
      (c) => c.hand === 'right',
    ),
    [{ logical: 'R.B', hand: 'right', text: 'B/X/Y: up / back' }],
  );
  // an unmapped / skipped button is skipped, and so is an action without a label
  assert.deepEqual(C.cluesFor(ST.a, physMap(null), { talk: 'Hold: talk' }), [
    { logical: 'R.A', hand: 'right', text: 'Hold: talk' },
  ]);
  assert.deepEqual(C.cluesFor(ST.a, {}, LABELS), []);
  // the generic module works for any table: the agent view as a table (press + hold on one button = one clue)
  const ag = C.cluesFor(AGENT_TABLE, physMap(null), LABELS);
  assert.deepEqual(
    ag.map((c) => [c.logical, c.text]),
    [
      ['R.A', 'Hold: talk'],
      ['R.B', 'Back · hold: recentre'],
      ['L.STICK', 'Menu'],
      ['R.STICK', 'Hold: recentre'],
      ['L.S1', 'Hold: talk'],
      ['L.S2', 'Back · hold: recentre'],
    ],
  );
  // the left slots point at the face button they resolve to
  assert.deepEqual(
    C.anchorFor('L.S1', 'left', 'oculus-touch'),
    C.anchorFor('L.X', 'left', 'oculus-touch'),
  );
});

test('the look fade maths: angle to the controller, threshold and fade over fadeMs', () => {
  const head = { pos: [0, 1.6, 0], yaw: 0 };
  assert.equal(C.lookAngleDeg(head, [0, 1.6, -1]), 0);
  assert.ok(Math.abs(C.lookAngleDeg(head, [1, 1.6, 0]) - 90) < 1e-6);
  assert.equal(C.lookAngleDeg(head, null), 180);
  assert.equal(C.looksAt(head, [0, 1.6, -1], 28), true);
  assert.equal(C.looksAt(head, [1, 1.6, 0.2], 28), false);
  // dir wins over yaw when both are given
  assert.equal(C.lookAngleDeg({ pos: [0, 1.6, 0], yaw: 0, dir: [1, 0, 0] }, [1, 1.6, 0]), 0);
  assert.equal(C.fadeStep(0, true, 100, 200), 0.5);
  assert.equal(C.fadeStep(0.5, true, 500, 200), 1);
  assert.equal(C.fadeStep(1, false, 50, 200), 0.75);
  assert.equal(C.fadeStep(0.25, false, 500, 200), 0);
  assert.equal(C.fadeStep(0, true, 10, 0), 1);
});
