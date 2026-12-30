// a second grip on a carried sphere. The two-hand poses come from one fixed source per hand (grab.twoBegin /
// twoFollow: dropouts and jumps hold, a long dropout rebases), the whole sphere turns as one body (spin `rigid`), and every
// transition (1 -> 2 hands, a rebase, 2 -> 1 hand, the release) is continuous. Pure pipeline mirror of ctl's pinchTick; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as GR from '../../src/orberad_xr/static/grab/grab.js';
import * as XS from '../../src/orberad_xr/static/grab/scale.js';
import * as SP from '../../src/orberad_xr/static/grab/spin.js';
import { rotBegin, rotFollow } from '../../src/orberad_xr/static/math/geom.js';
import { qmul, qrot } from '../../src/orberad_xr/static/math/near.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
const qang = (q) => (2 * Math.acos(Math.min(1, Math.abs(q[3]))) * 180) / Math.PI;
const rel = (a, b) => qang(qmul(a, qinv(b)));
const qax = (ax, a) => {
  const l = Math.hypot(...ax),
    s = Math.sin(a / 2);
  return [(ax[0] / l) * s, (ax[1] / l) * s, (ax[2] / l) * s, Math.cos(a / 2)];
};
let seed = 11;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647 - 0.5;
};
const P0 = (pos, rot, t) => ({ pos, rot, src: 'grip', t });
// a hand's poses: the grip, and the target ray 6 cm forward and 40 degrees down (a real controller's ray is not its grip)
const posesOf = (grip, t, drop = false) => {
  const ray = {
    pos: grip.pos.map((v, i) => v + qrot(grip.rot, [0, 0, -0.06])[i]),
    rot: qmul(grip.rot, qax([1, 0, 0], -0.7)),
    t,
  };
  return { grip: drop ? null : { ...grip, t }, hand: null, ray };
};

test("twoBegin fixes each hand's source; twoFollow holds a dropout (the ray is never used), a jump, and rebases after holdFrames", () => {
  const a = P0([-0.15, 1.2, -0.5], [0, 0, 0, 1], 0),
    b = P0([0.15, 1.2, -0.5], [0, 0, 0, 1], 0);
  let st = GR.twoBegin([posesOf(a, 0), posesOf(b, 0)]);
  assert.deepEqual(st.src, ['grip', 'grip']);
  let r = GR.twoFollow(st, [posesOf(a, 11), posesOf(b, 11)]);
  assert.equal(r.why, 'ok');
  assert.deepEqual(r.poses[0].pos, a.pos);
  r = GR.twoFollow(r.st, [posesOf(a, 22, true), posesOf(b, 22)]);
  assert.equal(r.poses, null, 'a grip dropout holds');
  assert.equal(r.why, 'src', 'the ray answered alone and was refused');
  r = GR.twoFollow(r.st, [posesOf(a, 33), posesOf({ ...b, pos: [0.65, 1.2, -0.5] }, 33)]);
  assert.equal(r.why, 'jump');
  assert.equal(r.poses, null);
  let s2 = r.st,
    k = 0;
  for (; k <= GR.GRAB.holdFrames && r.why !== 'rebase'; k++) {
    r = GR.twoFollow(s2, [posesOf(a, 44 + k * 11, true), posesOf(b, 44 + k * 11)]);
    s2 = r.st;
  }
  assert.equal(r.why, 'rebase', 'after holdFrames the poses are accepted again');
  assert.ok(k >= GR.GRAB.holdFrames - 2, 'not before: ' + k);
  assert.deepEqual(r.st.src, ['ray', 'grip']);
  assert.equal(GR.twoBegin([posesOf(a, 0), {}]), null);
});

