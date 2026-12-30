// two-hand pinch-zoom of a group sphere, faint neighbours, level of detail. No DOM; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Z from '../../src/orberad_xr/static/grab/scale.js';

const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('the scale is the ratio of hand distances, clamped; the sphere point under the hands stays under them', () => {
  const st = Z.begin(1, [0, 1.4, -1], [-0.1, 1.4, -0.6], [0.1, 1.4, -0.6]);
  const r = Z.twoHandScale(st, [-0.3, 1.4, -0.6], [0.3, 1.4, -0.6]);
  near(r.scale, 3);
  // the midpoint (0, 1.4, -0.6) was 0.4 m in front of the centre; scaled 3x it stays at the midpoint: the centre moved back 0.8 m
  near(r.centre[2], -1 - 0.8);
  near(r.centre[0], 0);
  near(r.centre[1], 1.4);
  assert.equal(Z.twoHandScale(st, [-20, 1.4, -0.6], [20, 1.4, -0.6]).scale, Z.SCALE.max);
  assert.equal(Z.twoHandScale(st, [0, 1.4, -0.6], [0.001, 1.4, -0.6]).scale, Z.SCALE.min);
  // both hands moving together carry the sphere
  const moved = Z.twoHandScale(st, [0.4, 1.4, -0.6], [0.6, 1.4, -0.6]);
  near(moved.scale, 1);
  near(moved.centre[0], 0.5);
});

test('no inertia and no history: the same hands give the same answer whatever happened before', () => {
  const st = Z.begin(2, [0, 1.5, -1.2], [-0.2, 1.4, -0.7], [0.2, 1.4, -0.7]);
  const a = Z.twoHandScale(st, [-0.35, 1.5, -0.7], [0.25, 1.3, -0.6]);
  for (let i = 0; i < 50; i++) Z.twoHandScale(st, [-Math.random(), 1, 0], [Math.random(), 2, -1]);
  assert.deepEqual(Z.twoHandScale(st, [-0.35, 1.5, -0.7], [0.25, 1.3, -0.6]), a);
  assert.deepEqual(
    Z.twoHandScale(st, [-0.2, 1.4, -0.7], [0.2, 1.4, -0.7]),
    { scale: 2, centre: [0, 1.5, -1.2], yaw: 0, limit: null },
    'the start pose gives the start',
  );
});

test('touching with 10 % hysteresis; faded neighbours of a scaled-up sphere, and all of them with the head inside', () => {
  const big = { id: 'b', pos: [0, 1.5, -2], r: 1.3 };
  const n1 = { id: 'n1', pos: [1.5, 1.5, -2], r: 0.25 },
    n2 = { id: 'n2', pos: [-2.2, 1.5, -2], r: 0.25 },
    far = { id: 'f', pos: [0, 1.5, 3], r: 0.2 };
  assert.equal(Z.touching(big, n1), true);
  assert.equal(Z.touching(big, n2), false);
  const edge = { id: 'e', pos: [1.5, 1.5, -2], r: 0.25 };
  const bigger = { ...big, r: 1.26 };
  assert.equal(Z.touching({ ...big, r: 1.3 }, edge, false), true);
  assert.equal(Z.touching({ ...big, r: 1.15 }, edge, true), true, 'stays faded within 10 %');
  assert.equal(Z.touching({ ...big, r: 1.15 }, edge, false), false);
  void bigger;
  let f = Z.faded([big, n1, n2, far], ['b'], [0, 1.6, 0]);
  assert.deepEqual([...f], ['n1']);
  f = Z.faded([big, n1, n2, far], ['b'], [0, 1.5, -1.5]);
  assert.deepEqual([...f].sort(), ['f', 'n1', 'n2'], 'head inside: every other group is a symbol');
  assert.equal(Z.faded([big, n1], [], [0, 1.6, 0]).size, 0);
});

