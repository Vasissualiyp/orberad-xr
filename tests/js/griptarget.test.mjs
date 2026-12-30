// The agent grab padding and one target for grip and highlight; the throw is a parabola; the stick on a held point. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { grabTarget } from '../../src/orberad_xr/static/input/rules.js';
import { userSpace } from '../../src/orberad_xr/static/math/geom.js';
import * as N from '../../src/orberad_xr/static/math/near.js';
const NN = N;
import * as P from '../../src/orberad_xr/static/fleet/phys.js';
import * as I from '../../src/orberad_xr/static/input/input.js';

// these numbers are a throw at launch x 1; PHYS.throwForce defaults to 1.25
P.PHYS.throwForce = 1;

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const EYE = [0, 1.6, 0];

// ---- the grip target ----------------------------------------------------------------------------------------------------
// a sphere in the user space (centre 0.7 m in front, r 0.3) with two agents (orb r 0.05)
const SPHERE = { kind: 'group', id: 'g', pos: [0, 1.4, -0.7], r: 0.3 };
const A = { kind: 'agent', id: 'a', pos: [0.1, 1.45, -0.75], r: 0.05 };
const B = { kind: 'agent', id: 'b', pos: [-0.12, 1.35, -0.65], r: 0.05 };
const groupOf = (id) => (id === 'a' || id === 'b' ? 'g' : null);
const rayOnA = { kind: 'agent', id: 'a', point: A.pos, dist: 0.5 };
// the shared decision for a hand at `hand` whose ray hits `ray`
// the near candidates as xrctl gives them: the agent the ray points at has its padding
const padded = (cands, ray) =>
  cands.map((c) =>
    c.kind === 'agent' && ray && ray.kind === 'agent' && ray.id === c.id
      ? { ...c, padded: true }
      : c,
  );
const decide = (hand, ray, cands = [SPHERE, A, B]) =>
  grabTarget({ near: N.nearTarget(hand, padded(cands, ray)), rayHit: ray, groupOf });
const off = (p, d) => p.map((x, i) => x + d[i]);

test('one function decides what the grip takes and what is highlighted (table)', () => {
  const K0 = NN.NEAR.agentPadK;
  NN.NEAR.agentPadK = 1e3; // a huge K = the old fixed paddings (the maxima)
  try {
    const pad = N.NEAR.agentPad;
    assert.equal(pad, 0.15);
    const rows = [
      // [what, hand, ray hit, grip {kind, id}, highlighted (hover shown, else the near lock)]
      [
        'ray on agent a, hand outside the sphere and far from a',
        [0.2, 1.2, -0.15],
        rayOnA,
        ['group', 'g'],
        ['group', 'g'],
      ],
      [
        'ray on agent a, hand inside the sphere 0.25 m from a',
        off(A.pos, [0, -0.05 - 0.25 + 0.05, 0.05]),
        rayOnA,
        ['group', 'g'],
        ['group', 'g'],
      ],
      [
        "ray on agent a, hand within a's padding (0.12 m from its orb)",
        off(A.pos, [0, 0, 0.05 + 0.12]),
        rayOnA,
        ['agent', 'a'],
        ['agent', 'a'],
      ],
      [
        "ray on agent a, hand on a's orb",
        off(A.pos, [0, 0, 0.04]),
        rayOnA,
        ['agent', 'a'],
        ['agent', 'a'],
      ],
      [
        "ray on agent a, hand at b's orb",
        off(B.pos, [0, 0, 0.1]),
        rayOnA,
        ['agent', 'b'],
        ['agent', 'b'],
      ],
      [
        "ray on the glass, hand 0.12 m from b's orb (not pointed at: no padding): the sphere",
        off(B.pos, [0, 0, 0.17]),
        { kind: 'group', id: 'g', point: SPHERE.pos },
        ['group', 'g'],
        ['group', 'g'],
      ],
      [
        'ray on the glass, hand outside everything',
        [0.4, 1.1, 0],
        { kind: 'group', id: 'g', point: [0, 1.4, -0.4] },
        ['group', 'g'],
        ['group', 'g'],
      ],
      [
        "no ray hit, hand within a's padding",
        off(A.pos, [0.1, 0, 0]),
        { kind: 'none' },
        ['agent', 'a'],
        ['agent', 'a'],
      ],
      ['nothing', [2, 1, 2], { kind: 'none' }, null, null],
    ];
    for (const [what, hand, ray, grip, shown] of rows) {
      const r = decide(hand, ray);
      assert.deepEqual(
        r.grip ? [r.grip.kind, r.grip.id] : null,
        grip,
        what + ': grip ' + JSON.stringify(r.grip),
      );
      // the highlight: the shown hover, else the near target's lock
      const near = N.nearTarget(hand, padded([SPHERE, A, B], ray));
      const lit =
        r.show && r.show.kind !== 'none'
          ? [r.show.kind, r.show.id]
          : near
            ? [near.kind, near.id]
            : null;
      assert.deepEqual(lit, shown, what + ': highlight ' + JSON.stringify(lit));
      assert.deepEqual(lit, grip, what + ': what you see is what you grab');
    }
  } finally {
    NN.NEAR.agentPadK = K0;
  }
});

