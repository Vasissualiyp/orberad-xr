import { P, ROW_KIND, baselineIn, pillBtn, row } from './place.js';
import { fitBlock, fitLine, mix } from './text.js';
import * as T from './theme.js';
import { BTN_PAD, fam, labelMin, labelSize, naturalW, pillOf } from './widgets.js';

export const GAP_ITEM = 8;

function sliderLabel(s) {
  const v = s.value != null ? s.value : '';
  return `${s.label}  ${v}` + (s.changed ? `   (default ${s.def})` : '');
}

export function sliderHeight(st, s) {
  const f = T.font(st.kind, 'meta'),
    lh = Math.round(f.size * T.LINE);
  const fb = fitBlock(sliderLabel(s), {
    w: st.W - 2 * P(st),
    size: f.size,
    min: f.min,
    line: T.LINE,
    maxLines: 2,
    weight: f.weight,
    measure: st.m,
  });
  return Math.max(1, fb.lines.length) * lh + T.ctrlH(st.kind, 'compact');
}

export function placeSlider(st, s) {
  const f = T.font(st.kind, s.changed ? 'heading' : 'meta'),
    lh = Math.round(f.size * T.LINE);
  const fb = fitBlock(sliderLabel(s), {
    w: st.W - 2 * P(st),
    size: f.size,
    min: f.min,
    line: T.LINE,
    maxLines: 2,
    weight: f.weight,
    measure: st.m,
  });
  fb.lines.forEach((line, i) => {
    st.rows.push({
      y: baselineIn(st.y, fb.lineH, fb.size),
      kind: s.changed ? 'title' : 'muted',
      role: s.changed ? 'heading' : 'meta',
      text: line,
      size: fb.size,
      weight: f.weight,
      family: 'sans',
      colour: s.changed ? T.C.text : T.C.textDim,
      x: P(st),
      w: st.W - 2 * P(st),
      data: false,
      cut: fb.cut && i === fb.lines.length - 1,
    });
    st.y += fb.lineH;
  });
  void lh;
  const h = T.ctrlH(st.kind, 'compact'),
    segs = Math.max(1, s.segs || 10),
    on = s.on == null ? -1 : s.on;
  const labelF = T.font(st.kind, 'label').size;
  const sideW = Math.max(72, Math.ceil(st.m('+', labelF, 600, 'sans') + 2 * BTN_PAD)),
    resetW = Math.max(120, Math.ceil(st.m('Reset', labelF, 600, 'sans') + 2 * BTN_PAD));
  const inner = 8,
    total = st.W - 2 * P(st);
  const segW = Math.max(
    40,
    Math.floor((total - 2 * sideW - resetW - 3 * T.GAP - (segs - 1) * inner) / segs),
  );
  let x = P(st);
  const key = s.key;
  const push = (b) => {
    st.buttons.push({ y: st.y, h, ...b });
  };
  push({ id: `t:${key}:dec`, label: '−', x, w: sideW, style: 'plain' });
  x += sideW + T.GAP;
  for (let j = 0; j < segs; j++) {
    push({
      id: `t:${key}:seg:${j}`,
      label: '',
      x,
      w: segW,
      style: j <= on ? 'primary' : 'plain',
      r: 8,
      noText: true,
    });
    x += segW + (j < segs - 1 ? inner : 0);
  }
  x += T.GAP;
  push({ id: `t:${key}:inc`, label: '+', x, w: sideW, style: 'plain' });
  x += sideW + T.GAP;
  push({
    id: `t:${key}:reset`,
    label: 'Reset',
    x,
    w: Math.max(resetW, P(st) + total - x),
    style: s.changed ? 'plain' : 'ghost',
    disabled: !s.changed,
  });
  st.y += h;
}

export function listItemHeight(st, r) {
  const hh = T.font(st.kind, r.role || 'heading'),
    sh = T.font(st.kind, 'meta');
  const text =
    Math.round(hh.size * T.LINE) +
    (r.sub != null && r.sub !== '' ? Math.round(sh.size * T.LINE) : 0);
  return text;
}

