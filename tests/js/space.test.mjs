// the agent hemisphere, flick detection, workspace slots, facing. No DOM; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../src/orberad_xr/static/fleet/space.js';
import { groupRadius } from '../../src/orberad_xr/static/fleet/layout.js';
import {
  facingYaw,
  facingPitch,
  facingQuat,
  smoothAngle,
} from '../../src/orberad_xr/static/math/geom.js';
import { sceneModel, dropAction } from '../../src/orberad_xr/static/fleet/model.js';

const near = (a, b, eps = 1e-3, msg = '') =>
  assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const EYE = [0, S.SPACE.eye, 0];

// a graph-like set: three rows of circles left to right, varied sizes
function graphSet(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const members = [0, 1, 3, 8, 20, 2, 5][i % 7];
    out.push({
      id: 'g' + String(i).padStart(2, '0'),
      r: groupRadius(members),
      gx: (i % 6) * 300 + (i % 2) * 40,
      gy: Math.floor(i / 6) * 260,
    });
  }
  return out;
}

test('sideFrame: front is -z, left +90 yaw is -x, up is +y; an orthonormal frame', () => {
  const near3 = (a, b) => a.forEach((v, i) => near(v, b[i], 1e-9));
  near3(S.sideFrame(S.SIDE_PRESETS.front).f, [0, 0, -1]);
  near3(S.sideFrame(S.SIDE_PRESETS.left).f, [-1, 0, 0]);
  near3(S.sideFrame(S.SIDE_PRESETS.right).f, [1, 0, 0]);
  near3(S.sideFrame(S.SIDE_PRESETS.behind).f, [0, 0, 1]);
  near3(S.sideFrame(S.SIDE_PRESETS.up).f, [0, 1, 0]);
  for (const k of Object.keys(S.SIDE_PRESETS)) {
    const { f, r, u } = S.sideFrame(S.SIDE_PRESETS[k]);
    const d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    near(d(f, r), 0, 1e-9, k);
    near(d(f, u), 0, 1e-9, k);
    near(d(r, u), 0, 1e-9, k);
    near(d(u, u), 1, 1e-9, k);
  }
  const s = S.sideFromDir([-1, 0.2, 0]);
  near(s.yaw, Math.PI / 2, 1e-3);
  assert.ok(s.pitch > 0.15);
});

test('hemiLayout: every sphere inside the hemisphere cap, off the floor, 2-3.4 m away, no overlaps; for every preset', () => {
  for (const [name, side] of Object.entries(S.SIDE_PRESETS)) {
    for (const n of [1, 2, 5, 12, 20]) {
      const gs = graphSet(n);
      const out = S.hemiLayout(gs, side, { eye: EYE });
      assert.equal(out.size, n);
      for (const g of gs) {
        const p = out.get(g.id);
        assert.ok(S.inHemisphere(p, g.r, side, EYE), `${name} n=${n} ${g.id} outside: ${p}`);
        assert.ok(p[1] >= g.r + S.SPACE.floor - 1e-6, `${name} ${g.id} under the floor`);
        const d = dist(p, EYE);
        assert.ok(d >= 1.75 && d <= 3.45, `${name} ${g.id} at ${d} m`);
      }
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          const a = gs[i],
            b = gs[j];
          assert.ok(
            dist(out.get(a.id), out.get(b.id)) >= a.r + b.r - 1e-3,
            `${name} n=${n} ${a.id}/${b.id} overlap`,
          );
        }
    }
  }
});

