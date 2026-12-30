// near grab without the ray. No DOM; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../../src/orberad_xr/static/math/near.js';
const NN = N;

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const orb = (id, pos, r = 0.05) => ({ kind: 'agent', id, pos, r });
const shell = (id, pos, r) => ({ kind: 'group', id, pos, r });
const panel = (id, pos) => ({
  kind: 'panel',
  id,
  pos,
  normal: [0, 0, 1],
  right: [1, 0, 0],
  up: [0, 1, 0],
  w: 0.9,
  h: 1.125,
});

test('an orb is touched within its radius + 6 cm, + its grab padding (15 cm) when the ray points at it; the glass within its band; a panel within 8 cm of its plane', () => {
  const K0 = NN.NEAR.agentPadK;
  NN.NEAR.agentPadK = 1e3; // a huge K = the old fixed paddings (the maxima)
  try {
    const c = [orb('a', [0, 1.3, -0.6])];
    assert.deepEqual(N.nearTarget([0, 1.3, -0.6 + 0.1], c), { kind: 'agent', id: 'a' });
    assert.equal(
      N.nearTarget([0, 1.3, -0.6 + 0.12], c),
      null,
      'not pointed at: only at its orb (+ 6 cm)',
    );
    const pc = [{ ...c[0], padded: true }];
    assert.deepEqual(
      N.nearTarget([0, 1.3, -0.6 + 0.18], pc),
      { kind: 'agent', id: 'a' },
      'pointed at: in the padding',
    );
    assert.equal(N.nearTarget([0, 1.3, -0.6 + 0.21], pc), null);
    const g = [shell('g', [0, 1.3, -1], 0.4)];
    assert.deepEqual(N.nearTarget([0, 1.3, -1 + 0.43], g), { kind: 'group', id: 'g' });
    // inside counts like the glass, and so does a buffer of grabBuffer (0.15 m) outside it
    assert.deepEqual(
      N.nearTarget([0, 1.3, -1 + 0.2], g),
      { kind: 'group', id: 'g' },
      'deep inside grabs the sphere too',
    );
    assert.deepEqual(N.nearTarget([0, 1.3, -1], g), { kind: 'group', id: 'g' }, 'at the centre');
    assert.deepEqual(
      N.nearTarget([0, 1.3, -1 + 0.4 + 0.14], g),
      { kind: 'group', id: 'g' },
      'in the buffer',
    );
    assert.equal(N.nearTarget([0, 1.3, -1 + 0.4 + 0.17], g), null, 'past the buffer');
    const p = [panel('q', [0, 1.5, -0.8])];
    assert.deepEqual(N.nearTarget([0.3, 1.7, -0.75], p), { kind: 'panel', id: 'q' });
    assert.equal(N.nearTarget([0.3, 1.7, -0.6], p), null, 'too far from the plane');
    assert.equal(N.nearTarget([0.6, 1.7, -0.78], p), null, 'beside the rectangle');
  } finally {
    NN.NEAR.agentPadK = K0;
  }
});

test('priority agent > crystal > shell > panel; the agent inside a sphere wins over its glass', () => {
  const cands = [
    shell('g', [0, 1.3, -1], 0.3),
    orb('a', [0, 1.3, -0.72]),
    { kind: 'project', id: 'p', pos: [0.02, 1.3, -0.72], r: 0.07 },
    panel('q', [0, 1.3, -0.69]),
  ];
  assert.deepEqual(N.nearTarget([0, 1.3, -0.7], cands), { kind: 'agent', id: 'a' });
  assert.deepEqual(
    N.nearTarget(
      [0, 1.3, -0.7],
      cands.filter((c) => c.kind !== 'agent'),
    ),
    { kind: 'project', id: 'p' },
  );
  assert.deepEqual(
    N.nearTarget(
      [0, 1.3, -0.7],
      cands.filter((c) => c.kind === 'group' || c.kind === 'panel'),
    ),
    { kind: 'group', id: 'g' },
  );
  // two orbs: the deeper one
  assert.deepEqual(N.nearTarget([0, 1, 0], [orb('x', [0.06, 1, 0]), orb('y', [0.02, 1, 0])]), {
    kind: 'agent',
    id: 'y',
  });
});

test('hysteresis: the current target stays a little past its zone, a higher priority takes over at once', () => {
  const a = orb('a', [0, 1, 0]);
  const edge = [0, 1, 0.1 + 0.02]; // outside the plain zone (0.11), inside 1.3x
  assert.equal(N.nearTarget(edge, [a]), null);
  assert.deepEqual(N.nearTarget(edge, [a], { kind: 'agent', id: 'a' }), { kind: 'agent', id: 'a' });
  assert.equal(N.nearTarget([0, 1, 0.2], [a], { kind: 'agent', id: 'a' }), null);
  const g = shell('g', [0, 1, -0.5], 0.45);
  assert.deepEqual(N.nearTarget([0, 1, -0.04], [g, a], { kind: 'group', id: 'g' }), {
    kind: 'agent',
    id: 'a',
  });
});

test('grab offset: the object keeps its place relative to the hand through moves and turns', () => {
  const yaw = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
  const hand = { pos: [0.2, 1.2, -0.4], rot: yaw(0.3) };
  const obj = { pos: [0.25, 1.25, -0.55], rot: [0, 0, 0, 1] };
  const off = N.grabOffset(hand, obj);
  const same = N.follow(hand, off);
  same.pos.forEach((v, i) => near(v, obj.pos[i], 1e-9));
  const moved = N.follow({ pos: [0.5, 1.2, -0.4], rot: hand.rot }, off);
  near(moved.pos[0], 0.55, 1e-9);
  const turned = N.follow({ pos: hand.pos, rot: yaw(0.3 + Math.PI) }, off);
  near(turned.pos[0], 0.2 - 0.05, 1e-9);
  near(turned.pos[2], -0.4 + 0.15, 1e-9);
  near(Math.abs(N.qmul(turned.rot, N.qinv(yaw(Math.PI)))[3]), 1, 1e-9);
});

