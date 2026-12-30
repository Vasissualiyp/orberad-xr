// the component layer, on synthetic pages (glyph-table measure, no browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import { audit as UI_audit, problemCode, fit } from '../../src/orberad_xr/static/ui/audit.js';
import { layout, page, perPage } from '../../src/orberad_xr/static/ui/ui.js';
import {
  toggle,
  pager,
  fitLabel,
  headerH,
  sliderBtn,
  swatchBtn,
  switchBtn,
  sliderGeom,
  SLIDER_LABEL_FRAC,
  sliderValue,
  segmented,
  stepper,
  iconBtn,
  tile,
  tabs,
  navRow,
  pill as UI_pill,
  steps as UI_steps,
  progress,
  chip as UI_chip,
  field as UI_field,
  snapDetent,
  sliderText,
  repeatSteps,
  hitWithSlop,
  card as UI_card,
  helpRows,
  toastSpec,
  armBtn,
  busyBtn,
} from '../../src/orberad_xr/static/ui/widgets.js';
import { row as UI_row } from '../../src/orberad_xr/static/ui/place.js';
import { buttonOps } from '../../src/orberad_xr/static/ui/ops.js';
import { withZoom } from '../../src/orberad_xr/static/ui/zoom.js';
import * as T from '../../src/orberad_xr/static/ui/theme.js';
import { measure, LONG } from './fitkit.mjs';

const H = Math.round((1024 * 0.78) / 0.8);
const base = (o = {}) => ({
  kind: 'menu',
  H,
  title: 'orberad headset',
  sub: 'ray · lite',
  measure,
  ...o,
});
const audit = (spec, kind = 'menu', h = H) =>
  UI_audit(layout(spec, { W: 1024, H: h, kind, measure }), { W: 1024, H: h, kind });
