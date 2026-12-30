// the room-object kind registry and host.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../src/orberad_xr/static/kinds/kinds.js';
import * as points from '../../src/orberad_xr/static/kernel/points.js';
import { sample } from './samplekind.mjs';

const SHIPPED = JSON.parse(JSON.stringify(K.KINDS)); // before any test clears the registry

function clearKinds() {
  for (const k of Object.keys(K.KINDS)) delete K.KINDS[k];
}

test('registerKind validates and defaults its fields', () => {
  clearKinds();
  for (const bad of ['', 'A', '1abc', 'a', 'a'.repeat(17), 'bad-name', 'bad name']) {
    assert.throws(() => K.registerKind(bad, { module: './x.js', menu: 'X' }), /bad kind/, bad);
  }
  for (const dbg of ['cube', 'axes', 'ruler', 'grid', 'pillar', 'pin']) {
    assert.throws(() => K.registerKind(dbg, { module: './x.js', menu: 'X' }), /bad kind/);
  }
  assert.throws(() => K.registerKind('fan', { menu: 'Fans' }), /bad kind/);
  assert.throws(() => K.registerKind('fan', { module: '', menu: 'Fans' }), /bad kind/);
  assert.throws(() => K.registerKind('fan', { create: 5, menu: 'Fans' }), /bad kind/);
  assert.throws(() => K.registerKind('fan', { module: './x.js' }), /bad kind/);
  assert.throws(
    () => K.registerKind('fan', { module: './x.js', menu: 'x'.repeat(41) }),
    /bad kind/,
  );
  assert.throws(() => K.registerKind('fan', null), /bad kind/);
  const e = K.registerKind('fan', {
    module: './x.js',
    menu: 'Fans',
    radius: 0.06,
    needsAligned: true,
  });
  assert.deepEqual(e, {
    module: './x.js',
    create: null,
    menu: 'Fans',
    radius: 0.06,
    needsAligned: true,
  });
  assert.ok(K.isExtKind('fan'));
  assert.equal(K.kindEntry('fan'), e);
  assert.equal(K.isExtKind('cube'), false);
  assert.equal(K.kindEntry('nope'), null);
  assert.equal(K.kindEntry('toString'), null);
  // defaults
  const d = K.registerKind('fakea', { create: () => ({ sync() {} }), menu: 'Fake' });
  assert.equal(d.radius, 0.1);
  assert.equal(d.needsAligned, false);
  assert.equal(d.module, null);
});

test('kindEntries is sorted by kind and uses kind- buttons', () => {
  clearKinds();
  K.registerKind('zline', { create: () => ({ sync() {} }), menu: 'Z' });
  K.registerKind('alpha', { create: () => ({ sync() {} }), menu: 'A' });
  K.registerKind('mid', { create: () => ({ sync() {} }), menu: 'M' });
  assert.deepEqual(K.kindEntries(), [
    { kind: 'alpha', button: 'kind-alpha', text: 'A', mode: null },
    { kind: 'mid', button: 'kind-mid', text: 'M', mode: null },
    { kind: 'zline', button: 'kind-zline', text: 'Z', mode: null },
  ]);
});

test('loadKind favours create and fails quietly on a bad module', async () => {
  clearKinds();
  const create = () => ({ sync() {} });
  K.registerKind('pref', { create, module: './does-not-exist.js', menu: 'P' });
  assert.equal(typeof (await K.loadKind('pref')), 'function');
  assert.equal(await K.loadKind('pref'), create);
  K.registerKind('badmod', { module: './does-not-exist.js', menu: 'B' });
  assert.equal(await K.loadKind('badmod'), null);
  assert.equal(await K.loadKind('unknown'), null);
});

