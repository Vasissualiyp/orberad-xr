// room transforms, calibration math, drift, strategy and layout resolution.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../src/orberad_xr/static/rooms/math.js';
import { yawQuat, yawOf, worldToLocal, localToWorld } from '../../src/orberad_xr/static/math/geom.js';
import { staggered } from './gen/rooms.mjs';

const approx = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} !~ ${b} (tol ${tol})`);
const approxVec = (a, b, tol = 1e-6) => {
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) approx(a[i], b[i], tol);
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const T = (yaw, t) => ({ q: yawQuat(yaw), t });
const pose = (pos, rot = [0, 0, 0, 1]) => ({ pos, rot });

test('apply / invert / compose / applyRot / fromPose / toPose round trips', () => {
  const t = T(0.83, [1.2, -0.4, 2.5]);
  const p = [0.3, 1.7, -2.1];
  const back = R.apply(R.invert(t), R.apply(t, p));
  approxVec(back, p, 1e-9);
  approxVec(R.apply(R.compose(t, R.invert(t)), p), p, 1e-9);

  // apply : qrot with the yawQuat convention
  const q = R.fromPose([1, 2, 3], yawQuat(0.5));
  const pp = R.toPose(q);
  approxVec(pp.pos, [1, 2, 3], 1e-12);
  approxVec(pp.rot, yawQuat(0.5), 1e-12);
  // apply rotates a point by yaw only
  const r = R.apply(T(Math.PI / 2, [0, 0, 0]), [1, 2, 3]);
  approxVec(r, [3, 2, -1], 1e-9);

  // applyRot composes T.q * q
  const rot = R.applyRot(t, yawQuat(0.2));
  approx(1, Math.hypot(rot[0], rot[1], rot[2], rot[3]), 1e-9);
  const v = [0.4, 0.5, -0.6];
  // compare qrot(applyRot, v) with R * qrot(q, v)
  const left = R.apply({ q: rot, t: [0, 0, 0] }, v);
  const right = R.apply({ q: t.q, t: [0, 0, 0] }, R.apply({ q: yawQuat(0.2), t: [0, 0, 0] }, v));
  approxVec(left, right, 1e-9);
});

test('frameFromPoints: point 1 at origin, point 2 on +x, throws too close', () => {
  const p1 = [0.5, 0.9, -0.4];
  const p2 = [2.6, 1.2, 0.9];
  const t = R.frameFromPoints(p1, p2);
  const rp = R.roomPoints(t, [p1, p2]);
  approxVec([rp[0][0], rp[0][2]], [0, 0], 1e-9);
  approx(rp[0][1], p1[1], 1e-9);
  approx(rp[1][2], 0, 1e-9);
  assert.ok(rp[1][0] > 0);
  approx(rp[1][0], Math.hypot(p2[0] - p1[0], p2[2] - p1[2]), 1e-9);
  assert.throws(() => R.frameFromPoints([0, 0, 0], [0.2, 0, 0]), /too close/);
});

test('roomPoints returns room coordinates by inverse(T)', () => {
  const t = T(0.4, [1, 0, -2]);
  const sp = [
    [1.3, 1.1, -1.1],
    [2.1, 0.2, -0.4],
  ];
  const rp = R.roomPoints(t, sp);
  approxVec(R.apply(t, rp[0]), sp[0], 1e-9);
  approxVec(R.apply(t, rp[1]), sp[1], 1e-9);
});

test('checkPoints: too few, too close, collinear, ok', () => {
  assert.equal(R.checkPoints([]), 'too-few');
  assert.equal(R.checkPoints([[0, 0, 0]]), 'too-few');
  assert.equal(
    R.checkPoints([
      [0, 0, 0],
      [0.49, 0, 0],
    ]),
    'too-close',
  );
  assert.equal(
    R.checkPoints([
      [0, 0, 0],
      [1, 0, 0],
    ]),
    null,
  );
  assert.equal(
    R.checkPoints([
      [0, 0, 0],
      [1, 0, 0],
      [0.5, 0, 0.1],
    ]),
    'collinear',
  );
  assert.equal(
    R.checkPoints([
      [0, 0, 0],
      [1, 0, 0],
      [0.5, 0, 0.31],
    ]),
    null,
  );
  // 3rd point above the line (y) is off line too
  assert.equal(
    R.checkPoints([
      [0, 0, 0],
      [1, 0, 0],
      [0.5, 0.5, 0],
    ]),
    null,
  );
});

function solveCase(n, noise = 0) {
  const truthYaw = 1.13;
  const truthT = [0.6, -0.12, -0.8];
  const roomPts = staggered()
    .slice(0, n)
    .map((p) => p.pos);
  const sessPts = roomPts.map((p, i) => {
    const q = R.apply({ q: yawQuat(truthYaw), t: truthT }, p);
    // deterministic pseudo-noise around 0
    const r = i === 0 ? 0.3 : i === 1 ? -0.7 : i === 2 ? 0.5 : -0.15;
    return [q[0] + noise * r, q[1] + noise * (i % 2 ? -0.4 : 0.2), q[2] + noise * r];
  });
  return { roomPts, sessPts, truthYaw, truthT };
}

test('solveYawT recovers random yaw/translation exactly from 2, 3 and 4 points', () => {
  for (const n of [2, 3, 4]) {
    const { roomPts, sessPts } = solveCase(n, 0);
    const res = R.solveYawT(roomPts, sessPts);
    approx(yawOf(res.T.q), 1.13, 1e-8);
    approxVec(res.T.t, [0.6, -0.12, -0.8], 1e-8);
    approx(res.residualCm, 0, 1e-6);
    approx(res.floorDyCm, -12, 1e-6);
  }
});

test('solveYawT with 1 cm noise has residual about the noise and 2 points stay exact in xz', () => {
  const { roomPts, sessPts } = solveCase(4, 0.01);
  const res = R.solveYawT(roomPts, sessPts);
  // 1 cm noise per point -> RMS residual is under a centimetre and above zero
  assert.ok(res.residualCm > 0.1 && res.residualCm < 1.5, `residual ${res.residualCm}`);
  assert.ok(res.maxCm >= res.residualCm - 1e-9);
  assert.equal(R.quality(res.residualCm), 'good');

  const two = solveCase(2, 0.01);
  const r2 = R.solveYawT(two.roomPts, two.sessPts);
  assert.ok(r2.residualCm > 0 && r2.residualCm < 1.5);
  const twoExact = solveCase(2, 0);
  const r2e = R.solveYawT(twoExact.roomPts, twoExact.sessPts);
  for (let i = 0; i < 2; i++) {
    const p = R.apply(r2e.T, twoExact.roomPts[i]);
    approx(p[0], twoExact.sessPts[i][0], 1e-9);
    approx(p[2], twoExact.sessPts[i][2], 1e-9);
  }
});

test('quality thresholds', () => {
  // good <= 8, ok <= 20, poor above
  assert.equal(R.quality(2.5), 'good');
  assert.equal(R.quality(8), 'good');
  assert.equal(R.quality(8.1), 'ok');
  assert.equal(R.quality(13), 'ok');
  assert.equal(R.quality(20), 'ok');
  assert.equal(R.quality(20.1), 'poor');
  assert.equal(R.quality(NaN), 'poor');
});

test('averageTransforms drops an outlier and averages yaw by vector', () => {
  assert.equal(R.averageTransforms([]), null);
  assert.equal(R.averageTransforms(null), null);
  const good1 = T(0.1, [0, 0, 0]);
  const good2 = T(0.2, [0.01, 0, 0]);
  const good3 = T(0.15, [0.02, 0, 0]);
  const bad = T(1.0, [0.5, 0, 0]);
  const avg = R.averageTransforms([good1, bad, good2, good3]);
  assert.ok(avg);
  assert.ok(Math.abs(avg.t[0]) < 0.03);
  approx(avg.t[1], 0, 1e-9);
  approx(avg.t[2], 0, 1e-9);
  approx(yawOf(avg.q), 0.15, 1e-6);
  // median of all with only 2 good -> mean of the two
  const two = R.averageTransforms([T(0, [0, 0, 0]), T(0, [0.02, 0, 0])]);
  approx(two.t[0], 0.01, 1e-9);
});

test('stageTransform and stageFingerprint round trip', () => {
  const stagePose = { pos: [0.4, 0, -0.9], rot: yawQuat(0.38) };
  const fpStage = { pos: [0.1, 0.02, -0.3], rot: yawQuat(-0.2) };
  const t = R.stageTransform(stagePose, fpStage);
  // T(fpStage) = stagePose
  approxVec(R.apply(t, fpStage.pos), stagePose.pos, 1e-9);
  approx(yawOf(R.applyRot(t, fpStage.rot)), yawOf(stagePose.rot), 1e-9);
  const fp = R.stageFingerprint(t, stagePose);
  approxVec(fp.pos, fpStage.pos, 1e-9);
  approx(yawOf(fp.rot), yawOf(fpStage.rot), 1e-9);
  const t2 = R.stageTransform(stagePose, fp);
  approxVec(t2.t, t.t, 1e-9);
  approx(yawOf(t2.q), yawOf(t.q), 1e-9);
});

test('boundsSummary of a 2 x 3 rectangle', () => {
  const b = R.boundsSummary([
    { x: 0, z: 0 },
    { x: 2, z: 0 },
    { x: 2, z: 3 },
    { x: 0, z: 3 },
  ]);
  assert.equal(b.area, 6);
  assert.equal(b.perim, 10);
  assert.equal(b.n, 4);
  assert.deepEqual(
    R.boundsSummary([
      { x: 0, z: 0 },
      { x: 1, z: 0 },
    ]),
    { area: 0, perim: 2, n: 2 },
  );
});

test('matchBounds tolerance and suggestRoom ordering', () => {
  const a = { area: 12, perim: 14, n: 4 };
  assert.equal(R.matchBounds(a, { area: 12, perim: 14 }), true);
  assert.equal(R.matchBounds(a, { area: 13, perim: 15 }), true); // within 10 percent
  assert.equal(R.matchBounds(a, { area: 13.5, perim: 14 }), false); // area off > 10 percent
  assert.equal(R.matchBounds(a, { area: 12, perim: 15.8 }), false); // perim off > 10 percent
  assert.equal(R.matchBounds(a, null), false);
  assert.equal(R.matchBounds(null, null), false);
  const rooms = [
    { id: 'r-bad', fingerprint: { bounds: { area: 20, perim: 30 } } },
    { id: 'r-far', fingerprint: { bounds: { area: 12.8, perim: 15.2 } } },
    { id: 'r-close', fingerprint: { bounds: { area: 12, perim: 14 } } },
  ];
  const out = R.suggestRoom(rooms, a);
  assert.deepEqual(
    out.map((x) => x.id),
    ['r-close', 'r-far'],
  );
  assert.ok(out[0].score > out[1].score);
});

test('plan order table', () => {
  const room = {
    anchors: [{ id: 'a-123456' }],
    calib: {
      points: [
        { pos: [0, 0, 0], label: 'A' },
        { pos: [1, 0, 0], label: 'B' },
      ],
    },
    fingerprint: { stage: { pos: [0, 0, 0], rot: [0, 0, 0, 1] } },
  };
  assert.deepEqual(
    R.plan({ anchors: true, persist: true, stage: true }, room, { handles: 2, stagePose: true }),
    ['anchor', 'stage', 'calib'],
  );
  assert.deepEqual(
    R.plan({ anchors: true, persist: false, stage: true }, room, { handles: 2, stagePose: true }),
    ['stage', 'calib'],
  );
  assert.deepEqual(
    R.plan({ anchors: true, persist: true, stage: false }, room, { handles: 0, stagePose: true }),
    ['calib'],
  );
  assert.deepEqual(
    R.plan(
      { anchors: true, persist: false, stage: true },
      { calib: null, anchors: [] },
      { handles: 0, stagePose: true },
    ),
    ['create'],
  );
  assert.deepEqual(R.plan({}, { calib: room.calib }, {}), ['calib']);
  assert.deepEqual(R.plan({}, {}, {}), ['create']);
  assert.deepEqual(R.plan({ stage: true }, { fingerprint: {} }, { stagePose: true }), ['create']);
});

test('drift of a known offset and rotation', () => {
  const saved = pose([0, 0.5, 0], yawQuat(0));
  const moved = pose([0.1, 0.5, 0], yawQuat(Math.PI / 2));
  const d = R.drift(saved, moved);
  approx(d.cm, 10, 1e-4);
  approx(d.deg, 90, 1e-4);
  approxVec(d.d, [0.1, 0, 0], 1e-9);
  const same = R.drift(saved, saved);
  assert.deepEqual(same, { cm: 0, deg: 0, d: [0, 0, 0] });
});

test('toLocal / toRoom round trip under a non-trivial view; resolveLayout', () => {
  const t = T(0.7, [1.1, 0, -0.6]);
  const view = { yaw: -0.45, pos: [0.8, 0, -0.3] };
  const place = { pos: [0.4, 1.2, -0.9], rot: yawQuat(0.3), space: { room: 'r-0a1b2c3d' } };
  const local = R.toLocal(place, t, view);
  assert.equal(local.space, 'local-floor');
  // equals manual worldToLocal(apply(T, pos), view)
  approxVec(local.pos, worldToLocal(R.apply(t, place.pos), view), 1e-9);
  approx(yawOf(local.rot), yawOf(R.applyRot(t, place.rot)) - view.yaw, 1e-9);
  const backPlace = { ...local, space: 'local-floor' };
  const room = R.toRoom(backPlace, t, view, 'r-0a1b2c3d');
  approxVec(room.pos, place.pos, 1e-9);
  approx(yawOf(room.rot), yawOf(place.rot), 1e-9);
  assert.deepEqual(room.space, { room: 'r-0a1b2c3d' });

  const layout = {
    v: 1,
    rev: 3,
    home: { yaw: 0 },
    background: 'auto',
    groups: {
      a: { pos: [0.1, 1, -1], rot: [0, 0, 0, 1], space: { room: 'r-0a1b2c3d' } },
      b: { pos: [0.2, 1, -1], rot: [0, 0, 0, 1], space: { room: 'r-ffffffff' } },
      c: { pos: [0.3, 1, -1], rot: [0, 0, 0, 1], space: 'local-floor' },
    },
    panels: [
      {
        id: 'q-111111',
        place: { pos: [0, 1, -1], rot: [0, 0, 0, 1], space: { room: 'r-0a1b2c3d' } },
      },
      {
        id: 'q-222222',
        place: { pos: [0, 1, -1], rot: [0, 0, 0, 1], space: { room: 'r-ffffffff' } },
      },
    ],
  };
  const copy0 = JSON.stringify(layout);
  // no room spaces at all -> identity
  const plain = { groups: { g: { pos: [0, 1, 0], rot: [0, 0, 0, 1], space: 'local-floor' } } };
  assert.equal(R.resolveLayout(plain, { rid: null, T: null, view }), plain);
  assert.equal(R.resolveLayout(plain, { rid: 'r-0a1b2c3d', T: t, view }), plain);

  const out = R.resolveLayout(layout, { rid: 'r-0a1b2c3d', T: t, view });
  assert.notEqual(out, layout);
  assert.equal(JSON.stringify(layout), copy0, 'input untouched');
  assert.deepEqual(out.groups.a, R.toLocal(layout.groups.a, t, view));
  assert.equal(out.groups.b, undefined);
  assert.deepEqual(out.groups.c, layout.groups.c);
  assert.deepEqual(out.panels[0].place, R.toLocal(layout.panels[0].place, t, view));
  assert.equal(out.panels[1].place, undefined);

  // null rid or null T drops every room place
  const none = R.resolveLayout(layout, { rid: null, T: t, view });
  assert.equal(none.groups.a, undefined);
  assert.equal(none.groups.b, undefined);
  assert.ok(none.groups.c);
  assert.equal(none.panels[0].place, undefined);
  const noT = R.resolveLayout(layout, { rid: 'r-0a1b2c3d', T: null, view });
  assert.equal(noT.groups.a, undefined);
  assert.equal(noT.groups.c.pos[0], 0.3);
});

test('pinPlace follows the room pin flags (effectivePin: old rooms without set are pinned)', () => {
  const t = T(0.4, [0.5, 0, 0]);
  const view = { yaw: 0.2, pos: [0, 0, 0] };
  const place = { pos: [0.2, 1.1, -1.1], rot: yawQuat(0.1), space: 'local-floor' };
  // explicit values (set true) are honoured
  const ctxOn = {
    rid: 'r-0a1b2c3d',
    T: t,
    view,
    pin: { chats: true, groups: false, ui: true, set: true },
  };
  const pinned = R.pinPlace(place, ctxOn, 'chat');
  assert.deepEqual(pinned.space, { room: 'r-0a1b2c3d' });
  assert.notEqual(pinned, place);
  assert.deepEqual(pinned, R.toRoom(place, t, view, 'r-0a1b2c3d'));
  assert.equal(R.pinPlace(place, ctxOn, 'group'), place, 'same object when the flag is off');
  assert.equal(
    R.pinPlace(
      place,
      { ...ctxOn, pin: { chats: true, groups: true, ui: true, set: true } },
      'group',
    ).space.room,
    'r-0a1b2c3d',
  );
  assert.equal(
    R.pinPlace(
      place,
      { ...ctxOn, pin: { chats: false, groups: false, ui: false, set: true } },
      'ui',
    ),
    place,
  );
  assert.equal(
    R.pinPlace(place, { ...ctxOn, pin: { chats: false, groups: false, ui: true, set: true } }, 'ui')
      .space.room,
    'r-0a1b2c3d',
  );
  assert.equal(R.pinPlace(place, { ...ctxOn, T: null }, 'chat'), place);
  assert.equal(R.pinPlace(place, { ...ctxOn, rid: null }, 'chat'), place);
  // a room whose pin never wrote set: true is pinned for everything, whatever the old false flags say
  const oldPin = { chats: false, groups: false };
  assert.equal(R.pinPlace(place, { ...ctxOn, pin: oldPin }, 'chat').space.room, 'r-0a1b2c3d');
  assert.equal(R.pinPlace(place, { ...ctxOn, pin: oldPin }, 'group').space.room, 'r-0a1b2c3d');
  assert.equal(R.pinPlace(place, { ...ctxOn, pin: oldPin }, 'ui').space.room, 'r-0a1b2c3d');
});

test('effectivePin table', () => {
  const all = { chats: true, groups: true, ui: true, set: false };
  assert.deepEqual(R.effectivePin(undefined), all);
  assert.deepEqual(R.effectivePin(null), all);
  assert.deepEqual(R.effectivePin({ chats: false, groups: false }), all);
  assert.deepEqual(R.effectivePin({ chats: false, groups: false, set: true }), {
    chats: false,
    groups: false,
    ui: true,
    set: true,
  });
  assert.deepEqual(R.effectivePin({ chats: true, groups: false, ui: false, set: true }), {
    chats: true,
    groups: false,
    ui: false,
    set: true,
  });
  assert.deepEqual(R.effectivePin({ chats: 'yes', groups: 0, ui: true, set: true }), {
    chats: true,
    groups: false,
    ui: true,
    set: true,
  });
});

test('resolveTip uses the fingertip only for a pure hand; a controller uses the ray origin advanced forward', () => {
  const c = {
    rayPose: { origin: [0.1, 1.2, -0.3], dir: [0, 0, -1] },
    gripPose: { pos: [0.1, 1.2, -0.3], rot: [0, 0, 0, 1] },
    fingertip: { pos: [0.3, 1.1, -0.5], rot: [0, 0, 0, 1] },
  };
  // a controller whose ray origin equals its grip pos uses the ray origin advanced forward by ROOM_TIP_FWD (the far end)
  for (const pure of [undefined, false]) {
    const t = R.resolveTip({ ...c, pure });
    assert.equal(t.source, 'ray');
    assert.ok(Math.abs(t.pos[0] - 0.1) < 1e-9 && Math.abs(t.pos[1] - 1.2) < 1e-9);
    assert.ok(Math.abs(t.pos[2] - (-0.3 - R.ROOM_TIP_FWD)) < 1e-9, JSON.stringify(t.pos));
    const tf = R.resolveTip({ ...c, pure }, { grip: 0, fwd: 0.05 });
    assert.equal(tf.source, 'ray');
    assert.ok(Math.abs(tf.pos[2] - -0.35) < 1e-9);
    const tz = R.resolveTip({ ...c, pure }, { grip: 0, fwd: 0 });
    assert.deepEqual(tz.pos, [0.1, 1.2, -0.3]);
  }
  const hand = R.resolveTip({ ...c, pure: true });
  assert.equal(hand.source, 'hand');
  assert.deepEqual(hand.pos, [0.3, 1.1, -0.5]);
  // a pure hand without a fingertip falls back to the ray
  assert.equal(R.resolveTip({ rayPose: c.rayPose, pure: true }).source, 'ray');
  // tipConfig: missing fields use the default forward offset
  assert.deepEqual(R.tipConfig(undefined), { grip: 0, fwd: R.ROOM_TIP_FWD });
  assert.deepEqual(R.tipConfig({ grip: 1 }), { grip: 1, fwd: R.ROOM_TIP_FWD });
  assert.deepEqual(R.tipConfig({ grip: 0, fwd: 0 }), { grip: 0, fwd: 0 });
  assert.deepEqual(R.controllerTipForward([1, 2, 3], null), [1, 2, 3]);
  assert.equal(R.controllerTipForward(null, [0, 0, -1]), null);
});

test('tipLine exact format (origin, grip and their distance in cm)', () => {
  const c = {
    rayPose: { origin: [0, 0, 0], dir: [0, 0, -1] },
    gripPose: { pos: [0.03, 0.04, 0], rot: [0, 0, 0, 1] },
  };
  assert.equal(
    R.tipLine('left', c, { source: 'grip' }),
    'room tip left src grip origin 0.000,0.000,0.000 grip 0.030,0.040,0.000 dist 5.0 cm',
  );
  assert.equal(
    R.tipLine(
      'right',
      {
        rayPose: { origin: [0.1, 1.2, -0.3], dir: [0, 0, -1] },
        gripPose: { pos: [0.1, 1.1, -0.2], rot: [0, 0, 0, 1] },
      },
      { source: 'ray' },
    ),
    'room tip right src ray origin 0.100,1.200,-0.300 grip 0.100,1.100,-0.200 dist 14.1 cm',
  );
  assert.equal(
    R.tipLine('mouse', { rayPose: { origin: [0, 1, -2], dir: [0, 0, -1] } }, { source: 'ray' }),
    'room tip mouse src ray origin 0.000,1.000,-2.000 grip - dist - cm',
  );
});

test('uiToRoom / uiToLocal round trip and follow the room on a re-align', () => {
  const T0 = T(0.7, [1, 0, -2]);
  const view = { yaw: 0.4, pos: [0.3, 1.2, 0.2] };
  const p = { pos: [0.2, 1.1, -1.3], rot: yawQuat(0.25), space: 'local-floor' };
  const entry = R.uiToRoom(p, 1.2, T0, view);
  assert.deepEqual(Object.keys(entry).sort(), ['pos', 'rot', 'w']);
  assert.equal(entry.w, 1.2);
  assert.ok(!('space' in entry));
  const back = R.uiToLocal(entry, T0, view);
  assert.ok(!('space' in back));
  for (let i = 0; i < 3; i++) approx(back.pos[i], p.pos[i], 1e-6);
  approx(yawOf(back.rot), yawOf(p.rot), 1e-6);
  assert.equal(back.w, 1.2);
  // bad entries are refused
  assert.equal(R.uiToLocal({ pos: [0, 1], rot: [0, 0, 0, 1] }, T0, view), null);
  assert.equal(R.uiToRoom(null, 1, T0, view), null);
  // a re-align 2 cm / 1 deg off moves the same room entry with the room (it stays in room coordinates)
  const T1 = T(0.7 + 0.01, [1.02, 0, -2]);
  const dr = R.drift({ pos: T0.t, rot: T0.q }, { pos: T1.t, rot: T1.q });
  approx(dr.cm, 2, 1e-6);
  approx(dr.deg, (0.01 * 180) / Math.PI, 1e-4);
  const local1 = R.uiToLocal(entry, T0, view);
  const local2 = R.uiToLocal(entry, T1, view);
  const moved = R.uiToRoom(local2, local2.w, T1, view);
  for (let i = 0; i < 3; i++) approx(moved.pos[i], entry.pos[i], 1e-6);
  approx(yawOf(moved.rot), yawOf(entry.rot), 1e-6);
  // the local place follows the room: the room moved by 2 cm / 1 deg, so does the panel's local place
  const dLocal = R.drift(
    { pos: local1.pos, rot: local1.rot },
    { pos: local2.pos, rot: local2.rot },
  );
  assert.ok(dLocal.cm > 0.5 && dLocal.deg > 0.1, JSON.stringify(dLocal));
});

test('snapFloor: within 10 cm or always for grid/pillar', () => {
  assert.deepEqual(R.snapFloor([0.1, 0.08, -0.2], 'cube', 0), [0.1, 0, -0.2]);
  assert.deepEqual(R.snapFloor([0.1, -0.09, -0.2], 'cube', 0), [0.1, 0, -0.2]);
  assert.deepEqual(R.snapFloor([0.1, 0.2, -0.2], 'cube', 0), [0.1, 0.2, -0.2]);
  assert.deepEqual(R.snapFloor([0.1, 0.2, -0.2], 'grid', 0), [0.1, 0, -0.2]);
  assert.deepEqual(R.snapFloor([0.1, 0.7, -0.2], 'pillar', 0), [0.1, 0, -0.2]);
  // with a bottom offset
  assert.deepEqual(R.snapFloor([0, 0.14, 0], 'axes', 0.05), [0, 0.05, 0]);
  assert.deepEqual(R.snapFloor([0, 0.4, 0], 'axes', 0.05), [0, 0.4, 0]);
});

test('nextNumber: lowest free 1..99, null when full', () => {
  assert.equal(R.nextNumber([]), 1);
  assert.equal(R.nextNumber([{ n: 1 }, { n: 3 }]), 2);
  assert.equal(R.nextNumber([{ n: 2 }, { n: 1 }]), 3);
  const all = Array.from({ length: 99 }, (_, i) => ({ n: i + 1 }));
  assert.equal(R.nextNumber(all), null);
});

// Deterministic hand-like jitter: `amp` metres of noise on every axis at 72 Hz.
function jitter(t0, t1, amp, base = [1, 1.2, -0.5], drift = [0, 0, 0]) {
  const out = [];
  let k = 0;
  for (let t = t0; t <= t1; t += 14) {
    const w = (n) => (Math.sin(k * 12.9898 + n * 78.233) * 43758.5453) % 1;
    const f = (t - t0) / 1000;
    out.push({
      t,
      pos: [
        base[0] + drift[0] * f + w(1) * amp,
        base[1] + drift[1] * f + w(2) * amp,
        base[2] + drift[2] * f + w(3) * amp,
      ],
    });
    k++;
  }
  return out;
}

test('steadyPoint: a hand-held controller (4 mm jitter) is accepted, the window ends before the press', () => {
  const press = 2000;
  const s = jitter(1000, press, 0.004);
  const p = R.steadyPoint(s, press);
  assert.ok(p, 'hand jitter must capture');
  approxVec(p, [1, 1.2, -0.5], 0.006);
  // the press jerk (last 100 ms jump of 6 cm) is outside the window
  const jerk = s.map((x) =>
    x.t > press - 100 ? { t: x.t, pos: [x.pos[0] + 0.06, x.pos[1], x.pos[2]] } : x,
  );
  assert.ok(R.steadyPoint(jerk, press), 'the press jerk must not matter');
});

test('steadyPoint: real motion, wide wobble, stale or short data are refused', () => {
  const press = 2000;
  // moving at 0.4 m/s
  assert.equal(R.steadyPoint(jitter(1000, press, 0.002, [1, 1.2, -0.5], [0.4, 0, 0]), press), null);
  // a 5 cm wobble
  assert.equal(R.steadyPoint(jitter(1000, press, 0.05), press), null);
  // slow drift of 10 cm/s is fine (inside spread and speed)
  assert.ok(R.steadyPoint(jitter(1000, press, 0.002, [1, 1.2, -0.5], [0.05, 0, 0]), press));
  // the newest sample is old
  assert.equal(R.steadyPoint(jitter(500, 1300, 0.002), press), null);
  // too little data / not covering the window
  assert.equal(R.steadyPoint(jitter(1700, press, 0.002), press), null);
  assert.equal(R.steadyPoint([], press), null);
  assert.equal(R.steadyPoint(jitter(1000, press, 0.002), NaN), null);
  // constants exist and are hand-sized
  assert.ok(
    R.ROOM.steadySpread >= 0.01 &&
      R.ROOM.steadySpeed >= 0.1 &&
      R.ROOM.pressLagMs >= 100 &&
      R.ROOM.wizIdleMs === 180000,
  );
});

test('statusOf codes, colours and texts', () => {
  assert.deepEqual(R.statusOf({}, { strategy: 'anchor' }), {
    code: 'anchored',
    colour: '#3ecf6e',
    text: '⚓ anchored',
  });
  assert.deepEqual(R.statusOf({ aligned: { residual_cm: 1.54 } }, { strategy: 'calib' }), {
    code: 'calibrated',
    colour: '#4aa3ff',
    text: '◎ calibrated 1.5 cm',
  });
  assert.deepEqual(R.statusOf({}, { strategy: 'stage' }), {
    code: 'stage',
    colour: '#ffb020',
    text: '△ stage, unverified',
  });
  assert.deepEqual(R.statusOf({}, { strategy: 'stage+check', residualCm: 3 }), {
    code: 'calibrated',
    colour: '#4aa3ff',
    text: '◎ calibrated 3.0 cm',
  });
  assert.deepEqual(R.statusOf({}, { strategy: 'calib', needsCheck: true }), {
    code: 'needs-check',
    colour: '#ffb020',
    text: '! check',
  });
  assert.deepEqual(R.statusOf({}, { strategy: null }), {
    code: 'unaligned',
    colour: '#8b93a3',
    text: '○ not aligned',
  });
  assert.deepEqual(R.statusOf({}, { T: null }), {
    code: 'unaligned',
    colour: '#8b93a3',
    text: '○ not aligned',
  });
});

test('two points above each other cannot define a yaw (checkPoints and frameFromPoints refuse)', () => {
  assert.equal(
    R.checkPoints([
      [0, 0, 0],
      [0.02, 1.2, 0],
    ]),
    'too-close',
  );
  assert.throws(() => R.frameFromPoints([0, 0, 0], [0.02, 1.2, 0]), /too close/);
  assert.equal(
    R.checkPoints([
      [0, 0.7, 0],
      [0.6, 0.0, 0.1],
    ]),
    null,
  );
});

test('solveYawT with identical xz points does not return NaN and keeps the floor offset', () => {
  const r = R.solveYawT(
    [
      [0, 0, 0],
      [0, 1, 0],
    ],
    [
      [1, 0.1, 2],
      [1, 1.1, 2],
    ],
  );
  assert.ok(Number.isFinite(r.residualCm) && Number.isFinite(r.T.t[0]));
  assert.ok(Math.abs(r.floorDyCm - 10) < 1e-6);
});

test('solveYawT with three collinear points still recovers the yaw', () => {
  const T0 = { q: [0, Math.sin(0.4), 0, Math.cos(0.4)], t: [0.3, 0.02, -0.7] };
  const room = [
    [0, 0, 0],
    [1, 0, 0],
    [2, 0, 0],
  ];
  const sess = room.map((p) => R.apply(T0, p));
  const r = R.solveYawT(room, sess);
  assert.ok(r.residualCm < 1e-6);
  assert.ok(R.drift({ pos: r.T.t, rot: r.T.q }, { pos: T0.t, rot: T0.q }).cm < 1e-6);
});

test('averageTransforms of one entry and of an empty/garbage list', () => {
  assert.equal(R.averageTransforms([]), null);
  assert.equal(R.averageTransforms([null, { q: [0, 0, 0, 1], t: [NaN, 0, 0] }]), null);
  const one = R.averageTransforms([{ q: [0, 0, 0, 1], t: [1, 2, 3] }]);
  assert.deepEqual(one.t, [1, 2, 3]);
});

test('matchBounds treats zero/zero as equal and a bound outside tolerance as different', () => {
  assert.equal(R.matchBounds({ area: 0, perim: 0 }, { area: 0, perim: 0 }), true);
  assert.equal(R.matchBounds({ area: 6, perim: 10 }, { area: 6.7, perim: 10 }), false);
});

test('a group place keeps its two-hand scale through toRoom / toLocal / pinPlace / resolveLayout', () => {
  const t = T(0.7, [1.1, 0, -0.6]);
  const view = { yaw: -0.45, pos: [0.8, 0, -0.3] };
  const local = { pos: [0.4, 1.2, -0.9], rot: yawQuat(0.3), space: 'local-floor', scale: 1.8 };
  const room = R.toRoom(local, t, view, 'r-0a1b2c3d');
  assert.equal(room.scale, 1.8);
  assert.equal(R.toLocal(room, t, view).scale, 1.8);
  const pinned = R.pinPlace(local, { rid: 'r-0a1b2c3d', T: t, view, pin: { set: false } }, 'group');
  assert.equal(pinned.scale, 1.8);
  const back = R.resolveLayout(
    { v: 1, groups: { a: pinned }, panels: [] },
    { rid: 'r-0a1b2c3d', T: t, view },
  );
  assert.equal(back.groups.a.scale, 1.8);
  // no scale stays no scale
  assert.equal('scale' in R.toRoom({ ...local, scale: undefined }, t, view, 'r-0a1b2c3d'), false);
});
