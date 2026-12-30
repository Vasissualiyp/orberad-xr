// Writes fixtures/layout.json: the flat-ring scene model (LAYOUT3D off) of a made-up fleet of four groups.
// Run: node tests/js/gen/layout.mjs
import { writeFileSync } from 'node:fs';
import { sceneModel } from '../../../src/orberad_xr/static/fleet/model.js';
import { LAYOUT3D } from '../../../src/orberad_xr/static/kernel/dims.js';

// group id -> agent keys: one with a project, one with a few loose agents, one crowded, one empty
const GROUPS = {
  g1: ['a1', 'a2', 'a3', 'a4', 'a5'],
  g2: ['b1', 'b2'],
  g3: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'],
  g4: [],
};
const STATES = ['working', 'idle', 'needs_permission', 'done', 'waiting_input'];

const cards = Object.entries(GROUPS).flatMap(([gid, keys]) =>
  keys.map((key, i) => ({
    host: 'box1',
    key,
    sid: key,
    kind: 'claude',
    state: STATES[i % STATES.length],
    state_since: `2026-01-01T00:${String(i).padStart(2, '0')}:00Z`,
    project_group: gid,
    title: 'Sample task ' + key,
    main: true,
    sub: false,
  })),
);

const input = {
  fleet: { hosts: [{ name: 'box1', colour: 39 }], cards },
  groupsView: {
    groups: Object.keys(GROUPS).map((id, i) => ({
      id,
      name: 'Group ' + (i + 1),
      colour: 39,
      order: i + 1,
    })),
    projects: {
      items: [
        {
          id: 'p1',
          name: 'Sample',
          group: 'g1',
          members: ['box1/a1', 'box1/a2', 'box1/a3'],
          master: 'box1/a1',
        },
      ],
    },
  },
  layout: {
    groups: { g2: { pos: [1, 1.5, -2], rot: [0, 0, 0, 1], space: 'local-floor' } },
    agents: { 'box1/b1': { gid: 'g2', off: [0.1, 0.05, -0.1] } },
  },
  colours: { 39: '#3b82f6' },
  opts: { focusGid: 'g3' },
};

LAYOUT3D.on = 0;
const output = sceneModel(input.fleet, input.groupsView, input.layout, {
  colour: (n) => input.colours[String(n)] || '#8b93a3',
  focusGid: input.opts.focusGid,
});
writeFileSync(
  new URL('../fixtures/layout.json', import.meta.url),
  JSON.stringify({ input, output }, null, 1) + '\n',
);
