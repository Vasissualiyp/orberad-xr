import { GAP_ITEM, iconsOf, placeCells, placeList, placeSlider, placeSteps } from './placelist.js';
import { fitBlock } from './text.js';
import * as T from './theme.js';
import {
  LABEL_PAD,
  fam,
  fm,
  iconW,
  labelMin,
  labelParts,
  labelSize,
  naturalW,
  numW,
  pill,
  up8,
  weightOf,
} from './widgets.js';
import { zW } from './zoom.js';

// Places `btns` in the box x/y/w (h = control height). One line when the labels fit (the largest common shrink >= min size; the leftover
// width is shared out); otherwise equal-width columns that wrap onto more lines. A `full` label that cannot fit one line gets a taller
// button (two lines). -> { buttons, bottom }
export function row(
  btns,
  { x = T.PAD, y = 0, w = zW() - 2 * T.PAD, h, measure, kind, cols = 0, gap = T.GAP } = {},
) {
  const list = (btns || []).filter(Boolean);
  const m = fm(measure);
  if (!list.length) return { buttons: [], bottom: y };
  const ch = h || T.ctrlH(kind, 'std');
  const n = list.length;
  const s0 = list.map((b) => labelSize(b, kind)),
    mn = list.map((b) => labelMin(b, kind));
  const maxD = Math.max(0, ...list.map((b, i) => s0[i] - mn[i]));
  const sizeAt = (i, d) => Math.max(mn[i], s0[i] - d);
  const nat = (d) => list.map((b, i) => (b.square ? ch : naturalW(b, sizeAt(i, d), kind, m)));
  const stepsD = [];
  for (let d = 0; d <= maxD + 1; d += 2) stepsD.push(Math.min(d, maxD));
  const out = [];
  const finish = (cells, lines) => {
    // cells: [{i, x, w, line}], lines: heights
    const top = [y];
    for (let l = 0; l < lines.length; l++) top.push(top[l] + lines[l] + gap);
    for (const c of cells) {
      const b = list[c.i];
      out[c.i] = { ...b, x: c.x, y: top[c.line], w: c.w, h: lines[c.line], size: c.size };
    }
    return {
      buttons: out,
      bottom: y + lines.reduce((a, v) => a + v, 0) + (lines.length - 1) * gap,
    };
  };
  const needTall = (i, size, colW) => {
    // a full label that does not fit one line at its smallest size
    const b = list[i];
    if (!b.full) return false;
    const parts = labelParts(b.label != null ? b.label : b.id),
      s = mn[i];
    return (
      m(parts.rest, s, weightOf(b.style), 'sans') >
      colW - 2 * LABEL_PAD - iconW(b, s) - numW(parts, s, m)
    );
  };
  const tallH = (i) => Math.max(ch, up8(2 * Math.round(s0[i] * T.LINE) + 24));
  if (!(cols > 0)) {
    // one line: the largest common shrink at which everything fits
    for (const d of stepsD) {
      const nw = nat(d),
        sum = nw.reduce((a, v) => a + v, 0) + (n - 1) * gap;
      if (sum <= w) {
        const extra = Math.floor((w - sum) / n);
        let cx = x;
        const cells = list.map((b, i) => {
          const cw = nw[i] + extra + (i === n - 1 ? w - sum - extra * n : 0);
          const c = { i, x: cx, w: cw, line: 0, size: sizeAt(i, d) };
          cx += cw + gap;
          return c;
        });
        return finish(cells, [ch]);
      }
    }
  }
  // columns: `cols` given, else as many as the widest label at its smallest size allows
  let ncols = cols > 0 ? Math.min(cols, n) : 0;
  if (!ncols) {
    const need = Math.max(...nat(maxD));
    ncols = Math.max(1, Math.min(n, Math.floor((w + gap) / (need + gap))));
  }
  const colW = Math.floor((w - (ncols - 1) * gap) / ncols);
  let dPick = maxD;
  for (const d of stepsD) {
    const nw = nat(d);
    if (nw.every((v, i) => v <= colW || needTall(i, sizeAt(i, d), colW))) {
      dPick = d;
      break;
    }
  }
  const nlines = Math.ceil(n / ncols);
  const lines = new Array(nlines).fill(ch);
  const cells = list.map((b, i) => {
    const line = Math.floor(i / ncols),
      col = i % ncols;
    const tall = needTall(i, sizeAt(i, dPick), colW);
    if (tall) lines[line] = Math.max(lines[line], tallH(i));
    return { i, x: x + col * (colW + gap), w: colW, line, size: tall ? s0[i] : sizeAt(i, dPick) };
  });
  return finish(cells, lines);
}