const inside = (b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= 1024 && b.y + b.h <= H;

test('toggle: label ends in ": on" / ": off", primary when on', () => {
  assert.deepEqual(toggle('motion', 'Motion', true), {
    id: 'motion',
    label: 'Motion: on',
    style: 'primary',
  });
  assert.deepEqual(toggle('motion', 'Motion', false, { full: true }), {
    id: 'motion',
    label: 'Motion: off',
    style: 'plain',
    full: true,
  });
});

test('pager: prev, a disabled "N / M" label with id prev-n, next; disabled at the ends unless wrap', () => {
  const [p, n, x] = pager('prev', 'next', 0, 3);
  assert.equal(p.id, 'prev');
  assert.equal(p.disabled, true);
  assert.equal(n.id, 'prev-n');
  assert.equal(n.label, '1 / 3');
  assert.equal(n.disabled, true);
  assert.equal(x.id, 'next');
  assert.equal(x.disabled, false);
  const m = pager('lamp-prev', 'lamp-next', 2, 3);
  assert.equal(m[2].disabled, true);
  assert.equal(m[0].disabled, false);
  assert.equal(pager('a', 'b', 0, 3, { wrap: true })[0].disabled, false);
  assert.equal(pager('a', 'b', 9, 0)[1].label, '1 / 1', 'junk is clamped');
  assert.ok(m.every((b) => b.minW >= 72));
});

test('row: one line fills the width and keeps ids; labels at the nominal size when they fit', () => {
  const r = UI_row(
    [
      { id: 'a', label: 'Recenter' },
      { id: 'b', label: 'Bring' },
      { id: 'c', label: 'Motion: off' },
    ],
    { y: 100, measure, kind: 'menu' },
  );
  assert.deepEqual(
    r.buttons.map((b) => b.id),
    ['a', 'b', 'c'],
  );
  assert.equal(r.buttons[0].x, T.PAD);
  const last = r.buttons[2];
  assert.equal(
    last.x + last.w,
    1024 - T.PAD,
    'the leftover is shared out: the row fills the width',
  );
  for (let i = 1; i < 3; i++)
    assert.equal(r.buttons[i].x - (r.buttons[i - 1].x + r.buttons[i - 1].w), T.GAP);
  assert.ok(
    r.buttons.every(
      (b) =>
        b.size === T.font('menu', 'label').size && b.h === T.ctrlH('menu', 'std') && b.y === 100,
    ),
  );
  assert.equal(r.bottom, 100 + T.ctrlH('menu', 'std'));
});

test('row: a long label shrinks first (common size), then the row wraps into equal columns, then a data label is cut', () => {
  const lab = T.font('menu', 'label');
  const shrink = UI_row(
    [
      { id: 'a', label: 'Exit: left wrist' },
      { id: 'b', label: 'Hide debug panels' },
      { id: 'c', label: 'Aim: gravity' },
      { id: 'd', label: 'Glass: on' },
    ],
    { measure, kind: 'menu' },
  );
  assert.equal(shrink.buttons.length, 4);
  if (shrink.buttons[0].y === shrink.buttons[3].y) assert.ok(shrink.buttons[0].size <= lab.size);
  const many = UI_row(
    Array.from({ length: 7 }, (_, i) => ({ id: 'k' + i, label: 'Smart objects ' + i })),
    { measure, kind: 'menu' },
  );
  const ys = [...new Set(many.buttons.map((b) => b.y))];
  assert.ok(ys.length >= 2, 'wrapped onto more lines');
  const col = many.buttons[0].w;
  assert.ok(
    many.buttons.every((b) => b.w === col),
    'a wrapped row is equal-width columns',
  );
  assert.ok(
    many.buttons.every((b) => inside({ ...b, h: b.h })),
    'all inside',
  );
  assert.ok(many.bottom > Math.max(...ys));
  // the same long label as data: shrunk to min, then cut, and that is fine for the audit
  const one = UI_row(
    [{ id: 'r', label: 'Room · ' + LONG.name + ' ›', data: true, style: 'attn' }],
    { measure, kind: 'menu', h: T.ctrlH('menu', 'big') },
  );
  const op = buttonOps(one.buttons, { kind: 'menu', measure })[0];
  assert.equal(op.cut, true);
  assert.equal(op.size, lab.min);
  assert.deepEqual(UI_audit([op], { W: 1024, H, kind: 'menu' }), []);
  assert.deepEqual(
    UI_audit([{ ...op, data: false }], { W: 1024, H, kind: 'menu' }).map(problemCode),
    ['cut'],
  );
});

test('row: a `full` label is never cut: it gets a taller two-line button, and the audit fails only when even two lines are not enough', () => {
  const lab = LONG.option;
  const r = UI_row(
    [
      { id: 'opt-3', label: '3 · ' + lab, full: true, style: 'perm3' },
      {
        id: 'opt-2',
        label: "2 · Yes, and don't ask again for similar commands in this session (shift+tab)",
        full: true,
        style: 'perm2',
      },
      { id: 'opt-1', label: '1 · Yes', full: true, style: 'perm1' },
    ],
    { measure, kind: 'chat', cols: 1, h: T.ctrlH('chat', 'big') },
  );
  const ops = buttonOps(r.buttons, { kind: 'chat', measure });
  assert.ok(
    ops.every((o) => !o.cut),
    JSON.stringify(ops.map((o) => [o.id, o.shown, o.cut])),
  );
  assert.ok(ops[1].lines.length === 2 || ops[1].size < T.font('chat', 'label').size);
  assert.deepEqual(UI_audit(ops, { W: 1024, H: 1280, kind: 'chat' }), []);
  const bad = fitLabel(
    { id: 'x', label: 'W'.repeat(300), x: 0, y: 0, w: 200, h: 100, full: true },
    { kind: 'menu', measure },
  );
  assert.equal(bad.cut, true);
  const op = {
    t: 'button',
    id: 'x',
    box: { x: 0, y: 0, w: 200, h: 100 },
    shown: bad.lines[0],
    size: bad.size,
    cut: true,
    full: true,
  };
  assert.match(UI_audit([op], { W: 1024, H, kind: 'menu' })[0], /^cutFull/);
});

test('fitLabel: one line shrunk to min, else two lines when the button is tall enough, else cut; the number prefix and icon count', () => {
  const mk = (label, w, h, extra = {}) =>
    fitLabel({ id: 'b', label, x: 0, y: 0, w, h, ...extra }, { kind: 'menu', measure });
  assert.deepEqual(mk('Bring', 200, 72).lines, ['Bring']);
  const sh = mk('Show everything now', 340, 72);
  assert.equal(sh.cut, false);
  assert.ok(sh.shrunk && sh.size < T.font('menu', 'label').size && sh.size >= sh.min);
  const two = mk('Show everything in the room now please', 340, 88);
  assert.equal(two.lines.length, 2);
  assert.equal(two.cut, false);
  assert.equal(mk('Show everything in the room now please', 340, 72).cut, true);
  const num = mk('2 · Yes', 300, 72);
  assert.equal(num.parts.num, '2');
  assert.deepEqual(num.lines, ['Yes']);
  assert.ok(num.numW > 0);
  assert.ok(mk('Bring', 200, 72, { sym: 'bring' }).iconW > 0);
  assert.equal(mk('Bring', 200, 72, { sym: 'nope' }).iconW, 0);
});

test('page: header, sections and footer; ids kept, buttons and rows inside, no overlap, no problems', () => {
  const r = page(
    base({
      chip: { text: 'needs you', colour: '#ff6b7a' },
      host: { text: LONG.host, colour: '#7c9cff' },
      sym: 'room',
      sections: [
        {
          text: ['Left stick moves the room.', LONG.sentence, 'Hold A to talk.'],
          role: 'meta',
          maxLines: 2,
        },
        {
          buttons: [
            { id: 'recenter', label: 'Recenter', sym: 'recenter' },
            { id: 'bring', label: 'Bring', sym: 'bring' },
            toggle('motion', 'Motion', false),
            { id: 'wrist', label: 'Exit: right wrist' },
          ],
        },
        {
          buttons: [
            { id: 'page-room', label: 'Room · ' + LONG.name + ' ›', style: 'attn', data: true },
          ],
          h: 'big',
        },
      ],
      footer: { buttons: [{ id: 'exit', label: 'Exit', style: 'danger', full: true }], h: 'big' },
    }),
  );
  assert.equal(r.overflow, false);
  assert.deepEqual(
    r.spec.buttons.map((b) => b.id),
    ['recenter', 'bring', 'motion', 'wrist', 'page-room', 'exit'],
  );
  assert.ok(r.spec.buttons.every(inside));
  assert.equal(r.spec.noDraft, true);
  assert.equal(r.spec.prompt, null);
  assert.equal(r.spec.banner, null);
  const exit = r.spec.buttons.at(-1);
  assert.equal(exit.y + exit.h, H - T.PAD, 'the footer is pinned to the bottom');
  assert.ok(r.spec.rows.every((x) => x.size > 0 && x.x != null && x.w > 0 && x.family && x.colour));
  assert.deepEqual(audit(r.spec), []);
  assert.ok(r.used < r.limit);
});

test('page: a long sentence in a text section is wrapped to maxLines and ends in an ellipsis, flagged as cut unless it is data', () => {
  const long = 'word '.repeat(80);
  const r = page(base({ sections: [{ text: long, maxLines: 2 }] }));
  assert.equal(r.spec.rows.length, 2);
  assert.ok(r.spec.rows[1].text.endsWith('…') && r.spec.rows[1].cut);
  assert.deepEqual(audit(r.spec).map(problemCode), ['cut']);
  const d = page(base({ sections: [{ text: long, maxLines: 2, data: true }] }));
  assert.deepEqual(audit(d.spec), []);
});

test('page: sections that do not fit report overflow (and the audit says so)', () => {
  const r = page(
    base({
      sections: Array.from({ length: 30 }, (_, i) => ({ text: 'line ' + i })),
      footer: { buttons: [{ id: 'close', label: 'Close' }] },
    }),
  );
  assert.equal(r.overflow, true);
  assert.ok(audit(r.spec).some((p) => problemCode(p) === 'overflow'));
});

test('page: a `debug: true` section disappears while the Debug switch is off, and comes back when it is on', () => {
  const def = base({
    sections: [
      { text: 'always' },
      { buttons: [{ id: 'noroom-test', label: 'Quick test room' }], debug: true },
    ],
  });
  T.debugUi.set(false);
  assert.deepEqual(
    page(def).spec.buttons.map((b) => b.id),
    [],
  );
  T.debugUi.set(true);
  assert.deepEqual(
    page(def).spec.buttons.map((b) => b.id),
    ['noroom-test'],
  );
  T.debugUi.set(false);
  const f = page({ ...def, footer: { buttons: [{ id: 'x', label: 'X' }], debug: true } });
  assert.deepEqual(
    f.spec.buttons.map((b) => b.id),
    [],
  );
});

test('page: the banner is the first body line (red, fitted); heading, divider and space sections', () => {
  const r = page(
    base({
      banner: 'Offline: the agent is gone',
      sections: [
        { text: 'Section', role: 'heading' },
        { divider: true },
        { space: 24 },
        { text: 'after' },
      ],
    }),
  );
  assert.equal(r.spec.banner, null);
  assert.equal(r.spec.rows[0].text, 'Offline: the agent is gone');
  assert.equal(r.spec.rows[0].colour, T.C.danger);
  assert.ok(r.spec.rects.some((x) => x.h === 2));
  assert.ok(r.spec.rows[1].y > r.spec.rows[0].y);
});

test('page: list rows keep the trailing button ids, fit the leading text to the space left, and never run under the buttons', () => {
  const list = Array.from({ length: 4 }, (_, i) => ({
    text: LONG.name + i,
    sub: 'sub ' + LONG.path,
    trailing: [
      { id: 'find' + i, label: 'Find' },
      { id: 'ctl' + i, label: 'Controls' },
      { id: 'del' + i, label: 'Remove', style: 'danger' },
    ],
    selected: i === 1,
  }));
  const r = page(base({ kind: 'room', sections: [{ list }] }));
  assert.equal(r.spec.buttons.length, 12);
  assert.ok(r.spec.buttons.every(inside));
  assert.deepEqual(audit(r.spec, 'room'), []);
  assert.ok(r.spec.rects.length === 1);
  const first = r.spec.rows[0],
    btnX = Math.min(...r.spec.buttons.slice(0, 3).map((b) => b.x));
  assert.ok(first.x + first.w <= btnX, 'text box ends before the buttons');
  // no two trailing groups overlap vertically
  const ys = r.spec.buttons.filter((b) => b.id.startsWith('find')).map((b) => b.y);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] > ys[i - 1]);
});

