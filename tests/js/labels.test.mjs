// label policy. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../../src/orberad_xr/static/fleet/labels.js';
import { labelSet } from '../../src/orberad_xr/static/fleet/layout.js';
import { LIMITS } from '../../src/orberad_xr/static/kernel/dims.js';

const model = {
  groups: [{ id: 'g1' }, { id: 'g2' }, { id: 'g3' }],
  agents: [
    { id: 'a1', gid: 'g1', needs: false, master: false, pid: 'p1', pos: [0, 0, 0], r: 0.05 },
    { id: 'a2', gid: 'g1', needs: true, master: false, pid: 'p1', pos: [0.1, 0, 0], r: 0.05 },
    { id: 'a3', gid: 'g1', needs: false, master: false, pid: null, pos: [0.2, 0, 0], r: 0.05 },
    { id: 'm1', gid: 'g1', needs: false, master: true, pid: 'pm', pos: [0.3, 0, 0], r: 0.075 },
    { id: 'b1', gid: 'g2', needs: false, master: false, pid: 'p2', pos: [1, 0, 0], r: 0.05 },
    { id: 'b2', gid: 'g2', needs: false, master: false, pid: 'p2', pos: [1.1, 0, 0], r: 0.05 },
    { id: 'c1', gid: 'g3', needs: true, master: false, pid: null, pos: [2, 0, 0], r: 0.05 },
  ],
  projects: [
    { id: 'p1', gid: 'g1', name: 'P1', members: ['a1', 'a2'], master: null },
    { id: 'pm', gid: 'g1', name: 'PM', members: ['m1'], master: 'm1' },
    { id: 'p2', gid: 'g2', name: 'P2', members: ['b1', 'b2'], master: null },
  ],
};

test('not immersed, no project hovered: agents deep-equal labelSet with hoverAgentIds (byte-identical)', () => {
  const hovers = [{ kind: 'agent', id: 'a1' }, { kind: 'group', id: 'g1' }, null];
  const focusGid = 'g2';
  const head = [0, 1.6, 0];
  const plan = X.labelPlan(model, { focusGid, hovers, head });
  const hoverIds = X.hoverAgentIds(model, hovers);
  assert.deepEqual(plan.agents, labelSet(model, { focusGid, hoverIds, head }));
  assert.deepEqual(plan.agents, ['a2', 'c1', 'b1', 'b2', 'a1', 'a3', 'm1']);
});

test('project hover adds its members and the project (fold: prefix stripped)', () => {
  assert.deepEqual(X.hoverAgentIds(model, [{ kind: 'project', id: 'fold:p1' }]), ['a1', 'a2']);
  const plan = X.labelPlan(model, { focusGid: 'g2', hovers: [{ kind: 'project', id: 'fold:p1' }] });
  assert.ok(plan.agents.includes('a1') && plan.agents.includes('a2'));
  assert.deepEqual(plan.projects, ['p2', 'p1']);
});

test('not immersed project lists: focus group, hovered groups and hovered projects; masters never listed', () => {
  const plan = X.labelPlan(model, {
    focusGid: 'g1',
    hovers: [
      { kind: 'group', id: 'g2' },
      { kind: 'project', id: 'pm' },
    ],
  });
  assert.deepEqual(plan.projects, ['p1', 'p2']);
  assert.ok(!plan.projects.includes('pm'));
});

test('immersed shows every agent of the group in model order (projects only when hovered)', () => {
  const plan = X.labelPlan(model, { immersedGid: 'g1', hovers: [{ kind: 'group', id: 'g1' }] });
  assert.deepEqual(plan.agents, ['a1', 'a2', 'a3', 'm1']);
  assert.deepEqual(plan.projects, []);
  assert.deepEqual(X.labelPlan(model, { immersedGid: 'g1', hovers: [] }).agents, [
    'a1',
    'a2',
    'a3',
    'm1',
  ]);
});

test('immersed with a project hover shows its members and the project plus the group agents', () => {
  const plan = X.labelPlan(model, { immersedGid: 'g1', hovers: [{ kind: 'project', id: 'p1' }] });
  assert.deepEqual(plan.agents, ['a1', 'a2', 'a3', 'm1']);
  assert.deepEqual(plan.projects, ['p1']);
});

