// fleet/view.js: core's data in the old shapes, one test per row of the table of the design. The data
// is what core sends for a made-up fleet (gen/core_shapes.py; tests/test_core_shapes.py keeps it true).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as V from '../../src/orberad_xr/static/fleet/view.js';
import * as S from '../../src/orberad_xr/static/fleet/store.js';
import { graphPlaces } from '../../src/orberad_xr/static/fleet/layout.js';
import { sceneModel } from '../../src/orberad_xr/static/fleet/model.js';
import { cardText, promptView, turnLines } from '../../src/orberad_xr/static/ui/text.js';
import { xterm } from '../../src/orberad_xr/static/kernel/colour.js';

const core = () =>
  JSON.parse(readFileSync(new URL('./fixtures/core/shapes.json', import.meta.url), 'utf8'));
const A = 'box1/claude-0a1b2c3d4e';
const Q = 'box1/claude-1b2c3d4e5f';

const byRef = (cards) => new Map(cards.map((c) => [c.ref, c]));

test('card fields of the same name pass, the project group is the group id', () => {
  const raw = byRef(core().fleet.cards).get(A);
  const c = V.card(raw);
  for (const k of ['host', 'key', 'sid', 'kind', 'state_since', 'title', 'main', 'sub', 'name'])
    assert.equal(c[k], raw[k], k);
  assert.equal(c.ref, c.host + '/' + c.key);
  assert.equal(c.project_group, 'g-1a2b3c');
  assert.equal(V.card(byRef(core().fleet.cards).get('box1/claude-6a7b8c9d0e')).project_group, null);
});

test('state is the display word and bucket is the old list group', () => {
  const got = Object.fromEntries(
    V.fleet(core().fleet).cards.map((c) => [c.ref, [c.state, c.bucket]]),
  );
  assert.deepEqual(got, {
    [A]: ['needs_permission', 'Needs you'],
    [Q]: ['waiting_input', 'Needs you'],
    'box2/claude-2c3d4e5f6a': ['background', 'Working'],
    'box2/codex-3d4e5f6a7b': ['done', 'Done (unseen)'],
    'box2/claude-4e5f6a7b8c': ['idle', 'Recent'],
    'box1/claude-5f6a7b8c9d': ['done', 'Recent'],
    'box1/claude-6a7b8c9d0e': ['limited', 'Limited'],
    'box1/claude-7b8c9d0e1f': ['dead', 'Dead'],
  });
});

test('dismissed cards are left out, the handoff stays as core sends it', () => {
  const f = V.fleet(core().fleet);
  assert.ok(core().fleet.cards.some((c) => c.ref === 'box1/claude-8c9d0e1f2a' && c.dismissed));
  assert.ok(!f.cards.some((c) => c.ref === 'box1/claude-8c9d0e1f2a'));
  const dead = byRef(f.cards).get('box1/claude-7b8c9d0e1f');
  assert.equal(dead.handoff_to[0].ref, A);
  assert.equal(cardText(byRef(f.cards).get(A)).title, 'ada');
});

test('hosts: name and colour; a machine without a colour has none', () => {
  const f = V.fleet(core().fleet);
  assert.deepEqual(
    f.hosts.map((h) => [h.name, h.colour]),
    [
      ['box1', 39],
      ['box2', undefined],
    ],
  );
});

test('groups, projects, layout and rev from the fleet', () => {
  const st = S.createStore();
  S.loadFleet(st, core().fleet);
  assert.equal(st.rev, 1);
  assert.deepEqual(
    st.groups.map((g) => [g.id, g.name, g.colour, g.colour_hex]),
    [
      ['g-1a2b3c', 'Demo', 39, xterm(39)],
      ['g-4d5e6f', 'Docs', 208, xterm(208)],
    ],
  );
  const p = st.projects.items[0];
  assert.deepEqual([p.id, p.group, p.master, p.members], ['p-1a2b3c', 'g-1a2b3c', A, [A, Q]]);
  assert.deepEqual(S.graphOf(st), {
    'g-1a2b3c': { x: 120, y: -40, r: 60 },
    'g-4d5e6f': { x: -80, y: 30, r: null },
  });
  assert.equal(graphPlaces([{ id: 'g-4d5e6f', n: 1 }], S.graphOf(st))[0][0], -80);
});

