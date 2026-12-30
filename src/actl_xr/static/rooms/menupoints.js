import * as Q from '../kernel/quality.js';
import { DEFAULT_ID, H_ROOM, LABELS, T_META, btn, cardOf, hdrBtn, stChip, sw } from './menuroom.js';
import { dropping, pagedList, withPager } from './menuwiz.js';
import { PRESETS } from './room.js';
import * as T from '../ui/theme.js';
import { page as UIPage } from '../ui/ui.js';
import { armBtn, chip as UIChip, field as UIField, helpRows, iconBtn } from '../ui/widgets.js';

const pillOfCm = (cm) => {
  const g = Q.gauge(cm);
  return g.known ? { text: `${g.cm} cm`, tone: g.tone } : null;
};

export function pointsPageOnce({ info, lock, pageNo, measure, drop }) {
  const pts = Array.isArray(info.points) ? info.points.slice(0, 12) : [];
  const sel = Number.isInteger(info.sel) ? info.sel : null;
  const cur = sel != null ? pts[sel] : null;
  const nameNext = !!(info.wizard && info.mode === 'create' && !cur);
  const gq = Q.gauge(info.residualCm);
  const rows = pts.map((p, k) => {
    const bits = [p.use ? 'frame point' : 'reference'];
    if (p.moved) bits.push('moved ' + Number(p.moved).toFixed(1) + ' cm');
    const pill = p.resid != null ? pillOfCm(p.resid) : null;
    return {
      id: 'pt-sel-' + p.i,
      text: k + 1 + '. ' + (p.label || 'Point ' + (k + 1)),
      sub: bits.join(' · '),
      sym: p.use ? 'point' : 'pinobj',
      role: 'heading',
      selected: k === sel,
      ...(pill ? { pill } : {}),
    };
  });
  const far = info.far || {};
  const labels = (Array.isArray(info.labels) ? info.labels : LABELS).slice(0, 5);
  const recent = (Array.isArray(info.recent) ? info.recent : []).slice(0, 5);
  const draft = String(info.draft || '');
  const editor = [];
  if (cur || nameNext) {
    const fld = UIField('pt-name-type', {
      value: draft,
      placeholder: info.voice ? 'Listening…' : nameNext ? 'Name the next point' : 'Name this point',
      busy: !!info.voice,
      data: true,
    });
    editor.push({
      field: {
        ...fld,
        trailing: [
          iconBtn('pt-name-voice', 'mic', {
            tip: info.voice ? 'Stop' : 'Say the name',
            on: !!info.voice,
            disabled: !!lock,
          }),
          iconBtn('pt-name-apply', 'check', {
            tip: nameNext ? 'Name the next point' : 'Apply name',
            disabled: lock || !draft || (!cur && !nameNext),
          }),
        ],
      },
    });
    if (labels.length && drop < 2)
      editor.push({
        chips: labels.map((lab, k) =>
          UIChip('pt-chip-' + k, lab, { data: true, disabled: !!lock }),
        ),
      });
    if (recent.length && drop < 2)
      editor.push({
        chips: recent.map((lab, k) =>
          UIChip('pt-recent-' + k, lab, { data: true, disabled: !!lock }),
        ),
      });
  }
  if (cur) {
    const armed = info.armed === sel;
    const acts = [
      sw('pt-use', 'Frame', !!cur.use, lock, {
        sym: 'point',
        tip: 'A frame point counts for the alignment; a reference point does not',
      }),
    ];
    // a re-place is armed explicitly (one shot); selecting only names / nudges / deletes
    if (info.wizard)
      acts.push(
        btn('pt-replace', armed ? 'Pull trigger…' : 'Re-place', armed ? 'sel' : 'plain', lock, {
          sym: 'refresh',
        }),
      );
    acts.push(
      iconBtn('pt-goto', 'target', { tip: 'Go to this point' }),
      iconBtn('pt-del', 'trash', { tip: 'Delete this point', style: 'danger', disabled: !!lock }),
    );
    editor.push({ cells: acts, h: 'std' });
    if (info.wizard) {
      editor.push({
        cells: ['x', 'y', 'z'].flatMap((a) => [
          {
            id: `pt-nudge-${a}-label`,
            label: a.toUpperCase() + ' 1 cm',
            widget: 'value',
            style: 'plain',
            static: true,
            disabled: true,
          },
          iconBtn(`pt-nudge-${a}-`, 'minus', {
            tip: `${a.toUpperCase()} minus 1 cm`,
            disabled: !!lock,
            repeat: true,
          }),
          iconBtn(`pt-nudge-${a}+`, 'plus', {
            tip: `${a.toUpperCase()} plus 1 cm`,
            disabled: !!lock,
            repeat: true,
          }),
        ]),
        h: 'std',
      });
    }
  }
  const sections = [
    rows.length ? { list: rows, h: 'compact' } : T_META('No points yet', { maxLines: 1 }),
    ...(editor.length
      ? [cardOf('Edit point', editor, drop >= 3 ? 1 : 0)]
      : rows.length
        ? [T_META('Tap a point to edit it', { maxLines: 1, gap: 8 })]
        : []),
  ];
  // controller tip pivot calibration (L / R) and clear (footer row keeps the list room)
  const tc = info.tipCal || {};
  const tcActive = tc.active || null;
  if (drop < 1)
    sections.push(
      T_META('Rest the controller tip on one spot and turn the controller for 4 seconds', {
        maxLines: 2,
        gap: 8,
      }),
    );
  if (drop < 1 && (tc.left || tc.right))
    sections.push(
      T_META('Tip calibrated: re-capture the points through the aligned frame', {
        maxLines: 2,
        gap: 8,
      }),
    );
  // what the two-point runs learned about the ghosts' places, and the way to forget it (shown only when something is learned)
  if (info.learn && drop < 2) {
    sections.push(T_META(String(info.learn.text || 'Learned offsets'), { maxLines: 2, gap: 8 }));
    sections.push({
      cells: [btn('pt-learn-forget', 'Forget learned offsets', 'plain', !!lock, { sym: 'trash' })],
      h: 'compact',
    });
  }
  const footer = {
    h: 'compact',
    buttons: [
      btn('pt-tipcal-left', 'Calibrate tip (L)', tcActive === 'left' ? 'sel' : 'plain', !!lock, {
        sym: 'target',
      }),
      btn('pt-tipcal-right', 'Calibrate tip (R)', tcActive === 'right' ? 'sel' : 'plain', !!lock, {
        sym: 'target',
      }),
      btn('pt-tipcal-clear', 'Clear tip calibration', 'plain', !!lock || !(tc.left || tc.right), {
        sym: 'trash',
      }),
      btn('pt-undo', 'Undo', 'plain', lock || !info.undo, { sym: 'undo' }),
      UIChip(
        'pt-far',
        far.on ? 'From afar ' + Number(far.dist || 0).toFixed(2) + ' m' : 'From afar',
        { on: !!far.on, sym: 'ruler', disabled: lock || !info.wizard },
      ),
    ],
  };
  const sub = info.wizard
    ? info.mode === 'align'
      ? 'Align: edit points'
      : 'Calibrate: edit points'
    : 'Room';
  const def = {
    kind: 'room',
    H: H_ROOM,
    title: 'Points',
    sub,
    sym: 'point',
    data: { sub: true },
    sections,
    footer,
    measure,
    ...(gq.known ? { chip: { text: `${gq.cm} cm ${gq.word}`, colour: T.toneOf(gq.tone).fg } } : {}),
    headerButtons: [hdrBtn('pt-back', 'back', info.wizard ? 'Back' : 'Done')],
  };
  let pageInfo = { page: 0, pages: 1 };
  if (rows.length) {
    const ids = ['pt-prev', 'pt-next'];
    const per = pagedList(def, 0, rows, 0, ids).per;
    const pl = pagedList(
      def,
      0,
      rows,
      pageNo != null ? pageNo : Math.floor((sel != null ? sel : 0) / per),
      ids,
    );
    def.sections = withPager(sections, 0, pl, ids);
    pageInfo = { page: pl.page, pages: pl.pages, per, total: rows.length };
  }
  const spec = UIPage(def).spec;
  spec.pageInfo = pageInfo;
  return spec;
}

