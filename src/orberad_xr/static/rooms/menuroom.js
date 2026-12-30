import * as Q from '../kernel/quality.js';
import { modeReadOnlyOk } from '../kinds/modes.js';
import { wizardPage } from './menuwiz.js';
import { roomState } from './prompt.js';
import * as T from '../ui/theme.js';
import { page as UIPage } from '../ui/ui.js';
import { armBtn, helpRows, iconBtn, navRow, switchBtn } from '../ui/widgets.js';

function yawQuat(yaw) {
  const a = Number(yaw) || 0;
  return [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
}

export function atHead(head, yawDeg, dist, dy) {
  const pos = Array.isArray(head && head.pos) && head.pos.length === 3 ? head.pos : [0, 1.6, 0];
  const yaw = (Number(head && head.yaw) || 0) + (yawDeg * Math.PI) / 180;
  const p = [pos[0] - Math.sin(yaw) * dist, pos[1] + dy, pos[2] - Math.cos(yaw) * dist];
  const dx = pos[0] - p[0],
    dz = pos[2] - p[2];
  const rot =
    Math.abs(dx) < 1e-12 && Math.abs(dz) < 1e-12 ? [0, 0, 0, 1] : yawQuat(Math.atan2(dx, dz));
  return { pos: p, rot, space: 'local-floor' };
}

export const PAGES = ['room', 'objects', 'test', 'hand', 'points', 'presets', 'help'];

export const DEFAULT_ID = 'default';

export const LABELS = ['Desk corner', 'Door frame', 'Wall corner', 'Table edge', 'Other'];

// ---- the pages: pure spec builders over ui.page ---------------------------------------
// Every page is described as sections (text, buttons, cards, rows, switches, segmented tracks) and laid out by the ui builder: no hand-placed
// coordinates, every label fitted. `measure` is the panel's text measure (panel.measureFn); without it the builder estimates. The debug-only entries
// (Objects, Persistence test, Points, the no-room debug shapes) are `debug: true` sections: they vanish while the Debug switch is off.
// header = icon + title / sub + status chip + icon buttons (? help, ‹ back, × close); body = cards; footer = one row (the
// primary action at the right). Every id of the old pages stays (ID_TABLE below: drawn ids, and the ones that only dispatch now).
export const H_ROOM = Math.round((T.LW * 0.82) / 0.8); // 1050: the Room panel is 0.8 x 0.82 m

export const H_NOROOM = Math.round((T.LW * 0.55) / 0.8); // 704

const H_HINT = Math.round((T.LW * 0.16) / 0.6); // 273

const H_APPROX = Math.round((T.LW * 0.2) / 0.62); // 330

// the wizard's first screen, shortened for the card layout (the words the e2e looks for stay: fixed corners, the white dot)
export const WIZ_INTRO =
  'Touch 2-3 fixed corners at least 0.5 m apart with the tip of the controller. The white dot is the point that counts: hold still 0.3 s, then press the trigger.';

export const btn = (id, label, style = 'plain', disabled = false, o = {}) => ({
  id,
  label,
  style,
  ...(disabled ? { disabled: true } : {}),
  ...o,
});

export const stChip = (st) => ({ text: String(st.text || ''), colour: st.colour || '#8b93a3' });

export const T_META = (text, o = {}) => ({ text, role: 'meta', maxLines: 2, ...o });

export const hdrBtn = (id, sym, tip, o = {}) => ({ id, sym, tip, ...o });

const BACK = (id = 'page-room', tip = 'Back to Room') => hdrBtn(id, 'back', tip);

export const cardOf = (heading, sections, drop = 0) => ({
  card: { heading: drop >= 1 ? '' : heading, sections },
});

export const sw = (id, label, on, lock, o = {}) =>
  switchBtn(id, label, on, { ux: true, ...(lock ? { disabled: true } : {}), ...o });

// the alignment quality line: a static status row (icon, headline, sub, a pill in the tone of the good / ok / poor scale; never colour alone: the
// pill has the word and the icon). `g` = quality.gauge(residual cm). The painter of `progress` prints a percentage, which says nothing here.
export const qualityRow = (id, g, { title, sub, sym = 'target' } = {}) => ({
  ...navRow(id, {
    sym: g && g.known ? g.sym : sym,
    title: g && g.known ? title : title,
    sub,
    chevron: false,
    ...(g && g.known ? { pill: { text: g.word, tone: g.tone } } : {}),
  }),
  static: true,
});

// the Room page specification (pure: tests/js/fit-room.test.mjs checks fit and overlap). Only draws and dispatches;
// all state lives in rooms/ctl.js. `modeOn` = the active room mode id; `modeLock` = that mode locks every control but its own mode
// button (a mode whose objects take every grip), `modeNote` the line it shows then.
export const kindText = (t) =>
  String(t || '')
    .replace(/\s*›\s*$/, '')
    .replace(/\s+mode$/i, '')
    .trim() || String(t || '');

export function roomPageSpec({
  room = {},
  st = {},
  w = {},
  pin = { chats: false, groups: false, ui: false },
  hasPlaces = false,
  resetConfirm = false,
  lock = false,
  kinds = [],
  modeOn = null,
  modeLock = false,
  modeNote = '',
  measure,
} = {}) {
  if (w.active) return wizardPage({ room, st, w, lock, measure });
  let spec = null;
  for (const drop of [0, 1, 2]) {
    spec = roomPageOnce({
      room,
      st,
      pin,
      hasPlaces,
      resetConfirm,
      lock,
      kinds,
      modeOn,
      modeLock,
      modeNote,
      measure,
      drop,
    });
    if (!spec.overflow) break;
  }
  return spec;
}

function roomPageOnce({
  room,
  st,
  pin,
  hasPlaces,
  resetConfirm,
  lock,
  kinds,
  modeOn,
  modeLock,
  modeNote,
  measure,
  drop,
}) {
  // the main button says what the room needs: 'Calibrate room' (no calibration), 'Align room' (calibrated, not aligned
  // this session), else 'Align'; the same action (room-align picks create or align)
  const rs = roomState(room, st.code);
  const lockOn = !!(modeOn && modeLock);
  const off = lock || lockOn;
  const activeMode = modeOn || (kinds.find((e) => e.active && e.mode) || {}).mode || null;
  const calibPts = room.calib && Array.isArray(room.calib.points) ? room.calib.points : [];
  const al = [];
  if (rs.state === 'uncalibrated') {
    al.push({
      cells: [
        qualityRow('room-quality', null, { title: 'Not calibrated', sub: 'No points stored yet' }),
      ],
      h: drop >= 1 ? 'compact' : 'std',
    });
    if (drop < 1)
      al.push(
        T_META('Touch two or more fixed points in the room, once. Then align it each session.', {
          gap: 8,
        }),
      );
    al.push({ buttons: [btn('room-align', rs.primary.label, 'primary', off, { sym: 'target' })] });
  } else {
    const unal = rs.state === 'unaligned';
    const g = Q.gauge(unal ? null : room.aligned && room.aligned.residual_cm);
    const nc = st.code === 'needs-check';
    al.push({
      cells: [
        qualityRow('room-quality', g, {
          title: g.known ? 'Aligned' : nc ? 'Needs a check' : unal ? 'Not aligned' : 'Aligned',
          sub: g.known
            ? `${g.cm} cm residual`
            : unal || nc
              ? `${calibPts.length} points stored`
              : 'Residual not recorded',
        }),
      ],
      h: drop >= 1 ? 'compact' : 'std',
    });
    // the help row on a calibrated room, and the saved-places hint while the room is not aligned
    if (drop < 1 && calibPts.length >= 2 && !resetConfirm)
      al.push(
        T_META('Room looks off? Align room, touch the points in order, Done, Accept.', { gap: 8 }),
      );
    if (
      drop < 1 &&
      hasPlaces &&
      (st.code === 'unaligned' || st.code === 'needs-check') &&
      !resetConfirm
    )
      al.push(T_META('Align the room to see them where you left them', { maxLines: 1, gap: 8 }));
    al.push({
      buttons: [
        btn('room-align', rs.primary ? rs.primary.label : 'Align', 'primary', off, {
          sym: 'target',
        }),
        btn('room-check', 'Check point 1', 'plain', off, { sym: 'search' }),
        btn('room-hand', 'By hand', 'plain', off, { sym: 'hand' }),
      ],
    });
  }
  // the last resort (drop 2): no card frames, the controls sit flat (a card costs 32 units of padding)
  const boxed = (heading, inner) => (drop >= 2 ? inner : [cardOf(heading, inner, drop)]);
  const sections = [...boxed('Alignment', al)];
  sections.push(
    ...boxed('Keep in place', [
      {
        cells: [
          sw('room-pin-chats', 'Chats', !!pin.chats, off),
          sw('room-pin-groups', 'Groups', !!pin.groups, off),
          sw('room-pin-ui', 'Panels', !!pin.ui, off, { tip: 'Menu and panels' }),
        ],
        h: 'std',
      },
    ]),
  );
  // a mode button is selected while its mode is on (pressing it again leaves the mode) and disabled on a read-only device; any number of kinds wrap
  // a read-only/locked room still allows the modes that only look; a locking mode leaves only its own button active; any other
  // active mode gets a Leave mode button
  if (kinds.length) {
    const kindBtns = kinds.map((e) => {
      const own = !!e.mode && e.mode === modeOn;
      const dis = !!(e.mode && lock && !modeReadOnlyOk(e.mode)) || (lockOn && !own);
      return btn(e.button, kindText(e.text), e.active ? 'sel' : 'plain', dis, {
        data: true,
        sym: e.sym || 'cube',
      });
    });
    if (activeMode)
      kindBtns.push(btn('room-mode-leave', 'Leave mode', 'plain', false, { sym: 'close' }));
    sections.push(...boxed('Modes', [{ buttons: kindBtns, h: 'compact' }]));
  }
  sections.push({
    h: 'compact',
    buttons: [
      btn('room-recal', 'New calibration', 'plain', off, { sym: 'refresh' }),
      btn('room-manual-clear', 'Clear hand offset', 'plain', off || !room.manual, { sym: 'undo' }),
      btn('room-unpin', 'Unpin all', 'plain', off, { sym: 'unlock' }),
    ],
  });
  if (resetConfirm) {
    // Reset places toggles a confirm row (state in the menu, not saved); each reset-* calls roomCtl.resetPlaces
    if (drop < 1) sections.push(T_META('Reset the saved places of:', { maxLines: 1, gap: 8 }));
    const three = [
      btn('reset-menu', 'Menu', 'plain', off, { sym: 'room' }),
      btn('reset-chats', 'Chats', 'plain', off, { sym: 'people' }),
      btn('reset-groups', 'Groups', 'plain', off, { sym: 'layers' }),
    ];
    const last = [
      armBtn(btn('reset-all', 'Reset all', 'danger', off, { sym: 'trash' }), 'Reset all?'),
      iconBtn('reset-cancel', 'close', { tip: 'Cancel', disabled: !!off }),
    ];
    if (drop >= 2) sections.push({ h: 'compact', buttons: [...three, ...last] });
    else {
      sections.push({ h: 'compact', buttons: three });
      sections.push({ h: 'compact', buttons: last });
    }
  } else {
    sections.push({
      h: 'compact',
      buttons: [
        btn('room-reset', 'Reset places', 'plain', off, { sym: 'refresh' }),
        btn('page-presets', 'Presets', 'plain', off, { sym: 'layers' }),
      ],
    });
  }
  sections.push({
    h: 'compact',
    debug: true,
    buttons: [
      btn('page-objects', 'Objects', 'plain', false, { sym: 'cube' }),
      btn('page-test', 'Persistence test', 'plain', false, { sym: 'tool' }),
      btn('page-points', 'Points', 'plain', false, { sym: 'point' }),
    ],
  });
  return UIPage({
    kind: 'room',
    H: H_ROOM,
    title: 'Room',
    sub: String(room.name || ''),
    sym: 'room',
    chip: { ...stChip(st), text: stChip(st).text.replace(/\s+[\d.]+\s*cm$/, '') },
    data: { sub: true },
    sections,
    headerButtons: [hdrBtn('help', 'help', 'Help'), hdrBtn('close', 'close', 'Close')],
    measure,
  }).spec;
}

// the help page of the Room panel (the `?` of its header): controller glyph rows; Back (the header ‹) returns to the page it came from
export function roomHelpSpec({ room = {}, st = {}, measure } = {}) {
  return UIPage({
    kind: 'room',
    H: H_ROOM,
    title: 'Help',
    sub: String(room.name || ''),
    sym: 'help',
    data: { sub: true },
    chip: stChip(st),
    measure,
    headerButtons: [hdrBtn('close', 'back', 'Back')],
    sections: [
      {
        help: helpRows([
          {
            glyph: 'btn-trigger',
            text: 'Trigger: press a control, or place a point with the tip of the controller',
          },
          { glyph: 'btn-grip', text: 'Grip: move an object, the whole room or this panel' },
          { glyph: 'btn-stick', text: 'Stick: distance and turn while you hold something' },
          { glyph: 'btn-stickclick', text: 'Stick click: show or hide the menu' },
          { glyph: 'btn-by', text: 'B / Y: back; hold to recentre' },
        ]),
      },
    ],
  }).spec;
}