test('level of detail: the nearest n points, in index order', () => {
  const pts = Array.from({ length: 400 }, (_, i) => [i * 0.01, 1, -1]);
  const idx = Z.nearestIdx(pts, [0, 1, -1], 200);
  assert.equal(idx.length, 200);
  assert.deepEqual(
    idx,
    Array.from({ length: 200 }, (_, i) => i),
  );
  assert.deepEqual(Z.nearestIdx(pts.slice(0, 5), [0, 0, 0], 200), [0, 1, 2, 3, 4]);
});

const PL = { pos: [0, 1.5, -1.2], rot: [0, 0, 0, 1] };
const within = (p, q, eps = 0.001) =>
  assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= eps, `${p} vs ${q}`);
const sim =
  (m, k, deg, off = [0, 0, 0]) =>
  (v) => {
    // hands moved as a similarity about m: scaled k, turned deg about +y, carried by off
    const t = (deg * Math.PI) / 180,
      d = [v[0] - m[0], v[1] - m[1], v[2] - m[2]].map((x) => x * k);
    return [
      m[0] + d[0] * Math.cos(t) + d[2] * Math.sin(t) + off[0],
      m[1] + d[1] + off[1],
      m[2] - d[0] * Math.sin(t) + d[2] * Math.cos(t) + off[2],
    ];
  };
const midOf = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const qr = (q, v) => {
  const [x, y, z, w] = q,
    tx = 2 * (y * v[2] - z * v[1]),
    ty = 2 * (z * v[0] - x * v[2]),
    tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
};

test('continuity: at the grab the panel moves by nothing, wherever the hands are (on it, 0.3 m in front, by the ray)', () => {
  const rays = [
    [-0.3, 1.6, -1.2],
    [0.35, 1.3, -1.2],
  ]; // ray hits on the panel's plane, hands far from them
  const cases = [
    [[-0.15, 1.45, -1.2], [0.15, 1.45, -1.2], null], // on the plane
    [[-0.15, 1.45, -0.9], [0.2, 1.6, -0.9], null], // 0.3 m in front of it
    [[0.1, 1.1, -0.2], [0.4, 1.2, -0.3], rays], // pointing at it from far away
    [[-2, 0.5, 1], [3, 2.5, -4], null], // anywhere at all
  ];
  for (const pl of [
    PL,
    {
      pos: [0.3, 1.7, -1.4],
      rot: [Math.sin(-0.2), Math.sin(0.3), 0, Math.cos(0.36)].map(
        (x, i, q) => x / Math.hypot(...q),
      ),
    },
  ]) {
    for (const [a, b, g] of cases) {
      const st = Z.panelBegin(0.9, pl, a, b, g ? { grabA: g[0], grabB: g[1] } : {});
      const r = Z.panelResize(st, a, b);
      within(r.centre, pl.pos, 1e-4);
      assert.equal(r.width, 0.9);
      assert.equal(r.yaw, 0);
      r.rot.forEach((x, i) => near(x, pl.rot[i], 1e-4));
    }
  }
});

