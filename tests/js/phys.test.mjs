// zero gravity with viscosity. No DOM; node:test.
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../../src/orberad_xr/static/fleet/phys.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('a released body coasts and slows exponentially (viscous drag)', () => {
  const b = P.body('a', [0, 1, -2], { r: 0.3 });
  b.k = 0; // no spring: pure drag
  P.kick(b, [1, 0, 0], 5);
  P.step(0.1, [b]);
  const v1 = b.v[0];
  assert.ok(Math.abs(v1 - Math.exp(-P.PHYS.drag * 0.1)) < 1e-9, `${v1}`);
  const b2 = P.body('b', [0, 1, -2], { r: 0.3 });
  b2.k = 0;
  P.kick(b2, [1, 0, 0], 5);
  P.step(0.5, [b2]);
  assert.ok(
    Math.abs(b2.v[0] - Math.exp(-P.PHYS.drag * 0.1)) < 1e-9,
    'a long hitch integrates at most 0.1 s',
  );
  let x = b.p[0];
  for (let i = 0; i < 300; i++) P.step(1 / 90, [b]);
  assert.ok(b.p[0] > x && b.p[0] < 1 / P.PHYS.drag + 1e-6, `travel ${b.p[0]}`); // total coast = v0 / drag
});

test('a pushed body drifts back to its home slot slowly; a pulled one arrives in about a second', () => {
  const home = P.body('h', [0, 1, -2], { r: 0.3 });
  home.p[0] = 0.5;
  home.sleep = false;
  for (let i = 0; i < 90; i++) P.step(1 / 90, [home]);
  assert.ok(home.p[0] > 0.2, `still drifting back after 1 s: ${home.p[0]}`);
  for (let i = 0; i < 90 * 24; i++) P.step(1 / 90, [home]);
  assert.ok(Math.abs(home.p[0]) < 0.01, `back home: ${home.p[0]}`);
  const pulled = P.body('p', [0, 1.5, -2.5], { r: 0.2 });
  P.setTarget(pulled, [0, 1.3, -0.85], P.PHYS.pulled);
  for (let i = 0; i < 90 * 2; i++) P.step(1 / 90, [pulled]);
  assert.ok(dist(pulled.p, [0, 1.3, -0.85]) < 0.05, `arrived: ${pulled.p}`);
});

test('energy never grows without a hand (72 / 90 / 120 Hz, collisions included)', () => {
  for (const hz of [72, 90, 120]) {
    const bodies = [];
    for (let i = 0; i < 12; i++) {
      const b = P.body('b' + i, [(i % 4) * 0.5, 1 + Math.floor(i / 4) * 0.5, -2], { r: 0.3 });
      P.kick(b, [Math.sin(i) * 2, Math.cos(i * 1.3) * 2, Math.sin(i * 0.7)], 3);
      bodies.push(b);
    }
    let e = P.energy(bodies);
    for (let i = 0; i < hz * 5; i++) {
      P.step(1 / hz, bodies);
      const e2 = P.energy(bodies);
      assert.ok(e2 <= e * (1 + 1e-6) + 1e-9, `${hz} Hz step ${i}: ${e} -> ${e2}`);
      e = e2;
    }
  }
});

test('soft collisions: thrown spheres do not end overlapping; low restitution; layers do not collide', () => {
  const a = P.body('a', [-0.5, 1.5, -2], { r: 0.3 }),
    b = P.body('b', [0.5, 1.5, -2], { r: 0.3 });
  a.k = 0;
  b.k = 0;
  P.kick(a, [2, 0, 0]);
  P.kick(b, [-2, 0, 0]);
  let minD = Infinity;
  for (let i = 0; i < 180; i++) {
    P.step(1 / 90, [a, b]);
    minD = Math.min(minD, dist(a.p, b.p));
  }
  assert.ok(minD >= 0.6 - 0.02, `overlapped: ${minD}`);
  assert.ok(Math.abs(a.v[0]) < 0.5 && Math.abs(b.v[0]) < 0.5, 'little bounce');
  const c = P.body('c', [0, 1.5, -2], { r: 0.3, layer: 1 }),
    d = P.body('d', [0.1, 1.5, -2], { r: 0.3 });
  c.sleep = d.sleep = false;
  P.step(1 / 90, [c, d]);
  assert.ok(dist(c.p, d.p) < 0.2, 'different layers pass through each other');
});

test('a held body is kinematic: others bounce off it, it does not move', () => {
  const h = P.body('h', [0, 1.5, -2], { r: 0.3 }),
    o = P.body('o', [0.7, 1.5, -2], { r: 0.3 });
  h.held = true;
  o.k = 0;
  P.kick(o, [-2, 0, 0]);
  for (let i = 0; i < 90; i++) P.step(1 / 90, [h, o]);
  assert.deepEqual(h.p, [0, 1.5, -2]);
  assert.ok(dist(h.p, o.p) >= 0.6 - 0.02);
});