// ---- sections ----------------------------------------------------------------------------------------------------------------
export const ROW_KIND = {
  body: 'assistant',
  meta: 'muted',
  heading: 'title',
  mono: 'mono',
  title: 'title',
  tag: 'tag',
};

const ROLE_COLOUR = {
  body: T.C.text,
  heading: T.C.text,
  title: T.C.text,
  meta: T.C.textDim,
  mono: '#b8c0d0',
  tag: T.C.textDim,
};

export const baselineIn = (top, lh, size) => top + Math.round(lh * 0.5 + size * 0.35);

export const P = (st) => (st.pad == null ? T.PAD : st.pad); // the left inset of the section being placed (a card insets its content)

export function textRows(st, text, o) {
  // flows paragraphs top-down; advances st.y
  const {
    role = 'body',
    maxLines = 2,
    data = false,
    colour,
    weight,
    x = P(st),
    w = st.W - 2 * P(st),
    align,
  } = o;
  const f = T.font(st.kind, role);
  const items = Array.isArray(text) ? text : [text];
  for (const it of items) {
    if (it == null) continue;
    const fb = fitBlock(String(it), {
      w,
      size: f.size,
      min: f.min,
      line: T.LINE,
      maxLines,
      weight: weight || f.weight,
      family: fam(f.family),
      measure: st.m,
    });
    fb.lines.forEach((line, i) => {
      st.rows.push({
        y: baselineIn(st.y, fb.lineH, fb.size),
        kind: ROW_KIND[role] || 'assistant',
        role,
        text: line,
        size: fb.size,
        weight: weight || f.weight,
        family: fam(f.family),
        colour: colour || ROLE_COLOUR[role] || T.C.text,
        x,
        w,
        data: !!data,
        cut: fb.cut && i === fb.lines.length - 1,
        shrunk: fb.size < f.size,
        ...(align ? { align } : {}),
      });
      st.y += fb.lineH;
    });
  }
}

// chips flow left to right and wrap
function placeChips(st, sec) {
  const list = (sec.chips || []).filter(Boolean),
    full = st.W - 2 * P(st),
    h = T.ctrlH(st.kind, 'compact');
  let x = P(st),
    y = st.y,
    any = false;
  for (const c of list) {
    const w = Math.min(full, naturalW(c, labelSize(c, st.kind), st.kind, st.m));
    if (any && x + w > P(st) + full + 0.5) {
      x = P(st);
      y += h + T.GAP / 2;
    }
    st.buttons.push({ ...c, x, y, w, h });
    x += w + T.GAP / 2;
    any = true;
  }
  st.y = any ? y + h : st.y;
}

// a text field with trailing icon buttons inside its right end
function placeField(st, sec) {
  const f = sec.field,
    h = T.ctrlH(st.kind, 'std'),
    full = st.W - 2 * P(st),
    tr = (f.trailing || []).filter(Boolean),
    s = h - 16;
  tr.forEach((b, i) =>
    st.buttons.push({
      ...b,
      x: P(st) + full - 8 - (tr.length - i) * s - (tr.length - 1 - i) * 4,
      y: st.y + 8,
      w: s,
      h: s,
      square: true,
    }),
  );
  st.buttons.push({
    ...f,
    container: true,
    x: P(st),
    y: st.y,
    w: full,
    h,
    trail: tr.length * (s + 4),
  });
  st.y += h;
}