export function placeList(st, sec) {
  const hctl = T.ctrlH(st.kind, sec.h === 'std' ? 'std' : 'compact');
  const full = st.W - 2 * P(st);
  (sec.list || []).forEach((r, idx) => {
    const trailing = (r.trailing || []).filter(Boolean);
    const f = T.font(st.kind, r.role || 'heading'),
      sf = T.font(st.kind, 'meta');
    const hasSub = r.sub != null && r.sub !== '';
    const textH = listItemHeight(st, r);
    // trailing buttons right-aligned at their natural widths (capped at 60 % of the row)
    let tw = 0;
    if (trailing.length) {
      const nat = trailing.map((b) => naturalW(b, labelSize(b, st.kind), st.kind, st.m));
      tw = Math.min(
        Math.floor(full * 0.6),
        nat.reduce((a, v) => a + v, 0) + (trailing.length - 1) * T.GAP,
      );
    }
    let btns = [],
      bBottom = st.y;
    if (trailing.length) {
      const r2 = row(trailing, {
        x: st.W - P(st) - tw,
        y: st.y,
        w: tw,
        h: hctl,
        measure: st.m,
        kind: st.kind,
      });
      btns = r2.buttons;
      bBottom = r2.bottom;
    }
    const itemH = Math.max(hctl, textH + 8, bBottom - st.y);
    // a row with an `id` is one button (the whole item); its trailing buttons go BEFORE it in spec.buttons so first-match hit
    // testing gives them priority. `sym` = a leading icon, `pill` = a status pill before the trailing buttons.
    const asBtn = r.id != null;
    let lead = asBtn && r.sym ? Math.round(hctl * 0.8) + 12 : 0;
    let pw = 0,
      pillB = null;
    if (asBtn && r.pill) {
      pillB = pillBtn(pillOf(r.pill.text, r.pill.tone), `${r.id}-pill`, st);
      pw = pillB.w + T.GAP;
    }
    // a narrow (zoomed-in) row gives up its pill, then its icon, before its text is squeezed
    if (pw && full - (tw ? tw + T.GAP : 0) - lead - pw < full * 0.35) {
      pillB = null;
      pw = 0;
    }
    if (lead && full - (tw ? tw + T.GAP : 0) - lead < full * 0.3) lead = 0;
    if (r.selected && !asBtn)
      st.rects.push({
        x: P(st) - 8,
        y: st.y,
        w: full + 16,
        h: itemH,
        r: T.RADIUS.card,
        fill: mix(T.C.accent, T.C.surface, 0.12),
        stroke: T.C.line2,
      });
    // vertical centring of the buttons in the item
    for (const b of btns) {
      b.y += Math.floor((itemH - (bBottom - st.y)) / 2);
      st.buttons.push(b);
    }
    if (r.selected && asBtn)
      st.rects.push({
        x: P(st) - 8,
        y: st.y,
        w: full + 16,
        h: itemH,
        r: T.RADIUS.card,
        fill: mix(T.C.accent, T.C.surface, 0.12),
        stroke: T.C.line2,
      });
    if (asBtn) {
      if (pillB)
        st.buttons.push({
          ...pillB,
          x: st.W - P(st) - tw - (tw ? T.GAP : 0) - pillB.w,
          y: st.y + Math.floor((itemH - 40) / 2),
          h: 40,
        });
      st.buttons.push({
        id: r.id,
        label: '',
        sym: r.sym || null,
        widget: 'row',
        style: 'plain',
        container: true,
        on: !!r.selected,
        lead,
        x: P(st) - 8,
        y: st.y,
        w: full + 16,
        h: itemH,
        ...(r.tip ? { tip: r.tip } : {}),
        ...(r.disabled ? { disabled: true } : {}),
      });
    }
    const maxW = full - (tw ? tw + T.GAP : 0) - lead - pw;
    const topText = st.y + Math.floor((itemH - textH) / 2);
    const lh = Math.round(f.size * T.LINE);
    const hasData = r.data !== false;
    const ft = fitLine(r.text == null ? '' : r.text, {
      maxW,
      size: f.size,
      min: f.min,
      weight: f.weight,
      family: fam(f.family),
      measure: st.m,
    });
    st.rows.push({
      y: baselineIn(topText, lh, ft.size),
      kind: ROW_KIND[r.role || 'heading'] || 'title',
      role: r.role || 'heading',
      text: ft.text,
      size: ft.size,
      weight: f.weight,
      family: fam(f.family),
      colour: r.colour || (r.selected ? T.C.accent : T.C.text),
      x: P(st) + lead,
      w: maxW,
      data: hasData,
      cut: ft.cut,
      shrunk: ft.shrunk,
    });
    if (hasSub) {
      const slh = Math.round(sf.size * T.LINE);
      const fs = fitLine(r.sub, {
        maxW,
        size: sf.size,
        min: sf.min,
        weight: sf.weight,
        measure: st.m,
      });
      st.rows.push({
        y: baselineIn(topText + lh, slh, fs.size),
        kind: 'muted',
        role: 'meta',
        text: fs.text,
        size: fs.size,
        weight: sf.weight,
        family: 'sans',
        colour: T.C.textDim,
        x: P(st) + lead,
        w: maxW,
        data: hasData,
        cut: fs.cut,
        shrunk: fs.shrunk,
      });
    }
    st.y += itemH + (idx < sec.list.length - 1 ? GAP_ITEM : 0);
  });
}

