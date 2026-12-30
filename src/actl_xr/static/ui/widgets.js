import { FONT, fitLine, wrap } from './text.js';
import * as T from './theme.js';

export const BTN_PAD = 24; // natural padding of a button label (each side)

export const LABEL_PAD = 16; // the room a painted label keeps from the button edge (each side)

const STRONG = new Set(['primary', 'danger', 'held', 'perm1', 'perm2', 'perm3', 'attn']);

export const weightOf = (style) => (STRONG.has(style) ? 650 : 600);

const NUM_RE = /^(\d+) · ([\s\S]*)$/;

export const iconOk = (n) => !!(n && T.ICONS[n]);

const defMeasure = (t, s) => String(t).length * s * 0.55;

export const fm = (m) => (typeof m === 'function' ? m : defMeasure);

export const fam = (f) => (f === 'mono' ? 'mono' : 'sans');

export const up8 = (v) => Math.ceil(v / 8) * 8;

// ---- geometry helpers --------------------------------------------------------------------------------------------------------
export const LEGACY_PAD = FONT.pad; // the transcript's own inset (text.js chatLayout wraps with it)

export function headerH(kind) {
  const ts = T.font(kind, 'title').size,
    ss = T.font(kind, 'meta').size;
  return Math.max(T.HEADER_H, up8(Math.round(ts * 1.1 + ss * 1.3 + 24)));
}

export const subBase = (hh) => hh - 16;

export const titleBase = (hh, kind) => subBase(hh) - T.font(kind, 'meta').size - 11;

// the glyph box of a text drawn at `baseline`
export const textBox = (x, baseline, w, size) => ({
  x,
  y: baseline - Math.round(size * 0.88),
  w,
  h: Math.round(size * 1.15),
});

// ---- button labels -----------------------------------------------------------------------------------------------------------
export function labelParts(label) {
  const s = String(label == null ? '' : label);
  const m = NUM_RE.exec(s);
  return m ? { num: m[1], rest: m[2] } : { num: null, rest: s };
}

export const iconW = (b, size) => (iconOk(b.sym) ? size * 1.05 + 10 : 0);

export const numW = (parts, size, m) => (parts.num ? m(parts.num, size, 800, 'sans') + 12 : 0);

// the width a button wants at `size` (label + icon + number prefix + padding), never below its minW
export function naturalW(b, size, kind, measure) {
  const m = fm(measure),
    parts = labelParts(b.label != null ? b.label : b.id);
  const text = parts.rest ? m(parts.rest, size, weightOf(b.style), 'sans') : 0;
  const min = b.minW != null ? b.minW : parts.rest || parts.num ? 96 : 72;
  return Math.max(min, Math.ceil(iconW(b, size) + numW(parts, size, m) + text + 2 * BTN_PAD));
}

export const labelSize = (b, kind) => b.size || T.font(kind, 'label').size;

export const labelMin = (b, kind) => Math.min(labelSize(b, kind), T.font(kind, 'label').min);

// How a button's label is drawn: one line shrunk to the minimum size, else two lines when the button is tall enough, else cut with "…".
// -> { lines, size, min, cut, shrunk, parts, iconW, numW }
export function fitLabel(b, { kind, measure } = {}) {
  const m = fm(measure),
    parts = labelParts(b.label != null ? b.label : b.id);
  const size = labelSize(b, kind),
    min = labelMin(b, kind),
    weight = weightOf(b.style);
  const availAt = (s) => b.w - 2 * LABEL_PAD - iconW(b, s) - numW(parts, s, m);
  const out = (lines, s, cut) => ({
    lines,
    size: s,
    min,
    cut,
    shrunk: s < size,
    parts,
    iconW: iconW(b, s),
    numW: numW(parts, s, m),
  });
  if (!parts.rest) return out([''], size, false);
  for (let s = size; s >= min; s -= 2)
    if (m(parts.rest, s, weight, 'sans') <= availAt(s)) return out([parts.rest], s, false);
  for (let s = size; s >= min; s -= 2) {
    if (b.h < 2 * Math.round(s * T.LINE) + 16) continue;
    const lines = wrap(parts.rest, availAt(s), (t) => m(t, s, weight, 'sans'));
    if (lines.length <= 2) return out(lines, s, false);
  }
  const f = fitLine(parts.rest, { maxW: availAt(min), size: min, min, weight, measure: m });
  return out([f.text], min, f.cut);
}

