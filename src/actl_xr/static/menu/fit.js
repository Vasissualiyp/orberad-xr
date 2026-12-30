import { debugSpec } from './debug.js';
import { MENU_H, MENU_W, fitCase, hUnits, menuSpec } from './menu.js';
import { SETS_CFG, SHOTS_CFG, setsSpec } from './movesets.js';
import { TUNE_H, topicsPage, tuneSpec, tuneSubs } from './tuning.js';
import { roomState } from '../rooms/prompt.js';
import { KEYS, PAGES, TUNE } from '../tuning/tune.js';
import { audit, fit } from '../ui/audit.js';
import { row } from '../ui/place.js';
import * as T from '../ui/theme.js';
import { layout, page as UIPage } from '../ui/ui.js';
import { chip as UIChip, toastSpec as UIToastSpec } from '../ui/widgets.js';

// ---- the id table (tests/js/menu-ids.test.mjs): every id a panel drew before still dispatches ----
// kept: drawn on the page; retired: no longer drawn but the press handler still accepts it with its old meaning; added: newer ids
export const ID_TABLE = {
  'xr-menu': {
    kept: [
      'recenter',
      'bring',
      'motion',
      'debug',
      'hide',
      'page-room',
      'exit',
      'side-here',
      'side-front',
      'side-left',
      'side-right',
      'side-behind',
      'side-up',
    ],
    retired: ['aim', 'glass', 'wrist'],
    added: ['help', 'aim-ray', 'aim-gravity', 'aim-alyx', 'glass-bar', 'wrist-left', 'wrist-right'],
  },
  'xr-debug': {
    kept: ['up', 'down', 'clear', 'mark', 'close', 'tuning', 'record', 'sets', 'shot', 'bare'],
    retired: [],
    added: ['log', 'shots', 'report', 'report-row', 'tools'],
  },
  'xr-tuning': {
    kept: ['prev', 'next', 'resetAll', 'copy', 'close'],
    perKey: ['dec', 'inc', 'reset'],
    retired: ['seg:0', 'seg:9'],
    added: ['bar', 'topics', 'topic-N', 'log', 'sets', 'shots', 'report'],
  },
  // the sibling's tab keeps its old id `other`; the panel's own tab is `sets` / `shots` (a press of an id for a tab that is not drawn, `shots` on
  // Movesets or `sets` on Screenshots, opens the sibling too)
  'xr-movesets': {
    kept: ['other', 'close'],
    perItem: ['name:', 'attach:', 'discard:'],
    paged: ['prev', 'next'],
    retired: ['shots'],
    added: ['log', 'tuning', 'sets', 'report'],
  },
  'xr-shots': {
    kept: ['other', 'close'],
    perItem: ['name:', 'attach:', 'discard:'],
    paged: ['prev', 'next'],
    retired: ['sets'],
    added: ['log', 'tuning', 'shots', 'report'],
  },
  'xr-room-prompt': { kept: ['calibrate', 'later'], retired: [], added: [] },
  'xr-exit': { kept: ['exit'], retired: [], added: [] },
};

// ---- FIT_CASES (tests/js/fit-menu.test.mjs): the worst strings of every page of this module ------------------------------------------------
const LONGNAME = 'Wmwmwmwm-'.repeat(8).slice(0, 64);

const longRoom = (state) =>
  roomState(
    state === 'none'
      ? null
      : { name: LONGNAME, calib: { points: state === 'uncal' ? [] : [1, 2, 3] } },
    state === 'aligned' ? 'ok' : 'unaligned',
  );

const menuCases = [];

for (const aim of ['ray', 'gravity', 'alyx']) {
  for (const wrist of ['left', 'right']) {
    for (const motion of [true, false]) {
      for (const rs of ['none', 'uncal', 'unaligned', 'aligned']) {
        const r = longRoom(rs);
        menuCases.push(
          fitCase(
            `menu-${aim}-${wrist}-${motion ? 'motion' : 'still'}-${rs}`,
            'menu',
            MENU_W.base,
            MENU_H,
            (measure) =>
              menuSpec(
                {
                  mode: 'ar',
                  aim,
                  wrist,
                  motion,
                  side: 'behind',
                  glass: 100,
                  debugOn: true,
                  room: { label: r.label, accent: r.accent },
                  lite: true,
                  ro: true,
                  notice: motion ? null : 'No controllers or hands detected',
                },
                measure,
              ),
          ),
        );
      }
    }
  }
}

