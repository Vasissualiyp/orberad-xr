import { get as pointItem } from '../kernel/points.js';
import { TOK, mix, stateTone } from './text.js';

// base width (m, the createPanel w) and default viewing distance (m) per panel kind: they turn physical sizes into logical units
export const GEOM = {
  chat: { w: 0.9, dist: 1.0 },
  menu: { w: 0.8, dist: 0.95 },
  debug: { w: 1.0, dist: 1.25 },
  tuning: { w: 1.0, dist: 1.2 },
  movesets: { w: 1.0, dist: 1.1 },
  shots: { w: 1.0, dist: 1.1 },
  room: { w: 0.8, dist: 1.05 },
  noroom: { w: 0.8, dist: 1.05 },
  confirm: { w: 0.7, dist: 0.9 },
  newgroup: { w: 0.7, dist: 0.9 },
  'room-prompt': { w: 0.5, dist: 1.0 },
  hint: { w: 0.6, dist: 1.0 },
  toast: { w: 0.8, dist: 1.2 },
  exit: { w: 0.14, dist: 0.45 },
  tag: { w: 0.42, dist: 1.5 },
  hello: { w: 0.72, dist: 1.5 },
  gallery: { w: 0.8, dist: 1.0 }, // the widget gallery (/x/xr/?preview=1&gallery=1)
};

export const DEFAULT_GEOM = { w: 0.8, dist: 1.0 };

// a page kind of another plugin (xr.panels) gives its own `geom: {w, dist}`
const panelOf = (kind) => {
  try {
    return typeof kind === 'string' ? pointItem('xr.panels', kind) : null;
  } catch {
    return null;
  }
};

export const geom = (kind) => GEOM[kind] || (panelOf(kind) && panelOf(kind).geom) || DEFAULT_GEOM;

// kinds without controls (or with a fixed look): exempt from the pointing-target minimum
export const NO_TARGET = ['exit', 'tag', 'hello', 'toast'];

// type scale: em heights in cm as seen from 1 m (angular: 1 cm at 1 m is about 0.573 degrees)
export const TYPE = {
  title: { cm: 3.0, weight: 700 },
  heading: { cm: 2.6, weight: 650 },
  body: { cm: 2.5, weight: 500 },
  label: { cm: 2.4, weight: 600 },
  meta: { cm: 2.1, weight: 500 },
  mono: { cm: 2.1, weight: 500, family: 'mono' },
  tag: { cm: 1.9, weight: 800 },
};

export const MIN_CM = 1.8; // nothing is ever drawn smaller (shrink stops here)

export const LINE = 1.3; // line height = size x LINE

export const LW = 1024; // logical width of every panel layout

// logical units of `cm` (as seen from 1 m) on a panel of this kind at its default distance (integer, >= 1)
export function units(kind, cm) {
  const g = geom(kind);
  return Math.max(1, Math.round((((Number(cm) / 100) * g.dist) / g.w) * LW));
}

export function font(kind, role = 'body') {
  const t = TYPE[role] || TYPE.body;
  const size = units(kind, t.cm);
  return {
    size,
    min: Math.min(size, units(kind, MIN_CM)),
    weight: t.weight,
    family: t.family || 'sans',
    line: Math.round(size * LINE),
  };
}

// spacing grid and sizes
export const SP = { u: 8, xs: 8, s: 16, m: 24, l: 32, xl: 48 };

export const PAD = 32;

export const HEADER_H = 112;

export const CTRL = { compact: 64, std: 72, big: 88 };

export const GAP = 16;

export const RADIUS = { ctrl: 20, chip: 20, card: 24, panel: 44 };

export const TARGET_CM = 4.0;

const up8 = (v) => Math.ceil(v / 8) * 8;

export function ctrlMin(kind) {
  return up8(units(kind, TARGET_CM));
}

export function ctrlH(kind, which = 'std') {
  const base = CTRL[which] || CTRL.std;
  return Math.max(base, ctrlMin(kind), up8(2 * font(kind, 'label').size));
}

// colour tokens (text.js TOK, a dark theme, stays the source of truth)
export const C = {
  surface: TOK.panel,
  surface2: TOK.card,
  raised: TOK.card2,
  sunken: TOK.code,
  line: TOK.line,
  line2: TOK.line2,
  text: TOK.text,
  textDim: TOK.muted,
  textOnAccent: TOK.accentInk,
  accent: TOK.accent,
  danger: TOK.red,
  warn: TOK.amber,
  ok: TOK.green,
  info: TOK.blue,
  focus: TOK.accent,
  attn: '#ffb020',
};

