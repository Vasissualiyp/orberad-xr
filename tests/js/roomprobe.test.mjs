// session init, AR probe helpers, probe block, room API and Room block default selection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { roomApi } from '../../src/orberad_xr/static/rooms/net.js';
import { defaultRoom } from '../../src/orberad_xr/static/rooms/pick.js';

const probe = Object.assign(
  {},
  await import('../../src/orberad_xr/static/rooms/probe.js'),
  await import('../../src/orberad_xr/static/rooms/probesession.js'),
);

const API_KEYS = [
  'createAnchor',
  'trackedAnchors',
  'requestPersistentHandle',
  'persistentAnchors',
  'restorePersistentAnchor',
  'deletePersistentAnchor',
  'requestHitTestSource',
  'detectedPlanes',
  'detectedMeshes',
  'depthUsage',
  'boundsGeometry',
  'resetEvent',
];

test('sessionInit: no room is the same object, room adds only anchors, probe adds the full list + depthSensing', () => {
  const base = {
    requiredFeatures: ['local-floor'],
    optionalFeatures: ['bounded-floor', 'hand-tracking'],
  };
  const snap = JSON.stringify(base);
  assert.strictEqual(probe.sessionInit(base, { room: null, probe: false }), base);
  assert.strictEqual(probe.sessionInit(base, { room: false, probe: false }), base);
  assert.equal(JSON.stringify(base), snap);

  const withRoom = probe.sessionInit(base, { room: true, probe: false });
  assert.notStrictEqual(withRoom, base);
  assert.deepEqual(withRoom.requiredFeatures, ['local-floor']);
  assert.deepEqual(withRoom.optionalFeatures, ['bounded-floor', 'hand-tracking', 'anchors']);
  assert.equal('depthSensing' in withRoom, false);
  assert.deepEqual(base.optionalFeatures, ['bounded-floor', 'hand-tracking']);

  const again = probe.sessionInit({ optionalFeatures: ['anchors'] }, { room: true });
  assert.deepEqual(again.optionalFeatures, ['anchors']);
  const bare = probe.sessionInit({ requiredFeatures: ['local-floor'] }, { room: true });
  assert.deepEqual(bare.optionalFeatures, ['anchors']);

  const p = probe.sessionInit(base, { room: false, probe: true });
  assert.deepEqual(p.requiredFeatures, ['local-floor']);
  assert.deepEqual(p.optionalFeatures, probe.ROOM_FEATURES);
  assert.deepEqual(probe.ROOM_FEATURES, [
    'anchors',
    'hit-test',
    'plane-detection',
    'mesh-detection',
    'depth-sensing',
    'bounded-floor',
    'unbounded',
    'hand-tracking',
  ]);
  assert.deepEqual(p.depthSensing, {
    usagePreference: ['cpu-optimized', 'gpu-optimized'],
    dataFormatPreference: ['luminance-alpha', 'float32'],
  });
  assert.deepEqual(base.optionalFeatures, ['bounded-floor', 'hand-tracking']);

  const extra = probe.sessionInit({ optionalFeatures: ['foo'] }, { probe: true });
  assert.deepEqual(extra.optionalFeatures, [...probe.ROOM_FEATURES, 'foo']);
  const b2 = { depthSensing: { usagePreference: ['gpu-optimized'] } };
  const p2 = probe.sessionInit(b2, { probe: true });
  assert.deepEqual(p2.depthSensing.usagePreference, ['cpu-optimized', 'gpu-optimized']);
  assert.deepEqual(b2.depthSensing.usagePreference, ['gpu-optimized']);
});