test('createKindsHost sync splits by kind, syncs [] after removal, binds the api', async () => {
  clearKinds();
  const log = {};
  let base;
  const calls = { a: [], b: [] };
  const bindings = {};
  K.registerKind('kindaa', {
    menu: 'A',
    create: (api) => {
      bindings.aapi = api;
      return {
        sync(objs, ctx) {
          calls.a.push(objs.map((o) => o.id));
        },
        hook: () => ({ id: 'a' }),
      };
    },
  });
  K.registerKind('kindbb', {
    menu: 'B',
    create: (api) => {
      bindings.bapi = api;
      return {
        sync(objs) {
          calls.b.push(objs.map((o) => o.id));
        },
        hook: () => ({ id: 'b' }),
      };
    },
  });
  let ensureCalls = 0;
  const api = {
    objects: () => [
      { id: 'o-1', kind: 'kindaa' },
      { id: 'o-2', kind: 'cube' },
      { id: 'o-3', kind: 'kindbb' },
    ],
    beginPlace: (kind, opts) => {
      ensureCalls++;
      return { kind, opts };
    },
    addObject: (kind, pos, opts) => {
      ensureCalls++;
      return { kind, pos, opts };
    },
    marker: 7,
  };
  base = api;
  const host = K.createKindsHost(api);
  const ctx = {
    T: { q: [0, 0, 0, 1], t: [0, 0, 0] },
    aligned: true,
    status: { code: 'calibrated' },
    hand: false,
    ro: false,
  };
  host.sync(api.objects(), ctx);
  await host.ensure('kindaa');
  await host.ensure('kindbb');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(host.has('kindaa'), true);
  assert.equal(host.has('kindbb'), true);
  assert.equal(host.has('cube'), false);
  host.sync(api.objects(), ctx);
  assert.deepEqual(calls.a.at(-1), ['o-1']);
  assert.deepEqual(calls.b.at(-1), ['o-3']);
  // removed objects: an empty list for that kind
  host.sync([{ id: 'o-3', kind: 'kindbb' }], ctx);
  assert.deepEqual(calls.a.at(-1), []);
  assert.deepEqual(calls.b.at(-1), ['o-3']);
  // kindApi bindings
  const aapi = bindings.aapi;
  assert.equal(aapi.marker, 7);
  assert.deepEqual(
    aapi.objects().map((o) => o.id),
    ['o-1'],
  );
  assert.deepEqual(aapi.beginPlace({ ext: { x: 1 } }), { kind: 'kindaa', opts: { ext: { x: 1 } } });
  assert.deepEqual(aapi.addObject([1, 2, 3], { label: 'L' }), {
    kind: 'kindaa',
    pos: [1, 2, 3],
    opts: { label: 'L' },
  });
  assert.deepEqual(host.hooks(), { kindaa: { id: 'a' }, kindbb: { id: 'b' } });
  // ensure is called once per kind (the create function ran once)
  assert.equal(await host.ensure('kindaa'), true);
  assert.equal(calls.a.length >= 2, true);
  assert.equal(await host.open('unknown'), false);
  await host.dispose();
});

test('ensure calls createKindLayer once and returns false for unknown or failed kinds', async () => {
  clearKinds();
  let made = 0;
  K.registerKind('once', {
    menu: 'Once',
    create: () => {
      made++;
      return { sync() {} };
    },
  });
  K.registerKind('broken', {
    menu: 'Broken',
    create: () => {
      throw new Error('boom');
    },
  });
  const host = K.createKindsHost({ objects: () => [] });
  assert.equal(await host.ensure('nope'), false);
  assert.equal(await host.ensure('broken'), false);
  assert.equal(await host.ensure('broken'), false);
  assert.equal(made, 0);
  assert.equal(
    await Promise.all([host.ensure('once'), host.ensure('once')]).then((x) => x.every(Boolean)),
    true,
  );
  assert.equal(await host.ensure('once'), true);
  assert.equal(made, 1);
});

test('pick returns the nearest across two kinds', async () => {
  clearKinds();
  K.registerKind('neara', {
    menu: 'A',
    create: () => ({ sync() {}, pick: (o, d) => ({ id: 'a1', dist: 2.5, point: [1, 0, 0] }) }),
  });
  K.registerKind('nearb', {
    menu: 'B',
    create: () => ({ sync() {}, pick: (o, d) => ({ id: 'b1', dist: 1.2, point: [2, 0, 0] }) }),
  });
  const host = K.createKindsHost({ objects: () => [] });
  await host.ensure('neara');
  await host.ensure('nearb');
  assert.deepEqual(host.pick([0, 0, 0], [0, 0, -1]), {
    kind: 'nearb',
    id: 'b1',
    dist: 1.2,
    point: [2, 0, 0],
  });
});