// the Presets page: the default and up to three more alignment point lists (tappable rows, the one in use has a pill); the
// selected preset opens its actions: use it for alignment, align with it, add points (from the aligned frame), re-capture, rename, delete a
// point or the preset. The selected preset's points are a paged list (`preset-pt-prev` / `preset-pt-next`: the eight a preset keeps do not
// fit at 4 cm rows). -> spec with `pageInfo`
export function presetsPageSpec(args = {}) {
  // the hint line, then the points caption, give way when even one point row cannot fit with them
  return dropping(3, (drop) => presetsPageOnce({ ...args, drop }));
}

function presetsPageOnce({
  room = {},
  st = {},
  lock = false,
  info = { list: [], sel: DEFAULT_ID, active: DEFAULT_ID },
  pageNo = 0,
  measure,
  drop = 0,
} = {}) {
  const list = Array.isArray(info.list) ? info.list : [];
  const sel = list.find((p) => p.id === info.sel) || list[0] || null;
  const isSel = (p) => !!sel && p.id === sel.id;
  const rows = list.map((p) => ({
    id: 'preset-sel-' + p.id,
    text: `${p.name} · ${p.n} point${p.n === 1 ? '' : 's'}${p.isDefault ? ' · default' : ''}`,
    sym: 'layers',
    role: 'heading',
    selected: isSel(p),
    ...(p.id === info.active ? { pill: { text: 'in use', tone: 'ok' } } : {}),
  }));
  const canUse = !lock && sel && sel.id !== info.active;
  const pts = sel && Array.isArray(sel.points) ? sel.points.slice(0, PRESETS.points) : [];
  const ptRows = pts.map((p, k) => ({
    text: `${k + 1}. ${String(p.label || 'Point ' + (k + 1)).slice(0, 22)}`,
    role: 'body',
    trailing: [
      iconBtn('preset-pt-del-' + k, 'trash', {
        tip: 'Delete this point',
        disabled: lock || pts.length <= 2,
      }),
    ],
  }));
  const del = btn(
    'preset-delete',
    'Delete preset',
    'danger',
    lock || !sel || sel.id === DEFAULT_ID,
    { sym: 'trash' },
  );
  const sections = [
    ...(drop >= 1
      ? []
      : [
          T_META(
            info.canCapture
              ? 'Each preset is a list of points in this room; the one marked in use aligns it'
              : 'Align the room first to capture points for a new preset',
            { gap: 8 },
          ),
        ]),
    { list: rows, h: 'compact' },
    cardOf(
      'Selected preset',
      [
        {
          h: 'compact',
          buttons: [
            btn(
              'preset-use',
              sel && sel.id === info.active ? 'In use' : 'Use for alignment',
              'plain',
              !canUse,
              { sym: 'check' },
            ),
            btn('preset-align', 'Align with it', 'primary', lock || !sel || !(sel.n >= 2), {
              sym: 'target',
            }),
          ],
        },
        {
          h: 'compact',
          buttons: [
            btn(
              'preset-add',
              'Add points',
              'plain',
              lock || !info.canCapture || !sel || sel.id === DEFAULT_ID || sel.n >= PRESETS.points,
              { sym: 'plus' },
            ),
            btn(
              'preset-recap',
              'Re-capture',
              'plain',
              lock || !info.canCapture || !sel || sel.id === DEFAULT_ID,
              { sym: 'refresh' },
            ),
            btn('preset-rename', 'Rename…', 'plain', lock || !sel || sel.id === DEFAULT_ID, {
              sym: 'keyboard',
            }),
            info.confirmDelete ? armBtn(del, 'Delete?') : del,
          ],
        },
      ],
      drop >= 2 ? 1 : 0,
    ),
  ];
  if (sel && drop < 2)
    sections.push({
      text: `${sel.name}: ${pts.length} point${pts.length === 1 ? '' : 's'} (a preset keeps at least 2)`,
      role: 'meta',
      maxLines: 1,
      data: true,
      gap: 8,
    });
  const listAt = sections.length;
  sections.push({ list: ptRows, h: 'compact' });
  const def = {
    kind: 'room',
    H: H_ROOM,
    title: 'Presets',
    sub: String(room.name || ''),
    sym: 'layers',
    chip: stChip(st),
    data: { sub: true },
    sections,
    measure,
    headerButtons: [
      hdrBtn('page-room', 'back', 'Back to Room'),
      iconBtn('preset-new', 'plus', {
        tip: 'New preset',
        disabled: lock || !info.canCapture || list.length >= PRESETS.max,
      }),
    ],
  };
  let pageInfo = { page: 0, pages: 1 };
  if (ptRows.length) {
    const ids = ['preset-pt-prev', 'preset-pt-next'];
    const pl = pagedList(def, listAt, ptRows, pageNo, ids);
    def.sections = withPager(sections, listAt, pl, ids);
    pageInfo = { page: pl.page, pages: pl.pages };
  } else def.sections = sections.slice(0, listAt);
  const spec = UIPage(def).spec;
  spec.pageInfo = pageInfo;
  return spec;
}