test('hemiLayout: roughly keeps the graph order (left/right and up/down) and is deterministic', () => {
  const gs = graphSet(12);
  const out = S.hemiLayout(gs, S.SIDE_PRESETS.front, { eye: EYE });
  const az = (id) => Math.atan2(out.get(id)[0], -out.get(id)[2]);
  // pairs clearly apart in the graph keep their left/right order
  let agree = 0,
    total = 0;
  for (const a of gs)
    for (const b of gs) {
      if (a.gx + 200 < b.gx) {
        total++;
        if (az(a.id) < az(b.id)) agree++;
      }
    }
  assert.ok(agree / total >= 0.85, `left/right order kept ${agree}/${total}`);
  const top = gs.filter((g) => g.gy === 0),
    bottom = gs.filter((g) => g.gy === 260);
  const meanY = (l) => l.reduce((s, g) => s + out.get(g.id)[1], 0) / l.length;
  assert.ok(meanY(top) > meanY(bottom), 'the graph top is higher');
  assert.deepEqual([...S.hemiLayout(gs, S.SIDE_PRESETS.front, { eye: EYE })], [...out]);
  // rotating the side rotates the layout: Left puts everything at -x
  const left = S.hemiLayout(gs, S.SIDE_PRESETS.left, { eye: EYE });
  for (const g of gs) assert.ok(left.get(g.id)[0] < 0.2, g.id);
});

test('hemiLayout without graph positions spreads in order; an empty list is empty', () => {
  assert.equal(S.hemiLayout([], S.SIDE_PRESETS.front).size, 0);
  const out = S.hemiLayout(
    [
      { id: 'a', r: 0.3 },
      { id: 'b', r: 0.2 },
      { id: 'c', r: 0.09 },
    ],
    S.SIDE_PRESETS.front,
    { eye: EYE },
  );
  for (const p of out.values()) assert.ok(S.inHemisphere(p, 0.3, S.SIDE_PRESETS.front, EYE));
});

test('clampToHemisphere: a place behind the user comes to the boundary at the same distance; inside stays put', () => {
  const side = S.SIDE_PRESETS.front;
  const inside = [0.3, 1.5, -2.5];
  assert.deepEqual(S.clampToHemisphere(inside, 0.3, side, EYE), inside);
  const back = S.clampToHemisphere([0.5, 1.6, 2.5], 0.3, side, EYE);
  assert.ok(S.inHemisphere(back, 0.3, side, EYE), String(back));
  near(dist(back, EYE), Math.hypot(0.5, 2.5), 0.05);
  const low = S.clampToHemisphere([0, -1, -2], 0.4, side, EYE);
  assert.ok(low[1] >= 0.45 - 1e-6);
});

test('boundaryRing: segments on the plane through the eye normal to the side, above the floor', () => {
  for (const side of [S.SIDE_PRESETS.front, S.SIDE_PRESETS.left, S.SIDE_PRESETS.up]) {
    const f = S.sideFrame(side).f;
    const segs = S.boundaryRing(side, EYE);
    assert.ok(segs.length > 20);
    for (const [a, b] of segs)
      for (const p of [a, b]) {
        near((p[0] - EYE[0]) * f[0] + (p[1] - EYE[1]) * f[1] + (p[2] - EYE[2]) * f[2], 0, 2e-3);
        assert.ok(p[1] >= 0);
      }
  }
});

// a hand moving at v m/s for ms milliseconds, sampled every 11 ms (90 Hz)
function motion(from, v, ms, t0 = 1000) {
  const out = [];
  for (let t = 0; t <= ms; t += 11)
    out.push({
      t: t0 + t,
      p: [from[0] + (v[0] * t) / 1000, from[1] + (v[1] * t) / 1000, from[2] + (v[2] * t) / 1000],
    });
  return out;
}

