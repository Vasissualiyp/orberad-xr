// Headset mode: the pure client store (fleet deltas, groups, layout ops, replay, panels).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../src/orberad_xr/static/fleet/store.js';

const card = (host, key, over = {}) => ({ host, key, state: 'working', ...over });
const place = (x = 0, y = 1, z = -1) => ({
  pos: [x, y, z],
  rot: [0, 0, 0, 1],
  space: 'local-floor',
});
const baseLayout = () => ({
  v: 1,
  rev: 3,
  id: 'x-1a2b3c4d',
  name: 'Main',
  updated: '2026-01-01T00:00:00Z',
  updated_by: 'ab12cd34',
  home: { yaw: 0 },
  background: 'auto',
  groups: { 'g-1': place(0, 1.05, -2.2) },
  agents: { 'h/a': { gid: 'g-1', off: [0.1, 0, -0.05] } },
  panels: [{ id: 'q-111111', type: 'chat', agent: 'h/a', place: place(), size: [0.6, 0.75] }],
  anchors: {},
  calib: null,
});

test('createStore / loadFleet / fleetOf / groupsOf', () => {
  const st = S.createStore();
  assert.deepEqual(st, {
    cards: new Map(),
    hosts: [],
    groups: [],
    projects: { items: [] },
    rev: null,
  });
  const fleet = {
    rev: 7,
    hosts: [{ name: 'h', colour: 39 }],
    groups: [{ id: 'g-1', name: 'One' }],
    projects: { rev: 2, items: [{ id: 'p-1', name: 'P' }] },
    cards: [card('h', 'a'), { id: 'h2/b', host: 'h2', key: 'b', state: 'idle' }],
  };
  S.loadFleet(st, fleet);
  assert.equal(st.cards.size, 2);
  assert.deepEqual([...st.cards.keys()], ['h/a', 'h2/b']);
  assert.equal(st.cards.get('h/a').state, 'working');
  assert.deepEqual(st.hosts, fleet.hosts);
  assert.deepEqual(st.groups, [{ id: 'g-1', name: 'One' }]);
  assert.deepEqual(st.projects, { rev: 2, items: [{ id: 'p-1', name: 'P' }] });
  assert.equal(st.rev, 7);
  assert.equal(S.fleetOf(st).cards.length, 2);
  assert.notEqual(S.fleetOf(st).cards, st.cards);
  assert.deepEqual(S.fleetOf(st).hosts, fleet.hosts);
  assert.deepEqual(S.groupsOf(st), { groups: st.groups, projects: st.projects });

  // replace, not merge
  S.loadFleet(st, { cards: [card('h', 'z')], hosts: [] });
  assert.deepEqual([...st.cards.keys()], ['h/z']);
  assert.deepEqual(st.hosts, []);
});

test('applyEvent: upsert/remove/replace whole fields and rev', () => {
  const st = S.createStore();
  S.loadFleet(st, {
    cards: [card('h', 'a'), card('h', 'b')],
    hosts: [],
    groups: [],
    projects: { items: [] },
    rev: 1,
  });
  S.applyEvent(st, {
    upsert: [card('h', 'a', { state: 'done' }), card('h', 'c')],
    remove: ['h/b'],
    groups: [{ id: 'g-1', name: 'One' }],
    hosts: [{ name: 'h', colour: 39 }],
    projects: { rev: 3, items: [{ id: 'p-1' }] },
    layout: { yaw: 1 },
    rev: 4,
  });
  assert.deepEqual([...st.cards.keys()].sort(), ['h/a', 'h/c']);
  assert.equal(st.cards.get('h/a').state, 'done');
  assert.equal(st.groups.length, 1);
  assert.deepEqual(st.projects, { rev: 3, items: [{ id: 'p-1' }] });
  assert.equal(st.rev, 4);
  assert.deepEqual(st.hosts, [{ name: 'h', colour: 39 }]);
  assert.deepEqual(st.layout, { yaw: 1 });
  // minimal delta: only rev
  S.applyEvent(st, { upsert: [], remove: [], rev: 5 });
  assert.equal(st.rev, 5);
  assert.equal(st.cards.size, 2);
  // unknown keys/null ignored safely
  S.applyEvent(st, null);
  assert.equal(st.rev, 5);
});

test('setGroups: stores /api/groups groups and projects', () => {
  const st = S.createStore();
  const view = {
    rev: 57,
    stale: false,
    groups: [{ id: 'g-1', name: 'One', order: 1 }],
    projects: {
      rev: 2,
      updated_at: null,
      items: [{ id: 'p-1', name: 'P', group: 'g-1', members: ['h/a'] }],
    },
    layout: {},
  };
  S.setGroups(st, view);
  assert.deepEqual(st.groups, view.groups);
  assert.deepEqual(st.projects, view.projects);
  S.setGroups(st, {});
  assert.deepEqual(st.groups, []);
  assert.deepEqual(st.projects, { items: [] });
});

