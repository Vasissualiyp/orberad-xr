// the design tokens. Pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../src/orberad_xr/static/ui/theme.js';

const cmAt1m = (kind, u) => (((u / 1024) * T.geom(kind).w) / T.geom(kind).dist) * 100;

test('units / font: the worked examples', () => {
  assert.equal(T.font('menu', 'body').size, 30);
  assert.equal(T.font('menu', 'label').size, 29);
  assert.equal(T.font('menu', 'label').min, 22);
  assert.equal(T.font('debug', 'mono').size, 27);
  assert.equal(T.font('debug', 'mono').min, 23);
  assert.equal(T.font('debug', 'mono').family, 'mono');
  assert.equal(T.font('room', 'label').size, 32);
  assert.equal(T.font('room', 'label').min, 24);
  assert.equal(T.font('chat', 'body').size, 28);
  assert.equal(T.font('room-prompt', 'body').size, 51);
  assert.equal(T.font('menu', 'body').line, Math.round(30 * T.LINE));
  assert.ok(T.units('menu', 0.0001) >= 1);
  assert.equal(
    T.units('nope', 2.5),
    Math.round(((0.025 * 1.0) / 0.8) * 1024),
    'a kind missing from GEOM uses {0.8, 1.0}',
  );
});

test('every kind: every role is >= its min, and the type sits at or above MIN_CM seen from 1 m', () => {
  for (const kind of Object.keys(T.GEOM)) {
    for (const role of Object.keys(T.TYPE)) {
      const f = T.font(kind, role);
      assert.ok(f.size >= f.min, kind + ' ' + role);
      assert.ok(
        cmAt1m(kind, f.size) >= T.TYPE[role].cm - 0.1,
        `${kind} ${role}: ${cmAt1m(kind, f.size)} cm`,
      );
      assert.ok(cmAt1m(kind, f.min) >= T.MIN_CM - 0.1, `${kind} min`);
    }
  }
});

test('ctrlMin / ctrlH: the 4 cm pointing target on every kind with controls', () => {
  assert.equal(T.ctrlMin('menu'), 56);
  assert.equal(T.ctrlMin('room'), 56);
  assert.equal(T.ctrlMin('debug'), 56);
  assert.equal(T.ctrlMin('room-prompt'), 88);
  assert.equal(T.ctrlMin('hint'), 72);
  for (const kind of Object.keys(T.GEOM)) {
    if (T.NO_TARGET.includes(kind)) continue;
    for (const which of ['compact', 'std', 'big']) {
      const h = T.ctrlH(kind, which);
      assert.ok(cmAt1m(kind, h) >= T.TARGET_CM - 1e-9, `${kind} ${which}: ${cmAt1m(kind, h)} cm`);
      assert.ok(h >= 2 * T.font(kind, 'label').size, kind + ' ' + which + ' holds two label lines');
      assert.equal(h % 8, 0, kind + ' on the 8 grid');
      assert.ok(h >= T.CTRL[which]);
    }
  }
});

// WCAG relative luminance contrast (composited over black for the rgba tokens is not needed: the text tokens are opaque)
const lum = (hex) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    .map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    })
    .reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test('colour tokens: text contrast on the surface', () => {
  assert.ok(contrast(T.C.text, T.C.surface) >= 12, 'text ' + contrast(T.C.text, T.C.surface));
  assert.ok(contrast(T.C.textDim, T.C.surface) >= 5.5, 'dim ' + contrast(T.C.textDim, T.C.surface));
  for (const k of ['danger', 'warn', 'ok', 'info'])
    assert.ok(contrast(T.C[k], T.C.surface) >= 4.5, k);
  assert.ok(contrast(T.C.textOnAccent, T.C.accent) >= 7, 'ink on accent');
  assert.equal(typeof T.STATE('working'), 'string');
});

test('KIND_ACCENT covers every kind with a header; accentOf falls back', () => {
  for (const k of ['chat', 'confirm', 'menu', 'room', 'debug', 'tuning', 'movesets', 'shots'])
    assert.ok(T.KIND_ACCENT[k], k);
  assert.equal(T.accentOf('zzz'), T.C.accent);
});

test('ICONS: the old set kept, the new set added, every value a valid path string', () => {
  const old = 'send mic up down close clear continue exit recenter bring debug motion'.split(' ');
  const neu = 'back next check plus minus room point record shot tune hand pin copy warn'.split(
    ' ',
  );
  for (const n of [...old, ...neu]) {
    assert.ok(T.ICONS[n], n);
    assert.match(T.ICONS[n], /^[MLHVCSQTAZmlhvcsqtaz0-9 .,-]+$/, n);
    assert.match(T.ICONS[n], /^M/, n);
  }
  for (const n of T.FILLED) assert.ok(T.ICONS[n], n);
});

test('spacing grid tokens and the motion table', () => {
  for (const v of Object.values(T.SP)) assert.equal(v % 8, 0);
  assert.equal(T.PAD, 32);
  assert.equal(T.HEADER_H, 112);
  assert.equal(T.GAP, 16);
  assert.deepEqual(T.CTRL, { compact: 64, std: 72, big: 88 });
  assert.equal(T.MOTION.confirm, 600);
});

