// Poses read straight from the XRFrame matrices. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { poseFromMatrix, framePose, pureHand } from '../../src/orberad_xr/static/math/pose.js';

const near = (a, b, eps, what) => {
  for (let i = 0; i < a.length; i++)
    assert.ok(Math.abs(a[i] - b[i]) <= eps, `${what} [${i}] ${a[i]} vs ${b[i]}`);
};
// column-major 4x4 from translation + quaternion (rotation only)
function mat(rot, pos = [0, 0, 0]) {
  const [x, y, z, w] = rot;
  return [
    1 - 2 * (y * y + z * z),
    2 * (x * y + z * w),
    2 * (x * z - y * w),
    0,
    2 * (x * y - z * w),
    1 - 2 * (x * x + z * z),
    2 * (y * z + x * w),
    0,
    2 * (x * z + y * w),
    2 * (y * z - x * w),
    1 - 2 * (x * x + y * y),
    0,
    pos[0],
    pos[1],
    pos[2],
    1,
  ];
}
const yaw = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const I = mat([0, 0, 0, 1]);
const scaled = (m, s) => m.map((v) => v * s);

test('poseFromMatrix: identity', () => {
  const p = poseFromMatrix(I);
  assert.ok(p);
  near(p.pos, [0, 0, 0], 1e-12, 'pos');
  near(p.rot, [0, 0, 0, 1], 1e-12, 'rot');
});

test('poseFromMatrix: translated and rotated matrix', () => {
  const q = yaw(0.6);
  const p = poseFromMatrix(mat(q, [1.2, -0.4, 3.5]));
  assert.ok(p);
  near(p.pos, [1.2, -0.4, 3.5], 1e-12, 'pos');
  near(p.rot, q, 1e-12, 'rot');
  assert.ok(Math.abs(Math.hypot(...p.rot) - 1) < 1e-12, 'unit quaternion');
});

test('poseFromMatrix: parent matrix (translation + 0.6 rad yaw) is composed once', () => {
  const parent = mat(yaw(0.6), [10, 0, -2]);
  // identity child under parent == parent itself
  const a = poseFromMatrix(I, parent);
  assert.ok(a);
  near(a.pos, [10, 0, -2], 1e-12, 'identity pos');
  near(a.rot, yaw(0.6), 1e-12, 'identity rot (not 2 x 0.6)');
  // a translated/rotated child: world = parent * child
  const child = mat(yaw(0.3), [1, 0, 0]);
  const b = poseFromMatrix(child, parent);
  assert.ok(b);
  near(b.pos, [10 + Math.cos(0.6), 0, -2 - Math.sin(0.6)], 1e-12, 'child pos');
  near(b.rot, yaw(0.9), 1e-12, 'child rot');
  assert.ok(Math.abs(Math.hypot(...b.rot) - 1) < 1e-12, 'unit quaternion');
});

test('poseFromMatrix: scale 2 is ignored and gives a unit quaternion', () => {
  const q = yaw(0.7);
  const p = poseFromMatrix(scaled(mat(q, [0.5, 1, -1.5]), 2));
  assert.ok(p);
  near(p.pos, [1, 2, -3], 1e-12, 'pos scales with the matrix');
  assert.ok(Math.abs(Math.hypot(...p.rot) - 1) < 1e-12, 'unit quaternion');
  near(p.rot, q, 1e-12, 'rot unchanged by scale');
  // also under a parent whose rotation columns carry scale 2
  const parentScaled = mat(yaw(0.2), [2, 0, 0]);
  for (const o of [0, 1, 2, 4, 5, 6, 8, 9, 10]) parentScaled[o] *= 2;
  const pp = poseFromMatrix(mat(yaw(0.5)), parentScaled);
  assert.ok(pp);
  near(pp.rot, yaw(0.7), 1e-12, 'parent scale ignored');
  near(pp.pos, [2, 0, 0], 1e-12, 'parent pos');
});

test('poseFromMatrix: non-finite or bad input -> null', () => {
  const n = I.slice();
  n[3] = NaN;
  assert.equal(poseFromMatrix(n), null, 'NaN element');
  const inf = I.slice();
  inf[12] = Infinity;
  assert.equal(poseFromMatrix(inf), null, 'Infinity element');
  assert.equal(poseFromMatrix(null), null, 'null');
  assert.equal(poseFromMatrix(undefined), null, 'undefined');
  assert.equal(poseFromMatrix(I.slice(0, 12)), null, 'short matrix');
  assert.equal(poseFromMatrix(I, n), null, 'bad parent');
  const zero = I.slice();
  zero[0] = zero[1] = zero[2] = 0;
  assert.equal(poseFromMatrix(zero), null, 'zero rotation columns');
});

test('framePose: reads the XRFrame pose and applies the optional parent', () => {
  const q = yaw(0.4),
    m = mat(q, [0.2, 1.3, -0.6]);
  const frame = { getPose: (space, ref) => ({ transform: { matrix: m } }) };
  const space = { name: 'grip' },
    ref = { name: 'local-floor' };
  const p = framePose(frame, space, ref);
  assert.ok(p);
  near(p.pos, [0.2, 1.3, -0.6], 1e-12, 'pos');
  near(p.rot, q, 1e-12, 'rot');
  const parent = mat(yaw(0.5), [1, 0, 0]);
  const pp = framePose(frame, space, ref, parent);
  assert.ok(pp);
  near(
    pp.pos,
    [
      1 + 0.2 * Math.cos(0.5) + -0.6 * Math.sin(0.5),
      1.3,
      -0.2 * Math.sin(0.5) - 0.6 * Math.cos(0.5),
    ],
    1e-12,
    'parent pos',
  );
  near(pp.rot, yaw(0.9), 1e-12, 'parent rot');
  // getPose returning null / throwing / no frame
  assert.equal(framePose({ getPose: () => null }, space, ref), null, 'null pose');
  assert.equal(
    framePose(
      {
        getPose: () => {
          throw new Error('x');
        },
      },
      space,
      ref,
    ),
    null,
    'throwing getPose',
  );
  assert.equal(framePose(null, space, ref), null, 'no frame');
  assert.equal(framePose({}, space, ref), null, 'no getPose');
  assert.equal(
    framePose({ getPose: () => ({ transform: { matrix: scaled(I, NaN) } }) }, space, ref),
    null,
    'bad matrix',
  );
});

test('pureHand: a tracked hand without a gamepad only', () => {
  assert.equal(
    pureHand({ hand: new Map(), gamepad: { buttons: new Array(7).fill({}) } }),
    false,
    'hand + 7-button gamepad (controller with XRHand)',
  );
  assert.equal(pureHand({ hand: new Map() }), true, 'pure hand');
  assert.equal(pureHand({}), false, 'empty source');
  assert.equal(pureHand(null), false, 'null');
  assert.equal(pureHand({ gamepad: { buttons: [{}, {}] } }), false, 'gamepad without hand');
  assert.equal(
    pureHand({ hand: new Map(), gamepad: { buttons: [{}] } }),
    true,
    'a single-button gamepad is not a controller',
  );
});
