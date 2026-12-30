// Room modes. A mode belongs to a room kind and is contributed by that kind's plugin (point xr.modes); the core only knows
// 'none'. Pure: no DOM, no clock, no THREE. Time is always passed in.
import { get, items } from '../kernel/points.js';
import { actionsAt, runAction } from './actions.js';

// panels that stay in every room mode; a mode adds its own page kind (`panel` of the mode)
export const PANEL_KEEP = [
  'menu',
  'debug',
  'tuning',
  'movesets',
  'shots',
  'room',
  'room-prompt',
  'exit',
];

const modeOf = (id) => (typeof id === 'string' && id && id !== 'none' ? get('xr.modes', id) : null);

export const modeItem = modeOf;

export const modeIds = () => ['none', ...items('xr.modes').map((m) => m.id)];

export function modeStyle(id) {
  const m = modeOf(id);
  return m ? { colour: m.colour, chip: m.chip } : null;
}

// a read-only device may enter a mode that only looks
export const modeReadOnlyOk = (id) => !!(modeOf(id) && modeOf(id).readOnly);

export function panelShown(mode, kind) {
  if (!mode || mode === 'none') return true;
  if (PANEL_KEEP.includes(kind)) return true;
  const m = modeOf(mode);
  return !!m && kind === m.panel;
}

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

// band() and back() are synchronous: a promise is no answer, and its rejection is not left unhandled
const answer = (v) => {
  if (v && typeof v.then === 'function') v.then(undefined, () => {});
  return v;
};

const num = (x, d = 0) => (fin(Number(x)) ? Number(x) : d);

function normState(st) {
  const mode = st && modeOf(st.mode) ? st.mode : 'none';
  return {
    mode,
    since: fin(st && st.since) ? st.since : 0,
    backAt: fin(st && st.backAt) ? st.backAt : -Infinity,
  };
}

export function modeInitial() {
  return { mode: 'none', since: 0, backAt: -Infinity };
}

// ev:
//   {t:'enter', mode, now, ro?, hand?, wizard?}
//   {t:'exit', now, why}
//   {t:'tool', now}
//   {t:'back', now, placing, atRoot, pinned}
// A mode's own `back(st, ev)` decides a Back press that is not a placement (levels inside the mode, a second press to leave);
// without one, Back leaves the mode.
export function modeStep(st, ev) {
  const cur = normState(st);
  if (!ev || typeof ev !== 'object') return { st: cur, fx: [] };
  const now = num(ev.now, 0);
  const off = { mode: 'none', since: now, backAt: -Infinity };

  if (ev.t === 'enter') {
    if (ev.ro && !modeReadOnlyOk(ev.mode))
      return { st: cur, fx: [{ fx: 'toast', text: 'Read-only device' }] };
    if (ev.hand) return { st: cur, fx: [{ fx: 'toast', text: 'Finish aligning by hand first' }] };
    if (ev.wizard) return { st: cur, fx: [{ fx: 'toast', text: 'Finish the calibration first' }] };
    const mode = ev.mode;
    if (mode === 'none') {
      if (cur.mode === 'none') return { st: cur, fx: [] };
      return { st: off, fx: [{ fx: 'exited', mode: cur.mode, why: 'toggle' }] };
    }
    if (!modeOf(mode)) {
      return { st: cur, fx: [{ fx: 'toast', text: 'Unknown mode' }] };
    }
    if (cur.mode === mode) {
      return { st: off, fx: [{ fx: 'exited', mode, why: 'toggle' }] };
    }
    const fx = [];
    if (cur.mode !== 'none') fx.push({ fx: 'exited', mode: cur.mode, why: 'switch' });
    fx.push({ fx: 'entered', mode });
    return { st: { mode, since: now, backAt: -Infinity }, fx };
  }

  if (ev.t === 'exit') {
    if (cur.mode === 'none') return { st: cur, fx: [] };
    const why = typeof ev.why === 'string' && ev.why ? ev.why : 'exit';
    return { st: off, fx: [{ fx: 'exited', mode: cur.mode, why }] };
  }

  if (ev.t === 'tool') {
    if (cur.mode === 'none') return { st: cur, fx: [] };
    return { st: off, fx: [{ fx: 'exited', mode: cur.mode, why: 'tool' }] };
  }

  if (ev.t === 'back') {
    if (cur.mode === 'none') return { st: cur, fx: [] };
    if (ev.placing) return { st: cur, fx: [{ fx: 'stop-placing' }] };
    const m = modeOf(cur.mode);
    if (m && typeof m.back === 'function') {
      let r = null;
      try {
        r = answer(m.back({ ...cur }, { ...ev, now }));
      } catch {
        r = null;
      }
      if (r && r.st && Array.isArray(r.fx))
        return {
          st: { ...normState(r.st), mode: r.st.mode === 'none' ? 'none' : cur.mode },
          fx: r.fx,
        };
    }
    return { st: off, fx: [{ fx: 'exited', mode: cur.mode, why: 'back' }] };
  }

  return { st: cur, fx: [] };
}