test('immersed with an agent hover of another group adds that agent after the group agents', () => {
  const plan = X.labelPlan(model, { immersedGid: 'g1', hovers: [{ kind: 'agent', id: 'b1' }] });
  assert.deepEqual(plan.agents, ['a1', 'a2', 'a3', 'm1', 'b1']);
  assert.deepEqual(plan.projects, []);
});

test('immersed 30-agent group shows all 30 names, up to max(LIMITS.labels, insideMax) = 150', () => {
  const agents = Array.from({ length: 30 }, (_, i) => ({
    id: 'x' + i,
    gid: 'big',
    needs: false,
    master: false,
    pos: [i, 0, 0],
    r: 0.05,
  }));
  const plan = X.labelPlan({ agents, projects: [] }, { immersedGid: 'big' });
  assert.equal(plan.agents.length, 30);
  assert.deepEqual(
    plan.agents,
    agents.map((a) => a.id),
  );
  const many = Array.from({ length: 200 }, (_, i) => ({
    id: 'y' + i,
    gid: 'huge',
    needs: false,
    master: false,
    pos: [i, 0, 0],
    r: 0.05,
  }));
  assert.equal(
    X.labelPlan({ agents: many, projects: [] }, { immersedGid: 'huge' }).agents.length,
    X.LABEL.insideMax,
  );
  assert.equal(X.LABEL.insideMax, 150);
});

test('needsInside 1 keeps the needs-you agents of the immersed group (already in the group list)', () => {
  const plan = X.labelPlan(
    model,
    { immersedGid: 'g1', hovers: [] },
    { ...X.LABEL, needsInside: 1 },
  );
  assert.deepEqual(plan.agents, ['a1', 'a2', 'a3', 'm1']);
  assert.deepEqual(plan.projects, []);
});

test('master projects never appear in projects', () => {
  assert.deepEqual(X.labelPlan(model, { focusGid: 'g1' }).projects, ['p1']);
  assert.deepEqual(
    X.labelPlan(model, { immersedGid: 'g1', hovers: [{ kind: 'project', id: 'pm' }] }).projects,
    [],
  );
  assert.deepEqual(X.labelPlan(model, { hovers: [{ kind: 'project', id: 'pm' }] }).projects, []);
});

test('label.projects 0 turns project labels off', () => {
  assert.deepEqual(
    X.labelPlan(model, { focusGid: 'g1' }, { ...X.LABEL, projects: 0 }).projects,
    [],
  );
  assert.deepEqual(
    X.labelPlan(
      model,
      { immersedGid: 'g1', hovers: [{ kind: 'project', id: 'p1' }] },
      { ...X.LABEL, projects: 0 },
    ).projects,
    [],
  );
});

test('caps: project labels at maxProjects / 32, agents at max(LIMITS.labels, insideMax) immersed and LIMITS.labels outside', () => {
  const projects = [];
  for (let i = 0; i < 40; i++)
    projects.push({ id: 'p' + i, gid: 'g1', name: 'P' + i, members: ['a0'], master: null });
  const manyP = { agents: [{ id: 'a0', gid: 'g1', needs: false, master: false }], projects };
  const planP = X.labelPlan(manyP, { focusGid: 'g1' });
  assert.equal(planP.projects.length, 32);
  assert.equal(
    X.labelPlan(manyP, { focusGid: 'g1' }, { ...X.LABEL, maxProjects: 3 }).projects.length,
    3,
  );

  const agents = [];
  const hovers = [];
  for (let i = 0; i < 80; i++) {
    agents.push({ id: 'a' + i, gid: 'g1', needs: true, master: false, pos: [i, 0, 0], r: 0.05 });
    hovers.push({ kind: 'agent', id: 'a' + i });
  }
  const manyA = { agents, projects: [] };
  const planA = X.labelPlan(manyA, { immersedGid: 'g1', hovers }, { ...X.LABEL, needsInside: 1 });
  assert.equal(planA.agents.length, 80);
  const planB = X.labelPlan(manyA, { focusGid: 'g1', hovers });
  assert.equal(planB.agents.length, LIMITS.labels);
});

