// room state ops, replay, payload and ids.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../src/orberad_xr/static/rooms/store.js';

const baseRoom = () => ({
  id: 'r-0a1b2c3d',
  name: 'Room A',
  rev: 7,
  created: '2030-01-02T10:00:00Z',
  updated: '2030-01-02T10:20:00Z',
  updated_by: 'dddd0001',
  last_used: '2030-01-02T10:20:00Z',
  layout: null,
  pin: { chats: false, groups: false },
  calib: null,
  aligned: null,
  anchors: [],
  fingerprint: { floor_y: null, stage: null, bounds: null },
  objects: [],
  tests: [],
});
const obj = (id, n = 1) => ({
  id,
  kind: 'cube',
  n,
  pos: [0.1, 0.2, 0.3],
  rot: [0, 0, 0, 1],
  created: '2030-01-02T10:05:00Z',
  label: '',
  ref: false,
});

test('roomOp never mutates its input and returns null when the op no longer applies', () => {
  const room = baseRoom();
  const frozen = JSON.stringify(room);
  let r = S.roomOp(room, { op: 'obj-add', obj: obj('o-111111', 1) });
  assert.equal(r.objects.length, 1);
  r.objects[0].pos[0] = 99;
  assert.equal(JSON.stringify(room), frozen);
  assert.equal(S.roomOp(room, { op: 'obj-remove', id: 'o-999999' }), null);
  assert.equal(
    S.roomOp(room, { op: 'obj-move', id: 'o-999999', pos: [0, 0, 0], rot: [0, 0, 0, 1] }),
    null,
  );
  assert.equal(S.roomOp(room, { op: 'obj-ref', id: 'o-999999', ref: true }), null);
  assert.equal(S.roomOp(room, { op: 'anchor-remove', id: 'a-999999' }), null);
  assert.equal(S.roomOp(room, { op: 'unknown' }), null);
  assert.equal(S.roomOp(null, { op: 'obj-clear' }), null);
});

test('every object op', () => {
  let room = baseRoom();
  room = S.roomOp(room, { op: 'obj-add', obj: obj('o-111111', 1) });
  room = S.roomOp(room, { op: 'obj-add', obj: obj('o-222222', 2) });
  assert.equal(room.objects.length, 2);
  // duplicate id is refused
  assert.equal(S.roomOp(room, { op: 'obj-add', obj: obj('o-111111', 3) }), null);
  room = S.roomOp(room, {
    op: 'obj-move',
    id: 'o-111111',
    pos: [1, 2, 3],
    rot: [0, 0.7071, 0, 0.7071],
  });
  assert.deepEqual(room.objects[0].pos, [1, 2, 3]);
  assert.deepEqual(room.objects[0].rot, [0, 0.7071, 0, 0.7071]);
  room = S.roomOp(room, { op: 'obj-ref', id: 'o-111111', ref: true });
  assert.equal(room.objects[0].ref, true);
  room = S.roomOp(room, { op: 'obj-ref', id: 'o-111111', ref: false });
  assert.equal(room.objects[0].ref, false);
  room = S.roomOp(room, { op: 'obj-remove', id: 'o-111111' });
  assert.deepEqual(
    room.objects.map((o) => o.id),
    ['o-222222'],
  );
  room = S.roomOp(room, { op: 'obj-clear' });
  assert.deepEqual(room.objects, []);

  // 48 object cap
  let full = baseRoom();
  for (let i = 0; i < 48; i++) {
    const id = 'o-' + (0x100000 + i).toString(16).padStart(6, '0');
    full = S.roomOp(full, { op: 'obj-add', obj: obj(id, i + 1) });
    assert.ok(full);
  }
  assert.equal(full.objects.length, 48);
  assert.equal(S.roomOp(full, { op: 'obj-add', obj: obj('o-ffffff', 99) }), null);
});

