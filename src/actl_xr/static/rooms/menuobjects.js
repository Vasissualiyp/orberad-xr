import * as Q from '../kernel/quality.js';
import { isKnownKind, kindEntries } from '../kinds/kinds.js';
import { OBJ_KINDS, OBJ_SYM, debugSwitch } from './menupoints.js';
import { H_NOROOM, H_ROOM, T_META, btn, cardOf, hdrBtn, kindText, stChip, sw } from './menuroom.js';
import { dropping, pagedList, withPager } from './menuwiz.js';
import * as T from '../ui/theme.js';
import { page as UIPage } from '../ui/ui.js';
import { busyBtn, iconBtn, segmented } from '../ui/widgets.js';

export function objectsPageSpec({
  room = {},
  st = {},
  lock = false,
  objs = null,
  placing = null,
  tip = false,
  snap = true,
  pageNo = 0,
  debugShown = true,
  measure,
} = {}) {
  const all = Array.isArray(objs) ? objs : Array.isArray(room.objects) ? room.objects : [];
  const list = all.filter((o) => o && isKnownKind(o.kind)); // a kind without its plugin is not shown
  const rows = list.map((o) => ({
    text: `#${o.n}  ${o.kind}${o.ref ? '  ★ reference' : ''}`,
    role: 'body',
    trailing: [
      iconBtn('obj-ref-' + o.id, 'star', {
        tip: o.ref ? 'A reference: press to clear' : 'Make this a reference',
        on: !!o.ref,
        disabled: !!lock,
      }),
      iconBtn('obj-del-' + o.id, 'trash', { tip: 'Remove this object', disabled: !!lock }),
    ],
  }));
  const sections = [
    cardOf('Drop a shape', [
      {
        buttons: OBJ_KINDS.map((k) =>
          btn('obj-' + k, k[0].toUpperCase() + k.slice(1), placing === k ? 'sel' : 'plain', lock, {
            sym: OBJ_SYM[k],
          }),
        ),
        h: 'compact',
      },
      T_META('Pick a kind, then pull the trigger to drop it.', { maxLines: 1, gap: 8 }),
    ]),
    {
      cells: [
        sw('obj-tip', 'Tip', tip, lock, { sym: 'point' }),
        sw('obj-snap', 'Snap', snap, lock, { sym: 'grid', tip: 'Snap to the floor' }),
        btn('obj-clear', 'Remove all', 'plain', lock || !list.length, { sym: 'trash' }),
      ],
      h: 'std',
    },
    rows.length ? { list: rows, h: 'compact' } : T_META('No objects yet.', { maxLines: 1 }),
    ...(list.length ? [debugSwitch(debugShown, lock)] : []),
  ];
  const listAt = 2;
  const def = {
    kind: 'room',
    H: H_ROOM,
    title: 'Objects',
    sub: String(room.name || ''),
    sym: 'cube',
    chip: stChip(st),
    data: { sub: true },
    sections,
    measure,
    headerButtons: [hdrBtn('page-room', 'back', 'Back to Room')],
    footer: { buttons: [btn('page-test', 'Persistence test', 'plain', false, { sym: 'tool' })] },
  };
  let pageInfo = { page: 0, pages: 1 };
  if (rows.length) {
    const pl = pagedList(def, listAt, rows, pageNo, ['obj-prev', 'obj-next']);
    def.sections = withPager(sections, listAt, pl, ['obj-prev', 'obj-next']);
    pageInfo = { page: pl.page, pages: pl.pages };
  }
  const spec = UIPage(def).spec;
  spec.pageInfo = pageInfo;
  return spec;
}

// the persistence test page: three steps (place, restart, check): the restart picker and the table of reference objects with their drift (paged)
export const RESTARTS = ['page', 'browser', 'headset', 'none', 'other'];

export function testPageSpec({
  room = {},
  lock = false,
  di = { rows: [], restart: null },
  w = {},
  pageNo = 0,
  debugShown = true,
  measure,
} = {}) {
  return dropping(3, (drop) =>
    testPageOnce({ room, lock, di, w, pageNo, debugShown, measure, drop }),
  );
}

