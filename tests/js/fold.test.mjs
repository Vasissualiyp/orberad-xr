// Optimistic project fold/unfold (grab/fold.js). Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../src/orberad_xr/static/grab/fold.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('ease: endpoints, midpoint, clamping and monotonicity', () => {
  near(F.ease(0), 0, 1e-12);
  near(F.ease(0.5), 0.5, 1e-12);
  near(F.ease(1), 1, 1e-12);
  near(F.ease(-2), 0, 1e-12);
  near(F.ease(3), 1, 1e-12);
  let prev = -1;
  for (let i = 0; i <= 20; i++) {
    const v = F.ease(i / 20);
    assert.ok(v >= prev, `monotone at ${i}`);
    prev = v;
  }
});

test('fold ends at head/shrink and unfold starts there and ends at 0', () => {
  const head = [1, 2, 3];
  const members = [
    { key: 'agent:a', pos: [0, 1, 3] },
    { key: 'agent:b', pos: [1, 0, 3] },
  ];
  const fold = F.begin({ pid: 'p', dir: 1, head, members, now: 1000 });
  const at0 = F.frame(fold, 1000);
  assert.deepEqual(at0.disp.get('agent:a'), [0, 0, 0, 0]);
  assert.equal(at0.done, false);
  const mid = F.frame(fold, 1225);
  assert.deepEqual(mid.disp.get('agent:a'), [0.5, 0.5, 0, 0.4]);
  assert.deepEqual(mid.disp.get('agent:b'), [0, 1, 0, 0.4]);
  assert.equal(mid.done, false);
  const end = F.frame(fold, 1450);
  assert.deepEqual(end.disp.get('agent:a'), [1, 1, 0, 0.8]);
  assert.deepEqual(end.disp.get('agent:b'), [0, 2, 0, 0.8]);
  assert.equal(end.done, true);
  assert.deepEqual(F.frame(fold, 9999).disp.get('agent:a'), [1, 1, 0, 0.8]);

  const unfold = F.begin({ pid: 'p', dir: -1, head, members, now: 1000 });
  const u0 = F.frame(unfold, 1000);
  assert.deepEqual(u0.disp.get('agent:a'), [1, 1, 0, 0.8]);
  assert.equal(u0.done, false);
  const um = F.frame(unfold, 1225);
  assert.deepEqual(um.disp.get('agent:a'), [0.5, 0.5, 0, 0.4]);
  const uEnd = F.frame(unfold, 1450);
  assert.deepEqual(uEnd.disp.get('agent:a'), [0, 0, 0, 0]);
  assert.deepEqual(uEnd.disp.get('agent:b'), [0, 0, 0, 0]);
  assert.equal(uEnd.done, true);

  // boolean / string direction encodings
  assert.equal(
    F.frame(F.begin({ pid: 'p', dir: true, head, members, now: 0 }), 450).disp.get('agent:a')[0],
    1,
  );
  assert.equal(
    F.frame(F.begin({ pid: 'p', dir: false, head, members, now: 0 }), 450).disp.get('agent:a')[0],
    0,
  );
  assert.equal(
    F.frame(F.begin({ pid: 'p', dir: 'fold', head, members, now: 0 }), 450).disp.get('agent:a')[0],
    1,
  );
  assert.equal(
    F.frame(F.begin({ pid: 'p', dir: 'unfold', head, members, now: 0 }), 450).disp.get(
      'agent:a',
    )[0],
    0,
  );
});

test('fold.ms 0 completes at once with the end state', () => {
  const head = [1, 0, 0];
  const members = [{ key: 'agent:a', pos: [0, 0, 0] }];
  const P0 = { ...F.FOLD, ms: 0 };
  const fold = F.begin({ pid: 'p', dir: 1, head, members, now: 100 });
  const f = F.frame(fold, 100, P0);
  assert.deepEqual(f.disp.get('agent:a'), [1, 0, 0, 0.8]);
  assert.equal(f.done, true);
  const unfold = F.begin({ pid: 'p', dir: -1, head, members, now: 100 });
  const u = F.frame(unfold, 100, P0);
  assert.deepEqual(u.disp.get('agent:a'), [0, 0, 0, 0]);
  assert.equal(u.done, true);
});

test('patchView: same object when empty, a copy otherwise, never mutates its input', () => {
  const view = {
    groups: [{ id: 'g' }],
    projects: {
      items: [
        { id: 'p1', name: 'P1', collapsed: false },
        { id: 'p2', name: 'P2', collapsed: true },
      ],
    },
    extra: 'keep',
  };
  const snapshot = JSON.stringify(view);
  const empty = F.patchView(view, new Map());
  assert.equal(empty, view);
  const out = F.patchView(
    view,
    new Map([
      ['p1', true],
      ['missing', false],
    ]),
  );
  assert.notEqual(out, view);
  assert.notEqual(out.projects, view.projects);
  assert.notEqual(out.projects.items, view.projects.items);
  assert.equal(out.projects.items[0].collapsed, true);
  assert.equal(out.projects.items[1].collapsed, true);
  assert.equal(out.extra, 'keep');
  assert.equal(view.projects.items[0].collapsed, false, 'input untouched');
  assert.equal(JSON.stringify(view), snapshot);
  const out2 = F.patchView(view, new Map([['p2', false]]));
  assert.equal(out2.projects.items[1].collapsed, false);
  assert.equal(out2.projects.items[0].collapsed, false);
});

test('settle: drops overrides the server view agrees with and returns their pids', () => {
  const overrides = new Map([
    ['p1', true],
    ['p2', false],
    ['p3', true],
    ['p4', true],
  ]);
  const view = {
    groups: [],
    projects: {
      items: [
        { id: 'p1', collapsed: true },
        { id: 'p2', collapsed: true },
        { id: 'p3', collapsed: false },
      ],
    },
  };
  assert.deepEqual(F.settle(overrides, view), ['p1']);
  assert.equal(overrides.has('p1'), false);
  assert.equal(overrides.has('p2'), true);
  assert.equal(overrides.has('p3'), true);
  assert.equal(overrides.has('p4'), true, 'project absent from the view keeps its override');
  assert.deepEqual(F.settle(overrides, view), []);
  view.projects.items[1].collapsed = false;
  assert.deepEqual(F.settle(overrides, view), ['p2']);
  assert.equal(overrides.size, 2);
  assert.deepEqual(F.settle(new Map(), view), []);
});
