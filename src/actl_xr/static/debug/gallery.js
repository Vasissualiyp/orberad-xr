import * as T from '../ui/theme.js';
import { page as UIPage } from '../ui/ui.js';
import {
  card,
  chip as UIChip,
  field as UIField,
  iconBtn,
  navRow,
  pill as UIPill,
  progress,
  segmented,
  sliderBtn,
  sliderValue,
  stepper,
  steps as UISteps,
  switchBtn,
  tabs,
  tile as UITile,
} from '../ui/widgets.js';
import { zoomNow } from '../ui/zoom.js';

export const GKIND = 'gallery';

export const GW = 0.8; // panel width (m) of every gallery page

export const LONG = 'Wmwmwmwm-'.repeat(8).slice(0, 64);

// ---- state (a plain object: the pages are a pure function of it) ------------------------------------------------------------------------
export function galleryState() {
  return {
    sw: { motion: true, haptics: false, lock: true },
    glass: 0.7,
    hue: 0.3,
    seg: 'ray',
    segi: 'left',
    tab: 'all',
    chips: { a: true, b: false, c: false },
    step: 3,
    tile: 't2',
    nav: null,
    row: 'r2',
    armed: null,
    deleted: 0,
    busyUntil: 0,
    sent: 0,
    more: false,
    field: 'report',
    refused: 0,
    calls: [],
    pressed: [],
  };
}

export const STEPS_GLASS = 10;

const num = (v) => Math.max(0, Math.min(10, v));

// the press of a gallery control: mutates `st`, returns {arm?: {id, until}, busy?: id, redraw: true} (the mount runs the overlays)
export function galleryPress(st, id, now = Date.now(), live = null) {
  st.pressed.push(id);
  if (st.pressed.length > 50) st.pressed.shift();
  const b = live && live.find((x) => x.id === id);
  if (b && b.disabled) {
    st.refused++;
    return { redraw: false, refused: true };
  }
  let m;
  const out = { redraw: true };
  if ((m = /^gx-sw-(\w+)$/.exec(id)) && m[1] in st.sw) st.sw[m[1]] = !st.sw[m[1]];
  else if ((m = /^gx-seg-(\w+)$/.exec(id))) st.seg = m[1];
  else if ((m = /^gx-segi-(\w+)$/.exec(id))) st.segi = m[1];
  else if ((m = /^gx-tab-(\w+)$/.exec(id))) st.tab = m[1];
  else if ((m = /^gx-chip-(\w+)$/.exec(id)) && m[1] in st.chips) st.chips[m[1]] = !st.chips[m[1]];
  else if (id === 'gx-step-dec') st.step = num(st.step - 1);
  else if (id === 'gx-step-inc') st.step = num(st.step + 1);
  else if ((m = /^gx-tile-(\w+)$/.exec(id))) st.tile = m[1];
  else if ((m = /^gx-nav-(\w+)$/.exec(id))) st.nav = m[1];
  else if ((m = /^gx-row-(\w+)$/.exec(id))) st.row = m[1];
  else if (id === 'gx-more') st.more = !st.more;
  else if (id === 'gx-clear') st.field = '';
  else if (id === 'gx-del') {
    if (st.armed && st.armed.until > now) {
      st.deleted++;
      st.armed = null;
      out.arm = { id, until: 0 };
    } else {
      st.armed = { id, until: now + T.MOTION.arm };
      out.arm = st.armed;
    }
  } else if (id === 'gx-send') {
    st.busyUntil = now + 1500;
    st.sent++;
    out.busy = id;
  } else out.redraw = false;
  return out;
}

// the drag of a bar: phase start|move|end|abort at panel-x `x` over the button's box; `end` is the one call (st.calls)
export function gallerySlide(st, id, box, x, phase) {
  const key = id === 'gx-glass' ? 'glass' : id === 'gx-hue' ? 'hue' : null;
  if (!key) return false;
  const steps = id === 'gx-glass' ? STEPS_GLASS : 0;
  const v = sliderValue(box, true, x, steps || undefined);
  if (phase === 'abort') return false;
  st[key] = v;
  if (phase === 'end') st.calls.push({ id, value: Math.round(v * 1000) / 1000 });
  return true;
}