test('deterministic, bounded speed, sleeps at rest, and 60 bodies cost well under 0.3 ms a frame', () => {
  const mk = () =>
    Array.from({ length: 60 }, (_, i) => {
      const b = P.body('b' + i, [(i % 8) * 0.7, 1 + Math.floor(i / 8) * 0.7, -2.5], { r: 0.3 });
      P.kick(b, [Math.sin(i) * 9, 0, 0], 9);
      return b;
    });
  const A = mk(),
    B = mk();
  for (let i = 0; i < 200; i++) {
    P.step(1 / 90, A);
    P.step(1 / 90, B);
  }
  assert.deepEqual(
    A.map((b) => b.p),
    B.map((b) => b.p),
  );
  for (const b of A) assert.ok(Math.hypot(...b.v) <= P.PHYS.vMax + 1e-9);
  const C = mk();
  for (let i = 0; i < 20; i++) P.step(1 / 90, C);
  const t0 = performance.now();
  const N = 400;
  for (let i = 0; i < N; i++) P.step(1 / 90, C);
  const ms = (performance.now() - t0) / N;
  assert.ok(ms < 0.3, `${ms} ms per frame`);
  console.log(`phys: 60 bodies, ${ms.toFixed(4)} ms per 90 Hz frame`);
  const s = P.body('s', [0, 1, -2], { r: 0.2 });
  s.p[0] += 0.01;
  s.sleep = false;
  for (let i = 0; i < 90 * 20; i++) P.step(1 / 90, [s]);
  assert.equal(s.sleep, true);
  assert.equal(P.step(1 / 90, [s]), false, 'nothing awake: no work');
});

test('a thrown (free) body flies away and STAYS: no spring brings it back after 5 s; it settles once; anchor holds it there', () => {
  const home = [0, 1.5, -2.5];
  const b = P.body('g', home, { r: 0.3 });
  P.release(b, [0, 0, -3]); // thrown away from the user
  let settledAt = null;
  for (let i = 0; i < 90 * 5; i++) {
    P.step(1 / 90, [b]);
    if (b.settled && settledAt == null) settledAt = i / 90;
  }
  const flown = home[2] - b.p[2];
  assert.ok(flown > 1.1, `it flew ${flown} m away`);
  assert.ok(
    Math.abs(flown - 3 / P.PHYS.drag) < 0.03,
    `travel = v0 / drag (less the stop under the settle speed): ${flown}`,
  );
  assert.ok(settledAt != null && settledAt < 2, `settled at ${settledAt} s`);
  const at5 = b.p.slice();
  for (let i = 0; i < 90 * 10; i++) P.step(1 / 90, [b]);
  assert.ok(dist(b.p, at5) < 1e-6, 'still where it landed 10 s later');
  // the throw speed is capped at freeMax, not at the old 2.5 m/s
  const c = P.body('c', home, { r: 0.3 });
  P.release(c, [0, 0, -9]);
  assert.ok(Math.abs(Math.hypot(...c.v) - P.PHYS.freeMax) < 1e-9);
  // its saved place arrives: anchored there, a nudge springs back to it, not to the old home
  P.anchor(b, at5);
  b.p[0] += 0.3;
  b.sleep = false;
  for (let i = 0; i < 90 * 30; i++) P.step(1 / 90, [b]);
  assert.ok(dist(b.p, at5) < 0.01, `held at the landing place: ${b.p}`);
  // a let-go with a still hand is settled at once where it is
  const d = P.body('d', home, { r: 0.3 });
  d.p[0] = 0.7;
  P.release(d, [0, 0, 0]);
  P.step(1 / 90, [d]);
  assert.equal(d.settled, true);
  assert.ok(Math.abs(d.p[0] - 0.7) < 1e-9);
});

