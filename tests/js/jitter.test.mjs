// Grab jitter in the frame of the real grip pose (the mechanism probe) and an earlier
// fingertip bug reproduced. No DOM; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as J from '../../src/orberad_xr/static/grab/jitter.js';
import * as GR from '../../src/orberad_xr/static/grab/grab.js';
import { qmul, qrot, qinv } from '../../src/orberad_xr/static/math/near.js';

const mulberry32 = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const gauss = (rng) => {
  let u = 0,
    v = 0;
  while (u === 0) u = rng();
  v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};
const axisAngle = (axis, ang) => {
  const l = Math.hypot(...axis) || 1;
  const s = Math.sin(ang / 2);
  return [(axis[0] / l) * s, (axis[1] / l) * s, (axis[2] / l) * s, Math.cos(ang / 2)];
};
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// 90 Hz controller path (0.5 m/s, a ~0.3 m arc over 3 s), 1 mm position noise, 0.1 deg rotation noise, +-3 ms timestamp jitter
function noisyPath(seed = 42) {
  const rng = mulberry32(seed);
  const out = [];
  for (let i = 0; i <= 270; i++) {
    const t = (i * 1000) / 90;
    const ang = 0.5 * (t / 1000);
    const base = [Math.sin(ang), 1.3, -1 + Math.cos(ang)];
    const pos = base.map((x) => x + gauss(rng) * 0.001);
    const baseRot = [0, Math.sin((0.15 * t) / 1000), 0, Math.cos((0.15 * t) / 1000)];
    const noiseRot = axisAngle(
      [gauss(rng), gauss(rng), gauss(rng)],
      ((0.1 * Math.PI) / 180) * gauss(rng),
    );
    const rot = qmul(baseRot, noiseRot);
    out.push({ t: t + (rng() * 6 - 3), pos, rot });
  }
  return out;
}
const path = noisyPath();
const ofs = [0.3, 0, 0];

function secondRms(ps) {
  let s = 0,
    n = 0;
  for (let i = 1; i + 1 < ps.length; i++) {
    const d2 = [0, 1, 2].map((k) => ps[i + 1][k] - 2 * ps[i][k] + ps[i - 1][k]);
    s += d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2];
    n++;
  }
  return n ? Math.sqrt(s / n) : 0;
}

test('a controller with a valid grip every frame holds the object rigidly, zero jitter and no reject', () => {
  for (const offset of [
    [0.3, 0, 0],
    [-0.3, 0, 0],
    [0, 0.3, 0],
    [0, -0.3, 0],
    [0, 0, -0.5],
  ]) {
    const objPos0 = path[0].pos.map((x, k) => x + qrot(path[0].rot, offset)[k]);
    const first = { grip: { ...path[0] }, hand: null, ray: null };
    const p0 = GR.pickPose(first);
    assert.equal(p0.src, 'grip');
    let g = GR.grabBegin(p0, objPos0);
    assert.ok(g);
    let st = g,
      jit = J.createJitter('grip', 'rigid');
    const held = [],
      ideal = [];
    jit = J.jitterAdd(jit, path[0], g.objPos);
    held.push(g.objPos.slice());
    ideal.push(path[0].pos.map((x, k) => x + qrot(path[0].rot, offset)[k]));
    let rejects = 0;
    for (let i = 1; i < path.length; i++) {
      const pose = GR.pickPose({ grip: path[i], hand: null, ray: null }, g.src);
      assert.equal(pose.src, 'grip');
      const r = GR.grabFollow(st, pose);
      if (!r.ok || r.why !== 'ok') rejects++;
      st = r.st;
      jit = J.jitterAdd(jit, path[i], r.pos);
      held.push(r.pos.slice());
      ideal.push(path[i].pos.map((x, k) => x + qrot(path[i].rot, offset)[k]));
    }
    assert.equal(rejects, 0, 'offset ' + JSON.stringify(offset));
    const sum = J.jitterSummary(jit);
    assert.ok(sum.rmsMm < 0.01, 'rms ' + sum.rmsMm + ' for ' + JSON.stringify(offset));
    assert.ok(secondRms(held) <= 1.5 * secondRms(ideal) + 1e-12, 'held follows the rigid point');
  }
});

