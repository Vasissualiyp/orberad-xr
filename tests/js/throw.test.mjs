// A grip release takes the grab point's velocity (the object centre's wrist lever-arm omega x r no
// longer bends the throw sideways): the four suspects (a) far region, (b) lever arm, (c) local/world transform, (d) mirror.
// No DOM; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../../src/orberad_xr/static/fleet/phys.js';
import * as T from '../../src/orberad_xr/static/grab/throw.js';
import { localToWorld, worldToLocal } from '../../src/orberad_xr/static/math/geom.js';

const EYE = [0, 1.6, 0];
const D2R = Math.PI / 180;
const azOf = (p, eye = EYE) => Math.atan2(p[0] - eye[0], -(p[2] - eye[2])) / D2R;
const wrapDeg = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const angDiff = (a, b) => Math.abs(wrapDeg(a - b));
const near = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, msg + ` ${a} vs ${b}`);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dirOf = (az) => [Math.sin(az * D2R), 0, -Math.cos(az * D2R)];
const rightOf = (az) => [Math.cos(az * D2R), 0, Math.sin(az * D2R)];
const qrotY = (v, a) => {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
};
const startAt = (az) => {
  const d = dirOf(az);
  return [EYE[0] + 0.5 * d[0], EYE[1] - 0.35, EYE[2] + 0.5 * d[2]];
};

// straight throw at `speed` along azimuth `az`: the hand moves along the line; the object centre is 0.3 m to the side of the grip
// rotated by a wrist yaw of `omega` rad/s over the last 100 ms
function throwTraces(az, { speed = 3, Tms = 200, omega = 6, side = 1, offsetR = 0.3 } = {}) {
  const d = dirOf(az),
    r = rightOf(az),
    s0 = startAt(az);
  const hand = [],
    obj = [];
  for (let i = 0; ; i++) {
    const t = (i * 1000) / 90;
    if (t > Tms + 1e-6) break;
    const ts = t / 1000;
    const gp = [s0[0] + d[0] * speed * ts, s0[1] + d[1] * speed * ts, s0[2] + d[2] * speed * ts];
    const yaw = omega * Math.max(0, ts - (Tms / 1000 - 0.1));
    const off = qrotY([r[0] * offsetR * side, 0, r[2] * offsetR * side], yaw);
    hand.push({ t, p: gp });
    obj.push({ t, p: [gp[0] + off[0], gp[1] + off[1], gp[2] + off[2]] });
  }
  return { hand, obj };
}

// default PHYS and a farRegion of three far spheres around azimuth 0
const FAR = [
  { pos: [0, 1.3, -2.6], r: 0.2 },
  { pos: [0.3, 1.3, -2.55], r: 0.2 },
  { pos: [-0.3, 1.3, -2.55], r: 0.2 },
];
const REGION = P.farRegion(EYE, FAR, { rMin: 2, rMax: 3 });

function fly(b, opts) {
  let braked = false;
  for (let i = 0; i < 3000 && (b.flight || !b.settled); i++) {
    P.step(1 / 90, [b]);
    if (b.flight && b.flight.braking) braked = true;
  }
  return braked;
}

test('a straight 3 m/s throw (both hands, both sides, wrist yaw +-6 rad/s) lands on its own line with fromHand 1', () => {
  for (const az of [0, 37, 90]) {
    for (const hand of ['right', 'left']) {
      for (const side of [1, -1]) {
        for (const omega of [6, -6]) {
          const { hand: ht, obj: ot } = throwTraces(az, { omega, side });
          const rel = T.releaseVelocity({ handTrace: ht, objTrace: ot }, { fromHand: 1 });
          assert.equal(rel.src, 'hand');
          const start = startAt(az);
          const b = P.body('t', start, { r: 0.15 });
          const kind = P.fling(b, rel.v, { eye: EYE, region: REGION, near: true });
          assert.equal(kind, 'throw', [az, hand, side, omega].join(' '));
          fly(b);
          const landing = azOf(b.p);
          assert.ok(
            angDiff(landing, az) <= 2,
            `${az} ${hand} ${side} ${omega}: landing ${landing} vs ${az}`,
          );
          // the same run on the object centre's velocity (the older way) bends > 5 deg
          const old = T.releaseVelocity({ handTrace: ht, objTrace: ot }, { fromHand: 0 });
          assert.equal(old.src, 'object');
          const b0 = P.body('t0', start, { r: 0.15 });
          P.fling(b0, old.v, { eye: EYE, region: REGION, near: true });
          fly(b0);
          const landing0 = azOf(b0.p);
          assert.ok(
            angDiff(landing0, az) > 5,
            `${az} ${hand} ${side} ${omega}: the older way ${landing0} vs ${az}`,
          );
        }
      }
    }
  }
});

test('a throw whose plane misses the region centre by 1 m keeps its azimuth while braking', () => {
  const far = [
    { pos: [1, 1.3, -2.5], r: 0.2 },
    { pos: [1.8, 1.3, -2.5], r: 0.2 },
    { pos: [0.2, 1.3, -2.5], r: 0.2 },
  ];
  const region = P.farRegion(EYE, far, { rMin: 2, rMax: 3 });
  assert.ok(Math.abs(region.c[0] - 1) < 1e-9);
  const { hand: ht } = throwTraces(0, { omega: 0 });
  const rel = T.releaseVelocity({ handTrace: ht, objTrace: ht }, { fromHand: 1 });
  const start = startAt(0);
  const b = P.body('t', start, { r: 0.15 });
  P.fling(b, rel.v, { eye: EYE, region, near: true });
  const braked = fly(b);
  assert.ok(braked, 'it braked');
  assert.ok(angDiff(azOf(b.p), 0) <= 0.5, 'azimuth ' + azOf(b.p));
});