// ---- components --------------------------------------------------------------------------------------------------------------
// A toggle is a button whose label ends ": on" / ": off"; primary when on, plain when off.
// `{ switch: true }` returns the real switch of the redesigned pages (label without ": on / off", sub / sym allowed) instead.
export function toggle(id, label, on, extra = {}) {
  if (extra && extra.switch) {
    const { switch: _s, ...rest } = extra;
    return switchBtn(id, label, on, { ux: true, ...rest });
  }
  return { id, label: `${label}: ${on ? 'on' : 'off'}`, style: on ? 'primary' : 'plain', ...extra };
}

// the device widgets (drawn by panel.js drawWidget, hit as ordinary buttons).
// switchBtn: a card with the label at the left and an on / off switch (a pill with a knob) at the right; one look for every on/off.
export function switchBtn(id, label, on, extra = {}) {
  return {
    id,
    label,
    widget: 'switch',
    on: !!on,
    style: 'plain',
    ...(extra.sub != null || extra.sym || extra.ux ? { ux: true } : {}),
    ...extra,
  };
}

// sliderBtn: one bar (value 0..1); `grad` = [[pos, '#colour'], ...] paints the bar, else the accent fills it up to the knob; a label sits
// in the left 30 % of the box. The bar geometry is sliderGeom (pure: the panel paints with it, the controller maps a ray onto it).
export function sliderBtn(id, label, value, extra = {}) {
  return {
    id,
    label: label || '',
    widget: 'slider',
    value: Math.max(0, Math.min(1, Number(value) || 0)),
    style: 'plain',
    ...extra,
  };
}

// a colour swatch (no text unless a label is given) and the colour / white mode square
export function swatchBtn(id, colour, extra = {}) {
  return { id, label: '', widget: 'swatch', colour, style: 'plain', ...extra };
}

// an icon tile (`glyph` = a name of the registered glyph drawer, null = the "default" slash); a swatch with a null colour is the "default" cell of a colour row
export function glyphBtn(id, glyph, extra = {}) {
  return { id, label: '', widget: 'glyph', glyph, style: 'plain', ...extra };
}

export const SLIDER_LABEL_FRAC = 0.3;

export function sliderGeom(box, hasLabel) {
  const b = box || { x: 0, y: 0, w: 0, h: 0 };
  const pad = Math.round(b.h * 0.42);
  const x0 = b.x + (hasLabel ? Math.round(b.w * SLIDER_LABEL_FRAC) : 0) + pad,
    x1 = b.x + b.w - pad;
  return {
    x0,
    x1: Math.max(x0 + 1, x1),
    cy: b.y + b.h / 2,
    th: Math.round(b.h * 0.34),
    r: Math.round(b.h * 0.3),
  };
}

// the 0..1 value of panel-x `x` on a slider box (clamped)
export function sliderValue(box, hasLabel, x, steps) {
  const g = sliderGeom(box, hasLabel);
  const v = Math.max(0, Math.min(1, (Number(x) - g.x0) / (g.x1 - g.x0)));
  return steps >= 1 ? Math.round(v * Math.floor(steps)) / Math.floor(steps) : v; // `steps` quantises (absent = as before)
}

// ‹ N / M ›; `page` is 0-based, the label counts from 1. prev/next are disabled at the ends unless extra.wrap (a pager that wraps round).
export function pager(prevId, nextId, page, pages, extra = {}) {
  const { wrap: wraps = false, ...rest } = extra;
  const n = Math.max(1, Number(pages) || 1),
    p = Math.max(0, Math.min(n - 1, Number(page) || 0));
  return [
    {
      id: prevId,
      label: '',
      sym: 'back',
      style: 'plain',
      minW: 72,
      disabled: !wraps && p <= 0,
      ...rest,
    },
    {
      id: `${prevId}-n`,
      label: `${p + 1} / ${n}`,
      style: 'ghost',
      disabled: true,
      static: true,
      minW: 96,
      ...rest,
    },
    {
      id: nextId,
      label: '',
      sym: 'next',
      style: 'plain',
      minW: 72,
      disabled: !wraps && p >= n - 1,
      ...rest,
    },
  ];
}