test('hand velocity: mean over the last 120 ms', () => {
  const s = [];
  for (let t = 0; t <= 300; t += 10) s.push({ t, p: [t < 150 ? 0 : (t - 150) * 0.002, 1, 0] });
  const v = N.handVelocity(s);
  near(v[0], 2, 1e-9);
  assert.deepEqual(N.handVelocity([]), [0, 0, 0]);
  assert.deepEqual(
    N.handVelocity([
      { t: 0, p: [0, 0, 0] },
      { t: 0, p: [1, 0, 0] },
    ]),
    [0, 0, 0],
  );
});

test('a small sphere whose glass the hand touches wins over a big one the hand is inside; the buffer is tunable', () => {
  const big = shell('big', [0, 1.5, 0], 2),
    small = shell('s', [0.3, 1.3, -0.6], 0.2);
  assert.deepEqual(N.nearTarget([0.3, 1.3, -0.4], [big, small]), { kind: 'group', id: 's' });
  assert.deepEqual(N.nearTarget([0, 1.3, -0.3], [big, small]), { kind: 'group', id: 'big' });
  const keep = N.NEAR.grabBuffer;
  try {
    N.NEAR.grabBuffer = 0.3;
    assert.deepEqual(N.nearTarget([0.3, 1.3, -0.6 + 0.2 + 0.25], [small]), {
      kind: 'group',
      id: 's',
    });
    N.NEAR.grabBuffer = 0;
    assert.equal(N.nearTarget([0.3, 1.3, -0.6 + 0.2 + 0.1], [small]), null);
  } finally {
    N.NEAR.grabBuffer = keep;
  }
  assert.ok(
    N.inSphereReach([0, 1.5, 0.5], [0, 1.5, 0], 2) &&
      N.inSphereReach([0, 1.5, 2.1], [0, 1.5, 0], 2) &&
      !N.inSphereReach([0, 1.5, 2.3], [0, 1.5, 0], 2),
  );
});

test('a padded project is taken from its orb r + 0.15 m, an unpadded only at + 0.06', () => {
  const K0 = NN.NEAR.agentPadK;
  NN.NEAR.agentPadK = 1e3; // a huge K = the old fixed paddings (the maxima)
  try {
    const r = 0.07;
    const base = { kind: 'project', id: 'p', pos: [0, 1.3, -0.6], r };
    const padded = [{ ...base, padded: true }];
    const at = (d) => [0, 1.3, -0.6 + r + d];
    assert.deepEqual(N.nearTarget(at(0.06), [base]), { kind: 'project', id: 'p' });
    assert.equal(N.nearTarget(at(0.07), [base]), null);
    assert.equal(N.nearTarget(at(0.1), [base]), null);
    assert.deepEqual(N.nearTarget(at(0.15), padded), { kind: 'project', id: 'p' });
    assert.deepEqual(N.nearTarget(at(0.1), padded), { kind: 'project', id: 'p' });
    assert.equal(N.nearTarget(at(0.21), padded), null);
  } finally {
    NN.NEAR.agentPadK = K0;
  }
});

test('the agent padding is relative to the drawn radius (a tiny sphere: 3 cm off is not taken, touching is)', () => {
  assert.equal(N.NEAR.agentPadK, 1);
  assert.equal(N.NEAR.agentPadMin, 0.005);
  assert.equal(N.NEAR.agentPad, 0.15);
  near(N.padFor(0.01, 0.15), 0.01);
  near(N.padFor(0.001, 0.15), 0.005, 1e-12); // never below agentPadMin
  near(N.padFor(0.5, 0.15), 0.15); // a big agent keeps the old 15 cm
  near(N.padFor(0.5, 0.06), 0.06); // and the unpadded orbPad stays the most for an unpointed one
  const tiny = { kind: 'agent', id: 't', pos: [0, 1.3, -0.6], r: 0.008 }; // an agent in a sphere scaled down to ~0.15x
  const at = (d) => [0, 1.3, -0.6 + tiny.r + d];
  for (const c of [tiny, { ...tiny, padded: true }]) {
    assert.equal(N.nearTarget(at(0.03), [c]), null, '3 cm off its orb: not selected');
    assert.deepEqual(N.nearTarget(at(0.004), [c]), { kind: 'agent', id: 't' }, 'touching it');
    assert.deepEqual(N.nearTarget([0, 1.3, -0.6], [c]), { kind: 'agent', id: 't' }, 'inside it');
  }
  // a normal agent (r 0.06 drawn) pointed at: taken from up to 6 cm (K x r), not 15
  const n = { kind: 'agent', id: 'n', pos: [0, 1.3, -0.6], r: 0.06, padded: true };
  assert.deepEqual(N.nearTarget([0, 1.3, -0.6 + 0.06 + 0.055], [n]), { kind: 'agent', id: 'n' });
  assert.equal(N.nearTarget([0, 1.3, -0.6 + 0.06 + 0.07], [n]), null);
  // the sphere around a tiny agent still takes the hand that is near the agent but not on it
  const g = { kind: 'group', id: 'g', pos: [0, 1.3, -0.6], r: 0.05 };
  assert.deepEqual(N.nearTarget(at(0.03), [tiny, g]), { kind: 'group', id: 'g' });
});