test('page: slider sections give the tuning ids, the segment bar, and a 73-char label fits uncut', () => {
  const key = 'rack.heightZones';
  const label = 'Rack height zones: top/bottom share of the cabinet 0.45 (default 0.25)';
  assert.equal(label.length, 70);
  const sec = (k, on, changed) => ({
    slider: { key: k, label: label + ' ' + k, value: 0.45, def: 0.25, segs: 10, on, changed },
  });
  const r = page({
    kind: 'tuning',
    H: Math.round(1024 * 0.8),
    title: 'Tuning · Rack',
    sub: '1 / 21',
    measure,
    sections: [sec(key, 4, true)],
  });
  const ids = r.spec.buttons.map((b) => b.id);
  assert.deepEqual(ids.slice(0, 2), [`t:${key}:dec`, `t:${key}:seg:0`]);
  assert.ok(
    ids.includes(`t:${key}:seg:9`) &&
      ids.includes(`t:${key}:inc`) &&
      ids.includes(`t:${key}:reset`),
  );
  const segs = r.spec.buttons.filter((b) => b.id.includes(':seg:'));
  assert.equal(segs.length, 10);
  assert.ok(segs.every((b) => b.w >= 40 && b.h === T.ctrlH('tuning', 'compact')));
  assert.deepEqual(
    segs.map((b) => b.style),
    Array.from({ length: 10 }, (_, j) => (j <= 4 ? 'primary' : 'plain')),
  );
  assert.ok(r.spec.buttons.every(inside));
  assert.deepEqual(
    UI_audit(layout(r.spec, { W: 1024, H: 819, kind: 'tuning', measure }), {
      W: 1024,
      H: 819,
      kind: 'tuning',
    }),
    [],
  );
  const reset = r.spec.buttons.at(-1);
  assert.equal(reset.disabled, false);
  assert.equal(
    page({
      kind: 'tuning',
      H: 819,
      title: 't',
      measure,
      sections: [sec(key, 4, false)],
    }).spec.buttons.at(-1).disabled,
    true,
  );
});

test('perPage: how many sliders / list rows fit; 5 sliders at the default tuning size, and a page of that many does not overflow', () => {
  const sliders = Array.from({ length: 10 }, (_, i) => ({
    slider: {
      key: 'k' + i,
      label: 'Slider number ' + i,
      value: 1,
      def: 1,
      segs: 10,
      on: 3,
      changed: false,
    },
  }));
  const def = {
    kind: 'tuning',
    H: 819,
    title: 'Tuning',
    sub: 'x',
    measure,
    sections: sliders,
    footer: {
      buttons: [
        { id: 'prev', label: '<' },
        { id: 'next', label: '>' },
        { id: 'close', label: 'Close' },
      ],
    },
  };
  const n = perPage(def, 0);
  assert.equal(n, 5);
  assert.equal(page({ ...def, sections: sliders.slice(0, n) }).overflow, false);
  assert.equal(page({ ...def, sections: sliders.slice(0, n + 1) }).overflow, true);
  const list = Array.from({ length: 20 }, (_, i) => ({
    text: 'row ' + i,
    trailing: [{ id: 'a' + i, label: 'Name' }],
  }));
  const ldef = {
    kind: 'room',
    H: 768,
    title: 'Room',
    measure,
    sections: [{ text: 'help' }, { list }],
    footer: { buttons: [{ id: 'close', label: 'Close' }] },
  };
  const m = perPage(ldef, 1);
  assert.ok(m >= 3 && m < 20);
  assert.equal(
    page({ ...ldef, sections: [ldef.sections[0], { list: list.slice(0, m) }] }).overflow,
    false,
  );
  assert.equal(
    page({ ...ldef, sections: [ldef.sections[0], { list: list.slice(0, m + 1) }] }).overflow,
    true,
  );
});