// ---- the widget catalogue --------------------------------------------------------------------------------------
// Every constructor returns an ordinary Btn (or a list of them): {id, label, widget, ...}. Hit testing, the press dispatch, `__xr.press`
// and the audit see plain buttons; panel.js drawWidget paints the `widget` value; sizes come only from the theme.js tokens (zoom-safe).
export const UX_WIDGETS = [
  'seg',
  'value',
  'tile',
  'tabs',
  'navrow',
  'row',
  'card',
  'chip',
  'pill',
  'steps',
  'progress',
  'field',
  'icon',
];

const slug = (s) =>
  String(s == null ? '' : s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24) || 'x';

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

const inert = { static: true, disabled: true }; // non-interactive widgets: hit testing and hover skip them (like the pager's counter)

// the pill of a header or a row: {text, tone}; tone in T.TONE
export const pillOf = (text, tone = 'idle') => ({
  text: String(text == null ? '' : text),
  tone: T.TONE[tone] ? tone : 'idle',
});

// one segmented track: the options share it, the selected one is a raised pill with a ring. `options` = [{key, label, sym, tip, disabled}] (max 6)
export function segmented(
  prefix,
  options,
  value,
  { ids = {}, syms = {}, disabled = false, iconOnly = false } = {},
) {
  const opts = (options || [])
    .slice(0, 6)
    .map((o) => (typeof o === 'string' ? { key: o, label: o } : o));
  const n = opts.length;
  return opts.map((o, i) => ({
    id: ids[o.key] || `${prefix}-${o.key}`,
    label: iconOnly ? '' : String(o.label != null ? o.label : o.key),
    sym: o.sym || syms[o.key] || null,
    widget: 'seg',
    segPos: n === 1 ? 'only' : i === 0 ? 'first' : i === n - 1 ? 'last' : 'mid',
    on: o.key === value,
    style: 'plain',
    key: o.key,
    disabled: !!disabled || !!o.disabled,
    ...(o.tip ? { tip: o.tip } : {}),
  }));
}

// `label  [−] value [+]`: the caption, the two step buttons (hold repeats: `repeat`) and the value; place the four in one `cells` row
export function stepper(id, label, valueText, { decId, incId, disabled = false, w = 220 } = {}) {
  return [
    ...(label
      ? [{ id: `${id}-label`, label: String(label), widget: 'value', style: 'plain', ...inert }]
      : []),
    {
      id: decId || `${id}-dec`,
      label: '',
      sym: 'minus',
      widget: 'icon',
      style: 'plain',
      square: true,
      repeat: true,
      disabled: !!disabled,
      tip: 'Less',
    },
    {
      id: `${id}-value`,
      label: '',
      valueText: String(valueText == null ? '' : valueText),
      widget: 'value',
      style: 'plain',
      w,
      ...inert,
    },
    {
      id: incId || `${id}-inc`,
      label: '',
      sym: 'plus',
      widget: 'icon',
      style: 'plain',
      square: true,
      repeat: true,
      disabled: !!disabled,
      tip: 'More',
    },
  ];
}

// a square icon button (label-less: give `tip`); `badge` = a count on its corner
export function iconBtn(id, sym, { tip, style = 'plain', badge, disabled = false, ...rest } = {}) {
  return {
    id,
    label: '',
    sym,
    widget: 'icon',
    style,
    square: true,
    ...(tip ? { tip } : {}),
    ...(badge != null ? { badge } : {}),
    disabled: !!disabled,
    ...rest,
  };
}