test('calib, aligned, anchor ops, pin, test-add (newest 10), name, layout', () => {
  let room = baseRoom();
  const calib = {
    points: [
      { label: 'Mark A', pos: [0, 0.9, 0] },
      { label: 'Mark B', pos: [2.6, 1.2, 0] },
    ],
    created: '2030-01-02T10:01:00Z',
  };
  room = S.roomOp(room, { op: 'calib', calib });
  assert.deepEqual(room.calib, calib);
  const aligned = {
    at: '2030-01-02T10:20:00Z',
    strategy: 'calib',
    residual_cm: 1.5,
    floor_dy_cm: 0.5,
    device: 'dddd0001',
  };
  const fp = {
    floor_y: 0,
    stage: { pos: [0, 0, 0], rot: [0, 0, 0, 1] },
    bounds: { area: 12, perim: 14, n: 4 },
  };
  room = S.roomOp(room, { op: 'aligned', aligned, fingerprint: fp });
  assert.deepEqual(room.aligned, aligned);
  assert.deepEqual(room.fingerprint, fp);

  room = S.roomOp(room, {
    op: 'anchor-add',
    anchor: { id: 'a-111111', handle: 'h1', pos: [0, 0, 0], rot: [0, 0, 0, 1], created: 'x' },
  });
  assert.equal(room.anchors.length, 1);
  assert.equal(
    S.roomOp(room, {
      op: 'anchor-add',
      anchor: { id: 'a-111111', handle: 'h2', pos: [0, 0, 0], rot: [0, 0, 0, 1], created: 'x' },
    }),
    null,
  );
  room = S.roomOp(room, {
    op: 'anchor-add',
    anchor: { id: 'a-222222', handle: 'h2', pos: [0, 0, 0], rot: [0, 0, 0, 1], created: 'x' },
  });
  room = S.roomOp(room, { op: 'anchor-remove', id: 'a-111111' });
  assert.deepEqual(
    room.anchors.map((a) => a.id),
    ['a-222222'],
  );

  // 16 anchor cap
  let many = baseRoom();
  for (let i = 0; i < 16; i++) {
    const id = 'a-' + (0x100000 + i).toString(16).padStart(6, '0');
    many = S.roomOp(many, {
      op: 'anchor-add',
      anchor: { id, handle: 'h' + i, pos: [0, 0, 0], rot: [0, 0, 0, 1], created: 'x' },
    });
    assert.ok(many);
  }
  assert.equal(
    S.roomOp(many, {
      op: 'anchor-add',
      anchor: { id: 'a-ffffff', handle: 'h', pos: [0, 0, 0], rot: [0, 0, 0, 1], created: 'x' },
    }),
    null,
  );

  // pin takes ui too and always writes set: true
  room = S.roomOp(room, { op: 'pin', chats: true });
  assert.deepEqual(room.pin, { chats: true, groups: false, ui: true, set: true });
  room = S.roomOp(room, { op: 'pin', groups: true });
  assert.deepEqual(room.pin, { chats: true, groups: true, ui: true, set: true });
  room = S.roomOp(room, { op: 'pin', ui: false });
  assert.deepEqual(room.pin, { chats: true, groups: true, ui: false, set: true });
  assert.equal(S.roomOp(room, { op: 'pin' }), null);

  for (let i = 0; i < 12; i++) {
    room = S.roomOp(room, {
      op: 'test-add',
      test: { at: 't' + i, restart: 'none', strategy: 'calib', residual_cm: 1, rows: [] },
    });
  }
  assert.equal(room.tests.length, 10);
  assert.equal(room.tests[0].at, 't2');
  assert.equal(room.tests[9].at, 't11');

  room = S.roomOp(room, { op: 'name', name: 'Room B' });
  assert.equal(room.name, 'Room B');
  room = S.roomOp(room, { op: 'layout', id: 'x-1a2b3c4d' });
  assert.equal(room.layout, 'x-1a2b3c4d');
  room = S.roomOp(room, { op: 'layout', id: null });
  assert.equal(room.layout, null);
});

