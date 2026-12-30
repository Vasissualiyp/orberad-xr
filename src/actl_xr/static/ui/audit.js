import { mix } from './text.js';
import * as T from './theme.js';
import { layout } from './ui.js';
import { zH, zW } from './zoom.js';

// ---- audit -------------------------------------------------------------------------------------------------------------------
// -> problems[] (empty = good). Each problem is a string that starts with its code: 'outside' | 'overlap' | 'small' | 'cut' | 'cutFull' | 'overflow'.
export const problemCode = (p) => String(p).split(/[\s:]/, 1)[0];

const within = (o, i) =>
  i.x >= o.x - 1 && i.y >= o.y - 1 && i.x + i.w <= o.x + o.w + 1 && i.y + i.h <= o.y + o.h + 1;

const contains = (a, c) => !!a.container && a !== c && within(a.box, c.box);

// (opt-in `ux`): tinyIcon (an icon-only control whose icon is under 0.4 of its height), twoPrimary (more than one live primary
// button on a page), contrast (a label under 4.5:1 on its fill)
function uxProblems(list, kind) {
  const out = [],
    btns = list.filter((o) => o.t === 'button');
  for (const o of btns)
    if (o.iconSize && o.box.h && o.iconSize < 0.4 * o.box.h - 0.5)
      out.push(`tinyIcon ${o.id} icon ${o.iconSize} < 0.4 x ${o.box.h}`);
  const prim = btns.filter((o) => o.style === 'primary' && !o.disabled && !o.static);
  if (prim.length > 1) out.push(`twoPrimary ${prim.map((o) => o.id).join(' / ')}`);
  for (const o of btns) {
    const pair = T.STYLE_PAIRS[o.style || 'plain'];
    if (!pair || o.noText || !o.shown || o.disabled) continue;
    const r = T.contrast(pair.text, pair.bg);
    if (r < 4.5) out.push(`contrast ${o.id} ${r.toFixed(2)} < 4.5 (${o.style})`);
  }
  void kind;
  return out;
}

const inter = (a, b) =>
  a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;

export function audit(ops, { W = zW(), H, kind, ux = false } = {}) {
  const out = [];
  const list = ops || [];
  const boxed = list.filter(
    (o) => (o.t === 'text' || o.t === 'button' || o.t === 'chip' || o.t === 'icon') && o.box,
  );
  const label = (o) =>
    `${o.id}${o.shown != null && o.shown !== '' ? ' "' + String(o.shown).slice(0, 40) + '"' : ''}`;
  const minU = T.font(kind, 'body').min;
  for (const o of list) {
    if (o.t === 'overflow') {
      out.push('overflow: the sections do not fit the panel');
      continue;
    }
    if (!o.box || !['text', 'button', 'chip', 'icon'].includes(o.t)) continue;
    const b = o.box;
    const empty = o.t === 'text' && (o.shown === '' || o.shown == null);
    if (
      !empty &&
      (b.x < -0.5 || b.y < -0.5 || b.x + b.w > W + 0.5 || (H != null && b.y + b.h > H + 0.5))
    )
      out.push(`outside ${label(o)}`);
    if (o.t === 'text' || o.t === 'chip') {
      if (!empty && o.size < minU && !o.exemptSmall)
        out.push(`small ${label(o)} size ${o.size} < ${minU}`);
    } else if (o.t === 'button') {
      if (!o.noText && o.shown && o.size < minU)
        out.push(`small ${label(o)} size ${o.size} < ${minU}`);
      if (
        kind &&
        !T.NO_TARGET.includes(kind) &&
        !o.noTarget &&
        b.h < T.ctrlMin(kind) - 0.5 &&
        !o.static
      )
        out.push(`small ${label(o)} height ${b.h} < ${T.ctrlMin(kind)}`);
    }
    if (o.cut && o.full) out.push(`cutFull ${label(o)}`);
    else if (o.cut && !o.data) out.push(`cut ${label(o)}`);
  }
  for (let i = 0; i < boxed.length; i++) {
    for (let j = i + 1; j < boxed.length; j++) {
      const a = boxed[i],
        c = boxed[j];
      if (!a.box.w || !c.box.w || (a.t === 'text' && !a.shown) || (c.t === 'text' && !c.shown))
        continue;
      if (a.t === 'icon' || c.t === 'icon') continue;
      if (contains(a, c) || contains(c, a)) continue; // a row / card button holds its text and trailing buttons
      if (inter(a.box, c.box)) out.push(`overlap ${label(a)} / ${label(c)}`);
    }
  }
  if (ux) out.push(...uxProblems(list, kind));
  return out;
}

// layout + audit of a spec at the zoom in force (`withZoom`): the fit cases' one call. `H` is the base height in units at zoom 1.
export function fit(spec, { H, kind, measure, ux = false } = {}) {
  const W = zW(),
    h = zH(H);
  return audit(layout(spec, { W, H: h, kind, measure }), { W, H: h, kind, ux });
}

