// the wiring rules of the heavy files, as far as they are pure: the grip target order inside a sphere
// the two-hand release grace, the workspace count, the legacy grab switch of the input machine, the ghost fx's pose.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as I from '../../src/orberad_xr/static/input/input.js';
import { grabTarget } from '../../src/orberad_xr/static/input/rules.js';
import { place as L_place, rotBegin, rotFollow } from '../../src/orberad_xr/static/math/geom.js';
import { ROOMTIP } from '../../src/orberad_xr/static/kernel/dims.js';
import * as G from '../../src/orberad_xr/static/grab/grab.js';
import * as W from '../../src/orberad_xr/static/fleet/work.js';
import * as S from '../../src/orberad_xr/static/fleet/store.js';
import { SPACE } from '../../src/orberad_xr/static/fleet/space.js';
import { qrot } from '../../src/orberad_xr/static/math/near.js';

const near3 = (a, b, eps = 1e-6) =>
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= eps, `${a} vs ${b}`));
const HEAD = { pos: [0, 1.6, 0], yaw: 0 };

// ---- grabTarget through target.gripOrder ------------------------------------------------------------------------------
const PANEL_HIT = { kind: 'panel', id: 'chat-1', point: [0, 1.5, -2.5], dist: 2.5, grab: true };
const BUTTON_HIT = {
  kind: 'button',
  id: 'chat-1:send',
  panel: 'chat-1',
  button: 'send',
  point: [0, 1.5, -2.5],
  dist: 2.5,
};
const GROUP_EXIT = { kind: 'group', id: 'g-1', point: [0, 1.6, -0.8], dist: 0.8 };

test('the hand inside a sphere (near group) with the ray on a chat: the grip is the chat by the ray, and the chat is the highlight', () => {
  for (const hit of [PANEL_HIT, BUTTON_HIT]) {
    const gt = grabTarget({ near: { kind: 'group', id: 'g-1' }, rayHit: hit });
    assert.deepEqual(gt.grip, { kind: 'panel', id: 'chat-1', via: 'ray' });
    assert.equal(gt.show.id, hit.id, 'a panel hover is always shown');
  }
});

test('a near agent keeps the grip over a chat on the ray; a near panel is the panel', () => {
  assert.deepEqual(grabTarget({ near: { kind: 'agent', id: 'h/a' }, rayHit: PANEL_HIT }).grip, {
    kind: 'agent',
    id: 'h/a',
    via: 'near',
  });
  assert.deepEqual(
    grabTarget({ near: { kind: 'panel', id: 'xr-menu' }, rayHit: GROUP_EXIT }).grip,
    { kind: 'panel', id: 'xr-menu', via: 'near' },
  );
});

test('no chat on the ray: the near sphere / the ray hit as before', () => {
  assert.deepEqual(grabTarget({ near: { kind: 'group', id: 'g-1' }, rayHit: GROUP_EXIT }).grip, {
    kind: 'group',
    id: 'g-1',
    via: 'near',
  });
  assert.deepEqual(grabTarget({ rayHit: GROUP_EXIT }).grip, {
    kind: 'group',
    id: 'g-1',
    via: 'ray',
  });
  assert.equal(grabTarget({}).grip, null);
  const ag = { kind: 'agent', id: 'h/a', point: [0, 1, -0.5], dist: 0.5 };
  const r = grabTarget({ rayHit: ag, groupOf: () => 'g-1', centerOf: () => [0, 1, -2] });
  assert.equal(r.hover.kind, 'group', 'the ray on an agent outside the hand padding is its sphere');
  assert.equal(r.hover.agent, 'h/a');
  assert.equal(r.grip.id, 'g-1');
});