test('GET /api/groups: the Registry becomes groups, projects and layout', () => {
  const raw = core().registry;
  const v = V.groups(raw);
  assert.equal(v.rev, 7);
  assert.deepEqual(
    v.groups.map((g) => [g.name, g.colour_hex, g.archived]),
    [
      ['Demo', xterm(39), false],
      ['Docs', xterm(208), false],
      ['Old', xterm(100), true],
    ],
  );
  assert.deepEqual(v.projects.items, raw.projects);
  assert.equal(v.layout.groups['g-1a2b3c'].x, 120);
  const st = S.createStore();
  S.loadFleet(st, core().fleet);
  S.setGroups(st, raw);
  const m = sceneModel(S.fleetOf(st), S.groupsOf(st), {}, { colour: xterm });
  assert.deepEqual(
    m.groups.map((g) => g.name),
    ['Demo', 'Docs', 'Ungrouped'],
  );
  assert.equal(m.projects[0].master, A);
  assert.equal(m.agents.find((a) => a.id === A).bucket, 'Needs you');
});

test('the fleet frame: upsert, remove, rows that changed, rev', () => {
  const raw = core();
  const st = S.createStore();
  S.loadFleet(st, raw.fleet);
  S.applyEvent(st, raw.delta);
  assert.equal(st.rev, 2);
  assert.equal(st.cards.get(A).state, 'working');
  assert.ok(!st.cards.has('box1/claude-6a7b8c9d0e'), 'removed');
  assert.ok(!st.cards.has('box2/claude-4e5f6a7b8c'), 'dismissed');
  assert.deepEqual(
    st.groups.map((g) => g.name),
    ['Demo renamed', 'Docs'],
  );
  assert.equal(st.hosts.find((h) => h.name === 'box2').colour, 208);
  assert.equal(st.hosts.find((h) => h.name === 'box2').up, false);
  assert.equal(S.graphOf(st)['g-4d5e6f'].x, -90);
});

test('the first frame of a stream upserts every card', () => {
  const st = S.createStore();
  S.applyEvent(st, core().snapshot);
  assert.equal(st.cards.get(A).state, 'needs_permission');
  assert.ok(!st.cards.has('box1/claude-8c9d0e1f2a'));
  assert.equal(st.projects.items.length, 1);
  assert.equal(st.groups.length, 2);
});

test('transcript: the turns keep their fields, without the server html', () => {
  const raw = core().turns;
  const page = V.turns(raw);
  assert.equal(page.cursor, 'c3');
  assert.ok(raw.turns[0].html && page.turns.every((t) => !('html' in t)));
  assert.deepEqual(page.turns.flatMap(turnLines), [
    { kind: 'user', text: 'Tidy the demo' },
    { kind: 'assistant', text: 'Looking at **dist**.' },
    { kind: 'tool', tool: 'Bash', text: '$ ls dist' },
    { kind: 'marker', label: 'permission_pending', text: 'Permission asked' },
  ]);
});

test('a permission prompt: text, numbered labels and the start of the state', () => {
  const v = V.agent(core().permission);
  const p = promptView(v.card, v.brief);
  assert.deepEqual(p, {
    kind: 'permission',
    text: 'Bash: rm -rf dist/',
    options: [
      { n: '1', label: 'Yes' },
      { n: '2', label: 'Yes, and do not ask again' },
      { n: '3', label: 'No' },
    ],
    expectSince: '2026-01-15T10:00:00Z',
    multi: false,
  });
});

test('a question: its text, options and the start of the state', () => {
  const v = V.agent(core().question);
  const p = promptView(v.card, v.brief);
  assert.equal(p.kind, 'question');
  assert.equal(p.text, 'Which colour?');
  assert.deepEqual(p.options, [
    { n: '1', label: 'Red' },
    { n: '2', label: 'Blue' },
  ]);
  assert.equal(p.expectSince, '2026-01-15T10:00:00Z');
  const no = V.agent({ card: core().question.card, brief: null });
  assert.equal(promptView(no.card, no.brief).text, 'Which colour?');
});

test('a value already in the old shape passes unchanged', () => {
  const old = { cards: [{ host: 'h', key: 'a', state: 'working' }], hosts: [], rev: 1 };
  assert.equal(V.fleet(old), old);
  assert.equal(V.delta(old), old);
  assert.equal(V.groups(old), old);
  assert.equal(V.card(old.cards[0]), old.cards[0]);
  const once = V.fleet(core().fleet);
  assert.equal(V.fleet(once), once);
  assert.equal(V.card(once.cards[0]), once.cards[0]);
});
