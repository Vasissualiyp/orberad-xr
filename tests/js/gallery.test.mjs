// The widget gallery: every page fits (also at zoom 0.5), every atom fits at zoom 0.5 .. 3, ids are unique, every control is a ray target of its own,
// the gallery's press / slide state machine, and the ux audit (twoPrimary, tinyIcon, contrast) is clean.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIT_CASES,
  LONG_CASES,
  galleryState,
  galleryPress,
  gallerySlide,
  sliderInfo,
} from '../../src/orberad_xr/static/debug/gallery.js';
import { galleryPages, fitPage, PAGES } from '../../src/orberad_xr/static/debug/gallerypages.js';
import { fit } from '../../src/orberad_xr/static/ui/audit.js';
import { withZoom } from '../../src/orberad_xr/static/ui/zoom.js';
import { hitWithSlop, sliderGeom } from '../../src/orberad_xr/static/ui/widgets.js';
import * as T from '../../src/orberad_xr/static/ui/theme.js';
import { measure, checkCase } from './fitkit.mjs';

test('FIT_CASES: every atom is clean at its zooms (0.5, 1, 2, 3; a few stop at 2), the long-name cases at 0.5 and 1', () => {
  const ids = new Set();
  for (const c of FIT_CASES) {
    assert.ok(!ids.has(c.id));
    ids.add(c.id);
    assert.equal(c.kind, 'gallery');
    for (const z of [0.5, 1, 2, 3])
      if (z <= c.maxZoom) assert.deepEqual(checkCase(c, { zoom: z }), [], `${c.id} @ ${z}`);
  }
  for (const c of LONG_CASES)
    for (const z of [0.5, 1]) assert.deepEqual(checkCase(c, { zoom: z }), [], `${c.id} @ ${z}`);
  assert.ok(FIT_CASES.length >= 20);
  for (const w of [
    'switch',
    'slider',
    'segmented',
    'stepper',
    'icon',
    'tile',
    'tabs',
    'navrow',
    'chips',
    'pills',
    'steps',
    'progress',
    'field',
    'empty',
    'more',
    'rows',
    'card',
  ]) {
    assert.ok(
      FIT_CASES.some((c) => c.id.startsWith('gallery-' + w)),
      'an atom for ' + w,
    );
  }
});

test('pages: fit at zoom 1 and 0.5 with the ux audit (two primaries, tiny icons, contrast), short and long labels', () => {
  for (const long of [false, true]) {
    for (const pg of galleryPages(galleryState(), { measure, long })) {
      assert.equal(pg.overflow, false, pg.id);
      assert.deepEqual(
        fit(pg.spec, { H: pg.H, kind: 'gallery', measure, ux: true }),
        [],
        `${pg.id} long=${long}`,
      );
      const half = withZoom(0.5, () =>
        fitPage(PAGES.find((p) => p[0] === pg.name)[1](galleryState(), { long }), measure),
      );
      assert.deepEqual(
        withZoom(0.5, () => fit(half.spec, { H: half.H, kind: 'gallery', measure, ux: true })),
        [],
        `${pg.id} @0.5`,
      );
    }
  }
});

test('pages: unique ids, every non-static control is a 4 cm target and its centre hits itself (slop never steals it)', () => {
  const seen = new Set();
  for (const pg of galleryPages(galleryState(), { measure })) {
    for (const b of pg.spec.buttons) {
      assert.ok(!seen.has(b.id), 'duplicate id ' + b.id);
      seen.add(b.id);
      if (b.static || (b.disabled && b.widget === 'pill')) continue;
      assert.ok(b.h >= T.ctrlMin('gallery') - 0.5, `${b.id} height ${b.h}`);
      const id = hitWithSlop(pg.spec.buttons, b.x + b.w / 2, b.y + b.h / 2, null, {
        enter: 15,
        stay: 18,
      });
      const hit = pg.spec.buttons.find((x) => x.id === id);
      assert.ok(
        hit && (hit.id === b.id || (hit.container ? false : b.container)),
        `${b.id} -> ${id}`,
      );
    }
  }
  assert.ok(seen.size > 60, 'the gallery has many controls: ' + seen.size);
});

test('pages: the icon-only buttons all have a tip', () => {
  for (const pg of galleryPages(galleryState(), { measure })) {
    for (const b of pg.spec.buttons)
      if (b.widget === 'icon') assert.ok(b.tip, `${pg.id}/${b.id} has no tip`);
  }
});

test('galleryPress: switches toggle, segments select, chips toggle, the stepper steps within 0..10, tiles and rows select', () => {
  const st = galleryState();
  galleryPress(st, 'gx-sw-motion');
  assert.equal(st.sw.motion, false);
  galleryPress(st, 'gx-seg-alyx');
  assert.equal(st.seg, 'alyx');
  galleryPress(st, 'gx-segi-up');
  assert.equal(st.segi, 'up');
  galleryPress(st, 'gx-tab-done');
  assert.equal(st.tab, 'done');
  galleryPress(st, 'gx-chip-b');
  assert.equal(st.chips.b, true);
  for (let i = 0; i < 20; i++) galleryPress(st, 'gx-step-inc');
  assert.equal(st.step, 10);
  for (let i = 0; i < 20; i++) galleryPress(st, 'gx-step-dec');
  assert.equal(st.step, 0);
  galleryPress(st, 'gx-tile-t3');
  assert.equal(st.tile, 't3');
  galleryPress(st, 'gx-row-r3');
  assert.equal(st.row, 'r3');
  assert.equal(galleryPress(st, 'unknown').redraw, false);
  const pages = galleryPages(st, { measure });
  const sel = (id) => pages.flatMap((p) => p.spec.buttons).find((b) => b.id === id);
  assert.equal(sel('gx-seg-alyx').on, true);
  assert.equal(sel('gx-seg-ray').on, false);
  assert.equal(sel('gx-tile-t3').on, true);
});