test('layout + audit: legacy specs (hand-placed coordinates) are fitted and their problems reported', () => {
  const spec = {
    title: LONG.name,
    sub: LONG.path,
    chip: { text: 'working', colour: '#6aa8ff' },
    host: { text: LONG.host, colour: '#7c9cff' },
    rows: [
      { y: 150, kind: 'assistant', text: LONG.sentence + ' ' + LONG.sentence },
      { y: 190, kind: 'mono', text: LONG.path + LONG.path },
    ],
    buttons: [
      { id: 'a', label: 'Recenter', x: 28, y: 700, w: 200, h: 60 },
      { id: 'b', label: LONG.sentence, x: 240, y: 700, w: 150, h: 60 },
      { id: 'c', label: 'Over', x: 900, y: 700, w: 200, h: 60 },
    ],
    prompt: null,
    draft: '',
    noDraft: true,
  };
  const ops = layout(spec, { W: 1024, H, kind: 'menu', measure });
  for (const o of ops)
    if (o.t === 'text') assert.ok(o.box.x + o.box.w <= 1024 + 0.5, o.id + ' ends inside');
  const probs = UI_audit(ops, { W: 1024, H, kind: 'menu' }).map(problemCode);
  assert.ok(probs.includes('outside'), 'the button at x 900 leaves the panel');
  assert.ok(probs.includes('cut'), 'the sentence label is cut');
  // the rows are shrunk to the minimum size before being cut
  const row = ops.find((o) => o.id === 'row0');
  assert.ok(row.size >= T.font('menu', 'body').min && row.size <= 32);
});

test('audit: overlap (two rows 20 units apart), small (a 12-unit label, a 30-unit control), a text inside its own button is fine', () => {
  const mk = (id, y, size = 30) => ({
    t: 'text',
    id,
    box: { x: 32, y: y - 26, w: 300, h: 34 },
    shown: 'text',
    size,
    min: 22,
    cut: false,
    data: false,
  });
  assert.deepEqual(UI_audit([mk('a', 100), mk('b', 150)], { W: 1024, H, kind: 'menu' }), []);
  assert.match(
    UI_audit([mk('a', 100), mk('b', 120)], { W: 1024, H, kind: 'menu' }).join(),
    /^overlap/,
  );
  assert.match(UI_audit([mk('a', 100, 12)], { W: 1024, H, kind: 'menu' }).join(), /^small/);
  const btn = {
    t: 'button',
    id: 'b',
    box: { x: 10, y: 10, w: 100, h: 30 },
    shown: 'ok',
    size: 29,
    min: 22,
    cut: false,
  };
  assert.match(UI_audit([btn], { W: 1024, H, kind: 'menu' }).join(), /height 30/);
  assert.deepEqual(
    UI_audit([btn], { W: 1024, H, kind: 'toast' }),
    [],
    'toasts have no pointing target',
  );
  assert.match(
    UI_audit([{ ...mk('a', 100), box: { x: 900, y: 74, w: 300, h: 34 } }], {
      W: 1024,
      H,
      kind: 'menu',
    }).join(),
    /^outside/,
  );
});

test('headers: chips take at most 45 % of the width (host to a dot first, then ellipsis) and the title stays left of them', () => {
  const spec = {
    title: LONG.name,
    sub: 's',
    chip: { text: 'needs permission and more', colour: '#ff6b7a' },
    host: { text: LONG.host, colour: '#7c9cff' },
    rows: [],
    buttons: [],
  };
  const ops = layout(spec, { W: 1024, H, kind: 'chat', measure });
  const chips = ops.filter((o) => o.t === 'chip'),
    title = ops.find((o) => o.id === 'title');
  const left = Math.min(...chips.map((c) => c.box.x));
  assert.ok(1024 - T.PAD - left <= 0.45 * 1024 + 1, 'chips within 45 %: ' + (1024 - left));
  assert.ok(title.box.x + title.box.w <= left);
  assert.ok(chips.every((c) => c.data));
  const host = chips.find((c) => c.id === 'host');
  assert.ok(host.shown === '' || host.shown.length < LONG.host.length);
  assert.deepEqual(
    UI_audit(ops, { W: 1024, H, kind: 'chat' }).filter((p) => problemCode(p) !== 'cut'),
    [],
  );
});

test('header height grows on a small panel (room-prompt: 61-unit titles) and rows start below it', () => {
  assert.equal(headerH('menu'), 112);
  assert.ok(headerH('room-prompt') > 112);
  const r = page({
    kind: 'room-prompt',
    H: 492,
    title: 'Room',
    sub: 's',
    measure,
    sections: [{ text: 'Calibrate now?', role: 'body' }],
  });
  assert.ok(r.spec.headerH > 112);
  assert.ok(r.spec.rows[0].y - r.spec.rows[0].size >= r.spec.headerH);
});

// ---- widget buttons and the cells section ---------------------------------------------------------------------------------
test('cells: fixed, square and shared widths fill the row exactly; swatches share equally', () => {
  const { spec, overflow } = page(
    base({
      kind: 'lamp',
      sections: [
        {
          cells: [sliderBtn('bar', '', 0.5), { id: 'sq', label: '', widget: 'mode', square: true }],
        },
        { cells: Array.from({ length: 5 }, (_, i) => swatchBtn('s' + i, '#ff0000')) },
        { cells: [switchBtn('sw', 'On', true)] },
      ],
    }),
  );
  assert.equal(overflow, false);
  const by = (id) => spec.buttons.find((b) => b.id === id);
  const h = by('bar').h;
  assert.equal(by('sq').w, h);
  assert.equal(by('bar').x, T.PAD);
  assert.equal(by('sq').x + by('sq').w, 1024 - T.PAD);
  const sw = Array.from({ length: 5 }, (_, i) => by('s' + i));
  assert.equal(sw[4].x + sw[4].w, 1024 - T.PAD);
  assert.ok(Math.max(...sw.map((b) => b.w)) - Math.min(...sw.map((b) => b.w)) <= 4);
  assert.equal(by('sw').w, 1024 - 2 * T.PAD);
  assert.equal(
    audit({ ...spec, kind: 'lamp' }, 'lamp').filter((p) => !/^overlap/.test(p)).length,
    0,
  );
});

