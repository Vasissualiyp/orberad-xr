// The request bodies of the group operations, against a stand-in fetch. tests/test_bodies.py sends the
// same functions to a real core.
import test from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../../src/orberad_xr/static/kernel/net.js';

function server(replies) {
  const posts = [];
  globalThis.fetch = async (path, options = {}) => {
    if (options.method === 'POST') posts.push(JSON.parse(options.body));
    const [status, data] = options.method === 'POST' ? replies.shift() : [200, { rev: 4 }];
    return { status, ok: status < 400, json: async () => data };
  };
  return posts;
}

test('into a group: set; out to either Ungrouped: back to the rules', async () => {
  const posts = server([
    [200, {}],
    [200, {}],
    [200, {}],
  ]);
  await api.moveAgents(['box1/a1'], 'g1');
  await api.moveAgents(['box1/a1'], '_ungrouped');
  await api.moveAgents(['box1/a1'], '__none');
  assert.deepEqual(posts, [
    { op: 'set', ids: ['box1/a1'], group: 'g1', expect_rev: 4 },
    { op: 'set', ids: ['box1/a1'], auto: true, expect_rev: 4 },
    { op: 'set', ids: ['box1/a1'], auto: true, expect_rev: 4 },
  ]);
});

test('a registry that moved on gets the operation once more', async () => {
  const conflict = [409, { error: 'changed', code: 'conflict', current: 9 }];
  const posts = server([conflict, [200, {}]]);
  await api.moveAgents(['box1/a1'], 'g1');
  assert.deepEqual(
    posts.map((p) => p.expect_rev),
    [4, 9],
  );
  server([conflict, conflict]);
  await assert.rejects(api.moveAgents(['box1/a1'], 'g1'), { status: 409 });
  // a refusal that names no revision is not sent again
  const refused = server([[409, { error: 'busy', code: 'busy' }]]);
  await assert.rejects(api.moveAgents(['box1/a1'], 'g1'), { status: 409 });
  assert.equal(refused.length, 1);
});

test('a new group is found by its name in the registry core answers with', async () => {
  const groups = [
    { id: 'old', name: 'Sample  Two', archived: true },
    { id: 'new', name: 'sample two' },
  ];
  server([[200, { rev: 5, groups }]]);
  assert.equal((await api.newGroup('Sample Two ')).group.id, 'new');
});