test('the agent outside the padding is its sphere for the grip, but the trigger still opens its chat and never moves it', () => {
  const r = decide([0.2, 1.2, -0.15], rayOnA);
  assert.deepEqual([r.hover.kind, r.hover.id, r.hover.agent], ['group', 'g', 'a']);
  const ctx = { head: { pos: EYE, yaw: 0 }, holdDrag: true, triggerDrag: false };
  const hov = (h) =>
    I.step(
      I.initial ? I.initial() : { hover: {}, drag: {} },
      { t: 'hover', hand: 'right', hit: h, ray: { origin: [0.2, 1.2, -0.15], dir: [0, 0, -1] } },
      ctx,
    ).st;
  // trigger: a click on the agent (its chat), held long: still nothing moves
  let st = hov(r.hover);
  st = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, ctx).st;
  let x = I.step(st, { t: 'tup', hand: 'right', now: 120 }, ctx);
  assert.deepEqual(x.fx, [{ fx: 'open-chat', ref: 'a' }]);
  st = hov(r.hover);
  st = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, ctx).st;
  x = I.step(
    st,
    {
      t: 'hover',
      hand: 'right',
      hit: r.hover,
      ray: { origin: [0.2, 1.2, -0.15], dir: [0.05, 0, -1] },
      now: 900,
    },
    ctx,
  );
  assert.ok(!x.fx.some((f) => f.fx === 'drag-start'), JSON.stringify(x.fx));
  // grip: the sphere
  x = I.step(hov(r.hover), { t: 'squeezestart', hand: 'right', now: 0 }, ctx);
  const ds = x.fx.find((f) => f.fx === 'drag-start');
  assert.ok(ds && ds.kind === 'group' && ds.id === 'g', JSON.stringify(x.fx));
});

// ---- the throw ----------------------------------------------------------------------------------------------------------
// a replayed hand throw: 300 ms of 90 Hz samples, the speed ramping from 0 to `vEnd` along `dir` with 1.5 mm of noise per sample
function rampTrace(vEnd, dir, start, seed = 7) {
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647 - 0.5;
  };
  const tr = [],
    n = 27,
    T = n / 90;
  const u = dir.map((x) => x / Math.hypot(...dir));
  for (let i = 0; i <= n; i++) {
    const t = i / 90,
      along = 0.5 * (vEnd / T) * t * t;
    tr.push({ t: t * 1000, p: start.map((x, k) => x + u[k] * along + rnd() * 0.003) });
  }
  return tr;
}
// the far spheres of a usual layout: three on the arc in front at 2.3 .. 2.8 m
const FAR = [
  { pos: [-1.2, 1.5, -2.1], r: 0.35 },
  { pos: [0.2, 1.4, -2.6], r: 0.4 },
  { pos: [1.3, 1.6, -2.2], r: 0.3 },
];

test('the far region is centred on the spheres outside the user space; none: the shell about the eye', () => {
  const R = P.farRegion(EYE, FAR, { rMin: 2, rMax: 3 });
  assert.ok(!R.fallback);
  assert.ok(dist(R.c, [0.1, 1.5, -2.3]) < 1e-9, String(R.c));
  for (const g of FAR) assert.ok(dist(g.pos, R.c) + g.r <= R.R - P.PHYS.regionPad + 1e-9);
  assert.ok(P.regionDepth(R, [0.1, 1.5, -2.3]) > 0, 'the centre is inside');
  assert.ok(P.regionDepth(R, [0.1, 1.5, -1.0]) < 0, 'nearer than the shell distance is outside');
  assert.ok(P.regionDepth(R, [-3, 1.5, 1]) < 0, 'behind the user is outside');
  const F = P.farRegion(EYE, [], { rMin: 2, rMax: 3 });
  assert.ok(F.fallback && F.R === Infinity && F.out === 3.4);
  assert.ok(Math.abs(P.regionDepth(F, [0, 1.6, -2.5]) - 0.5) < 1e-9);
});