function testPageOnce({ room, lock, di, w, pageNo, debugShown, measure, drop }) {
  const all = Array.isArray(room.objects) ? room.objects : [];
  const objs = all.filter((o) => o && isKnownKind(o.kind));
  const refs = objs.filter((o) => o && o.ref);
  const byId = new Map((Array.isArray(di.rows) ? di.rows : []).map((r) => [r.id, r]));
  const rows = refs.map((o) => {
    const r = byId.get(o.id);
    const cmN = r && Number.isFinite(Number(r.cm)) ? Number(r.cm) : null;
    const cm = cmN != null ? cmN.toFixed(1) : '—';
    const deg = r && Number.isFinite(Number(r.deg)) ? Number(r.deg).toFixed(1) : '—';
    const via = r && r.via ? String(r.via) : '—';
    const re = w.active && w.mode === 'remark' && w.remarkId === o.id;
    const g = Q.gauge(cmN);
    return {
      text: `${o.n}   ${String(o.kind).padEnd(12)} ${cm.padStart(6)}   ${deg.padStart(6)}   ${via}`,
      role: 'mono',
      ...(g.known ? { colour: T.toneOf(g.tone).fg } : {}),
      trailing: [
        btn('test-remark-' + o.id, re ? 'Re-marking…' : 'Re-mark', re ? 'sel' : 'plain', lock, {
          sym: 'target',
        }),
      ],
    };
  });
  const sections = [
    cardOf(
      '1 Place',
      [
        T_META('Put objects on real features; mark them as references on the Objects page.', {
          maxLines: 2,
        }),
      ],
      drop,
    ),
    cardOf(
      '2 Restart',
      [
        { text: 'Which restart did you just do?', role: 'heading', maxLines: 1 },
        {
          cells: segmented(
            'test-restart',
            RESTARTS.map((k) => ({ key: k, label: k })),
            di.restart || null,
          ),
          h: 'std',
          gap: 8,
        },
      ],
      drop,
    ),
    ...(drop >= 2 ? [] : [{ text: '3 CHECK', role: 'tag', maxLines: 1 }]),
    T_META('Re-mark each reference object at its real feature.', { maxLines: 2, gap: 8 }),
    refs.length
      ? {
          text: `#   ${'kind'.padEnd(12)} ${'cm'.padStart(6)}   ${'deg'.padStart(6)}   via`,
          role: 'mono',
          maxLines: 1,
          gap: 8,
        }
      : T_META('No reference objects yet.', { maxLines: 1 }),
  ];
  const listAt = sections.length;
  sections.push({ list: rows, h: 'compact' });
  if (objs.length) sections.push(debugSwitch(debugShown, lock));
  const chip = di.restart
    ? { text: 'restart: ' + di.restart, colour: '#4aa3ff' }
    : { text: 'no restart picked', colour: '#8b93a3' };
  const def = {
    kind: 'room',
    H: H_ROOM,
    title: 'Persistence test',
    sub: String(room.name || ''),
    sym: 'tool',
    chip,
    data: { sub: true },
    sections,
    measure,
    headerButtons: [hdrBtn('page-room', 'back', 'Back to Room')],
    footer: {
      buttons: [
        btn('page-objects', 'Objects', 'plain', false, { sym: 'cube' }),
        btn('test-send', 'Send report', 'primary', lock || !refs.length, { sym: 'send' }),
      ],
    },
  };
  let pageInfo = { page: 0, pages: 1 };
  if (rows.length) {
    const pl = pagedList(def, listAt, rows, pageNo, ['test-prev', 'test-next']);
    def.sections = withPager(sections, listAt, pl, ['test-prev', 'test-next']);
    pageInfo = { page: pl.page, pages: pl.pages };
  } else def.sections = sections.filter((s, i) => i !== listAt);
  const spec = UIPage(def).spec;
  spec.pageInfo = pageInfo;
  return spec;
}

// the Room page of a session with no room. `busy` and `note` come from the menu, `can` = owner device in an AR session
export const QUICK_KINDS = ['cube', 'axes', 'ruler', 'grid', 'pillar', 'pin'];