// these two tests pin the launch speed as it was (throwForce 1); the new throwForce 1.25 is tested below
describe('launch speed tests (throwForce 1)', () => {
  before(() => {
    P.PHYS.throwForce = 1;
  });
  after(() => {
    P.PHYS.throwForce = 1.25;
  });

  // a deliberate throw (fast AND away from the user) flies a parabola under the scaled g for most of its way;
  // the soft brake starts only well inside the far region; slower, sideways or toward-the-user releases coast in zero-g
  test('a fast outward release near the user is a throw on a visible parabola that brakes well inside the far region', () => {
    const eye = [0, 1.6, 0],
      dt = 1 / 90,
      g = (P.PHYS.throwG * P.PHYS.throwGScale) / P.PHYS.flightScale ** 2; // slowed
    assert.ok(P.PHYS.throwGScale < 1 && P.PHYS.throwSpeed >= 2 && P.PHYS.throwSpeed <= 3);
    const b = P.body('g', [0.1, 1.3, -0.6], { r: 0.2 });
    assert.equal(P.fling(b, [0, 1.5, -3.4], { eye, farR: 2, floorY: 0.3 }), 'throw');
    const ys = [],
      zs = [],
      path = [b.p.slice()];
    let t = 0;
    while (b.flight && !b.flight.braking) {
      ys.push(b.p[1]);
      zs.push(b.p[2]);
      P.step(dt, [b]);
      t += dt;
      path.push(b.p.slice());
    }
    assert.ok(ys.length > 40, ys.length);
    for (let i = 1; i + 1 < ys.length; i++) {
      assert.ok(
        Math.abs(ys[i + 1] - 2 * ys[i] + ys[i - 1] + g * dt * dt) < 1e-9,
        'constant (scaled) g',
      );
      assert.ok(Math.abs(zs[i + 1] - 2 * zs[i] + zs[i - 1]) < 1e-9, 'constant horizontal speed');
    }
    // it rose and is coming down: a visible arc, not a straight dart
    const top = Math.max(...ys);
    assert.ok(top - ys[0] > 0.15, 'apex ' + (top - ys[0]));
    assert.equal(b.flight.why, 'far');
    const dIn = Math.hypot(b.p[0] - eye[0], b.p[1] - eye[1], b.p[2] - eye[2]);
    assert.ok(
      dIn >= 2 + P.PHYS.throwBrakeIn - 0.05,
      'the brake starts inside the far region, not on approach: ' + dIn,
    );
    const arcLen = path.reduce(
      (acc, q, i) =>
        i
          ? acc + Math.hypot(q[0] - path[i - 1][0], q[1] - path[i - 1][1], q[2] - path[i - 1][2])
          : 0,
      0,
    );
    let brakeLen = 0,
      last = b.p.slice();
    while (b.flight && t < 8) {
      P.step(dt, [b]);
      t += dt;
      brakeLen += Math.hypot(b.p[0] - last[0], b.p[1] - last[1], b.p[2] - last[2]);
      last = b.p.slice();
    }
    assert.equal(b.flight, null);
    assert.ok(b.free && b.settled);
    assert.ok(
      arcLen / (arcLen + brakeLen) > 0.55,
      'the parabola is most of the flight (the brake starts throwBrakeIn inside the region): ' +
        arcLen.toFixed(2) +
        ' + ' +
        brakeLen.toFixed(2),
    );
    const rest = b.p.slice();
    for (let i = 0; i < 900; i++) P.step(dt, [b]);
    assert.ok(
      Math.hypot(b.p[0] - rest[0], b.p[1] - rest[1], b.p[2] - rest[2]) < 1e-6,
      'zero-g there: it stays (no spring back, no fall)',
    );
  });

  test('the user space is zero-g: below the throw speed, sideways or toward the user = a coast; far releases coast; the floor stops a throw', () => {
    const eye = [0, 1.6, 0],
      T = P.PHYS.throwSpeed;
    const coastStill = (b, v) => {
      assert.equal(P.fling(b, v, { eye, farR: 2 }), 'coast');
      const y = b.p[1];
      for (let i = 0; i < 300; i++) P.step(1 / 90, [b]);
      assert.ok(Math.abs(b.p[1] - y) < 1e-9, 'no gravity');
    };
    coastStill(P.body('s', [0, 1.4, -0.8]), [0.6, 0, 0]); // a nudge
    coastStill(P.body('j', [0, 1.4, -0.8]), [0, 0, -(T - 0.1)]); // just under the threshold, outward
    coastStill(P.body('t', [0, 1.4, -0.8]), [0, 0, T + 1]); // a fast flick TOWARD the user
    coastStill(P.body('w', [0, 1.4, -0.8]), [T + 1, 0, 0]); // fast but sideways
    assert.equal(
      P.fling(P.body('o', [0, 1.4, -0.8]), [0, 0.3, -(T + 0.1)], { eye, farR: 2 }),
      'throw',
    ); // just over, outward
    assert.equal(P.releaseKind([0, 1.4, -0.8], [0, 0, T + 1], { eye, farR: 2 }).why, 'toward');
    // a ray (trigger) drag never throws, however fast
    assert.equal(
      P.fling(P.body('r', [0, 1.4, -0.8]), [0, 0, -3.5], { eye, farR: 2, ray: true }),
      'coast',
    );
    const far = P.body('f', [0, 1.6, -2.5]);
    assert.equal(P.fling(far, [0, 0, -3], { eye, farR: 2 }), 'coast');
    for (let i = 0; i < 300; i++) P.step(1 / 90, [far]);
    assert.ok(
      Math.abs(far.p[1] - 1.6) < 1e-9 && Math.abs(far.p[2] - (-2.5 - 3 / P.PHYS.drag)) < 0.03,
      far.p,
    );
    const down = P.body('d', [0, 1.2, -0.5], { r: 0.2 });
    assert.equal(P.fling(down, [0, -1.2, -3], { eye, farR: 2, floorY: 0.3 }), 'throw');
    let t = 0;
    while (down.flight && t < 5) {
      P.step(1 / 90, [down]);
      t += 1 / 90;
      assert.ok(down.p[1] >= 0.3 - 1e-9, down.p[1]);
    }
    assert.ok(!down.flight && down.settled && Math.abs(down.p[1] - 0.3) < 1e-6, down.p);
    // a throw is capped at freeMax
    const fast = P.body('x', [0, 1.4, -0.5]);
    P.fling(fast, [0, 0, -20], { eye, farR: 2 });
    assert.ok(Math.hypot(...fast.v) <= P.PHYS.freeMax + 1e-9);
  });
});