test('layoutOp: place-group, offset, forget-offset, panel ops, home, background; never mutates', () => {
  const base = baseLayout();
  const frozen = JSON.stringify(base);

  let l = S.layoutOp(base, { op: 'place-group', gid: 'g-2', place: place(1, 1.2, -2) });
  assert.deepEqual(l.groups['g-2'], place(1, 1.2, -2));
  assert.equal(l.groups['g-1'].pos[0], 0);
  l.groups['g-1'].pos[0] = 99;
  l.groups['g-2'].pos[0] = 99;
  assert.equal(JSON.stringify(base), frozen);
  assert.equal(base.groups['g-1'].pos[0], 0);

  l = S.layoutOp(base, { op: 'offset', ref: 'h/b', gid: 'g-1', off: [0.2, 0, 0.1] });
  assert.deepEqual(l.agents['h/b'], { gid: 'g-1', off: [0.2, 0, 0.1] });
  l.agents['h/a'].off[0] = 5;
  assert.equal(base.agents['h/a'].off[0], 0.1);
  l = S.layoutOp(base, { op: 'forget-offset', ref: 'h/a' });
  assert.equal(l.agents['h/a'], undefined);
  assert.equal(base.agents['h/a'].gid, 'g-1');

  const newPanel = {
    id: 'q-222222',
    type: 'chat',
    agent: 'h/b',
    place: place(),
    size: [0.6, 0.75],
  };
  l = S.layoutOp(base, { op: 'panel-add', panel: newPanel });
  assert.equal(l.panels.length, 2);
  assert.equal(l.panels[1].id, 'q-222222');
  l.panels[1].place.pos[0] = 9;
  assert.equal(newPanel.place.pos[0], 0);

  l = S.layoutOp(base, { op: 'panel-move', id: 'q-111111', place: place(0.3, 1.5, -1.2) });
  assert.deepEqual(l.panels[0].place.pos, [0.3, 1.5, -1.2]);
  assert.equal(base.panels[0].place.pos[0], 0);
  assert.equal(S.layoutOp(base, { op: 'panel-move', id: 'q-999999', place: place() }), null);

  l = S.layoutOp(base, { op: 'panel-agent', id: 'q-111111', agent: 'h/successor' });
  assert.equal(l.panels[0].agent, 'h/successor');
  assert.equal(base.panels[0].agent, 'h/a');
  assert.equal(S.layoutOp(base, { op: 'panel-agent', id: 'q-999999', agent: 'x' }), null);

  l = S.layoutOp(base, { op: 'panel-close', id: 'q-111111' });
  assert.deepEqual(l.panels, []);
  assert.equal(S.layoutOp(base, { op: 'panel-close', id: 'q-999999' }), null);

  l = S.layoutOp(base, { op: 'home', yaw: 0.5 });
  assert.deepEqual(l.home, { yaw: 0.5 });
  assert.equal(base.home.yaw, 0);
  l = S.layoutOp(base, { op: 'background', value: 'void' });
  assert.equal(l.background, 'void');
  assert.equal(base.background, 'auto');

  assert.equal(S.layoutOp(base, { op: 'unknown' }), null);
  assert.equal(JSON.stringify(base), frozen);
});

test('replay: applies ops in order, skipping nulls (stale panel ops), leaves server layout untouched', () => {
  const server = baseLayout();
  const ops = [
    { op: 'place-group', gid: 'g-2', place: place(1, 1, -2) },
    { op: 'panel-move', id: 'q-missing', place: place() }, // null: skipped
    { op: 'panel-agent', id: 'q-111111', agent: 'h/b' },
    { op: 'offset', ref: 'h/a', gid: 'g-1', off: [0.2, 0, 0.1] },
    { op: 'panel-close', id: 'q-111111' }, // now exists
    { op: 'panel-close', id: 'q-111111' }, // null: already gone, skipped
    { op: 'home', yaw: 1.25 },
  ];
  const out = S.replay(server, ops);
  assert.deepEqual(out.groups['g-2'], place(1, 1, -2));
  assert.deepEqual(out.agents['h/a'], { gid: 'g-1', off: [0.2, 0, 0.1] });
  assert.deepEqual(out.panels, []);
  assert.equal(out.home.yaw, 1.25);
  assert.equal(server.rev, 3);
  assert.equal(server.panels.length, 1);
  assert.equal(server.home.yaw, 0);
  // empty ops returns a clone of the server layout
  const copy = S.replay(server, []);
  assert.deepEqual(copy, server);
  assert.notEqual(copy, server);
  copy.groups['g-1'].pos[0] = 42;
  assert.equal(server.groups['g-1'].pos[0], 0);
});