test('a world-space hand trace converted to local with worldToLocal lands back in world on the throw line', () => {
  const home = { yaw: 0.6, pos: [0, 0.3, 0] };
  const az = 35;
  const eyeW = localToWorld(EYE, home);
  const d = dirOf(az),
    r = rightOf(az);
  const startW = [eyeW[0] + 0.5 * d[0], eyeW[1] - 0.35, eyeW[2] + 0.5 * d[2]];
  const handL = [],
    objL = [];
  for (let i = 0; i <= 18; i++) {
    const t = (i * 1000) / 90,
      ts = t / 1000;
    const pW = [startW[0] + d[0] * 3 * ts, startW[1], startW[2] + d[2] * 3 * ts];
    const off = [r[0] * 0.3, 0, r[2] * 0.3];
    const qW = [pW[0] + off[0], pW[1], pW[2] + off[2]];
    handL.push({ t, p: worldToLocal(pW, home) });
    objL.push({ t, p: worldToLocal(qW, home) });
  }
  const rel = T.releaseVelocity({ handTrace: handL, objTrace: objL }, { fromHand: 1 });
  assert.equal(rel.src, 'hand');
  const farWorld = [
    { pos: [eyeW[0] + 2.6 * d[0], eyeW[1] - 0.3, eyeW[2] + 2.6 * d[2]], r: 0.2 },
    {
      pos: [eyeW[0] + 2.6 * d[0] + 0.3 * r[0], eyeW[1] - 0.3, eyeW[2] + 2.6 * d[2] + 0.3 * r[2]],
      r: 0.2,
    },
    {
      pos: [eyeW[0] + 2.6 * d[0] - 0.3 * r[0], eyeW[1] - 0.3, eyeW[2] + 2.6 * d[2] - 0.3 * r[2]],
      r: 0.2,
    },
  ];
  const farL = farWorld.map((g) => ({ pos: worldToLocal(g.pos, home), r: g.r }));
  const region = P.farRegion(EYE, farL, { rMin: 2, rMax: 3 });
  const startL = worldToLocal(startW, home);
  const b = P.body('t', startL, { r: 0.15 });
  P.fling(b, rel.v, { eye: EYE, region, near: true });
  fly(b);
  const landingW = localToWorld(b.p, home);
  assert.ok(
    angDiff(azOf(landingW, eyeW), az) <= 2,
    'world azimuth ' + azOf(landingW, eyeW) + ' vs ' + az,
  );
});

test('mirrored left/right traces give mirrored landings (x within 1 mm)', () => {
  const far = [
    { pos: [1.2, 1.3, -2.5], r: 0.2 },
    { pos: [-1.2, 1.3, -2.5], r: 0.2 },
    { pos: [0, 1.3, -2.7], r: 0.2 },
  ];
  const region = P.farRegion(EYE, far, { rMin: 2, rMax: 3 });
  const az = 37;
  const trR = throwTraces(az, { omega: 6, side: 1 });
  const trL = throwTraces(-az, { omega: -6, side: -1 });
  const vR = T.releaseVelocity(trR, { fromHand: 1 }).v;
  const vL = T.releaseVelocity(trL, { fromHand: 1 }).v;
  near(vR[0], -vL[0], 1e-9);
  near(vR[2], vL[2], 1e-9);
  const bR = P.body('r', startAt(az), { r: 0.15 });
  const bL = P.body('l', [-startAt(az)[0], startAt(az)[1], startAt(az)[2]], { r: 0.15 });
  P.fling(bR, vR, { eye: EYE, region, near: true });
  P.fling(bL, vL, { eye: EYE, region, near: true });
  fly(bR);
  fly(bL);
  assert.ok(Math.abs(bR.p[0] + bL.p[0]) <= 0.001, 'mirrored x: ' + bR.p[0] + ' ' + bL.p[0]);
  assert.ok(Math.abs(bR.p[2] - bL.p[2]) <= 0.001, 'mirrored z: ' + bR.p[2] + ' ' + bL.p[2]);
});

test('a pure translation gives the same vector for fromHand 0 and 1 (the feel is unchanged); fallbacks', () => {
  const ht = [],
    ot = [];
  for (let i = 0; i <= 20; i++) {
    const t = (i * 1000) / 90,
      ts = t / 1000;
    ht.push({ t, p: [0.1, 1.25, -1 + 3 * ts] });
    ot.push({ t, p: [0.4, 1.25, -1 + 3 * ts] });
  }
  const a = T.releaseVelocity({ handTrace: ht, objTrace: ot }, { fromHand: 1 });
  const b = T.releaseVelocity({ handTrace: ht, objTrace: ot }, { fromHand: 0 });
  assert.equal(a.src, 'hand');
  assert.equal(b.src, 'object');
  for (let k = 0; k < 3; k++) near(a.v[k], b.v[k], 1e-9);
  assert.equal(T.THROW.fromHand, 1);
  // the hand trace too short (< 30 ms) falls back to the object trace
  const short = ht.slice(-2);
  const c = T.releaseVelocity(
    {
      handTrace: [
        { t: 0, p: [0, 0, 0] },
        { t: 20, p: [0, 0, 0] },
      ],
      objTrace: ot,
    },
    { fromHand: 1 },
  );
  assert.equal(c.src, 'object');
  const d = T.releaseVelocity(
    { handTrace: short.map((s) => ({ ...s, t: s.t - (short[1].t - short[0].t) })) },
    {},
  );
  assert.equal(d.src, 'object');
  assert.deepEqual(d.v, [0, 0, 0]);
  assert.deepEqual(T.releaseVelocity({}, {}), { v: [0, 0, 0], src: 'object' });
  assert.deepEqual(T.releaseVelocity(), { v: [0, 0, 0], src: 'object' });
});
