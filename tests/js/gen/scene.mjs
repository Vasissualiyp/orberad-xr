// Writes fixtures/xr/scene_golden.json: the scene model of a made-up fleet on the hosts box1 and box2.
// Run: node tests/js/gen/scene.mjs (the golden test also calls it when the file is missing).
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sceneModel } from '../../../src/orberad_xr/static/fleet/model.js';

const card = (over) => ({
  host: 'box1',
  kind: 'claude',
  state: 'working',
  bucket: 'Active',
  project_group: 'g1',
  title: 'Sort the sample list',
  main: true,
  sub: false,
  ...over,
});
const since = (day) => `2026-01-0${day}T00:00:00Z`;

export const INPUT = {
  fleet: {
    hosts: [
      { name: 'box1', colour: 39 },
      { name: 'box2', colour: 213 },
    ],
    cards: [
      card({ key: 'dead', sid: 'dead', state: 'dead' }),
      card({ key: 'sub', sid: 'sub', sub: true }),
      card({
        key: 'a1',
        sid: 'a1',
        name: 'Alpha',
        state: 'needs_permission',
        state_since: since(1),
      }),
      card({ key: 'a2', sid: 'a2', state_since: since(2), host: 'box2' }),
      card({ key: 'a3', sid: 'a3', project_group: 'g2', state: 'done', state_since: since(3) }),
      card({ key: 'u1', sid: 'u1', project_group: null, state: 'idle', state_since: since(4) }),
    ],
  },
  groupsView: {
    groups: [
      { id: 'g2', name: 'Second', colour: 39, order: 2 },
      { id: 'g1', name: 'First', colour_hex: '#112233', order: 1 },
    ],
    projects: {
      items: [
        { id: 'p1', name: 'Proj', group: 'g1', members: ['box2/a2', 'box1/a1'], master: 'box2/a2' },
      ],
    },
  },
  layout: {
    groups: { g1: { pos: [0, 2, -3], rot: [0, 0, 0, 1], space: 'local-floor' } },
    agents: {
      'box1/a3': { gid: 'g1', off: [0, 0, 0] }, // the wrong group: ignored
      'box1/a1': { gid: 'g1', off: [0.2, 0.1, -0.3] }, // applies
    },
  },
  colours: { 39: '#ff0000', 213: '#00ff00' },
  focusGid: 'g1',
  hoverId: 'box2/a2',
};

export const compute = (input) =>
  sceneModel(input.fleet, input.groupsView, input.layout, {
    colour: (n) => (input.colours && input.colours[String(n)]) || '#8b93a3',
    focusGid: input.focusGid ?? null,
    hoverId: input.hoverId ?? null,
  });

export function write() {
  mkdirSync(fileURLToPath(new URL('../fixtures/xr/', import.meta.url)), { recursive: true });
  writeFileSync(
    new URL('../fixtures/xr/scene_golden.json', import.meta.url),
    JSON.stringify({ input: INPUT, output: compute(INPUT) }, null, 1) + '\n',
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) write();
