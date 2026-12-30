import { GKIND, GW, LONG, STEPS_GLASS, galleryState } from './gallery.js';
import { items } from '../kernel/points.js';
import { fit } from '../ui/audit.js';
import * as T from '../ui/theme.js';
import { page as UIPage } from '../ui/ui.js';
import {
  armBtn,
  busyBtn,
  card,
  chip as UIChip,
  field as UIField,
  helpRows,
  iconBtn,
  navRow,
  pill as UIPill,
  progress,
  segmented,
  sliderBtn,
  sliderText,
  stepper,
  steps as UISteps,
  switchBtn,
  tabs,
  tile as UITile,
} from '../ui/widgets.js';

// ---- the pages -------------------------------------------------------------------------------------------------------------------------------
const swc = (st, long) => [
  switchBtn('gx-sw-motion', long ? LONG : 'Motion', st.sw.motion, {
    sub: long ? LONG : 'Smooth movement',
    sym: 'motion',
    data: long,
  }),
  switchBtn('gx-sw-haptics', 'Haptics', st.sw.haptics, { sub: 'Pulses on hover', sym: 'hand' }),
  switchBtn('gx-sw-lock', 'Locked', st.sw.lock, { sym: 'lock', disabled: true }),
];

function pageSwitches(st, { long } = {}) {
  return {
    kind: GKIND,
    title: 'Switch and slider',
    sub: 'drag a bar, press a switch',
    sym: 'tune',
    chip: { text: 'on', colour: T.TONE.ok.fg },
    sections: [
      { cells: [swc(st, long)[0]], h: 'big' },
      { cells: [swc(st, long)[1]], h: 'big' },
      { cells: [swc(st, long)[2]], h: 'big' },
      {
        cells: [
          sliderBtn('gx-glass', long ? LONG : 'Glass', st.glass, {
            steps: STEPS_GLASS,
            def: 0.7,
            valueText: sliderText(st.glass, { unit: '%' }),
            ux: true,
            data: long,
          }),
        ],
        h: 'big',
      },
      {
        cells: [
          sliderBtn('gx-hue', 'Hue', st.hue, {
            grad: [
              [0, '#ff3b30'],
              [0.25, '#ffcc00'],
              [0.5, '#34c759'],
              [0.75, '#0a84ff'],
              [1, '#bf5af2'],
            ],
            thumb: '#34c759',
          }),
        ],
        h: 'big',
      },
      {
        cells: [
          sliderBtn('gx-off', 'Disabled', 0.5, { valueText: '50%', ux: true, disabled: true }),
        ],
        h: 'big',
      },
    ],
  };
}

function pageChoices(st, { long } = {}) {
  const seg3 = segmented(
    'gx-seg',
    [
      { key: 'ray', label: 'Ray', sym: 'ray' },
      { key: 'gravity', label: 'Gravity', sym: 'gravity' },
      { key: 'alyx', label: long ? LONG : 'Alyx', sym: 'alyx' },
    ],
    st.seg,
  );
  const seg4 = segmented(
    'gx-segi',
    [
      { key: 'front', sym: 'cube', label: 'Front' },
      { key: 'left', sym: 'back', label: 'Left' },
      { key: 'right', sym: 'next', label: 'Right' },
      { key: 'up', sym: 'up', label: 'Up' },
    ],
    st.segi,
  );
  return {
    kind: GKIND,
    title: 'Choices',
    sub: 'exclusive and multiple',
    sym: 'select',
    sections: [
      { text: 'Segmented', role: 'tag' },
      { cells: seg3, gap: 8 },
      { cells: seg4 },
      { text: 'Tabs', role: 'tag' },
      {
        cells: tabs(
          'gx-tab',
          [
            { key: 'all', label: 'All' },
            { key: 'run', label: 'Running' },
            { key: 'done', label: 'Done' },
          ],
          st.tab,
          { counts: { all: 15, run: 4 } },
        ),
        gap: 8,
      },
      { text: 'Chips', role: 'tag' },
      {
        chips: [
          UIChip('gx-chip-a', long ? LONG : 'box1-gpu', {
            on: st.chips.a,
            dot: '#4aa3ff',
            data: long,
          }),
          UIChip('gx-chip-b', 'box2', { on: st.chips.b, dot: '#a3d65c' }),
          UIChip('gx-chip-c', 'Debug', { on: st.chips.c, sym: 'debug' }),
        ],
      },
      { text: 'Stepper', role: 'tag' },
      { cells: stepper('gx-step', 'Points', String(st.step)) },
    ],
  };
}