test('the fingertip bug (no grip pose, a noisy hand pose) shows rms > 3 mm in the hook', () => {
  const rng = mulberry32(1234);
  const offset = [0.3, 0, 0];
  const objPos0 = path[0].pos.map((x, k) => x + qrot(path[0].rot, offset)[k]);
  let g = null,
    st = null,
    jit = J.createJitter('hand', 'rigid');
  for (let i = 0; i < path.length; i++) {
    const real = path[i];
    const pos = [
      real.pos[0] + gauss(rng) * 0.004,
      real.pos[1] + 0.03 + gauss(rng) * 0.004,
      real.pos[2] + gauss(rng) * 0.004,
    ];
    const rot = qmul(
      real.rot,
      axisAngle([gauss(rng), gauss(rng), gauss(rng)], (((2 * Math.PI) / 180) * gauss(rng)) / 2),
    );
    const hand = { pos, rot };
    if (!g) {
      const p0 = GR.pickPose({ grip: null, hand, ray: null });
      assert.equal(p0.src, 'hand');
      g = GR.grabBegin(p0, objPos0);
      assert.equal(g.src, 'hand');
      st = g;
    } else {
      const p = GR.pickPose({ grip: null, hand, ray: null }, g.src);
      assert.equal(p.src, 'hand');
      const r = GR.grabFollow(st, p);
      st = r.st;
      jit = J.jitterAdd(jit, real, r.pos);
    }
  }
  const sum = J.jitterSummary(jit);
  assert.ok(sum.rmsMm > 3, 'the bug reproduces: rms ' + sum.rmsMm + ' mm');
});

test('jitterLine exact text and jitterAdd leaves bad input alone', () => {
  const sum = {
    n: 180,
    rmsMm: 0.42,
    p90Mm: 0.8,
    rotRmsDeg: 0.05,
    rotP90Deg: 0.1,
    src: 'grip',
    path: 'rigid',
  };
  assert.equal(
    J.jitterLine('right', sum, 'held'),
    'grab jitter right rms 0.42 mm p90 0.80 mm rot rms 0.05 deg p90 0.10 deg over 180 frames pose source grip path rigid (held)',
  );
  assert.equal(
    J.jitterLine(
      'left',
      { n: 0, rmsMm: 0, p90Mm: 0, rotRmsDeg: null, rotP90Deg: 0, src: null, path: null },
      'release',
    ),
    'grab jitter left rms 0.00 mm p90 0.00 mm over 0 frames pose source - path rigid (release)',
  );
  const st0 = J.createJitter('grip', 'rigid');
  const pose = { pos: [0, 1, 0], rot: [0, 0, 0, 1] };
  const st1 = J.jitterAdd(st0, pose, [0, 1, -0.5]);
  assert.equal(st0.n, 0, 'input not mutated');
  assert.equal(st1.n, 0);
  assert.equal(J.jitterAdd(st1, { pos: [NaN, 1, 0], rot: [0, 0, 0, 1] }, [0, 1, -0.5]), st1);
  assert.equal(J.jitterAdd(st1, pose, [0, 1, NaN]), st1);
  assert.equal(J.jitterAdd(st1, { pos: [0, 1, 0], rot: [0, 0, 0, 0] }, [0, 1, -0.5]), st1);
  const st2 = J.jitterAdd(st1, pose, [0, 1, -0.5]);
  assert.equal(st2.n, 1);
  assert.equal(J.jitterSummary(st2).rmsMm, 0);
  const sum2 = J.jitterSummary(st2);
  assert.equal(sum2.rotRmsDeg, null);
  assert.deepEqual(J.jitterSummary(J.createJitter('grip', 'rigid')), {
    n: 0,
    rmsMm: 0,
    p90Mm: 0,
    rotRmsDeg: null,
    rotP90Deg: 0,
    src: 'grip',
    path: 'rigid',
  });
});