test('the force amplifier multiplies grip releases, never a ray drag', () => {
  const eye = [0, 1.6, 0];
  const a = P.body('a', [0, 1.4, -0.8]),
    r = P.body('r', [0, 1.4, -0.8]);
  P.fling(a, [0.4, 0, 0], { eye, farR: 2, P: { ...P.PHYS, forceAmp: 2 } });
  P.fling(r, [0.4, 0, 0], { eye, farR: 2, P: { ...P.PHYS, forceAmp: 2 }, ray: true });
  // both then go through the response curve and the slow-down
  const out = (s) => P.responseSpeed(s) / P.PHYS.flightScale;
  assert.ok(Math.abs(a.v[0] - out(0.8)) < 1e-9 && Math.abs(r.v[0] - out(0.4)) < 1e-9, [a.v, r.v]);
  // amplified over the threshold, outward: a throw
  assert.equal(
    P.fling(P.body('b', [0, 1.4, -0.8]), [0, 0, -1.5], {
      eye,
      farR: 2,
      P: { ...P.PHYS, forceAmp: 2 },
    }),
    'throw',
  );
});

test('throwForce multiplies the throw launch velocity and its cap; releaseKind and the coast branch are untouched', () => {
  assert.equal(P.PHYS.throwForce, 1.25);
  const eye = [0, 1.6, 0];
  const flight = (tf) => {
    const b = P.body('t', [0, 1.4, -0.8], { r: 0.2 });
    assert.equal(
      P.fling(b, [0, 0, -3], { eye, farR: 5, near: true, P: { ...P.PHYS, throwForce: tf } }),
      'throw',
    );
    const p0 = b.p.slice();
    for (let i = 0; i < 36; i++) P.step(1 / 90, [b]); // 0.4 s, well before the brake
    assert.ok(!b.flight || !b.flight.braking, 'still in the free flight');
    return Math.hypot(b.p[0] - p0[0], b.p[2] - p0[2]);
  };
  const d1 = flight(1),
    d15 = flight(1.5);
  assert.ok(
    Math.abs(d15 / d1 - 1.5) < 0.015,
    `1.5x: ${d1.toFixed(4)} vs ${d15.toFixed(4)} (${(d15 / d1).toFixed(4)})`,
  );
  // the throw threshold is decided BEFORE throwForce: 2.2 m/s is still a coast at throwForce 1.5
  for (const tf of [1, 1.5]) {
    assert.equal(
      P.releaseKind([0, 1.4, -0.8], [0, 0, -2.2], {
        eye,
        farR: 5,
        near: true,
        P: { ...P.PHYS, throwForce: tf },
      }).kind,
      'coast',
    );
    const b = P.body('c', [0, 1.4, -0.8], { r: 0.2 });
    assert.equal(
      P.fling(b, [0, 0, -2.2], { eye, farR: 5, near: true, P: { ...P.PHYS, throwForce: tf } }),
      'coast',
    );
  }
  // the coast branch is identical for throwForce 1 and 3
  const coast = (tf) => {
    const b = P.body('c', [0, 1.4, -0.8], { r: 0.2 });
    assert.equal(
      P.fling(b, [1.0, 0, -0.5], { eye, farR: 5, near: true, P: { ...P.PHYS, throwForce: tf } }),
      'coast',
    );
    for (let i = 0; i < 30; i++) P.step(1 / 90, [b]);
    return b;
  };
  const c1 = coast(1),
    c3 = coast(3);
  assert.deepEqual(c1.p, c3.p);
  assert.deepEqual(c1.v, c3.v);
  assert.equal(c1.drag, c3.drag);
});