test('target.panelFirst 0 is the old order for the grip (the sphere the hand is in wins)', async () => {
  const T = await import('../../src/orberad_xr/static/math/target.js');
  const was = T.TARGET.panelFirst;
  try {
    T.TARGET.panelFirst = 0;
    const gt = grabTarget({ near: { kind: 'group', id: 'g-1' }, rayHit: PANEL_HIT });
    assert.deepEqual(gt.grip, { kind: 'group', id: 'g-1', via: 'near' });
    assert.equal(
      T.rayOrder({ panel: { ...PANEL_HIT, dist: 3 }, fleet: GROUP_EXIT }).kind,
      'group',
      'the nearer hit wins again',
    );
  } finally {
    T.TARGET.panelFirst = was;
  }
  // panelFirst 1: the far glass of a sphere the ray starts in is no hit in front; a sphere really in front still wins (the nearer)
  assert.equal(
    T.rayOrder({ panel: { ...PANEL_HIT, dist: 3 }, fleet: { ...GROUP_EXIT, inside: true } }).kind,
    'panel',
  );
  assert.equal(T.rayOrder({ panel: { ...PANEL_HIT, dist: 3 }, fleet: GROUP_EXIT }).kind, 'group');
  assert.equal(
    T.rayOrder({ panel: { ...PANEL_HIT, dist: 3 }, fleet: { kind: 'agent', id: 'x', dist: 0.5 } })
      .kind,
    'agent',
    'an agent nearer than the panel still wins',
  );
});

// ---- the release grace drives a fake carry ------------------------------------------------------------------------------
// the same state machine as ctl nearFollow / endNear: during grace the body is held at `from`, after it the carry follows the hand
function fakeCarry(now0) {
  const c = {
    grace: G.graceBegin(now0),
    from: [1, 1.2, -1],
    body: [1, 1.2, -1],
    released: null,
    trace: [],
  };
  c.follow = (now, hand) => {
    if (c.grace) {
      if (G.inGrace(c.grace, now)) {
        c.body = c.from.slice();
        return 'held';
      }
      c.grace = null;
      c.off = [c.body[0] - hand[0], c.body[1] - hand[1], c.body[2] - hand[2]]; // a new grabBegin: no jump
    }
    c.body = [hand[0] + c.off[0], hand[1] + c.off[1], hand[2] + c.off[2]];
    c.trace.push({ t: now, p: c.body.slice() });
    return 'follow';
  };
  c.end = (now) => {
    if (c.grace && G.inGrace(c.grace, now)) {
      c.released = { v: [0, 0, 0], why: 'two-hand grace' };
      return c.released;
    }
    c.released = { v: null, why: 'normal' };
    return c.released;
  };
  return c;
}

test('the sphere stays exactly where the pinch left it during the grace window, whatever the hand does', () => {
  const c = fakeCarry(1000);
  for (let t = 1000; t < 1150; t += 11) {
    assert.equal(c.follow(t, [1 + (t - 1000) * 0.01, 1.2, -1]), 'held');
    near3(c.body, [1, 1.2, -1], 0);
  }
  assert.equal(c.trace.length, 0, 'nothing is traced during grace');
  assert.equal(c.end(1100).why, 'two-hand grace');
  assert.deepEqual(c.released.v, [0, 0, 0]);
});

test('the grace window ends with the grip still held: the carry starts from the sphere (no jump) and then follows', () => {
  const c = fakeCarry(1000);
  const hand = (t) => [1 + (t - 1000) * 0.002, 1.2, -1.3];
  let prev = null;
  for (let t = 1000; t < 1400; t += 11) {
    const w = c.follow(t, hand(t));
    if (prev && w === 'follow' && prev === 'held') near3(c.body, [1, 1.2, -1], 1e-9); // no jump at the hand-over
    prev = w;
  }
  assert.ok(c.trace.length > 5);
  const last = c.trace[c.trace.length - 1].p,
    first = c.trace[0].p;
  assert.ok(last[0] > first[0], 'it follows the hand afterwards');
  assert.equal(c.end(1400).why, 'normal');
});

test('graceBegin(0 ms) is no grace: the carry follows at once', () => {
  const was = G.GRAB.releaseGraceMs;
  try {
    G.GRAB.releaseGraceMs = 0;
    assert.equal(G.graceBegin(5), null);
    assert.equal(G.inGrace(G.graceBegin(5), 6), false);
  } finally {
    G.GRAB.releaseGraceMs = was;
  }
});

