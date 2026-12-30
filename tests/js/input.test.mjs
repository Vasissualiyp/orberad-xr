// Headset mode: input/input.js pure state machine, one test per event row plus two-hand and read-only rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as I from '../../src/orberad_xr/static/input/input.js';

const HEAD = { pos: [0, 1.6, 0], yaw: 0 };
const ctx = { head: HEAD };
const agentHit = (id, over = {}) => ({
  kind: 'agent',
  id,
  point: [0, 1.05, -2.2],
  dist: 2.1,
  ...over,
});
const groupHit = (id, over = {}) => ({
  kind: 'group',
  id,
  point: [0, 1.05, -2.2],
  dist: 2.2,
  ...over,
});
const projectHit = (id, over = {}) => ({
  kind: 'project',
  id,
  point: [0.1, 1.05, -2.2],
  dist: 2.2,
  ...over,
});
const panelHit = (id, over = {}) => ({
  kind: 'panel',
  id,
  point: [0.2, 1.5, -1],
  dist: 1,
  ...over,
});
const buttonHit = (panel, button, agent) => ({
  kind: 'button',
  panel,
  button,
  id: panel + ':' + button,
  agent,
  point: [0.2, 1.6, -1],
  dist: 1,
});

const hover = (st, hand, hit) =>
  I.step(st, { t: 'hover', hand, hit, ray: { origin: [0, 1.6, 0], dir: [0, 0, -1] } }, ctx).st;
const fresh = (ro = false) => I.initial(ro);

test('initial: exact shape and ro flag', () => {
  assert.deepEqual(I.initial(), {
    ro: false,
    hover: {},
    drag: {},
    ray: {},
    ptt: null,
    focusChat: null,
    pressAt: {},
  });
  assert.deepEqual(I.initial(true), {
    ro: true,
    hover: {},
    drag: {},
    ray: {},
    ptt: null,
    focusChat: null,
    pressAt: {},
  });
});

test('hover: records the hit per hand and emits a ghost while that hand drags', () => {
  let st = fresh();
  const h = agentHit('h/a');
  let r = I.step(
    st,
    { t: 'hover', hand: 'left', hit: h, ray: { origin: [0, 1.6, 0], dir: [0, 0, -1] } },
    ctx,
  );
  assert.deepEqual(r.st.hover.left, h);
  assert.deepEqual(r.fx, []);
  assert.deepEqual(st.hover, {}, 'input state not mutated');
  st = r.st;

  // grab it, then move the ray: origin + dir * dist
  r = I.step(st, { t: 'squeezestart', hand: 'left' }, ctx);
  st = r.st;
  r = I.step(
    st,
    { t: 'hover', hand: 'left', hit: h, ray: { origin: [0.1, 1.6, 0], dir: [0, 0, -1] } },
    ctx,
  );
  assert.equal(r.fx.length, 1);
  assert.equal(r.fx[0].fx, 'ghost');
  assert.equal(r.fx[0].hand, 'left');
  assert.ok(Math.abs(r.fx[0].pos[0] - 0.1) < 1e-9);
  assert.ok(Math.abs(r.fx[0].pos[2] - -2.1) < 1e-9);
  assert.deepEqual(r.st.drag.left.to, r.fx[0].pos);
  assert.deepEqual(st.drag.left.to, [0, 1.05, -2.2], 'previous state not mutated');
});

test('select: agent opens and focuses its chat', () => {
  let st = hover(fresh(), 'right', agentHit('h/a'));
  const r = I.step(st, { t: 'select', hand: 'right', now: 10 }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'open-chat', ref: 'h/a' }]);
  assert.equal(r.st.focusChat, 'h/a');
  assert.equal(st.focusChat, null);
});

test('select: button presses and focuses the panel agent when given', () => {
  let st = hover(fresh(), 'left', buttonHit('q-abc123', 'send', 'h/b'));
  let r = I.step(st, { t: 'select', hand: 'left' }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'press', panel: 'q-abc123', button: 'send' }]);
  assert.equal(r.st.focusChat, 'h/b');
  // composite id form (hitAt('button', 'q-…:send'))
  st = hover(fresh(), 'left', { kind: 'button', id: 'q-def456:up', point: [0, 0, 0], dist: 1 });
  r = I.step(st, { t: 'select', hand: 'left' }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'press', panel: 'q-def456', button: 'up' }]);
  assert.equal(r.st.focusChat, null);
});

test('select: group toggles, empty clears', () => {
  let st = hover(fresh(), 'left', groupHit('g-1'));
  let r = I.step(st, { t: 'select', hand: 'left' }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'select-group', gid: 'g-1' }]);
  assert.equal(r.st.selectedGid, 'g-1');
  // selecting the same again clears
  r = I.step(r.st, { t: 'select', hand: 'left' }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'select-group', gid: null }]);
  // another group selects it
  st = hover(r.st, 'left', groupHit('g-2'));
  r = I.step(st, { t: 'select', hand: 'left' }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'select-group', gid: 'g-2' }]);
  // empty space clears
  st = hover(r.st, 'left', { kind: 'none', id: null, point: [0, 1, -3], dist: 3 });
  r = I.step(st, { t: 'select', hand: 'left' }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'select-group', gid: null }]);
  assert.equal(r.st.selectedGid, null);
});