export const KIND_ACCENT = {
  chat: TOK.accent,
  confirm: TOK.red,
  newgroup: TOK.accent,
  menu: TOK.accent2,
  room: TOK.cyan,
  noroom: TOK.cyan,
  'room-prompt': TOK.cyan,
  hint: TOK.cyan,
  debug: TOK.grey,
  tuning: TOK.grey,
  movesets: TOK.grey,
  shots: TOK.grey,
  toast: TOK.line2,
  tag: TOK.line2,
  gallery: TOK.accent2,
};

export const accentOf = (kind) =>
  KIND_ACCENT[kind] || (panelOf(kind) && panelOf(kind).accent) || TOK.accent;

export const STATE = stateTone;

// icons: 24-unit box, round caps, 1.9 stroke. `FILLED` icons are filled shapes instead of strokes.
export const ICONS = {
  send: 'M12 19V5M5.5 11.5L12 5l6.5 6.5',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M18 6L6 18',
  clear: 'M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13',
  continue: 'M8 5l9 7-9 7z',
  exit: 'M12 3v8M6.4 6.6a8 8 0 1 0 11.2 0',
  recenter: 'M12 4v3M12 17v3M4 12h3M17 12h3M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6z',
  bring: 'M12 4v12M6.5 10.5L12 16l5.5-5.5M5 20h14',
  debug: 'M9 9h6v8H9zM12 5v4M5 12h4M15 12h4M6 6l3 3M18 6l-3 3M6 19l3-3M18 19l-3-3',
  motion: 'M3 12h4l3-7 4 14 3-7h4',
  back: 'M15 6l-6 6 6 6',
  next: 'M9 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  room: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',

  point: 'M12 3v5M12 16v5M3 12h5M16 12h5M12 10.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 0 0 0-3z',
  record: 'M12 6a6 6 0 1 0 0 12a6 6 0 0 0 0-12z',
  shot: 'M4 8h3l1.5-2.5h7L17 8h3v11H4zM12 11a3.2 3.2 0 1 0 0 6.4a3.2 3.2 0 0 0 0-6.4z',
  tune: 'M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1M15 5v4M9 10v4M17 15v4',
  hand: 'M8 13V6.5a1.5 1.5 0 0 1 3 0V11M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v7M8 13l-1.5-2a1.5 1.5 0 0 0-2.4 1.8L7 18c1 2 3 3 5.5 3 3.5 0 5.5-2.5 5.5-6v-2',
  pin: 'M9 3.5h6l-.8 6 3.3 3.5H6.5l3.3-3.5zM12 13v8',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  warn: 'M12 4l9 16H3zM12 10v4M12 17v.5',
};

export const FILLED = ['continue', 'record'];

// Icons of other plugins: same 24-unit box and stroke; a name that exists is kept (the core's icons never change under a plugin).
// Returns the names that were added.
export function addIcons(map, { filled = [] } = {}) {
  const out = [];
  for (const [name, d] of Object.entries(map || {})) {
    if (
      typeof d !== 'string' ||
      !/^[a-z][a-z0-9-]{0,23}$/.test(name) ||
      Object.prototype.hasOwnProperty.call(ICONS, name)
    )
      continue;
    ICONS[name] = d;
    if (filled.includes(name)) FILLED.push(name);
    out.push(name);
  }
  return out;
}

