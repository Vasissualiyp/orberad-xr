import { buttonOps, headerOps, promptOps, toastOps, toneToastOps } from './ops.js';
import { placeAll, row, secKey, textRows, visible } from './place.js';
import { GAP_ITEM, listItemHeight, sliderHeight } from './placelist.js';
import { FONT, fitLine, markerTone } from './text.js';
import * as T from './theme.js';
import { LEGACY_PAD, fam, fm, headerH, textBox } from './widgets.js';
import { withZoom, zH, zW, zoomNow } from './zoom.js';

// Lays out a page. def: { kind, W = 1024, H, title, sub, chip, host, badge, banner, frame, sym, sections, footer, measure, data }
// -> { spec, overflow, used, limit }; `spec` is the classic spec panel.js draws (rows with explicit boxes, buttons with x/y/w/h).
export function page(def) {
  const d = def || {};
  const kind = d.kind || 'menu',
    W = d.W || zW(),
    m = fm(d.measure);
  const H = zH(d.H || Math.round(T.LW * 0.75));
  const hh = headerH(kind);
  const st = { kind, W, H, m, y: hh, rows: [], buttons: [], rects: [] };
  // the header icon buttons (? help, ‹ back, × close) at the right end of the header; the chips make room
  const hb = (d.headerButtons || []).filter(Boolean);
  let hdrReserve = 0;
  if (hb.length) {
    const sz = Math.max(T.ctrlMin(kind), 56),
      gap = 12,
      y0 = Math.round((hh - sz) / 2) + 2;
    hb.forEach((b, i) =>
      st.buttons.push({
        ...b,
        label: '',
        widget: 'icon',
        style: b.style || 'plain',
        square: true,
        x: W - T.PAD - (hb.length - i) * sz - (hb.length - 1 - i) * gap,
        y: y0,
        w: sz,
        h: sz,
      }),
    );
    hdrReserve = hb.length * sz + (hb.length - 1) * gap + 16;
  }
  // the footer is one button row pinned to the bottom
  let footer = null,
    footerH = 0;
  if (d.footer && visible(d.footer) && secKey(d.footer) === 'buttons') {
    const r = row(d.footer.buttons, {
      x: T.PAD,
      y: 0,
      w: W - 2 * T.PAD,
      h: T.ctrlH(kind, d.footer.h || 'std'),
      measure: m,
      kind,
      cols: d.footer.cols || 0,
    });
    footerH = r.bottom;
    const top = H - T.PAD - footerH;
    footer = r.buttons.map((b) => ({ ...b, y: b.y + top }));
  }
  const limit = footer ? H - T.PAD - footerH - T.GAP : H - T.PAD;
  if (d.banner) {
    st.y += T.GAP;
    textRows(st, String(d.banner), { role: 'meta', maxLines: 2, colour: T.C.danger, weight: 650 });
  }
  placeAll(st, d.sections || []);
  const overflow = st.y > limit + 0.5;
  if (footer) for (const b of footer) st.buttons.push(b);
  const spec = {
    title: d.title || '',
    sub: d.sub || '',
    chip: d.chip || null,
    host: d.host || null,
    badge: d.badge || null,
    banner: null,
    frame: d.frame || 'plain',
    kind,
    sym: d.sym || null,
    headerH: hh,
    data: d.data || null,
    rows: st.rows,
    buttons: st.buttons,
    rects: st.rects,
    ...(st.icons ? { icons: st.icons } : {}),
    ...(hdrReserve ? { hdrReserve } : {}),
    noDraft: true,
    prompt: null,
    draft: '',
    overflow,
  };
  if (zoomNow() !== 1) spec.zoom = zoomNow(); // the spec is laid out for this zoom; panel.js paints it at it
  return { spec, overflow, used: st.y, limit };
}