test('spin rigid: every layer takes the same turn, no velocity is kept or gained, the release leaves nothing spinning', () => {
  const st = SP.create();
  // a one-hand carry first: the insides lag and carry a velocity
  for (let k = 0; k < 40; k++) SP.step(st, 1 / 90, { dq: qax([0, 1, 0], 0.03) });
  assert.ok(Math.hypot(...st.w[1]) > 0.1, 'the one-hand carry left the agents spinning');
  const relBefore = rel(st.q[1], st.q[0]);
  SP.step(st, 1 / 90, { dq: [0, 0, 0, 1], rigid: true });
  for (let l = 0; l < 3; l++) assert.equal(Math.hypot(...st.w[l]), 0);
  for (let k = 0; k < 90; k++) {
    SP.step(st, 1 / 90, { dq: qax([1, 1, 0], 0.05), rigid: true });
    assert.ok(
      Math.abs(rel(st.q[1], st.q[0]) - relBefore) < 1e-6,
      'the agents keep their orientation relative to the glass',
    );
  }
  SP.step(st, 1 / 90, { release: true });
  const q = st.q.map((x) => x.slice());
  for (let k = 0; k < 180; k++) SP.step(st, 1 / 90, {});
  for (let l = 0; l < 3; l++)
    assert.ok(rel(st.q[l], q[l]) < 1e-4, 'nothing turns after the release, layer ' + l);
});

// the pipeline of ctl: maybePinch (rigid identity) -> pinchBegin in the next frame -> pinchTick (twoFollow, solve, rigid dq) ->
// endPinch + carryOn (rebegin from the sphere as it is) -> release
function sim({
  axis,
  deg,
  frames = 360,
  noise = 0.0005,
  rnoise = 0.0015,
  dropEvery = 17,
  longDrop = null,
}) {
  const c0 = [0, 1.3, -0.6],
    L0 = [-0.17, 1.3, -0.6],
    R0 = [0.17, 1.3, -0.6];
  const body = { pos: c0.slice(), s: 0.5, spin: SP.create() };
  // the insides lag 12 degrees from an earlier one-hand turn
  body.spin.q[1] = qax([0, 1, 0], 0.21);
  SP.step(body.spin, 1 / 90, { dq: [0, 0, 0, 1], rigid: true });
  const relAgents = rel(body.spin.q[1], body.spin.q[0]);
  const hands = (t) => {
    const R = qax(axis, ((deg * Math.PI) / 180) * Math.min(1, t / (frames * 0.8)));
    const sway = [0.05 * Math.sin(t / 30), 0.03 * Math.sin(t / 23), 0.02 * Math.cos(t / 41)];
    const n = () => rnd() * 2 * noise,
      nq = () => qmul(qax([1, 0, 0], rnd() * 2 * rnoise), qax([0, 1, 0], rnd() * 2 * rnoise));
    return [L0, R0].map((p) => {
      const v = qrot(R, [p[0] - c0[0], p[1] - c0[1], p[2] - c0[2]]);
      return {
        pos: [
          c0[0] + v[0] + sway[0] + n(),
          c0[1] + v[1] + sway[1] + n(),
          c0[2] + v[2] + sway[2] + n(),
        ],
        rot: qmul(nq(), R),
        R,
      };
    });
  };
  let two = null,
    st = null,
    q = [0, 0, 0, 1];
  const out = [];
  for (let f = 0; f < frames; f++) {
    const t = (f * 1000) / 90,
      H = hands(f);
    const dropHand =
      dropEvery && f > 5 && f % dropEvery === 0
        ? f % 2
        : longDrop && f >= longDrop[0] && f < longDrop[1]
          ? 0
          : -1;
    const ps = H.map((h, i) => posesOf(h, t, i === dropHand));
    const prev = { pos: body.pos.slice(), q0: body.spin.q[0].slice() };
    let why = 'begin';
    if (!two) {
      const b = GR.twoBegin(ps);
      if (b) {
        two = b;
        st = XS.beginRot(
          body.s,
          body.pos,
          b.poses[0].pos,
          b.poses[1].pos,
          b.poses[0].rot,
          b.poses[1].rot,
        );
        q = [0, 0, 0, 1];
      }
    } else {
      const r = GR.twoFollow(two, ps);
      two = r.st;
      why = r.why;
      if (r.why === 'rebase') {
        st = XS.beginRot(
          body.s,
          body.pos,
          r.poses[0].pos,
          r.poses[1].pos,
          r.poses[0].rot,
          r.poses[1].rot,
        );
        q = [0, 0, 0, 1];
      } else if (r.why === 'ok') {
        const res = XS.twoHandRotScale(
          st,
          r.poses[0].pos,
          r.poses[1].pos,
          r.poses[0].rot,
          r.poses[1].rot,
        );
        const dq = XS.rotDelta(q, res.q);
        q = res.q;
        SP.step(body.spin, 1 / 90, { dq, rigid: true });
        body.pos = res.centre.slice();
        body.s = res.scale;
      }
    }
    out.push({
      f,
      why,
      H,
      prev,
      pos: body.pos.slice(),
      q0: body.spin.q[0].slice(),
      q1: body.spin.q[1].slice(),
      relAgents,
    });
  }
  return { out, body, relAgents };
}

