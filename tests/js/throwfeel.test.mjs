// sampled passages, the user-space rule in the input decisions, the rigid ray grab
// and the release velocity / response curve. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../../src/orberad_xr/static/fleet/phys.js';
import * as A from '../../src/orberad_xr/static/grab/alyx.js';
import { pickTarget, inputRule, remoteDragPos } from '../../src/orberad_xr/static/input/rules.js';
import { agentTargetable, rotBetween } from '../../src/orberad_xr/static/math/geom.js';
import * as I from '../../src/orberad_xr/static/input/input.js';
import { fitVelocity } from '../../src/orberad_xr/static/math/near.js';
// these numbers are for a throw with launch x 1; PHYS.throwForce defaults to 1.25
P.PHYS.throwForce = 1;

const EYE = [0, 1.6, 0];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// fly a body to rest at 90 Hz: the time it moved, its peak and mean speed along the path, the path length
function sample(b, max = 10) {
  const dt = 1 / 90;
  let t = 0,
    peak = 0,
    len = 0,
    last = b.p.slice(),
    moving = 0;
  while (t < max) {
    P.step(dt, [b]);
    t += dt;
    const d = dist(b.p, last);
    last = b.p.slice();
    len += d;
    peak = Math.max(peak, d / dt);
    if (d / dt > 0.05) moving = t;
    if (!b.flight && (b.settled || b.sleep)) break;
  }
  return { T: moving, peak, mean: moving ? len / moving : 0, len };
}

// ---- the passage is slow (before: throw peak 4.0 m/s, pull T 1.06 s / peak 5.4 m/s)
test('a standard throw never moves faster than pathMax along its path and still reaches the far region', () => {
  const up = (25 * Math.PI) / 180,
    u = [0, Math.sin(up), -Math.cos(up)];
  for (const s of [2.6, 3.5, 5, 9]) {
    const b = P.body('t', [0.15, 1.3, -0.6], { r: 0.3 });
    assert.equal(
      P.fling(
        b,
        u.map((x) => x * s),
        { eye: EYE, farR: 2, farOut: 3.4, floorY: 0.4 },
      ),
      'throw',
    );
    const m = sample(b);
    assert.ok(m.peak <= P.PHYS.pathMax + 1e-6, s + ': peak ' + m.peak);
    assert.ok(m.T >= 1.5, s + ': a visible passage, ' + m.T + ' s');
    assert.ok(dist(b.p, EYE) >= 2, s + ': it reached the far region ' + dist(b.p, EYE));
    assert.ok(dist(b.p, EYE) <= 3.4 + 0.05, s + ': never past the far shell ' + dist(b.p, EYE));
  }
});
test('the Alyx pull takes 1.6-2.2 s with a lower peak than before (5.4 m/s) and still lands at the hand', () => {
  const to = A.catchPoint([0.2, 1.2, -0.5], EYE);
  for (const from of [
    [0.5, 1.5, -3],
    [0, 1.4, -2.2],
    [-2, 2.5, -3],
    [1, 0.8, -4],
  ]) {
    const Lb = A.ballistic(from, to, { eyeY: 1.6 });
    assert.ok(Lb.T >= A.ALYX.pullTMin - 1e-9 && Lb.T <= A.ALYX.pullTMax + 1e-9, String(Lb.T));
    const b = P.body('p', from);
    P.launch(b, from, Lb.v, Lb);
    const m = sample(b);
    assert.ok(dist(b.p, to) < 0.05, from + ': ' + dist(b.p, to));
    assert.ok(m.peak < 4.2, from + ': peak ' + m.peak);
  }
});