test('apiPresence: detects members on session/frame and prototypes, none on old Chromium stubs', () => {
  const none = probe.apiPresence({}, {});
  assert.deepEqual(Object.keys(none).sort(), [...API_KEYS].sort());
  for (const k of API_KEYS) assert.equal(none[k], false, k);

  const old = probe.apiPresence(
    { requestHitTestSource() {}, depthUsage: 'cpu-optimized' },
    {
      createAnchor() {},
      trackedAnchors: new Set(),
      detectedPlanes: new Set(),
      detectedMeshes: new Set(),
    },
  );
  assert.equal(old.createAnchor, true);
  assert.equal(old.trackedAnchors, true);
  assert.equal(old.requestHitTestSource, true);
  assert.equal(old.depthUsage, true);
  assert.equal(old.detectedPlanes, true);
  assert.equal(old.detectedMeshes, true);
  for (const k of [
    'requestPersistentHandle',
    'persistentAnchors',
    'restorePersistentAnchor',
    'deletePersistentAnchor',
    'boundsGeometry',
    'resetEvent',
  ]) {
    assert.equal(old[k], false, k);
  }

  const cur = probe.apiPresence(
    {
      persistentAnchors: [],
      restorePersistentAnchor() {},
      deletePersistentAnchor() {},
      requestHitTestSource() {},
      depthUsage: 'cpu-optimized',
    },
    { createAnchor() {}, trackedAnchors: new Set() },
  );
  assert.equal(cur.persistentAnchors, true);
  assert.equal(cur.restorePersistentAnchor, true);
  assert.equal(cur.deletePersistentAnchor, true);
  assert.equal(cur.requestPersistentHandle, false);

  const saved = {};
  for (const n of ['XRAnchor', 'XRBoundedReferenceSpace', 'XRReferenceSpace'])
    saved[n] = globalThis[n];
  try {
    globalThis.XRAnchor = class XRAnchor {};
    globalThis.XRAnchor.prototype.requestPersistentHandle = function () {};
    globalThis.XRBoundedReferenceSpace = class XRBoundedReferenceSpace {};
    globalThis.XRBoundedReferenceSpace.prototype.boundsGeometry = [];
    globalThis.XRReferenceSpace = class XRReferenceSpace {};
    globalThis.XRReferenceSpace.prototype.onreset = null;
    const api = probe.apiPresence({}, {});
    assert.equal(api.requestPersistentHandle, true);
    assert.equal(api.boundsGeometry, true);
    assert.equal(api.resetEvent, true);
  } finally {
    for (const n of Object.keys(saved)) {
      if (saved[n] === undefined) delete globalThis[n];
      else globalThis[n] = saved[n];
    }
  }
});

test('tryCalls: missing methods are absent, rejections record their message, timeouts record timeout', async () => {
  const absent = await probe.tryCalls({}, {}, null, { now: () => 0, timeoutMs: 20 });
  const byCall = Object.fromEntries(absent.map((x) => [x.call, x]));
  for (const c of [
    "requestReferenceSpace('bounded-floor')",
    "requestReferenceSpace('unbounded')",
    'frame.createAnchor',
    'session.persistentAnchors',
    'session.requestHitTestSource',
    'frame.detectedPlanes',
    'frame.detectedMeshes',
    'session.depthUsage',
  ]) {
    assert.ok(byCall[c], c);
    assert.equal(byCall[c].ok, false, c);
    assert.equal(byCall[c].err, 'absent', c);
  }
  assert.equal(absent.length, 8);

  let tick = 1000;
  const failing = await probe.tryCalls(
    {
      requestReferenceSpace: (kind) =>
        kind === 'bounded-floor'
          ? Promise.reject(new Error('no bounded'))
          : Promise.resolve({ kind }),
      persistentAnchors: new Set(),
      requestHitTestSource: () => Promise.reject(new Error('no hit test')),
      depthUsage: 'cpu-optimized',
    },
    {
      createAnchor: () => Promise.reject(new Error('anchor nope')),
      detectedPlanes: new Set(),
      detectedMeshes: new Set(),
    },
    'ref',
    { now: () => tick, timeoutMs: 50 },
  );
  const fBy = Object.fromEntries(failing.map((x) => [x.call, x]));
  assert.equal(fBy["requestReferenceSpace('bounded-floor')"].err, 'no bounded');
  assert.equal(fBy["requestReferenceSpace('unbounded')"].ok, true);
  assert.equal(fBy['frame.createAnchor'].err, 'anchor nope');
  assert.equal(fBy['session.requestHitTestSource'].err, 'no hit test');
  assert.equal(fBy['session.persistentAnchors'].ok, true);
  assert.equal(fBy['frame.detectedPlanes'].ok, true);
  assert.equal(fBy['session.depthUsage'].ok, true);

  const timeout = await probe.tryCalls(
    { requestReferenceSpace: () => new Promise(() => {}) },
    {},
    'ref',
    { now: () => tick, timeoutMs: 10 },
  );
  const tBy = Object.fromEntries(timeout.map((x) => [x.call, x]));
  assert.equal(tBy["requestReferenceSpace('bounded-floor')"].err, 'timeout');
  assert.equal(tBy["requestReferenceSpace('bounded-floor')"].ok, false);
});