test('detectFlick: a quick move toward the head pulls, away pushes, slow or sideways does nothing', () => {
  const hand = [0.2, 1.2, -0.5];
  const toHead = [-0.2, 0.4, 0.5],
    l = Math.hypot(...toHead),
    u = toHead.map((x) => x / l);
  assert.equal(
    S.detectFlick(
      motion(
        hand,
        u.map((x) => x * 2.2),
        140,
      ),
      EYE,
    ).kind,
    'pull',
  );
  assert.equal(
    S.detectFlick(
      motion(
        hand,
        u.map((x) => -x * 2.2),
        140,
      ),
      EYE,
    ).kind,
    'push',
  );
  assert.equal(
    S.detectFlick(
      motion(
        hand,
        u.map((x) => x * 0.9),
        140,
      ),
      EYE,
    ).kind,
    null,
  );
  const side = [u[2], 0, -u[0]],
    ls = Math.hypot(...side);
  assert.equal(
    S.detectFlick(
      motion(
        hand,
        side.map((x) => (x / ls) * 2.5),
        140,
      ),
      EYE,
    ).kind,
    null,
    'sideways',
  );
  assert.equal(S.detectFlick(motion(hand, [0, 0, 0], 140), EYE).kind, null);
  assert.equal(S.detectFlick([], EYE).kind, null);
  assert.equal(
    S.detectFlick(
      motion(
        hand,
        u.map((x) => x * 3),
        11,
      ),
      EYE,
    ).kind,
    null,
    'too few samples',
  );
  // only the last 150 ms count: an old fast move followed by stillness is not a flick
  const old = motion(
    hand,
    u.map((x) => x * 3),
    120,
    0,
  ).concat(
    motion(
      [hand[0] + u[0] * 0.36, hand[1] + u[1] * 0.36, hand[2] + u[2] * 0.36],
      [0, 0, 0],
      200,
      300,
    ),
  );
  assert.equal(S.detectFlick(old, EYE).kind, null);
  const r = S.detectFlick(
    motion(
      hand,
      u.map((x) => x * 2.2),
      140,
    ),
    EYE,
  );
  near(r.speed, 2.2, 0.05);
});

test('workspace: slots in front of the chest on the agent side, apart; free slot skips the taken; scales', () => {
  const head = { pos: [0, 1.6, 0], yaw: 0 };
  const sl = S.workspaceSlots(head, S.SIDE_PRESETS.front, 8);
  assert.equal(sl.length, 8);
  for (const p of sl) {
    const d = Math.hypot(p[0], p[2]);
    assert.ok(d >= 0.6 && d <= 1.2, `${p} at ${d}`);
    assert.ok(p[2] < 0, 'in front');
  }
  for (let i = 0; i < sl.length; i++)
    for (let j = i + 1; j < sl.length; j++)
      assert.ok(dist(sl[i], sl[j]) >= 2 * S.SPACE.wsMaxR, `${i}/${j}`);
  const left = S.workspaceSlots(head, S.SIDE_PRESETS.left, 1)[0];
  assert.ok(left[0] < -0.6, 'on the agent side');
  const up = S.workspaceSlots({ pos: [0, 1.6, 0], yaw: Math.PI / 2 }, S.SIDE_PRESETS.up, 1)[0];
  assert.ok(up[0] < -0.6, 'side straight up: where the head looks');
  assert.deepEqual(S.freeWorkspaceSlot(head, S.SIDE_PRESETS.front, []), sl[0]);
  assert.deepEqual(
    S.freeWorkspaceSlot(head, S.SIDE_PRESETS.front, [{ pos: sl[0], r: 0.2 }]),
    sl[1],
  );
  assert.equal(S.wsScale('group', 0.6), Math.round((0.2 / 0.6) * 1e4) / 1e4);
  assert.equal(S.wsScale('group', 0.1), 1);
  assert.ok(S.wsScale('group', 0.6, true) > S.wsScale('group', 0.6));
  near(S.wsScale('agent', 0.05) * 0.05, S.SPACE.wsAgentR, 1e-4);
  const c = S.chatNear(sl[0], 0.2, head);
  assert.ok(dist(c, sl[0]) > 0.5);
});

test('facing: yaw toward the head, a slight pitch toward the eyes, smoothing the short way', () => {
  near(facingYaw([0, 1.6, -2], [0, 1.6, 0]), 0, 1e-9);
  near(facingYaw([2, 1.6, 0], [0, 1.6, 0]), -Math.PI / 2, 1e-9);
  near(facingYaw([-1, 1.6, 1], [0, 1.6, 0]), Math.atan2(1, -1), 1e-9);
  assert.equal(facingPitch([0, 1.6, -2], [0, 1.6, 0]), 0);
  assert.ok(facingPitch([0, 1.0, -1], [0, 1.6, 0]) > 0, 'below the eyes: tilted up');
  assert.ok(facingPitch([0, 0, -0.1], [0, 1.6, 0]) <= 0.26 + 1e-9);
  // the quaternion turns the panel normal (+z) toward the head
  const q = facingQuat([1, 1.0, -1], [0, 1.6, 0]);
  const [x, y, z, w] = q;
  const n = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
  const to = [-1, 0.6, 1],
    lt = Math.hypot(...to);
  assert.ok((n[0] * to[0]) / lt + (n[1] * to[1]) / lt + (n[2] * to[2]) / lt > 0.95, String(n));
  assert.ok(n[1] > 0);
  {
    const a = smoothAngle(3.0, -3.0, 12, 1);
    near(Math.cos(a), Math.cos(-3), 1e-4);
    near(Math.sin(a), Math.sin(-3), 1e-4);
    assert.ok(a > 3.0, 'the short way');
  } // across +-pi, not the long way
  const half = smoothAngle(0, 1, 12, Math.log(2) / 12);
  near(half, 0.5, 1e-9);
});

