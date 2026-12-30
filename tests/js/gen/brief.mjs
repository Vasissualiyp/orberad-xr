// Writes tests/js/fixtures/web/brief.json: made-up briefs of two agents, the first one waiting for a
// permission. Run from the tree: node tests/js/gen/brief.mjs
import { mkdirSync, writeFileSync } from 'node:fs';

const BRIEFS = {
  'box1/claude-0a1b2c3d4e': {
    cwd: '/home/alice/demo',
    host: 'box1',
    project: 'demo',
    state: 'needs_permission',
    now: 'Waiting for a permission',
    blocked_on: {
      type: 'permission',
      text: 'Bash: rm -rf dist/ (allow?)',
      expect_since: '2026-01-15T10:00:00Z',
      options: [
        { n: 1, label: 'Yes' },
        { n: 2, label: 'Yes, and do not ask again' },
        { n: 3, label: 'No' },
      ],
    },
  },
  'box2/claude-1b2c3d4e5f': {
    cwd: '/home/alice/demo',
    host: 'box2',
    project: 'demo',
    state: 'working',
    now: 'Running the tests',
  },
};

const dir = new URL('../fixtures/web/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('brief.json', dir), JSON.stringify(BRIEFS, null, 2) + '\n');
