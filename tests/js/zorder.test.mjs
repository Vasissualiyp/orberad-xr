import test from 'node:test';
import assert from 'node:assert/strict';
import * as zo from '../../src/orberad_xr/static/scene/zorder.js';

test('the fleet glass sits after every depth-writing panel and layer part (renderOrder 5-6) and before the always-on-top items', () => {
  for (const k of Object.values(zo.FLEET)) assert.ok(k > 6 && k < 100);
  assert.ok(zo.FLEET.shell < zo.FLEET.glyph && zo.FLEET.glyph < zo.FLEET.label);
});

test('classify: writers and fleet items are left alone, translucent overlays are ray-tested, depthTest-off items go on top', () => {
  assert.equal(zo.classify({ transparent: true, renderOrder: 5, depthWrite: true }), null); // chat panel
  assert.equal(zo.classify({ transparent: true, renderOrder: 6, depthWrite: true }), null); // layer parts
  assert.equal(
    zo.classify({ transparent: true, renderOrder: 8, depthWrite: false, depthTest: true }),
    'near',
  ); // room marker
  assert.equal(
    zo.classify({ transparent: true, renderOrder: 5.5, depthWrite: false, depthTest: true }),
    'near',
  ); // dock tile
  assert.equal(
    zo.classify({ transparent: true, renderOrder: 20, depthWrite: false, depthTest: false }),
    'top',
  ); // layer highlight
  assert.equal(
    zo.classify({ transparent: true, renderOrder: 22, depthWrite: false, depthTest: true }),
    'near',
  ); // layer arc
  assert.equal(zo.classify({ transparent: true, renderOrder: -100, depthWrite: false }), null); // sky
  assert.equal(zo.classify({ transparent: true, renderOrder: 999, depthTest: false }), null); // rays
  assert.equal(zo.classify({ transparent: false, renderOrder: 8 }), null);
});

test('glassInFront: only a sphere whose front surface is nearer than the point counts', () => {
  const eye = [0, 1.6, 0];
  const shell = { c: [0, 1.6, -2], r: 0.5 };
  assert.equal(zo.glassInFront(eye, [0, 1.6, -4], [shell]), true); // a panel behind the sphere
  assert.equal(zo.glassInFront(eye, [0, 1.6, -1], [shell]), false); // panel in front of it
  assert.equal(zo.glassInFront(eye, [1.5, 1.6, -4], [shell]), false); // beside it
  assert.equal(zo.glassInFront(eye, [0, 1.6, -2], [shell]), true); // inside: the front surface is nearer
  assert.equal(zo.glassInFront([0, 1.6, -2], [0, 1.6, -4], [shell]), true); // eye inside the glass: its far wall is in front of what lies beyond
  assert.equal(zo.glassInFront(eye, [0, 1.6, -4], []), false);
});

test('orderFor keeps the relative order of overlays on either side of the glass', () => {
  assert.ok(zo.orderFor('near', 8, true) < zo.FLEET.shell);
  assert.ok(zo.orderFor('near', 6, false) > zo.FLEET.label);
  assert.ok(zo.orderFor('near', 22, true) < zo.FLEET.shell);
  assert.ok(zo.orderFor('near', 6, false) < zo.orderFor('near', 9, false));
  assert.ok(
    zo.orderFor('top', 20, false) > zo.FLEET.label && zo.orderFor('top', 20, true) > zo.FLEET.label,
  );
});