// the empty state: an icon, a title, one meta line and an optional primary button, centred
function placeEmpty(st, sec) {
  const e = sec.empty,
    full = st.W - 2 * P(st),
    isz = 96;
  iconsOf(st).push({
    id: 'empty-icon',
    name: e.sym || 'help',
    x: Math.round(P(st) + (full - isz) / 2),
    y: st.y,
    size: isz,
    colour: T.C.textDim,
  });
  st.y += isz + T.GAP;
  if (e.title) textRows(st, e.title, { role: 'heading', maxLines: 2, align: 'center' });
  if (e.text) textRows(st, e.text, { role: 'meta', maxLines: 2, align: 'center' });
  if (e.action) {
    const b = e.action,
      w = Math.min(full, naturalW(b, labelSize(b, st.kind), st.kind, st.m) + 48);
    st.y += T.GAP;
    const r = row([b], {
      x: Math.round(P(st) + (full - w) / 2),
      y: st.y,
      w,
      h: T.ctrlH(st.kind, 'std'),
      measure: st.m,
      kind: st.kind,
    });
    for (const x of r.buttons) st.buttons.push(x);
    st.y = r.bottom;
  }
}

function placeHelp(st, sec) {
  const gsz = 56;
  (sec.help || []).forEach((r, i) => {
    if (i) st.y += T.GAP / 2;
    const y0 = st.y;
    iconsOf(st).push({
      id: `help-${i}`,
      name: r.glyph,
      x: P(st),
      y: y0,
      size: gsz,
      colour: T.C.text,
      accent: true,
    });
    textRows(st, r.text, {
      role: 'body',
      maxLines: 2,
      x: P(st) + gsz + T.GAP,
      w: st.W - 2 * P(st) - gsz - T.GAP,
    });
    if (st.y < y0 + gsz) st.y = y0 + gsz;
  });
}

// cards with a thumbnail at the left: title + pill, sub, actions under them
function placeCards(st, sec) {
  const full = st.W - 2 * P(st),
    kind = st.kind;
  const th = Math.max(168, T.ctrlH(kind, 'big') * 2),
    tw = Math.round((th * 4) / 3),
    hc = T.ctrlH(kind, 'compact');
  (sec.cards || []).forEach((c, idx) => {
    if (idx) st.y += GAP_ITEM + 4;
    const x0 = P(st),
      tx = x0 + tw + T.GAP,
      tmax = x0 + full - tx - T.GAP / 2;
    const acts = (c.actions || []).filter(Boolean);
    const pill = c.pill ? { ...pillBtn(c.pill, `${c.id}-pill`, st) } : null;
    const top = st.y;
    let ay = top + th; // actions sit on the bottom edge of the thumbnail
    let ab = [];
    if (acts.length) {
      const r = row(acts, { x: tx, y: 0, w: tmax, h: hc, measure: st.m, kind, cols: 0 });
      ab = r.buttons;
      ay = top + th - r.bottom - 8;
      ab.forEach((b) => st.buttons.push({ ...b, y: b.y + ay }));
    }
    if (pill)
      st.buttons.push({
        ...pill,
        x: x0 + full - T.GAP / 2 - pill.w - 8,
        y: top + 12,
        h: Math.max(40, Math.round(T.font(kind, 'meta').size * 1.6)),
      });
    st.buttons.push({
      id: c.id,
      label: String(c.title == null ? '' : c.title),
      sub: c.sub != null ? String(c.sub) : '',
      widget: 'card',
      style: 'plain',
      container: true,
      data: c.data !== false,
      image: c.image || null,
      imageKey: c.imageKey || null,
      sym: null,
      glyph: c.sym || 'image',
      thumbW: tw,
      textX: tx - x0,
      pillW: pill ? pill.w + 24 : 0,
      on: !!c.on,
      x: x0,
      y: top,
      w: full,
      h: th,
      ...(c.tip ? { tip: c.tip } : {}),
    });
    st.y = top + th;
  });
}