// How many list rows / sliders of section `sectionIndex` fit in the body, given the other sections (the section's own items set the row height).
export function perPage(def, sectionIndex) {
  const sec = (def.sections || [])[sectionIndex];
  const k = secKey(sec);
  const kind = def.kind || 'menu',
    m = fm(def.measure);
  // a slider section stands for all the slider sections of the page (one per key): they are the items; a list section's items are its rows
  const isItem = (s, i) => (k === 'slider' ? secKey(s) === 'slider' : i === sectionIndex);
  const probe = page({
    ...def,
    sections: def.sections.map((s, i) => (isItem(s, i) ? { space: 0, gap: 0 } : s)),
  });
  const st = { kind, W: def.W || zW(), m };
  let heights = [];
  if (k === 'slider')
    heights = def.sections
      .filter((s) => secKey(s) === 'slider')
      .map((s) => sliderHeight(st, s.slider));
  else if (k === 'list') {
    const hctl = T.ctrlH(kind, sec.h === 'std' ? 'std' : 'compact');
    heights = (sec.list || []).map((r) => Math.max(hctl, listItemHeight(st, r) + 8));
  }
  const hMax = heights.length
    ? Math.max(...heights)
    : k === 'slider'
      ? sliderHeight(st, { label: 'x', value: 0 })
      : T.ctrlH(kind, 'compact');
  const avail = probe.limit - probe.used - (k === 'slider' ? 0 : sec.gap != null ? sec.gap : T.GAP);
  return Math.max(1, Math.floor((avail + GAP_ITEM) / (hMax + GAP_ITEM)));
}

// ---- layout of any spec (also specs not made by page()) -------------------------------------------------------------------------
const LEG = {
  // the sizes the panels drew before the redesign (rows without explicit boxes keep them; layout only fits)
  user: {
    size: FONT.body,
    weight: FONT.weight,
    family: 'sans',
    x: LEGACY_PAD + 66,
    right: LEGACY_PAD + 26,
    shrink: false,
  },
  tool: {
    size: FONT.small,
    weight: 500,
    family: 'mono',
    x: LEGACY_PAD + 48,
    right: LEGACY_PAD,
    shrink: false,
  },
  mono: {
    size: FONT.small,
    weight: 500,
    family: 'mono',
    x: LEGACY_PAD,
    right: LEGACY_PAD,
    shrink: true,
  },
  title: {
    size: FONT.body + 4,
    weight: 700,
    family: 'sans',
    x: LEGACY_PAD,
    right: LEGACY_PAD,
    shrink: true,
  },
  muted: {
    size: FONT.body,
    weight: FONT.weight,
    family: 'sans',
    x: LEGACY_PAD,
    right: LEGACY_PAD,
    shrink: true,
  },
  assistant: {
    size: FONT.body,
    weight: FONT.weight,
    family: 'sans',
    x: LEGACY_PAD,
    right: LEGACY_PAD,
    shrink: true,
  },
  tag: { size: 20, weight: 800, family: 'sans', x: LEGACY_PAD, right: LEGACY_PAD, shrink: true },
};

const COLOUR = {
  user: T.C.text,
  tool: T.C.text,
  mono: '#b8c0d0',
  title: T.C.text,
  muted: T.C.textDim,
  assistant: T.C.text,
  tag: T.C.textDim,
};