test('one to one: hands 2x apart = 2x wide (1e-6), hands carried together carry the panel by the same vector, a turn turns it the same', () => {
  const a0 = [-0.15, 1.45, -1.2],
    b0 = [0.15, 1.45, -1.2]; // on the plane
  const st = Z.panelBegin(0.9, PL, a0, b0);
  const r = Z.panelResize(st, [-0.3, 1.45, -1.2], [0.3, 1.45, -1.2]);
  assert.ok(Math.abs(r.width - 1.8) < 1e-6);
  assert.ok(Math.abs(r.height - 2.25) < 1e-6);
  within(Z.panelMap(st, r, a0), [-0.3, 1.45, -1.2]);
  within(Z.panelMap(st, r, b0), [0.3, 1.45, -1.2]);
  for (const off of [
    [0.2, 0, 0],
    [0, 0, 0.4],
    [0, 0.3, 0],
    [0.1, -0.2, 0.3],
  ]) {
    for (const g of [
      null,
      [
        [-0.3, 1.6, -1.2],
        [0.35, 1.3, -1.2],
      ],
    ]) {
      const s2 = Z.panelBegin(
        0.9,
        PL,
        [0, 1.2, -0.5],
        [0.3, 1.25, -0.55],
        g ? { grabA: g[0], grabB: g[1] } : {},
      );
      const r2 = Z.panelResize(
        s2,
        [off[0], 1.2 + off[1], -0.5 + off[2]],
        [0.3 + off[0], 1.25 + off[1], -0.55 + off[2]],
      );
      near(r2.width, 0.9, 1e-6);
      within(
        r2.centre,
        PL.pos.map((x, i) => x + off[i]),
        1e-4,
      );
      near(r2.yaw, 0, 1e-9);
    }
  }
  // turned about the vertical (and scaled): the panel turns by the same angle, both grabbed points stay with the hands
  const d0 = [-0.2, 1.3, -1.2],
    e0 = [0.25, 1.6, -1.2];
  for (const deg of [10, 35, -50, 80]) {
    for (const k of [1, 2, 0.6]) {
      const s3 = Z.panelBegin(0.9, PL, d0, e0),
        f = sim(midOf(d0, e0), k, deg);
      const r3 = Z.panelResize(s3, f(d0), f(e0));
      near(r3.width, 0.9 * k, 1e-4);
      near(r3.yaw, (deg * Math.PI) / 180, 1e-4);
      assert.ok(Math.abs(r3.rot[0]) < 1e-9 && Math.abs(r3.rot[2]) < 1e-9, 'upright: a yaw only');
      const R = qr(r3.rot, [1, 0, 0]);
      near(Math.atan2(-R[2], R[0]), (deg * Math.PI) / 180, 1e-3);
      within(Z.panelMap(s3, r3, d0), f(d0));
      within(Z.panelMap(s3, r3, e0), f(e0));
      within(Z.panelPoint(r3, s3.L[0]), f(d0));
      within(Z.panelPoint(r3, s3.L[1]), f(e0));
    }
  }
});

test('hands in front of the plane: the offsets scale with them (no jump); ray grabs keep their hits relative to the hands', () => {
  const a0 = [-0.15, 1.45, -0.9],
    b0 = [0.15, 1.45, -0.9]; // 0.3 m in front of the panel at z = -1.2
  const st = Z.panelBegin(0.9, PL, a0, b0);
  const f = sim(midOf(a0, b0), 2, 0);
  const r = Z.panelResize(st, f(a0), f(b0));
  near(r.width, 1.8, 1e-6);
  within(r.centre, [0, 1.45 + 0.05 * 2, -0.9 - 0.3 * 2], 1e-4); // the centre's offset from the pivot doubled
  // ray hits: the hit midpoint is the pivot; it moves with the hands' midpoint
  const g = [
    [-0.3, 1.6, -1.2],
    [0.35, 1.3, -1.2],
  ];
  const s2 = Z.panelBegin(0.9, PL, [0.1, 1.1, -0.2], [0.4, 1.2, -0.3], {
    grabA: g[0],
    grabB: g[1],
  });
  const r2 = Z.panelResize(s2, [0.2, 1.1, -0.2], [0.5, 1.2, -0.3]);
  within(Z.panelMap(s2, r2, g[0]), [-0.2, 1.6, -1.2]);
  within(Z.panelMap(s2, r2, g[1]), [0.45, 1.3, -1.2]);
});