test('a replayed noisy ramp throw at 3 / 3.5 / 4 m/s from the hand (user space) flies a true parabola >= 2 m into the region', () => {
  const region = P.farRegion(EYE, FAR, { rMin: 2, rMax: 3 });
  const rows = [];
  for (const vEnd of [3, 3.5, 4]) {
    const start = [0.15, 1.25, -0.45],
      dir = [0, 0.25, -1];
    const tr = rampTrace(vEnd, dir, start);
    const v = N.fitVelocity(tr);
    const sp = Math.hypot(...v);
    assert.ok(
      sp > vEnd * 0.85 && sp < vEnd * 1.15,
      'the fit reads the speed AT the release: ' + sp.toFixed(2) + ' for ' + vEnd,
    );
    const b = P.body('g', tr[tr.length - 1].p, { r: 0.3 });
    // in the user space (the hand holds it), but a real throw
    assert.ok(userSpace(dist(b.p, EYE), 0.3));
    assert.equal(
      P.fling(b, v, { eye: EYE, region, near: true, floorY: 0.4 }),
      'throw',
      'speed ' + sp,
    );
    const ts = P.PHYS.flightScale,
      g = (P.PHYS.throwG * P.PHYS.throwGScale) / ts ** 2;
    const v0 = b.v.slice(),
      p0 = b.p.slice();
    const dt = 1 / 90;
    let t = 0;
    const samples = [];
    while (b.flight && !b.flight.braking) {
      P.step(dt, [b]);
      t += dt;
      samples.push({ t, p: b.p.slice(), v: b.v.slice() });
    }
    // y(t) = y0 + vy t - g t^2 / 2 and x, z linear (no drag) for every sample of the free flight
    for (const s of samples.slice(0, -1)) {
      assert.ok(
        Math.abs(s.p[1] - (p0[1] + v0[1] * s.t - 0.5 * g * s.t * s.t)) < 1e-9,
        'parabolic at t ' + s.t.toFixed(3),
      );
      assert.ok(
        Math.abs(s.p[0] - (p0[0] + v0[0] * s.t)) < 1e-9 &&
          Math.abs(s.p[2] - (p0[2] + v0[2] * s.t)) < 1e-9,
        'no drag at t ' + s.t.toFixed(3),
      );
    }
    assert.ok(samples.length > 30, 'a visible flight: ' + samples.length);
    // the brake starts only inside the far region (never short)
    assert.ok(
      P.regionDepth(region, b.p) >= P.PHYS.throwBrakeIn - 0.05,
      'brake inside: ' + P.regionDepth(region, b.p).toFixed(2) + ' ' + b.flight.why,
    );
    while (b.flight && t < 10) {
      P.step(dt, [b]);
      t += dt;
    }
    assert.equal(b.flight, null);
    const len = Math.hypot(b.p[0] - p0[0], b.p[2] - p0[2]);
    assert.ok(len >= 2, 'flight length ' + len.toFixed(2) + ' m at ' + vEnd + ' m/s');
    assert.ok(P.regionDepth(region, b.p) >= 0, 'it lands in the far region');
    assert.ok(dist(b.p, EYE) <= region.out + 1e-6, 'capped to the region');
    rows.push([vEnd, sp, len, samples.length * dt, dist(b.p, EYE)]);
  }
  console.log(
    '# throw replay (release m/s, fitted, length m, parabola s, landing from eye m): ' +
      rows.map((r) => r.map((x) => x.toFixed(2)).join(' / ')).join('; '),
  );
});

test('a straight fit read the 3 m/s ramp as ~2.4 and coasted every release in the user space', () => {
  const tr = rampTrace(3, [0, 0.25, -1], [0.15, 1.25, -0.45]);
  const keep = N.NEAR.fitEnd;
  try {
    N.NEAR.fitEnd = 0;
    assert.ok(
      Math.hypot(...N.fitVelocity(tr)) < P.PHYS.throwSpeed,
      'the straight fit is under the throw speed',
    );
  } finally {
    N.NEAR.fitEnd = keep;
  }
  // a steady 1 m/s hand motion is read the same by both (no extra speed from the end fit)
  const steady = Array.from({ length: 20 }, (_, i) => ({
    t: i * 11.1,
    p: [0, 1.3, -0.5 - i * 0.0111],
  }));
  assert.ok(Math.abs(Math.hypot(...N.fitVelocity(steady)) - 1) < 0.01);
  // slow or sideways releases in the user space still coast a little
  const b = P.body('g', [0.1, 1.3, -0.5], { r: 0.3 });
  assert.equal(P.fling(b, [0, 0.2, -1.5], { eye: EYE, near: true }), 'coast');
  assert.equal(
    P.fling(P.body('h', [0.1, 1.3, -0.5], { r: 0.3 }), [3.5, 0, 0], { eye: EYE, near: true }),
    'coast',
    'sideways',
  );
  assert.equal(P.PHYS.throwSpeed, 2.5);
});