// the icons the widget library and the redesigned pages use. Same 24 box, round caps, 1.9 stroke; `FILLED` ones are
// shapes. The controller glyphs (`btn-*`) are a silhouette plus ONE highlighted part (`ACCENT_PART`, filled in the accent colour).
Object.assign(ICONS, {
  help: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM9.4 9.4a2.7 2.7 0 1 1 3.9 2.4c-.9.5-1.3 1-1.3 2M12 17v.4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  chevron: 'M9 6l6 6-6 6',
  select: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM8 12.3l2.9 2.9L16.2 9.5',
  trash: 'M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  target:
    'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13zM15.5 15.5L21 21',
  keyboard: 'M3 6.5h18v11H3zM7 10.5h.01M11 10.5h.01M15 10.5h.01M18 10.5h.01M7.5 14.5h9',
  play: 'M8 5l9 7-9 7z',
  stop: 'M7 7h10v10H7z',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 9.2a2.8 2.8 0 1 0 0 5.6a2.8 2.8 0 0 0 0-5.6z',
  eyeoff:
    'M3 3l18 18M10.6 5.1A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.5 6.8C3.8 8.6 2 12 2 12s3.6 7 10 7c1.6 0 3-.4 4.3-1M9.9 9.9a2.8 2.8 0 0 0 4.2 4.2',
  lock: 'M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11',
  unlock: 'M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 6.8-1.2',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5',

  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12L4 7.5M12 12v9',
  axes: 'M5 19V5M5 19h14M5 19l8-8M5 5l-1.5 2.5M5 5l1.5 2.5M19 19l-2.5-1.5M19 19l-2.5 1.5',
  ruler: 'M3 15l12-12 6 6-12 12zM7 11l2 2M10 8l2 2M13 5l2 2',
  grid: 'M4 4h16v16H4zM4 12h16M12 4v16',
  pillar: 'M7 4h10M7 20h10M9.5 4v16M14.5 4v16',
  pinobj:
    'M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11zM12 7.7a2.3 2.3 0 1 0 0 4.6a2.3 2.3 0 0 0 0-4.6z',
  wrist: 'M8 3h8l1 4H7zM8 21h8l1-4H7zM6.5 7h11v10h-11zM12 9.5V12l2 1.2',
  glass: 'M4 4h16v16H4zM12 4v16M12 4h8v16h-8z',
  ray: 'M4 20L19 5M19 5h-5M19 5v5',
  gravity: 'M12 3v10M7.5 9.5L12 14l4.5-4.5M4 18c2 2.2 5 3 8 3s6-.8 8-3',
  alyx: 'M8 14V8a1.4 1.4 0 0 1 2.8 0v4M10.8 12V6.5a1.4 1.4 0 0 1 2.8 0V12M13.6 12V8a1.4 1.4 0 0 1 2.8 0v6c0 3.3-2 6-5 6-2.6 0-4.4-1.5-5.4-3.6L4 12.8M18 4a6 6 0 0 1 3 5',
  people:
    'M9 11a3.2 3.2 0 1 0 0-6.4a3.2 3.2 0 0 0 0 6.4zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16.5 5.5a3 3 0 0 1 0 5.8M18 14.3c2 .8 3 2.7 3 5.7',
  refresh: 'M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5',
  sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8',
  palette:
    'M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.8 0-1.2-1-1.5-1-2.7 0-1 .8-1.5 1.8-1.5H17a4 4 0 0 0 4-4C21 6.3 17 3 12 3zM7.5 11h.01M10 7.5h.01M14.5 7.5h.01',
  server: 'M4 4h16v6H4zM4 14h16v6H4zM7.5 7h.01M7.5 17h.01M11 7h6M11 17h6',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9L3.5 9.7l5.9-.8z',
  shield: 'M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6zM8.5 12l2.5 2.5L15.5 9.5',
  tool: 'M14.5 6.5a4 4 0 0 0 5 5L9 22l-3.5-3.5L16 8zM14.5 6.5L17 4M19.5 11.5L20 9',
  bash: 'M4 5h16v14H4zM7.5 9.5l3 2.5-3 2.5M12.5 15h4',
  drag: 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01',
  busy: 'M12 3a9 9 0 0 1 9 9',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 8.5h.01',
  hand2: 'M12 4v8M8 8l4-4 4 4M5 20h14',
  'btn-trigger':
    'M7 5.5c0-1.4 1.1-2.5 2.5-2.5h5C15.9 3 17 4.1 17 5.5V11l-1.4 7.4a2 2 0 0 1-2 1.6h-3.2a2 2 0 0 1-2-1.6L7 11z',
  'btn-grip': 'M6 6c0-1.7 1.3-3 3-3h6c1.7 0 3 1.3 3 3v6c0 4-2.7 7-6 8-3.3-1-6-4-6-8z',
  'btn-stick':
    'M6 9h12a3 3 0 0 1 3 3v3.5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3zM12 6V3M10.5 4.2L12 3l1.5 1.2',
  'btn-stickclick':
    'M6 9h12a3 3 0 0 1 3 3v3.5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3zM12 3.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5z',
  'btn-ax': 'M6 9h12a3 3 0 0 1 3 3v3.5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3zM8.5 14h.01',
  'btn-by': 'M6 9h12a3 3 0 0 1 3 3v3.5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3zM15.5 14h.01',
});

FILLED.push('play', 'stop', 'star');

// the highlighted part of a controller glyph (a filled shape in the accent colour on top of the stroked silhouette)
export const ACCENT_PART = {
  'btn-trigger': 'M7.2 5.8h9.6V10H7.2z',
  'btn-grip': 'M6.2 8h2.6v7H6.2z',
  'btn-stick': 'M12 11.5a2.4 2.4 0 1 0 0 4.8a2.4 2.4 0 0 0 0-4.8z',
  'btn-stickclick': 'M12 11.5a2.4 2.4 0 1 0 0 4.8a2.4 2.4 0 0 0 0-4.8z',
  'btn-ax': 'M8.5 12.6a1.7 1.7 0 1 0 0 3.4a1.7 1.7 0 0 0 0-3.4z',
  'btn-by': 'M15.5 12.6a1.7 1.7 0 1 0 0 3.4a1.7 1.7 0 0 0 0-3.4z',
};

