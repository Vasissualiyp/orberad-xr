// The room controller as a whole, on stand-ins for the page: a made-up room, the sample plant kind and garden mode,
// and what only the controller calls of them, also when they throw, answer nonsense or are async.
import test from 'node:test';
import assert from 'node:assert/strict';
import { contribute, reset } from '../../src/orberad_xr/static/kernel/points.js';
import * as modes from '../../src/orberad_xr/static/kinds/modes.js';
import { attachRooms } from '../../src/orberad_xr/static/rooms/ctl.js';
import { debugObjs } from '../../src/orberad_xr/static/rooms/ctlviews.js';
import { sample } from './samplekind.mjs';

// a stand-in for the canvas and three.js: any property, call or `new` gives another one
function anything(own = {}) {
  const made = new Map(Object.entries(own));
  return new Proxy(function () {}, {
    get(_, key) {
      if (key === Symbol.toPrimitive) return () => 0;
      if (key === 'then') return undefined;
      if (key === Symbol.iterator) return function* () {};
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
const stored = new Map();
globalThis.localStorage = {
  getItem: (k) => stored.get(k) ?? null,
  setItem: (k, v) => stored.set(k, String(v)),
};
globalThis.fetch = async () => ({ ok: true, status: 204, json: async () => null });

const unhandled = [];
process.on('unhandledRejection', (e) => unhandled.push(e));

const s = sample();
const FAULTS = ['throw', 'nonsense', 'slow'];

function points(mode = {}) {
  reset();
  contribute('xr.room_kinds', s.item(), 'plantkit');
  contribute('xr.modes', s.mode(mode), 'plantkit');
}

const open = [];
test.afterEach(async () => {
  for (const r of open.splice(0)) r.ctl.dispose();
  s.fault = null;
  await new Promise((done) => setTimeout(done, 5));
  assert.deepEqual(unhandled, [], 'a rejection was left unhandled');
});

// an attached controller of a made-up room, with the plant layer loaded
async function rooms({ objects = [], flags = { watering: true }, mode = {}, ro = false } = {}) {
  points(mode);
  stored.clear();
  s.log.length = 0;
  s.apis.length = 0;
  const r = { clock: 1000, toasts: [], logs: [], pads: [] };
  const scene = { THREE: anything(), scene: anything(), pick: () => null };
  r.ctl = attachRooms({
    listing: {
      device: 'dddd0001',
      room: { id: 'r-000000a1', name: 'Room A', rev: 1, objects, anchors: [], tests: [] },
    },
    mode: 'preview',
    ro,
    scene,
    log: { add: (_, t) => r.logs.push(t) },
    toast: (t) => r.toasts.push(t),
    now: () => r.clock,
    head: () => ({ pos: [0, 1.6, 0], yaw: 0 }),
    view: () => ({ yaw: 0, pos: [0, 0, 0] }),
    controllers: () => r.pads,
    registerPanel: () => {},
    unregisterPanel: () => {},
  });
  assert.ok(r.ctl, 'the controller did not attach');
  r.ctl.attachKinds({ plantkit: flags });
  await new Promise((done) => setTimeout(done, 0));
  r.api = s.apis[0];
  r.frames = (n, ms = 50) => {
    for (let i = 0; i < n; i++) {
      r.clock += ms;
      r.ctl.frame(r.clock);
    }
  };
  // the right controller's tip (and grip) at a point, held still
  r.hold = (pos) => {
    r.pads = [
      {
        hand: 'right',
        gripPose: { pos: pos.slice(), rot: [0, 0, 0, 1], from: 'grip' },
        rayPose: { origin: pos.slice(), dir: [0, 0, -1] },
        pure: false,
      },
    ];
    r.frames(30);
  };
  open.push(r);
  return r;
}

// the wizard from the first mark to the saved room
function calibrate(r) {
  r.ctl.press('room', 'room-align');
  for (const p of [
    [0, 0.8, -1],
    [1, 0.8, -1],
  ]) {
    r.hold(p);
    r.ctl.onInput({ t: 'select', hand: 'right' });
    r.clock += 500;
  }
  r.ctl.pressMenu('done');
  r.ctl.pressMenu('accept');
  r.frames(2);
}

test('the wizard goes from the first mark to an aligned room', async () => {
  const r = await rooms();
  calibrate(r);
  assert.equal(r.ctl.room().calib.points.length, 2, r.toasts.join(' | '));
  assert.ok(r.ctl.T());
  assert.equal(r.ctl.status().code, 'calibrated');
});

test('a new object takes the kind ext, turns to the user and stops at the kind max', async () => {
  const r = await rooms();
  const first = r.api.addObject([1, 0, 0]);
  assert.deepEqual(first.ext, { leaves: 3 });
  assert.deepEqual(first.rot, [0, -0.7071, 0, 0.7071]);
  assert.ok(r.api.addObject([0, 0, -1]));
  assert.ok(r.api.addObject([0, 0, -2]));
  assert.equal(r.api.addObject([0, 0, -3]), null);
  assert.equal(r.toasts.at(-1), 'Up to 3 Plant per room');
  assert.equal(r.ctl.objects().length, 3);
});

test('a kind that gives no ext adds nothing', async () => {
  const r = await rooms();
  for (const fault of FAULTS) {
    s.fault = fault;
    assert.equal(r.api.addObject([0, 0, -1]), null, fault);
    assert.equal(r.api.addObjects([{ kind: 'plant', pos: [0, 0, -1] }]), null, fault);
    assert.equal(r.ctl.objects().length, 0, fault);
  }
});

test('guardWrite refuses a real write with its text; a broken guard lets the write pass', async () => {
  const r = await rooms();
  const o = r.api.addObject([0, 0, -1]);
  assert.equal(r.api.removeObject(o.id), false);
  assert.equal(r.toasts.at(-1), 'Water it first');
  assert.equal(r.ctl.objects().length, 1);
  const seen = s.log.filter((l) => l[0] === 'guardWrite').at(-1);
  assert.equal(seen[3], 'obj-remove');
  assert.equal(r.api.moveObject(o.id, [0, 0, -2], [0, 0, 0, 1], 'move'), true);
  assert.equal(s.log.filter((l) => l[0] === 'guardWrite').at(-1)[3], 'move');
  for (const fault of FAULTS) {
    s.fault = fault;
    const extra = r.api.batch([{ op: 'obj-set', id: o.id, label: fault }]);
    assert.equal(extra, true, fault);
  }
  s.fault = 'throw';
  assert.equal(r.api.removeObject(o.id), true);
});

test('a kind that needs an aligned room is placed only once the room is aligned', async () => {
  const r = await rooms();
  assert.equal(r.api.beginPlace({}), false);
  assert.equal(r.toasts.at(-1), 'Align the room first');
  calibrate(r);
  assert.equal(r.api.beginPlace({}), true);
  assert.equal(r.api.placing(), 'plant');
  r.api.cancelPlace();
  assert.equal(r.api.placing(), null);
});

test('the near grab of the hand alignment uses the box of bounds(), else the radius', async () => {
  const at = [0, 0.29, -1]; // above the object: inside its box, outside its radius and the near reach
  for (const fault of [null, ...FAULTS]) {
    const r = await rooms();
    r.api.addObject([0, 0, -1], { ext: { leaves: 1 } });
    s.fault = fault;
    r.ctl.pressMenu('room-hand');
    r.hold(at);
    r.ctl.onInput({ t: 'squeezestart', hand: 'right' });
    // without the box the grip takes the room itself
    assert.equal(r.ctl.hand().grabs.right, fault ? 'frame' : 'object', String(fault));
    s.fault = null;
  }
});

test('attach loads the layer for the flags of its plugin only; a broken attach loads nothing', async () => {
  assert.ok((await rooms()).api);
  assert.equal((await rooms({ flags: {} })).api, undefined);
  for (const fault of FAULTS) {
    s.fault = fault;
    const r = await rooms();
    if (fault !== 'nonsense') assert.equal(r.api, undefined, fault);
  }
});

test('a keepMenu mode toggles with the Room panel kept', async () => {
  const r = await rooms();
  r.ctl.openPage('objects');
  r.ctl.press('objects', 'kind-plant');
  assert.equal(r.ctl.mode(), 'garden');
  assert.equal(r.ctl.menu.hidden, false);
  r.ctl.press('objects', 'kind-plant');
  assert.equal(r.ctl.mode(), 'none');
  assert.equal(r.ctl.menu.hidden, false);
});

test('a mode without keepMenu closes the panel; reopenPage opens its page again', async () => {
  const r = await rooms({ mode: { keepMenu: false } });
  r.ctl.press('objects', 'kind-plant');
  assert.equal(r.ctl.mode(), 'garden');
  assert.equal(r.ctl.menu.hidden, true);
  s.log.length = 0;
  r.ctl.press('objects', 'kind-plant');
  await new Promise((done) => setTimeout(done, 0));
  assert.equal(r.ctl.mode(), 'garden', 'the second press leaves the mode on');
  assert.ok(s.log.some((l) => l[0] === 'openPage'));
});

test('the stop button of the band is the stopId of the mode', async () => {
  await rooms();
  const ids = () => modes.bandSpec('garden', { placing: true }).buttons.map((b) => b.id);
  assert.deepEqual(ids(), ['mode-exit', 'mode-collapse', 'plant-stop']);
  reset();
  contribute('xr.modes', s.mode({ stopId: undefined }), 'plantkit');
  assert.deepEqual(ids(), ['mode-exit', 'mode-collapse', 'mode-stop']);
});

test('a button of another plugin stands on the band of its mode and runs', async () => {
  const r = await rooms();
  const ran = [];
  contribute('xr.actions', {
    id: 'mist',
    label: 'Mist',
    where: 'mode:garden',
    run: (ctx) => ran.push(ctx.mode),
  });
  contribute('xr.actions', {
    id: 'else',
    label: 'Else',
    where: 'mode:shed',
    run: () => ran.push(0),
  });
  modes.setActionContext(() => ({ mode: 'preview', toast: () => {}, ro: false }));
  const ids = modes.bandSpec('garden', { placing: true }).buttons.map((b) => b.id);
  assert.deepEqual(ids, ['mode-exit', 'mode-collapse', 'modeact-mist', 'plant-stop']);
  r.ctl.setMode('garden');
  r.ctl.openPage('room');
  modes.runBandAction(r.ctl.mode(), 'modeact-mist');
  modes.runBandAction(r.ctl.mode(), 'modeact-else');
  modes.setActionContext(null);
  assert.deepEqual(ran, ['preview']);
});

test('the other api members answer, and a broken layer does not stop them', async () => {
  for (const fault of [null, ...FAULTS]) {
    const r = await rooms();
    const a = r.api;
    const o = a.addObject([0, 0, -1]);
    s.fault = fault;
    const why = String(fault);
    assert.equal(a.room().name, 'Room A', why);
    assert.equal(a.status().code, 'unaligned', why);
    assert.equal(a.aligned(), false, why);
    assert.equal(a.T(), null, why);
    assert.deepEqual(a.toRoom(a.toRef([1, 2, 3])), [1, 2, 3], why);
    assert.equal(a.objects().length, 1, why);
    assert.ok(a.roomBytes() > 100, why);
    assert.equal(a.updateObject(o.id, { label: 'Fern' }), true, why);
    assert.equal(a.setMode('garden') instanceof Promise, true, why);
    await new Promise((done) => setTimeout(done, 0));
    assert.equal(a.roomMode(), 'garden', why);
    a.modeBack({ atRoot: true });
    a.setMode('garden');
    a.exitMode('test');
    assert.equal(a.roomMode(), 'none', why);
    r.hold([0, 1, -1]);
    assert.equal(a.controllers()[0].hand, 'right', why);
    assert.deepEqual(a.rayForHand('right').dir, [0, 0, -1], why);
    assert.equal(a.handIdle('right'), true, why);
    assert.equal(a.scenePick(a.rayForHand('right')), null, why);
    assert.equal(a.nearPanel('right'), false, why);
    assert.equal(a.panelRayDist('right'), null, why);
    a.pulse('right', 0.5, 10);
    assert.equal(typeof a.alignLine(), 'string', why);
    assert.equal(a.uiPlace('xr-room'), null, why);
    assert.deepEqual(a.view(), { yaw: 0, pos: [0, 0, 0] }, why);
    assert.equal(typeof a.now(), 'number', why);
    a.log('hello');
    a.toast('hello');
    assert.equal(a.startHand(), true, why);
    r.ctl.pressMenu('hand-cancel');
    a.openRoomMenu('objects');
    a.hostPage({ id: 'plant-page', spec: () => ({ buttons: [] }), press: () => true });
    assert.equal(a.hostShown('plant-page'), true, why);
    assert.ok(a.hostPanel(), why);
    assert.ok(a.hostPlace(), why);
    a.hostDraw();
    a.hostPress('leaf');
    a.hostBack();
    a.hostClose();
    assert.equal(a.hostShown('plant-page'), false, why);
    a.button('water', 'right', 'press');
    a.bindings();
    a.labels();
    r.ctl.back('right');
    r.frames(3);
    s.fault = null;
  }
});

test('an object of a kind no plugin names is no debug shape', () => {
  const list = [{ kind: 'cube' }, { kind: 'plant' }, { kind: 'gnome' }, null];
  points();
  assert.deepEqual(debugObjs(null, list), [{ kind: 'cube' }]);
});

test('a kind keeps its objects out of the hand alignment with alignSkip', async () => {
  const r = await rooms();
  r.api.addObject([0, 0, -1]); // three leaves: the sample kind skips it
  r.ctl.pressMenu('room-hand');
  r.hold([0, 0.1, -1]);
  r.ctl.onInput({ t: 'squeezestart', hand: 'right' });
  assert.equal(r.ctl.hand().grabs.right, 'frame');
});