test('replayRoom drops ops for removed objects and leaves the server room untouched', () => {
  const server = baseRoom();
  const ops = [
    { op: 'obj-add', obj: obj('o-111111', 1) },
    { op: 'obj-add', obj: obj('o-222222', 2) },
    { op: 'obj-move', id: 'o-111111', pos: [1, 1, 1], rot: [0, 0, 0, 1] },
    { op: 'obj-remove', id: 'o-111111' },
    { op: 'obj-move', id: 'o-111111', pos: [2, 2, 2], rot: [0, 0, 0, 1] }, // dropped
    { op: 'obj-remove', id: 'o-111111' }, // dropped
    { op: 'name', name: 'Room C' },
  ];
  const out = S.replayRoom(server, ops);
  assert.deepEqual(
    out.objects.map((o) => o.id),
    ['o-222222'],
  );
  assert.equal(out.name, 'Room C');
  assert.equal(server.objects.length, 0);
  assert.equal(server.name, 'Room A');
  const empty = S.replayRoom(server, []);
  assert.deepEqual(empty, server);
  assert.notEqual(empty, server);
  assert.equal(
    S.replayRoom(server, [{ op: 'obj-add', obj: obj('o-333333', 3) }]).objects.length,
    1,
  );
});

test('roomPayload: expect_rev plus the given ROOM_KEYS only', () => {
  const room = baseRoom();
  room.objects = [obj('o-111111', 1)];
  const p = S.roomPayload(room, ['name', 'objects']);
  assert.deepEqual(Object.keys(p).sort(), ['expect_rev', 'name', 'objects']);
  assert.equal(p.expect_rev, 7);
  assert.equal(p.name, 'Room A');
  assert.deepEqual(p.objects, room.objects);
  p.objects[0].pos[0] = 42;
  assert.equal(room.objects[0].pos[0], 0.1, 'payload is a deep copy');
  const all = S.roomPayload(room);
  assert.equal(all.expect_rev, 7);
  assert.ok('layout' in all && 'pin' in all && 'calib' in all && 'tests' in all);
});