test('onInput stops at the first true, ghost/hooks/ghost without layer', async () => {
  clearKinds();
  const seen = [];
  let answer = false;
  K.registerKind('inputa', {
    menu: 'A',
    create: () => ({
      sync() {},
      onInput: (ev) => {
        seen.push('a');
        return answer;
      },
      ghost: (o) => !!o,
    }),
  });
  K.registerKind('inputb', {
    menu: 'B',
    create: () => ({
      sync() {},
      onInput: (ev) => {
        seen.push('b');
        return true;
      },
      hook: () => ({ ok: true }),
    }),
  });
  const host = K.createKindsHost({ objects: () => [] });
  await host.ensure('inputa');
  await host.ensure('inputb');
  seen.length = 0;
  assert.equal(host.onInput({ t: 'select' }, { ray: null, blocked: () => false, now: 1 }), true);
  assert.deepEqual(seen, ['a', 'b']);
  answer = true;
  seen.length = 0;
  assert.equal(host.onInput({ t: 'select' }, { ray: null, blocked: () => false, now: 1 }), true);
  assert.deepEqual(seen, ['a']);
  // ghost: true only when the layer drew it; layers without ghost return false
  assert.equal(host.ghost('inputa', { id: 'o-1' }), true);
  assert.equal(host.ghost('inputa', null), false);
  assert.equal(host.ghost('inputb', { id: 'o-1' }), false);
  assert.equal(host.ghost('unknown', { id: 'o-1' }), false);
  assert.deepEqual(host.hooks(), { inputa: null, inputb: { ok: true } });
  host.dispose();
});

test('a module that finishes loading after dispose is disposed and never joins the host', async () => {
  clearKinds();
  globalThis.__lateDisposed = 0;
  const src =
    'export function createKindLayer(){ return { sync(){}, dispose(){ globalThis.__lateDisposed++; } }; }';
  K.registerKind('late', {
    menu: 'Late',
    module: 'data:text/javascript,' + encodeURIComponent(src),
  });
  const host = K.createKindsHost({ objects: () => [] });
  const p = host.ensure('late');
  host.dispose();
  assert.equal(await p, false);
  assert.equal(host.has('late'), false);
  assert.equal(globalThis.__lateDisposed, 1);
  delete globalThis.__lateDisposed;
});

test('event(kind, d) loads the layer and hands it the server event', async () => {
  const seen = [];
  K.registerKind('evk', {
    create: () => ({
      onServer: (d) => {
        seen.push(d);
      },
    }),
    menu: 'Evk ›',
  });
  const host = K.createKindsHost({});
  assert.equal(await host.event('evk', { kind: 'x' }), true);
  assert.deepEqual(seen, [{ kind: 'x' }]);
  assert.equal(await host.event('nope', {}), false);
  host.dispose();
});

test('a kind may name its room mode; the host tells layers the mode and routes B/Y back', async () => {
  clearKinds();
  K.registerKind('mm', {
    create: () => ({
      sync() {},
      onMode(m) {
        seen.push(m);
      },
      onBack() {
        backs.push(1);
        return true;
      },
    }),
    menu: 'M mode',
    mode: 'fern',
  });
  K.registerKind('pl', { create: () => ({ sync() {} }), menu: 'P' });
  const seen = [],
    backs = [];
  assert.equal(K.kindEntry('mm').mode, 'fern');
  assert.equal(K.kindEntry('pl').mode, undefined);
  assert.deepEqual(
    K.kindEntries().map((e) => [e.kind, e.mode]),
    [
      ['mm', 'fern'],
      ['pl', null],
    ],
  );
  const host = K.createKindsHost({});
  assert.equal(host.back('left'), false);
  await host.ensure('mm');
  host.mode('fern');
  assert.deepEqual(seen, ['fern']);
  assert.equal(host.back('left'), true);
  assert.deepEqual(backs, [1]);
  // a layer loaded after the mode began hears it at once
  K.registerKind('late', {
    create: () => ({
      sync() {},
      onMode(m) {
        seen.push('late:' + m);
      },
    }),
    menu: 'L',
  });
  await host.ensure('late');
  assert.deepEqual(seen, ['fern', 'late:fern']);
  host.dispose();
});