// the buttons other plugins put on a mode's band (xr.actions where 'mode:<id>'); the controller says what
// their when / run get
let actionCtx = null;
export function setActionContext(fn) {
  actionCtx = typeof fn === 'function' ? fn : null;
}
const ACT = 'modeact-';
const actionArgs = (mode) => (actionCtx ? actionCtx() : { mode });

export const isBandAction = (button) => String(button).startsWith(ACT);

export const runBandAction = (mode, button) =>
  isBandAction(button) &&
  runAction('mode:' + mode, String(button).slice(ACT.length), actionArgs(mode));

// the coloured band of a mode: its text (the mode's `band(opts)` or its label), Done, collapse and Stop placing
export function bandSpec(
  mode,
  { crumbs = [], inside = null, collapsed = false, placing = false } = {},
) {
  const m = modeOf(mode);
  if (!m) return { text: '', colour: '', buttons: [] };
  let text = m.label;
  if (typeof m.band === 'function') {
    try {
      const own = answer(m.band({ crumbs, inside }));
      if (typeof own === 'string' && own) text = own;
    } catch {
      text = m.label;
    }
  }
  const buttons = [
    { id: 'mode-exit', label: 'Done' },
    { id: 'mode-collapse', label: collapsed ? '+' : '–' },
  ];
  for (const it of actionsAt('mode:' + mode, actionArgs(mode)))
    buttons.push({ id: ACT + it.id, label: it.label });
  if (placing) buttons.push({ id: m.stopId || 'mode-stop', label: 'Stop placing' });
  return { text, colour: m.colour, buttons };
}

// the line a locking mode shows on the Room page, or null when the mode does not lock the other controls
export function modeLocks(id) {
  const m = modeOf(id);
  return m && m.locks ? String(m.locks) : null;
}

// A mode's button legend, generated from its logical button table (xr.modes `buttons`); `words` adds the mode's
// own action words to the common ones.
const LEGEND_WORDS = {
  back: 'back',
  talk: 'talk',
  lock: 'lock',
  undo: 'undo',
  redo: 'redo',
  recentre: 'recentre',
  menu: 'menu',
  toggle: 'toggle',
  prev: 'prev',
  next: 'next',
  detail: 'detail',
};

const RIGHT_TOK = { 'R.A': 'A', 'R.B': 'B', 'R.X': 'X', 'R.Y': 'Y' };

const DPAD_TOK = { 'L.UP': '▲', 'L.DOWN': '▼', 'L.LEFT': '◀', 'L.RIGHT': '▶' };

const LEFT_TOK = { 'L.S1': 'L1', 'L.S2': 'L2' }; // the two left face slots