test('place-ui / reset-ui; a room without places keeps it absent', () => {
  let room = baseRoom();
  assert.ok(!('places' in room));
  // every other op leaves a room without places unchanged (no places key appears)
  room = S.roomOp(room, { op: 'calib', calib: { points: [], created: 't' } });
  assert.ok(!('places' in room));
  room = S.roomOp(room, { op: 'name', name: 'Room B' });
  assert.ok(!('places' in room));
  assert.equal(S.roomOp(room, { op: 'reset-ui', keys: 'all' }), null);
  assert.equal(S.roomOp(room, { op: 'reset-ui', keys: ['menu'] }), null);
  assert.ok(!('places' in room));

  const menu = { pos: [0.3, 1.5, -1.2], rot: [0, 0.1, 0, 0.995], w: 1.5 };
  const frozen = JSON.stringify(room);
  room = S.roomOp(room, { op: 'place-ui', key: 'menu', place: menu });
  assert.equal(JSON.stringify(JSON.parse(frozen)), frozen);
  assert.deepEqual(room.places, { menu });
  // updating an existing key keeps the others
  room = S.roomOp(room, {
    op: 'place-ui',
    key: 'debug',
    place: { pos: [0, 1, -1], rot: [0, 0, 0, 1] },
  });
  assert.deepEqual(Object.keys(room.places).sort(), ['debug', 'menu']);
  assert.deepEqual(room.places.debug, { pos: [0, 1, -1], rot: [0, 0, 0, 1] });
  // bad keys / bad places are refused and do not mutate
  const before = JSON.stringify(room);
  for (const key of ['', 'Menu', '1menu', 'exit', 'confirm', 'newgroup', 'a'.repeat(33), 'a_b']) {
    assert.equal(S.roomOp(room, { op: 'place-ui', key, place: menu }), null, key);
  }
  assert.equal(
    S.roomOp(room, { op: 'place-ui', key: 'menu', place: { pos: [0, 1], rot: [0, 0, 0, 1] } }),
    null,
  );
  assert.equal(
    S.roomOp(room, { op: 'place-ui', key: 'menu', place: { pos: [0, 1, 0], rot: [0, 0, 0, 2] } }),
    null,
  );
  assert.equal(
    S.roomOp(room, {
      op: 'place-ui',
      key: 'menu',
      place: { pos: [0, 1, 0], rot: [0, 0, 0, 1], w: 9 },
    }),
    null,
  );
  assert.equal(JSON.stringify(room), before);
  // 16 kinds at most
  let many = baseRoom();
  for (let i = 0; i < 16; i++) {
    many = S.roomOp(many, {
      op: 'place-ui',
      key: 'p' + i,
      place: { pos: [0, 1, 0], rot: [0, 0, 0, 1] },
    });
    assert.ok(many);
  }
  assert.equal(
    S.roomOp(many, { op: 'place-ui', key: 'p16', place: { pos: [0, 1, 0], rot: [0, 0, 0, 1] } }),
    null,
  );
  // reset-ui deletes the listed keys; emptied, places is {} so the save carries it (the server stores no empty places)
  room = S.roomOp(room, { op: 'reset-ui', keys: ['menu'] });
  assert.deepEqual(Object.keys(room.places), ['debug']);
  room = S.roomOp(room, { op: 'reset-ui', keys: ['debug'] });
  assert.deepEqual(room.places, {});
  assert.deepEqual(S.roomPayload(room, ['places']), { expect_rev: room.rev, places: {} });
  // reset all
  room = S.roomOp(room, { op: 'place-ui', key: 'menu', place: menu });
  room = S.roomOp(room, { op: 'place-ui', key: 'debug', place: menu });
  room = S.roomOp(room, { op: 'reset-ui', keys: 'all' });
  assert.deepEqual(room.places, {});
  // payload carries places when present, omits it when absent
  const withP = S.roomOp(baseRoom(), { op: 'place-ui', key: 'menu', place: menu });
  const pl = S.roomPayload(withP, ['name', 'places']);
  assert.deepEqual(pl, { expect_rev: 7, name: 'Room A', places: { menu } });
  assert.deepEqual(S.roomPayload(baseRoom(), ['name', 'places']), {
    expect_rev: 7,
    name: 'Room A',
  });
});

test('obj-batch applies its sub-ops in order and is one op', () => {
  let room = baseRoom();
  room = S.roomOp(room, { op: 'obj-add', obj: obj('o-111111', 1) });
  const batch = {
    op: 'obj-batch',
    ops: [
      { op: 'obj-add', obj: obj('o-222222', 2) },
      { op: 'obj-add', obj: obj('o-333333', 3) },
      // order matters: the added object is moved and set right after it exists, then removed
      { op: 'obj-move', id: 'o-222222', pos: [4, 5, 6], rot: [0, 0.7071, 0, 0.7071] },
      {
        op: 'obj-set',
        id: 'o-222222',
        label: 'Sample 1',
        ext: {
          plant_id: null,
          type: 'sample',
          name: 'Sample 1',
          size: 'm',
          dims: [1, 0.5, 0.25],
          parent: 'o-111111',
        },
      },
      { op: 'obj-set', id: 'o-111111', ext: { plant_id: 'x' } },
      { op: 'obj-remove', id: 'o-333333' },
      { op: 'obj-add', obj: obj('o-444444', 4) },
    ],
  };
  const before = JSON.stringify(room);
  const out = S.roomOp(room, batch);
  assert.ok(out);
  assert.equal(JSON.stringify(room), before, 'input room untouched');
  assert.deepEqual(
    out.objects.map((o) => o.id),
    ['o-111111', 'o-222222', 'o-444444'],
  );
  assert.deepEqual(out.objects[0].ext, { plant_id: 'x' });
  assert.deepEqual(out.objects[1].pos, [4, 5, 6]);
  assert.deepEqual(out.objects[1].rot, [0, 0.7071, 0, 0.7071]);
  assert.equal(out.objects[1].label, 'Sample 1');
  assert.deepEqual(out.objects[1].ext.dims, [1, 0.5, 0.25]);
  assert.equal(out.objects[1].ext.plant_id, null);
  // same id twice inside one batch: the second add is refused, so the whole batch is refused
  assert.equal(
    S.roomOp(room, {
      op: 'obj-batch',
      ops: [
        { op: 'obj-add', obj: obj('o-555555', 5) },
        { op: 'obj-add', obj: obj('o-555555', 6) },
      ],
    }),
    null,
  );
});

