// soft repulsion inside a group (grab/relax.js). Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as RL from '../../src/orberad_xr/static/grab/relax.js';
import { D } from '../../src/orberad_xr/static/kernel/dims.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const yawQ = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const two = () => [
  { key: 'agent:b', kind: 'agent', id: 'b', r: 0.05, off: [0.02, 0, 0] },
  { key: 'agent:a', kind: 'agent', id: 'a', r: 0.05, off: [0, 0, 0] },
];

test('itemsOf: group frame, agents (no masters), project radii (master or crystal), sorted and rounded', () => {
  const yaw = 0.5,
    centre = [1, 1.2, -2],
    R = 0.6;
  const world = (off) => [
    centre[0] + off[0] * Math.cos(yaw) + off[2] * Math.sin(yaw),
    centre[1] + off[1],
    centre[2] - off[0] * Math.sin(yaw) + off[2] * Math.cos(yaw),
  ];
  const model = {
    groups: [
      { id: 'g1', place: { pos: centre, rot: yawQ(yaw) }, r: R },
      { id: 'g2', place: { pos: [0, 0, 0], rot: [0, 0, 0, 1] }, r: 0.3 },
    ],
    agents: [
      { id: 'b', gid: 'g1', master: false, pos: world([0.1, 0.05, -0.2]), r: 0.05 },
      { id: 'a', gid: 'g1', master: false, pos: world([-0.2, 0, 0.1]), r: 0.04 },
      { id: 'm', gid: 'g1', master: true, pid: 'p1', pos: world([0.3, 0, -0.1]), r: 0.1 },
      { id: 'x', gid: 'g2', master: false, pos: [0, 0, 0], r: 0.05 },
    ],
    projects: [
      { id: 'p1', gid: 'g1', pos: world([0.3, 0, -0.1]), master: 'm' },
      { id: 'p2', gid: 'g1', pos: world([0.4, 0.2, 0.1]), master: null },
    ],
  };
  const it = RL.itemsOf(model, 'g1');
  assert.ok(it);
  assert.deepEqual(it.centre, centre);
  near(it.yaw, yaw, 1e-12);
  assert.equal(it.R, R);
  assert.deepEqual(
    it.items.map((x) => x.key),
    ['agent:a', 'agent:b', 'project:p1', 'project:p2'],
  );
  const get = (k) => it.items.find((x) => x.key === k);
  assert.deepEqual(get('agent:a').off, [-0.2, 0, 0.1]);
  assert.deepEqual(get('agent:b').off, [0.1, 0.05, -0.2]);
  near(get('agent:a').r, 0.04, 1e-12);
  near(get('project:p1').r, 0.1 * 1.15, 1e-12);
  near(get('project:p2').r, D.crystalR * 1.45, 1e-12);
  assert.equal(
    it.items.some((x) => x.key === 'agent:m'),
    false,
    'a master is not an agent item',
  );
  assert.equal(
    it.items.some((x) => x.id === 'x'),
    false,
  );
  assert.equal(RL.itemsOf(model, 'nope'), null);
});

test('two overlapping agents, one pinned: only the other moves, apart to the separation', () => {
  const items = two();
  const before = JSON.stringify(items);
  const sep = 0.05 + 0.05 + RL.RELAX.radius;
  const moves = RL.relax(items, { pinned: new Set(['agent:a']) });
  assert.equal(JSON.stringify(items), before, 'input items not mutated');
  assert.equal(moves.length, 1);
  assert.equal(moves[0].key, 'agent:b');
  const a = items.find((x) => x.key === 'agent:a').off;
  assert.ok(dist(a, [0, 0, 0]) < 1e-12);
  assert.ok(moves[0].off[0] > 0.1, JSON.stringify(moves[0].off));
  assert.ok(dist(moves[0].off, a) >= sep - 1e-3, `distance ${dist(moves[0].off, a)} vs ${sep}`);
});