function pageButtons(st, { long } = {}) {
  const armed = st.armed && st.armed.until > Date.now();
  const del = iconBtn('gx-del-i', 'trash', { tip: 'Delete' });
  const busy = st.busyUntil > Date.now();
  return {
    kind: GKIND,
    title: 'Buttons and tiles',
    sub: 'states: normal, selected, disabled, busy, armed',
    sym: 'cube',
    sections: [
      {
        cells: [
          iconBtn('gx-ic-1', 'help', { tip: 'Help' }),
          iconBtn('gx-ic-2', 'more', { tip: 'More' }),
          iconBtn('gx-ic-3', 'people', { tip: 'Agents', badge: 3 }),
          iconBtn('gx-ic-4', 'lock', { tip: 'Locked', disabled: true }),
          del,
        ],
        square: true,
        cols: 5,
      },
      {
        cells: [
          UITile('gx-tile-t1', 'room', 'Room', { on: st.tile === 't1' }),
          UITile('gx-tile-t2', 'layers', 'Layers', { on: st.tile === 't2', sub: '2 layers' }),
          UITile('gx-tile-t3', 'eye', long ? LONG : 'Views', { on: st.tile === 't3', data: long }),
        ],
        cols: 3,
      },
      {
        cells: [
          navRow('gx-nav-room', {
            sym: 'room',
            title: 'Room',
            sub: 'Studio · aligned 2.5 cm',
            pill: { text: 'ok', tone: 'ok' },
          }),
        ],
        h: 'big',
      },
      {
        cells: [
          navRow('gx-nav-warn', {
            sym: 'cube',
            title: long ? LONG : 'Objects',
            sub: 'not aligned',
            pill: { text: 'poor', tone: 'err' },
            data: long,
          }),
        ],
        h: 'big',
      },
      {
        buttons: [
          { id: 'gx-go', label: 'Align', style: 'primary', sym: 'target' },
          {
            id: 'gx-del',
            ...(armed
              ? armBtn({ label: 'Delete' }, 'Delete?')
              : { label: 'Delete', sym: 'trash', style: 'plain' }),
          },
          {
            id: 'gx-send',
            ...(busy
              ? busyBtn({ label: 'Send' }, 'Sending…')
              : { label: 'Send', sym: 'send', style: 'plain' }),
          },
          { id: 'gx-dis', label: 'Off', disabled: true, style: 'plain' },
        ],
      },
    ],
  };
}

function pageLists(st, { long } = {}) {
  const t = (n) => ({ id: `gx-row-${n}`, selected: st.row === n });
  return {
    kind: GKIND,
    title: 'Lists and cards',
    sub: 'the whole row is the button',
    sym: 'layers',
    sections: [
      {
        list: [
          {
            ...t('r1'),
            text: long ? LONG : 'Stair corner',
            sub: 'frame point',
            sym: 'point',
            pill: { text: 'set', tone: 'ok' },
          },
          {
            ...t('r2'),
            text: 'Shelf rail',
            sub: 'room point',
            sym: 'point',
            pill: { text: 'drift', tone: 'warn' },
            trailing: [iconBtn('gx-x2', 'trash', { tip: 'Remove' })],
          },
          { ...t('r3'), text: 'Mirror', sub: '', sym: 'point' },
        ],
      },
      {
        cards: [
          card('gx-card-1', {
            title: 'shot 7',
            sub: 'AR · 1536 px · 210 KB',
            pill: { text: 'new', tone: 'info' },
            actions: [
              iconBtn('gx-ca', 'check', { tip: 'Attach' }),
              iconBtn('gx-cd', 'trash', { tip: 'Discard' }),
            ],
            sym: 'image',
          }),
          card('gx-card-2', {
            title: long ? LONG : 'moveset 5',
            sub: '20 s · 600 samples',
            on: true,
            sym: 'motion',
            data: long,
          }),
        ],
      },
    ],
  };
}

function pageStatus(st, { long } = {}) {
  const prog = st.busyUntil > Date.now() ? null : 0.45;
  return {
    kind: GKIND,
    title: 'Status and fields',
    sub: 'pills, steps, progress, empty',
    sym: 'info',
    sections: [
      {
        cells: ['ok', 'warn', 'err', 'info', 'idle'].map((t) =>
          UIPill(t === 'err' ? 'error' : t, t),
        ),
        gap: 8,
      },
      { steps: UISteps(4, 2, { current: 2 }) },
      { cells: [progress('gx-p1', 0.45, { label: 'Upload' })], h: 'compact' },
      {
        cells: [
          {
            ...progress('gx-p2', prog, { label: long ? LONG : 'Working…', tone: 'info' }),
            data: long,
          },
        ],
        h: 'compact',
      },
      {
        field: {
          ...UIField('gx-field', { value: st.field, placeholder: 'Name this point' }),
          trailing: [
            iconBtn('gx-clear', 'close', { tip: 'Clear' }),
            iconBtn('gx-mic', 'mic', { tip: 'Speak' }),
          ],
        },
      },
      {
        more: {
          id: 'gx-more',
          open: st.more,
          sections: [
            { text: 'Rare actions live here, hidden until asked for.', role: 'meta', maxLines: 2 },
          ],
        },
      },
    ],
  };
}