menuCases.push(
  ...['ray', 'gravity', 'alyx'].map((aim) =>
    fitCase('menu-help-' + aim, 'menu', MENU_W.base, MENU_H, (measure) =>
      menuSpec({ mode: 'ar', aim, wrist: 'right', help: true }, measure),
    ),
  ),
);

const logLine =
  'frame gap 1525 ms after: panel xr-menu paint with a very long suffix that goes on and on and on and on and on and on and on'.padEnd(
    160,
    '.',
  );

const sampleInfo = {
  build: 'ab12cd3',
  mode: 'ar',
  lite: true,
  reduced: true,
  stats: {
    p95ms: 22.5,
    workP95: 11.2,
    fpsAvg: 59,
    drawCalls: 123,
    triangles: 1234567,
    textures: 33,
  },
  fleet: { agents: 120, groups: 14, projects: 6, labels: 140 },
  panels: Array.from({ length: 6 }, (_, i) => ({
    id: 'q-abcdef' + i,
    px: [2304, 2880],
    paints: 123,
  })),
  inputs: [
    {
      handedness: 'left',
      mode: 'tracked-pointer',
      buttons: 7,
      axes: 4,
      profiles: ['oculus-touch-v3', 'generic-trigger-squeeze-thumbstick'],
      pressed: ['trigger', 'squeeze'],
    },
    { handedness: 'right', hand: true, buttons: 7, axes: 4, profiles: ['oculus-hand'] },
  ],
};

const tuneCases = [];

for (const p of PAGES) {
  const subs = tuneSubs(p, undefined).length;
  for (let s = 0; s < Math.max(subs, 3); s++) {
    // the sub-screen count depends on the real measure: a few extra indexes are clamped
    const allMax = Object.fromEntries(
      KEYS.filter((k) => TUNE[k].page === p).map((k) => [k, TUNE[k].max]),
    );
    tuneCases.push({
      id: `tuning-${p}-${s}`,
      kind: 'tuning',
      w: 1.0,
      h: 0.8,
      check: (measure) => {
        const t = tuneSpec(p, allMax, s, measure, s === 1, { sets: 12, shots: 3 });
        return fit(t.spec, { H: TUNE_H, kind: 'tuning', measure, ux: true });
      },
    });
  }
}

tuneCases.push(
  ...[0, 5, 23].map((cur) => ({
    id: 'tuning-topics-' + cur,
    kind: 'tuning',
    w: 1.0,
    h: 0.8,
    check: (measure) =>
      fit(
        topicsPage(
          Object.fromEntries(KEYS.map((k) => [k, TUNE[k].max])),
          cur,
          { sets: 12, shots: 3 },
          measure,
        ).spec,
        { H: TUNE_H, kind: 'tuning', measure, ux: true },
      ),
  })),
);

const sixty = (i) => ({
  id: 'm' + i,
  name: 'moveset ' + i + ' ' + 'x'.repeat(60),
  attach: i % 2 === 0,
  sent: i === 3,
  dur: 59000,
  n: 1234,
  bytes: 9999,
  at: 1,
  marks: [1, 2],
  meta: { aim: 'gravity' },
  w: 1280,
  h: 720,
});