test('widgets reach the draw ops; slider geometry maps x to 0..1 and clamps', () => {
  const spec = {
    title: 't',
    buttons: [
      sliderBtn('bar', 'Brightness 50 %', 0.5, { x: 32, y: 200, w: 960, h: 72 }),
      switchBtn('sw', 'On', true, { x: 32, y: 300, w: 960, h: 72 }),
      swatchBtn('s', '#00ff00', { x: 32, y: 400, w: 120, h: 72, picked: true }),
    ],
  };
  const ops = layout(spec, { W: 1024, H: 800, kind: 'lamp', measure });
  const op = (id) => ops.find((o) => o.id === id);
  assert.equal(op('bar').widget, 'slider');
  assert.equal(op('bar').value, 0.5);
  assert.equal(op('sw').widget, 'switch');
  assert.equal(op('sw').on, true);
  assert.equal(op('s').widget, 'swatch');
  assert.equal(op('s').colour, '#00ff00');
  assert.equal(op('s').picked, true);
  assert.equal(op('s').noText, true);
  const box = { x: 32, y: 200, w: 960, h: 72 };
  const g = sliderGeom(box, true);
  assert.ok(g.x0 > box.x + box.w * SLIDER_LABEL_FRAC && g.x1 < box.x + box.w);
  assert.equal(sliderValue(box, true, g.x0), 0);
  assert.equal(sliderValue(box, true, g.x1), 1);
  assert.equal(sliderValue(box, true, -500), 0);
  assert.equal(sliderValue(box, true, 5000), 1);
  assert.ok(Math.abs(sliderValue(box, true, (g.x0 + g.x1) / 2) - 0.5) < 1e-9);
  assert.ok(sliderGeom(box, false).x0 < g.x0);
});

test('cells square: n equal squares fill the row, a short last row keeps the same size (cols), the row is as high as a square', () => {
  const sw = (n) => Array.from({ length: n }, (_, i) => swatchBtn('s' + i, '#ff0000'));
  const { spec } = page(
    base({
      kind: 'lamp',
      sections: [
        { cells: sw(12), square: true, cols: 12, cellGap: 8 },
        { cells: sw(2), square: true, cols: 12, cellGap: 8 },
      ],
    }),
  );
  const a = spec.buttons.filter((b) => b.y === spec.buttons[0].y),
    rest = spec.buttons.filter((b) => b.y !== spec.buttons[0].y);
  assert.equal(a.length, 12);
  assert.ok(a.every((b) => b.w === b.h && b.w === a[0].w));
  assert.ok(a[0].w >= 56 && a[0].w <= 80);
  assert.ok(a[11].x + a[11].w <= 1024 - T.PAD && a[11].x + a[11].w >= 1024 - T.PAD - 12);
  assert.equal(rest.length, 2);
  assert.equal(rest[0].w, a[0].w);
});

// ===== the widget catalogue ==================================================================================================
import { BTN } from '../../src/orberad_xr/static/ui/icons.js';
const uxm = measure;
const pg = (sections, o = {}) => page({ kind: 'menu', title: 'T', sections, measure: uxm, ...o });
const byId = (r, id) => r.spec.buttons.find((b) => b.id === id);

test('ux: constructors give plain Btns with the widget field and the documented shape', () => {
  const seg = segmented(
    's',
    [{ key: 'a', label: 'A' }, { key: 'b', label: 'B', sym: 'ray' }, 'c'],
    'b',
    { ids: { a: 'side-a' }, disabled: false },
  );
  assert.deepEqual(
    seg.map((b) => b.id),
    ['side-a', 's-b', 's-c'],
  );
  assert.deepEqual(
    seg.map((b) => b.segPos),
    ['first', 'mid', 'last'],
  );
  assert.deepEqual(
    seg.map((b) => b.on),
    [false, true, false],
  );
  assert.ok(seg.every((b) => b.widget === 'seg'));
  assert.equal(segmented('s', ['x'], 'x')[0].segPos, 'only');
  assert.equal(
    segmented(
      's',
      Array.from({ length: 9 }, (_, i) => 'k' + i),
      'k0',
    ).length,
    6,
    'max 6 options',
  );
  const st = stepper('p', 'Points', '3', { decId: 'p-less' });
  assert.deepEqual(
    st.map((b) => b.id),
    ['p-label', 'p-less', 'p-value', 'p-inc'],
  );
  assert.ok(st[1].repeat && st[3].repeat && st[2].static && st[2].valueText === '3');
  assert.equal(stepper('p', '', '3').length, 3, 'no caption cell without a label');
  const ib = iconBtn('i', 'help', { tip: 'Help', badge: 2 });
  assert.deepEqual(
    [ib.label, ib.sym, ib.widget, ib.tip, ib.badge, ib.square],
    ['', 'help', 'icon', 'Help', 2, true],
  );
  assert.equal(tile('t', 'rack', 'Rack', { sub: 'x', on: true }).widget, 'tile');
  const tb = tabs('t', ['a', 'b'], 'b', { counts: { a: 4 } });
  assert.deepEqual(
    [tb[0].count, tb[1].count, tb[1].on, tb[0].tabPos],
    [4, undefined, true, 'first'],
  );
  const nr = navRow('n', {
    sym: 'room',
    title: 'Room',
    sub: 's',
    pill: { text: 'ok', tone: 'ok' },
  });
  assert.deepEqual([nr.label, nr.widget, nr.chevron, nr.pill.tone], ['Room', 'navrow', true, 'ok']);
  assert.equal(navRow('n', { title: 'x', chevron: false }).chevron, false);
  assert.equal(
    navRow('n', { title: 'x', pill: { text: 'q', tone: 'nonsense' } }).pill.tone,
    'idle',
  );
  const pl = UI_pill('running', 'ok');
  assert.ok(pl.static && pl.disabled && pl.widget === 'pill' && pl.id === 'pill-running');
  const sp = UI_steps(4, 9, { current: 7 });
  assert.deepEqual([sp.n, sp.done, sp.current], [4, 4, 3]);
  assert.equal(progress('p', null).frac, null);
  assert.equal(progress('p', 2).frac, 1);
  assert.equal(UI_chip('c', 'x', { on: true, dot: '#fff' }).on, true);
  assert.equal(UI_field('f', { value: 'v' }).filled, true);
  assert.equal(UI_field('f', { placeholder: 'p' }).filled, false);
});

