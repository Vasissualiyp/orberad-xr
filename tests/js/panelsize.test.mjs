// every panel takes the two-grip resize. Pure rules + a registry test that fails when a panel is added without one.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Z from '../../src/orberad_xr/static/ui/panelsize.js';
import * as S from '../../src/orberad_xr/static/grab/scale.js';
import { groups, groupSource } from './groups.mjs';

// the panel sizes' own module is left out of the scan
const sources = [...groups()].map(([name, files]) => [
  name,
  groupSource(files.filter((f) => f !== 'ui/panelsize.js')),
]);

test('registry: every registered panel kind and every created panel id has a resize rule or a stated reason', () => {
  const kinds = new Set(),
    ids = new Set();
  for (const [, src] of sources) {
    for (const m of src.matchAll(/registerPanel\s*[(,]\s*[\w.]+\s*,\s*['"]([a-z][a-z-]*)['"]/g))
      kinds.add(m[1]);
    for (const m of src.matchAll(/extraPanels\.set\([^)]*?kind:\s*['"]([a-z][a-z-]*)['"]/g))
      kinds.add(m[1]);
    for (const m of src.matchAll(/createPanel\(\{\s*id:\s*['"]([^'"]+)['"]/g)) ids.add(m[1]);
    for (const m of src.matchAll(/const id = ['"](xr-[a-z-]+)['"]/g)) ids.add(m[1]);
  }
  assert.ok(kinds.size >= 8, 'found the kinds: ' + [...kinds]);
  for (const k of kinds)
    assert.ok(
      Z.KINDS[k] || Z.FIXED[k],
      'panel kind "' +
        k +
        '" has no resize rule: add it to panelsize.KINDS (or FIXED with a reason)',
    );
  for (const id of ids)
    assert.ok(
      Z.NOT_PANELS[id] != null ||
        Z.FIXED_IDS[id] ||
        /^xr-(menu|debug|tuning|movesets|room|noroom|room-prompt|exit)$/.test(id),
      'panel id "' + id + '" is not known to the size registry',
    );
  for (const [k, v] of Object.entries(Z.KINDS))
    assert.ok(v.min > 0 && v.max > v.min && v.max <= 3, k);
  for (const [k, why] of Object.entries(Z.FIXED)) assert.ok(why.length > 10 && !Z.KINDS[k], k);
});

test('the controller takes every registered page through the registry (no hard-coded chat/menu pair left in resizable())', () => {
  const src = groupSource(groups().get('ctl'));
  assert.ok(/\bresizeSpec\(/.test(src));
  assert.ok(
    /registerPanel: \(obj, kind\) => \{\s*if \(obj && obj\.panel\) \{\s*ctl\.extraPanels\.set\(obj\.panel\.id, \{ kind, obj \}\);\s*restoreSize\(/.test(
      src,
    ),
  );
});

test('resizeSpec: limits and aspect per kind; fixed kinds / ids / bad places refuse', () => {
  const panel = { w: 0.8, h: 0.82, scale: 1.5 },
    place = { pos: [0, 1.5, -1], rot: [0, 0, 0, 1] };
  const s = Z.resizeSpec('room', 'xr-room', panel, place);
  assert.equal(s.kind, 'room');
  assert.ok(Math.abs(s.width - 1.2) < 1e-9);
  assert.deepEqual(s.opts, { minW: 0.3, maxW: 2.0, aspect: 0.82 / 0.8 });
  assert.equal(Z.resizeSpec('exit', 'xr-exit', panel, place), null);
  assert.equal(Z.resizeSpec('room', 'xr-room-hint', panel, place), null);
  assert.equal(Z.resizeSpec('nope', 'x', panel, place), null);
  assert.equal(Z.resizeSpec('debug', 'xr-debug', panel, { pos: null }), null);
  assert.equal(Z.limits('debug').maxW, 2.4);
});

test('every resizable kind: a two-ray stretch scales the page, clamps at its limits and keeps the grab points under the rays', () => {
  for (const kind of Object.keys(Z.KINDS)) {
    const panel = { w: 0.8, h: 0.82, scale: 1 },
      place = { pos: [0, 1.5, -1.2], rot: [0, 0, 0, 1] };
    const spec = Z.resizeSpec(kind, 'p', panel, place);
    const L = Z.limits(kind);
    // hands at the panel's bottom corners, rays straight at them
    const o = [
      [-0.2, 1.1, 0],
      [0.2, 1.1, 0],
    ];
    const hit = [
      [-0.2, 1.5, -1.2],
      [0.2, 1.5, -1.2],
    ];
    const ray = (origin, p) => {
      const d = p.map((x, i) => x - origin[i]),
        l = Math.hypot(...d);
      return { origin, dir: d.map((x) => x / l) };
    };
    const st = S.rayBegin(spec.width, place, ray(o[0], hit[0]), ray(o[1], hit[1]), spec.opts);
    assert.ok(st, kind);
    const same = S.rayResize(st, ray(o[0], hit[0]), ray(o[1], hit[1]));
    assert.ok(Math.abs(same.width - 0.8) < 1e-3, 'nothing moves at the grab: ' + kind);
    const wide = S.rayResize(
      st,
      ray([-0.6, 1.1, 0], [-0.6, 1.5, -1.2]),
      ray([0.6, 1.1, 0], [0.6, 1.5, -1.2]),
    );
    assert.ok(
      Math.abs(wide.width - Math.min(L.maxW, 2.4)) < 1e-6 || Math.abs(wide.width - 2.4) < 1e-3,
      kind + ' ' + wide.width,
    );
    assert.ok(wide.width <= L.maxW + 1e-9);
    assert.ok(Math.abs(wide.height / wide.width - 0.82 / 0.8) < 1e-3, 'aspect kept: ' + kind);
    const tiny = S.rayResize(
      st,
      ray([-0.01, 1.1, 0], [-0.01, 1.5, -1.2]),
      ray([0.01, 1.1, 0], [0.01, 1.5, -1.2]),
    );
    assert.equal(tiny.width, L.minW);
    assert.equal(tiny.limit, 'min');
  }
});

test('raster: a bigger page is re-rastered in steps up to the cap; never below the base; the lite slider lowers the base', () => {
  assert.equal(Z.rasterPx(2048, 0.8, 0.8), 2048);
  assert.equal(Z.rasterPx(2048, 0.8, 0.4), 2048);
  assert.equal(Z.rasterPx(2048, 0.8, 1.2), 3072);
  assert.equal(Z.rasterPx(2048, 0.8, 2.4), Z.RASTER_CAP);
  assert.equal(Z.rasterPx(1536, 0.8, 1.2), 2304);
  assert.ok(Z.rasterPx(2048, 1.0, 1.1) % 256 === 0);
});

test('remembered sizes: unknown ids, bad values and arrays are dropped, the rest clamped for their kind', () => {
  const kindOf = (id) =>
    ({ 'xr-room': 'room', 'xr-debug': 'debug', 'xr-exit': 'exit' })[id] || null;
  assert.deepEqual(
    Z.cleanSizes({ 'xr-room': 9, 'xr-debug': 0.1, 'xr-exit': 1, ghost: 1, 'xr-x': 'q' }, kindOf),
    { 'xr-room': 2.0, 'xr-debug': 0.4 },
  );
  assert.deepEqual(Z.cleanSizes([1], kindOf), {});
  assert.deepEqual(Z.cleanSizes(null, kindOf), {});
});

// ---- the DPI-aware raster size ----------------------------------------------------------------------------
test('rasterFor: the reference values (texels per degree at the default distance, stepped to 256, clamped to [512, cap])', () => {
  Z.setPpd(40);
  assert.equal(Z.RASTER_PPD, 40);
  const ref = [
    ['chat', 0.9, 2304],
    ['menu', 0.8, 2048],
    ['debug', 1.0, 2048],
    ['room-prompt', 0.3, 768],
    ['exit', 0.14, 768],
    ['chat', 0.9, 2304],
  ];
  for (const [kind, w, px] of ref) assert.equal(Z.rasterFor(kind, w), px, kind);
  // not the rounder 1792 for a toast of 0.8 m at 1.2 m: the angle rule gives 0.667 rad x 40 = 1528 -> 1536 (still above today's 1024)
  assert.equal(Z.rasterFor('toast', 0.8), 1536);
  for (const px of [Z.rasterFor('chat', 0.9), Z.rasterFor('toast', 0.8), Z.rasterFor('hint', 0.6)])
    assert.equal(px % 256, 0);
});

test('rasterFor: ppd, cap, distance override, a resized width, junk', () => {
  Z.setPpd(40);
  assert.equal(Z.rasterFor('menu', 0.8, { ppd: 24 }), 1280);
  assert.equal(Z.rasterFor('menu', 0.8, { ppd: 64 }), 3072, 'capped at RASTER_CAP');
  assert.equal(Z.rasterFor('menu', 0.8, { ppd: 64, cap: 2048 }), 2048);
  assert.equal(Z.rasterFor('menu', 0.8, { dist: 0.5 }), 3072);
  assert.ok(Z.rasterFor('menu', 1.6) > Z.rasterFor('menu', 0.8), 'a wider panel needs more texels');
  assert.equal(Z.rasterFor('menu', 0.01, { ppd: 24 }), 512, 'never below 512');
  assert.equal(
    Z.rasterFor('nope', 0),
    Z.rasterFor('nope', 0.8),
    'an unknown kind and a missing width use the default geometry',
  );
});

test('setPpd: clamped to 24-64, junk resets to 40, changes the default of rasterFor; getPpd reads it', () => {
  assert.equal(Z.setPpd(10), 24);
  assert.equal(Z.setPpd(100), 64);
  assert.equal(Z.setPpd('x'), 40);
  assert.equal(Z.setPpd(32), 32);
  assert.equal(Z.getPpd(), 32);
  assert.equal(Z.rasterFor('chat', 0.9), Z.rasterFor('chat', 0.9, { ppd: 32 }));
  Z.setPpd(40);
});

test('rasterPx stays the resize path: base = rasterFor(kind, baseW)', () => {
  Z.setPpd(40);
  const base = Z.rasterFor('menu', 0.8);
  assert.equal(Z.rasterPx(base, 0.8, 0.8), base);
  assert.ok(Z.rasterPx(base, 0.8, 1.6) > base);
  assert.ok(Z.rasterPx(base, 0.8, 1.6) <= Z.RASTER_CAP);
});