test('an owned kind is skipped by kindEntries, needs an existing owner, ensures its owner', async () => {
  clearKinds();
  assert.throws(() => K.registerKind('owned', { menu: 'O', owner: 'nobody' }), /bad kind/);
  const layers = [];
  K.registerKind('own', {
    create: () => {
      const l = {
        objs: null,
        ctx: null,
        sync(o, c) {
          this.objs = o;
          this.ctx = c;
        },
      };
      layers.push(l);
      return l;
    },
    menu: 'Own',
  });
  const e = K.registerKind('owned', { menu: 'Owned', owner: 'own', max: 3, label: 'things' });
  assert.equal(e.owner, 'own');
  assert.equal(e.module, null);
  assert.deepEqual(
    K.kindEntries().map((x) => x.kind),
    ['own'],
  );
  const host = K.createKindsHost({});
  assert.equal(await host.ensure('owned'), true);
  assert.equal(layers.length, 1);
  assert.equal(host.has('own'), true);
  assert.equal(host.has('owned'), false);
  host.sync(
    [
      { id: 'a', kind: 'own' },
      { id: 'b', kind: 'owned' },
      { id: 'c', kind: 'other' },
    ],
    {},
  );
  assert.deepEqual(
    layers[0].objs.map((o) => o.id),
    ['a', 'b'],
  );
  host.dispose();
});

test('an owned object alone brings the owner layer; the owner api lists and adds both kinds', async () => {
  clearKinds();
  const calls = [];
  const api = {
    objects: () => [
      { id: 'a', kind: 'own' },
      { id: 'b', kind: 'owned' },
      { id: 'c', kind: 'zzz' },
    ],
    addObject: (kind, pos, opts) => {
      calls.push(['add', kind, opts.label]);
      return { id: 'n' };
    },
    beginPlace: (kind, opts) => {
      calls.push(['place', kind]);
      return true;
    },
  };
  let kapi = null;
  K.registerKind('own', {
    create: (a) => {
      kapi = a;
      return { sync() {} };
    },
    menu: 'Own',
  });
  K.registerKind('owned', { menu: 'Owned', owner: 'own' });
  const host = K.createKindsHost(api);
  host.sync([{ id: 'b', kind: 'owned' }], {});
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(host.has('own'), true);
  assert.deepEqual(
    kapi.objects().map((o) => o.id),
    ['a', 'b'],
  );
  kapi.addObject([0, 0, 0], { label: 'x' });
  kapi.addObject([0, 0, 0], { kind: 'owned', label: 'y' });
  kapi.addObject([0, 0, 0], { kind: 'zzz', label: 'z' }); // an unknown kind falls back to the owner's own kind
  kapi.beginPlace({});
  kapi.beginPlace({ kind: 'owned' });
  kapi.beginPlace({ kind: 'cube' });
  assert.deepEqual(calls, [
    ['add', 'own', 'x'],
    ['add', 'owned', 'y'],
    ['add', 'own', 'z'],
    ['place', 'own'],
    ['place', 'owned'],
    ['place', 'own'],
  ]);
  host.dispose();
});