test('ux: toggle stays the old on/off button; { switch: true } is the real switch; switchBtn with sub / sym is a v2 switch, plain stays byte-identical', () => {
  assert.deepEqual(toggle('m', 'Motion', true), { id: 'm', label: 'Motion: on', style: 'primary' });
  const sw = toggle('m', 'Motion', false, { switch: true, sub: 'x' });
  assert.deepEqual(
    [sw.widget, sw.label, sw.on, sw.ux, 'switch' in sw],
    ['switch', 'Motion', false, true, false],
  );
  assert.deepEqual(switchBtn('a', 'A', true), {
    id: 'a',
    label: 'A',
    widget: 'switch',
    on: true,
    style: 'plain',
  });
  assert.equal(switchBtn('a', 'A', true, { sym: 'lock' }).ux, true);
  assert.deepEqual(sliderBtn('s', 'L', 0.5), {
    id: 's',
    label: 'L',
    widget: 'slider',
    value: 0.5,
    style: 'plain',
  });
});

test('ux: slider steps quantise sliderValue (absent = as before), snapDetent holds within 0.3 step, sliderText formats', () => {
  const box = { x: 0, y: 0, w: 1000, h: 100 },
    g = sliderGeom(box, true);
  const mid = g.x0 + (g.x1 - g.x0) * 0.43;
  assert.ok(Math.abs(sliderValue(box, true, mid) - 0.43) < 1e-9);
  assert.equal(sliderValue(box, true, mid, 10), 0.4);
  assert.equal(sliderValue(box, true, mid, 0), sliderValue(box, true, mid));
  assert.deepEqual(snapDetent(0.42, 10), { value: 0.4, index: 4, held: true });
  assert.equal(snapDetent(0.45, 10).held, false);
  assert.equal(snapDetent(0.45, 10).value, 0.45);
  assert.equal(sliderText(0.7, { unit: '%' }), '70%');
  assert.equal(sliderText(0.256, { scale: 1, digits: 2 }), '0.26');
});

test('ux: hold repeat: nothing before 400 ms, then every 120 ms', () => {
  assert.equal(repeatSteps(0, 0, 399).n, 0);
  assert.equal(repeatSteps(0, 0, 400).n, 1);
  const r = repeatSteps(0, 0, 400 + 250);
  assert.equal(r.n, 3);
  assert.equal(repeatSteps(0, r.lastAt, 650).n, 0);
});

test('ux: hitWithSlop: inside wins, 1 cm slop enters, 1.2 cm keeps, nearest of two, disabled / static are never picked by slop', () => {
  const A = { id: 'a', x: 0, y: 0, w: 100, h: 50 },
    B = { id: 'b', x: 120, y: 0, w: 100, h: 50 },
    D = { id: 'd', x: 0, y: 100, w: 100, h: 50, disabled: true };
  const L = [A, B, D],
    slop = { enter: 10, stay: 12 };
  assert.equal(hitWithSlop(L, 50, 25, null, slop), 'a');
  assert.equal(hitWithSlop(L, 105, 25, null, slop), 'a', 'in the gap, nearer a');
  assert.equal(hitWithSlop(L, 116, 25, null, slop), 'b', 'nearer b');
  assert.equal(hitWithSlop(L, 110, 25, null, slop), 'a', 'a tie goes to the first');
  assert.equal(hitWithSlop(L, 100, 60, null, slop), 'a', 'within 10 of a below it');
  assert.equal(
    hitWithSlop(L, 50, 80, null, { enter: 40, stay: 40 }),
    'a',
    'a disabled control is not picked by slop',
  );
  assert.equal(hitWithSlop(L, 50, 70, null, slop), null, 'outside every slop');
  assert.equal(
    hitWithSlop(L, 111, 25, 'a', slop),
    'a',
    'hysteresis: 11 outside a stays a (stay 12)',
  );
  assert.equal(
    hitWithSlop(L, 111, 25, null, { enter: 10, stay: 12 }),
    'b',
    'the same point without a history goes to the nearer b',
  );
  assert.equal(hitWithSlop(L, 50, 25 + 40, 'a', slop), null, 'beyond stay: the hover ends');
  assert.equal(hitWithSlop(L, 125, 25, 'a', slop), 'b', 'inside another control beats the history');
  assert.equal(hitWithSlop(L, 5, 5, null), 'a', 'no slop given = exact');
  assert.equal(hitWithSlop(L, 105, 25, null), null);
});

test('ux: segmented cells share one track (no gaps); too narrow = icon-only when every option has an icon, else more tracks', () => {
  const opts = [
    { key: 'a', label: 'Ray', sym: 'ray' },
    { key: 'b', label: 'Gravity', sym: 'gravity' },
    { key: 'c', label: 'Alyx', sym: 'alyx' },
  ];
  const r = pg([{ cells: segmented('s', opts, 'b') }]);
  const bs = ['s-a', 's-b', 's-c'].map((i) => byId(r, i));
  assert.equal(bs[0].x, 32);
  assert.equal(bs[0].x + bs[0].w, bs[1].x);
  assert.equal(bs[1].x + bs[1].w, bs[2].x);
  assert.equal(bs[2].x + bs[2].w, 1024 - 32);
  assert.deepEqual(
    bs.map((b) => b.segPos),
    ['first', 'mid', 'last'],
  );
  // narrow: zoom 3
  const z = withZoom(3, () => pg([{ cells: segmented('s', opts, 'b') }]));
  assert.ok(
    byId(z, 's-a').iconOnly && byId(z, 's-a').label === '',
    'icon-only below the label width',
  );
  const nosym = withZoom(3, () =>
    pg([{ cells: segmented('s', ['Alpha option', 'Beta option', 'Gamma option'], 'Beta option') }]),
  );
  const ys = new Set(nosym.spec.buttons.filter((b) => b.widget === 'seg').map((b) => b.y));
  assert.ok(ys.size > 1, 'wraps onto more tracks');
  assert.ok(
    nosym.spec.buttons
      .filter((b) => b.widget === 'seg')
      .every((b) => ['only', 'first', 'last', 'mid'].includes(b.segPos)),
  );
});