test('a throw at 3 m/s never has a mean deceleration from drag (horizontal speed constant until the region)', () => {
  for (const region of [
    P.farRegion(EYE, FAR, { rMin: 2, rMax: 3 }),
    P.farRegion(EYE, [], { rMin: 2, rMax: 3 }),
  ]) {
    const b = P.body('g', [0, 1.3, -0.5], { r: 0.3 });
    assert.equal(P.fling(b, [0, 0.6, -2.94], { eye: EYE, region, near: true }), 'throw');
    const h0 = Math.hypot(b.v[0], b.v[2]);
    const hs = [];
    let t = 0;
    while (b.flight && !b.flight.braking && t < 5) {
      P.step(1 / 72, [b]);
      t += 1 / 72;
      if (!b.flight.braking) hs.push(Math.hypot(b.v[0], b.v[2]));
    }
    const decel = (h0 - hs[hs.length - 1]) / t;
    assert.ok(Math.abs(decel) < 1e-9, 'mean horizontal deceleration ' + decel);
    assert.ok(hs.every((h) => Math.abs(h - h0) < 1e-9));
    assert.ok(
      dist(b.p, EYE) >= 2,
      'not braked before the shell distance: ' + dist(b.p, EYE).toFixed(2),
    );
  }
});

test('a throw aimed beside the far spheres brakes at their distance; nothing flies past the outer cap', () => {
  const region = P.farRegion(EYE, FAR, { rMin: 2, rMax: 3 });
  const b = P.body('g', [0.3, 1.3, -0.3], { r: 0.3 });
  assert.equal(P.fling(b, [3, 0.4, -0.6], { eye: EYE, region, near: true }), 'throw'); // out to the right, away from the spheres
  let t = 0,
    why = null;
  while (b.flight && t < 10) {
    why = b.flight.why || why;
    P.step(1 / 90, [b]);
    t += 1 / 90;
  }
  assert.ok(why === 'beside' || why === 'cap', String(why));
  assert.ok(dist(b.p, EYE) <= region.out + 1e-6, String(dist(b.p, EYE)));
  assert.ok(dist(b.p, EYE) >= 2, 'not short');
});

// ---- the stick on a held point ------------------------------------------------------------------------------------------
import * as RM from '../../src/orberad_xr/static/rooms/math.js';
import { POINTSTICK } from '../../src/orberad_xr/static/kernel/dims.js';

test('the stick on a held calibration point: dead zone, distance-scaled speed, 1 cm steps with the trigger, clamp, invert', () => {
  assert.deepEqual(POINTSTICK, {
    rate: 0.6,
    minRate: 0.1,
    step: 0.01,
    stepHz: 6,
    invert: 0,
    min: 0.05,
    max: 12,
  }); // min 0.2 -> 0.05
  assert.equal(RM.pointStick({ dist: 2 }, { y: -0.15, dt: 1 }).moved, false, 'dead zone');
  // full forward for 0.5 s: farther by rate x dist x t; fine near, fast far
  const near = RM.pointStick({ dist: 0.5 }, { y: -1, dt: 0.5 }),
    far = RM.pointStick({ dist: 5 }, { y: -1, dt: 0.5 });
  assert.ok(Math.abs(near.dist - (0.5 + 0.6 * 0.5 * 0.5)) < 1e-6, String(near.dist));
  assert.ok(Math.abs(far.dist - (5 + 0.6 * 5 * 0.5)) < 1e-6, String(far.dist));
  assert.ok((far.dist - 5) / (near.dist - 0.5) > 9, 'ten times faster at ten times the distance');
  assert.ok(RM.pointStick({ dist: 3 }, { y: 1, dt: 0.2 }).dist < 3, 'back = nearer');
  // the minimum speed near the hand
  assert.ok(Math.abs(RM.pointStick({ dist: 0.2 }, { y: -1, dt: 1 }).dist - 0.32) < 1e-6);
  // precision: full deflection with the trigger = stepHz steps of 1 cm per second, whole steps only
  let st = { dist: 2, acc: 0 };
  for (let k = 0; k < 10; k++) st = RM.pointStick(st, { y: -1, dt: 0.05, trig: true });
  assert.ok(Math.abs(st.dist - 2.03) < 1e-9, String(st.dist)); // 0.5 s x 6 Hz = 3 steps
  for (const r of [RM.pointStick({ dist: 2.37 }, { y: -0.6, dt: 0.4, trig: true })])
    assert.ok(Math.abs(Math.round(r.dist * 100) - r.dist * 100) < 1e-6);
  // clamp 0.05 .. 12
  assert.equal(RM.pointStick({ dist: 0.25 }, { y: 1, dt: 5 }).dist, 0.05);
  assert.equal(RM.pointStick({ dist: 11.9 }, { y: -1, dt: 5 }).dist, 12);
  // invert flips it
  assert.ok(RM.pointStick({ dist: 2 }, { y: -1, dt: 0.2 }, { ...POINTSTICK, invert: 1 }).dist < 2);
});