test('obj-batch refuses everything when one sub-op fails or the 48 cap is crossed mid batch', () => {
  let room = baseRoom();
  room = S.roomOp(room, { op: 'obj-add', obj: obj('o-111111', 1) });
  const frozen = JSON.stringify(room);
  const ok = { op: 'obj-add', obj: obj('o-222222', 2) };
  for (const bad of [
    { op: 'obj-move', id: 'o-999999', pos: [0, 0, 0], rot: [0, 0, 0, 1] },
    { op: 'obj-set', id: 'o-999999', label: 'x' },
    { op: 'obj-remove', id: 'o-999999' },
    { op: 'obj-add', obj: obj('o-111111', 3) },
  ]) {
    assert.equal(S.roomOp(room, { op: 'obj-batch', ops: [ok, bad] }), null, bad.op);
    assert.equal(S.roomOp(room, { op: 'obj-batch', ops: [bad, ok] }), null, bad.op);
  }
  assert.equal(JSON.stringify(room), frozen);
  // null / malformed sub-ops
  assert.equal(S.roomOp(room, { op: 'obj-batch', ops: [ok, null] }), null);
  assert.equal(S.roomOp(room, { op: 'obj-batch', ops: [ok, 'obj-add'] }), null);
  assert.equal(S.roomOp(room, { op: 'obj-batch', ops: [ok, []] }), null);
  assert.equal(S.roomOp(room, { op: 'obj-batch', ops: [ok, {}] }), null);
  // 47 objects + 1 more ok = 48; a batch of 2 crosses the cap at the second add
  let almost = baseRoom();
  for (let i = 0; i < 47; i++) {
    const id = 'o-' + (0x100000 + i).toString(16).padStart(6, '0');
    almost = S.roomOp(almost, { op: 'obj-add', obj: obj(id, i + 1) });
    assert.ok(almost);
  }
  const one = { op: 'obj-add', obj: obj('o-ffffff', 99) };
  assert.equal(
    S.roomOp(almost, { op: 'obj-batch', ops: [one, { op: 'obj-add', obj: obj('o-fffffe', 98) }] }),
    null,
  );
  assert.equal(almost.objects.length, 47);
  const full = S.roomOp(almost, { op: 'obj-batch', ops: [one] });
  assert.equal(full.objects.length, 48);
});

test('obj-batch refuses unknown / nested sub-ops, empty and > 64 sub-ops', () => {
  const room = baseRoom();
  for (const op of [
    { op: 'obj-clear' },
    { op: 'obj-ref', id: 'o-111111', ref: true },
    { op: 'calib', calib: null },
    { op: 'obj-batch', ops: [] },
    { op: 'nope' },
  ]) {
    assert.equal(S.roomOp(room, { op: 'obj-batch', ops: [op] }), null, op.op);
  }
  assert.equal(S.roomOp(room, { op: 'obj-batch', ops: [] }), null);
  assert.equal(S.roomOp(room, { op: 'obj-batch', ops: 'x' }), null);
  assert.equal(S.roomOp(room, { op: 'obj-batch' }), null);
  const many = (n) =>
    Array.from({ length: n }, (_, i) => ({
      op: 'obj-add',
      obj: obj('o-' + (0x200000 + i).toString(16).padStart(6, '0'), i + 1),
    }));
  assert.equal(S.roomOp(room, { op: 'obj-batch', ops: many(65) }), null);
  // 64 sub-ops accepted: 63 moves of one object then a set
  const ops64 = Array.from({ length: 63 }, (_, i) => ({
    op: 'obj-move',
    id: 'o-111111',
    pos: [i, 0, 0],
    rot: [0, 0, 0, 1],
  }));
  ops64.push({ op: 'obj-set', id: 'o-111111', label: 'x' });
  assert.equal(ops64.length, 64);
  const roomWith = S.roomOp(room, { op: 'obj-add', obj: obj('o-111111', 1) });
  const ok64 = S.roomOp(roomWith, { op: 'obj-batch', ops: ops64 });
  assert.ok(ok64);
  assert.equal(ok64.objects.length, 1);
  assert.deepEqual(ok64.objects[0].pos, [62, 0, 0]);
  assert.equal(ok64.objects[0].label, 'x');
});

