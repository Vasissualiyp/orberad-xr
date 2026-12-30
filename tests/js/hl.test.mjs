// three highlight levels. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../../src/orberad_xr/static/scene/hl.js';

const callbacks = {
  gidOfAgent: (id) => ({ a: 'g1', b: 'g1', c: 'g2' })[id] || null,
  gidOfProject: (id) => ({ p1: 'g1', p2: 'g2' })[id] || null,
};

test('a sphere hit or lock is level 2', () => {
  assert.equal(H.shellLevels([{ kind: 'group', id: 'g1' }], callbacks).get('g1'), 2);
});

test('an agent inside is level 1', () => {
  const m = H.shellLevels([{ kind: 'agent', id: 'a' }], callbacks);
  assert.equal(m.get('g1'), 1);
});

test('both on one group is level 2 (max)', () => {
  const m = H.shellLevels(
    [
      { kind: 'agent', id: 'a' },
      { kind: 'group', id: 'g1' },
    ],
    callbacks,
  );
  assert.equal(m.get('g1'), 2);
});

test('a converted hit (kind group with agent) is level 2', () => {
  const m = H.shellLevels([{ kind: 'group', id: 'g1', agent: 'a' }], callbacks);
  assert.equal(m.get('g1'), 2);
});

test('the fold: prefix is stripped before the project lookup', () => {
  const seen = [];
  const m = H.shellLevels([{ kind: 'project', id: 'fold:p1' }], {
    gidOfProject: (id) => {
      seen.push(id);
      return 'g1';
    },
  });
  assert.deepEqual(seen, ['p1']);
  assert.equal(m.get('g1'), 1);
  assert.equal(H.shellLevels([{ kind: 'project', id: 'p1' }], callbacks).get('g1'), 1);
});

test('two groups are independent; null and unknown hits are ignored', () => {
  const m = H.shellLevels(
    [
      null,
      undefined,
      { kind: 'agent', id: 'zzz' },
      { kind: 'group', id: 'g1' },
      { kind: 'agent', id: 'c' },
      { kind: 'project', id: 'p1' },
    ],
    callbacks,
  );
  assert.equal(m.get('g1'), 2);
  assert.equal(m.get('g2'), 1);
  assert.equal(m.size, 2);
  assert.equal(H.shellLevels(null).size, 0);
});

test('encode maps 0 / 1 / 2 to 0 / 0.5 / 1', () => {
  assert.equal(H.encode(0), 0);
  assert.equal(H.encode(1), 0.5);
  assert.equal(H.encode(2), 1);
  assert.equal(H.encode(5), 1);
  assert.equal(H.encode(-1), 0);
});
