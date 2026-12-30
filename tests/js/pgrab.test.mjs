// The panel grab model. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../../src/orberad_xr/static/grab/pgrab.js';
import * as S from '../../src/orberad_xr/static/grab/scale.js';
import { stickAxes } from '../../src/orberad_xr/static/input/rules.js';
import { STICK } from '../../src/orberad_xr/static/kernel/dims.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const qYaw = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const yawOfQ = (q) => 2 * Math.atan2(q[1], q[3]);
const ry = (v, a) => [
  v[0] * Math.cos(a) + v[2] * Math.sin(a),
  v[1],
  -v[0] * Math.sin(a) + v[2] * Math.cos(a),
];
const unit = (v) => {
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
};
const POSE = { pos: [0.3, 1.5, -1.4], rot: qYaw(0.35), width: 0.9 };
// a point of the panel in its local units (x right, y up; the height is 1.25 x the width)
const at = (pose, u, v) => {
  const R = ry([1, 0, 0], yawOfQ(pose.rot));
  return [0, 1, 2].map((i) => pose.pos[i] + R[i] * u * pose.width + (i === 1 ? v * pose.width : 0));
};
const rayTo = (origin, p) => ({ origin, dir: unit(p.map((x, i) => x - origin[i])) });

test('a press at 9 points of the panel moves nothing and stores the true hit in panel-local units', () => {
  const hand = [0.1, 1.2, -0.3];
  for (const u of [-0.45, 0, 0.45])
    for (const v of [-0.55, 0, 0.55]) {
      const hit = at(POSE, u, v),
        ray = rayTo(hand, hit);
      const st = G.begin(POSE, ray, hit);
      assert.ok(Math.abs(st.L[0] - u) < 1e-9 && Math.abs(st.L[1] - v) < 1e-9, JSON.stringify(st.L));
      const p = G.follow(st, ray);
      assert.ok(dist(p.pos, POSE.pos) < 1e-4, 'no jump at the press: ' + p.pos);
      assert.ok(Math.abs(yawOfQ(p.rot) - 0.35) < 1e-4, 'no turn at the press');
      assert.ok(dist(p.grab, hit) < 1e-4, 'the grab point is where the ray hit');
    }
});