test('squeezestart: agents/projects/groups and the panel header; other buttons nothing; ro blocks', () => {
  for (const [hit, kind, id] of [
    [agentHit('h/a'), 'agent', 'h/a'],
    [projectHit('p-1'), 'project', 'p-1'],
    [groupHit('g-1'), 'group', 'g-1'],
    [buttonHit('q-abc', 'header'), 'panel', 'q-abc'],
  ]) {
    const st = hover(fresh(), 'left', hit);
    const r = I.step(st, { t: 'squeezestart', hand: 'left' }, ctx);
    assert.deepEqual(r.fx, [{ fx: 'drag-start', hand: 'left', kind, id }]);
    assert.equal(r.st.drag.left.kind, kind);
    assert.equal(r.st.drag.left.id, id);
    assert.equal(r.st.drag.left.dist, hit.dist);
    assert.deepEqual(r.st.drag.left.from, hit.point);
    assert.deepEqual(r.st.drag.left.head, HEAD);
    assert.deepEqual(st.drag, {});
  }
  // non-header button
  const st = hover(fresh(), 'left', buttonHit('q-abc', 'send'));
  assert.deepEqual(I.step(st, { t: 'squeezestart', hand: 'left' }, ctx).fx, []);
  // read-only blocks drags
  const ro = hover(fresh(true), 'left', agentHit('h/a'));
  const r = I.step(ro, { t: 'squeezestart', hand: 'left' }, ctx);
  assert.deepEqual(r.fx, []);
  assert.deepEqual(r.st.drag, {});
  // read-only still selects and talks
  assert.deepEqual(I.step(ro, { t: 'select', hand: 'left' }, ctx).fx, [
    { fx: 'open-chat', ref: 'h/a' },
  ]);
  assert.deepEqual(I.step(ro, { t: 'ptt', hand: 'left', down: true }, ctx).fx, [
    { fx: 'open-chat', ref: 'h/a' },
    { fx: 'ptt-start', target: 'h/a' },
  ]);
});

test('squeezestart: two hands drag different objects; the same object is ignored; one drag per hand', () => {
  let st = fresh();
  st = hover(st, 'left', agentHit('h/a'));
  st = hover(st, 'right', projectHit('p-1'));
  let r = I.step(st, { t: 'squeezestart', hand: 'left' }, ctx);
  r = I.step(r.st, { t: 'squeezestart', hand: 'right' }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'drag-start', hand: 'right', kind: 'project', id: 'p-1' }]);
  assert.equal(r.st.drag.left.id, 'h/a');
  assert.equal(r.st.drag.right.id, 'p-1');
  // second grip on the object the left hand already drags is ignored
  st = hover(r.st, 'right', agentHit('h/a'));
  const dup = I.step(st, { t: 'squeezestart', hand: 'right' }, ctx);
  assert.deepEqual(dup.fx, []);
  assert.equal(dup.st.drag.right.id, 'p-1');
  // another grip by the same hand while dragging is ignored
  const same = I.step(st, { t: 'squeezestart', hand: 'left' }, ctx);
  assert.deepEqual(same.fx, []);
  assert.equal(same.st.drag.left.id, 'h/a');
});

test('stick: drag distance 1.5 m/s clamped 0.4..5; otherwise hovered panel scroll throttled 150 ms', () => {
  let st = hover(fresh(), 'left', agentHit('h/a', { dist: 2 }));
  st = I.step(st, { t: 'squeezestart', hand: 'left' }, ctx).st;
  let r = I.step(st, { t: 'stick', hand: 'left', y: 1, dt: 0.5, now: 0 }, ctx);
  assert.ok(Math.abs(r.st.drag.left.dist - (2 - 0.75)) < 1e-9);
  assert.deepEqual(r.fx, []);
  r = I.step(r.st, { t: 'stick', hand: 'left', y: 1, dt: 10, now: 0 }, ctx);
  assert.equal(r.st.drag.left.dist, 0.4);
  r = I.step(r.st, { t: 'stick', hand: 'left', y: -1, dt: 10, now: 0 }, ctx);
  assert.equal(r.st.drag.left.dist, 5);

  // panel scroll: every stick event drives the kinetic scroll (no 150 ms steps)
  let ps = hover(fresh(), 'mouse', panelHit('q-abc'));
  r = I.step(ps, { t: 'stick', hand: 'mouse', y: 1, dt: 0.1, now: 1000 }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'scroll-stick', hand: 'mouse', panel: 'q-abc', y: 1 }]);
  r = I.step(r.st, { t: 'stick', hand: 'mouse', y: -0.5, dt: 0.1, now: 1010 }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'scroll-stick', hand: 'mouse', panel: 'q-abc', y: -0.5 }]);
  // non-panel hover does nothing
  const ag = hover(fresh(), 'mouse', agentHit('h/a'));
  assert.deepEqual(I.step(ag, { t: 'stick', hand: 'mouse', y: 1, dt: 0.1, now: 5000 }, ctx).fx, []);
});