// a card-shaped tile: the icon on top, the label under it; `on` = the selected look
export function tile(id, sym, label, { sub, on = false, style = 'plain', ...rest } = {}) {
  return {
    id,
    label: String(label == null ? '' : label),
    sym: sym || null,
    widget: 'tile',
    style,
    on: !!on,
    ...(sub != null ? { sub: String(sub) } : {}),
    ...rest,
  };
}

// underline tabs: `items` = [{key, label, sym}], `counts` = {key: n}
export function tabs(prefix, items, value, { ids = {}, counts = {} } = {}) {
  const list = (items || []).map((o) => (typeof o === 'string' ? { key: o, label: o } : o)),
    n = list.length;
  return list.map((o, i) => ({
    id: ids[o.key] || `${prefix}-${o.key}`,
    label: String(o.label != null ? o.label : o.key),
    sym: o.sym || null,
    widget: 'tabs',
    style: 'plain',
    on: o.key === value,
    tabPos: n === 1 ? 'only' : i === 0 ? 'first' : i === n - 1 ? 'last' : 'mid',
    ...(counts[o.key] != null ? { count: counts[o.key] } : {}),
    key: o.key,
  }));
}

// a full-width navigation row: leading icon in a circle, title + sub, a status pill and a chevron
export function navRow(
  id,
  { sym, title, sub, pill, chevron = true, data = false, tip, disabled = false } = {},
) {
  return {
    id,
    label: String(title == null ? '' : title),
    widget: 'navrow',
    style: 'plain',
    sym: sym || null,
    chevron: chevron !== false,
    data: !!data,
    disabled: !!disabled,
    ...(sub != null && sub !== '' ? { sub: String(sub) } : {}),
    ...(pill ? { pill: pillOf(pill.text, pill.tone) } : {}),
    ...(tip ? { tip } : {}),
  };
}

// a chip: a pill-shaped toggle / filter (`on` = selected look, `dot` = a colour dot)
export function chip(
  id,
  label,
  { sym, on = false, dot, data = false, tip, disabled = false } = {},
) {
  return {
    id,
    label: String(label == null ? '' : label),
    widget: 'chip',
    style: 'plain',
    on: !!on,
    data: !!data,
    disabled: !!disabled,
    ...(sym ? { sym } : {}),
    ...(dot ? { dot } : {}),
    ...(tip ? { tip } : {}),
  };
}

// a status pill (dot + word in the tone's colour on a tint); not interactive
export function pill(text, tone = 'idle', { id, sym } = {}) {
  return {
    id: id || `pill-${slug(text)}`,
    label: String(text == null ? '' : text),
    widget: 'pill',
    tone: T.TONE[tone] ? tone : 'idle',
    style: 'plain',
    ...(sym ? { sym } : {}),
    ...inert,
  };
}

// n step dots: `done` filled, `current` ringed and larger (wizard progress)
export function steps(n, done, { current, id = 'steps' } = {}) {
  const k = Math.max(1, Math.min(24, Number(n) || 1));
  return {
    id,
    label: '',
    widget: 'steps',
    n: k,
    done: Math.max(0, Math.min(k, Number(done) || 0)),
    current: current == null ? null : Math.max(0, Math.min(k - 1, Number(current))),
    style: 'plain',
    ...inert,
  };
}

// a thin progress bar with a label; `frac` null = indeterminate (the busy shimmer runs over it)
export function progress(id, frac, { tone = 'accent', label = '' } = {}) {
  return {
    id,
    label: String(label || ''),
    widget: 'progress',
    frac: frac == null ? null : clamp01(frac),
    tone: T.TONE[tone] ? tone : 'accent',
    style: 'plain',
    ...inert,
  };
}

// a text field look (a sunken rounded box); the owners keep their focus behaviour. Trailing icon buttons go through the `field` section.
export function field(id, { value = '', placeholder = '', busy = false, ...rest } = {}) {
  return {
    id,
    label: String(value || ''),
    placeholder: String(placeholder || ''),
    widget: 'field',
    style: 'plain',
    filled: !!value,
    busy: !!busy,
    ...rest,
  };
}