test('savePayload: expects the current rev and carries the layout fields only', () => {
  const layout = baseLayout();
  const p = S.savePayload(layout);
  assert.deepEqual(Object.keys(p).sort(), [
    'agents',
    'background',
    'expect_rev',
    'groups',
    'home',
    'panels',
  ]);
  assert.equal(p.expect_rev, 3);
  assert.deepEqual(p.home, { yaw: 0 });
  assert.equal(p.background, 'auto');
  assert.deepEqual(p.groups, layout.groups);
  assert.deepEqual(p.agents, layout.agents);
  assert.deepEqual(p.panels, layout.panels);
  p.groups['g-1'].pos[0] = 7;
  assert.equal(layout.groups['g-1'].pos[0], 0);
  assert.deepEqual(S.savePayload({ rev: 0 }), {
    expect_rev: 0,
    home: { yaw: 0 },
    background: 'auto',
    groups: {},
    agents: {},
    panels: [],
  });
});

test('newPanelId: q- plus six hex digits from rand', () => {
  assert.equal(
    S.newPanelId(() => 0),
    'q-000000',
  );
  assert.equal(
    S.newPanelId(() => 0.5),
    'q-800000',
  );
  assert.equal(
    S.newPanelId(() => 1 - 1e-9),
    'q-ffffff',
  );
  assert.match(
    S.newPanelId(() => 0.123456),
    /^q-[0-9a-f]{6}$/,
  );
});

test('addChatPanel: dedupes the same agent, caps at 6 dropping the oldest, no mutation', () => {
  const layout = { ...baseLayout(), panels: [] };
  const p1 = place(0.1, 1.5, -1);
  const r1 = S.addChatPanel(layout, 'h/a', p1, () => 0.1);
  assert.match(r1.id, /^q-[0-9a-f]{6}$/);
  assert.equal(r1.layout.panels.length, 1);
  const panel = r1.layout.panels[0];
  assert.equal(panel.id, r1.id);
  assert.equal(panel.type, 'chat');
  assert.equal(panel.agent, 'h/a');
  assert.deepEqual(panel.size, [0.9, 1.125]);
  assert.deepEqual(panel.place, p1);
  assert.equal(layout.panels.length, 0, 'input not mutated');
  r1.layout.panels[0].place.pos[0] = 99;
  assert.equal(p1.pos[0], 0.1);

  // same agent again -> same layout reference and id
  const again = S.addChatPanel(r1.layout, 'h/a', place(5, 5, 5), () => 0.2);
  assert.equal(again.layout, r1.layout);
  assert.equal(again.id, r1.id);
  assert.equal(again.layout.panels.length, 1);

  // fill to 6 then add the 7th: oldest (first) drops
  let cur = { id: 'x-1a2b3c4d', panels: [] };
  const ids = [];
  for (let i = 0; i < 6; i++) {
    const r = S.addChatPanel(cur, 'h/a' + i, place(), () => i / 10);
    cur = r.layout;
    ids.push(r.id);
  }
  assert.deepEqual(
    cur.panels.map((p) => p.agent),
    ['h/a0', 'h/a1', 'h/a2', 'h/a3', 'h/a4', 'h/a5'],
  );
  const r7 = S.addChatPanel(cur, 'h/a6', place(), () => 0.7);
  assert.equal(r7.layout.panels.length, 6);
  assert.deepEqual(
    r7.layout.panels.map((p) => p.agent),
    ['h/a1', 'h/a2', 'h/a3', 'h/a4', 'h/a5', 'h/a6'],
  );
  assert.equal(cur.panels.length, 6);
  assert.equal(cur.panels[0].agent, 'h/a0');
  // adding to a layout with 6 all new drops the oldest too, 5 keeps all
  const five = { panels: cur.panels.slice(0, 5) };
  const r6 = S.addChatPanel(five, 'h/new', place(), () => 0.8);
  assert.equal(r6.layout.panels.length, 6);
  assert.equal(r6.layout.panels[0].agent, 'h/a0');
});