test('one hand above the other keeps the yaw; the hard limits clamp and say so; a tilted panel keeps its tilt', () => {
  const st = Z.panelBegin(0.9, PL, [0, 1.3, -1.1], [0, 1.7, -1.1]);
  const r = Z.panelResize(st, [0, 1.1, -1.1], [0, 1.9, -1.1]);
  assert.equal(r.yaw, 0);
  near(r.width, 1.8);
  const big = Z.panelResize(
    Z.panelBegin(0.9, PL, [-0.15, 1.45, -1.1], [0.15, 1.45, -1.1]),
    [-5, 1.45, -1.1],
    [5, 1.45, -1.1],
  );
  assert.equal(big.width, Z.PANEL.maxW);
  assert.equal(big.limit, 'max');
  const small = Z.panelResize(
    Z.panelBegin(0.9, PL, [-0.15, 1.45, -1.1], [0.15, 1.45, -1.1]),
    [0, 1.45, -1.1],
    [0.01, 1.45, -1.1],
  );
  assert.equal(small.width, Z.PANEL.minW);
  assert.equal(small.limit, 'min');
  // the menu's own limits
  const menu = Z.panelResize(
    Z.panelBegin(0.8, PL, [-0.15, 1.45, -1.1], [0.15, 1.45, -1.1], {
      minW: 0.3,
      maxW: 1.6,
      aspect: 0.875,
    }),
    [-1, 1.45, -1.1],
    [1, 1.45, -1.1],
  );
  assert.equal(menu.width, 1.6);
  near(menu.height, 1.4);
  // pitched 20 degrees: the hands apart along its right edge keep the pitch, the points exact
  const p = (20 * Math.PI) / 180,
    tilt = { pos: [0, 1.5, -1.2], rot: [Math.sin(-p / 2), 0, 0, Math.cos(-p / 2)] };
  const a0 = [-0.15, 1.5, -1.2],
    b0 = [0.15, 1.5, -1.2];
  const s2 = Z.panelBegin(0.9, tilt, a0, b0);
  const a = [-0.3, 1.5, -1.2],
    b = [0.3, 1.5, -1.2];
  const r2 = Z.panelResize(s2, a, b);
  assert.deepEqual(
    r2.rot.map((x) => Math.round(x * 1e4) / 1e4),
    tilt.rot.map((x) => Math.round(x * 1e4) / 1e4),
  );
  within(Z.panelMap(s2, r2, a0), a);
  within(Z.panelMap(s2, r2, b0), b);
});

test('the sphere uses the same solve: continuity at the grab, scale and carry exact', () => {
  for (const [a, b] of [
    [
      [-0.1, 1.4, -0.6],
      [0.1, 1.4, -0.6],
    ],
    [
      [-1, 0.5, 0],
      [0.4, 2, -3],
    ],
  ]) {
    const st = Z.begin(1.7, [0.2, 1.4, -1.3], a, b);
    const r = Z.twoHandScale(st, a, b);
    assert.equal(r.scale, 1.7);
    within(r.centre, [0.2, 1.4, -1.3], 1e-4);
  }
});

test('a sphere scaled by two hands turns with them: both grabbed points stay at the hands', () => {
  const c = [0, 1.4, -1.2],
    a0 = [-0.2, 1.4, -0.9],
    b0 = [0.25, 1.5, -0.95];
  const local = (p) => [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
  for (const deg of [0, 25, -60]) {
    for (const k of [1, 2, 0.5]) {
      const st = Z.begin(1, c, a0, b0);
      const m = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2, (a0[2] + b0[2]) / 2];
      const t = (deg * Math.PI) / 180;
      const tr = (v) => {
        const d = [v[0] - m[0], v[1] - m[1], v[2] - m[2]].map((x) => x * k);
        return [
          m[0] + d[0] * Math.cos(t) + d[2] * Math.sin(t),
          m[1] + d[1],
          m[2] - d[0] * Math.sin(t) + d[2] * Math.cos(t),
        ];
      };
      const a = tr(a0),
        b = tr(b0);
      const r = Z.twoHandScale(st, a, b);
      near(r.scale, k);
      // the sphere point that was under each hand: rotate by the yaw, scale, add the centre
      for (const [h0, h] of [
        [a0, a],
        [b0, b],
      ]) {
        const l = local(h0),
          y = r.yaw;
        const p = [
          r.centre[0] + (l[0] * Math.cos(y) + l[2] * Math.sin(y)) * r.scale,
          r.centre[1] + l[1] * r.scale,
          r.centre[2] + (-l[0] * Math.sin(y) + l[2] * Math.cos(y)) * r.scale,
        ];
        within(p, h);
      }
    }
  }
});

