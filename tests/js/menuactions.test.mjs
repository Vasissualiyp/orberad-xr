// The places other plugins fill: menu pages and buttons in the main menu, buttons on Debug > Tools.
import test from 'node:test';
import assert from 'node:assert/strict';
import { contribute, reset } from '../../src/orberad_xr/static/kernel/points.js';
import { createMenu, menuSpec } from '../../src/orberad_xr/static/menu/menu.js';
import { createTools } from '../../src/orberad_xr/static/debug/tools.js';
import { measure } from './fitkit.mjs';

// a stand-in for the canvas and three.js: any property, call or `new` gives another one
function anything(own = {}) {
  const made = new Map(Object.entries(own));
  return new Proxy(function () {}, {
    get(_, key) {
      if (key === Symbol.toPrimitive) return () => 0;
      if (key === 'then') return undefined;
      if (!made.has(key)) made.set(key, anything());
      return made.get(key);
    },
    set(_, key, value) {
      made.set(key, value);
      return true;
    },
    apply: () => anything(),
    construct: () => anything(),
  });
}
const context2d = () => anything({ measureText: (t) => ({ width: String(t).length * 10 }) });
globalThis.document = { createElement: () => anything({ getContext: context2d }) };

const ids = (spec) => spec.buttons.map((b) => b.id);
const plain = (s) => ids(menuSpec(s, measure));

function fixture() {
  reset();
  const calls = [];
  contribute('xr.actions', {
    id: 'water',
    label: 'Water',
    where: 'menu',
    run: (ctx) => calls.push(['run', ctx.mode, ctx.ro]),
  });
  contribute('xr.actions', {
    id: 'count',
    label: 'Count',
    where: 'tools',
    run: () => calls.push('count'),
  });
  contribute('xr.actions', { id: 'never', label: 'No', where: 'menu', when: () => false });
  contribute('xr.actions', {
    id: 'bad',
    label: 'Bad',
    where: 'menu',
    when() {
      throw new Error('x');
    },
  });
  contribute('xr.menu_pages', {
    id: 'plants',
    label: 'Plants',
    page: () => ({
      id: 'plants',
      spec: () => ({ rows: [], buttons: [{ id: 'leaf' }, { id: 'close' }] }),
      press: (b) => calls.push(['press', b]),
      hide: () => calls.push('hide'),
    }),
  });
  return calls;
}

test('without items the menu is the old menu; with them a page row and a button row come before Exit', () => {
  reset();
  const before = plain({ mode: 'ar' });
  assert.ok(!before.some((x) => /^(mpage|act)-/.test(x)));
  assert.deepEqual(
    plain({
      mode: 'ar',
      pages: [{ id: 'plants', label: 'Plants' }],
      actions: [{ id: 'water', label: 'Water' }],
    }),
    [...before.slice(0, -1), 'mpage-plants', 'act-water', 'exit'],
  );
});

test('the main menu runs a button and hosts a page; close returns to the menu', () => {
  const calls = fixture();
  const ctx = {
    ro: true,
    head: () => ({ pos: [0, 1.6, 0], yaw: 0 }),
    scene: { THREE: anything() },
  };
  const menu = createMenu(ctx, { mode: 'vr' });
  const drawn = () => ids(menu.spec());
  assert.ok(drawn().includes('act-water') && drawn().includes('mpage-plants'));
  assert.ok(!drawn().includes('act-never') && !drawn().includes('act-bad'));
  menu.press('act-water');
  menu.press('mpage-plants');
  assert.deepEqual(drawn(), ['leaf', 'close']);
  menu.press('leaf');
  menu.press('close');
  assert.ok(drawn().includes('exit'));
  assert.deepEqual(calls, [['run', 'vr', true], ['press', 'leaf'], 'hide']);
  reset();
});

test('a page that cannot be drawn gives the menu back', () => {
  const calls = fixture();
  contribute('xr.menu_pages', {
    id: 'broken',
    label: 'Broken',
    page: () => ({
      id: 'broken',
      spec() {
        throw new Error('x');
      },
      press: (b) => calls.push(['press', b]),
      hide: () => calls.push('hide'),
    }),
  });
  const ctx = { head: () => ({ pos: [0, 1.6, 0], yaw: 0 }), scene: { THREE: anything() } };
  const menu = createMenu(ctx, { mode: 'vr', actions: { recenter: () => calls.push('recenter') } });
  menu.press('mpage-broken');
  assert.ok(ids(menu.spec()).includes('exit'));
  menu.press('recenter');
  assert.deepEqual(calls, ['hide', 'recenter']);
  reset();
});

test('Debug > Tools shows and runs the buttons of where "tools"', () => {
  const calls = fixture();
  const tools = createTools({ measure, mode: 'ar' });
  assert.ok(ids(tools.render()).includes('act-count'));
  assert.ok(!ids(tools.spec()).includes('act-water'));
  assert.equal(tools.press('act-count'), true);
  assert.deepEqual(calls, ['count']);
  reset();
});