// One row of free cells: a cell with `w` has that width, `square: true` is as wide as the row is high, the others share what is left
// equally (a bar and a small square button, a row of swatches, one wide switch). `sec.h` is the control height class.
export function placeCells(st, sec) {
  let cells = (sec.cells || []).filter(Boolean);
  const n = cells.length;
  if (!n) return;
  if (cells.every((c) => c.widget === 'seg')) {
    placeSeg(st, sec, cells);
    return;
  } // one continuous track
  const total = st.W - 2 * P(st),
    gap = sec.cellGap != null ? sec.cellGap : T.GAP;
  // `cols` on a non-square row = a grid of `cols` per row (tiles, chips); every row has the same column width
  if (sec.cols > 0 && !sec.square && !sec._grid && n > sec.cols) {
    for (let i = 0; i < n; i += sec.cols) {
      if (i) st.y += sec.rowGap != null ? sec.rowGap : T.GAP;
      placeCells(st, { ...sec, cells: cells.slice(i, i + sec.cols), _grid: sec.cols });
    }
    return;
  }
  if (sec._grid) {
    const cw = Math.floor((total - (sec._grid - 1) * gap) / sec._grid);
    cells = cells.map((c) => (c.w != null || c.square ? c : { ...c, w: cw }));
  }
  const isTile = cells.every((c) => c.widget === 'tile');
  // `square`: n equal squares fill the row, the row is as high as they are wide (swatches, an icon grid)
  const h = sec.square
    ? Math.floor((total - ((sec.cols || n) - 1) * gap) / (sec.cols || n))
    : isTile
      ? tileH(
          st,
          Math.floor(
            (total - ((sec._grid || sec.cols || n) - 1) * gap) / (sec._grid || sec.cols || n),
          ),
        )
      : T.ctrlH(st.kind, sec.h || 'std');
  const fixed = cells.map((c) => (sec.square ? h : c.w != null ? c.w : c.square ? h : 0));
  // a row that cannot hold its explicit widths (a zoomed-in panel) shrinks them (not the squares) before it overflows
  const over =
    fixed.reduce((a, v) => a + v, 0) +
    (n - 1) * gap +
    cells.filter((c, i) => !fixed[i]).length * 96 -
    total;
  if (over > 0 && !sec.square) {
    const idx = cells.map((c, i) => i).filter((i) => cells[i].w != null && !cells[i].square);
    const sum = idx.reduce((a, i) => a + fixed[i], 0);
    if (sum > 0) {
      const k = Math.max(0.3, (sum - over) / sum);
      for (const i of idx) fixed[i] = Math.max(64, Math.floor(fixed[i] * k));
    }
  }
  const free = cells.filter((c, i) => !fixed[i]).length;
  const left = total - fixed.reduce((a, v) => a + v, 0) - (n - 1) * gap;
  const each = free ? Math.floor(left / free) : 0;
  let x = P(st),
    spare = free ? left - each * free : 0;
  cells.forEach((c, i) => {
    let w = sec.square ? h : fixed[i] || each;
    if (!fixed[i] && spare > 0 && c === cells.filter((q, j) => !fixed[j]).slice(-1)[0]) {
      w += spare;
      spare = 0;
    }
    st.buttons.push({ ...c, x, y: st.y, w, h });
    x += w + gap;
  });
  st.y += h;
}

// ---- placement of the new section keys (cells grid / segmented tracks, card, cards, empty, more, steps, chips, field, help) ----
const tileH = (st, cellW) => {
  const base = Math.ceil((T.ctrlH(st.kind, 'big') * 1.25) / 8) * 8;
  return Math.max(base, Math.min(Math.round((cellW * 0.82) / 8) * 8, 232));
};

export const iconsOf = (st) => st.icons || (st.icons = []);

// a segmented track: equal cells sharing one rounded track, no gap; too narrow for the labels = icon-only (when every option has an icon), else
// the options wrap onto more tracks
function placeSeg(st, sec, cells) {
  const total = st.W - 2 * P(st),
    h = T.ctrlH(st.kind, sec.h || 'std'),
    n = cells.length;
  const need = (c) => naturalW(c, labelMin(c, st.kind), st.kind, st.m);
  const maxNeed = Math.max(...cells.map(need));
  let list = cells,
    per = n;
  if (n * maxNeed > total) {
    if (cells.every((c) => c.sym)) list = cells.map((c) => ({ ...c, label: '', iconOnly: true }));
    else per = Math.max(1, Math.floor(total / maxNeed));
  }
  for (let i = 0; i < n; i += per) {
    if (i) st.y += T.GAP;
    const rowC = list.slice(i, i + per),
      m = rowC.length,
      cw = Math.floor(total / m);
    rowC.forEach((c, j) => {
      const x = P(st) + j * cw,
        w = j === m - 1 ? total - cw * (m - 1) : cw;
      st.buttons.push({
        ...c,
        x,
        y: st.y,
        w,
        h,
        segPos: m === 1 ? 'only' : j === 0 ? 'first' : j === m - 1 ? 'last' : 'mid',
      });
    });
    st.y += h;
  }
}

export function placeSteps(st, s) {
  st.buttons.push({ ...s, x: P(st), y: st.y, w: st.W - 2 * P(st), h: 48 });
  st.y += 48;
}