test('squeezeend: drops with the last ghost position, clears the drag; nothing without a drag', () => {
  let st = hover(fresh(), 'right', projectHit('p-1', { point: [0, 1, -2], dist: 2 }));
  st = I.step(st, { t: 'squeezestart', hand: 'right' }, ctx).st;
  st = I.step(
    st,
    {
      t: 'hover',
      hand: 'right',
      hit: groupHit('g-2'),
      ray: { origin: [0.4, 1.6, 0], dir: [0, 0, -1] },
    },
    ctx,
  ).st;
  const r = I.step(st, { t: 'squeezeend', hand: 'right' }, ctx);
  assert.equal(r.fx.length, 1);
  assert.equal(r.fx[0].fx, 'drop');
  assert.equal(r.fx[0].hand, 'right');
  assert.equal(r.fx[0].drag.kind, 'project');
  assert.equal(r.fx[0].drag.id, 'p-1');
  assert.deepEqual(r.fx[0].drag.from, [0, 1, -2]);
  assert.deepEqual(r.fx[0].drag.to, [0.4, 1.6, -2]);
  assert.equal(r.fx[0].drag.dist, 2);
  assert.equal(r.st.drag.right, undefined);
  // no drag
  assert.deepEqual(I.step(fresh(), { t: 'squeezeend', hand: 'right' }, ctx).fx, []);
});

test('cancel: clears that hand drag or ptt; other hand untouched', () => {
  let st = fresh();
  st = hover(st, 'left', agentHit('h/a'));
  st = hover(st, 'right', groupHit('g-1'));
  st = I.step(st, { t: 'squeezestart', hand: 'left' }, ctx).st;
  st = I.step(st, { t: 'squeezestart', hand: 'right' }, ctx).st;
  let r = I.step(st, { t: 'cancel', hand: 'left' }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'drag-cancel', hand: 'left' }]);
  assert.equal(r.st.drag.left, undefined);
  assert.equal(r.st.drag.right.id, 'g-1');

  let p = hover(fresh(), 'left', agentHit('h/a'));
  p = I.step(p, { t: 'ptt', hand: 'left', down: true }, ctx).st;
  assert.equal(p.ptt.hand, 'left');
  r = I.step(p, { t: 'cancel', hand: 'left' }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'ptt-cancel' }]);
  assert.equal(r.st.ptt, null);
  // cancel on a hand with neither -> nothing
  assert.deepEqual(I.step(fresh(), { t: 'cancel', hand: 'left' }, ctx).fx, []);
});

test('ptt down/up: pointed agent, else focused chat, else toast; already held; matching hand up', () => {
  // pointed agent
  let st = hover(fresh(), 'left', agentHit('h/a'));
  let r = I.step(st, { t: 'ptt', hand: 'left', down: true }, ctx);
  assert.deepEqual(r.fx, [
    { fx: 'open-chat', ref: 'h/a' },
    { fx: 'ptt-start', target: 'h/a' },
  ]);
  assert.deepEqual(r.st.ptt, { hand: 'left', target: 'h/a' });
  assert.equal(r.st.focusChat, 'h/a');
  // already held -> nothing
  const again = I.step(r.st, { t: 'ptt', hand: 'right', down: true }, ctx);
  assert.deepEqual(again.fx, []);
  assert.equal(again.st.ptt.hand, 'left');
  // wrong hand release -> nothing; matching -> stop
  assert.deepEqual(I.step(r.st, { t: 'ptt', hand: 'right', down: false }, ctx).fx, []);
  const stop = I.step(r.st, { t: 'ptt', hand: 'left', down: false }, ctx);
  assert.deepEqual(stop.fx, [{ fx: 'ptt-stop', target: 'h/a' }]);
  assert.equal(stop.st.ptt, null);

  // no pointed agent: previous focus
  let f = hover(fresh(), 'left', agentHit('h/z'));
  f = I.step(f, { t: 'select', hand: 'left' }, ctx).st;
  f = hover(f, 'right', { kind: 'none', id: null, point: [0, 0, -3], dist: 3 });
  r = I.step(f, { t: 'ptt', hand: 'right', down: true }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'ptt-start', target: 'h/z' }]);

  // nothing pointed and no focus -> toast, ptt stays null
  const none = hover(fresh(), 'left', { kind: 'none', id: null, point: [0, 0, -3], dist: 3 });
  r = I.step(none, { t: 'ptt', hand: 'left', down: true }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'toast', text: 'Point at an agent to talk' }]);
  assert.equal(r.st.ptt, null);
  // release when not holding -> nothing
  assert.deepEqual(I.step(fresh(), { t: 'ptt', hand: 'left', down: false }, ctx).fx, []);
});