export const FIT_CASES = [
  ...menuCases,
  fitCase('debug-rec-shot-400', 'debug', 1.0, 0.8, (measure) =>
    debugSpec(
      {
        info: sampleInfo,
        all: Array.from({ length: 400 }, () => logLine),
        scroll: 0,
        summary: 'no input',
        rec: { active: true, elapsed: 59000, count: 12 },
        shot: { left: 10, count: 3 },
      },
      measure,
    ),
  ),
  fitCase('debug-empty', 'debug', 1.0, 0.8, (measure) =>
    debugSpec({ info: {}, all: [], summary: '2 slots' }, measure),
  ),
  ...tuneCases,
  fitCase('sets-five-long', 'movesets', 1.0, 0.8, (measure) =>
    setsSpec(
      {
        all: Array.from({ length: 7 }, (_, i) => sixty(i)),
        page: 0,
        naming: 'm1',
        note: 'Named "' + 'x'.repeat(60) + '"',
        counts: { sets: 12, shots: 3 },
      },
      SETS_CFG,
      measure,
    ),
  ),
  fitCase('sets-armed', 'movesets', 1.0, 0.8, (measure) =>
    setsSpec(
      {
        all: Array.from({ length: 7 }, (_, i) => sixty(i)),
        page: 1,
        arm: 'm4',
        counts: { sets: 12, shots: 3 },
      },
      SETS_CFG,
      measure,
    ),
  ),
  fitCase('shots-five-long', 'shots', 1.0, 0.8, (measure) =>
    setsSpec(
      {
        all: Array.from({ length: 7 }, (_, i) => sixty(i)),
        page: 0,
        counts: { sets: 12, shots: 3 },
      },
      SHOTS_CFG,
      measure,
    ),
  ),
  fitCase('sets-empty', 'movesets', 1.0, 0.8, (measure) =>
    setsSpec({ all: [], page: 0 }, SETS_CFG, measure),
  ),
  fitCase('shots-empty', 'shots', 1.0, 0.8, (measure) =>
    setsSpec({ all: [], page: 0, counts: { sets: 12, shots: 0 } }, SHOTS_CFG, measure),
  ),
];

