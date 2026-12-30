// controller tip pivot calibration (least squares over the tip offset) and resolveTip with TIPCAL.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../src/orberad_xr/static/rooms/math.js';

const qrot = (q, v) => {
  const [x, y, z, w] = q;
  const vx = v[0],
    vy = v[1],
    vz = v[2];
  const tx = 2 * (y * vz - z * vy),
    ty = 2 * (z * vx - x * vz),
    tz = 2 * (x * vy - y * vx);
  return [
    vx + w * tx + (y * tz - z * ty),
    vy + w * ty + (z * tx - x * tz),
    vz + w * tz + (x * ty - y * tx),
  ];
};
const axisAngle = (ax, ang) => {
  const l = Math.hypot(ax[0], ax[1], ax[2]) || 1;
  const s = Math.sin(ang / 2) / l;
  return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(ang / 2)];
};
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const near = (a, b, tol, msg) =>
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol, `${msg || ''} ${a} !~ ${b}`));

function samplesOf(off, point, n, noise, lone = false) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = i / Math.max(1, n - 1);
    const q = lone
      ? [0, 0, 0, 1]
      : qmul(
          axisAngle([1, 0.3, 0.2], Math.sin(t * 2 * Math.PI) * 0.6 + 0.1),
          qmul(
            axisAngle([0.2, 1, 0.4], Math.cos(t * 3 * Math.PI) * 0.55),
            axisAngle([0.3, 0.2, 1], (t - 0.5) * 1.1),
          ),
        );
    const ro = qrot(q, off);
    const pos = [point[0] - ro[0], point[1] - ro[1], point[2] - ro[2]];
    if (noise) {
      pos[0] += noise * Math.sin(i * 1.7);
      pos[1] += noise * Math.sin(i * 2.3 + 0.5);
      pos[2] += noise * Math.sin(i * 3.1 + 1.1);
    }
    out.push({ pos, rot: q });
  }
  return out;
}

test('pivotSolve recovers the tip offset from rotations about a fixed spot within 3 mm and rms < 0.5 cm', () => {
  const off = [0.015, -0.02, -0.07];
  const point = [0.4, 1.0, -0.6];
  const s = R.pivotSolve(samplesOf(off, point, 40, 0.002));
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.equal(s.n, 40);
  near(s.off, off, 0.003, 'off');
  assert.ok(s.rmsCm < 0.5, String(s.rmsCm));
  assert.ok(s.spreadDeg >= R.PIVOT.minSpreadDeg, String(s.spreadDeg));
});

test('pivotSolve refuses too few samples, no rotation spread, and a noisy tip', () => {
  const off = [0.015, -0.02, -0.07],
    point = [0.4, 1.0, -0.6];
  const few = R.pivotSolve(samplesOf(off, point, 10, 0.002));
  assert.equal(few.ok, false);
  assert.equal(few.why, 'few');
  const spread = R.pivotSolve(samplesOf(off, point, 40, 0.002, true));
  assert.equal(spread.ok, false);
  assert.equal(spread.why, 'spread');
  const rms = R.pivotSolve(samplesOf(off, point, 40, 0.03));
  assert.equal(rms.ok, false);
  assert.equal(rms.why, 'rms');
  assert.ok(rms.rmsCm > R.PIVOT.maxRmsCm, String(rms.rmsCm));
});

test('resolveTip applies t + R * off when TIPCAL has the hand and the ray pose carries rot', () => {
  const prev = { ...R.TIPCAL };
  try {
    const off = [0.015, -0.02, -0.07];
    R.TIPCAL.left = { off };
    const q = axisAngle([0, 1, 0.4], 0.7);
    const origin = [0.1, 1.2, -0.3];
    const t = R.resolveTip(
      { hand: 'left', rayPose: { origin, dir: [0, 0, -1], rot: q } },
      { grip: 0, fwd: 0.06 },
    );
    assert.equal(t.source, 'ray');
    const want = origin.map((v, i) => v + qrot(q, off)[i]);
    near(t.pos, want, 1e-9, 'calibrated tip');
    // another hand / no rotation: today's rule (origin + fwd along dir)
    const raw = R.resolveTip(
      { hand: 'right', rayPose: { origin, dir: [0, 0, -1], rot: q } },
      { grip: 0, fwd: 0.06 },
    );
    near(raw.pos, [0.1, 1.2, -0.36], 1e-9, 'raw tip');
    const noRot = R.resolveTip(
      { hand: 'left', rayPose: { origin, dir: [0, 0, -1] } },
      { grip: 0, fwd: 0.06 },
    );
    near(noRot.pos, [0.1, 1.2, -0.36], 1e-9, 'no rot');
  } finally {
    R.TIPCAL.left = prev.left;
    R.TIPCAL.right = prev.right;
  }
});