// what the slider code needs from `sliderAt` for the glass bar (detents every step)
export function sliderInfo(id, box) {
  return id === 'gx-glass'
    ? { steps: STEPS_GLASS, valueAt: (x) => sliderValue(box, true, x) }
    : id === 'gx-hue'
      ? true
      : null;
}

// ---- the fit cases: one atomic case per widget so that zoom 0.5 .. 3 stays clean (a zoom-3 panel shows only one or two controls) ----------------
// [name, sections(st, zoom), maxZoom]: the widgets that cannot fit a 341-unit-wide page (zoom 3) are checked up to their own limit
const ATOMS = [
  [
    'switch',
    (st) => [
      { cells: [switchBtn('a-sw', 'Motion', true, { sub: 'Smooth', sym: 'motion' })], h: 'big' },
    ],
  ],
  [
    'switch-off',
    (st) => [
      { cells: [switchBtn('a-sw', 'Haptics', false, { sym: 'hand', disabled: true })], h: 'big' },
    ],
  ],
  [
    'slider',
    (st, z) => [
      {
        cells: [
          sliderBtn('a-sl', z > 1.5 ? '' : 'Glass', 0.7, {
            steps: 10,
            def: 0.7,
            valueText: '70%',
            ux: true,
          }),
        ],
        h: 'big',
      },
    ],
  ],
  [
    'slider-grad',
    (st) => [
      {
        cells: [
          sliderBtn('a-sg', 'Hue', 0.3, {
            grad: [
              [0, '#ff3b30'],
              [1, '#bf5af2'],
            ],
          }),
        ],
        h: 'big',
      },
    ],
  ],
  [
    'segmented',
    (st) => [
      {
        cells: segmented(
          'a-seg',
          [
            { key: 'a', label: 'Ray', sym: 'ray' },
            { key: 'b', label: 'Gravity', sym: 'gravity' },
            { key: 'c', label: 'Alyx', sym: 'alyx' },
          ],
          'b',
        ),
      },
    ],
  ],
  [
    'segmented-9',
    (st, z) => [
      {
        cells: segmented(
          'a-seg',
          ['One', 'Two', 'Three', 'Four', 'Five', 'Six']
            .slice(0, z > 2 ? 2 : 6)
            .map((l, i) => ({ key: 'k' + i, label: l + ' option' })),
          'k0',
        ),
      },
    ],
  ],
  ['stepper', (st, z) => [{ cells: stepper('a-st', z > 1.5 ? '' : 'Points', '3') }]],
  [
    'icon',
    (st) => [
      {
        cells: [
          iconBtn('a-i1', 'help', { tip: 'Help' }),
          iconBtn('a-i2', 'people', { badge: 3, tip: 'x' }),
        ],
        square: true,
        cols: 2,
      },
    ],
  ],
  [
    'tile',
    (st) => [
      { cells: [UITile('a-t', 'layers', 'Layers', { on: true, sub: '2 layers' })], cols: 1 },
    ],
  ],
  [
    'tabs',
    (st) => [
      {
        cells: tabs(
          'a-tab',
          [
            { key: 'a', label: 'All' },
            { key: 'b', label: 'Run' },
          ],
          'a',
          { counts: { a: 15 } },
        ),
      },
    ],
  ],
  [
    'navrow',
    (st) => [
      {
        cells: [
          navRow('a-nav', {
            sym: 'room',
            title: 'Room',
            sub: 'aligned 2.5 cm',
            pill: { text: 'ok', tone: 'ok' },
          }),
        ],
        h: 'big',
      },
    ],
  ],
  [
    'chips',
    (st) => [
      {
        chips: [
          UIChip('a-c1', 'box1-gpu', { on: true, dot: '#4aa3ff' }),
          UIChip('a-c2', 'Debug', { sym: 'debug' }),
        ],
      },
    ],
  ],
  ['pills', (st) => [{ cells: [UIPill('ok', 'ok'), UIPill('error', 'err')] }]],
  ['steps', (st) => [{ steps: UISteps(4, 2, { current: 2 }) }]],
  ['progress', (st) => [{ cells: [progress('a-p', 0.45, { label: 'Upload' })], h: 'compact' }]],
  [
    'field',
    (st) => [
      {
        field: {
          ...UIField('a-f', { value: 'report', placeholder: 'Name' }),
          trailing: [iconBtn('a-fx', 'close', { tip: 'Clear' })],
        },
      },
    ],
  ],
  ['empty', (st) => [{ empty: { sym: 'shot', title: 'Nothing here', text: 'Nothing yet.' } }]],
  ['more', (st) => [{ more: { id: 'a-more', open: false, sections: [] } }]],
  [
    'rows',
    (st) => [
      {
        list: [
          {
            id: 'a-r1',
            text: 'Lamp hook',
            sub: 'point',
            sym: 'point',
            pill: { text: 'set', tone: 'ok' },
            trailing: [iconBtn('a-rx', 'trash', { tip: 'x' })],
          },
        ],
      },
    ],
  ],
  [
    'card',
    (st) => [
      {
        cards: [
          card('a-card', {
            title: 'shot 7',
            sub: '210 KB',
            pill: { text: 'new', tone: 'info' },
            actions: [iconBtn('a-ca', 'check', { tip: 'x' })],
          }),
        ],
      },
    ],
  ],
  ['header-buttons', (st) => [{ text: 'Header buttons', role: 'meta', maxLines: 1 }], 2],
];