test('galleryPress: a disabled control is refused (counted), not pressed', () => {
  const st = galleryState();
  const live = [{ id: 'gx-sw-lock', disabled: true }];
  const r = galleryPress(st, 'gx-sw-lock', 0, live);
  assert.equal(r.refused, true);
  assert.equal(st.refused, 1);
  assert.equal(st.sw.lock, true);
});

test('the two-press ring: the first press arms for 3 s, a second inside the window confirms, a late one arms again', () => {
  const st = galleryState();
  let r = galleryPress(st, 'gx-del', 1000);
  assert.deepEqual(r.arm, { id: 'gx-del', until: 4000 });
  assert.equal(st.deleted, 0);
  r = galleryPress(st, 'gx-del', 3000);
  assert.equal(st.deleted, 1);
  assert.equal(r.arm.until, 0);
  assert.equal(st.armed, null);
  galleryPress(st, 'gx-del', 5000);
  r = galleryPress(st, 'gx-del', 9000); // armed at 5000 until 8000: too late
  assert.equal(st.deleted, 1);
  assert.equal(r.arm.until, 12000);
  const armed = { ...galleryState(), armed: { id: 'gx-del', until: Date.now() + 5000 } };
  const btn = galleryPages(armed, { measure })
    .flatMap((p) => p.spec.buttons)
    .find((b) => b.id === 'gx-del');
  assert.deepEqual([btn.style, btn.label, btn.armed], ['danger', 'Delete?', true]);
});

test('the glass bar: steps quantise, `end` is the ONE call, abort changes nothing, the detent info has steps and a value function', () => {
  const st = galleryState(),
    box = { x: 0, y: 0, w: 1000, h: 100 },
    g = sliderGeom(box, true);
  const x = (f) => g.x0 + (g.x1 - g.x0) * f;
  assert.equal(gallerySlide(st, 'gx-glass', box, x(0.33), 'start'), true);
  assert.equal(st.glass, 0.3);
  gallerySlide(st, 'gx-glass', box, x(0.58), 'move');
  assert.equal(st.glass, 0.6);
  assert.equal(st.calls.length, 0, 'no call while dragging');
  gallerySlide(st, 'gx-glass', box, x(0.81), 'end');
  assert.deepEqual(st.calls, [{ id: 'gx-glass', value: 0.8 }]);
  assert.equal(gallerySlide(st, 'gx-glass', box, x(0.1), 'abort'), false);
  assert.equal(st.glass, 0.8);
  assert.equal(gallerySlide(st, 'gx-nope', box, x(0.1), 'end'), false);
  const info = sliderInfo('gx-glass', box);
  assert.equal(info.steps, 10);
  assert.equal(info.valueAt(x(0.5)), 0.5);
  assert.equal(sliderInfo('gx-hue', box), true);
  assert.equal(sliderInfo('x', box), null);
  gallerySlide(st, 'gx-hue', box, x(0.37), 'end');
  assert.ok(Math.abs(st.hue - 0.37) < 1e-9, 'a continuous bar is not quantised');
});

test('the busy button: Send shows its verb while busy; the state follows the clock', () => {
  const st = galleryState();
  const r = galleryPress(st, 'gx-send', Date.now());
  assert.equal(r.busy, 'gx-send');
  const btn = galleryPages(st, { measure })
    .flatMap((p) => p.spec.buttons)
    .find((b) => b.id === 'gx-send');
  assert.deepEqual([btn.label, btn.busy], ['Sending…', true]);
  const idle = galleryPages(galleryState(), { measure })
    .flatMap((p) => p.spec.buttons)
    .find((b) => b.id === 'gx-send');
  assert.deepEqual([idle.label, !!idle.busy], ['Send', false]);
});

test('the gallery shows each state of a control: selected, disabled, busy, armed, tones, long labels', () => {
  const all = galleryPages(galleryState(), { measure }).flatMap((p) => p.spec.buttons);
  assert.ok(
    all.some((b) => b.on),
    'selected',
  );
  assert.ok(
    all.some((b) => b.disabled && b.widget !== 'pill' && !b.static),
    'disabled',
  );
  for (const t of ['ok', 'warn', 'err', 'info', 'idle'])
    assert.ok(
      all.some((b) => b.widget === 'pill' && b.tone === t),
      'pill ' + t,
    );
  for (const w of [
    'switch',
    'slider',
    'seg',
    'value',
    'icon',
    'tile',
    'tabs',
    'navrow',
    'row',
    'card',
    'chip',
    'pill',
    'steps',
    'progress',
    'field',
  ])
    assert.ok(
      all.some((b) => b.widget === w),
      'widget ' + w,
    );
});