// ---- the small panels ctl/ owns: toasts, the room prompt and the wrist Exit pill ---------------------------------------------------------
// the tone of a one-line toast, guessed from its words (the owners call toast(text)): err / ok / warn, else info
export function toneOfText(text) {
  const t = String(text == null ? '' : text);
  if (/fail|error|refus|cannot|can't|denied|unavailable|lost|not found|no input/i.test(t))
    return 'err';
  if (/too short|nothing|voice is off|limit|stays|not /i.test(t)) return 'warn';
  if (/saved|done|copied|sent|aligned|attached|started|discarded|named/i.test(t)) return 'ok';
  return 'info';
}

// A single toast is one pill with its tone's icon and an accent stripe (ui widgets toastSpec); up to three queued ones stay plain lines (title, sub,
// banner), each fitted to the strip (toastOps).
export function toastSpec(lines = [], opts = {}) {
  const l = (lines || []).map(String);
  if (l.length === 1 && opts.plain !== true)
    return UIToastSpec({ text: l[0], tone: opts.tone || toneOfText(l[0]) });
  return {
    variant: 'toast',
    title: l[0] || '',
    sub: l[1] || '',
    chip: null,
    rows: [],
    prompt: null,
    draft: '',
    noDraft: true,
    frame: 'plain',
    buttons: [],
    banner: l[2] || null,
  };
}

// the strip under a held panel: what the lock buttons do and which one is down, as chips with the controller glyphs
// (kind toast, 0.8 x 0.12 m, not a panel to resize). The chips are not buttons (static): the state word, then Upright (Y/B) and Facing (X/A),
// the one that is down shown selected.
const LOCK_H = hUnits(0.8, 0.12);

export function lockHintState(lk = {}, full = true) {
  return !full
    ? 'Panel turns about the vertical only'
    : lk.y && lk.t
      ? 'Locked: position only'
      : lk.t
        ? 'Locked: upright'
        : lk.y
          ? 'Locked: facing'
          : 'Panel follows the controller';
}

export function lockHintSpec(lk = {}, full = true, measure) {
  const mk = (id, label, o = {}) => ({ ...UIChip(id, label, o), static: true });
  const state = mk('lock-state', lockHintState(lk, full), { on: !!(lk.y || lk.t) });
  const btns = full
    ? [
        state,
        mk('lock-upright', 'Upright', { sym: 'btn-by', on: !!lk.t }),
        mk('lock-facing', 'Facing', { sym: 'btn-ax', on: !!lk.y }),
      ]
    : [state];
  const r = row(btns, {
    x: T.PAD,
    y: Math.round((LOCK_H - T.ctrlH('toast', 'std')) / 2),
    w: T.LW - 2 * T.PAD,
    h: T.ctrlH('toast', 'std'),
    measure,
    kind: 'toast',
  });
  return {
    variant: 'toast',
    title: '',
    sub: '',
    banner: null,
    chip: null,
    rows: [],
    prompt: null,
    draft: '',
    noDraft: true,
    frame: 'plain',
    buttons: r.buttons,
  };
}

const ROOM_PROMPT_H = hUnits(0.3, 0.14); // a small two-button panel over the wrist pill

// the small prompt beside the menu: the room's state (`prompt`, with the room's name in it) and [Calibrate now / Align now] [Later]
export function roomPromptSpec(s = {}, measure) {
  const lines = String(s.prompt || '')
    .split('\n')
    .slice(0, 2)
    .map((t, i) => (i ? t : t.replace(/^Room\s+/, '')));
  const unal = s.state === 'uncalibrated' || s.state === 'unaligned';
  return UIPage({
    kind: 'room-prompt',
    H: ROOM_PROMPT_H,
    frame: 'plain',
    measure,
    title: 'Room',
    sym: 'room',
    chip: {
      text: s.state === 'uncalibrated' ? 'not calibrated' : unal ? 'not aligned' : 'aligned',
      colour: unal ? T.TONE.warn.fg : T.TONE.ok.fg,
    },
    sections: lines.map((t) => ({ text: t, role: 'body', maxLines: 1, data: true })),
    footer: {
      buttons: [
        {
          id: 'calibrate',
          label: s.state === 'uncalibrated' ? 'Calibrate now' : 'Align now',
          sym: 'target',
          style: 'primary',
        },
        { id: 'later', label: 'Later' },
      ],
      h: 'std',
    },
  }).spec;
}

// the wrist pill: fixed size by design (a bare panel with one big button)
const EXIT_H = hUnits(0.14, 0.05);

export const exitSpec = () => ({
  bare: true,
  buttons: [
    {
      id: 'exit',
      label: 'Exit',
      sym: 'exit',
      x: 8,
      y: 8,
      w: T.LW - 16,
      h: EXIT_H - 16,
      r: (EXIT_H - 16) / 2,
      style: 'held',
      size: 150,
    },
  ],
});

// the toast variant draws its second and third line at 26 units, two under the toast minimum (28): those two 'small' reports are known
const knownToast = (p) => !/^small toast[12] /.test(p);

export const CTL_CASES = [
  {
    id: 'toast-three-120',
    kind: 'toast',
    w: 0.8,
    h: 0.12,
    check: (measure) => {
      const H = hUnits(0.8, 0.12),
        spec = toastSpec(
          [1, 2, 3].map(
            (i) =>
              'Toast ' +
              i +
              ': ' +
              'the quick brown fox jumps over the lazy dog '.repeat(3).slice(0, 112),
          ),
        );
      return audit(layout(spec, { W: T.LW, H, kind: 'toast', measure }), {
        W: T.LW,
        H,
        kind: 'toast',
      }).filter(knownToast);
    },
  },
  {
    id: 'lock-hint-120',
    kind: 'toast',
    w: 0.8,
    h: 0.12,
    check: (measure) => {
      const H = hUnits(0.8, 0.12);
      return [{}, { y: true }, { t: true }, { y: true, t: true }].flatMap((lk) =>
        [true, false].flatMap((full) =>
          audit(layout(lockHintSpec(lk, full, measure), { W: T.LW, H, kind: 'toast', measure }), {
            W: T.LW,
            H,
            kind: 'toast',
          }).filter(knownToast),
        ),
      );
    },
  },
  {
    id: 'toast-tone-120',
    kind: 'toast',
    w: 0.8,
    h: 0.12,
    check: (measure) => {
      const H = hUnits(0.8, 0.12);
      return ['err', 'ok', 'warn', 'info'].flatMap((tone) => {
        const spec = toastSpec(
          ['Toast: ' + 'the quick brown fox jumps over the lazy dog '.repeat(3).slice(0, 112)],
          { tone },
        );
        return audit(layout(spec, { W: T.LW, H, kind: 'toast', measure }), {
          W: T.LW,
          H,
          kind: 'toast',
        }).filter(knownToast);
      });
    },
  },
  fitCase('room-prompt-unaligned', 'room-prompt', 0.3, 0.14, (measure) =>
    roomPromptSpec({ state: 'unaligned', prompt: longRoom('unaligned').prompt }, measure),
  ),
  fitCase('room-prompt-uncal', 'room-prompt', 0.3, 0.14, (measure) =>
    roomPromptSpec({ state: 'uncalibrated', prompt: longRoom('uncal').prompt }, measure),
  ),
  fitCase('exit-pill', 'exit', 0.14, 0.05, () => exitSpec()),
];
