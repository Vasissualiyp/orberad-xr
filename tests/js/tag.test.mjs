// the hover tag (ui/tag.js): orb badge, name, state pill in the state's colour, title; worst cases audit clean at every zoom.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../../src/orberad_xr/static/ui/tag.js';
import { tagSpec, TAG } from '../../src/orberad_xr/static/ui/tag.js';
import { FIT_CASES } from '../../src/orberad_xr/static/scene/scene.js';
import * as T from '../../src/orberad_xr/static/ui/theme.js';
import { withZoom, zW, zH } from '../../src/orberad_xr/static/ui/zoom.js';
import { layout } from '../../src/orberad_xr/static/ui/ui.js';
import { stateTone } from '../../src/orberad_xr/static/ui/text.js';
import { measure, checkCase } from './fitkit.mjs';

const lay = (a, zoom = 1) =>
  withZoom(zoom, () => {
    const W = zW(),
      H = zH(Math.round((T.LW * G.TAG.h) / G.TAG.w));
    const spec = G.tagSpec(a, measure, { W, H });
    return { spec, ops: layout(spec, { W, H, kind: 'tag', measure }), W, H };
  });

test('scene.js still exports the tag spec and its cases (one call site, the code lives in ui/tag.js)', () => {
  assert.equal(tagSpec, G.tagSpec);
  assert.equal(TAG, G.TAG);
  assert.ok(Array.isArray(FIT_CASES) && FIT_CASES.length === G.FIT_CASES.length);
});

test('tag: harness orb in the host colour with the state ring, the name, a state pill in the state colour, then the title', () => {
  const a = {
    name: 'bear',
    state: 'needs_permission',
    title: 'Fix the build',
    kind: 'opencode',
    hostColour: '#7aa2f7',
  };
  const { spec, ops } = lay(a);
  assert.equal(spec.variant, 'toast');
  assert.equal(spec.orbs.length, 1);
  assert.deepEqual(spec.orbs[0].badge, {
    colour: '#7aa2f7',
    kind: 'opencode',
    state: 'needs_permission',
  });
  assert.ok(ops.some((o) => o.t === 'orb' && o.badge.kind === 'opencode'));
  const word = spec.rows.find((r) => r.text === 'needs you');
  assert.ok(word, 'the state word is in the pill');
  assert.equal(word.colour, stateTone('needs_permission'));
  assert.ok(
    spec.rects.some((r) => r.id === 'tag-pill') && spec.rects.some((r) => r.id === 'tag-dot'),
  );
  assert.deepEqual(
    spec.rows.map((r) => r.text),
    ['bear', 'needs you', 'Fix the build'],
  );
});

test('tag: no title or no state still gives a clean tag; a tag without a host colour is grey', () => {
  const a = lay({ name: 'bear' });
  assert.equal(a.spec.rects.length, 0);
  assert.equal(a.spec.orbs[0].badge.colour, '#8b93a3');
  assert.deepEqual(
    a.spec.rows.map((r) => r.text),
    ['bear'],
  );
});

test('tag: the worst cases audit clean (the fit cases, and the 64-char name at zoom 0.5 .. 1)', () => {
  for (const c of G.FIT_CASES)
    for (const zoom of [0.5, 0.75, 1])
      assert.deepEqual(checkCase(c, { zoom }), [], c.id + ' @' + zoom);
});

test('tag: the state word is never cut; the title gives way', () => {
  const { ops } = lay({
    name: 'W'.repeat(64),
    state: 'needs_permission',
    title: 'x'.repeat(80),
    kind: 'claude',
  });
  const rows = ops.filter((o) => o.t === 'text');
  const st = rows.find((o) => o.text === 'needs you');
  assert.ok(st && !st.cut && st.shown === 'needs you');
});