// the natural size of an inline status pill (a static Btn the page places itself)
export function pillBtn(p, id, st) {
  const f = T.font(st.kind, 'meta');
  return {
    ...pill(p.text, p.tone, { id }),
    size: f.size,
    w: Math.ceil(st.m(p.text, f.size, 600, 'sans') + 56),
  };
}

// a card around nested sections (heading in the tag role), 16 units of inner padding
function placeCardSec(st, sec) {
  const c = sec.card,
    full = st.W - 2 * P(st),
    y0 = st.y,
    pad0 = st.pad,
    inset = 16,
    idx = st.rects.length;
  st.pad = P(st) + inset;
  st.y += inset;
  if (c.heading) textRows(st, String(c.heading).toUpperCase(), { role: 'tag', maxLines: 1 });
  placeAll(st, c.sections || [], c.heading ? 8 : 0);
  st.y += inset;
  st.pad = pad0;
  st.rects.splice(idx, 0, {
    x: P(st),
    y: y0,
    w: full,
    h: st.y - y0,
    r: T.RADIUS.card,
    fill: T.C.surface2,
    stroke: T.C.line,
  });
}

// progressive disclosure: a More / Less row; the nested sections follow when open
function placeMore(st, sec) {
  const m = sec.more,
    open = !!m.open;
  const b = {
    id: m.id,
    label: m.label || (open ? 'Less' : 'More'),
    sym: open ? 'up' : 'down',
    style: 'ghost',
    ...(m.tip ? { tip: m.tip } : {}),
  };
  const r = row([b], {
    x: P(st),
    y: st.y,
    w: st.W - 2 * P(st),
    h: T.ctrlH(st.kind, 'compact'),
    measure: st.m,
    kind: st.kind,
  });
  for (const x of r.buttons) st.buttons.push(x);
  st.y = r.bottom;
  if (open) placeAll(st, m.sections || []);
}

export function placeAll(st, sections, firstGap) {
  let first = true;
  for (const sec of sections) {
    if (!visible(sec)) continue;
    st.y +=
      first && firstGap != null
        ? firstGap
        : sec.gap != null
          ? sec.gap
          : secKey(sec) === 'slider'
            ? GAP_ITEM
            : T.GAP;
    first = false;
    placeSection(st, sec);
  }
}

const SECTION_KEYS = [
  'text',
  'buttons',
  'list',
  'slider',
  'divider',
  'space',
  'cells',
  'chips',
  'card',
  'cards',
  'empty',
  'more',
  'steps',
  'field',
  'help',
];

export const secKey = (sec) => SECTION_KEYS.find((k) => sec && sec[k] !== undefined);

function placeSection(st, sec) {
  const k = secKey(sec);
  if (k === 'text') {
    textRows(st, sec.text, sec);
    if (sec.role === 'heading') st.y += 8;
  } else if (k === 'buttons') {
    const r = row(sec.buttons, {
      x: P(st),
      y: st.y,
      w: st.W - 2 * P(st),
      h: T.ctrlH(st.kind, sec.h || 'std'),
      measure: st.m,
      kind: st.kind,
      cols: sec.cols || 0,
    });
    for (const b of r.buttons) st.buttons.push(b);
    st.y = r.bottom;
  } else if (k === 'list') placeList(st, sec);
  else if (k === 'slider') placeSlider(st, sec.slider);
  else if (k === 'cells') placeCells(st, sec);
  else if (k === 'chips') placeChips(st, sec);
  else if (k === 'card') placeCardSec(st, sec);
  else if (k === 'cards') placeCards(st, sec);
  else if (k === 'empty') placeEmpty(st, sec);
  else if (k === 'more') placeMore(st, sec);
  else if (k === 'steps') placeSteps(st, sec.steps);
  else if (k === 'field') placeField(st, sec);
  else if (k === 'help') placeHelp(st, sec);
  else if (k === 'divider') {
    st.rects.push({ x: P(st), y: st.y, w: st.W - 2 * P(st), h: 2, fill: T.C.line });
    st.y += 2;
  } else if (k === 'space') st.y += Number(sec.space) || 0;
}

export const visible = (sec) => sec && secKey(sec) && !(sec.debug && !T.debugUi.isOn());