test('panel-size: sets the saved size, refuses a size outside the server range, unknown panel is null, no mutation', () => {
  const layout = { ...baseLayout(), panels: [] };
  const r = S.addChatPanel(layout, 'h/a', place(0, 1.5, -1), () => 0.3);
  const out = S.layoutOp(r.layout, { op: 'panel-size', id: r.id, size: [0.45, 0.5625] });
  assert.deepEqual(out.panels[0].size, [0.45, 0.5625]);
  assert.deepEqual(r.layout.panels[0].size, [0.9, 1.125]);
  assert.equal(S.layoutOp(r.layout, { op: 'panel-size', id: r.id, size: [2.5, 3.1] }), null);
  assert.deepEqual(
    S.layoutOp(r.layout, { op: 'panel-size', id: r.id, size: [2.4, 3] }).panels.find(
      (p) => p.id === r.id,
    ).size,
    [2.4, 3],
  ); // up to 3 m
  assert.equal(S.layoutOp(r.layout, { op: 'panel-size', id: r.id, size: [0.1, 0.1] }), null);
  assert.equal(S.layoutOp(r.layout, { op: 'panel-size', id: r.id, size: [0.5] }), null);
  assert.equal(S.layoutOp(r.layout, { op: 'panel-size', id: 'q-nope00', size: [0.5, 0.6] }), null);
});

test('project-offset: writes projects, shifts only same-gid member offsets by delta, clamps; forget-project-offset deletes; no mutation', () => {
  const base = {
    ...baseLayout(),
    agents: {
      'h/a': { gid: 'g-1', off: [0.1, 0, -0.05] },
      'h/b': { gid: 'g-2', off: [0.2, 0.1, 0.3] },
      'h/c': { gid: 'g-1', off: [0.98, -0.97, 0] },
      'h/d': { gid: 'g-1', off: [0.12346, 0.5, -0.5] },
    },
  };
  const frozen = JSON.stringify(base);
  const op = {
    op: 'project-offset',
    pid: 'p-1',
    gid: 'g-1',
    off: [0.25, 0.1, -0.3],
    members: ['h/a', 'h/b', 'h/c', 'h/d', 'h/missing'],
    delta: [0.05, 0.02, -0.1],
  };
  const l = S.layoutOp(base, op);
  assert.deepEqual(l.projects, { 'p-1': { gid: 'g-1', off: [0.25, 0.1, -0.3] } });
  assert.deepEqual(l.agents['h/a'], { gid: 'g-1', off: [0.15, 0.02, -0.15] });
  assert.deepEqual(
    l.agents['h/b'],
    { gid: 'g-2', off: [0.2, 0.1, 0.3] },
    "another group's member is not shifted",
  );
  assert.deepEqual(l.agents['h/c'], { gid: 'g-1', off: [1, -0.95, -0.1] }, 'clamped to [-1, 1]');
  assert.deepEqual(l.agents['h/d'], { gid: 'g-1', off: [0.1735, 0.52, -0.6] }, 'rounded to 1e-4'); // 0.17345 -> 0.1735
  assert.equal(l.agents['h/missing'], undefined);
  assert.equal(JSON.stringify(base), frozen, 'input not mutated');
  // off user data is cloned: mutating the result does not reach the op
  op.off[0] = 99;
  assert.equal(l.projects['p-1'].off[0], 0.25);
  assert.equal(op.members.length, 5);

  // a second project-op keeps other projects, and no delta/members is safe
  const l2 = S.layoutOp(l, { op: 'project-offset', pid: 'p-2', gid: 'g-2', off: [0, 0, 0] });
  assert.deepEqual(Object.keys(l2.projects).sort(), ['p-1', 'p-2']);
  assert.deepEqual(l2.projects['p-2'], { gid: 'g-2', off: [0, 0, 0] });

  const f = S.layoutOp(l2, { op: 'forget-project-offset', pid: 'p-1' });
  assert.deepEqual(f.projects, { 'p-2': { gid: 'g-2', off: [0, 0, 0] } });
  assert.equal(l2.projects['p-1'] !== undefined, true);
  // forgetting from a layout with no projects is a no-op that adds no key
  const g0 = S.layoutOp(base, { op: 'forget-project-offset', pid: 'p-1' });
  assert.equal('projects' in g0, false);
  assert.equal(JSON.stringify(base), frozen);
});

test('savePayload carries projects only when the layout has one (a layout without projects is byte-identical to before)', () => {
  const without = baseLayout();
  const p0 = S.savePayload(without);
  assert.equal('projects' in p0, false);
  assert.deepEqual(Object.keys(p0).sort(), [
    'agents',
    'background',
    'expect_rev',
    'groups',
    'home',
    'panels',
  ]);
  const withP = S.layoutOp(baseLayout(), {
    op: 'project-offset',
    pid: 'p-1',
    gid: 'g-1',
    off: [0.1, 0, 0],
    members: [],
    delta: [0, 0, 0],
  });
  const p1 = S.savePayload(withP);
  assert.deepEqual(p1.projects, { 'p-1': { gid: 'g-1', off: [0.1, 0, 0] } });
  p1.projects['p-1'].off[0] = 9;
  assert.equal(withP.projects['p-1'].off[0], 0.1, 'cloned');
});
