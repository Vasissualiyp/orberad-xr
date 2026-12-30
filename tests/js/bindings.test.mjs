// mode tables obey one-button-one-action and resolve through the per-device physical map.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MODE_TABLES,
  checkTable,
  parseSlot,
  AGENT_TABLE,
  physMap,
  resolve,
  aliasLines,
  teachPrompt,
} from '../../src/orberad_xr/static/input/logical.js';
import { SAMPLE_TABLES as ST } from './fixtures/tables.mjs';
const TABLES = { ...MODE_TABLES, ...ST };

// the default tables are written on the headset's PHYSICAL slots: right A (b4) and ONE B/X/Y slot (b5),
// left two slots (L.S1 = the one Teach called UP, else b4; L.S2 = the other), the stick clicks and grip combos. One action per slot
// and gesture; press + hold (+ grip) of one button may all be bound; one action may sit on two slots (recentre).
const strip = (v) => (v ? { slot: v.slot, action: v.action } : v);
test('every MODE_TABLES entry passes checkTable, has one action per slot and gesture, and a way back', () => {
  for (const [name, table] of Object.entries(TABLES)) {
    assert.deepEqual(checkTable(table), [], name);
    const actions = Object.values(table);
    assert.ok(
      actions.includes('back') || (name === 'a' && actions.includes('level')),
      name + ' binds Back',
    );
    for (const slot of Object.keys(table)) {
      const ps = parseSlot(slot);
      assert.ok(ps, name + ' slot ' + slot);
      // only physical names in the default tables: no R.X / R.Y / D-pad logicals
      assert.ok(
        ['R.A', 'R.B', 'L.S1', 'L.S2', 'L.STICK', 'R.STICK'].includes(ps.logical),
        name + ' ' + slot + ' is a physical slot',
      );
    }
  }
  assert.deepEqual(Object.keys(MODE_TABLES).sort(), ['room']);
  assert.deepEqual(ST.a, {
    'R.A:hold': 'talk',
    'R.B:press': 'level',
    'R.B:hold': 'recentre',
    'L.S1:press': 'undo',
    'L.S1:grip': 'redo',
    'L.S2:hold': 'lock',
    'L.S2:grip': 'snapOff',
    'L.STICK:press': 'menu',
    'R.STICK:hold': 'recentre',
  });
  for (const t of [ST.b, ST.c, MODE_TABLES.room, AGENT_TABLE]) {
    assert.deepEqual(checkTable(t), []);
    assert.equal(t['R.B:press'], 'back');
    assert.equal(t['R.B:hold'], 'recentre');
    assert.equal(t['L.STICK:press'], 'menu');
    assert.ok(
      !Object.entries(t).some(([k, v]) => v === 'menu' && !k.includes('STICK')),
      'the menu is only on the stick click',
    );
  }
});

test('checkTable names each problem kind (and allows press + hold + grip of one button)', () => {
  assert.deepEqual(checkTable({ 'R.B:press': ['back', 'talk'] }), ['two actions on R.B:press']);
  assert.deepEqual(
    checkTable([
      ['R.B:press', 'back'],
      ['R.B:press', 'talk'],
    ]),
    ['two actions on R.B:press'],
  );
  assert.deepEqual(
    checkTable({ 'R.B:press': 'back', 'R.B:hold': 'recentre', 'R.B:grip': 'hide' }),
    [],
  );
  assert.deepEqual(checkTable({ 'R.B:press': 'back', 'L.S2:press': 'back' }), []);
  assert.deepEqual(checkTable({ 'R.B:tap': 'back' }), ['bad slot R.B:tap']);
});

test('the two left slots: L.S1 = the slot Teach called UP (undo), L.S2 = the other; untaught b4 / b5', () => {
  assert.deepEqual(physMap(null)['L.S1'], [{ hand: 'left', b: 4 }]);
  assert.deepEqual(physMap(null)['L.S2'], [{ hand: 'left', b: 5 }]);
  const t = physMap({ 'L.UP': { hand: 'left', b: 5 } });
  assert.deepEqual(t['L.S1'], [{ hand: 'left', b: 5 }]);
  assert.deepEqual(t['L.S2'], [{ hand: 'left', b: 4 }]);
  // UP is exactly the source taught, whatever it is (a d-pad, another index); L.S2 = another taught left source
  assert.deepEqual(physMap({ 'L.UP': { hand: 'left', dpad: 'up' } })['L.S1'], [
    { hand: 'left', dpad: 'up' },
  ]);
  const own = physMap({
    'L.UP': { hand: 'left', b: 13 },
    'L.LEFT': { hand: 'left', b: 13 },
    'L.DOWN': { hand: 'left', b: 12 },
  });
  assert.deepEqual(own['L.S1'], [{ hand: 'left', b: 13 }]);
  assert.deepEqual(own['L.S2'], [{ hand: 'left', b: 12 }]);
  // the taught UP source carries undo, never hide (an earlier table had L.LEFT hide win on the shared source)
  const r = resolve(ST.a, own, { dpadSeen: false });
  assert.equal(r.byPhys.get('left:13').action, 'undo');
  assert.ok(
    ![...r.byPhys.values()].some((v) =>
      Object.values(v.gestures || {}).some((g) => g.action === 'hide'),
    ),
    'no button hides',
  );
  // the stick and the grip / trigger are never a left slot
  assert.deepEqual(physMap({ 'L.UP': { hand: 'left', b: 3 } })['L.S1'], [{ hand: 'left', b: 4 }]);
});