// ---- paint order and label legibility --------------------------------------------------------------------------------------
// A container control (a card with its actions, a list row with trailing buttons, a field with its icons) is placed after what it holds, so
// the hit test (first match wins) gives the inner button; it must be PAINTED first, or its opaque box covers the labels it holds (the Sets /
// Shots cards drew over their Name / Attach / Discard: highlighted by the hover overlay, the text gone). -> the ops, containers first.
export function paintOrder(ops) {
  const list = Array.isArray(ops) ? ops : [];
  const box = (o) => o && o.t === 'button' && o.container;
  return [...list.filter(box), ...list.filter((o) => !box(o))];
}

export const PANEL_BG = '#131721';

// the tint of a status pill's fill (panel.js uxPillAt): the tone at 18 %, the grey idle one at 12 % (at 18 % its muted word was 4.35:1)
export const pillTint = (tone, colour) => (!colour && (tone || 'idle') === 'idle' ? 0.12 : 0.18); // the top of the panel body gradient (panel.js BODY_TOP): the bg of a fill-less control

// the label colour of a control and the fill under it, as panel.js's painters draw them (null: no label / not modelled)
export function labelPair(op, bg = PANEL_BG) {
  if (!op || op.t !== 'button' || op.noText || !op.shown) return null;
  const C = T.C,
    S = T.SEL,
    w = op.widget;
  if (!w) {
    const st = op.style === 'rec' ? 'plain' : op.style || 'plain';
    const p = T.STYLE_PAIRS[st] || T.STYLE_PAIRS.plain;
    return { fg: p.text, bg: st === 'ghost' ? bg : p.bg };
  }
  if (w === 'chip' || w === 'tile')
    return op.on ? { fg: S.text, bg: S.fill } : { fg: C.text, bg: C.surface2 };
  if (w === 'seg') return op.on ? { fg: S.text, bg: C.raised } : { fg: C.text, bg: C.sunken };
  if (w === 'tabs') return { fg: op.on ? C.accent : C.textDim, bg };
  if (w === 'card') return { fg: C.text, bg: C.surface2 };
  if (w === 'navrow')
    return {
      fg: C.text,
      bg: op.style === 'attn' ? mix('#ffb020', T.STYLE_PAIRS.plain.bg, 0.16) : C.surface2,
    };
  if (w === 'field') return { fg: op.filled ? C.text : C.textDim, bg: C.sunken };
  if (w === 'value')
    return { fg: C.text, bg: op.valueText != null && op.valueText !== '' ? C.sunken : bg };
  if (w === 'pill') {
    const fg = T.toneOf(op.tone || 'idle').fg;
    return { fg, bg: mix(fg, bg, pillTint(op.tone || 'idle')) };
  }
  if (w === 'progress') return { fg: C.textDim, bg };
  if (w === 'switch' || w === 'slider') {
    const p = T.STYLE_PAIRS[op.style || 'plain'] || T.STYLE_PAIRS.plain;
    return { fg: T.STYLE_PAIRS.plain.text, bg: op.style === 'ghost' ? bg : p.bg };
  }
  return null;
}

// a control that paints an opaque box over its whole rectangle (what can hide a label painted before it)
const OPAQUE_W = new Set([
  'card',
  'field',
  'navrow',
  'tile',
  'chip',
  'icon',
  'seg',
  'switch',
  'slider',
  'glyph',
  'swatch',
  'mode',
]);

const opaque = (o) =>
  o &&
  o.t === 'button' &&
  (o.widget
    ? OPAQUE_W.has(o.widget) || (o.widget === 'value' && o.valueText)
    : o.style !== 'ghost');

// -> problems[]: `covered ID by ID` (a later-painted opaque control over the label's centre) and `labelContrast ID r < 4.5` (disabled controls
// are drawn at 45 % on purpose and are exempt, like the ux audit)
export function labelProblems(ops, { bg = PANEL_BG, min = 4.5 } = {}) {
  const order = paintOrder((ops || []).filter((o) => o && o.t === 'button' && o.box));
  const out = [];
  order.forEach((o, i) => {
    const pair = labelPair(o, bg);
    if (!pair) return;
    const cx = o.box.x + o.box.w / 2,
      cy = o.box.y + o.box.h / 2;
    const over = order
      .slice(i + 1)
      .find(
        (c) =>
          opaque(c) &&
          cx > c.box.x &&
          cx < c.box.x + c.box.w &&
          cy > c.box.y &&
          cy < c.box.y + c.box.h,
      );
    if (over) out.push(`covered ${o.id} by ${over.id}`);
    if (o.disabled && !(o.static && o.widget === 'pill')) return; // an inert pill is painted at full strength: checked
    const r = T.contrast(pair.fg, pair.bg);
    if (r < min)
      out.push(
        `labelContrast ${o.id} ${r.toFixed(2)} < ${min} (${o.widget || o.style || 'plain'})`,
      );
  });
  return out;
}