test('recenter and unknown events', () => {
  assert.deepEqual(I.step(fresh(), { t: 'recenter' }, ctx).fx, [{ fx: 'recenter' }]);
  assert.deepEqual(I.step(fresh(), { t: 'something-else' }, ctx).fx, []);
  assert.deepEqual(I.step(fresh(), null, ctx).fx, []);
});

// ---- headset fixes: trigger hold = remote grab, grab offset, stick x resizes a panel, hand keys ------------------------------

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const rayAt = (x, z = 0) => ({ origin: [x, 1.6, z], dir: [0, 0, -1] });
const hoverNow = (st, hand, hit, now, ray = rayAt(0), c = ctx) =>
  I.step(st, { t: 'hover', hand, hit, ray, now }, c);

test('trigger: a short press selects on release; nothing happens on press', () => {
  let st = hover(fresh(), 'right', agentHit('h/a'));
  let r = I.step(st, { t: 'tdown', hand: 'right', now: 100 }, ctx);
  assert.deepEqual(r.fx, []);
  st = r.st;
  r = hoverNow(st, 'right', agentHit('h/a'), 200); // still inside the hold time
  assert.deepEqual(r.fx, []);
  r = I.step(r.st, { t: 'tup', hand: 'right', now: 250 }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'open-chat', ref: 'h/a' }]);
  assert.equal(r.st.focusChat, 'h/a');
  assert.deepEqual(r.st.trig, {}, 'trigger state cleared');
  // a release with no press is ignored
  assert.deepEqual(I.step(fresh(), { t: 'tup', hand: 'right', now: 5 }, ctx).fx, []);
});

// decided from the hit under the trigger at the PRESS (hit0), in every aim mode
const MODES = {
  ray: { ...ctx, holdDrag: true },
  gravity: { ...ctx, triggerDrag: true },
  alyx: { ...ctx, triggerDrag: true },
};
test('trigger on an agent: a quick press opens its chat even when the ray slipped onto its sphere (all three modes)', () => {
  for (const [mode, c] of Object.entries(MODES)) {
    let st = hover(fresh(), 'right', agentHit('h/a'));
    st = I.step(st, { t: 'tdown', hand: 'right', now: 1000 }, c).st;
    // the trigger pull jerks the controller: the hover is the sphere now, and stays it until the release
    let r = hoverNow(st, 'right', groupHit('g-1'), 1150, rayAt(0.03), c);
    r = hoverNow(r.st, 'right', groupHit('g-1'), 1300, rayAt(0.05), c);
    assert.ok(!r.fx.some((f) => f.fx === 'drag-start'), mode + ' ' + JSON.stringify(r.fx));
    r = I.step(r.st, { t: 'tup', hand: 'right', now: 1320 }, c);
    assert.deepEqual(r.fx, [{ fx: 'open-chat', ref: 'h/a' }], mode);
    // ... even when the release hover is nothing at all
    st = hover(fresh(), 'right', agentHit('h/a'));
    st = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, c).st;
    st = hoverNow(st, 'right', { kind: 'none' }, 100, rayAt(0.2), c).st;
    assert.deepEqual(
      I.step(st, { t: 'tup', hand: 'right', now: 200 }, c).fx,
      [{ fx: 'open-chat', ref: 'h/a' }],
      mode,
    );
  }
});
// the trigger NEVER moves an agent
test('trigger on an agent: held for a second with a drift, nothing moves; the release opens its chat if the ray is still on it', () => {
  for (const [mode, c] of Object.entries(MODES)) {
    let st = hover(fresh(), 'left', agentHit('h/a', { center: [0, 1.05, -2.2] }));
    st = I.step(st, { t: 'tdown', hand: 'left', now: 1000 }, c).st;
    let r = { st, fx: [] },
      all = [];
    for (let k = 1; k <= 10; k++) {
      r = hoverNow(
        r.st,
        'left',
        agentHit('h/a', { center: [0, 1.05, -2.2] }),
        1000 + k * 100,
        rayAt(0.003 * k),
        c,
      );
      all = all.concat(r.fx);
    }
    assert.ok(
      !all.some((f) => f.fx === 'drag-start' || f.fx === 'ghost'),
      mode + ' ' + JSON.stringify(all),
    );
    assert.deepEqual(r.st.drag, {});
    r = I.step(r.st, { t: 'tup', hand: 'left', now: 2100 }, c);
    assert.deepEqual(r.fx, [{ fx: 'open-chat', ref: 'h/a' }], mode);
    // the ray slid off onto the sphere during a long hold: quietly nothing (no chat, no group select, no move)
    st = hover(fresh(), 'left', agentHit('h/a'));
    st = I.step(st, { t: 'tdown', hand: 'left', now: 0 }, c).st;
    r = hoverNow(st, 'left', groupHit('g-1'), I.D_HOLD() + 10, rayAt(0.3), c);
    assert.ok(!r.fx.some((f) => f.fx === 'drag-start'), mode);
    assert.deepEqual(
      I.step(r.st, { t: 'tup', hand: 'left', now: I.D_HOLD() + 250 }, c).fx,
      [],
      mode,
    );
    // a quick press whose ray slipped onto the sphere is still the agent's click
    st = hover(fresh(), 'left', agentHit('h/a'));
    st = I.step(st, { t: 'tdown', hand: 'left', now: 0 }, c).st;
    r = hoverNow(st, 'left', groupHit('g-1'), 100, rayAt(0.05), c);
    assert.deepEqual(
      I.step(r.st, { t: 'tup', hand: 'left', now: 150 }, c).fx,
      [{ fx: 'open-chat', ref: 'h/a' }],
      mode,
    );
  }
  // (replaces "a crystal is always a click"): a quick press folds it; held / turned it is the precise project drag
  let st = hover(fresh(), 'left', projectHit('p-1'));
  st = I.step(st, { t: 'tdown', hand: 'left', now: 1000 }, ctx).st;
  assert.deepEqual(I.step(st, { t: 'tup', hand: 'left', now: 1100 }, ctx).fx, [
    { fx: 'fold', pid: 'p-1' },
  ]);
  let r = hoverNow(st, 'left', projectHit('p-1'), 2400, rayAt(0.4));
  assert.equal(r.st.drag.left.kind, 'project');
  // the grip drags an agent and is marked as a grip drag
  st = hover(fresh(), 'left', agentHit('h/a'));
  r = I.step(st, { t: 'squeezestart', hand: 'left', now: 0 }, ctx);
  assert.ok(r.fx.some((f) => f.fx === 'drag-start' && f.kind === 'agent'));
  assert.equal(r.st.drag.left.by, 'grip');
  r = I.step(r.st, { t: 'squeezeend', hand: 'left', now: 50 }, ctx);
  assert.equal(r.fx[0].fx, 'drop');
});
test('trigger click on a far sphere selects (focuses) it from the press, in every mode', () => {
  for (const [mode, c] of Object.entries(MODES)) {
    let st = hover(fresh(), 'right', groupHit('g-1'));
    st = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, c).st;
    st = hoverNow(st, 'right', { kind: 'none' }, 120, rayAt(0), c).st;
    const r = I.step(st, { t: 'tup', hand: 'right', now: 150 }, c);
    assert.ok(
      r.fx.some((f) => f.fx === 'select-group' && f.gid === 'g-1'),
      mode + ' ' + JSON.stringify(r.fx),
    );
  }
});