test('nothing pinned: symmetric apart; R clamps inside the sphere; maxShift caps the move', () => {
  const items = two();
  const sep = 0.05 + 0.05 + RL.RELAX.radius;
  const moves = RL.relax(items);
  assert.equal(moves.length, 2);
  const a = moves.find((x) => x.key === 'agent:a'),
    b = moves.find((x) => x.key === 'agent:b');
  assert.ok(Math.abs(a.off[0] + b.off[0] - 0.02) < 1e-9, `centroid kept: ${a.off[0]} ${b.off[0]}`);
  assert.ok(Math.abs(a.off[1]) < 1e-9 && Math.abs(b.off[1]) < 1e-9);
  assert.ok(dist(a.off, b.off) >= sep - 1e-3, dist(a.off, b.off));
  // R clamp: an item outside the sphere is pulled to max(0, R - r)
  const far = [{ key: 'agent:a', kind: 'agent', id: 'a', r: 0.1, off: [0.45, 0, 0] }];
  const cl = RL.relax(far, { R: 0.5 });
  assert.equal(cl.length, 1);
  near(Math.hypot(...cl[0].off), 0.4, 1e-6);
  assert.deepEqual(cl[0].from, [0.45, 0, 0]);
  // pinned items are not clamped
  assert.deepEqual(
    RL.relax([{ ...far[0], off: [0.7, 0, 0] }], { R: 0.5, pinned: new Set(['agent:a']) }),
    [],
  );
  // maxShift: pushed far apart, capped at exactly maxShift from the start
  const big = [
    { key: 'agent:a', kind: 'agent', id: 'a', r: 0.4, off: [0, 0, 0] },
    { key: 'agent:b', kind: 'agent', id: 'b', r: 0.4, off: [0, 0, 0] },
  ];
  const cap = RL.relax(big, { pinned: new Set(['agent:a']) });
  assert.equal(cap.length, 1);
  near(dist(cap[0].off, cap[0].from), RL.RELAX.maxShift, 1e-9);
  assert.ok(dist(cap[0].off, [0, 0, 0]) <= RL.RELAX.maxShift + 1e-9);
});

test('on: 0 does nothing; the result is deterministic; minMove filters tiny moves', () => {
  assert.deepEqual(RL.relax(two(), { P: { ...RL.RELAX, on: 0 } }), []);
  const A = RL.relax(two()),
    B = RL.relax(two());
  assert.deepEqual(A, B);
  // far apart: no move
  const far = [
    { key: 'agent:a', kind: 'agent', id: 'a', r: 0.05, off: [-0.5, 0, 0] },
    { key: 'agent:b', kind: 'agent', id: 'b', r: 0.05, off: [0.5, 0, 0] },
  ];
  assert.deepEqual(RL.relax(far), []);
});

test('lerpMoves: k = 0, 0.5, 1 (rounded 1e-4) and the input list is untouched', () => {
  const moves = [{ key: 'agent:b', kind: 'agent', id: 'b', from: [0, 0, 0], off: [0.1, 0.2, 0.3] }];
  const snap = JSON.stringify(moves);
  assert.deepEqual(RL.lerpMoves(moves, 0)[0].off, [0, 0, 0]);
  assert.deepEqual(RL.lerpMoves(moves, 0.5)[0].off, [0.05, 0.1, 0.15]);
  assert.deepEqual(RL.lerpMoves(moves, 1)[0].off, [0.1, 0.2, 0.3]);
  assert.equal(JSON.stringify(moves), snap, 'input moves not mutated');
  const odd = [
    { key: 'agent:b', kind: 'agent', id: 'b', from: [0, 0, 0], off: [0.123456, -0.25, 0.3] },
  ];
  assert.deepEqual(RL.lerpMoves(odd, 0.5)[0].off, [0.0617, -0.125, 0.15]);
  // k is clamped to 0..1
  assert.deepEqual(RL.lerpMoves(moves, -1)[0].off, [0, 0, 0]);
  assert.deepEqual(RL.lerpMoves(moves, 2)[0].off, [0.1, 0.2, 0.3]);
});

// ---- iteration cap for big groups ------------------------------------------

test('RELAX.stepped 0, itersBig 20 for n > 80 (n = 100 equals a direct 20-iteration run)', () => {
  assert.equal(RL.RELAX.stepped, 0);
  assert.equal(RL.RELAX.itersBig, 20);
  const items = [];
  for (let i = 0; i < 100; i++) {
    items.push({
      key: 'agent:' + String(i).padStart(3, '0'),
      kind: 'agent',
      id: String(i),
      r: 0.05,
      off: [(i % 10) * 0.08, 0, Math.floor(i / 10) * 0.08],
    });
  }
  const def = RL.relax(items);
  const twenty = RL.relax(items, { P: { ...RL.RELAX, iters: 20, itersBig: 20 } });
  const forty = RL.relax(items, { P: { ...RL.RELAX, iters: 40, itersBig: 40 } });
  assert.deepEqual(def, twenty);
  assert.notDeepEqual(def, forty, '40 iterations differ from the capped 20');
});