// ---- the pulled map never exceeds what is near --------------------------------------------------------------------------
test('ten pull-and-throw cycles: stale entries heal through leaveOps, the map never exceeds the live count', () => {
  let layout = { id: 'x', rev: 1, groups: {}, agents: {}, panels: [], pulled: {} };
  const head = [0, SPACE.eye, 0];
  const pos = {};
  const apply = (ops) => {
    for (const op of ops) layout = S.layoutOp(layout, op) || layout;
  };
  let maxLive = 0;
  for (let k = 0; k < 10; k++) {
    const ref = 'g-' + k;
    // the pull: a slot in the user space
    apply([{ op: 'pull', ref, place: L_place([0, 1.4, -0.8], [0, 0, 0, 1]) }]);
    pos[ref] = [0, 1.4, -0.8];
    let lr = W.liveRefs(layout.pulled, { posOf: (r) => pos[r], rOf: () => 0.2, head });
    assert.equal(lr.live.length, 1, 'only the newest is near');
    assert.equal(lr.stale.length, k === 0 ? 0 : lr.stale.length);
    // the throw: it lands far away; the landing leaves the workspace
    pos[ref] = [0, 1.6, -4 - k * 0.1];
    lr = W.liveRefs(layout.pulled, { posOf: (r) => pos[r], rOf: () => 0.2, head });
    assert.deepEqual(lr.live, []);
    apply(W.leaveOps(ref, { kind: 'group', pos: pos[ref], scale: k % 2 ? 1.4 : null }));
    assert.equal(Object.keys(layout.pulled).length, 0, 'the entry is gone after the landing: ' + k);
    assert.ok(layout.groups[ref], 'the group keeps the landing as its place');
    assert.equal(layout.groups[ref].scale, k % 2 ? 1.4 : undefined);
    maxLive = Math.max(maxLive, lr.live.length);
  }
  assert.equal(maxLive, 0);
});

test('with the cap at 2 only live entries count; a held / flying ref stays live wherever it is', () => {
  const pulled = { a: {}, b: {}, c: {}, d: {} };
  const at = { a: [0, 1.5, -0.8], b: [0, 1.5, -0.9], c: [0, 1.6, -5], d: [0, 1.6, -6] };
  const lr = W.liveRefs(pulled, {
    posOf: (r) => at[r],
    rOf: () => 0.2,
    head: [0, SPACE.eye, 0],
    keep: new Set(['d']),
  });
  assert.deepEqual(lr.live, ['a', 'b', 'd']);
  assert.deepEqual(lr.stale, ['c']);
  assert.equal(
    W.fullText(lr.live.length),
    'The workspace is full: 3 spheres near you, send one back with a flick away',
  );
});

// ---- the input machine ----------------------------------------------------------------------------------------------
const POSE = { pos: [0.1, 1.3, -0.4], rot: [0, 0, 0, 1], src: 'grip', t: 0 };
const NEAR_GROUP = {
  kind: 'group',
  id: 'g-1',
  point: [0.1, 1.3, -0.8],
  dist: 0.4,
  center: [0.1, 1.3, -0.8],
  near: true,
};
const RAY = { origin: [0.1, 1.3, -0.4], dir: [0, 0, -1] };
function carryState(ctx, poseFor) {
  let st = I.step(
    I.initial(),
    { t: 'hover', hand: 'right', hit: NEAR_GROUP, ray: RAY, now: 0, pose: poseFor(0) },
    ctx,
  ).st;
  st = I.step(st, { t: 'squeezestart', hand: 'right', now: 10 }, ctx).st;
  return st;
}

test('stepCtx.legacyGrab skips the rigid branch (the old ghostPos); without it the drag is rigid', () => {
  const base = { head: HEAD, aim: 'ray', holdDrag: true, triggerDrag: false };
  const rigid = carryState(base, () => POSE);
  assert.ok(
    rigid.drag.right && rigid.drag.right.grab && rigid.drag.right.rigid,
    'rigid by default',
  );
  const legacy = carryState({ ...base, legacyGrab: true }, () => POSE);
  assert.ok(legacy.drag.right, 'a drag starts');
  assert.equal(legacy.drag.right.grab, undefined);
  assert.ok(!legacy.drag.right.rigid);
  // and it still follows the ray (ghostPos)
  const r = I.step(
    legacy,
    {
      t: 'hover',
      hand: 'right',
      hit: NEAR_GROUP,
      ray: { origin: [0.5, 1.3, -0.4], dir: [0, 0, -1] },
      now: 50,
      pose: POSE,
    },
    { ...base, legacyGrab: true },
  );
  const gh = r.fx.find((f) => f.fx === 'ghost');
  assert.ok(gh, 'ghost fx');
  assert.ok(Math.abs(gh.pos[0] - 0.5) < 0.3, 'follows the ray, not a pose');
  assert.equal(gh.pose, undefined);
});