// ---- the release rule and the response curve
test('the response curve is monotonic, continuous at the throw speed, quadratic below it', () => {
  const vt = P.PHYS.throwSpeed;
  let prev = -1;
  for (let s = 0; s <= 6; s += 0.05) {
    const o = P.responseSpeed(s);
    assert.ok(o >= prev - 1e-12, String(s));
    prev = o;
  }
  assert.ok(Math.abs(P.responseSpeed(vt - 1e-6) - P.responseSpeed(vt)) < 1e-4, 'continuous at vt');
  assert.ok(Math.abs(P.responseSpeed(1) / vt - 0.16) < 1e-9, '1 m/s -> 0.16 of the throw speed');
  assert.ok(P.responseSpeed(0.5) < 0.11, 'a drift');
  assert.equal(P.responseSpeed(1, { ...P.PHYS, curveK: 1 }), 1, 'k = 1 is linear');
});
test('a non-throw release travels a little: the travel in metres for 0.5 ... 3.5 m/s (near / far)', () => {
  const want = { 0.5: 0.04, 1: 0.16, 1.5: 0.36, 2: 0.6, 2.5: 0.6, 3.5: 0.6 };
  for (const [s, m] of Object.entries(want))
    assert.ok(
      Math.abs(P.coastTravel(Number(s), { near: true }) - m) < 0.005,
      s + ' near ' + P.coastTravel(Number(s), { near: true }),
    );
  assert.ok(
    Math.abs(P.coastTravel(2.5) - 1.0) < 1e-9 && Math.abs(P.coastTravel(3.5) - 1.2) < 1e-9,
    'far: capped at travelFar',
  );
  // integrated: a 1 m/s flick up over the head, in the user space, moves 0.16 m and stays there
  const b = P.body('s', [0, 1.5, -0.7], { r: 0.3 });
  assert.equal(P.fling(b, [0, 1, 0], { eye: EYE, farR: 2, near: true }), 'coast');
  sample(b);
  assert.ok(Math.abs(dist(b.p, [0, 1.5, -0.7]) - 0.16) < 0.03, String(b.p)); // less the last 2 cm under the settle speed
  // a 2 m/s push OUT from the user space is still a coast, capped at travelNear (a 3.5 m/s one is a throw)
  const n = P.body('n', [0, 1.4, -0.6], { r: 0.3 });
  assert.equal(P.fling(n, [0, 0.3, -2], { eye: EYE, farR: 2, near: true }), 'coast');
  sample(n);
  assert.ok(dist(n.p, [0, 1.4, -0.6]) <= P.PHYS.travelNear + 0.01, String(n.p));
});
test('the release velocity is the least-squares slope of the last 100 ms (synthetic traces)', () => {
  const tr = (fn, n = 30, dtMs = 11, noise = 0, seed = 7) => {
    let r = seed;
    const rnd = () => {
      r = (r * 16807) % 2147483647;
      return (r / 2147483647 - 0.5) * 2;
    };
    return Array.from({ length: n }, (_, i) => ({
      t: i * dtMs,
      p: fn((i * dtMs) / 1000).map((x) => x + noise * rnd()),
    }));
  };
  const near3 = (v, w, tol) => assert.ok(dist(v, w) < tol, JSON.stringify([v, w]));
  near3(fitVelocity(tr((t) => [0.3 * t, 1.2, -0.5])), [0.3, 0, 0], 1e-6); // a steady slow shift
  near3(fitVelocity(tr((t) => [0, 1.2 + 1.0 * t, -0.5])), [0, 1, 0], 1e-6); // a small flick up
  near3(fitVelocity(tr((t) => [0, 1.2, -0.5 - 4 * t])), [0, 0, -4], 1e-6); // a hard throw
  near3(fitVelocity(tr((t) => [0, 1.2, -0.5 - 2 * t], 30, 11, 0.004)), [0, 0, -2], 0.25); // jitter (4 mm)
  // a wind-up (back at 2 m/s for 220 ms) then the release (forward at 3 m/s for 110 ms): the fit sees the release only
  const wind = tr(
    (t) => (t < 0.22 ? [0, 1.2, -0.5 + 2 * t] : [0, 1.2, -0.5 + 0.44 - 3 * (t - 0.22)]),
    31,
    11,
  );
  const v = fitVelocity(wind);
  assert.ok(v[2] < -2.5 && v[2] > -3.2, 'the release, not the window mean: ' + v[2]);
  assert.deepEqual(fitVelocity([]), [0, 0, 0]);
});

// ---- the input decision table: aim x button x target x near/far x the ray hits an agent
test('the decision table: the trigger never moves an agent; flicks only for far spheres; the ray agent hit wins only when open', () => {
  for (const aim of ['ray', 'gravity', 'alyx']) {
    for (const button of ['trigger', 'grip']) {
      for (const near of [true, false]) {
        for (const rayAgent of [true, false]) {
          const open = () => near; // agents are targets in the user space (focus aside)
          const rayHit = rayAgent ? { kind: 'agent', id: 'h/a' } : { kind: 'group', id: 'g' };
          const t = pickTarget({
            rayHit,
            cone: { kind: 'group', id: 'g' },
            open,
            groupOf: () => 'g',
          });
          const act = inputRule({ aim, button, kind: t.kind, near });
          const tag = [
            aim,
            button,
            near ? 'near' : 'far',
            rayAgent ? 'ray on agent' : 'ray on glass',
            t.kind,
            act,
          ].join(' ');
          if (near && rayAgent) assert.equal(t.kind, 'agent', tag);
          else assert.equal(t.kind, 'group', tag); // from afar the agent is never the target; the glass beside it is the group
          if (t.kind === 'agent') assert.equal(act, button === 'trigger' ? 'select' : 'drag', tag);
          if (t.kind === 'group' && near) assert.equal(act, 'carry', tag);
          if (t.kind === 'group' && !near && button === 'trigger')
            assert.equal(act, aim === 'ray' ? 'spin' : 'ray-drag', tag);
          if (t.kind === 'group' && !near && button === 'grip')
            assert.equal(act, { ray: 'flick', gravity: 'gravity', alyx: 'alyx' }[aim], tag);
          assert.ok(!(button === 'trigger' && t.kind === 'agent' && act !== 'select'), tag);
        }
      }
    }
  }
});
test('a pulled group thrown 4 m away is a sphere target again: its agents are not, the sphere is', () => {
  const r = 0.35;
  for (const d of [0.7, 4, 6]) {
    const open = agentTargetable({ eyeDist: d, radius: r });
    const t = pickTarget({
      rayHit: { kind: 'agent', id: 'h/a' },
      open: () => open,
      groupOf: () => 'g',
    });
    assert.equal(t.kind, d < 1 ? 'agent' : 'group', String(d));
  }
});