// the Align-by-hand page: a live readout, the gestures as glyph rows, Reset / Cancel / Done.
export function handPageSpec({ room = {}, st = {}, info = {}, measure } = {}) {
  const moved = Number(info && info.moved) || 0,
    cm = Number(info && info.cm) || 0,
    deg = Number(info && info.deg) || 0;
  const sections = [
    cardOf('Moved so far', [
      { text: `moved ${moved} object${moved === 1 ? '' : 's'}`, role: 'heading', maxLines: 1 },
      {
        text: `room shifted ${cm.toFixed(1)} cm, ${deg.toFixed(1)}°`,
        role: 'meta',
        maxLines: 1,
        gap: 8,
      },
    ]),
    {
      help: helpRows([
        { glyph: 'btn-grip', text: 'Grip an object to move it' },
        { glyph: 'btn-grip', text: 'Grip empty space to move the whole room' },
        { glyph: 'btn-grip', text: 'Two grips turn it' },
      ]),
    },
  ];
  return UIPage({
    kind: 'room',
    H: H_ROOM,
    title: 'Align by hand',
    sub: String(room.name || ''),
    sym: 'hand',
    chip: stChip(st),
    data: { sub: true },
    sections,
    measure,
    headerButtons: [hdrBtn('page-room', 'back', 'Back to Room')],
    footer: {
      buttons: [
        btn('hand-reset', 'Reset', 'ghost', false, { sym: 'refresh' }),
        btn('hand-cancel', 'Cancel', 'plain', false, { sym: 'close' }),
        btn('hand-done', 'Done', 'primary', false, { sym: 'check' }),
      ],
    },
  }).spec;
}

// the Objects page: debug shapes to drop into the room, with a list of the placed ones (paged)
export const OBJ_KINDS = ['cube', 'axes', 'ruler', 'grid', 'pillar', 'pin'];

export const OBJ_SYM = {
  cube: 'cube',
  axes: 'axes',
  ruler: 'ruler',
  grid: 'grid',
  pillar: 'pillar',
  pin: 'pinobj',
};

// hide / show the room's debug shapes (they are also hidden after an alignment wizard ends; flag xr-room-debug-hidden in rooms/ctl.js)
export const debugSwitch = (shown, lock) => ({
  cells: [
    sw('obj-debug', 'Debug objects', shown, false, {
      sym: 'eye',
      sub: shown ? 'shown' : 'hidden (cleared after an alignment)',
    }),
  ],
  h: 'std',
});