test('one hand: the panel yaws with the ray about the same pivot; the grab point stays under the ray; no jump', () => {
  const hand = [0, 1.2, -0.2],
    hit = at(POSE, 0.2, -0.1),
    ray = rayTo(hand, hit);
  const st = G.begin(POSE, ray, hit);
  for (const a of [0.2, 0.8, Math.PI / 2]) {
    const r2 = { origin: hand, dir: ry(ray.dir, a) };
    const p = G.follow(st, r2);
    assert.ok(
      Math.abs(((yawOfQ(p.rot) - 0.35 - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) < 1e-4,
      "the panel yaws by the ray's yaw " + a,
    );
    // the grab point (local L through the new pose) is on the ray, at the same distance
    const g = at({ ...p, width: p.width }, 0.2, -0.1);
    const toG = g.map((x, i) => x - hand[i]);
    const along = toG[0] * r2.dir[0] + toG[1] * r2.dir[1] + toG[2] * r2.dir[2];
    assert.ok(
      dist(
        g,
        r2.dir.map((x, i) => hand[i] + x * along),
      ) < 1e-3,
      'under the ray',
    );
    assert.ok(Math.abs(along - dist(hit, hand)) < 1e-3, 'same distance');
    // the panel stays upright (pure yaw)
    assert.ok(Math.abs(p.rot[0]) < 1e-9 && Math.abs(p.rot[2]) < 1e-9);
  }
  // the controller moves without turning: the panel translates with it
  const p = G.follow(st, { origin: [0.5, 1.4, -0.1], dir: ray.dir });
  assert.ok(
    dist(
      p.pos,
      POSE.pos.map((x, i) => x + [0.5, 0.2, 0.1][i]),
    ) < 1e-4,
  );
});

test('adding the second grip after a one-hand move and turn: the two-hand solve begins on the panel as it is now (zero jump)', () => {
  const hA = [-0.2, 1.2, -0.2],
    hitA = at(POSE, -0.3, 0),
    rA = rayTo(hA, hitA);
  const st = G.begin(POSE, rA, hitA);
  // one hand carries it 1 m sideways and turns 40 degrees
  const rA2 = { origin: [hA[0] + 1, hA[1], hA[2]], dir: ry(rA.dir, (-40 * Math.PI) / 180) };
  const now = G.follow(st, rA2);
  assert.ok(dist(now.pos, POSE.pos) > 0.5, String(dist(now.pos, POSE.pos)));
  // the second hand presses on the panel NOW; the solve starts there and nothing moves at that frame
  const hitB = at(now, 0.3, 0.2),
    rB = rayTo([0.9, 1.3, -0.1], hitB);
  const rs = S.rayBegin(now.width, { pos: now.pos, rot: now.rot }, rA2, rB);
  assert.ok(rs, 'both rays meet the current plane');
  const res = S.rayResize(rs, rA2, rB);
  assert.ok(dist(res.centre, now.pos) < 1e-3, 'no jump: ' + res.centre + ' vs ' + now.pos);
  assert.ok(Math.abs(res.width - now.width) < 1e-3);
  assert.ok(
    dist(res.grab[1], hitB) < 2e-3,
    'the second grab point is the true hit on the current panel',
  );
  // ... and the stored place before the carry would have jumped by the whole carry (the earlier cause)
  const stale = S.rayBegin(POSE.width, { pos: POSE.pos, rot: POSE.rot }, rA2, rB);
  assert.ok(!stale || dist(S.rayResize(stale, rA2, rB).centre, now.pos) > 0.3);
  // releasing one of two: the remaining hand takes over from its marker on the panel as it is: no jump
  const st2 = G.begin({ pos: res.centre, rot: res.rot, width: res.width }, rA2, res.grab[0]);
  assert.ok(dist(G.follow(st2, rA2).pos, res.centre) < 1e-3);
});

test('the grab markers of a two-hand resize are the panel-local points through the CURRENT pose (corners stay corners)', () => {
  const hA = [-0.4, 1.3, -0.3],
    hB = [0.6, 1.3, -0.3];
  const cA = at(POSE, -0.5, -0.625),
    cB = at(POSE, 0.5, 0.625); // bottom-left and top-right corners
  const rA = rayTo(hA, cA),
    rB = rayTo(hB, cB);
  const rs = S.rayBegin(POSE.width, POSE, rA, rB);
  // pull the hands apart: the corners follow the rays' hits, the panel doubles its diagonal
  const fr = S.rayFrame(rs, rA, rB);
  const big = { ...POSE, width: POSE.width * 2 };
  const tA = at(big, -0.5, -0.625),
    tB = at(big, 0.5, 0.625);
  const res = S.rayResize(rs, rayTo(hA, tA), rayTo(hB, tB));
  assert.ok(fr && Math.abs(res.width - 1.8) < 0.02, String(res.width));
  const pose = { pos: res.centre, rot: res.rot, width: res.width };
  assert.ok(
    dist(res.grab[0], G.localToWorld(pose, [-0.5, -0.625])) < 1e-3 && dist(res.grab[0], tA) < 0.02,
    'bottom-left stays bottom-left',
  );
  assert.ok(
    dist(res.grab[1], G.localToWorld(pose, [0.5, 0.625])) < 1e-3 && dist(res.grab[1], tB) < 0.02,
    'top-right stays top-right',
  );
  assert.ok(
    dist(res.grab[0], cA) > 0.2,
    'the marker moved with the panel (not left floating at the press)',
  );
});

test('the stick on a held panel: distance only (grip), width only (grip + trigger), about the grab point', () => {
  const hand = [0, 1.3, -0.2],
    hit = at(POSE, 0.2, 0.1),
    ray = rayTo(hand, hit);
  const st = G.begin(POSE, ray, hit);
  const d0 = dist(hit, hand);
  let r = G.stick(st, { y: -1, dt: 0.5 });
  assert.ok(
    Math.abs(r.dist - (d0 + STICK.distRate * 0.5)) < 1e-9 && r.st.width === POSE.width,
    'up = farther, same width',
  );
  let p = G.follow(r.st, ray);
  assert.ok(Math.abs(dist(p.grab, hand) - r.dist) < 1e-4 && Math.abs(p.width - POSE.width) < 1e-9);
  r = G.stick(st, { y: 1, dt: 0.2 });
  assert.ok(r.dist < d0, 'down = nearer');
  r = G.stick(st, { y: -1, dt: 0.5, trig: true });
  assert.ok(r.st.width > POSE.width && r.st.push === 0, 'with the trigger: bigger, same distance');
  p = G.follow(r.st, ray);
  assert.ok(dist(p.grab, hit) < 1e-4, 'scaled about the grab point');
  assert.ok(
    dist(at(p, 0.2, 0.1), hit) < 1e-4,
    'the grabbed spot of the panel is still under the ray',
  );
  assert.equal(G.stick(st, { y: 0.1, dt: 1 }).moved, false, 'inside the dead zone');
  // a panel held nearer than dragMin is not pushed out to it by a touch
  const near = G.begin(
    POSE,
    rayTo(
      at(POSE, 0, 0).map((x, i) => x + [0, 0, 0.2][i]),
      at(POSE, 0, 0),
    ),
    at(POSE, 0, 0),
  );
  assert.ok(G.stick(near, { y: 1, dt: 0.05 }).dist <= 0.2 + 1e-9);
});

test('the stick is whichever axis pair is deflected (xr-standard [2]/[3], or [0]/[1] on some profiles)', () => {
  assert.deepEqual(stickAxes([0, 0, 0.1, -0.9]), { x: 0.1, y: -0.9, i: 2 });
  assert.deepEqual(stickAxes([0.2, -0.8, 0, 0]), { x: 0.2, y: -0.8, i: 0 });
  assert.deepEqual(stickAxes([0.3, 0.4]), { x: 0.3, y: 0.4, i: 0 });
  assert.deepEqual(stickAxes([0, 0, 0, 0]), { x: 0, y: 0, i: 2 });
  assert.deepEqual(stickAxes([]), { x: 0, y: 0, i: -1 });
  assert.deepEqual(stickAxes([NaN, 'x', 0, 0.5]), { x: 0, y: 0.5, i: 2 });
});

// ---- full orientation follow + locks -------------------------------------------------------------------------------------
const qAx = (ax, a) => {
  const s = Math.sin(a / 2),
    l = Math.hypot(...ax);
  return [(ax[0] / l) * s, (ax[1] / l) * s, (ax[2] / l) * s, Math.cos(a / 2)];
};
const qm = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qv = (q, v) => {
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
const sameRot = (a, b) =>
  Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]) > 1 - 1e-4;
const ctrl = (origin, rot) => ({ origin, dir: qv(rot, [0, 0, -1]), rot });
function held(rot0 = qYaw(0.35)) {
  const pose = { ...POSE, rot: rot0 },
    qc0 = qAx([0, 1, 0], 0.1),
    o = [0.1, 1.2, -0.3],
    hit = at(pose, 0.2, 0.1);
  const ray0 = { origin: o, dir: unit(hit.map((x, i) => x - o[i])) };
  // the controller's own pose is any rotation that points at the hit; its roll is free
  const q0 = qm(
    qAx([0, 1, 0], Math.atan2(-ray0.dir[0], -ray0.dir[2])),
    qAx([1, 0, 0], Math.asin(ray0.dir[1])),
  );
  return { pose, o, ray0: { ...ray0, rot: q0 }, q0, st: G.begin(pose, { ...ray0, rot: q0 }, hit) };
}
test('no jump at the press with the controller rotation (full follow)', () => {
  const { pose, ray0, st } = held();
  const p = G.follow(st, ray0);
  assert.ok(dist(p.pos, pose.pos) < 1e-4);
  assert.ok(sameRot(p.rot, pose.rot));
});
test('rolling the controller 45 deg about its ray rolls the panel 45 deg about the same axis; the grab point stays under the ray', () => {
  const { ray0, q0, st } = held();
  const q1 = qm(q0, qAx([0, 0, -1], Math.PI / 4)); // roll about the controller's own pointing axis
  const p = G.follow(st, { origin: ray0.origin, dir: qv(q1, [0, 0, -1]), rot: q1 });
  const rel = qm(p.rot, [-st.rot0[0], -st.rot0[1], -st.rot0[2], st.rot0[3]]); // the turn since the grab
  const ang = 2 * Math.acos(Math.min(1, Math.abs(rel[3])));
  const ax = unit(rel.slice(0, 3)),
    dir = qv(q1, [0, 0, -1]),
    c = Math.abs(ax[0] * dir[0] + ax[1] * dir[1] + ax[2] * dir[2]);
  assert.ok(
    Math.abs(ang - Math.PI / 4) < 1e-3 && c > 0.999,
    'turned 45 deg about the ray: ' + ang + ' ' + c,
  );
  assert.ok(
    dist(p.grab, G.grabPoint(st, ray0)) < 1e-3,
    'the pointing axis did not move, the grab point stays',
  );
});
test('switch off (PROT.fullRot = 0) = the old yaw-only behaviour, roll ignored', () => {
  G.PROT.fullRot = 0;
  try {
    const { ray0, q0, st } = held();
    assert.ok(!st.full);
    const q1 = qm(q0, qAx([0, 0, -1], Math.PI / 4));
    const p = G.follow(st, { origin: ray0.origin, dir: qv(q1, [0, 0, -1]), rot: q1 });
    assert.ok(sameRot(p.rot, st.rot0), 'a pure roll turns nothing');
  } finally {
    G.PROT.fullRot = 1;
  }
});
test('a ray without rot (from a layer) takes the old path whatever the switch says', () => {
  const hit = at(POSE, 0, 0),
    ray = rayTo([0.1, 1.2, -0.3], hit),
    st = G.begin(POSE, ray, hit);
  assert.ok(!st.full);
  const r2 = rayTo([0.1, 1.2, -0.3], at(POSE, 0.3, 0)),
    p = G.follow(st, r2);
  assert.ok(
    Math.abs(
      yawOfQ(p.rot) -
        0.35 -
        (Math.atan2(-r2.dir[0], -r2.dir[2]) - Math.atan2(-ray.dir[0], -ray.dir[2])),
    ) < 1e-4,
  );
});
test('Y/B lock (t): roll and pitch frozen, yaw follows; no jump taking or releasing the lock', () => {
  const { ray0, q0, st } = held(qYaw(0.35));
  const rolled = qm(q0, qAx([0, 0, -1], 0.6));
  const free = G.follow(st, { origin: ray0.origin, dir: qv(rolled, [0, 0, -1]), rot: rolled });
  const lockedAt = G.follow(
    st,
    { origin: ray0.origin, dir: qv(rolled, [0, 0, -1]), rot: rolled },
    { t: true },
  );
  assert.ok(sameRot(free.rot, lockedAt.rot), 'taking the lock changes nothing at that frame');
  // now roll further and yaw: the up vector stays where it was, the yaw follows
  const q2 = qm(qAx([0, 1, 0], 0.5), qm(rolled, qAx([0, 0, -1], 0.5)));
  const p = G.follow(st, { origin: ray0.origin, dir: qv(q2, [0, 0, -1]), rot: q2 }, { t: true });
  const up0 = qv(lockedAt.rot, [0, 1, 0]),
    up1 = qv(p.rot, [0, 1, 0]);
  assert.ok(Math.abs(up1[1] - up0[1]) < 1e-4, 'the panel keeps its tilt (up vector height)');
  const rel = G.follow(st, { origin: ray0.origin, dir: qv(q2, [0, 0, -1]), rot: q2 }, {});
  assert.ok(sameRot(rel.rot, p.rot), 'releasing the lock: no jump ' + rel.rot + ' vs ' + p.rot);
});
test('X/A lock (y): the facing is frozen, tilt follows; both = orientation fixed, position still follows', () => {
  const { ray0, q0, st } = held(qYaw(0.35));
  G.follow(st, ray0, { y: true });
  const q2 = qm(qAx([0, 1, 0], 0.7), qm(q0, qAx([1, 0, 0], 0.4)));
  const p = G.follow(st, { origin: ray0.origin, dir: qv(q2, [0, 0, -1]), rot: q2 }, { y: true });
  const fwd = qv(p.rot, [0, 0, 1]);
  assert.ok(
    Math.abs(Math.atan2(fwd[0], fwd[2]) - 0.35) < 0.45,
    "yaw of the facing is not the controller's 0.7",
  );
  const both = G.follow(
    st,
    { origin: [0.5, 1.2, -0.3], dir: qv(q2, [0, 0, -1]), rot: q2 },
    { y: true, t: true },
  );
  const both2 = G.follow(
    st,
    { origin: [0.9, 1.0, -0.6], dir: qv(q0, [0, 0, -1]), rot: q0 },
    { y: true, t: true },
  );
  assert.ok(sameRot(both.rot, both2.rot), 'orientation fixed');
  assert.ok(dist(both.pos, both2.pos) > 0.05, 'position follows');
});
test('a roll sweep through 360 deg with noise stays continuous (no flips, no jumps)', () => {
  const { ray0, q0, st } = held();
  let prev = G.follow(st, ray0).rot,
    worst = 0;
  for (let i = 1; i <= 720; i++) {
    const a = (i * Math.PI) / 360,
      n = 0.003 * Math.sin(i * 7.3);
    const q = qm(q0, qAx([0, 0, -1], a + n));
    const p = G.follow(
      st,
      { origin: ray0.origin, dir: qv(q, [0, 0, -1]), rot: q },
      i > 120 && i < 180 ? { t: true } : {},
    );
    const d = prev[0] * p.rot[0] + prev[1] * p.rot[1] + prev[2] * p.rot[2] + prev[3] * p.rot[3];
    assert.ok(d > 0, 'sign continuity at step ' + i);
    worst = Math.max(worst, 2 * Math.acos(Math.min(1, d)));
    prev = p.rot;
  }
  assert.ok(worst < 0.03, 'largest step ' + worst);
});