test('transition continuity: the frame the second hand begins moves nothing; the solve at the begin poses is the identity', () => {
  for (let k = 0; k < 50; k++) {
    const c = [rnd(), 1.3 + rnd(), -0.6 + rnd()],
      L = [c[0] - 0.15 + rnd() * 0.1, c[1] + rnd() * 0.1, c[2] + rnd() * 0.1],
      R = [c[0] + 0.15 + rnd() * 0.1, c[1] + rnd() * 0.1, c[2] + rnd() * 0.1];
    const rl = qax([rnd(), rnd(), rnd() + 0.01], rnd() * 6),
      rr = qax([rnd(), rnd(), rnd() + 0.01], rnd() * 6);
    const st = XS.beginRot(0.7, c, L, R, rl, rr);
    const res = XS.twoHandRotScale(st, L, R, rl, rr);
    assert.ok(dist(res.centre, c) < 0.001, 'no jump of the centre');
    assert.ok(qang(res.q) < 0.1, 'no turn');
    assert.ok(Math.abs(res.scale - 0.7) < 1e-3);
  }
  const { out } = sim({ axis: [0, 1, 0], deg: 60 });
  assert.ok(
    dist(out[0].pos, out[0].prev.pos) === 0 && rel(out[0].q0, out[0].prev.q0) < 1e-4,
    'the begin frame moves nothing',
  );
});

test('rotation sweep with two moving noisy hands and dropouts: the sphere turns with the hands, never jumps, the agents never spin', () => {
  for (const [axis, deg] of [
    [[0, 1, 0], 170],
    [[0, 0, 1], 120],
    [[1, 0, 0], 120],
    [[1, 1, 1], 150],
    [[0, 1, 0], -170],
  ]) {
    const { out, relAgents } = sim({ axis, deg });
    let held = 0;
    for (let i = 1; i < out.length; i++) {
      const a = out[i - 1],
        b = out[i];
      if (b.why !== 'ok') {
        held++;
        assert.ok(
          dist(b.pos, b.prev.pos) === 0 && rel(b.q0, b.prev.q0) < 1e-4,
          'a held frame moves nothing',
        );
        continue;
      }
      // a step is the hands' own step (since the last frame that moved), never more: 3 mm / 1.5 degree a frame here at most
      assert.ok(
        dist(b.pos, b.prev.pos) < 0.006,
        `centre step ${dist(b.pos, b.prev.pos)} at ${b.f} (${axis} ${deg})`,
      );
      assert.ok(
        rel(b.q0, b.prev.q0) < 3,
        `glass step ${rel(b.q0, b.prev.q0)} deg at ${b.f} (${axis} ${deg})`,
      );
      assert.ok(
        Math.abs(rel(b.q1, b.q0) - relAgents) < 0.1,
        `the agents turned relative to the glass at ${b.f}`,
      );
    }
    assert.ok(
      held >= 15,
      'the dropouts were held: ' +
        held +
        ' ' +
        out
          .filter((x) => x.why !== 'ok')
          .map((x) => x.f + x.why)
          .join(','),
    );
    // the glass follows the hands' turn (the rigid rotation of the hands about the centre)
    const last = out[out.length - 1];
    assert.ok(
      rel(last.q0, last.H[0].R) < 2.5,
      `the glass follows the hands: ${rel(last.q0, last.H[0].R)} deg (${axis} ${deg})`,
    );
  }
});

test('a long dropout rebases without a jump (the solve begins again from the sphere as it is)', () => {
  const { out } = sim({
    axis: [0, 1, 0],
    deg: 90,
    dropEvery: 0,
    longDrop: [100, 100 + GR.GRAB.holdFrames + 5],
  });
  const rb = out.findIndex((x) => x.why === 'rebase');
  assert.ok(rb > 0, 'rebased');
  assert.ok(
    dist(out[rb].pos, out[rb].prev.pos) === 0 && rel(out[rb].q0, out[rb].prev.q0) < 1e-4,
    'the rebase frame moves nothing',
  );
  assert.ok(dist(out[rb + 1].pos, out[rb + 1].prev.pos) < 0.006, 'nor the frame after it');
});