test('tryCalls: created anchors, persistent handles and hit-test sources are cleaned up', async () => {
  const hitOpts = [],
    deletedHandles = [],
    cancelled = [];
  let anchorDeleted = false;
  const session = {
    requestReferenceSpace: async (kind) => ({ kind }),
    persistentAnchors: new Set(['x']),
    deletePersistentAnchor: async (h) => {
      deletedHandles.push(h);
    },
    requestHitTestSource: async (opts) => {
      hitOpts.push(opts);
      return {
        cancel() {
          cancelled.push(true);
        },
      };
    },
    depthUsage: 'cpu-optimized',
  };
  const anchor = {
    requestPersistentHandle: async () => 'handle-123',
    delete() {
      anchorDeleted = true;
    },
  };
  const frame = {
    createAnchor: async (pose, space) => {
      assert.equal(space, 'ref');
      return anchor;
    },
    trackedAnchors: new Set(),
    detectedPlanes: new Set([1, 2, 3]),
    detectedMeshes: new Set([1]),
  };
  const tried = await probe.tryCalls(session, frame, 'ref', { now: () => 500, timeoutMs: 50 });
  const by = Object.fromEntries(tried.map((x) => [x.call, x]));
  assert.equal(by['frame.createAnchor'].ok, true);
  assert.equal(by['anchor.requestPersistentHandle'].ok, true);
  assert.equal(by['session.deletePersistentAnchor'].ok, true);
  assert.equal(by['session.requestHitTestSource'].ok, true);
  assert.equal(by['frame.detectedPlanes'].ok, true);
  assert.equal(by['frame.detectedMeshes'].ok, true);
  assert.equal(by['session.depthUsage'].ok, true);
  assert.equal(anchorDeleted, true);
  assert.deepEqual(deletedHandles, ['handle-123']);
  assert.equal(cancelled.length, 1);
  assert.equal(hitOpts[0].space.kind, 'viewer');
});

test('stageInfo: bounds summary and pose, null when absent or invalid', () => {
  const bounds = {
    boundsGeometry: [
      { x: 0, z: 0 },
      { x: 2, z: 0 },
      { x: 2, z: 3 },
      { x: 0, z: 3 },
    ],
  };
  const pose = { pos: [1, 0, -2], rot: [0, 0.2, 0, 0.9797959] };
  const info = probe.stageInfo(bounds, pose);
  assert.equal(info.n, 4);
  assert.equal(info.area, 6);
  assert.equal(info.perim, 10);
  assert.deepEqual(info.pose.pos, [1, 0, -2]);
  assert.equal(info.pose.rot.length, 4);
  assert.ok(Math.abs(Math.hypot(...info.pose.rot) - 1) < 1e-4);
  assert.equal(probe.stageInfo(null, pose), null);
  assert.equal(probe.stageInfo({ boundsGeometry: [] }, pose), null);
  assert.equal(probe.stageInfo(bounds, null), null);

  const info2 = probe.stageInfo(
    {
      boundsGeometry: [
        { x: 0, z: 0 },
        { x: 0, z: 2 },
        { x: 3, z: 2 },
        { x: 3, z: 0 },
      ],
    },
    { transform: { position: { x: 0.5, y: 0, z: 0.25 }, orientation: { x: 0, y: 0, z: 0, w: 1 } } },
  );
  assert.equal(info2.n, 4);
  assert.equal(info2.area, 6);
  assert.equal(info2.perim, 10);
  assert.deepEqual(info2.pose, { pos: [0.5, 0, 0.25], rot: [0, 0, 0, 1] });
});

