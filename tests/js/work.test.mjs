// the workspace counts only pulled objects currently in the user space; leaving it stores the group's
// landing place and unpulls; the full text. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../../src/orberad_xr/static/fleet/work.js';
import { SPACE } from '../../src/orberad_xr/static/fleet/space.js';
import { facing } from '../../src/orberad_xr/static/math/geom.js';

test('liveRefs keeps key order, counts in-reach and kept refs as live', () => {
  const keys = ['r7', 'r2', 'r5', 'r9', 'r0', 'r3', 'r1', 'r8', 'r4', 'r6'];
  const pulled = Object.fromEntries(keys.map((k) => [k, { pos: [5, 0, 5] }]));
  const posOf = (ref) => {
    if (ref === 'r2') return [0, SPACE.eye, 0.4]; // within reach
    if (ref === 'r5') return [0.6, SPACE.eye + 0.3, -0.5]; // within reach
    if (ref === 'r9') return [9, 9, 9]; // far, but kept (held / in flight)
    return [5, 0, 5];
  };
  const rOf = () => 0.2;
  const res = W.liveRefs(pulled, { posOf, rOf, head: [0, SPACE.eye, 0], keep: new Set(['r9']) });
  assert.deepEqual(res.live, ['r2', 'r5', 'r9']);
  assert.deepEqual(res.stale, ['r7', 'r0', 'r3', 'r1', 'r8', 'r4', 'r6']);
  assert.equal(res.live.length + res.stale.length, 10);
  // a missing position is stale unless kept; a big radius can still reach
  const r2 = W.liveRefs(
    { a: {}, b: {} },
    {
      posOf: (ref) => (ref === 'a' ? null : [0, SPACE.eye, 0.9]),
      rOf: () => 0.2,
      head: [0, SPACE.eye, 0],
    },
  );
  assert.deepEqual(r2.live, ['b']);
  assert.deepEqual(r2.stale, ['a']);
  const r3 = W.liveRefs(
    { a: {} },
    { posOf: () => [2, SPACE.eye, 0], rOf: () => 0.1, head: [0, SPACE.eye, 0] },
  );
  assert.deepEqual(r3.live, []);
  assert.deepEqual(r3.stale, ['a']);
});

test('leaveOps stores a group landing with its scale and unpulls; an agent just unpulls; bad pos unpulls', () => {
  const pos = [0.2, 1.3, -0.8];
  const eye = [0, SPACE.eye, 0];
  const ops = W.leaveOps('g-a', { kind: 'group', pos, scale: 1.4, eye });
  assert.equal(ops.length, 2);
  assert.equal(ops[0].op, 'place-group');
  assert.equal(ops[0].gid, 'g-a');
  assert.deepEqual(ops[0].place.pos, pos);
  assert.deepEqual(ops[0].place.rot, facing(pos, eye));
  assert.equal(ops[0].place.space, 'local-floor');
  assert.equal(ops[0].place.scale, 1.4);
  assert.deepEqual(ops[1], { op: 'unpull', ref: 'g-a' });
  const plain = W.leaveOps('g-a', { kind: 'group', pos });
  assert.ok(!('scale' in plain[0].place));
  const one = W.leaveOps('g-a', { kind: 'group', pos, scale: 1 });
  assert.ok(!('scale' in one[0].place));
  assert.deepEqual(W.leaveOps('host/a', { kind: 'agent', pos, scale: 2 }), [
    { op: 'unpull', ref: 'host/a' },
  ]);
  assert.deepEqual(W.leaveOps('g-a', { kind: 'group', pos: [NaN, 0, 0] }), [
    { op: 'unpull', ref: 'g-a' },
  ]);
  assert.deepEqual(W.leaveOps('g-a', { kind: 'group' }), [{ op: 'unpull', ref: 'g-a' }]);
});

test('fullText(8) exact', () => {
  assert.equal(
    W.fullText(8),
    'The workspace is full: 8 spheres near you, send one back with a flick away',
  );
});