test('two hands -> one hand: the carry-on begins from the sphere as it is (position and orientation): zero jump with a moving hand', () => {
  const { out, body } = sim({ axis: [0, 1, 0], deg: 70, frames: 200 });
  const last = out[out.length - 1];
  // the left hand carries on: grabBegin + rotBegin from the CURRENT body in the frame, then it follows the hand that keeps moving
  const pose0 = { pos: last.H[0].pos, rot: last.H[0].rot, src: 'grip', t: 0 };
  const g = GR.grabBegin(pose0, body.pos);
  let rs = rotBegin(pose0.rot, body.spin.q[0]);
  const f1 = GR.grabFollow(g, { ...pose0, t: 11 });
  assert.ok(dist(f1.pos, body.pos) < 1e-9, 'the first frame of the carry-on moves nothing');
  const r1 = rotFollow(rs, pose0.rot, body.spin.q[0], 1 / 90);
  assert.ok(qang(r1.dq) < 1e-6, 'nor turns it');
  // the hand moves on 1 cm and turns 1 degree: the sphere follows by exactly that
  const pose1 = {
    pos: [pose0.pos[0] + 0.01, pose0.pos[1], pose0.pos[2]],
    rot: qmul(qax([0, 1, 0], Math.PI / 180), pose0.rot),
    src: 'grip',
    t: 22,
  };
  const f2 = GR.grabFollow(f1.st, pose1);
  assert.ok(dist(f2.pos, body.pos) < 0.012 + (0.2 * Math.PI) / 180, 'a hand step, no more');
  rs = r1.st;
  const r2 = rotFollow(rs, pose1.rot, body.spin.q[0], 1 / 90, { cutoffHz: 0 });
  assert.ok(Math.abs(qang(r2.dq) - 1) < 0.01);
});

// ---- crossed arms. The line right - left turns half way round; the sphere must follow continuously (no flip).
const detQ = (q) => {
  const n = Math.hypot(...q);
  return n > 0 ? 1 : 0;
}; // a unit quaternion is a proper rotation (det +1) by construction
test('crossed arms: the right hand sweeps from the right of the left hand to its left (above, below, through): the turn is continuous, proper, the near point consistent', () => {
  const Lh = [0, 1.3, -0.5];
  for (const lift of [0.25, -0.25, 0.08, 0]) {
    seed = 5;
    const st = XS.beginRot(1, [0, 1.3, -0.9], Lh, [0.3, 1.3, -0.5], [0, 0, 0, 1], [0, 0, 0, 1]);
    const N = 360;
    let qprev = [0, 0, 0, 1],
      worst = 0,
      near0 = null,
      nearPrev = null,
      worstNear = 0;
    for (let f = 0; f <= N; f++) {
      const a = (Math.PI * f) / N; // the right hand's angle round the left one: 0 -> pi
      // above / below the left hand in y (lift), or round it in the horizontal plane (lift 0: the arms cross in front of the chest)
      const R = lift
        ? [
            Lh[0] + 0.3 * Math.cos(a) + rnd() * 0.002,
            Lh[1] + lift * Math.sin(a) + rnd() * 0.002,
            Lh[2] + rnd() * 0.002,
          ]
        : [
            Lh[0] + 0.3 * Math.cos(a) + rnd() * 0.002,
            Lh[1] + rnd() * 0.002,
            Lh[2] - 0.3 * Math.sin(a) + rnd() * 0.002,
          ];
      // the controllers turn with the line (as hands do), plus a little noise
      const rr = qax([0, 1, 0], -a + rnd() * 0.02),
        rl = qax([0, 1, 0], -a + rnd() * 0.02);
      const r = XS.twoHandRotScale(st, Lh, R);
      assert.ok(
        Number.isFinite(r.scale) && r.centre.every(Number.isFinite) && r.q.every(Number.isFinite),
        'finite',
      );
      assert.ok(Math.abs(Math.hypot(...r.q) - 1) < 1e-4 && detQ(r.q) === 1, 'a proper rotation');
      const dq = XS.rotDelta(qprev, r.q);
      worst = Math.max(worst, qang(dq));
      qprev = r.q;
      const n = qrot(r.q, [0, 0, -1]); // a fixed sphere point (its near side)
      if (nearPrev) worstNear = Math.max(worstNear, dist(n, nearPrev));
      nearPrev = n;
      near0 = near0 || n;
    }
    assert.ok(worst < 4, 'per-frame turn small: ' + worst.toFixed(2) + ' (lift ' + lift + ')');
    assert.ok(worstNear < 0.08, 'the near point never jumps: ' + worstNear.toFixed(3));
  }
});