test('the ghost fx of a rigid drag carries the pose it followed (the grab point to trace)', () => {
  const base = { head: HEAD, aim: 'ray', holdDrag: true, triggerDrag: false };
  const st = carryState(base, () => POSE);
  const moved = { ...POSE, pos: [0.15, 1.3, -0.4], t: 60 }; // 5 cm in 60 ms
  const r = I.step(
    st,
    { t: 'hover', hand: 'right', hit: NEAR_GROUP, ray: RAY, now: 60, pose: moved },
    base,
  );
  const gh = r.fx.find((f) => f.fx === 'ghost');
  assert.ok(gh && gh.pose, 'the pose rides on the fx');
  near3(gh.pose.pos, [0.15, 1.3, -0.4]);
  // the centre follows the pose rigidly: the offset in the pose frame is unchanged
  near3(gh.pos, [0.15, 1.3, -0.8], 1e-6);
  assert.deepEqual(qrot(gh.pose.rot, [0, 0, -1]), [0, 0, -1]);
});

// ---- the tip default -----------------------------------------------------------------------------------------------------
test('the room tip defaults to the ray origin (the drawn beam starts there, 0 m): grip 0, fwd 0', () => {
  assert.equal(ROOMTIP.fwd, 0);
  assert.equal(ROOMTIP.grip, 0);
});

// ---- two hands -> one hand: the single-hand offset is re-derived from the CURRENT state ----------------------------------
import { qmul as Qmul, qrot as Qrot } from '../../src/orberad_xr/static/math/near.js';
function mulberry(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const qy = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];

test('hand B lets go at a random frame of a two-hand trace: the sphere does not move at the transition, then follows hand A rigidly', () => {
  const rnd = mulberry(7);
  for (let trial = 0; trial < 20; trial++) {
    // the two-hand phase: the sphere centre is wherever the similarity solve put it (no relation to hand A's old one-hand offset)
    const frames = 40 + Math.floor(rnd() * 40);
    let handA = { pos: [0.4, 1.3, -0.6], rot: qy(0.2), src: 'grip', t: 0 };
    let centre = [0.1, 1.4, -0.9];
    for (let k = 0; k < frames; k++) {
      handA = {
        ...handA,
        pos: handA.pos.map((v) => v + (rnd() - 0.5) * 0.01),
        rot: Qmul(qy((rnd() - 0.5) * 0.05), handA.rot),
        t: (k + 1) * 11,
      };
      centre = centre.map((v) => v + (rnd() - 0.5) * 0.02); // the solve moves it independently of hand A
    }
    // the transition (what carryOn does): a NEW grabBegin from the current sphere and the remaining pose
    const g0 = G.grabBegin(handA, centre);
    const r0 = G.grabFollow(g0, { ...handA, t: handA.t + 11 });
    near3(r0.pos, centre, 1e-3); // < 1 mm at the transition
    // then it follows rigidly: the offset in hand A's frame is kept through a turn and a move
    const turned = {
      pos: handA.pos.map((v) => v + 0.01),
      rot: Qmul(qy(0.5), handA.rot),
      src: 'grip',
      t: handA.t + 22,
    };
    const r1 = G.grabFollow(r0.st, turned);
    const local = Qrot(
      [-handA.rot[0], -handA.rot[1], -handA.rot[2], handA.rot[3]],
      centre.map((v, i) => v - handA.pos[i]),
    );
    const want = Qrot(turned.rot, local).map((v, i) => v + turned.pos[i]);
    near3(r1.pos, want, 1e-6);
  }
});

// ---- the rotation model: absolute orientation through every controller orientation ----------------------------------------------
const qAx = (ax, a) => {
  const l = Math.hypot(...ax),
    sn = Math.sin(a / 2) / l;
  return [ax[0] * sn, ax[1] * sn, ax[2] * sn, Math.cos(a / 2)];
};
const qAngle = (a, b) =>
  (2 *
    Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) *
    180) /
  Math.PI;