test('per-kind groups follow the mode and are removed on dispose', async () => {
  clearKinds();
  const made = new Map();
  const addKind = (kind, extra, mode) =>
    K.registerKind(kind, {
      menu: kind,
      ...(mode ? { mode } : {}),
      ...extra,
      create: (api) => {
        const parent = api.parent;
        const rec = {
          parent,
          sync: 0,
          pick: 0,
          onInput: 0,
          claimGrip: 0,
          stickClaim: 0,
          stick: 0,
          back: 0,
          frame: 0,
          objects: null,
          api,
        };
        made.set(kind, rec);
        return {
          sync(objs) {
            rec.sync++;
            rec.objects = objs;
          },
          pick() {
            rec.pick++;
            return null;
          },
          onInput() {
            rec.onInput++;
            return false;
          },
          claimGrip() {
            rec.claimGrip++;
            return false;
          },
          stickClaim() {
            rec.stickClaim++;
            return null;
          },
          onStick() {
            rec.stick++;
            return false;
          },
          onBack() {
            rec.back++;
            return false;
          },
          frame() {
            rec.frame++;
          },
        };
      },
    });
  class Group {
    constructor() {
      this.name = '';
      this.visible = true;
      this.children = [];
      this.parent = null;
    }
    add(c) {
      c.parent = this;
      this.children.push(c);
    }
    remove(c) {
      const i = this.children.indexOf(c);
      if (i >= 0) this.children.splice(i, 1);
      if (c.parent === this) c.parent = null;
    }
  }
  const parent = new Group();
  addKind('shelf', {}, 'shelf');
  addKind('fern', {}, 'fern');
  addKind('pot', {}, 'garden');
  K.registerKind('trellis', { menu: 'Trellises', owner: 'pot' });
  const host = K.createKindsHost({ THREE: { Group }, parent });
  assert.equal(await host.ensure('shelf'), true);
  assert.equal(await host.ensure('fern'), true);
  assert.equal(await host.ensure('pot'), true);
  assert.equal(await host.ensure('trellis'), true);
  assert.deepEqual(parent.children.map((g) => g.name).sort(), [
    'kind-fern',
    'kind-pot',
    'kind-shelf',
  ]);
  const group = (name) => parent.children.find((g) => g.name === name);
  for (const n of ['kind-fern', 'kind-pot', 'kind-shelf'])
    assert.equal(group(n).visible, true, n + ' visible in none');
  const objs = [
    { id: 'r1', kind: 'shelf' },
    { id: 's1', kind: 'fern' },
    { id: 'b1', kind: 'pot' },
    { id: 'c1', kind: 'trellis' },
  ];
  host.sync(objs, {});
  assert.deepEqual(
    made.get('pot').objects.map((o) => o.id),
    ['b1', 'c1'],
    'the owner layer gets the owned kind objects',
  );
  assert.equal(made.get('shelf').parent, group('kind-shelf'));
  assert.equal(made.get('fern').parent, group('kind-fern'));
  assert.equal(made.get('pot').parent, group('kind-pot'));
  assert.equal(
    made.get('shelf').api.parent,
    group('kind-shelf'),
    'the same group is returned every time',
  );
  const reset = () => {
    for (const r of made.values()) {
      r.pick = 0;
      r.onInput = 0;
      r.claimGrip = 0;
      r.stickClaim = 0;
      r.stick = 0;
      r.back = 0;
      r.frame = 0;
    }
  };
  const counts = () =>
    Object.fromEntries(
      [...made].map(([k, r]) => [
        k,
        {
          pick: r.pick,
          onInput: r.onInput,
          claimGrip: r.claimGrip,
          stickClaim: r.stickClaim,
          stick: r.stick,
          back: r.back,
        },
      ]),
    );
  for (const [mode, shown, hidden] of [
    ['garden', ['pot'], ['shelf', 'fern']],
    ['shelf', ['shelf'], ['pot', 'fern']],
    ['fern', ['fern'], ['pot', 'shelf']],
  ]) {
    reset();
    host.mode(mode);
    assert.equal(group('kind-pot').visible, mode === 'garden');
    assert.equal(group('kind-shelf').visible, mode === 'shelf');
    assert.equal(group('kind-fern').visible, mode === 'fern');
    assert.equal(host.pick([0, 0, 0], [0, 0, -1]), null);
    assert.equal(host.onInput({ t: 'select' }, {}), false);
    assert.equal(host.claimGrip('right'), false);
    assert.equal(host.stickClaim('right'), null);
    assert.equal(host.stick({ t: 'stick' }), false);
    assert.equal(host.back('left'), false);
    const c = counts();
    for (const k of shown)
      assert.deepEqual(
        c[k],
        { pick: 1, onInput: 1, claimGrip: 1, stickClaim: 1, stick: 1, back: 1 },
        k + ' in ' + mode,
      );
    for (const k of hidden)
      assert.deepEqual(
        c[k],
        { pick: 0, onInput: 0, claimGrip: 0, stickClaim: 0, stick: 0, back: 0 },
        k + ' hidden in ' + mode,
      );
    host.frame(0, null);
    for (const r of made.values()) assert.equal(r.frame, 1, 'frame is not gated');
  }
  host.mode('none');
  for (const n of ['kind-fern', 'kind-pot', 'kind-shelf'])
    assert.equal(group(n).visible, true, n + ' restored in none');
  host.dispose();
  assert.deepEqual(parent.children, []);
});