test('trigger hold: read-only never grabs (it selects on release); a button is pressed, not grabbed; the header is grabbed', () => {
  let st = hover(fresh(true), 'right', agentHit('h/a'));
  st = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, ctx).st;
  let r = hoverNow(st, 'right', agentHit('h/a'), 900);
  assert.deepEqual(r.fx, []);
  assert.deepEqual(r.st.drag, {});
  r = I.step(r.st, { t: 'tup', hand: 'right', now: 1000 }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'open-chat', ref: 'h/a' }]);

  st = hover(fresh(), 'right', buttonHit('q-1', 'send', 'h/a'));
  st = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, ctx).st;
  r = hoverNow(st, 'right', buttonHit('q-1', 'send', 'h/a'), 900);
  assert.deepEqual(r.st.drag, {});
  r = I.step(r.st, { t: 'tup', hand: 'right', now: 1000 }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'press', panel: 'q-1', button: 'send' }]);

  st = hover(fresh(), 'right', buttonHit('q-1', 'header', 'h/a'));
  st = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, ctx).st;
  r = hoverNow(st, 'right', buttonHit('q-1', 'header', 'h/a'), 400);
  assert.ok(r.fx.some((f) => f.fx === 'drag-start' && f.kind === 'panel' && f.id === 'q-1'));
});

test('trigger: cancel drops a pending trigger; a trigger while the grip drags is ignored', () => {
  let st = hover(fresh(), 'left', agentHit('h/a'));
  st = I.step(st, { t: 'tdown', hand: 'left', now: 0 }, ctx).st;
  st = I.step(st, { t: 'cancel', hand: 'left' }, ctx).st;
  assert.deepEqual(st.trig, {});
  st = hover(fresh(), 'left', agentHit('h/a'));
  st = I.step(st, { t: 'squeezestart', hand: 'left' }, ctx).st;
  const r = I.step(st, { t: 'tdown', hand: 'left', now: 0 }, ctx);
  assert.equal(r.st.trig, undefined);
});

