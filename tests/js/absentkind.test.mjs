// An object of a kind whose plugin is not installed: the page does not draw it, list it, grab it or clear it, and
// leaves it as it is in every write.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../src/orberad_xr/static/vendor/three.module.min.js';
import { createKindsHost, isKnownKind } from '../../src/orberad_xr/static/kinds/kinds.js';
import { attachHand } from '../../src/orberad_xr/static/rooms/handctl.js';
import { createRoomLayer } from '../../src/orberad_xr/static/rooms/layer.js';
import { objectsPageSpec, testPageSpec } from '../../src/orberad_xr/static/rooms/menuobjects.js';
import { roomOp } from '../../src/orberad_xr/static/rooms/store.js';

const row = (id, n, kind, more = {}) => ({
  id,
  kind,
  n,
  pos: [0, 1, -1],
  rot: [0, 0, 0, 1],
  created: '2030-01-05T10:00:00Z',
  label: '',
  ref: true,
  ...more,
});
const GONE = row('o-0000a1', 1, 'plant', { ext: { leaves: 3, nest: [{ a: 1.5 }] } });
const CUBE = row('o-0000b2', 2, 'cube', { pos: [1, 1, -1] });
const room = () => ({ name: 'Room A', objects: structuredClone([GONE, CUBE]) });

test('no plugin, no kind: the layer draws and picks only the cube', () => {
  assert.equal(isKnownKind('plant'), false);
  const layer = createRoomLayer({ THREE, parent: new THREE.Group() });
  layer.setObjects(room().objects);
  assert.equal(layer.stats().objects, 1);
  assert.equal(layer.objectPose(GONE.id), null);
  layer.dispose();
});

test('no plugin: no layer gets the object, and the menu pages do not list it', () => {
  const host = createKindsHost({});
  host.sync(room().objects, {});
  assert.equal(host.has('plant'), false);
  for (const spec of [objectsPageSpec({ room: room() }), testPageSpec({ room: room() })]) {
    const ids = spec.buttons.map((b) => b.id).filter((id) => id.includes('o-0000'));
    assert.ok(ids.length && ids.every((id) => id.endsWith(CUBE.id)), ids.join(' '));
  }
});

test('writes leave it and its ext alone: move, ref, add, remove, Remove all', () => {
  let r = room();
  for (const op of [
    { op: 'obj-move', id: CUBE.id, pos: [2, 1, -1] },
    { op: 'obj-ref', id: CUBE.id, ref: false },
    { op: 'obj-add', obj: row('o-0000c3', 3, 'pin') },
    { op: 'obj-remove', id: 'o-0000c3' },
  ]) {
    r = roomOp(r, op);
    assert.deepEqual(r.objects[0], GONE, op.op);
  }
  assert.deepEqual(roomOp(r, { op: 'obj-clear' }).objects, [GONE]);
});

test('align by hand never takes it: a grip inside it moves the room', () => {
  for (const [kind, taken] of [
    ['plant', 'frame'],
    ['cube', 'object'],
  ]) {
    const o = row('o-0000a1', 1, kind);
    const hand = attachHand({
      objects: () => [o],
      T: () => null,
      getT: () => null,
      controllers: () => [{ hand: 'right', gripPose: { pos: [0, 1, -1], rot: [0, 0, 0, 1] } }],
    });
    hand.start();
    hand.onInput({ t: 'squeezestart', hand: 'right' });
    assert.equal(hand.info().grabs.right, taken, kind);
    hand.dispose();
  }
});