test('ux: cells with cols make a grid of equal columns; tiles get a tall row', () => {
  const tiles = ['a', 'b', 'c', 'd', 'e'].map((k) => tile('t-' + k, 'rack', k));
  const r = pg([{ cells: tiles, cols: 3 }]);
  const t = (k) => byId(r, 't-' + k);
  assert.equal(t('a').w, t('d').w, 'the short second row keeps the column width');
  assert.equal(t('a').y, t('c').y);
  assert.ok(t('d').y > t('a').y);
  assert.ok(t('a').h > 96, 'tile height ' + t('a').h);
  assert.deepEqual(
    UI_audit(layout(r.spec, { W: 1024, H: 800, kind: 'menu', measure }), {
      W: 1024,
      H: 800,
      kind: 'menu',
    }),
    [],
  );
});

test('ux: list rows with an id are one button, trailing buttons come BEFORE the row so hit testing prefers them; the audit allows the containment', () => {
  const r = pg([
    {
      list: [
        {
          id: 'row-1',
          text: 'Desk corner',
          sub: 'frame',
          sym: 'point',
          pill: { text: 'set', tone: 'ok' },
          trailing: [iconBtn('rm-1', 'trash', { tip: 'Remove' })],
        },
        { text: 'plain row', sub: 'no id' },
      ],
    },
  ]);
  const ids = r.spec.buttons.map((b) => b.id);
  assert.deepEqual(ids, ['rm-1', 'row-1-pill', 'row-1']);
  const row = byId(r, 'row-1'),
    rm = byId(r, 'rm-1');
  assert.ok(row.container && row.widget === 'row' && rm.x >= row.x && rm.x + rm.w <= row.x + row.w);
  assert.ok(row.x < rm.x && row.y <= rm.y);
  const first = (x) =>
    r.spec.buttons.find(
      (b) => x >= b.x && x <= b.x + b.w && rm.y + 5 >= b.y && rm.y + 5 <= b.y + b.h,
    );
  assert.equal(first(rm.x + 5).id, 'rm-1', 'the trailing button wins the hit');
  assert.ok(
    r.spec.rows.every((x) => x.x >= 32),
    'text keeps off the icon',
  );
  assert.deepEqual(fit(r.spec, { H: 800, kind: 'menu', measure }), []);
  // a row without an id = byte-identical to before
  const old = pg([
    {
      list: [
        { text: 'plain row', sub: 'no id', selected: true, trailing: [{ id: 'x', label: 'X' }] },
      ],
    },
  ]);
  assert.deepEqual(
    old.spec.buttons.map((b) => b.id),
    ['x'],
  );
});

test('ux: a narrow row gives up its pill, then its icon, before its text is squeezed', () => {
  const sec = [
    {
      list: [
        {
          id: 'r',
          text: 'Desk',
          sym: 'point',
          pill: { text: 'set', tone: 'ok' },
          trailing: [iconBtn('x', 'trash', { tip: 'x' })],
        },
      ],
    },
  ];
  const wide = pg(sec),
    narrow = withZoom(3, () => pg(sec));
  assert.ok(wide.spec.buttons.some((b) => b.id === 'r-pill'));
  assert.ok(!narrow.spec.buttons.some((b) => b.id === 'r-pill'));
  assert.deepEqual(
    withZoom(3, () => fit(narrow.spec, { H: 1536, kind: 'menu', measure })),
    [],
  );
});

test('ux: card, cards, empty, more, steps, chips, field, help sections lay out and audit clean', () => {
  const r = pg(
    [
      {
        card: {
          heading: 'Appearance',
          sections: [
            { text: 'inside the card', role: 'meta' },
            { cells: [switchBtn('c-sw', 'Pin', true, { sym: 'pin' })], h: 'big' },
          ],
        },
      },
      {
        cards: [
          UI_card('k1', {
            title: 'shot 3',
            sub: '140 KB',
            pill: { text: 'new', tone: 'info' },
            actions: [iconBtn('k1a', 'check', { tip: 'Attach' })],
          }),
        ],
      },
      { chips: ['aa', 'bb', 'cc'].map((k) => UI_chip('chip-' + k, k)) },
      {
        field: {
          ...UI_field('fld', { placeholder: 'Name' }),
          trailing: [iconBtn('fx', 'close', { tip: 'x' })],
        },
      },
      { steps: UI_steps(4, 1, { current: 1 }) },
      { more: { id: 'mo', open: true, sections: [{ text: 'rare', role: 'meta' }] } },
    ],
    { H: 1600 },
  );
  assert.equal(r.overflow, false);
  const ids = r.spec.buttons.map((b) => b.id);
  assert.ok(
    ['c-sw', 'k1', 'k1a', 'k1-pill', 'chip-aa', 'fld', 'fx', 'steps', 'mo'].every((i) =>
      ids.includes(i),
    ),
    ids.join(),
  );
  assert.ok(ids.indexOf('k1a') < ids.indexOf('k1'), 'card actions before the card');
  assert.ok(ids.indexOf('fx') < ids.indexOf('fld'), 'field trailing before the field');
  const sw = byId(r, 'c-sw');
  assert.ok(sw.x > 32 && sw.x + sw.w < 1024 - 32, 'the card insets its content');
  const rect = r.spec.rects[0];
  assert.ok(
    rect.x < sw.x && rect.y < sw.y && rect.x + rect.w > sw.x + sw.w && rect.r === T.RADIUS.card,
    'the card rect holds its content and is drawn first',
  );
  assert.equal(byId(r, 'mo').label, 'Less');
  assert.equal(
    pg([{ more: { id: 'mo', open: false, sections: [{ text: 'hidden' }] } }]).spec.rows.length,
    0,
  );
  assert.deepEqual(fit(r.spec, { H: 1600, kind: 'menu', measure, ux: true }), []);
});