test('roomsBlock: assembles all fields, drops unknown keys and caps lists/strings/numbers', () => {
  const empty = probe.roomsBlock({});
  const topKeys = [
    'api',
    'drift',
    'emulated',
    'granted',
    'requested',
    'resets',
    'restart',
    'room',
    'stage',
    'tip',
    'tried',
  ];
  assert.deepEqual(Object.keys(empty).sort(), [...topKeys].sort());
  assert.deepEqual(Object.keys(empty.api).sort(), [...API_KEYS].sort());
  for (const k of API_KEYS) assert.equal(empty.api[k], false);
  assert.deepEqual(empty.requested, []);
  assert.deepEqual(empty.granted, []);
  assert.deepEqual(empty.tried, []);
  assert.equal(empty.stage, null);
  assert.equal(empty.resets, 0);
  assert.equal(empty.emulated, false);
  assert.deepEqual(empty.tip, { grip: false, fingertip: false });
  assert.equal(empty.room, null);
  assert.deepEqual(empty.drift, []);
  assert.equal(empty.restart, null);

  const long = 'x'.repeat(120);
  const big = probe.roomsBlock({
    requested: Array.from({ length: 30 }, (_, i) => 'feature-' + i + '-' + long),
    granted: Array.from({ length: 20 }, (_, i) => 'g' + i).concat([5, null]),
    api: { createAnchor: true, persistentAnchors: 1, unknown: true },
    tried: Array.from({ length: 30 }, (_, i) => ({
      call: 'c' + i + '-' + long,
      ok: i % 2 === 0,
      ms: 999999,
      err: 'e'.repeat(200),
      extra: 1,
    })),
    stage: { n: 4, area: 12, perim: 14, pose: { pos: [0, 0, 0], rot: [0, 0, 0, 1] }, extra: 1 },
    resets: 5000,
    emulated: 1,
    tip: { grip: true, fingertip: 1, extra: 1 },
    room: {
      strategy: 'calib',
      residual_cm: 1.5,
      floor_dy_cm: -0.4,
      stage_dcm: 3,
      anchor_dcm: null,
      name: 'Room A',
      extra: 1,
    },
    drift: Array.from({ length: 60 }, (_, i) => ({
      n: i + 1,
      kind: 'cube',
      cm: 0.5,
      deg: 0.2,
      via: 'calib',
      extra: 1,
    })),
    restart: 'page',
    unknown: 'drop me',
  });
  assert.deepEqual(Object.keys(big).sort(), [...topKeys].sort());
  assert.equal(big.requested.length, 16);
  assert.ok(big.requested.every((s) => s.length <= 40));
  assert.equal(big.granted.length, 16);
  assert.deepEqual(Object.keys(big.api).sort(), [...API_KEYS].sort());
  assert.equal(big.api.createAnchor, true);
  assert.equal(big.api.persistentAnchors, false);
  assert.equal('unknown' in big.api, false);
  assert.equal(big.tried.length, 24);
  assert.deepEqual(Object.keys(big.tried[0]).sort(), ['call', 'err', 'ms', 'ok'].sort());
  assert.ok(big.tried[0].call.length <= 40);
  assert.equal(big.tried[0].ms, 60000);
  assert.equal(big.tried[0].err.length, 120);
  assert.equal(big.stage.n, 4);
  assert.deepEqual(Object.keys(big.stage).sort(), ['area', 'n', 'perim', 'pose'].sort());
  assert.deepEqual(Object.keys(big.stage.pose).sort(), ['pos', 'rot'].sort());
  assert.equal('extra' in big.stage, false);
  assert.equal(big.resets, 1000);
  assert.equal(big.emulated, false);
  assert.deepEqual(big.tip, { grip: true, fingertip: false });
  assert.deepEqual(big.room, {
    strategy: 'calib',
    residual_cm: 1.5,
    floor_dy_cm: -0.4,
    stage_dcm: 3,
    anchor_dcm: null,
  });
  assert.equal(big.drift.length, 48);
  assert.deepEqual(Object.keys(big.drift[0]).sort(), ['cm', 'deg', 'kind', 'n', 'via'].sort());
  assert.equal(big.restart, 'page');
  assert.equal('unknown' in big, false);

  const bad = probe.roomsBlock({
    stage: { n: 1, area: 'x', perim: 1, pose: { pos: [0, 0, 0], rot: [0, 0, 0, 1] } },
    room: { strategy: 'nope', residual_cm: 1 },
    drift: [
      { n: 1, kind: 'cube', cm: 1, deg: 1, via: 'nope' },
      { n: 'x', kind: 'cube', cm: 1, deg: 1, via: 'calib' },
    ],
    restart: 'yesterday',
    tried: [{ ok: true }, { call: 'ok', ok: true, ms: -5, err: 0 }],
  });
  assert.equal(bad.stage, null);
  assert.equal(bad.room, null);
  assert.deepEqual(bad.drift, []);
  assert.equal(bad.restart, null);
  assert.deepEqual(bad.tried, [{ call: 'ok', ok: true, ms: 0, err: '' }]);
});