// the fitted draw ops of transcript/body rows. `rows` carry {y: baseline, kind, text, ...} and optional explicit size/weight/family/colour/x/w
export function layoutRows(rows, { W = zW(), kind, measure } = {}) {
  const m = fm(measure),
    ops = [];
  const minU = T.font(kind, 'body').min;
  (rows || []).forEach((r, i) => {
    const k = r.kind || 'assistant';
    const base = LEG[k] || LEG.assistant;
    const explicit = r.size != null;
    const size = explicit ? r.size : base.size,
      weight = r.weight || base.weight,
      family = r.family ? fam(r.family) : base.family;
    const x = r.x != null ? r.x : base.x;
    const text = String(r.text == null ? '' : r.text);
    if (r.md) {
      // a markdown row is laid out already (md.js mdRows); panel.js paints its runs (md.js paintRow)
      const sz = r.md.size || size,
        rw = Math.max(1, W - base.right - x);
      ops.push({
        t: 'text',
        id: 'row' + i,
        role: 'row',
        kind: k,
        box: textBox(x, r.y, rw, sz),
        text,
        shown: text,
        size: sz,
        min: sz,
        cut: false,
        shrunk: false,
        data: true,
        weight,
        family,
        x,
        y: r.y,
        colour: r.colour || COLOUR[k] || T.C.text,
        rowKind: k,
        md: r.md,
        right: x + rw,
      });
      return;
    }
    if (k === 'marker') {
      let cx = LEGACY_PAD + 20;
      if (r.label) {
        const lab = String(r.label).replace(/_/g, ' ').toUpperCase();
        const lw = m(lab, 20, 800, 'sans');
        ops.push({
          t: 'text',
          id: 'row' + i + ':label',
          role: 'tag',
          kind: 'marker',
          box: textBox(cx, r.y - 2, lw, 20),
          text: lab,
          shown: lab,
          size: 20,
          min: 20,
          cut: false,
          shrunk: false,
          data: false,
          weight: 800,
          family: 'sans',
          x: cx,
          y: r.y - 2,
          colour: markerTone(r.label),
        });
        cx += lw + 18;
      }
      const sz = FONT.small + 2,
        maxW = W - LEGACY_PAD - 20 - cx;
      const f = fitLine(text, { maxW, size: sz, min: sz, weight: 500, measure: m });
      ops.push({
        t: 'text',
        id: 'row' + i,
        role: 'row',
        kind: 'marker',
        box: textBox(cx, r.y, f.width, sz),
        text,
        shown: f.text,
        size: f.size,
        min: sz,
        cut: f.cut,
        shrunk: f.shrunk,
        data: true,
        weight: 500,
        family: 'sans',
        x: cx,
        y: r.y,
        colour: T.C.text,
      });
      return;
    }
    const maxW = r.w != null ? r.w : Math.max(1, W - base.right - x);
    const min = explicit && r.min != null ? r.min : base.shrink ? Math.min(size, minU) : size;
    const f = fitLine(text, { maxW, size, min, weight, family, measure: m });
    const xx = r.align === 'center' ? x + Math.max(0, Math.round((maxW - f.width) / 2)) : x; // centred text of the empty state
    ops.push({
      t: 'text',
      id: 'row' + i,
      role: 'row',
      kind: k,
      box: textBox(xx, r.y, f.width, f.size),
      text,
      shown: f.text,
      size: f.size,
      min,
      cut: f.cut || !!r.cut,
      shrunk: f.shrunk || !!r.shrunk,
      data: r.data != null ? !!r.data : k === 'user' || k === 'tool',
      weight,
      family,
      x: xx,
      y: r.y,
      colour: r.colour || COLOUR[k] || T.C.text,
      tool: r.tool,
      label: r.label,
      rowKind: k,
    });
  });
  return ops;
}

export function layout(spec, { W = zW(), H, kind, measure } = {}) {
  const s = spec || {};
  const k = kind || s.kind || 'menu',
    m = fm(measure);
  const h = H || s.H || zH(Math.round(T.LW * 0.75));
  const ops = [];
  if (s.variant === 'toast' && s.tone) ops.push(...toneToastOps(s, { W, H: h, m }));
  else if (s.variant === 'toast') ops.push(...toastOps(s, { W, H: h, m }));
  else if (!s.bare) ops.push(...headerOps(s, { W, kind: k, m }));
  for (const ic of s.icons || [])
    ops.push({
      t: 'icon',
      id: ic.id,
      box: { x: ic.x, y: ic.y, w: ic.size, h: ic.size },
      name: ic.name,
      size: ic.size,
      colour: ic.colour || null,
      accent: !!ic.accent,
    });
  for (const o of s.orbs || [])
    ops.push({
      t: 'orb',
      id: o.id || 'orb',
      box: { x: o.cx - o.r, y: o.cy - o.r, w: 2 * o.r, h: 2 * o.r },
      cx: o.cx,
      cy: o.cy,
      r: o.r,
      badge: o.badge,
    });
  for (const r of s.rects || [])
    ops.push({
      t: 'rect',
      id: r.id || 'rect',
      box: { x: r.x, y: r.y, w: r.w, h: r.h },
      fill: r.fill,
      stroke: r.stroke,
      r: r.r,
    });
  if (!s.split) ops.push(...layoutRows(s.rows, { W, kind: k, measure: m }));
  if (s.prompt) ops.push(...promptOps(s, { W, H: h, kind: k, m }));
  ops.push(...buttonOps(s.buttons, { kind: k, measure: m }));
  if (s.overflow) ops.push({ t: 'overflow', id: 'overflow', box: { x: 0, y: 0, w: 0, h: 0 } });
  return ops;
}