// {id, kind, w, h, H, spec()}: tall enough (H 1536 = 1.2 m) that one atom fits at zoom 3
const ATOM_H = 1536;

export const FIT_CASES = ATOMS.map(([name, secs, maxZoom]) => ({
  maxZoom: maxZoom || 3,
  id: `gallery-${name}`,
  kind: GKIND,
  w: GW,
  h: (GW * ATOM_H) / T.LW,
  H: ATOM_H,
  spec: () =>
    UIPage({
      kind: GKIND,
      title: 'Gallery',
      sub: name,
      sym: 'cube',
      sections: secs(galleryState(), zoomNow()),
      H: ATOM_H,
      ...(name === 'header-buttons'
        ? {
            headerButtons: [
              { id: 'h1', sym: 'help', tip: 'Help' },
              { id: 'h2', sym: 'close', tip: 'Close' },
            ],
          }
        : {}),
    }).spec,
}));

// the same atoms with a 64-character label where one fits (zoom 1 and 0.5 only: a long name has no room at zoom 3 by design)
export const LONG_CASES = [
  {
    id: 'gallery-long-switch',
    kind: GKIND,
    w: GW,
    h: 0.8,
    spec: () =>
      UIPage({
        kind: GKIND,
        title: 'Gallery',
        sections: [
          {
            cells: [switchBtn('l-sw', LONG, true, { sub: LONG, sym: 'motion', data: true })],
            h: 'big',
          },
        ],
      }).spec,
  },
  {
    id: 'gallery-long-nav',
    kind: GKIND,
    w: GW,
    h: 0.8,
    spec: () =>
      UIPage({
        kind: GKIND,
        title: 'Gallery',
        sections: [
          {
            cells: [
              navRow('l-n', {
                sym: 'room',
                title: LONG,
                sub: LONG,
                pill: { text: LONG.slice(0, 20), tone: 'warn' },
                data: true,
              }),
            ],
            h: 'big',
          },
        ],
      }).spec,
  },
  {
    id: 'gallery-long-chips',
    kind: GKIND,
    w: GW,
    h: 0.8,
    spec: () =>
      UIPage({
        kind: GKIND,
        title: 'Gallery',
        sections: [
          { chips: [UIChip('l-c', LONG, { on: true, data: true }), UIChip('l-d', 'short')] },
        ],
      }).spec,
  },
  {
    id: 'gallery-long-rows',
    kind: GKIND,
    w: GW,
    h: 0.8,
    spec: () =>
      UIPage({
        kind: GKIND,
        title: 'Gallery',
        sections: [
          {
            list: [
              {
                id: 'l-r',
                text: LONG,
                sub: LONG,
                sym: 'point',
                pill: { text: 'drift', tone: 'warn' },
                trailing: [iconBtn('l-x', 'trash', { tip: 'x' })],
              },
            ],
          },
        ],
      }).spec,
  },
];
