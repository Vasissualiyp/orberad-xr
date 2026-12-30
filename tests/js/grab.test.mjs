// the rigid carry (grab/grab.js) — pose validity, source picking, dropout holds, src rebase, push. No DOM; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as GR from '../../src/orberad_xr/static/grab/grab.js';
import { qmul, qrot } from '../../src/orberad_xr/static/math/near.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const yawQuat = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];

test('poseOk: pos 3 finite, rot 4 finite, quaternion length within 0.9 .. 1.1', () => {
  const rows = [
    [{ pos: [0, 0, 0], rot: [0, 0, 0, 1] }, true, 'unit'],
    [{ pos: [1, 2, 3], rot: [0, 0, 0, 1.05] }, true, 'length 1.05'],
    [{ pos: [1, 2, 3], rot: [0, 0, 0, 0.9] }, true, 'length 0.9 (inclusive)'],
    [{ pos: [1, 2, 3], rot: [0, 0, 0, 1.1] }, true, 'length 1.1 (inclusive)'],
    [{ pos: [1, 2, 3], rot: [0, 0, 0, 0.89] }, false, 'too short'],
    [{ pos: [1, 2, 3], rot: [0, 0, 0, 1.11] }, false, 'too long'],
    [{ pos: [NaN, 0, 0], rot: [0, 0, 0, 1] }, false, 'NaN pos'],
    [{ pos: [Infinity, 0, 0], rot: [0, 0, 0, 1] }, false, 'Infinity pos'],
    [{ pos: [0, 0], rot: [0, 0, 0, 1] }, false, 'pos length 2'],
    [{ pos: [0, 0, 0, 0], rot: [0, 0, 0, 1] }, false, 'pos length 4'],
    [{ pos: [0, 0, 0], rot: [0, 0, 0] }, false, 'rot length 3'],
    [{ pos: [0, 0, 0], rot: [0, 0, 0, NaN] }, false, 'NaN rot'],
    [{ pos: [0, 0, 0], rot: [0, 0, 0, 0] }, false, 'zero rot'],
    [null, false, 'null'],
    [undefined, false, 'undefined'],
    [{}, false, 'empty'],
  ];
  for (const [pose, want, what] of rows) assert.equal(GR.poseOk(pose), want, what);
});

test('pickPose takes the wanted source only and never falls back; its src is set', () => {
  const pos = [0.1, 1.3, -0.5],
    rot = [0, 0, 0, 1];
  const hand = { pos, rot },
    ray = { pos: [0.3, 1.2, -0.4], rot, src: 'ray' };
  const poses = { grip: null, hand, ray };
  const p = GR.pickPose(poses);
  assert.ok(p);
  assert.equal(p.src, 'hand');
  assert.deepEqual(p.pos, pos);
  assert.equal(GR.pickPose(poses, 'grip'), null);
  const r = GR.pickPose(poses, 'ray');
  assert.equal(r.src, 'ray');
  assert.deepEqual(r.pos, ray.pos);
  assert.equal(GR.pickPose(poses, 'hand').src, 'hand');
  // an invalid wanted pose falls back to no source, not to another one
  assert.equal(GR.pickPose({ grip: { pos: [NaN, 0, 0], rot }, hand, ray }, 'grip'), null);
  const grip = { pos: [0, 0, 0], rot };
  assert.equal(GR.pickPose({ grip, hand: null, ray: null }).src, 'grip');
  assert.equal(GR.pickPose({ grip: null, hand: null, ray: null }), null);
  assert.equal(GR.pickPose(null), null);
});

test('grabBegin refuses a bad pose or object position', () => {
  const pose = { pos: [0, 1.3, 0], rot: [0, 0, 0, 1], src: 'grip', t: 0 };
  assert.equal(GR.grabBegin({ ...pose, pos: [NaN, 0, 0] }, [0, 1.3, -0.5]), null);
  assert.equal(GR.grabBegin(pose, [0, 1.3, NaN]), null);
  assert.equal(GR.grabBegin(pose, [0, 1.3]), null);
  const st = GR.grabBegin(pose, [0.1, 1.3, -0.5]);
  assert.deepEqual(st.local, [0.1, 0, -0.5]);
  assert.equal(st.src, 'grip');
  assert.equal(st.bad, 0);
});