test('a hand-placed group is free of the hemisphere: behind the head, above, anywhere 0.4-8 m; never in the head or the floor', () => {
  const eye = [0, 1.6, 0];
  assert.deepEqual(
    S.clampFree([0, 1.6, 2.5], 0.3, eye),
    [0, 1.6, 2.5],
    'behind the user stays behind',
  );
  assert.deepEqual(S.clampFree([0, 4.5, 0.2], 0.3, eye), [0, 4.5, 0.2], 'overhead stays');
  const far = S.clampFree([0, 1.6, -20], 0.3, eye);
  assert.ok(
    Math.abs(Math.hypot(far[0] - eye[0], far[1] - eye[1], far[2] - eye[2]) - S.FREE.maxDist) < 1e-3,
    far,
  );
  const close = S.clampFree([0, 1.6, -0.1], 0.5, eye);
  assert.ok(Math.abs(-close[2] - 0.6) < 1e-3, close); // r + 0.1 from the eye
  assert.ok(S.clampFree([0, -1, -2], 0.3, eye)[1] >= 0.35 - 1e-9, 'off the floor');
  // the scene keeps such a place (no pull back into the hemisphere), for any agent side
  const fleet = {
    agents: [{ id: 'h/a', key: 'a', host: 'h', state: 'idle', main: true, gid: 'g1' }],
  };
  const groupsView = { groups: [{ id: 'g1', name: 'G', colour: 39 }], assign: { 'h/a': 'g1' } };
  for (const side of [S.SIDE_PRESETS.front, S.SIDE_PRESETS.left, S.SIDE_PRESETS.up]) {
    const m = sceneModel(
      fleet,
      groupsView,
      { groups: { g1: { pos: [0.3, 1.4, 2.6], rot: [0, 0, 0, 1], space: 'local-floor' } } },
      { colour: () => '#fff', side },
    );
    const g = m.groups.find((x) => x.id === 'g1');
    assert.ok(g);
    assert.deepEqual(g.place.pos, [0.3, 1.4, 2.6]);
  }
  // a drop behind the user lands there
  const model = {
    groups: [{ id: 'g1', r: 0.3, place: { pos: [0, 1.6, -2], rot: [0, 0, 0, 1] } }],
    agents: [],
    projects: [],
    side: S.SIDE_PRESETS.front,
  };
  const act = dropAction(
    { kind: 'group', id: 'g1', from: [0, 1.6, -2], to: [0.2, 1.5, 2.4] },
    { kind: 'empty' },
    model,
  );
  assert.deepEqual(act.place.pos, [0.2, 1.5, 2.4]);
});