// ---- the rigid ray grab: zero jump at the press, the sphere keeps its pose relative to the controller
const yaw = (v, a) => [
  v[0] * Math.cos(a) + v[2] * Math.sin(a),
  v[1],
  -v[0] * Math.sin(a) + v[2] * Math.cos(a),
];
test('pressing the trigger at many places of a near sphere: no jump, and turning / moving the controller keeps the offset', () => {
  const C = [0.1, 1.3, -0.5],
    R = 0.35;
  for (const aim of ['ray', 'gravity', 'alyx']) {
    const ctx = { head: { pos: EYE, yaw: 0 }, holdDrag: aim === 'ray', triggerDrag: aim !== 'ray' };
    for (const [ox, oy] of [
      [0, 0],
      [0.15, 0.1],
      [-0.2, -0.05],
      [0.25, 0.2],
      [0, -0.3],
    ]) {
      // the controller in front of the chest, the ray toward a spot on the sphere (or from inside it)
      const origin = [ox * 0.5, 1.2 + oy * 0.5, -0.1];
      const spot = [C[0] + ox, C[1] + oy, C[2] + R * 0.6];
      const d0 = spot.map((x, i) => x - origin[i]),
        dl = Math.hypot(...d0),
        dir = d0.map((x) => x / dl);
      const hit = { kind: 'group', id: 'g', point: spot, dist: dl, center: C.slice(), near: true };
      let st = I.step(
        I.initial(),
        { t: 'hover', hand: 'right', hit, ray: { origin, dir }, now: 0 },
        ctx,
      ).st;
      st = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, ctx).st;
      let r = I.step(
        st,
        { t: 'hover', hand: 'right', hit, ray: { origin, dir }, now: I.D_HOLD() + 5 },
        ctx,
      );
      const ds = r.fx.find((f) => f.fx === 'drag-start');
      assert.ok(ds, aim + ' ' + JSON.stringify(r.fx));
      const g0 = r.fx.find((f) => f.fx === 'ghost');
      assert.ok(dist(g0.pos, C) < 1e-3, 'no jump at the press: ' + g0.pos);
      // the wrist turns 40 degrees and the hand moves 20 cm: the centre stays where it was in the controller's (yawed) frame
      for (const a of [0.2, 0.4, 0.7]) {
        const o2 = [origin[0] + 0.2 * a, origin[1], origin[2] - 0.1 * a];
        r = I.step(
          r.st,
          {
            t: 'hover',
            hand: 'right',
            hit,
            ray: { origin: o2, dir: yaw(dir, a) },
            now: I.D_HOLD() + 100,
          },
          ctx,
        );
        const g = r.fx.find((f) => f.fx === 'ghost').pos;
        const want = yaw(
          C.map((x, i) => x - origin[i]),
          a,
        ).map((x, i) => x + o2[i]);
        assert.ok(dist(g, want) < 2e-3, aim + ' turned ' + a + ': ' + g + ' vs ' + want);
        // never behind the controller
        const rel = g.map((x, i) => x - o2[i]),
          fwd = yaw(dir, a);
        assert.ok(rel[0] * fwd[0] + rel[1] * fwd[1] + rel[2] * fwd[2] > 0, 'in front of the hand');
      }
    }
  }
});
test('remoteDragPos without dir0 is unchanged; rotBetween is a rotation (length kept, a to b)', () => {
  assert.deepEqual(
    remoteDragPos({ origin: [0, 1, 0], dir: [0, 0, -1] }, 2, [0.1, 0, 0]),
    [0.1, 1, -2],
  );
  const v = [0.3, -0.2, 0.5],
    a = [0, 0, -1],
    b = [0.6, 0.3, -0.7];
  const w = rotBetween(a, b, v);
  assert.ok(Math.abs(Math.hypot(...w) - Math.hypot(...v)) < 1e-12);
  const bn = Math.hypot(...b),
    ra = rotBetween(a, b, a);
  assert.ok(
    dist(
      ra,
      b.map((x) => x / bn),
    ) < 1e-12,
  );
  assert.ok(dist(rotBetween(a, [0, 0, 1], [0, 0, -1]), [0, 0, 1]) < 1e-12, 'a half turn');
});