test('a 4 m/s circle carry with jitter, a null, NaN, another source and a 0.5 m spike stays rigid and finite', () => {
  const N = 135,
    c = [0.2, 1.3, -0.6],
    R = 0.5,
    omega = 4 / R;
  const axis = [0.3, 0.8, 0.52],
    al = Math.hypot(...axis),
    ax = axis.map((x) => x / al);
  const hash = (n) => {
    const x = Math.sin(n * 12.9898 + 4.1) * 43758.5453;
    return x - Math.floor(x) - 0.5;
  };
  const poses = [];
  for (let i = 0; i < N; i++) {
    const t = i / 90,
      tms = (i * 1000) / 90;
    const ang = omega * t;
    const jit = [hash(i + 1) * 0.004, hash(i + 101) * 0.004, hash(i + 201) * 0.004];
    const pos = [
      c[0] + R * Math.cos(ang) + jit[0],
      c[1] + R * Math.sin(ang) + jit[1],
      c[2] + jit[2],
    ];
    const a = 0.3 + (0.7 * i) / (N - 1),
      s = Math.sin(a / 2);
    const rot = [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(a / 2)];
    poses.push({ pos, rot, src: 'grip', t: tms });
  }
  const objPos = [0.25, 1.35, -0.5];
  let res = GR.grabBegin(poses[0], objPos);
  assert.ok(res);
  const beginLocal = GR.relTo(poses[0], objPos);
  assert.ok(dist(res.local, beginLocal) < 1e-12);
  let st = res,
    prevPos = res.objPos.slice();
  const rejected = new Map([
    [40, 'bad'],
    [70, 'bad'],
    [90, 'src'],
    [110, 'jump'],
  ]);
  for (let i = 1; i < N; i++) {
    const truePose = poses[i];
    let pose = truePose;
    if (i === 40) pose = null;
    else if (i === 70) pose = { ...truePose, pos: [truePose.pos[0], NaN, truePose.pos[2]] };
    else if (i === 90)
      pose = {
        pos: truePose.pos.map((x, k) => (k === 0 ? x + 0.08 : x)),
        rot: qmul(truePose.rot, yawQuat((40 * Math.PI) / 180)),
        src: 'ray',
        t: truePose.t,
      };
    else if (i === 110)
      pose = { ...truePose, pos: truePose.pos.map((x, k) => (k === 0 ? x + 0.5 : x)) };
    res = GR.grabFollow(st, pose);
    st = res.st;
    assert.equal(res.pos.length, 3);
    assert.ok(res.pos.every(Number.isFinite), 'frame ' + i + ' finite: ' + res.pos);
    if (rejected.has(i)) {
      assert.equal(res.ok, false, 'frame ' + i);
      assert.equal(res.why, rejected.get(i), 'frame ' + i);
      assert.ok(dist(res.pos, prevPos) < 1e-12, 'frame ' + i + ' holds the previous position');
    } else {
      assert.equal(res.ok, true, 'frame ' + i + ' ' + res.why);
      const rel = GR.relTo(truePose, res.pos);
      assert.ok(
        dist(rel, beginLocal) < 1e-3,
        'frame ' + i + ' relTo ' + JSON.stringify(rel) + ' vs ' + JSON.stringify(beginLocal),
      );
    }
    prevPos = res.pos.slice();
  }
});