export function legendFromTable(table, words = {}) {
  const t = table && typeof table === 'object' ? table : {};
  const rows = [];
  for (const slot of Object.keys(t)) {
    const act = t[slot];
    if (typeof act !== 'string' || !act) continue;
    const i = slot.indexOf(':');
    const tok = i > 0 ? slot.slice(0, i) : slot;
    const gesture = i > 0 ? slot.slice(i + 1) : 'press';
    rows.push({
      tok,
      gesture: gesture === 'hold' || gesture === 'grip' ? gesture : 'press',
      act,
      order: rows.length,
    });
  }
  const W = { ...LEGEND_WORDS, ...(words && typeof words === 'object' ? words : {}) };
  const word = (act) => (Object.prototype.hasOwnProperty.call(W, act) ? W[act] : String(act));
  const phrase = (r, d) => {
    const w = word(r.act);
    return (r.gesture === 'hold' ? 'hold ' : r.gesture === 'grip' ? 'grip+' : '') + d + ' ' + w;
  };
  const collect = (map, order) => {
    const press = [],
      hold = [];
    for (const tok of order)
      for (const r of rows)
        if (r.tok === tok && map[tok])
          (r.gesture === 'press' ? press : hold).push(phrase(r, map[tok]));
    // any other token of this group, in table order
    for (const r of rows)
      if (map[r.tok] && !order.includes(r.tok))
        (r.gesture === 'press' ? press : hold).push(phrase(r, map[r.tok]));
    return [...press, ...hold];
  };
  // with no X / Y slot in the table, B is the one face slot the headset reports for B, X and Y
  const rightTok = !rows.some((r) => r.tok === 'R.X' || r.tok === 'R.Y')
    ? { ...RIGHT_TOK, 'R.B': 'B/X/Y' }
    : RIGHT_TOK;
  // a button with several gestures is ONE phrase: 'B/X/Y up / back, hold recentre', 'L2 lock, hold no snap, grip hide'
  const perButton = (map, order) => {
    const out = [];
    const toks = [...order, ...rows.map((r) => r.tok).filter((t) => map[t] && !order.includes(t))];
    for (const tok of [...new Set(toks)]) {
      if (!map[tok]) continue;
      const mine = rows.filter((r) => r.tok === tok);
      if (!mine.length) continue;
      const by = (g) => mine.find((r) => r.gesture === g);
      const p = by('press'),
        hd = by('hold'),
        gp = by('grip');
      const parts = [];
      if (p) parts.push(map[tok] + ' ' + word(p.act));
      if (hd) parts.push(p ? 'hold ' + word(hd.act) : 'hold ' + map[tok] + ' ' + word(hd.act));
      if (gp)
        parts.push(parts.length ? 'grip ' + word(gp.act) : 'grip+' + map[tok] + ' ' + word(gp.act));
      out.push(parts.join(', '));
    }
    return out;
  };
  const multi = rows.some(
    (r) => r.gesture === 'grip' || rows.some((q) => q.tok === r.tok && q.gesture !== r.gesture),
  );
  const right = multi
    ? perButton(rightTok, ['R.X', 'R.Y', 'R.B', 'R.A'])
    : collect(rightTok, ['R.X', 'R.Y', 'R.B', 'R.A']);
  const dpad = collect(DPAD_TOK, ['L.LEFT', 'L.RIGHT', 'L.UP', 'L.DOWN']);
  const left = perButton(LEFT_TOK, ['L.S1', 'L.S2']);
  const lines = [];
  if (right.length) lines.push(right.join(' · '));
  if (left.length) lines.push(left.join(' · '));
  if (dpad.length) {
    const presses = dpad.filter((s) => !s.startsWith('hold '));
    const holds = dpad.filter((s) => s.startsWith('hold '));
    const first = presses.join(' ');
    const second = holds.join(' ');
    lines.push('D-pad ' + [first, second].filter(Boolean).join(', '));
  }
  return lines;
}