test('resolve: one physical button carries its press, hold and grip gestures', () => {
  const r = resolve(ST.a, physMap(null), { dpadSeen: false });
  const b5 = r.byPhys.get('right:5');
  assert.deepEqual(strip(b5), { slot: 'R.B:press', action: 'level' });
  assert.deepEqual(b5.gestures, {
    press: { slot: 'R.B:press', action: 'level' },
    hold: { slot: 'R.B:hold', action: 'recentre' },
  });
  assert.deepEqual(r.byPhys.get('right:4').gestures, {
    hold: { slot: 'R.A:hold', action: 'talk' },
  });
  assert.deepEqual(r.byPhys.get('left:4').gestures, {
    press: { slot: 'L.S1:press', action: 'undo' },
    grip: { slot: 'L.S1:grip', action: 'redo' },
  });
  assert.deepEqual(r.byPhys.get('left:5').gestures, {
    hold: { slot: 'L.S2:hold', action: 'lock' },
    grip: { slot: 'L.S2:grip', action: 'snapOff' },
  });
  assert.deepEqual(strip(r.byPhys.get('left:3')), { slot: 'L.STICK:press', action: 'menu' });
  assert.deepEqual(r.aliases, []);
});

test('resolve: two logicals on ONE physical source: the first in table order is live, the second is an alias (never two actions)', () => {
  // the headset: X, Y and B all read as right 5
  const taught = { 'R.B': { hand: 'right', b: 5 } };
  const phys = {
    ...physMap(taught),
    'R.X': [{ hand: 'right', b: 5 }],
    'R.Y': [{ hand: 'right', b: 5 }],
  };
  const table = {
    'R.B:press': 'level',
    'R.X:press': 'levelDown',
    'R.Y:press': 'levelUp',
    'R.A:hold': 'talk',
  };
  const r = resolve(table, phys, { dpadSeen: true });
  assert.deepEqual(strip(r.byPhys.get('right:5')), { slot: 'R.B:press', action: 'level' });
  assert.equal(
    [...r.byPhys.values()].filter((v) => v.action === 'levelDown' || v.action === 'levelUp').length,
    0,
  );
  assert.deepEqual(
    r.aliases.map((a) => [a.logical, a.ofLogical, a.key]),
    [
      ['R.X', 'R.B', 'right:5'],
      ['R.Y', 'R.B', 'right:5'],
    ],
  );
  assert.ok(!r.unbound.includes('R.X') && !r.unbound.includes('R.Y'));
  assert.deepEqual(aliasLines(r.aliases), [
    'X: alias of B (one button), only B is live',
    'Y: alias of B (one button), only B is live',
  ]);
});

test('resolve honours a taught map and skipped (null) logical buttons', () => {
  const taught = { 'R.A': { hand: 'right', b: 6 }, 'R.B': null, 'R.X': { hand: 'right', b: 7 } };
  const phys = physMap(taught);
  assert.deepEqual(phys['R.A'], [{ hand: 'right', b: 6 }]);
  assert.deepEqual(phys['R.B'], []);
  const r = resolve(ST.a, phys, { dpadSeen: true });
  assert.deepEqual(strip(r.byPhys.get('right:6')), { slot: 'R.A:hold', action: 'talk' });
  assert.equal(
    r.byPhys.has('right:7'),
    false,
    'R.X is taught but the sample table binds nothing to it',
  );
  assert.equal(r.byPhys.has('right:5'), false);
  assert.ok(r.unbound.includes('R.B'));
});

test('Debug > Tools shows the Teach buttons walkthrough (prompt, highlighted controller cell, Skip, Reset)', async () => {
  const D = await import('../../src/orberad_xr/static/debug/tools.js');
  const UI = await import('../../src/orberad_xr/static/ui/audit.js');
  const { measure } = await import('./fitkit.mjs');
  const s = D.toolsPage(
    {
      teach: { active: true, i: 0, logical: 'R.A', prompt: teachPrompt('R.A') },
      hapticLine: '',
      buttonsLog: [],
    },
    measure,
  ).spec;
  const find = (id) => s.buttons.find((b) => b.id === id);
  assert.match(s.rows.map((r) => r.text).join('\n'), /Press A on the right controller \(or Skip\)/);
  assert.equal(find('ctl-R.A').style, 'sel');
  assert.equal(find('ctl-R.B').style, 'plain');
  assert.notEqual(find('bt-skip').disabled, true);
  assert.ok(find('bt-teach') && find('bt-reset'));
  assert.deepEqual(UI.fit(s, { H: Math.round(1024 * 0.8), kind: 'debug', measure }), []);
  // createTools routes bt-teach / bt-skip / bt-reset to the host callbacks, guarded so a bare host still runs
  const calls = [];
  const host = { id: 'xr-debug', panel: { measureFn: measure, draw() {} } };
  const tl = D.createTools(
    {
      teachState: () => ({
        active: calls.some((c) => c === 'start') && !calls.includes('cancel'),
        i: 0,
        logical: 'R.A',
        prompt: teachPrompt('R.A'),
      }),
      teachStart: () => calls.push('start'),
      teachCancel: () => calls.push('cancel'),
      teachSkip: () => calls.push('skip'),
      resetButtons: () => calls.push('reset'),
      learnState: () => ({ armed: null, learned: {} }),
    },
    host,
  );
  tl.press('bt-teach');
  tl.press('bt-skip');
  tl.press('bt-reset');
  assert.deepEqual(calls, ['start', 'skip', 'reset']);
});

test('no table binds hide to a button, and lock only to a hold', () => {
  for (const t of [...Object.values(TABLES), AGENT_TABLE]) {
    for (const [slot, act] of Object.entries(t)) {
      assert.notEqual(act, 'hide', slot);
      if (act === 'lock') assert.match(slot, /:hold$/);
    }
  }
});
