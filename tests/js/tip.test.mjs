// Tip targeting. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as NN from '../../src/orberad_xr/static/math/near.js';
import * as T from '../../src/orberad_xr/static/grab/tip.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('the tip inside agent A while B is 2 cm away picks A', () => {
  const A = { kind: 'agent', id: 'A', pos: [0, 0, 0], r: 0.1 };
  const B = { kind: 'agent', id: 'B', pos: [0, 0, 0.17], r: 0.1 }; // tip z 0.05 -> surface d 0.02
  near(T.surfDist([0, 0, 0.05], B), 0.02);
  const r = T.tipPick([0, 0, 0.05], [A, B]);
  assert.equal(r.id, 'A');
  assert.equal(r.kind, 'agent');
  near(r.d, 0);
});

test('inside two overlapping candidates the smaller radius wins', () => {
  const big = { kind: 'agent', id: 'big', pos: [0, 0, 0], r: 0.1 };
  const small = { kind: 'agent', id: 'small', pos: [0.02, 0, 0], r: 0.05 };
  const r = T.tipPick([0.01, 0, 0], [big, small]);
  assert.equal(r.id, 'small');
  near(r.r, 0.05);
});

test('a project at d 0.01 beats an agent at d 0.03 (no kind priority)', () => {
  const proj = { kind: 'project', id: 'p', pos: [0, 0, 0], r: 0.1 };
  const agent = { kind: 'agent', id: 'a', pos: [0, 0, 0.05], r: 0.03 };
  // tip [0,0,0.11]: proj d = 0.11 - 0.10 = 0.01; agent d = 0.06 - 0.03 = 0.03
  const r = T.tipPick([0, 0, 0.11], [agent, proj]);
  assert.equal(r.kind, 'project');
  assert.equal(r.id, 'p');
  near(r.d, 0.01);
});

test('hysteresis: prev stays unless the best is nearer by more than hyst, or contains the tip, or prev is out of reach + hyst', () => {
  const K0 = NN.NEAR.agentPadK,
    M0 = NN.NEAR.agentPadMin;
  NN.NEAR.agentPadK = 1e3;
  NN.NEAR.agentPadMin = 1e3; // the old fixed reach (the maximum) for these point candidates
  try {
    const A = { kind: 'agent', id: 'A', pos: [0, 0, 0.05], r: 0 };
    const B4 = { kind: 'agent', id: 'B', pos: [0, 0, 0.04], r: 0 };
    const B2 = { kind: 'agent', id: 'B', pos: [0, 0, 0.02], r: 0 };
    const tip = [0, 0, 0];
    assert.equal(T.tipPick(tip, [A, B4], { kind: 'agent', id: 'A' }).id, 'A');
    assert.equal(T.tipPick(tip, [A, B2], { kind: 'agent', id: 'A' }).id, 'B');
    // prev outside reach + hyst: the best wins even though prev is in the list
    const farA = { kind: 'agent', id: 'A', pos: [0, 0, 0.2], r: 0 };
    const nearB = { kind: 'agent', id: 'B', pos: [0, 0, 0.1], r: 0 };
    assert.equal(T.tipPick(tip, [farA, nearB], { kind: 'agent', id: 'A' }).id, 'B');
  } finally {
    NN.NEAR.agentPadK = K0;
    NN.NEAR.agentPadMin = M0;
  }
});

test('inside beats prev even when the difference is smaller than hyst', () => {
  const outside = { kind: 'agent', id: 'A', pos: [0, 0, 0.11], r: 0.1 }; // d = 0.01
  const inside = { kind: 'agent', id: 'B', pos: [0, 0, 0], r: 0.1 }; // d = 0
  const r = T.tipPick([0, 0, 0], [outside, inside], { kind: 'agent', id: 'A' });
  assert.equal(r.id, 'B');
  near(r.d, 0);
});

test('nothing within reach gives null; non-finite inputs give null; other kinds are ignored', () => {
  const far = [{ kind: 'agent', id: 'a', pos: [0, 0, 0.5], r: 0.1 }];
  assert.equal(T.tipPick([0, 0, 0], far), null);
  assert.equal(T.tipPick([NaN, 0, 0], [{ kind: 'agent', id: 'a', pos: [0, 0, 0], r: 0.1 }]), null);
  assert.equal(T.tipPick([0, 0, 0], [{ kind: 'agent', id: 'a', pos: [0, NaN, 0], r: 0.1 }]), null);
  assert.equal(T.tipPick([0, 0, 0], [{ kind: 'group', id: 'g', pos: [0, 0, 0], r: 1 }]), null);
  assert.equal(T.tipPick([0, 0, 0], null), null);
  assert.equal(T.tipPick([0, 0, 0], []), null);
  // a candidate just past reach is out
  assert.equal(T.tipPick([0, 0, 0], [{ kind: 'agent', id: 'a', pos: [0, 0, 0.13], r: 0 }]), null);
});

test('the tip reach is relative to the drawn radius: a tiny agent 3 cm away is not picked, touching it is', () => {
  const tiny = { kind: 'agent', id: 't', pos: [0, 0, 0], r: 0.008 };
  assert.equal(T.tipPick([0, 0, 0.008 + 0.03], [tiny]), null);
  assert.equal(T.tipPick([0, 0, 0.008 + 0.004], [tiny]).id, 't');
  assert.equal(T.tipPick([0, 0, 0.002], [tiny]).id, 't'); // inside
  // hysteresis scales with it: a tiny prev is dropped just past its own small reach
  assert.equal(T.tipPick([0, 0, 0.008 + 0.012], [tiny], { kind: 'agent', id: 't' }), null);
  // a big agent keeps the old 12 cm
  const big = { kind: 'agent', id: 'b', pos: [0, 0, 0], r: 0.3 };
  assert.equal(T.tipPick([0, 0, 0.3 + 0.11], [big]).id, 'b');
  assert.equal(T.tipPick([0, 0, 0.3 + 0.13], [big]), null);
});