test('a controller rolled, yawed and pitched through every orientation (pitch +-90, roll through 180) with 0.1 deg noise: the sphere keeps its pose in the controller frame (< 0.2 deg, < 1 mm, no sign flips), grabbing at 0, 5 and 15 cm', () => {
  for (const arm of [0, 0.05, 0.15]) {
    const rnd = mulberry(11 + Math.round(arm * 100));
    const noisy = (q) =>
      Qmul(qAx([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], ((rnd() - 0.5) * 0.2 * Math.PI) / 180), q);
    const ctrlAt = (k) => {
      // yaw 0 -> 2pi, pitch -90 -> +90 -> -90, roll 0 -> 3pi over 600 frames (about 0.9 rad/s at the fastest)
      const u = k / 600;
      return Qmul(
        Qmul(
          qAx([0, 1, 0], u * 2 * Math.PI),
          qAx([1, 0, 0], (Math.PI / 2) * Math.sin(u * 2 * Math.PI * 1.5) * 1.0),
        ),
        qAx([0, 0, 1], u * 3 * Math.PI),
      );
    };
    const posAt = (k) => [
      0.3 * Math.sin(k / 40),
      1.3 + 0.1 * Math.sin(k / 55),
      -0.5 + 0.2 * Math.cos(k / 30),
    ];
    let q0 = ctrlAt(0),
      p0 = posAt(0);
    let sphere = [0.2, 0.3, 0.1, 0.9];
    sphere = sphere.map((v) => v / Math.hypot(0.2, 0.3, 0.1, 0.9));
    const lever = [0, 0, -arm];
    const centre0 = Qrot(q0, lever).map((v, i) => v + p0[i]);
    let rot = rotBegin(q0, sphere);
    let grab = G.grabBegin({ pos: p0, rot: q0, src: 'grip', t: 0 }, centre0);
    const rel0 = Qmul([-q0[0], -q0[1], -q0[2], q0[3]], sphere);
    let flips = 0,
      prevT = null,
      worstR = 0,
      worstP = 0;
    for (let k = 1; k <= 600; k++) {
      const qc = noisy(ctrlAt(k)),
        pc = posAt(k);
      const sg = rnd() < 0.5 ? 1 : -1; // the runtime may hand over either sign of the same rotation
      const qin = qc.map((v) => v * sg);
      const r = rotFollow(rot, qin, sphere, 1 / 90);
      rot = r.st;
      // the shell takes the delta: exactly what scene.bodies.spin does (left-multiply, normalise)
      sphere = qnorm4(Qmul(r.dq, sphere));
      if (prevT && qdot4(prevT, r.target) < 0) flips++;
      prevT = r.target;
      const rel = Qmul([-qc[0], -qc[1], -qc[2], qc[3]], sphere);
      worstR = Math.max(worstR, qAngle(rel, rel0));
      const gr = G.grabFollow(grab, { pos: pc, rot: qc, src: 'grip', t: k * 11 });
      grab = gr.st;
      const want = Qrot(qc, lever).map((v, i) => v + pc[i]);
      worstP = Math.max(
        worstP,
        Math.hypot(gr.pos[0] - want[0], gr.pos[1] - want[1], gr.pos[2] - want[2]),
      );
    }
    assert.ok(worstR < 0.2, `arm ${arm}: relative rotation drifted ${worstR} deg`);
    assert.ok(worstP < 1e-3, `arm ${arm}: position drifted ${worstP} m`);
    assert.equal(flips, 0, 'no sign flips');
  }
});

test('slow turns are not eaten (no deadband): 0.05 deg per frame for 400 frames moves the sphere the full 20 deg', () => {
  const q0 = [0, 0, 0, 1];
  let rot = rotBegin(q0, q0),
    sphere = q0.slice();
  for (let k = 1; k <= 400; k++) {
    const r = rotFollow(rot, qAx([0, 1, 0], (k * 0.05 * Math.PI) / 180), sphere, 1 / 90);
    rot = r.st;
    if (r.dq) sphere = qnorm4(Qmul(r.dq, sphere));
  }
  assert.ok(Math.abs(qAngle(sphere, q0) - 20) < 0.05, qAngle(sphere, q0));
});

test('rotBegin keeps the sphere where it is: the first follow with the same controller gives a null-ish delta; bad input is ignored', () => {
  const sphere = qAx([1, 2, 3], 1.1),
    ctrl = qAx([0, 1, 0], -0.4);
  const rot = rotBegin(ctrl, sphere);
  const r = rotFollow(rot, ctrl, sphere, 1 / 90);
  assert.ok(qAngle(r.dq, [0, 0, 0, 1]) < 1e-6);
  assert.equal(rotFollow(rot, [NaN, 0, 0, 1], sphere).dq, null);
  assert.equal(rotBegin([0, 0, 0, 0], sphere), null);
});
function qdot4(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
}
function qnorm4(q) {
  const n = Math.hypot(...q);
  return q.map((v) => v / n);
}