test('remote grab keeps the offset from the pointed spot to the centre; the ghost and the drop use the centre', () => {
  const hit = groupHit('g-1', { point: [0.3, 1.05, -2], center: [0, 1.05, -2.2], dist: 2 });
  let st = hover(fresh(), 'right', hit);
  let r = I.step(st, { t: 'squeezestart', hand: 'right' }, ctx);
  assert.deepEqual(r.st.drag.right.from, [0, 1.05, -2.2]);
  assert.deepEqual(r.st.drag.right.off, [-0.3, 0, -0.2]);
  // the ray moves 1 m to the right: the centre follows by 1 m, not onto the ray
  r = I.step(
    r.st,
    { t: 'hover', hand: 'right', hit, ray: { origin: [1, 1.05, 0], dir: [0, 0, -1] } },
    ctx,
  );
  const g = r.fx.find((f) => f.fx === 'ghost');
  near(g.pos[0], 0.7, 1e-9);
  near(g.pos[2], -2.2, 1e-9);
  const end = I.step(r.st, { t: 'squeezeend', hand: 'right' }, ctx);
  near(end.fx[0].drag.to[0], 0.7, 1e-9);
  // push/pull moves it along the ray
  r = I.step(r.st, { t: 'stick', hand: 'right', y: -1, dt: 0.2 }, ctx);
  near(r.st.drag.right.dist, 2.3, 1e-9);
  near(r.st.drag.right.to[2], -(2.3 + 0.2), 1e-9);
});

// grip on a panel + stick y = distance only; grip + trigger + stick y = scale about the grab point only; x never
test('stick on a held panel: grip = distance only, grip + trigger = scale about the grab point only; x does nothing', () => {
  const h = { ...buttonHit('q-1', 'header', 'h/a'), center: [0.2, 1.3, -1] };
  let st = hover(fresh(), 'right', h);
  st = I.step(st, { t: 'squeezestart', hand: 'right' }, ctx).st;
  st = I.step(
    st,
    { t: 'hover', hand: 'right', hit: h, ray: { origin: [0, 1.6, 0], dir: [0, 0, -1] } },
    ctx,
  ).st;
  const d0 = st.drag.right.dist,
    off0 = st.drag.right.off.slice();
  let r = I.step(st, { t: 'stick', hand: 'right', x: 1, y: 0, dt: 0.1 }, ctx);
  assert.ok(!r.fx.some((f) => f.fx === 'panel-scale'), 'x never scales');
  near(r.st.drag.right.dist, d0, 1e-12);
  r = I.step(r.st, { t: 'stick', hand: 'right', x: 0.3, y: -1, dt: 0.1 }, ctx); // up: farther
  assert.ok(!r.fx.some((f) => f.fx === 'panel-scale'));
  assert.ok(r.st.drag.right.dist > d0 + 0.05, 'farther');
  assert.deepEqual(r.st.drag.right.off, off0, 'no scaling, the grab offset kept');
  const d1 = r.st.drag.right.dist;
  r = I.step(r.st, { t: 'tdown', hand: 'right', now: 5 }, ctx);
  r = I.step(r.st, { t: 'stick', hand: 'right', x: 0, y: -1, dt: 0.1 }, ctx);
  const f = r.fx.find((x) => x.fx === 'panel-scale');
  assert.ok(f && f.id === 'q-1' && f.scale > 1 && f.scale < 1.2, JSON.stringify(r.fx));
  near(r.st.drag.right.dist, d1, 1e-12);
  off0.forEach((v, i) => near(r.st.drag.right.off[i], Math.round(v * f.scale * 1e4) / 1e4, 2e-4));
  // the grab point stays under the ray: centre - off is the ray point at dist
  const g = r.fx.find((x) => x.fx === 'ghost');
  assert.ok(g, 'the panel follows');
  r = I.step(r.st, { t: 'tup', hand: 'right', now: 9 }, ctx);
  assert.equal(r.fx.length, 0, 'the trigger released on a held panel does nothing else');
  assert.equal(r.st.drag.right.trig, false);
  const drop = I.step(r.st, { t: 'squeezeend', hand: 'right' }, ctx);
  assert.ok(Number.isFinite(drop.fx[0].drag.scale));
  st = hover(fresh(), 'right', agentHit('h/a'));
  st = I.step(st, { t: 'squeezestart', hand: 'right' }, ctx).st;
  assert.equal(I.step(st, { t: 'stick', hand: 'right', x: 1, y: 0, dt: 0.1 }, ctx).fx.length, 0);
});

test('handKeys: handedness when left/right and unique, else by slot, conflicts get c<i>', () => {
  assert.deepEqual(I.handKeys(['left', 'right']), ['left', 'right']);
  assert.deepEqual(I.handKeys(['right', 'left']), ['right', 'left']);
  assert.deepEqual(I.handKeys([null, null]), ['left', 'right']);
  assert.deepEqual(I.handKeys(['none', 'none']), ['left', 'right']);
  assert.deepEqual(I.handKeys(['right', null]), ['right', 'c1'], 'slot 1 would also be right');
  assert.deepEqual(I.handKeys(['left', 'left']), ['left', 'c1']);
  assert.deepEqual(I.handKeys([]), ['left', 'right']);
});

