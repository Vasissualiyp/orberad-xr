// the button legend of a mode's logical table (kinds/modes.js legendFromTable); the sample table `a` stands for a mode's own
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../src/orberad_xr/static/kinds/modes.js';
import { SAMPLE_TABLES as ST } from './fixtures/tables.mjs';

test('the legend is generated from a logical button table', () => {
  assert.deepEqual(M.legendFromTable(ST.a), [
    'B/X/Y level, hold recentre · hold A talk',
    'L1 undo, grip redo · hold L2 lock, grip snapOff',
  ]);
  assert.deepEqual(
    M.legendFromTable(ST.a, { level: 'up / back', talk: 'copy / talk', snapOff: 'no snap' }).join(
      ' · ',
    ),
    'B/X/Y up / back, hold recentre · hold A copy / talk · L1 undo, grip redo · hold L2 lock, grip no snap',
    'the mode adds its words',
  );
  assert.deepEqual(
    M.legendFromTable({ 'R.B:press': 'back', 'R.X:press': 'levelDown' }, { levelDown: 'down' }),
    ['X down · B back'],
    'a table with X keeps plain B',
  );
  assert.deepEqual(M.legendFromTable({}), []);
  assert.deepEqual(M.legendFromTable({ 'R.X:press': 'levelDown' }, { levelDown: 'down' }), [
    'X down',
  ]);
  assert.deepEqual(
    M.legendFromTable(
      { 'R.X:press': 'levelDown', 'R.Y:press': 'levelUp', 'L.LEFT:press': 'hide' },
      { levelDown: 'down', levelUp: 'up' },
    ),
    ['X down · Y up', 'D-pad ◀ hide'],
  );
  const custom = { ...ST.a, 'L.S1:press': 'lock', 'L.S2:press': 'undo' };
  assert.equal(
    M.legendFromTable(custom, { snapOff: 'no snap' })[1],
    'L1 lock, grip redo · L2 undo, hold lock, grip no snap',
  );
});