function pageEmpty() {
  return {
    kind: GKIND,
    title: 'Empty state',
    sub: 'nothing to show yet',
    sym: 'shot',
    sections: [
      {
        empty: {
          sym: 'shot',
          title: 'No screenshots',
          text: 'Take one with Debug > Shot.',
          action: { id: 'gx-empty-go', label: 'Take a shot', style: 'primary', sym: 'shot' },
        },
      },
    ],
  };
}

function pageHelp() {
  return {
    kind: GKIND,
    title: 'Help card',
    sub: 'controller glyphs',
    sym: 'help',
    headerButtons: [
      { id: 'gx-hback', sym: 'back', tip: 'Back' },
      { id: 'gx-hclose', sym: 'close', tip: 'Close' },
    ],
    sections: [
      {
        help: helpRows([
          { glyph: 'btn-trigger', text: 'Press a control, drag a bar' },
          { glyph: 'btn-grip', text: 'Grab and move the panel' },
          { glyph: 'btn-stick', text: 'Distance and turn while holding' },
          { glyph: 'btn-stickclick', text: 'Toggle the menu' },
          { glyph: 'btn-ax', text: 'Hold to talk' },
          { glyph: 'btn-by', text: 'Back; hold to recentre' },
        ]),
      },
    ],
  };
}

// the pages in the order of the gallery; each is `fitted`: its height is what its sections need
export const PAGES = [
  ['switches', pageSwitches],
  ['choices', pageChoices],
  ['buttons', pageButtons],
  ['lists', pageLists],
  ['status', pageStatus],
  ['empty', pageEmpty],
  ['help', pageHelp],
];

// def -> {spec, H, h, overflow}: lays the page out once at a tall height to learn the size it needs, then at that height
export function fitPage(def, measure) {
  const probe = UIPage({ ...def, H: 4000, measure });
  const H = Math.max(520, Math.ceil((probe.used + T.PAD + 8) / 8) * 8);
  const r = UIPage({ ...def, H, measure });
  return { spec: r.spec, H, h: Math.round(((GW * H) / T.LW) * 1000) / 1000, overflow: r.overflow };
}

// ---- other plugins: pages (the point xr.gallery) and fit cases (xr.fit_cases) ----------------------------------------------------------------
// what stands in for a plugin page that threw or answered no page: it says so where the page would be
const failedPage = (title, id) => ({
  kind: GKIND,
  title,
  sub: id,
  sym: 'help',
  sections: [{ empty: { sym: 'help', title: 'No page', text: 'This page could not be drawn.' } }],
});

function pluginPage(it, st, measure, long) {
  const title = String(it.label || it.id);
  try {
    const def = it.page(st, measure, long);
    // a promise is no answer; a rejected one must not reach the console
    if (def && typeof def.then === 'function') def.then(null, () => {});
    else if (def && Array.isArray(def.sections))
      return fitPage({ title, ...def, kind: GKIND }, measure);
  } catch {
    /* the stand-in below */
  }
  return fitPage(failedPage(title, it.id), measure);
}

function pluginPages(st, measure, long) {
  const own = new Set(PAGES.map((p) => p[0]));
  return items('xr.gallery')
    .filter((it) => it && typeof it.page === 'function' && !own.has(it.id))
    .map((it) => ({
      id: `xr-gallery-${it.id}`,
      name: it.id,
      kind: GKIND,
      w: GW,
      ...pluginPage(it, st, measure, long),
    }));
}

// [{id, problems}] of the other plugins' fit cases, laid out with the fonts of this browser
export function pluginFitCases(measure) {
  return items('xr.fit_cases').map((c) => {
    try {
      let problems;
      if (typeof c.check === 'function') problems = c.check(measure);
      else {
        const H = c.H || Math.round((T.LW * c.h) / c.w);
        problems = fit(c.spec(measure), { H, kind: c.kind, measure });
      }
      return { id: c.id, problems: Array.isArray(problems) ? problems : ['no answer'] };
    } catch (e) {
      return { id: c.id, problems: ['threw: ' + ((e && e.message) || e)] };
    }
  });
}

export function galleryPages(st = galleryState(), { measure, long = false } = {}) {
  const own = PAGES.map(([name, build]) => ({
    id: `xr-gallery-${name}`,
    name,
    kind: GKIND,
    w: GW,
    ...fitPage(build(st, { long }), measure),
  }));
  return [...own, ...pluginPages(st, measure, long)];
}