test('trigger on the glass of a group turns it: spin fx while held, a select only when it did not turn', () => {
  let st = hover(fresh(), 'left', groupHit('g-1'));
  let r = I.step(st, { t: 'tdown', hand: 'left', now: 0 }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'spin-start', hand: 'left', gid: 'g-1' }]);
  r = hoverNow(r.st, 'left', groupHit('g-1'), 500, { origin: [0, 1.6, 0], dir: [0, 0, -1] });
  assert.deepEqual(r.fx, [{ fx: 'spin', hand: 'left', gid: 'g-1' }]);
  assert.deepEqual(r.st.drag, {}, 'no ghost drag');
  r = I.step(r.st, { t: 'tup', hand: 'left', now: 600 }, ctx);
  assert.deepEqual(
    r.fx.map((f) => f.fx),
    ['spin-end', 'select-group'],
    'a still press selects',
  );
  st = hover(fresh(), 'left', groupHit('g-1'));
  st = I.step(st, { t: 'tdown', hand: 'left', now: 0 }, ctx).st;
  st = hoverNow(st, 'left', groupHit('g-1'), 20, { origin: [0, 1.6, 0], dir: [0, 0, -1] }).st;
  const tilt = [Math.sin(0.2), 0, -Math.cos(0.2)];
  st = hoverNow(st, 'left', groupHit('g-1'), 40, { origin: [0, 1.6, 0], dir: tilt }).st;
  r = I.step(st, { t: 'tup', hand: 'left', now: 60 }, ctx);
  assert.deepEqual(
    r.fx.map((f) => f.fx),
    ['spin-end'],
    'a turn is not a select',
  );
  // read-only: no spin, a plain select
  st = hover(fresh(true), 'left', groupHit('g-1'));
  r = I.step(st, { t: 'tdown', hand: 'left', now: 0 }, ctx);
  assert.deepEqual(r.fx, []);
});

test('trigger on a chat transcript grabs the text; a crystal select folds its project', () => {
  let st = hover(fresh(), 'right', { ...panelHit('q-abc'), area: 'body' });
  let r = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'scroll-grab', hand: 'right', panel: 'q-abc' }]);
  r = hoverNow(r.st, 'right', { ...panelHit('q-abc'), area: 'body' }, 900);
  assert.deepEqual(r.st.drag, {}, 'never a panel move');
  r = I.step(r.st, { t: 'tup', hand: 'right', now: 1000 }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'scroll-release', hand: 'right', panel: 'q-abc' }]);
  st = hover(fresh(), 'right', projectHit('fold:p-1'));
  r = I.step(st, { t: 'select', hand: 'right' }, ctx);
  assert.deepEqual(r.fx, [{ fx: 'fold', pid: 'p-1' }]);
});

test('Ray mode: a trigger held still on the glass grabs the sphere by the ray; a sweep still turns it; Gravity mode never', () => {
  const rayCtx = { ...ctx, holdDrag: true };
  let st = hover(fresh(), 'left', groupHit('g-1'));
  st = I.step(st, { t: 'tdown', hand: 'left', now: 0 }, rayCtx).st;
  let r = hoverNow(
    st,
    'left',
    groupHit('g-1'),
    100,
    { origin: [0, 1.6, 0], dir: [0, 0, -1] },
    rayCtx,
  );
  assert.deepEqual(
    r.fx.map((f) => f.fx),
    ['spin'],
    'before the hold time it is a turn',
  );
  r = hoverNow(
    r.st,
    'left',
    groupHit('g-1'),
    400,
    { origin: [0, 1.6, 0], dir: [0, 0, -1] },
    rayCtx,
  );
  assert.deepEqual(
    r.fx.map((f) => f.fx),
    ['spin-end', 'drag-start'],
    'held still: the ray grabs it',
  );
  assert.equal(r.st.drag.left.kind, 'group');
  r = I.step(r.st, { t: 'tup', hand: 'left', now: 900 }, rayCtx);
  assert.deepEqual(
    r.fx.map((f) => f.fx),
    ['drop'],
  );
  // a sweep before the hold time stays a turn however long it is held
  st = hover(fresh(), 'left', groupHit('g-1'));
  st = I.step(st, { t: 'tdown', hand: 'left', now: 0 }, rayCtx).st;
  st = hoverNow(
    st,
    'left',
    groupHit('g-1'),
    20,
    { origin: [0, 1.6, 0], dir: [0, 0, -1] },
    rayCtx,
  ).st;
  st = hoverNow(
    st,
    'left',
    groupHit('g-1'),
    60,
    { origin: [0, 1.6, 0], dir: [Math.sin(0.2), 0, -Math.cos(0.2)] },
    rayCtx,
  ).st;
  r = hoverNow(
    st,
    'left',
    groupHit('g-1'),
    800,
    { origin: [0, 1.6, 0], dir: [Math.sin(0.25), 0, -Math.cos(0.25)] },
    rayCtx,
  );
  assert.deepEqual(
    r.fx.map((f) => f.fx),
    ['spin'],
  );
  // without holdDrag (Gravity mode) a held trigger only turns
  st = hover(fresh(), 'left', groupHit('g-1'));
  st = I.step(st, { t: 'tdown', hand: 'left', now: 0 }, ctx).st;
  r = hoverNow(st, 'left', groupHit('g-1'), 900, { origin: [0, 1.6, 0], dir: [0, 0, -1] });
  assert.deepEqual(
    r.fx.map((f) => f.fx),
    ['spin'],
  );
});