test('replayRoom of a batch over a changed server room', () => {
  const server = baseRoom();
  server.objects = [obj('o-111111', 1), obj('o-222222', 2)];
  // the whole batch applies when every sub-op still holds
  const same = S.replayRoom(server, [
    {
      op: 'obj-batch',
      ops: [
        {
          op: 'obj-set',
          id: 'o-111111',
          ext: {
            plant_id: null,
            type: 'sample',
            name: 'Sample 1',
            size: 'm',
            dims: [1, 1, 1],
            parent: 'o-222222',
          },
        },
        { op: 'obj-remove', id: 'o-222222' },
      ],
    },
  ]);
  assert.deepEqual(
    same.objects.map((o) => o.id),
    ['o-111111'],
  );
  assert.equal(same.objects[0].ext.name, 'Sample 1');
  // the server room lost o-111111: the batch that moves it is dropped as one op, the later op still applies
  const changed = baseRoom();
  changed.objects = [obj('o-222222', 2)];
  const replayed = S.replayRoom(changed, [
    {
      op: 'obj-batch',
      ops: [
        { op: 'obj-move', id: 'o-111111', pos: [1, 1, 1], rot: [0, 0, 0, 1] },
        { op: 'obj-remove', id: 'o-222222' },
      ],
    },
    { op: 'name', name: 'Room C' },
  ]);
  assert.deepEqual(
    replayed.objects.map((o) => o.id),
    ['o-222222'],
    'the failed batch changed nothing',
  );
  assert.equal(replayed.name, 'Room C');
  // server room has 47 objects and the batch adds 2: the whole batch is dropped (nothing half-applied)
  const nearly = baseRoom();
  nearly.objects = Array.from({ length: 47 }, (_, i) =>
    obj('o-' + (0x100000 + i).toString(16).padStart(6, '0'), i + 1),
  );
  const over = S.replayRoom(nearly, [
    {
      op: 'obj-batch',
      ops: [
        { op: 'obj-add', obj: obj('o-ffffff', 99) },
        { op: 'obj-add', obj: obj('o-fffffe', 98) },
      ],
    },
  ]);
  assert.equal(over.objects.length, 47);
});

test('newObjectId / newAnchorId: prefix plus six hex digits from rand', () => {
  assert.equal(
    S.newObjectId(() => 0),
    'o-000000',
  );
  assert.equal(
    S.newObjectId(() => 0.5),
    'o-800000',
  );
  assert.equal(
    S.newObjectId(() => 1 - 1e-9),
    'o-ffffff',
  );
  assert.match(
    S.newObjectId(() => 0.123456),
    /^o-[0-9a-f]{6}$/,
  );
  assert.equal(
    S.newAnchorId(() => 0),
    'a-000000',
  );
  assert.equal(
    S.newAnchorId(() => 0.5),
    'a-800000',
  );
  assert.equal(
    S.newAnchorId(() => 1 - 1e-9),
    'a-ffffff',
  );
  assert.match(
    S.newAnchorId(() => 0.123456),
    /^a-[0-9a-f]{6}$/,
  );
  assert.equal(S.newObjectId(), 'o-800000');
  assert.equal(S.newAnchorId(), 'a-800000');
});