// the card with a thumbnail of the `cards` section: {id, thumb, title, sub, pill, actions: [Btn]}; `thumb` is a canvas / ImageBitmap the owner passes
// (never part of the spec signature: a `thumbKey` string is, so a new picture repaints)
export const card = (id, o = {}) => ({ id, ...o });

// confirmation pattern: the armed look of a destructive button (the owner's own confirm state decides when; the draining ring is panel.js setArm)
export const armBtn = (btn, word) => ({
  ...btn,
  style: 'danger',
  label: word != null ? String(word) : btn.label,
  armed: true,
});

// busy: the label becomes the verb ("Sending…") and the shimmer runs (panel.js setBusy)
export const busyBtn = (btn, verb) => ({
  ...btn,
  label: verb != null ? String(verb) : btn.label,
  busy: true,
});

// text of a slider value: scale 100 + unit '%' -> "70%"
export function sliderText(v, { scale = 100, digits = 0, unit = '' } = {}) {
  const x = clamp01(v) * scale;
  return `${digits > 0 ? x.toFixed(digits) : Math.round(x)}${unit}`;
}

// snap a 0..1 value to its detent (`steps` intervals) while it is within `hold` of a step; -> {value, index, held}
export function snapDetent(v, steps, hold = 0.3) {
  const n = Math.max(1, Math.floor(Number(steps) || 1)),
    x = clamp01(v) * n,
    i = Math.round(x);
  const held = Math.abs(x - i) <= hold;
  return { value: held ? i / n : clamp01(v), index: i, held };
}

// hold-to-repeat of the stepper buttons: first repeat after `first` ms, then every `every` ms; -> how many extra steps are due at `now`
export function repeatSteps(downAt, lastAt, now, { first = 400, every = 120 } = {}) {
  if (!(now - downAt >= first)) return { n: 0, lastAt };
  const from = Math.max(lastAt || 0, downAt + first - every);
  const n = Math.floor((now - from) / every);
  return n > 0 ? { n, lastAt: from + n * every } : { n: 0, lastAt: lastAt || 0 };
}

// ray aiming tolerance: the control a ray at (x, y) hits. Inside a control = that control (the first); else the control the hand already
// hovered while the point is within `slop.stay` of its box; else the nearest control within `slop.enter`. Static / disabled ones are never
// picked by slop. -> id | null
export function hitWithSlop(buttons, x, y, prev = null, slop = { enter: 0, stay: 0 }) {
  const list = Array.isArray(buttons) ? buttons : [];
  for (const b of list) if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.id;
  const dist = (b) =>
    Math.hypot(Math.max(b.x - x, 0, x - (b.x + b.w)), Math.max(b.y - y, 0, y - (b.y + b.h)));
  const ok = (b) => !b.static && !b.disabled;
  if (prev != null) {
    const p = list.find((b) => b.id === prev);
    if (p && ok(p) && dist(p) <= (slop.stay || 0)) return p.id;
  }
  let best = null,
    bd = Infinity;
  for (const b of list) {
    if (!ok(b)) continue;
    const d = dist(b);
    if (d <= (slop.enter || 0) && d < bd) {
      best = b;
      bd = d;
    }
  }
  return best ? best.id : null;
}

// the help card (`?` page): rows of [controller glyph] action; glyph in btn-trigger btn-grip btn-stick btn-stickclick btn-ax btn-by
export function helpRows(rows) {
  return (rows || []).map((r) => ({
    glyph: T.ICONS[r.glyph] ? r.glyph : 'help',
    text: String(r.text == null ? '' : r.text),
  }));
}

// a toast with a tone: icon + text on the pill, an accent stripe (`xr-toasts`)
export function toastSpec({ text, tone = 'info', sym } = {}) {
  const t = T.toneOf(tone);
  return {
    variant: 'toast',
    title: String(text == null ? '' : text),
    tone: T.TONE[tone] ? tone : 'idle',
    sym: sym || t.glyph,
    rects: [],
    buttons: [],
    rows: [],
    frame: 'plain',
    kind: 'toast',
  };
}