export function noRoomSpec({
  travel = false,
  supported = true,
  busy = false,
  note = '',
  lock = false,
  kinds = null,
  measure,
} = {}) {
  const ks = Array.isArray(kinds) ? kinds : kindEntries();
  const text = !supported
    ? 'Rooms work in an AR (passthrough) session.'
    : busy
      ? 'Making the room…'
      : note ||
        'A room keeps panels and objects where you put them. A new one starts empty and unaligned.';
  return dropping(
    2,
    ((drop0) => (drop) => {
      drop = Math.max(drop, drop0);
      const newB = btn('noroom-new', 'New room', 'primary', lock, { sym: 'plus' });
      const sections = [
        drop < 1
          ? {
              empty: {
                sym: 'room',
                title: 'No room yet',
                text,
                action: busy ? busyBtn(newB, 'Making…') : newB,
              },
            }
          : {
              buttons: [
                busy ? busyBtn(newB, 'Making…') : newB,
                ...(T.debugUi.isOn()
                  ? [btn('noroom-test', 'Quick test room', 'plain', lock, { sym: 'tool' })]
                  : []),
              ],
            },
        ...(drop >= 1 ? [T_META(text, { maxLines: 2, data: true })] : []),
        ...(T.debugUi.isOn() && drop < 1
          ? [
              {
                buttons: [btn('noroom-test', 'Quick test room', 'plain', lock, { sym: 'tool' })],
                debug: true,
                h: 'compact',
              },
            ]
          : []),
        // ext kind entries on the no-room page (any number: they wrap)
        ...(ks.length
          ? [
              {
                h: 'compact',
                buttons: ks.map((e) =>
                  btn('noroom-kind-' + e.kind, kindText(e.text), 'plain', lock, {
                    data: true,
                    sym: e.sym || 'cube',
                  }),
                ),
              },
            ]
          : []),
        {
          text: 'Debug objects (one tap: a Test room is made if needed)',
          role: 'meta',
          maxLines: 1,
          debug: true,
          gap: 8,
        },
        {
          h: 'compact',
          debug: true,
          gap: 8,
          buttons: QUICK_KINDS.map((k) =>
            btn('noroom-obj-' + k, k[0].toUpperCase() + k.slice(1), 'plain', lock, {
              sym: OBJ_SYM[k],
            }),
          ),
        },
      ];
      return UIPage({
        kind: 'noroom',
        H: H_NOROOM,
        title: 'Room',
        sub: travel ? 'no room: travelling' : 'no room selected',
        sym: 'room',
        chip: { text: '○ no room', colour: '#8b93a3' },
        sections,
        headerButtons: [hdrBtn('close', 'close', 'Close')],
        measure,
      }).spec;
    })(String(note || '').length > 70 ? 1 : 0),
  );
}

// every id of the room pages. `kept` = drawn on that page in some state (regex strings, anchored); `retired` = no longer
// drawn there but the press handler still accepts it with the old meaning (debug hooks and the e2e call them). tests/js/roomids.test.mjs
// checks `kept` against the specs, tests/e2e/test_rooms.py presses all of them in the preview.
export const ID_TABLE = {
  room: {
    kept: [
      'room-align',
      'room-check',
      'room-hand',
      'room-recal',
      'room-manual-clear',
      'room-unpin',
      'room-reset',
      'help',
      'close',
      'page-presets',
      'page-objects',
      'page-test',
      'page-points',
      'room-pin-chats',
      'room-pin-groups',
      'room-pin-ui',
      'reset-menu',
      'reset-chats',
      'reset-groups',
      'reset-all',
      'reset-cancel',
      'kind-.+',
      'room-mode-leave',
      'wiz-undo',
      'wiz-done',
      'wiz-accept',
      'wiz-redo',
      'wiz-cancel',
      'wiz-far',
      'wiz-preset',
      'wiz-approx-yes',
      'wiz-approx-no',
      'wiz-approx-confirm',
      'wiz-approx-accept',
      'wiz-label-\\d',
    ],
    retired: ['undo', 'done', 'accept', 'redo', 'cancel', 'room-more'], // the short aliases of the wizard buttons (pressMenu of the room controller): 'close' is a header button
  },
  points: {
    kept: [
      'pt-sel-\\d+',
      'pt-replace',
      'pt-nudge-[xyz][+-]',
      'pt-name-voice',
      'pt-name-type',
      'pt-name-apply',
      'pt-use',
      'pt-chip-\\d',
      'pt-recent-\\d',
      'pt-far',
      'pt-undo',
      'pt-goto',
      'pt-del',
      'pt-back',
      'pt-prev',
      'pt-next',
      'pt-tipcal-left',
      'pt-tipcal-right',
      'pt-tipcal-clear',
      'pt-learn-forget',
    ],
    retired: [],
  },
  presets: {
    kept: [
      'preset-sel-.+',
      'preset-use',
      'preset-align',
      'preset-new',
      'preset-add',
      'preset-recap',
      'preset-rename',
      'preset-delete',
      'preset-pt-del-\\d',
      'preset-pt-prev',
      'preset-pt-next',
      'page-room',
    ],
    retired: [],
  },
  hand: { kept: ['hand-done', 'hand-cancel', 'hand-reset', 'page-room'], retired: [] },
  objects: {
    kept: [
      'obj-(cube|axes|ruler|grid|pillar|pin)',
      'obj-tip',
      'obj-snap',
      'obj-clear',
      'obj-debug',
      'obj-ref-.+',
      'obj-del-.+',
      'obj-prev',
      'obj-next',
      'page-room',
      'page-test',
    ],
    retired: ['close'],
  },
  test: {
    kept: [
      'test-restart-(page|browser|headset|none|other)',
      'test-remark-.+',
      'test-send',
      'test-prev',
      'test-next',
      'obj-debug',
      'page-room',
      'page-objects',
    ],
    retired: ['close'],
  },
  noroom: {
    kept: [
      'noroom-new',
      'noroom-test',
      'noroom-kind-.+',
      'noroom-obj-(cube|axes|ruler|grid|pillar|pin)',
      'close',
    ],
    retired: [],
  },
};