test('a bigger panel is rasterised at more pixels (sharp text), in steps, capped', () => {
  assert.equal(Z.panelPx(2560, 0.9), 2560);
  assert.equal(Z.panelPx(2560, 0.5), 2560); // never below the base
  assert.equal(Z.panelPx(2560, 1.2), 3584);
  assert.equal(Z.panelPx(2560, 2.4), Z.PANEL.pxMax);
  assert.equal(Z.panelPx(1536, 1.8), 3072);
});

// two hands turn a sphere freely in 3D and scale it
const qr3 = (q, v) => {
  const [x, y, z, w] = q,
    tx = 2 * (y * v[2] - z * v[1]),
    ty = 2 * (z * v[0] - x * v[2]),
    tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
};
const qAxis = (ax, deg) => {
  const a = (deg * Math.PI) / 360;
  return [ax[0] * Math.sin(a), ax[1] * Math.sin(a), ax[2] * Math.sin(a), Math.cos(a)];
};
test('arms turned 90 degrees at a constant distance turn the sphere 90 degrees with scale 1; the grab is continuous', () => {
  const c = [0, 1.4, -1.2],
    L = [-0.3, 1.4, -1.2],
    R = [0.3, 1.4, -1.2];
  const st = Z.beginRot(1, c, L, R);
  const r0 = Z.twoHandRotScale(st, L, R);
  near(r0.scale, 1, 1e-9);
  near(r0.angle, 0, 1e-6);
  assert.deepEqual(r0.centre, c);
  // the line between the hands turns from horizontal (x) to vertical (y) about the centre: a 90 degree turn about z, no size change
  const r = Z.twoHandRotScale(st, [0, 1.1, -1.2], [0, 1.7, -1.2]);
  near(r.scale, 1, 1e-6);
  near(r.angle, 90, 1e-3);
  const x = qr3(r.q, [1, 0, 0]);
  near(x[0], 0, 1e-6);
  near(x[1], 1, 1e-6);
  near(x[2], 0, 1e-6);
  near(r.centre[0], 0);
  near(r.centre[1], 1.4);
  near(r.centre[2], -1.2);
  // a turn in depth (about y) and a tilt in one: the grabbed points stay at the hands (the centre is their midpoint here)
  const r2 = Z.twoHandRotScale(st, [-0.2, 1.3, -1.0], [0.2, 1.5, -1.4]);
  near(r2.scale, Math.hypot(0.4, 0.2, 0.4) / 0.6, 1e-4);
  const u = qr3(r2.q, [1, 0, 0]),
    want = [0.4, 0.2, -0.4].map((v) => v / Math.hypot(0.4, 0.2, 0.4));
  for (let i = 0; i < 3; i++) near(u[i], want[i], 1e-5);
});
test('hand distance x2 with no turn = scale 2 and no rotation; clamps; the controllers twisting together roll it about the line', () => {
  const c = [0.2, 1.5, -1],
    L = [-0.1, 1.5, -0.8],
    R = [0.3, 1.5, -0.8];
  const st = Z.beginRot(1.5, c, L, R, [0, 0, 0, 1], [0, 0, 0, 1]);
  const r = Z.twoHandRotScale(st, [-0.3, 1.5, -0.8], [0.5, 1.5, -0.8], [0, 0, 0, 1], [0, 0, 0, 1]);
  near(r.scale, 3, 1e-6);
  near(r.angle, 0, 1e-6);
  // the sphere point under the hands' midpoint stays there: the centre 0.2 m behind it goes 0.4 m behind
  near(r.centre[2], -0.8 - 0.4);
  near(r.centre[0], 0.3);
  assert.equal(Z.twoHandRotScale(st, [-40, 1.5, -0.8], [40, 1.5, -0.8]).limit, 'max');
  // both controllers turn 30 degrees about the line (x): the sphere rolls 30 degrees about x; one only: half
  const t30 = qAxis([1, 0, 0], 30);
  const roll = Z.twoHandRotScale(st, L, R, t30, t30);
  near(roll.angle, 30, 1e-3);
  near(roll.scale, 1.5, 1e-9);
  const y = qr3(roll.q, [0, 1, 0]);
  near(y[1], Math.cos(Math.PI / 6), 1e-5);
  near(y[2], Math.sin(Math.PI / 6), 1e-5);
  near(Z.twoHandRotScale(st, L, R, t30, [0, 0, 0, 1]).angle, 15, 1e-3);
  // a twist about another axis is no roll (the swing of a controller does not turn the sphere)
  near(Z.twoHandRotScale(st, L, R, qAxis([0, 1, 0], 40), qAxis([0, 1, 0], 40)).angle, 0, 1e-3);
});
test('the per-frame delta composes back to the total; hands that nearly touch keep the last line', () => {
  const st = Z.beginRot(1, [0, 1.4, -1], [-0.2, 1.4, -1], [0.2, 1.4, -1]);
  let q = [0, 0, 0, 1],
    acc = [0, 0, 0, 1];
  for (let i = 1; i <= 30; i++) {
    const a = (i * 3 * Math.PI) / 180;
    const r = Z.twoHandRotScale(
      st,
      [-0.2 * Math.cos(a), 1.4 - 0.2 * Math.sin(a), -1],
      [0.2 * Math.cos(a), 1.4 + 0.2 * Math.sin(a), -1],
    );
    const d = Z.rotDelta(q, r.q);
    const [x, y, z, w] = d,
      [X, Y, Zz, W] = acc;
    acc = [
      w * X + x * W + y * Zz - z * Y,
      w * Y - x * Zz + y * W + z * X,
      w * Zz + x * Y - y * X + z * W,
      w * W - x * X - y * Y - z * Zz,
    ];
    q = r.q;
  }
  near(Z.twoHandRotScale(st, [0, 1.4, -1], [0.001, 1.4, -1]).angle, 90, 1e-3);
  const v = qr3(acc, [1, 0, 0]);
  near(v[0], 0, 1e-5);
  near(v[1], 1, 1e-5);
});