test('crossed arms with the head turning and an identity-ordered pair: swapping the pair order changes nothing; the same sweep both ways agrees', () => {
  const sweep = (swap) => {
    const st = XS.beginRot(
      1,
      [0, 1.3, -0.9],
      swap ? [0.3, 1.3, -0.5] : [0, 1.3, -0.5],
      swap ? [0, 1.3, -0.5] : [0.3, 1.3, -0.5],
    );
    const qs = [];
    for (let f = 0; f <= 200; f++) {
      const a = (Math.PI * f) / 200 + 0.4 * Math.sin(f / 30); // the head turn adds a yaw wobble to the line
      const Lp = [0, 1.3, -0.5],
        Rp = [0.3 * Math.cos(a), 1.3 + 0.1 * Math.sin(a), -0.5 + 0.3 * Math.sin(a) * 0.5];
      const r = swap ? XS.twoHandRotScale(st, Rp, Lp) : XS.twoHandRotScale(st, Lp, Rp);
      qs.push(r);
    }
    return qs;
  };
  const a = sweep(false),
    b = sweep(true);
  for (let i = 1; i < a.length; i++)
    assert.ok(qang(XS.rotDelta(a[i - 1].q, a[i].q)) < 6, 'continuous');
  for (let i = 0; i < a.length; i++)
    assert.ok(rel(a[i].q, b[i].q) < 0.5, 'order of the pair does not matter');
});

test('hands through one point: orientation and scale are held (no NaN, no jump)', () => {
  const Lh = [0, 1.3, -0.5];
  const st = XS.beginRot(1.2, [0, 1.3, -0.9], Lh, [0.3, 1.3, -0.5]);
  let prev = null;
  for (let f = 0; f <= 100; f++) {
    const x = 0.3 - (0.6 * f) / 100; // straight through the left hand
    const r = XS.twoHandRotScale(st, Lh, [x, 1.3, -0.5]);
    assert.ok(
      Number.isFinite(r.scale) && r.centre.every(Number.isFinite) && r.q.every(Number.isFinite),
    );
    if (prev && Math.abs(x) < 0.03) {
      assert.ok(qang(XS.rotDelta(prev.q, r.q)) < 1e-6, 'held');
    }
    if (prev) assert.ok(Math.abs(r.scale - prev.scale) < 0.15, 'no scale jump');
    prev = r;
  }
});

test('crossed arms with controllers that do not turn with the line: the roll is faded, not flipped (continuous, finite)', () => {
  const Lh = [0, 1.3, -0.5],
    I = [0, 0, 0, 1];
  seed = 9;
  const st = XS.beginRot(1, [0, 1.3, -0.9], Lh, [0.3, 1.3, -0.5], I, I);
  let prev = [0, 0, 0, 1],
    worst = 0;
  for (let f = 0; f <= 360; f++) {
    const a = (Math.PI * f) / 360;
    const R = [0.3 * Math.cos(a) + rnd() * 0.002, 1.3 + 0.25 * Math.sin(a), -0.5 + rnd() * 0.002];
    const r = XS.twoHandRotScale(
      st,
      Lh,
      R,
      qax([1, 0, 0], rnd() * 0.02),
      qax([0, 0, 1], rnd() * 0.02),
    );
    assert.ok(r.q.every(Number.isFinite));
    worst = Math.max(worst, qang(XS.rotDelta(prev, r.q)));
    prev = r.q;
  }
  assert.ok(worst < 4, 'step ' + worst);
});