// the record button records only while the trigger that went down on it is held
test('mic: down on the button records, up anywhere stops, done -> idle; repaints and extra selects change nothing', () => {
  let st = I.micCreate(),
    r;
  const run = (ev) => {
    r = I.micStep(st, ev);
    st = r.st;
    return r.fx.map((f) => f.fx);
  };
  assert.deepEqual(run({ t: 'down', hand: 'right', ref: 'h/a' }), ['start']);
  assert.equal(st.state, 'recording');
  for (const ev of [
    { t: 'repaint' },
    { t: 'hover' },
    { t: 'select' },
    { t: 'down', hand: 'right', ref: 'h/a' },
    { t: 'down', hand: 'left', ref: 'h/b' },
    { t: 'up', hand: 'left' },
    { t: 'done' },
  ])
    assert.deepEqual(run(ev), [], JSON.stringify(ev));
  assert.equal(st.state, 'recording');
  assert.deepEqual(run({ t: 'up', hand: 'right' }), ['stop']); // released off the button: the up carries no button at all
  assert.equal(st.state, 'stopping');
  for (const ev of [
    { t: 'down', hand: 'right', ref: 'h/a' },
    { t: 'up', hand: 'right' },
    { t: 'repaint' },
  ])
    assert.deepEqual(run(ev), []);
  run({ t: 'done' });
  assert.equal(st.state, 'idle');
  assert.deepEqual(run({ t: 'up', hand: 'right' }), [], 'a stray release never starts anything');
  assert.deepEqual(run({ t: 'done' }), []);
  assert.equal(st.state, 'idle');
});
test('mic: tracking lost or the session ending stops; a failed start goes idle and the next press starts cleanly', () => {
  let st = I.micCreate();
  const run = (ev) => {
    const r = I.micStep(st, ev);
    st = r.st;
    return r.fx.map((f) => f.fx);
  };
  run({ t: 'down', hand: 'left', ref: 'h/a' });
  assert.deepEqual(run({ t: 'lost', hand: 'right' }), [], 'the other hand');
  assert.deepEqual(run({ t: 'lost', hand: 'left' }), ['stop']);
  run({ t: 'done' });
  run({ t: 'down', hand: 'left', ref: 'h/a' });
  assert.deepEqual(run({ t: 'end' }), ['stop']);
  run({ t: 'done' });
  // the microphone refused: error while the trigger is still held -> idle; its release does nothing; the next press starts
  assert.deepEqual(run({ t: 'down', hand: 'right', ref: 'h/a' }), ['start']);
  run({ t: 'error' });
  assert.equal(st.state, 'idle');
  assert.deepEqual(
    run({ t: 'up', hand: 'right' }),
    [],
    'the release after a failure does not start a recording (the old toggle did)',
  );
  assert.deepEqual(run({ t: 'down', hand: 'right', ref: 'h/a' }), ['start']);
  assert.deepEqual(run({ t: 'down', hand: 'right' }), [], 'no ref: not on the button');
});

test('Gravity/Alyx: the trigger on a sphere is the precise ray drag (turn 2 degrees or hold); a still click selects it', () => {
  const tctx = { ...ctx, triggerDrag: true };
  const g = groupHit('g1');
  // a turn of the ray past 2 degrees grabs it by the ray at once
  let st = hover(fresh(), 'right', g);
  let r = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, tctx);
  assert.ok(!r.fx.some((f) => f.fx === 'spin-start'), 'no turn in these modes');
  r = I.step(r.st, { t: 'hover', hand: 'right', hit: g, ray: rayAt(0), now: 20 }, tctx);
  r = I.step(
    r.st,
    {
      t: 'hover',
      hand: 'right',
      hit: g,
      ray: { origin: [0, 1.6, 0], dir: [Math.sin(0.06), 0, -Math.cos(0.06)] },
      now: 60,
    },
    tctx,
  );
  assert.ok(
    r.fx.some((f) => f.fx === 'drag-start' && f.kind === 'group' && f.id === 'g1'),
    JSON.stringify(r.fx),
  );
  r = I.step(r.st, { t: 'tup', hand: 'right', now: 300 }, tctx);
  assert.equal(r.fx[0].fx, 'drop');
  // held still past holdMs: grabbed too
  st = hover(fresh(), 'right', g);
  r = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, tctx);
  r = I.step(r.st, { t: 'hover', hand: 'right', hit: g, ray: rayAt(0), now: 400 }, tctx);
  assert.ok(r.fx.some((f) => f.fx === 'drag-start'));
  // a quick still click selects the group
  st = hover(fresh(), 'right', g);
  r = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, tctx);
  r = I.step(r.st, { t: 'hover', hand: 'right', hit: g, ray: rayAt(0), now: 50 }, tctx);
  r = I.step(r.st, { t: 'tup', hand: 'right', now: 120 }, tctx);
  assert.deepEqual(r.fx, [{ fx: 'select-group', gid: 'g1' }]);
});
