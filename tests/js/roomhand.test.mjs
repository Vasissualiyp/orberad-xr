// align-by-hand math (rigid yaw, manual offsets, frame and object grabs).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../src/orberad_xr/static/rooms/math.js';
import { yawQuat } from '../../src/orberad_xr/static/math/geom.js';
import { lineYaw } from '../../src/orberad_xr/static/grab/scale.js';
import * as H from '../../src/orberad_xr/static/rooms/hand.js';

const approx = (a, b, tol = 1e-7) => assert.ok(Math.abs(a - b) <= tol, `${a} !~ ${b} (tol ${tol})`);
const approxVec = (a, b, tol = 1e-7) => {
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) approx(a[i], b[i], tol);
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const T = (yaw, t) => ({ q: yawQuat(yaw), t });
const grip = (pos, yaw = 0, pitch = 0, hand = undefined) => {
  // yaw*pitch composition: yawQuat(yaw) * xQuat(pitch) -> only the yaw part survives rigidYaw
  const q = R.compose(
    { q: yawQuat(yaw), t: [0, 0, 0] },
    { q: [Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2)], t: [0, 0, 0] },
  ).q;
  const g = { pos: pos.slice(), q };
  if (hand) g.hand = hand;
  return g;
};
const mulberry = (seed) => () => {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rnd = (r, lo, hi) => lo + (hi - lo) * r();

test('yawOfQuat / rigidYaw drop pitch and roll', () => {
  const yaw = 0.73;
  const q = R.compose(
    R.compose(
      { q: yawQuat(yaw), t: [0, 0, 0] },
      { q: [Math.sin(0.4), 0, 0, Math.cos(0.4)], t: [0, 0, 0] },
    ),
    { q: [0, 0, Math.sin(-0.2), Math.cos(-0.2)], t: [0, 0, 0] },
  ).q;
  approx(H.yawOfQuat(q), yaw, 1e-12);
  const t = H.rigidYaw([1.2, -0.4, 3.1], q);
  approxVec(t.q, yawQuat(yaw), 1e-12);
  approxVec(t.t, [1.2, -0.4, 3.1], 1e-12);
  // invalid quaternion falls back to identity yaw
  approx(H.yawOfQuat(null), 0);
  approx(H.yawOfQuat([0, 0, 0, 1]), 0);
});

test('manualT / withManual / manualOf round trip for random base and offsets', () => {
  const r = mulberry(12345);
  for (let i = 0; i < 40; i++) {
    const base = T(rnd(r, -Math.PI, Math.PI), [rnd(r, -3, 3), rnd(r, -1, 1), rnd(r, -3, 3)]);
    const m = {
      pos: [rnd(r, -2, 2), rnd(r, -1, 1), rnd(r, -2, 2)],
      yaw: rnd(r, -Math.PI, Math.PI),
    };
    const eff = H.withManual(base, m);
    const got = H.manualOf(base, eff);
    const near = (a, b) =>
      Math.abs(((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI) <
      2e-5;
    approxVec(got.pos, m.pos, 1e-4 + 1e-9);
    assert.ok(near(got.yaw, m.yaw), `${got.yaw} !~ ${m.yaw}`);
  }
  assert.equal(H.withManual(null, { pos: [1, 2, 3], yaw: 1 }), null);
  approxVec(H.manualT(null).t, [0, 0, 0]);
  approxVec(H.manualT(null).q, [0, 0, 0, 1]);
  // exact zero offset
  const base = T(0.4, [0.1, 0.2, 0.3]);
  assert.deepEqual(H.manualOf(base, base), { pos: [0, 0, 0], yaw: 0 });
});

test('frameMove(frameBegin(T, g), g) equals T within 1e-9 for one and two grips', () => {
  const r = mulberry(999);
  for (let i = 0; i < 30; i++) {
    const T0 = T(rnd(r, -Math.PI, Math.PI), [rnd(r, -2, 2), rnd(r, -1, 1), rnd(r, -2, 2)]);
    const g1 = [
      grip(
        [rnd(r, -2, 2), rnd(r, -1, 1), rnd(r, -2, 2)],
        rnd(r, -Math.PI, Math.PI),
        rnd(r, -1, 1),
        'right',
      ),
    ];
    const g2 = [
      grip(
        [rnd(r, -2, 2), rnd(r, -1, 1), rnd(r, -2, 2)],
        rnd(r, -Math.PI, Math.PI),
        rnd(r, -1, 1),
        'right',
      ),
      grip(
        [rnd(r, -2, 2), rnd(r, -1, 1), rnd(r, -2, 2)],
        rnd(r, -Math.PI, Math.PI),
        rnd(r, -1, 1),
        'left',
      ),
    ];
    for (const g of [g1, g2]) {
      const st = H.frameBegin(T0, g);
      const out = H.frameMove(st, g);
      approxVec(out.t, T0.t, 1e-9);
      approxVec(out.q, T0.q, 1e-9);
      // also a point maps the same
      const p = [rnd(r, -1, 1), rnd(r, -1, 1), rnd(r, -1, 1)];
      approxVec(R.apply(out, p), R.apply(T0, p), 1e-9);
    }
  }
});

test('one grip moves the frame rigidly with the controller (translation + yaw)', () => {
  const T0 = T(0.35, [0.5, 0.1, -1.2]);
  const g0 = [grip([0.2, 1.1, -0.4], 0.25, 0.3, 'right')];
  const g1 = [grip([0.42, 1.02, -0.8], 0.25 + (20 * Math.PI) / 180, -0.2, 'right')];
  const T1 = H.frameMove(H.frameBegin(T0, g0), g1);
  const G0 = H.rigidYaw(g0[0].pos, g0[0].q);
  const G1 = H.rigidYaw(g1[0].pos, g1[0].q);
  for (const X of [
    [0, 0, 0],
    [1.2, 0.4, -2.3],
    [-0.5, 1.8, 0.7],
  ]) {
    const oldRef = R.apply(T0, X);
    const expected = R.apply(G1, R.apply(R.invert(G0), oldRef));
    approxVec(R.apply(T1, X), expected, 1e-9);
  }
  // the controller's own point follows the controller; vertical delta is carried too
  const marker = R.apply(R.invert(T0), g0[0].pos);
  approxVec(R.apply(T1, marker), g1[0].pos, 1e-9);
});

test('two grips: midpoint translation and line yaw', () => {
  const T0 = T(-0.4, [1, 0, 0.5]);
  const L0 = grip([-0.3, 1.2, -0.5], 0, 0, 'left');
  const R0 = grip([0.3, 1.2, -0.5], 0, 0, 'right');
  const th = 0.5;
  const turn = (p, mid, a) => {
    const dx = p[0] - mid[0],
      dz = p[2] - mid[2];
    return [
      mid[0] + dx * Math.cos(a) + dz * Math.sin(a),
      p[1],
      mid[2] - dx * Math.sin(a) + dz * Math.cos(a),
    ];
  };
  const mid0 = [0, 1.2, -0.5];
  const mid1 = [0.4, 1.05, -0.8];
  const shift = [mid1[0] - mid0[0], mid1[1] - mid0[1], mid1[2] - mid0[2]];
  const rl = turn(L0.pos, mid0, th).map((v, i) => v + shift[i]);
  const rr = turn(R0.pos, mid0, th).map((v, i) => v + shift[i]);
  // passed unsorted (right first): gripFrame sorts left first
  const G0 = H.gripFrame([R0, L0]);
  const G1 = H.gripFrame([grip(rr, 0, 0, 'right'), grip(rl, 0, 0, 'left')]);
  assert.ok(G0 && G1);
  approxVec(G0.t, mid0, 1e-9);
  approxVec(G1.t, mid1, 1e-9);
  approx(H.yawOfQuat(G0.q), lineYaw(L0.pos, R0.pos), 1e-9);
  approx(H.yawOfQuat(G1.q), lineYaw(rl, rr), 1e-9);
  const T1 = H.frameMove(H.frameBegin(T0, [R0, L0]), [
    grip(rr, 0, 0, 'right'),
    grip(rl, 0, 0, 'left'),
  ]);
  for (const X of [
    [0, 0, 0],
    [0.8, 1.5, -1.1],
    [-1.2, 0.2, 0.6],
  ]) {
    const expected = R.apply(G1, R.apply(R.invert(G0), R.apply(T0, X)));
    approxVec(R.apply(T1, X), expected, 1e-9);
  }
  // grips closer than minYawLen give no frame
  assert.equal(
    H.gripFrame([grip([0, 1, 0], 0, 0, 'left'), grip([0.02, 1, 0], 0, 0, 'right')]),
    null,
  );
  assert.equal(
    H.gripFrame([grip([-0.3, 1.2, -0.5], 0, 0, 'left'), grip([-0.3, 1.4, -0.5], 0, 0, 'right')]),
    null,
  );
});

test('changing the grip count needs a re-begin (returns T0)', () => {
  const T0 = T(0.2, [0.1, 0, -0.3]);
  const a = grip([-0.2, 1.2, -0.5], 0.1, 0, 'left');
  const b = grip([0.2, 1.2, -0.5], -0.2, 0.1, 'right');
  const st1 = H.frameBegin(T0, [a]);
  const out = H.frameMove(st1, [a, b]);
  approxVec(out.t, T0.t, 1e-12);
  approxVec(out.q, T0.q, 1e-12);
  const st2 = H.frameBegin(T0, [a, b]);
  const out2 = H.frameMove(st2, [a]);
  approxVec(out2.t, T0.t, 1e-12);
  approxVec(out2.q, T0.q, 1e-12);
});

test('objBegin/objMove near is rigid and stays upright', () => {
  const pose = { pos: [0.3, 0.9, -0.6], rot: yawQuat(0.4) };
  const g0 = grip([0.34, 0.92, -0.58], 0.3, 0.5, 'right');
  const st = H.objBegin({ ...pose, r: 0.1 }, g0, { origin: [0, 1.4, 0], dir: [0, 0, -1] }, 2);
  assert.equal(st.mode, 'near');
  // no motion -> same pose
  const same = H.objMove(st, g0, { origin: [0, 1.4, 0], dir: [0, 0, -1] });
  approxVec(same.pos, pose.pos, 1e-9);
  approxVec(same.rot, pose.rot, 1e-9);
  // move + turn the grip 30 deg: the object follows rigidly (yaw only, upright)
  const g1 = grip([0.6, 1.1, -0.9], 0.3 + Math.PI / 6, -0.4, 'right');
  const mv = H.objMove(st, g1, null);
  const G0 = H.rigidYaw(g0.pos, g0.q);
  const G1 = H.rigidYaw(g1.pos, g1.q);
  const D = R.compose(G1, R.invert(G0));
  approxVec(mv.pos, R.apply(D, pose.pos), 1e-9);
  approx(H.yawOfQuat(mv.rot), 0.4 + Math.PI / 6, 1e-9);
  approx(Math.hypot(mv.rot[0], mv.rot[2]), 0, 1e-9); // upright: no tilt
  // too far for near -> far
  const far = H.objBegin(
    { ...pose, r: 0.1 },
    grip([3, 1, 0], 0, 0, 'right'),
    { origin: [0, 1.4, 0], dir: [0, 0, -1] },
    2,
  );
  assert.equal(far.mode, 'far');
  // custom radius widens the near reach
  const nearR = H.objBegin(
    { ...pose, r: 0.5 },
    grip([pose.pos[0] + 0.55, pose.pos[1], pose.pos[2]], 0, 0, 'right'),
    null,
    0,
  );
  assert.equal(nearR.mode, 'near');
});

test('objBegin/objMove far carries at the hit distance along the beam', () => {
  const pose = { pos: [0.3, 0.9, -0.6], rot: yawQuat(0.2) };
  const ray0 = { origin: [0, 1.4, 0], dir: [0, 0, -1] };
  const st = H.objBegin(pose, null, ray0, 1.5);
  assert.equal(st.mode, 'far');
  const r1 = { origin: [0.2, 1.3, 0.1], dir: [0, 0, -1] };
  const mv = H.objMove(st, null, r1);
  const expected = [
    r1.origin[0] + r1.dir[0] * 1.5 + st.offset[0],
    r1.origin[1] + r1.dir[1] * 1.5 + st.offset[1],
    r1.origin[2] + r1.dir[2] * 1.5 + st.offset[2],
  ];
  approxVec(mv.pos, expected, 1e-12);
  approxVec(mv.rot, pose.rot, 1e-12);
  // unchanged ray: same pose
  approxVec(H.objMove(st, null, ray0).pos, pose.pos, 1e-12);
});

test('delta reports translation cm and yaw deg', () => {
  const a = T(0.5, [1, 2, 3]);
  const b = T(0.5 + Math.PI / 6, [1.1, 2, 3]);
  const d = H.delta(a, b);
  approx(d.cm, 10, 1e-9);
  approx(d.deg, 30, 1e-9);
  const wrap = H.delta(T(3.0, [0, 0, 0]), T(-3.0, [0, 0, 0]));
  assert.ok(wrap.deg < 180 && wrap.deg > 0, String(wrap.deg));
  assert.deepEqual(H.delta(null, a), { cm: 0, deg: 0 });
});

// the near-grab test uses the object's full extent
import * as RH2 from '../../src/orberad_xr/static/rooms/hand.js';
const BEAM = { min: [-0.02, 0, -0.02], max: [0.02, 2.0, 0.02] };
test('boxDist: a 2 m beam is as near at 0.2, 1.0 and 1.9 m as at its base, far above or beside it is not', () => {
  for (const y of [0, 0.2, 1.0, 1.9, 2.0])
    assert.ok(RH2.boxDist([0.05, y, 0], [0, 0, 0], [0, 0, 0, 1], BEAM) < 0.04, 'y ' + y);
  assert.ok(RH2.boxDist([0, 2.5, 0], [0, 0, 0], [0, 0, 0, 1], BEAM) > 0.45);
  assert.ok(RH2.boxDist([0.5, 1, 0], [0, 0, 0], [0, 0, 0, 1], BEAM) > 0.4);
});
test('boxDist follows the object rotation and position (beam yawed 90 degrees lies along x... the box turns with it)', () => {
  const s = Math.SQRT1_2,
    yaw90 = [0, s, 0, s];
  assert.ok(RH2.boxDist([0, 1, 1.0], [2, 0, 3], yaw90, BEAM) > 1);
  const roll90 = [0, 0, s, s]; // +90 about z: local +y -> world -x
  assert.ok(RH2.boxDist([-1.0, 0.02, 0], [0, 0, 0], roll90, BEAM) < 0.03);
});
test('objBegin with a box grabs near anywhere along the beam and starts with zero jump', () => {
  for (const y of [0.2, 1.0, 1.9]) {
    const grip = { pos: [0.1, y, 0], q: [0, 0, 0, 1] };
    const st = RH2.objBegin(
      { pos: [0, 0, 0], rot: [0, 0, 0, 1], r: 0.1, box: BEAM },
      grip,
      null,
      null,
    );
    assert.equal(st.mode, 'near', 'y ' + y);
    const m = RH2.objMove(st, grip, null);
    assert.ok(Math.hypot(...m.pos) < 1e-9, 'no jump at the grab');
    const m2 = RH2.objMove(st, { pos: [0.1, y + 0.3, 0], q: [0, 0, 0, 1] }, null);
    assert.ok(Math.abs(m2.pos[1] - 0.3) < 1e-9);
  }
  // without the box the old origin test: 1.0 m up is out of reach (far mode)
  assert.equal(
    RH2.objBegin(
      { pos: [0, 0, 0], r: 0.1 },
      { pos: [0.1, 1.0, 0], q: [0, 0, 0, 1] },
      { origin: [0, 0, 0], dir: [0, 0, -1] },
      1,
    ).mode,
    'far',
  );
});
test('the ray grab keeps its offset: a hit 1.0 m up the beam does not move the beam at the grab', () => {
  const ray = { origin: [0, 1.0, 1], dir: [0, 0, -1] };
  const st = RH2.objBegin({ pos: [0, 0, 0], rot: [0, 0, 0, 1] }, null, ray, 1);
  assert.equal(st.mode, 'far');
  assert.ok(Math.hypot(...RH2.objMove(st, null, ray).pos) < 1e-9);
  const m = RH2.objMove(st, null, { origin: [0.5, 1.0, 1], dir: [0, 0, -1] });
  assert.ok(Math.abs(m.pos[0] - 0.5) < 1e-9 && Math.abs(m.pos[1]) < 1e-9);
});