test('ux: the empty state and the help section add icons to the spec; the layout turns them into icon ops', () => {
  const e = pg([
    {
      empty: {
        sym: 'shot',
        title: 'No shots',
        text: 'Take one.',
        action: { id: 'go', label: 'Take', style: 'primary' },
      },
    },
  ]);
  assert.equal(e.spec.icons.length, 1);
  assert.equal(e.spec.icons[0].size, 96);
  assert.ok(e.spec.rows.every((r) => r.align === 'center'));
  const ops = layout(e.spec, { W: 1024, H: 700, kind: 'menu', measure });
  assert.ok(ops.some((o) => o.t === 'icon' && o.id === 'empty-icon' && o.size === 96));
  const centre = ops
    .filter((o) => o.t === 'text' && o.id.startsWith('row'))
    .every((o) => Math.abs(o.box.x + o.box.w / 2 - 512) < 3);
  assert.ok(centre, 'text rows are centred');
  const h = pg([
    {
      help: helpRows([
        { glyph: 'btn-trigger', text: 'Press' },
        { glyph: 'nope', text: 'x' },
      ]),
    },
  ]);
  assert.deepEqual(
    h.spec.icons.map((i) => i.name),
    ['btn-trigger', 'help'],
  );
  assert.ok(h.spec.icons.every((i) => i.accent));
});

test('ux: header icon buttons sit at the right end of the header and the chips make room', () => {
  const r = pg([], {
    headerButtons: [
      { id: 'hb-help', sym: 'help', tip: 'Help' },
      { id: 'hb-close', sym: 'close', tip: 'Close' },
    ],
    chip: { text: 'AR · lite' },
    sub: 'sub text',
  });
  const a = byId(r, 'hb-help'),
    b = byId(r, 'hb-close');
  assert.ok(
    a.widget === 'icon' && a.h >= T.ctrlMin('menu') && b.x + b.w === 1024 - 32 && a.x + a.w < b.x,
  );
  assert.ok(b.y + b.h < headerH('menu') && b.y >= 0);
  const ops = layout(r.spec, { W: 1024, H: 768, kind: 'menu', measure });
  const chip = ops.find((o) => o.id === 'chip');
  assert.ok(chip.box.x + chip.box.w < a.x, 'the chip stays left of the buttons');
  assert.deepEqual(UI_audit(ops, { W: 1024, H: 768, kind: 'menu' }), []);
});

test('ux: toastSpec: a tone icon, the text beside it, a stripe; the old toast is unchanged', () => {
  const t = toastSpec({ text: 'Saved', tone: 'ok' });
  const ops = layout(t, { W: 1024, H: 128, kind: 'toast', measure });
  assert.deepEqual(
    ops.map((o) => o.t),
    ['rect', 'icon', 'text'],
  );
  assert.equal(ops[0].fill, T.TONE.ok.fg);
  assert.equal(ops[1].name, 'check');
  assert.equal(
    layout(toastSpec({ text: 'x', tone: 'err', sym: 'warn' }), {
      W: 1024,
      H: 128,
      kind: 'toast',
      measure,
    })[1].name,
    'warn',
  );
  const old = layout(
    { variant: 'toast', title: 'Saved' },
    { W: 1024, H: 128, kind: 'toast', measure },
  );
  assert.deepEqual(
    old.map((o) => o.t),
    ['text'],
  );
});

test('ux: arm / busy buttons: the armed look is the danger style with the short word; the owners keep the state machines', () => {
  const b = armBtn({ id: 'del', label: 'Delete', style: 'plain' }, 'Delete?');
  assert.deepEqual([b.style, b.label, b.armed], ['danger', 'Delete?', true]);
  assert.equal(busyBtn({ id: 's', label: 'Send' }, 'Sending…').busy, true);
});

test('ux audit: tinyIcon, twoPrimary and contrast are opt-in codes; the old audit is unchanged', () => {
  const two = pg([
    {
      buttons: [
        { id: 'a', label: 'A', style: 'primary' },
        { id: 'b', label: 'B', style: 'primary' },
      ],
    },
  ]);
  const ops = layout(two.spec, { W: 1024, H: 768, kind: 'menu', measure });
  assert.deepEqual(UI_audit(ops, { W: 1024, H: 768, kind: 'menu' }), []);
  assert.ok(
    UI_audit(ops, { W: 1024, H: 768, kind: 'menu', ux: true }).some((p) =>
      /^twoPrimary a \/ b/.test(p),
    ),
  );
  const dis = pg([
    {
      buttons: [
        { id: 'a', label: 'A', style: 'primary' },
        { id: 'b', label: 'B', style: 'primary', disabled: true },
      ],
    },
  ]);
  assert.ok(
    !UI_audit(layout(dis.spec, { W: 1024, H: 768, kind: 'menu', measure }), {
      W: 1024,
      H: 768,
      kind: 'menu',
      ux: true,
    }).some((p) => /twoPrimary/.test(p)),
  );
  const op = {
    t: 'button',
    id: 'i',
    box: { x: 0, y: 0, w: 80, h: 80 },
    iconSize: 20,
    style: 'plain',
    shown: '',
    noText: true,
  };
  assert.ok(UI_audit([op], { W: 1024, kind: 'menu', ux: true }).some((p) => /^tinyIcon i/.test(p)));
  assert.deepEqual(UI_audit([{ ...op, iconSize: 40 }], { W: 1024, kind: 'menu', ux: true }), []);
});

test('ux: contrast of every button style (label on fill) is >= 4.5, the style table equals the painter table, tone colours are readable on the surfaces', () => {
  for (const [name, pair] of Object.entries(T.STYLE_PAIRS))
    assert.ok(
      T.contrast(pair.text, pair.bg) >= 4.5,
      `${name}: ${T.contrast(pair.text, pair.bg).toFixed(2)}`,
    );
  for (const name of Object.keys(T.STYLE_PAIRS)) assert.ok(BTN[name], name + ' is a painted style');
  assert.equal(BTN.sel.text, T.SEL.text);
  for (const [t, v] of Object.entries(T.TONE)) {
    assert.ok(
      T.contrast(v.fg, T.C.surface) >= 4.5,
      `${t} on surface ${T.contrast(v.fg, T.C.surface).toFixed(2)}`,
    );
    assert.ok(
      T.contrast(v.fg, T.C.surface2) >= 4.5,
      `${t} on card ${T.contrast(v.fg, T.C.surface2).toFixed(2)}`,
    );
  }
  assert.ok(
    T.contrast(T.C.textDim, T.C.surface) >= 4.5 && T.contrast(T.C.textDim, T.C.surface2) >= 4.5,
    'meta text',
  );
  assert.ok(T.contrast(T.SEL.text, T.SEL.fill) >= 4.5);
});