test('debugUi: default off, set / subscribe / unsubscribe, a bad subscriber does not stop the others', () => {
  assert.equal(T.debugUi.isOn(), false);
  const seen = [];
  const un = T.debugUi.subscribe((v) => seen.push(v));
  T.debugUi.subscribe(() => {
    throw new Error('boom');
  });
  T.debugUi.set(true);
  T.debugUi.set(true); // no change, no event
  assert.equal(T.debugUi.isOn(), true);
  un();
  T.debugUi.set(false);
  assert.deepEqual(seen, [true]);
  assert.equal(T.debugUi.isOn(), false);
});

// ===== icons, tones, motion, the selected look =============================================================================
test('ux icons: every icon of the list exists, is a well-formed path of the 24 box; the controller glyphs have their highlighted part', () => {
  const want = [
    'help',
    'more',
    'chevron',
    'select',
    'trash',
    'undo',
    'redo',
    'target',
    'search',
    'keyboard',
    'play',
    'stop',
    'flag',
    'eye',
    'eyeoff',
    'lock',
    'unlock',
    'layers',
    'cube',
    'axes',
    'ruler',
    'grid',
    'pillar',
    'pinobj',
    'wrist',
    'glass',
    'ray',
    'gravity',
    'alyx',
    'people',
    'refresh',
    'sun',
    'palette',
    'server',
    'star',
    'shield',
    'tool',
    'bash',
    'plus',
    'drag',
    'btn-trigger',
    'btn-grip',
    'btn-stick',
    'btn-stickclick',
    'btn-ax',
    'btn-by',
  ];
  for (const n of want) assert.ok(T.ICONS[n], n);
  for (const [n, d] of Object.entries(T.ICONS)) {
    assert.match(d, /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s-]+$/, n);
    const nums = d.match(/-?\d*\.?\d+/g).map(Number);
    assert.ok(
      nums.every((v) => Math.abs(v) <= 26),
      n + ' stays near the 24 box',
    );
  }
  for (const [n, d] of Object.entries(T.ACCENT_PART)) {
    assert.ok(T.ICONS[n], n);
    assert.ok(/^M/.test(d));
  }
  for (const n of ['btn-trigger', 'btn-grip', 'btn-stick', 'btn-stickclick', 'btn-ax', 'btn-by'])
    assert.ok(T.ACCENT_PART[n], n + ' has a highlight');
  assert.ok(
    T.FILLED.includes('play') && T.FILLED.includes('stop') && T.FILLED.includes('continue'),
  );
});

test('ux tones: every tone is a colour with a glyph icon (colour is never alone); unknown tones fall back to idle', () => {
  assert.deepEqual(Object.keys(T.TONE).sort(), ['accent', 'err', 'idle', 'info', 'ok', 'warn']);
  for (const [k, v] of Object.entries(T.TONE)) {
    assert.match(v.fg, /^#[0-9a-f]{6}$/i, k);
    assert.ok(T.ICONS[v.glyph], k + ' glyph ' + v.glyph);
  }
  assert.equal(T.toneOf('nope'), T.TONE.idle);
  assert.equal(T.TONE.ok.fg, '#3ecf8e');
  assert.equal(T.TONE.err.fg, '#ff5c6c');
  assert.notEqual(
    new Set(['ok', 'warn', 'err', 'info', 'idle'].map((k) => T.TONE[k].glyph)).size,
    1,
    'the glyphs differ',
  );
});

test('ux contrast: WCAG ratios, black on white 21, symmetric', () => {
  assert.ok(Math.abs(T.contrast('#000000', '#ffffff') - 21) < 0.01);
  assert.equal(T.contrast('#336699', '#336699'), 1);
  assert.equal(T.contrast('#123456', '#fedcba'), T.contrast('#fedcba', '#123456'));
});

test('ux motion: the old tokens are unchanged, the new ones are as designed; press shrink and slop', () => {
  assert.deepEqual(
    [T.MOTION.press, T.MOTION.hover, T.MOTION.confirm, T.MOTION.toast],
    [160, 0, 600, 4000],
  );
  assert.deepEqual(
    [
      T.MOTION.hoverIn,
      T.MOTION.knob,
      T.MOTION.arm,
      T.MOTION.tipDelay,
      T.MOTION.shimmer,
      T.MOTION.toastIn,
      T.MOTION.pageSlide,
    ],
    [80, 140, 3000, 450, 1200, 180, 0],
  );
  assert.equal(T.PRESS_SHRINK, 0.97);
  assert.deepEqual(T.SLOP_CM, { enter: 1.0, stay: 1.2 });
  assert.equal(Math.round(T.cmUnits(1.2, 0.8)), 15); // 1.2 cm on a 0.8 m panel = 15 of its 1024 units
});

test('ux: the selected look is its own style (surface fill, accent ring, accent text), not the primary gradient', () => {
  assert.equal(T.SEL.fill, T.C.surface2);
  assert.equal(T.SEL.ring, T.C.accent);
  assert.equal(T.SEL.text, T.C.accent);
  assert.ok(T.SEL.lw >= 3);
  assert.ok(T.GEOM.gallery && T.accentOf('gallery'));
});