test('roomApi: route names and bodies', async () => {
  const orig = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (path, init) => {
    seen.push({ path, method: init && init.method, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  try {
    await roomApi.select('r-0a1b2c3d');
    await roomApi.select('travel');
    await roomApi.select(null);
    await roomApi.create('Room A');
    await roomApi.save('r-0a1b2c3d', { expect_rev: 7, name: 'Room A' });
    await roomApi.remove('r-0a1b2c3d');
    await roomApi.forgetDone(['u1', 'u2']);
  } finally {
    globalThis.fetch = orig;
  }
  assert.deepEqual(seen, [
    { path: '/api/x/xr/room', method: 'POST', body: { id: 'r-0a1b2c3d' } },
    { path: '/api/x/xr/room', method: 'POST', body: { id: 'travel' } },
    { path: '/api/x/xr/room', method: 'POST', body: { id: null } },
    { path: '/api/x/xr/rooms', method: 'POST', body: { name: 'Room A' } },
    { path: '/api/x/xr/rooms/r-0a1b2c3d', method: 'POST', body: { expect_rev: 7, name: 'Room A' } },
    { path: '/api/x/xr/rooms/r-0a1b2c3d/delete', method: 'POST', body: {} },
    { path: '/api/x/xr/room-forget', method: 'POST', body: { handles: ['u1', 'u2'] } },
  ]);
});

test('defaultRoom: device active, travel, newest last_used, no rooms', () => {
  const rooms = [
    { id: 'r-aaaaaaaa', name: 'A', last_used: '2030-01-01T10:00:00Z' },
    { id: 'r-bbbbbbbb', name: 'B', last_used: '2030-01-02T10:00:00Z' },
  ];
  assert.equal(defaultRoom({ rooms, room: null, travel: false }, 'd1'), 'r-bbbbbbbb');
  assert.equal(
    defaultRoom({ rooms, room: { id: 'r-aaaaaaaa' }, travel: false }, 'd1'),
    'r-aaaaaaaa',
  );
  assert.equal(defaultRoom({ rooms, room: null, travel: true }, 'd1'), 'travel');
  assert.equal(defaultRoom({ rooms: [], room: null, travel: false }, 'd1'), null);
  assert.equal(defaultRoom({}, 'd1'), null);
  assert.equal(defaultRoom({ rooms, room_active: { d1: 'travel' } }, 'd1'), 'travel');
  assert.equal(defaultRoom({ rooms, room_active: { d1: null } }, 'd1'), null);
  assert.equal(defaultRoom({ rooms, room_active: { d1: 'r-aaaaaaaa' } }, 'd1'), 'r-aaaaaaaa');
  assert.equal(defaultRoom({ rooms, room_active: { d1: 'r-aaaaaaaa' } }, 'd2'), 'r-bbbbbbbb');
});
