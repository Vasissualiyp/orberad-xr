// Teach buttons never refuses; aliases are real (X, Y and B can be one physical button).
import test from 'node:test';
import assert from 'node:assert/strict';
import { assignPhys, resolve, physMap } from '../../src/orberad_xr/static/input/logical.js';
import * as D from '../../src/orberad_xr/static/debug/tools.js';
import { SAMPLE_TABLES as ST } from './fixtures/tables.mjs';

test('a source another button already has is kept as an alias and reported as "also pressed"', () => {
  let t = assignPhys({}, 'R.B', 'right', { b: 5 }).taught;
  const r = assignPhys(t, 'R.X', 'right', { b: 5 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.also, ['R.B']);
  assert.deepEqual(r.taught['R.B'], { hand: 'right', b: 5 });
  assert.deepEqual(r.taught['R.X'], { hand: 'right', b: 5 });
  const r3 = assignPhys(r.taught, 'R.Y', 'right', { b: 5 });
  assert.deepEqual(r3.also.sort(), ['R.B', 'R.X']);
  assert.deepEqual(assignPhys({}, 'R.A', 'right', { b: 4 }).also, []);
});
test('reassign takes the source from the others (they become "not on this controller")', () => {
  let t = assignPhys({}, 'R.B', 'right', { b: 5 }).taught;
  t = assignPhys(t, 'R.X', 'right', { b: 5 }).taught;
  const r = assignPhys(t, 'R.Y', 'right', { b: 5 }, { reassign: true });
  assert.equal(r.taught['R.B'], null);
  assert.equal(r.taught['R.X'], null);
  assert.deepEqual(r.taught['R.Y'], { hand: 'right', b: 5 });
});
test('only a malformed source is refused, never "already"', () => {
  assert.equal(assignPhys({}, 'R.A', 'right', {}).ok, false);
  assert.equal(assignPhys({}, 'NOPE', 'right', { b: 4 }).ok, false);
});
test('an aliased taught map still resolves: one physical press, one action (first table slot wins)', () => {
  let t = assignPhys({}, 'R.B', 'right', { b: 5 }).taught;
  t = assignPhys(t, 'R.X', 'right', { b: 5 }).taught;
  const res = resolve(ST.a, physMap(t), { dpadSeen: false });
  assert.ok(res.byPhys.has('right:5'));
  assert.equal(res.byPhys.size >= 1, true);
});
test('the Teach page always has Skip, Back, Not on it and Reset all; Take-from shows only with an alias', () => {
  const ids = (st) => D.toolsPage({ teach: st, learn: {} }).spec.buttons.map((b) => b.id);
  for (const st of [
    { active: true, i: 0 },
    { active: true, i: 5, canBack: true, also: [] },
  ]) {
    const i = ids(st);
    for (const id of ['bt-skip', 'bt-back', 'bt-none', 'bt-reset']) assert.ok(i.includes(id), id);
    assert.ok(!i.includes('bt-reassign'));
  }
  assert.ok(ids({ active: true, i: 5, canBack: true, also: ['B', 'X'] }).includes('bt-reassign'));
  const back0 = D.toolsPage({ teach: { active: true, i: 0 }, learn: {} }).spec.buttons.find(
    (b) => b.id === 'bt-back',
  );
  assert.equal(!!back0.disabled, true);
  assert.equal(
    D.toolsPage({ teach: { active: false }, learn: {} }).spec.buttons.find(
      (b) => b.id === 'bt-reset',
    ).label,
    'Reset all',
  );
});
test('createTools routes Back / Not on it / Take from to the host', () => {
  const calls = [];
  const host = {
    teachState: () => ({ active: true }),
    teachBack: () => calls.push('back'),
    teachNone: () => calls.push('none'),
    teachReassign: () => calls.push('re'),
  };
  const t = D.createTools(host, null);
  t.press('bt-back');
  t.press('bt-none');
  t.press('bt-reassign');
  assert.deepEqual(calls, ['back', 'none', 're']);
});