test('without THREE or parent the kind api parent stays the base parent', async () => {
  clearKinds();
  let seen = 'unset';
  K.registerKind('solo', {
    menu: 'Solo',
    create: (api) => {
      seen = api.parent;
      return { sync() {} };
    },
  });
  const baseParent = { add() {} };
  const host = K.createKindsHost({ parent: baseParent });
  host.sync([], {});
  await host.ensure('solo');
  assert.equal(seen, baseParent);
  host.dispose();
});

// ---- the point xr.room_kinds with the sample kind: every member, also from a kind that misbehaves

const tick = () => new Promise((r) => setTimeout(r, 5));

async function planted(over = {}, api = {}) {
  clearKinds();
  points.reset();
  const s = sample();
  K.registerKind('plant', s.item(over));
  K.registerKind('seedling', s.seedling);
  const host = K.createKindsHost(api);
  await host.ensure('plant');
  return { s, host };
}

test('the sample kind: every field of an item is kept, and an item of the point is read once', () => {
  clearKinds();
  points.reset();
  const s = sample();
  points.contribute('xr.room_kinds', s.seedling, 'plantkit');
  points.contribute('xr.room_kinds', s.item(), 'plantkit');
  points.contribute('xr.room_kinds', { kind: 'Bad', menu: 'B', create: s.create }, 'x');
  assert.equal(K.isKnownKind('cube'), true);
  assert.equal(K.isKnownKind('seedling'), true);
  assert.equal(K.isKnownKind('Bad'), false);
  const e = K.kindEntry('plant');
  assert.deepEqual(
    Object.keys(e).sort(),
    [
      'alignSkip',
      'attach',
      'bounds',
      'create',
      'defaultExt',
      'faceUser',
      'guardWrite',
      'label',
      'max',
      'menu',
      'mode',
      'module',
      'needsAligned',
      'plugin',
      'radius',
      'sym',
    ],
    'no member of the point is dropped',
  );
  assert.equal(e.guardWrite(null, null, 'obj-remove'), 'Water it first');
  assert.equal(e.alignSkip({ ext: { leaves: 3 } }), true);
  assert.deepEqual(e.defaultExt({}), { leaves: 3 });
  assert.deepEqual(e.bounds({}).max, [0.1, 0.3, 0.1]);
  assert.deepEqual(K.kindEntries(), [
    { kind: 'plant', button: 'kind-plant', text: 'Plants', mode: 'garden', sym: 'cube' },
  ]);
});

test('the sample kind: load, module and create each give the layer; a load that fails or hangs harms only its kind', async () => {
  clearKinds();
  const s = sample();
  K.registerKind('byload', { menu: 'L', load: async () => s.module() });
  K.registerKind('byurl', { menu: 'U', module: s.url });
  K.registerKind('nothing', { menu: 'N', load: async () => 42 });
  K.registerKind('broken', {
    menu: 'B',
    load: () => {
      throw new Error('no module');
    },
  });
  K.registerKind('hangs', { menu: 'H', load: () => new Promise(() => {}) });
  K.registerKind('plant', s.item());
  const host = K.createKindsHost({});
  host.sync([{ id: 'o-1', kind: 'hangs' }], {});
  for (const [kind, ok] of [
    ['byload', true],
    ['byurl', true],
    ['nothing', false],
    ['broken', false],
    ['plant', true],
  ])
    assert.equal(await host.ensure(kind), ok, kind);
  host.sync([{ id: 'o-0000a1', kind: 'plant' }], { aligned: true });
  assert.deepEqual(s.log.filter((c) => c[0] === 'sync').at(-1)[1], [
    { id: 'o-0000a1', kind: 'plant' },
  ]);
  assert.equal(host.has('hangs'), false);
  host.dispose();
});