// chats and the menu resize by the rays' hits on the panel's fixed plane
const rayTo = (o, t) => ({ origin: o, dir: [t[0] - o[0], t[1] - o[1], t[2] - o[2]] });
const yawQ = (deg) => {
  const a = (deg * Math.PI) / 360;
  return [0, Math.sin(a), 0, Math.cos(a)];
};
test('ray-plane resize: nothing moves at the grab, for hands and rays anywhere, straight or turned panels', () => {
  for (const rot of [[0, 0, 0, 1], yawQ(35), yawQ(-70)]) {
    const place = { pos: [0.2, 1.5, -1.1], rot };
    const R = qr3(rot, [1, 0, 0]),
      U = qr3(rot, [0, 1, 0]),
      N = qr3(rot, [0, 0, 1]);
    const on = (x, y) => [0, 1, 2].map((i) => place.pos[i] + R[i] * x + U[i] * y);
    const front = (x, y, d) => on(x, y).map((v, i) => v + N[i] * d);
    for (const [oa, ob] of [
      [front(-0.2, -0.2, 1.1), front(0.1, -0.3, 0.9)],
      [front(-0.9, -0.6, 1.5), front(0.9, 0.5, 1.1)],
      [front(-0.1, 0, 0.15), front(0.2, -0.1, 0.4)],
    ]) {
      const ra = rayTo(oa, on(-0.3, -0.4)),
        rb = rayTo(ob, on(0.25, -0.45));
      const st = Z.rayBegin(0.9, place, ra, rb);
      assert.ok(st, 'the rays meet the plane');
      const r = Z.rayResize(st, ra, rb);
      for (let i = 0; i < 3; i++) near(r.centre[i], place.pos[i], 1e-4);
      near(r.width, 0.9, 1e-6);
      assert.deepEqual(
        r.rot,
        rot.map((x) => Math.round(x * 1e4) / 1e4),
      );
    }
  }
});
test('ray-plane resize: controllers that only turn: rays moved together translate by the hit-midpoint shift; spread 2x = scale 2 about the midpoint; the bottom edge example', () => {
  const place = { pos: [0, 1.5, -1], rot: [0, 0, 0, 1] }; // 0.9 wide, 1.125 high: bottom edge at y = 1.5 - 0.5625
  const o = [-0.15, 1.4, 0],
    ob = [0.15, 1.3, 0.1],
    by = 1.5 - 0.5625; // the hands stay where they are (only turned)
  const ra = rayTo(o, [-0.45, by, -1]),
    rb = rayTo(ob, [0.45, by, -1]); // the bottom-left and bottom-right corners
  const st = Z.rayBegin(0.9, place, ra, rb);
  // the rays move together 0.2 right, 0.1 up on the plane: the panel moves exactly so, same size
  const t = Z.rayResize(st, rayTo(o, [-0.25, by + 0.1, -1]), rayTo(ob, [0.65, by + 0.1, -1]));
  near(t.width, 0.9, 1e-6);
  near(t.centre[0], 0.2, 1e-4);
  near(t.centre[1], 1.6, 1e-4);
  near(t.centre[2], -1, 1e-6);
  // spread to 2x about the same midpoint: scale 2, the bottom-edge midpoint (0, by) stays put
  const s = Z.rayResize(st, rayTo(o, [-0.9, by, -1]), rayTo(ob, [0.9, by, -1]));
  near(s.width, 1.8, 1e-4);
  near(s.height, 2.25, 1e-4);
  near(s.centre[1] - s.height / 2, by, 1e-4);
  near(s.centre[0], 0, 1e-4);
  // anything the rays do (hands in place): the middle of the bottom edge is at the midpoint of the hits
  const h1 = [-0.3, by + 0.4, -1],
    h2 = [0.7, by + 0.1, -1];
  const any = Z.rayResize(st, rayTo(o, h1), rayTo(ob, h2));
  const mid = Z.rayMap(st, any, [0, -0.5625]);
  near(mid[0], 0.2, 1e-4);
  near(mid[1], by + 0.25, 1e-4);
  near(mid[2], -1, 1e-6);
  near(any.centre[2], -1, 1e-6, 'hands that stay: the plane stays');
  // the limits clamp the scale only; a grazing ray keeps its last hit
  assert.equal(Z.rayResize(st, rayTo(o, [-5, by, -1]), rayTo(ob, [5, by, -1])).limit, 'max');
  const last = Z.rayResize(st, rayTo(o, [-0.45, by, -1]), rayTo(ob, [0.45, by, -1]));
  const graze = Z.rayResize(st, { origin: o, dir: [1, 0, 0] }, rayTo(ob, [0.45, by, -1]));
  assert.deepEqual(graze.centre, last.centre);
  // a grazing or backward ray at the grab is refused
  assert.equal(Z.rayBegin(0.9, place, { origin: o, dir: [1, 0, 0.01] }, rb), null);
  assert.equal(Z.rayBegin(0.9, place, { origin: o, dir: [0, 0, 1] }, rb), null);
});