// state tones (colour-blind safe; every tone pairs with a glyph = a stroked icon name) and the one contrast helper
export const TONE = {
  ok: { fg: '#3ecf8e', glyph: 'check', word: 'ok' },
  warn: { fg: '#f5a524', glyph: 'warn', word: 'warn' },
  err: { fg: '#ff5c6c', glyph: 'close', word: 'error' },
  info: { fg: '#4aa3ff', glyph: 'help', word: 'info' },
  idle: { fg: '#8b93a3', glyph: 'minus', word: 'idle' },
  accent: { fg: TOK.accent, glyph: 'point', word: 'accent' },
};

export const toneOf = (t) => TONE[t] || TONE.idle;

// the selected / on look: a surface fill with an accent ring and accent text; `primary` never means "on"
export const SEL = { fill: C.surface2, ring: C.accent, lw: 4, text: C.accent, weight: 650 };

// the label colour and fill of every button style (icons.js BTN is the painter's copy and must stay equal)
// the lock red: a locked object's outline and a Lock button while locked
export const LOCK_RED = '#e5484d';

export const STYLE_PAIRS = {
  plain: { text: TOK.text, bg: TOK.card2 },
  primary: { text: TOK.accentInk, bg: TOK.accent },
  danger: { text: TOK.red, bg: mix(TOK.red, TOK.card2, 0.12) },
  held: { text: '#ffffff', bg: mix(TOK.red, TOK.card2, 0.3) },
  attn: { text: TOK.text, bg: mix('#ffb020', TOK.card2, 0.16) },
  perm1: { text: TOK.text, bg: mix(TOK.green, TOK.card2, 0.09) },
  perm2: { text: TOK.text, bg: mix(TOK.accent, TOK.card2, 0.09) },
  perm3: { text: TOK.text, bg: mix(TOK.red, TOK.card2, 0.08) },
  sel: { text: SEL.text, bg: SEL.fill },
  ghost: { text: TOK.text, bg: TOK.panel },
  // the chat's round Send is always a filled accent disc (never the dark surface): bright with a dark arrow when it can send,
  // a deep accent with a white arrow when the draft is empty (painted at full opacity, `solid`)
  send: { text: TOK.accentInk, bg: TOK.accent },
  sendOff: { text: '#ffffff', bg: mix(TOK.accent, '#000000', 0.6) },
  // a send in flight (amber, shimmering) and a failed one (red, the retry arrow)
  sending: { text: '#1a1206', bg: TOK.amber },
  sendErr: { text: '#ffffff', bg: mix(TOK.red, '#000000', 0.62) },
  locked: { text: '#1b0507', bg: LOCK_RED }, // the Lock / Unlock button of a locked object (dark ink on the lock red)
};

// the icon button's own look: the fill a style paints (a gradient's first stop when it has no flat fill) and its icon colour
export function iconLook(sty) {
  const st = sty || {};
  const fill =
    st.fill || (Array.isArray(st.grad) && st.grad.length ? st.grad[0] : null) || C.surface2;
  return {
    fill,
    grad: Array.isArray(st.grad) ? st.grad : null,
    icon: st.text || C.text,
    solid: !!st.solid,
  };
}

const lin = (v) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const rgb255 = (h) => {
  const s = String(h).replace('#', '');
  const n = parseInt(
    s.length === 3
      ? s
          .split('')
          .map((c) => c + c)
          .join('')
      : s.slice(0, 6),
    16,
  );
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// WCAG contrast ratio of two #hex colours (1..21)
export function contrast(fg, bg) {
  const l = (c) => {
    const [r, g, b] = rgb255(c);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const a = l(fg),
    b = l(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// motion (ms). `press`, `hover`, `confirm`, `toast` are today's values; the rest are the tokens. Only overlays animate.
export const MOTION = {
  press: 160,
  hover: 0,
  confirm: 600,
  toast: 4000,
  hoverIn: 80,
  knob: 140,
  arm: 3000,
  tipDelay: 450,
  shimmer: 1200,
  toastIn: 180,
  pageSlide: 0,
};

// press depression: the pressed overlay shrinks to this fraction of the control (about its centre); ray slop in cm (enter / stay)
export const PRESS_SHRINK = 0.97;

export const SLOP_CM = { enter: 1.0, stay: 1.2 };

// physical cm on a panel of width `panelW` m -> logical units of a layout `W` wide
export const cmUnits = (cm, panelW, W = LW) => (Number(cm) / 100 / (panelW || DEFAULT_GEOM.w)) * W;

// the Debug switch: in-memory, default off; it is persisted in the device's xr-prefs and bound to the menu's Debug button
const dbg = { on: false, subs: new Set() };

export const debugUi = {
  isOn: () => dbg.on,
  set(on) {
    const v = !!on;
    if (v === dbg.on) return dbg.on;
    dbg.on = v;
    for (const fn of [...dbg.subs]) {
      try {
        fn(v);
      } catch {
        /* a bad subscriber must not stop the others */
      }
    }
    return dbg.on;
  },
  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    dbg.subs.add(fn);
    return () => {
      dbg.subs.delete(fn);
    };
  },
};