test('the sample kind: attach and the layer get the session field of its plugin, x[plugin]', async () => {
  const all = { plantkit: { watering: true }, other: { secret: 1 } };
  const { s, host } = await planted({}, { flags: all });
  assert.deepEqual(s.apis[0].flags, { watering: true });
  assert.equal(K.kindEntry('plant').attach(all), true);
  assert.equal(K.kindEntry('plant').attach({ other: {} }), false);
  assert.equal(K.kindEntry('plant').attach(null), false);
  assert.deepEqual(s.log.filter((c) => c[0] === 'attach').at(-1)[1], {});
  host.dispose();
  const none = await planted({ plugin: undefined }, { flags: all });
  assert.deepEqual(none.s.apis[0].flags, {}, 'a kind that names no plugin gets none');
  none.host.dispose();
});

// what the host answers for each call, when the layer behaves
function drive(host) {
  return {
    pick: host.pick([0, 1, 0], [0, 0, -1]),
    onInput: host.onInput({ t: 'selectstart' }, {}),
    claimGrip: host.claimGrip('right'),
    stickClaim: host.stickClaim('right'),
    stick: host.stick({ t: 'stick' }),
    back: host.back('left'),
    button: host.button('water', 'right', 'press'),
    bindings: host.bindings(),
    labels: host.labels(),
    perf: host.perf(),
    ghost: host.ghost('plant', { id: 'o-0000a1' }),
  };
}

const NO_ANSWER = {
  pick: null,
  onInput: false,
  claimGrip: false,
  stickClaim: null,
  stick: false,
  back: false,
  button: false,
  bindings: null,
  labels: null,
  perf: [],
  ghost: false,
};

test('the sample kind: every method of the layer is called and answers through the host', async () => {
  const { s, host } = await planted();
  host.mode('garden');
  host.sync([{ id: 'o-0000a1', kind: 'plant' }], {});
  host.frame(1000, null);
  host.server({ t: 'rain' });
  assert.equal(await host.event('plant', { kind: 'attach' }), true);
  assert.equal(await host.open('plant'), true);
  assert.equal((await host.hosted('plant')).id, 'plant-page');
  assert.deepEqual(drive(host), {
    pick: { kind: 'plant', id: 'o-0000a1', dist: 1.5, point: [1, 0.5, -1] },
    onInput: true,
    claimGrip: true,
    stickClaim: 'plant+click',
    stick: true,
    back: true,
    button: true,
    bindings: { 'R.A:press': 'water' },
    labels: { water: 'Water' },
    perf: [{ key: 'plant', line: 'plants 1', data: { plants: 1 } }],
    ghost: true,
  });
  assert.deepEqual(host.hooks(), { plant: { plants: 1 } });
  host.dispose();
  const called = new Set(s.log.map((c) => c[0]));
  for (const name of Object.keys(s.layer)) assert.ok(called.has(name), name);
});

for (const fault of ['throw', 'nonsense', 'slow'])
  test(`a layer whose methods ${fault === 'slow' ? 'answer too late' : fault === 'throw' ? 'throw' : 'answer nonsense'}: no answer, and the other kinds go on`, async () => {
    const { s, host } = await planted();
    K.registerKind('other', {
      menu: 'Other',
      create: () => ({ sync() {}, onInput: () => true, claimGrip: () => true }),
    });
    await host.ensure('other');
    s.fault = fault;
    host.sync([{ id: 'o-0000a1', kind: 'plant' }], {});
    host.mode('none');
    host.frame(1000, null);
    host.server({ t: 'rain' });
    const got = drive(host);
    // nonsense that is truthy still counts as "used" for the yes / no methods, as it always did
    const yes = fault === 'nonsense';
    assert.deepEqual(
      { ...got, onInput: true, claimGrip: true },
      {
        ...NO_ANSWER,
        onInput: true,
        claimGrip: true,
        stick: yes,
        back: yes,
        button: yes,
        ghost: yes,
      },
    );
    assert.equal(got.onInput, true, 'the next kind still takes the input');
    await host.event('plant', {});
    await host.open('plant');
    await host.hosted('plant').catch(() => null);
    host.hooks();
    host.dispose();
    await tick(); // an unhandled rejection would fail the test here
  });