// both controllers raised, both grips: the world of groups yaws about the user with the line between the hands
test('world turn: pointing up within 35 degrees; hands turned 90 = groups yawed 90 about the user, distances and heights kept', async () => {
  const S = await import('../../src/orberad_xr/static/fleet/space.js');
  const up = (deg) => [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180), 0];
  assert.ok(
    S.pointingUp(up(0)) &&
      S.pointingUp(up(30)) &&
      !S.pointingUp(up(40)) &&
      !S.pointingUp([0, 0, -1]),
  );
  const user = [0.1, 1.6, 0.2];
  const a0 = [-0.25, 1.9, -0.2],
    b0 = [0.25, 1.9, -0.2];
  const st = S.worldRotBegin(a0, b0);
  const turn = (p, d) => S.yawAbout(p, user, (d * Math.PI) / 180);
  for (const deg of [90, 180, -45]) {
    const yaw = S.worldRotNow(st, turn(a0, deg), turn(b0, deg));
    assert.ok(
      Math.abs(
        Math.atan2(Math.sin(yaw - (deg * Math.PI) / 180), Math.cos(yaw - (deg * Math.PI) / 180)),
      ) < 1e-9,
      deg + ' ' + yaw,
    );
    for (const g of [
      [0, 1.2, -2.5],
      [1.5, 2.2, -1],
      [-2, 0.6, 0.5],
    ]) {
      const p = S.yawAbout(g, user, yaw);
      const hd = (q) => Math.hypot(q[0] - user[0], q[2] - user[2]);
      assert.ok(Math.abs(hd(p) - hd(g)) < 1e-3 && Math.abs(p[1] - g[1]) < 1e-9);
    }
  }
  // 90 degrees: a group straight ahead (-z) of the user ends up on the user's left (-x); 180: behind
  const ahead = [user[0], 1.4, user[2] - 2];
  const l = S.yawAbout(ahead, user, Math.PI / 2),
    b = S.yawAbout(ahead, user, Math.PI);
  assert.ok(Math.abs(l[0] - (user[0] - 2)) < 1e-3 && Math.abs(l[2] - user[2]) < 1e-3, l);
  assert.ok(Math.abs(b[2] - (user[2] + 2)) < 1e-3, b);
  // one hand above the other: the last yaw is kept; a place turns with its rotation
  const keep = S.worldRotNow(st, [0, 1.5, 0], [0, 2, 0]);
  assert.ok(Math.abs(keep - (-45 * Math.PI) / 180) < 1e-9);
  const pl = S.yawPlace({ pos: ahead, rot: [0, 0, 0, 1], scale: 2 }, user, Math.PI);
  assert.ok(Math.abs(Math.abs(pl.rot[1]) - 1) < 1e-3 && pl.scale === 2);
  assert.equal(
    S.worldRotBegin([0, 1.5, 0], [0.02, 2, 0]),
    null,
    'hands one above the other: no line',
  );
});

// the floor correction composes once: offset space + the local fallback's world shift; a room is measured in the
// offset space (its stored points stay valid within the session, never offset twice)
test('floor plan: everything N m too high -> N moves the scene down N; local fallback adds -eye; clamped; zero = nothing', async () => {
  const S = await import('../../src/orberad_xr/static/fleet/space.js');
  const drawn = (plan, y) => y + plan.worldY + plan.spaceY;
  const a = S.floorPlan('local-floor', 0);
  assert.deepEqual(a, { spaceY: 0, worldY: 0, total: 0, offset: 0 });
  const b = S.floorPlan('local-floor', 2);
  assert.equal(drawn(b, 1.0), -1, 'two metres lower');
  assert.equal(b.total, -2);
  const c = S.floorPlan('local', 0.5);
  assert.ok(
    Math.abs(drawn(c, 1.6) - (1.6 - 1.6 - 0.5)) < 1e-9,
    'the local fallback keeps its -eye and adds the offset',
  );
  assert.equal(S.floorPlan('local-floor', 9).offset, 3);
  assert.equal(S.floorPlan('local-floor', -9).offset, -3);
  assert.equal(S.floorPlan('local-floor', NaN).offset, 0);
  // iterating: 2 m too high, enter 1 -> 1 m too high, enter 2 -> right
  const err = (off) => 2 + drawn(S.floorPlan('local-floor', off), 0);
  assert.equal(err(1), 1);
  assert.equal(err(2), 0);
  // a room point measured in the offset space and drawn in the same space: no double offset
  const room = { point: [0.4, 0.9, -1] };
  const p = S.floorPlan('local-floor', 1.2);
  const measured = room.point[1] - p.spaceY; // what the runtime reports in the offset space for a real point at 0.9
  assert.ok(Math.abs(drawn(p, measured) - room.point[1]) < 1e-9);
});