// ---- names at critical mass --------------------------------------------------------------------------------------
import {
  crowdLabels as CL,
  farFactor as FF,
  LABEL as LB,
} from '../../src/orberad_xr/static/fleet/labels.js';
const crowd = (n) =>
  Array.from({ length: n }, (_, i) => ({
    id: 'a' + String(i).padStart(2, '0'),
    gid: 'g',
    pos: [0, 1.6, -(1 + 0.1 * i)],
  }));
const posMap = (arr) => {
  const m = new Map(arr.map((a) => [a.id, a.pos]));
  return (id) => m.get(id) || null;
};
const HEAD = [0, 1.6, 0];

test('below critN nothing changes; at critN exactly the K nearest names show', () => {
  assert.equal(LB.critN, 6);
  assert.equal(LB.nearK, 4);
  const five = crowd(5),
    ids5 = five.map((a) => a.id);
  assert.deepEqual(CL({ ids: ids5, agents: five, posOf: posMap(five), head: HEAD }).ids, ids5);
  const six = crowd(6),
    ids6 = six.map((a) => a.id);
  const r = CL({ ids: ids6, agents: six, posOf: posMap(six), head: HEAD });
  assert.deepEqual(r.ids, ids6.slice(0, 4));
  const ag14 = crowd(14);
  assert.equal(
    CL({ ids: ag14.map((a) => a.id), agents: ag14, posOf: posMap(ag14), head: HEAD }).ids.length,
    4,
  );
});

test('the group the head is inside (insideGid) is never thinned, even at 30 agents', () => {
  const ag = crowd(30),
    ids = ag.map((a) => a.id);
  assert.equal(CL({ ids, agents: ag, posOf: posMap(ag), head: HEAD }).ids.length, 4);
  const inside = CL({ ids, agents: ag, posOf: posMap(ag), head: HEAD, insideGid: 'g' });
  assert.deepEqual(inside.ids, ids);
});

test('the kept ones always show; other groups and ids the plan did not ask for are untouched', () => {
  const ag = crowd(14).concat([{ id: 'x', gid: 'h', pos: [5, 1.6, 0] }]);
  const ids = ag.map((a) => a.id);
  const r = CL({ ids, agents: ag, posOf: posMap(ag), head: HEAD, keep: ['a13'] });
  assert.deepEqual(r.ids, [...ids.slice(0, 4), 'a13', 'x']);
  assert.deepEqual(
    CL({ ids: ['a13'], agents: ag, posOf: posMap(ag), head: HEAD }).ids,
    [],
    'a far one the plan asked for is dropped',
  );
});

test('stable under small moves (hysteresis 20 %), switches when clearly farther (K = 4)', () => {
  const ag = crowd(14),
    ids = ag.map((a) => a.id);
  let r = CL({ ids, agents: ag, posOf: posMap(ag), head: HEAD });
  const first = new Set(r.ids);
  const h2 = [0, 1.6, -1.21]; // a04 (0.19 m) is now nearer than a00 (0.21 m), within the 20 % of the K-th (0.19): the set stays
  const r2 = CL({ ids, agents: ag, posOf: posMap(ag), head: h2, prev: r.picks });
  assert.deepEqual(new Set(r2.ids), first);
  assert.equal(r2.ids.length, 4);
  // far down the line: a00 is far beyond 1.2 x the K-th: the set moves to the new nearest
  const h3 = [0, 1.6, -2.0];
  const r3 = CL({ ids, agents: ag, posOf: posMap(ag), head: h3, prev: r2.picks });
  assert.equal(r3.ids.length, 4);
  assert.ok(!r3.ids.includes('a00') && r3.ids.includes('a08'), r3.ids.join());
  // without the hysteresis the same small step would have changed the set
  const r4 = CL({ ids, agents: ag, posOf: posMap(ag), head: h2 });
  assert.notDeepEqual(new Set(r4.ids), first);
});

test('far names shrink and fade, near ones are full', () => {
  assert.deepEqual(FF(0.5), { size: 1, alpha: 1 });
  const f = FF(LB.farM + 3);
  assert.ok(Math.abs(f.size - LB.farSize) < 1e-9 && Math.abs(f.alpha - LB.farAlpha) < 1e-9);
  const m = FF((LB.nearM + LB.farM) / 2);
  assert.ok(m.size < 1 && m.size > LB.farSize && m.alpha < 1 && m.alpha > LB.farAlpha);
});