test('31 consecutive src mismatches hold 30 times and rebase on the 31st', () => {
  const gripPose = { pos: [0.2, 1.3, -0.6], rot: [0, 0, 0, 1], src: 'grip', t: 0 };
  const begin = GR.grabBegin(gripPose, [0.2, 1.3, -0.8]);
  const rayPose = { pos: [0.25, 1.35, -0.55], rot: yawQuat(0.5), src: 'ray', t: 0 };
  let st = begin,
    prev = begin.objPos;
  for (let k = 1; k <= 30; k++) {
    const r = GR.grabFollow(st, { ...rayPose, t: k * 11.1 });
    assert.equal(r.ok, false, 'k ' + k);
    assert.equal(r.why, 'src');
    assert.equal(r.st.bad, k);
    assert.ok(dist(r.pos, prev) < 1e-12, 'held at the previous position');
    assert.equal(r.pos.every(Number.isFinite), true);
    st = r.st;
    prev = r.pos;
  }
  const r31 = GR.grabFollow(st, { ...rayPose, t: 31 * 11.1 });
  assert.equal(r31.ok, true);
  assert.equal(r31.why, 'rebase');
  assert.equal(r31.st.bad, 0);
  const want = rayPose.pos.map((x, i) => x + qrot(rayPose.rot, begin.local)[i]);
  assert.ok(dist(r31.pos, want) < 1e-12, JSON.stringify(r31.pos) + ' vs ' + JSON.stringify(want));
  // a bad pose never rebases, however long it lasts
  let s2 = begin,
    lastBad = null;
  for (let k = 0; k < 40; k++) {
    const r = GR.grabFollow(s2, null);
    assert.equal(r.ok, false);
    assert.equal(r.why, 'bad');
    s2 = r.st;
    lastBad = r;
  }
  assert.ok(dist(lastBad.pos, begin.objPos) < 1e-12);
});

test('grabPush moves along the pose forward axis (-Z) and keeps the distance >= 0.05 m', () => {
  const pose = { pos: [0, 1.3, 0], rot: [0, 0, 0, 1], src: 'grip', t: 0 };
  const st = GR.grabBegin(pose, [0, 1.3, -0.5]);
  assert.deepEqual(st.local, [0, 0, -0.5]);
  const fwd = GR.grabPush(st, 0.2);
  assert.ok(Math.abs(fwd.local[2] - -0.7) < 1e-12);
  assert.ok(Math.abs(Math.hypot(...fwd.local) - 0.7) < 1e-12);
  assert.deepEqual(st.local, [0, 0, -0.5], 'input state not mutated');
  // pulled to the controller: stops at 0.05 m
  const near = GR.grabBegin(pose, [0, 1.3, -0.1]);
  const back = GR.grabPush(near, -0.08);
  assert.ok(Math.hypot(...back.local) >= 0.05 - 1e-12);
  assert.ok(Math.abs(Math.hypot(...back.local) - 0.05) < 1e-9);
  // repeated pulls stay in front at 0.05 m
  let s = back;
  for (let k = 0; k < 10; k++) {
    s = GR.grabPush(s, -0.08);
    assert.ok(Math.hypot(...s.local) >= 0.05 - 1e-12);
    assert.ok(s.local[2] <= -0.049, JSON.stringify(s.local));
  }
  // an offset local keeps its lateral part and its distance
  const off = GR.grabBegin(pose, [0.1, 1.3, -0.5]);
  const moved = GR.grabPush(off, 0.1);
  assert.ok(Math.abs(moved.local[0] - 0.1) < 1e-12 && Math.abs(moved.local[2] - -0.6) < 1e-12);
});

test('the two-hand release grace window (GRAB defaults and graceBegin / inGrace at 0, 149, 150 ms)', () => {
  assert.equal(GR.GRAB.legacy, 0);
  assert.equal(GR.GRAB.releaseGraceMs, 150);
  const gr = GR.graceBegin(0);
  assert.deepEqual(gr, { until: 150 });
  assert.equal(GR.inGrace(gr, 0), true);
  assert.equal(GR.inGrace(gr, 149), true);
  assert.equal(GR.inGrace(gr, 150), false);
  assert.equal(GR.inGrace(gr, 151), false);
  assert.equal(GR.inGrace(null, 0), false);
  assert.equal(GR.graceBegin(0, { ...GR.GRAB, releaseGraceMs: 0 }), null);
  assert.equal(GR.graceBegin(0, { ...GR.GRAB, releaseGraceMs: -10 }), null);
  const g = GR.graceBegin(1000, { releaseGraceMs: 500 });
  assert.deepEqual(g, { until: 1500 });
});