// the panel follows the hands in yaw; the grab points travel with it
const yawPt = (p, c, a) => {
  const x = p[0] - c[0],
    z = p[2] - c[2];
  return [c[0] + x * Math.cos(a) + z * Math.sin(a), p[1], c[2] - x * Math.sin(a) + z * Math.cos(a)];
};
const yawDir = (d, a) => [
  d[0] * Math.cos(a) + d[2] * Math.sin(a),
  d[1],
  -d[0] * Math.sin(a) + d[2] * Math.cos(a),
];
const hdist = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
test('two-ray resize: the user turns 90 degrees with both grips: the panel yaws 90 about the user, hand-to-grab distances and size kept', () => {
  const place = { pos: [0.1, 1.45, -1.2], rot: yawQ(10) };
  const user = [0, 1.6, 0];
  const oa = [-0.2, 1.25, -0.35],
    ob = [0.25, 1.3, -0.3];
  const ra = rayTo(oa, [-0.2, 1.3, -1.2]),
    rb = rayTo(ob, [0.35, 1.2, -1.25]);
  const st = Z.rayBegin(0.9, place, ra, rb);
  assert.ok(st);
  const r0 = Z.rayResize(st, ra, rb);
  const g0 = r0.grab;
  for (let i = 0; i < 3; i++) near(r0.centre[i], place.pos[i], 1e-4); // zero jump at the grab
  for (const deg of [30, 90, 180, -90]) {
    const a = (deg * Math.PI) / 180;
    const turn = (r) => ({ origin: yawPt(r.origin, user, a), dir: yawDir(r.dir, a) });
    const r = Z.rayResize(st, turn(ra), turn(rb));
    near(r.width, 0.9, 1e-4);
    near(r.yaw, Math.atan2(Math.sin(a), Math.cos(a)), 1e-4);
    const want = yawPt(place.pos, user, a);
    for (let i = 0; i < 3; i++) near(r.centre[i], want[i], 1e-3);
    // each hand keeps its horizontal distance to its grab point, which moved with the panel
    near(hdist(yawPt(oa, user, a), r.grab[0]), hdist(oa, g0[0]), 1e-3);
    near(hdist(yawPt(ob, user, a), r.grab[1]), hdist(ob, g0[1]), 1e-3);
    for (let i = 0; i < 3; i++) near(r.grab[0][i], yawPt(g0[0], user, a)[i], 1e-3);
  }
  // both hands raised 0.2 m: the panel rises 0.2 m
  const up = (r) => ({ origin: [r.origin[0], r.origin[1] + 0.2, r.origin[2]], dir: r.dir });
  const u = Z.rayResize(st, up(ra), up(rb));
  near(u.centre[1], place.pos[1] + 0.2, 1e-4);
  near(u.width, 0.9, 1e-4);
});
test('two-ray resize: the grab points stay at the same panel-local spot through scale and yaw; scale is the hit-distance ratio', () => {
  const place = { pos: [0, 1.5, -1], rot: [0, 0, 0, 1] };
  const oa = [-0.15, 1.4, 0],
    ob = [0.15, 1.3, 0.1],
    by = 1.5 - 0.5625;
  const st = Z.rayBegin(0.9, place, rayTo(oa, [-0.45, by, -1]), rayTo(ob, [0.45, by, -1]));
  const s = Z.rayResize(st, rayTo(oa, [-0.9, by, -1]), rayTo(ob, [0.9, by, -1]));
  near(s.width, 1.8, 1e-4);
  // the grabbed corners are still the panel's bottom corners
  const R = qr3(s.rot, [1, 0, 0]),
    U = qr3(s.rot, [0, 1, 0]);
  const corner = (sx) =>
    [0, 1, 2].map((i) => s.centre[i] + (R[i] * sx * s.width) / 2 - (U[i] * s.height) / 2);
  for (let i = 0; i < 3; i++) {
    near(s.grab[0][i], corner(-1)[i], 1e-3);
    near(s.grab[1][i], corner(1)[i], 1e-3);
  }
  // and the hits are exactly there (the rays point at them)
  near(s.grab[0][0], -0.9, 1e-3);
  near(s.grab[1][0], 0.9, 1e-3);
});
