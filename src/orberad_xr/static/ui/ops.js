import { FONT, fitBlock, fitLine, mix, shortOption } from './text.js';
import * as T from './theme.js';
import {
  LEGACY_PAD,
  SLIDER_LABEL_FRAC,
  UX_WIDGETS,
  fitLabel,
  fm,
  headerH,
  iconOk,
  subBase,
  textBox,
  titleBase,
} from './widgets.js';

// the label zone of the widgets that paint more than one string, and their extra fitted strings (sub line, value, count)
const OWN_TEXT = new Set(['icon', 'row', 'steps']); // paint no label of their own through fitLabel

function uxZone(b, kind, m) {
  const meta = T.font(kind, 'meta');
  // a sub line that does not fit even at its smallest size is dropped on a narrow (zoomed-in) panel unless it is data (then it is cut with an ellipsis)
  const sub = (maxW) => {
    if (b.sub == null || b.sub === '') return {};
    const f = fitLine(String(b.sub), {
      maxW: Math.max(20, maxW),
      size: meta.size,
      min: meta.min,
      weight: meta.weight,
      measure: m,
    });
    return f.cut && !b.data
      ? { subShown: '', subSize: f.size, subCut: false }
      : { subShown: f.text, subSize: f.size, subCut: f.cut };
  };
  switch (b.widget) {
    case 'tile': {
      const z = { ...b, sym: null, w: b.w - 16, h: Math.round(b.h * 0.42) };
      return { zone: z, extra: sub(b.w - 16) };
    }
    case 'tabs': {
      let cw = b.count != null ? Math.ceil(m(String(b.count), meta.size, 700, 'sans') + 18) + 4 : 0;
      if (cw > b.w * 0.4) cw = 0;
      return { zone: { ...b, w: b.w - cw }, extra: { countW: cw } };
    }
    case 'navrow': {
      const lead = Math.round(b.h * 0.62) + 28,
        chev = b.chevron ? 44 : 0;
      let pw = b.pill ? Math.ceil(m(b.pill.text, meta.size, 600, 'sans') + 56) + 16 : 0;
      if (pw && b.w - lead - chev - pw - 24 < b.w * 0.4) pw = 0; // a narrow row drops its pill rather than its title
      const avail = b.w - lead - chev - pw - 24;
      return {
        zone: { ...b, sym: null, w: avail + 32, h: b.sub ? Math.round(b.h * 0.5) : b.h },
        extra: { ...sub(avail), leadW: lead, pillW: pw, iconSize: Math.ceil(b.h * 0.4) },
      };
    }
    case 'chip':
      return { zone: { ...b, w: b.w - (b.dot ? 22 : 0) }, extra: {} };
    case 'pill':
      return { zone: { ...b, sym: null, w: b.w - 36 + 32 }, extra: {} };
    case 'field':
      return {
        zone: { ...b, label: b.label || b.placeholder || '', w: b.w - (b.trail || 0) - 16 },
        extra: {},
      };
    case 'card': {
      const avail = b.w - (b.textX || 0) - (b.pillW || 0) - 24;
      return {
        zone: { ...b, sym: null, w: avail + 32, h: Math.round(b.h * 0.3) },
        extra: sub(avail),
      };
    }
    case 'value':
      return b.valueText != null && b.valueText !== ''
        ? { zone: { ...b, label: b.valueText, sym: null, w: b.w - 8 }, extra: {} }
        : { zone: { ...b, w: b.w + 32 }, extra: {} };
    case 'progress':
      return { zone: { ...b, w: Math.round(b.w * 0.6) }, extra: {} };
    case 'icon':
      return { zone: b, extra: { iconSize: Math.round(b.h * 0.5) } };
    case 'row':
      return { zone: b, extra: { iconSize: Math.round(b.h * 0.5) } };
    default:
      return { zone: b, extra: {} };
  }
}

export function buttonOps(buttons, { kind, measure } = {}) {
  const m = fm(measure);
  return (buttons || []).map((b) => {
    // a slider's label sits in the left 30 % of its box; a switch's label leaves the room of its switch at the right
    let zone =
      b.widget === 'slider' && b.label
        ? { ...b, w: Math.round(b.w * SLIDER_LABEL_FRAC) }
        : b.widget === 'switch'
          ? { ...b, w: Math.round(b.w - 1.5 * b.h - 24) }
          : b;
    let extra = {};
    if (b.widget === 'slider' && b.label && b.valueText) {
      // the value text shares the label zone (right-aligned)
      const f = T.font(kind, 'label'),
        vw = Math.ceil(m(String(b.valueText), f.size, 700, 'sans')) + 12;
      zone = { ...zone, w: Math.max(40, zone.w - vw) };
      extra = { valueW: vw };
    } else if (UX_WIDGETS.includes(b.widget)) {
      const u = uxZone(b, kind, m);
      zone = u.zone;
      extra = u.extra;
    } else if (b.widget === 'switch' && b.sub)
      extra = (() => {
        const meta = T.font(kind, 'meta');
        const f = fitLine(String(b.sub), {
          maxW: Math.max(20, zone.w - 8),
          size: meta.size,
          min: meta.min,
          weight: meta.weight,
          measure: m,
        });
        return { subShown: f.text, subSize: f.size, subCut: f.cut };
      })();
    const lab = fitLabel(zone, { kind, measure: m });
    const noText =
      !!b.noText ||
      (b.label === '' && !b.sym) ||
      (OWN_TEXT.has(b.widget) && b.label === '') ||
      (b.widget === 'seg' && b.iconOnly);
    return {
      t: 'button',
      id: b.id,
      box: { x: b.x, y: b.y, w: b.w, h: b.h },
      text: String(b.label != null ? b.label : b.id),
      shown: lab.lines.join(' '),
      lines: lab.lines,
      size: lab.size,
      min: lab.min,
      cut: (lab.cut || !!extra.subCut) && !noText,
      shrunk: lab.shrunk,
      data: !!b.data,
      full: !!b.full,
      sym: b.sym || null,
      num: lab.parts.num,
      iconW: lab.iconW,
      numW: lab.numW,
      style: b.style || 'plain',
      disabled: !!b.disabled,
      static: !!b.static,
      r: b.r,
      noText,
      ...(b.widget
        ? {
            widget: b.widget,
            value: b.value,
            on: !!b.on,
            grad: b.grad || null,
            colour: b.colour || null,
            thumb: b.thumb || null,
            picked: !!b.picked,
            mode: b.mode || null,
            glyph: b.glyph || null,
          }
        : {}),
      ...(b.widget &&
      (b.ux || UX_WIDGETS.includes(b.widget) || b.valueText || b.steps || b.def != null)
        ? {
            ux: true,
            sub: b.sub || null,
            valueText: b.valueText != null ? String(b.valueText) : null,
            steps: b.steps || null,
            def: b.def != null ? b.def : null,
            tone: b.tone || null,
            pill: b.pill || null,
            segPos: b.segPos || null,
            tabPos: b.tabPos || null,
            count: b.count != null ? b.count : null,
            badge: b.badge != null ? b.badge : null,
            dot: b.dot || null,
            chevron: !!b.chevron,
            container: !!b.container,
            armed: !!b.armed,
            busy: !!b.busy,
            tip: b.tip || null,
            frac: b.frac === undefined ? null : b.frac,
            n: b.n || null,
            done: b.done || null,
            current: b.current,
            image: b.image || null,
            thumbW: b.thumbW || 0,
            textX: b.textX || 0,
            lead: b.lead || 0,
            placeholder: b.placeholder || '',
            filled: !!b.filled,
            trail: b.trail || 0,
            iconOnly: !!b.iconOnly,
            ...extra,
          }
        : {}),
    };
  });
}

export function headerOps(spec, { W, kind, m }) {
  const ops = [];
  const hh = spec.headerH || headerH(kind);
  const ts = T.font(kind, 'title'),
    ss = T.font(kind, 'meta');
  const data = spec.data || {};
  const stripeY = 28 + Math.round((hh - T.HEADER_H) / 2);
  ops.push({
    t: 'rect',
    id: 'stripe',
    box: { x: T.PAD, y: stripeY, w: 6, h: 40 },
    fill: T.accentOf(kind),
    r: 3,
  });
  let x = T.PAD + 6 + 16;
  if (spec.badge) {
    ops.push({
      t: 'orb',
      id: 'badge',
      box: { x, y: stripeY - 2, w: 52, h: 52 },
      badge: spec.badge,
      cx: x + 26,
      cy: stripeY + 24,
      r: 26,
    });
    x += 52 + 16;
  } else if (spec.sym && iconOk(spec.sym)) {
    ops.push({
      t: 'icon',
      id: 'sym',
      box: { x, y: stripeY, w: 40, h: 40 },
      name: spec.sym,
      size: 40,
    });
    x += 40 + 16;
  }
  // chips: right-aligned, at most 45 % of the width; the host goes to a dot first, then every label is cut
  const cs = [];
  const chipH = Math.max(40, Math.round(ss.size * 1.6)),
    cy = 44 - chipH / 2 + (hh - T.HEADER_H) / 2;
  if (spec.chip && spec.chip.text)
    cs.push({
      id: 'chip',
      label: String(spec.chip.text),
      fg: spec.chip.colour || T.C.textDim,
      bg: spec.chip.colour || '#7d8698',
      tint: true,
    });
  if (spec.host && spec.host.text)
    cs.push({
      id: 'host',
      label: String(spec.host.text),
      fg: T.C.text,
      bg: T.C.surface2,
      dot: spec.host.colour || '#7d8698',
    });
  const budget = Math.round(0.45 * W) - (spec.hdrReserve || 0),
    cw = (c) => Math.ceil(m(c.label, ss.size, 600, 'sans') + 32 + (c.dot ? 22 : 0));
  cs.forEach((c) => {
    c.w = cw(c);
    c.shown = c.label;
  });
  const total = () => cs.reduce((a, c) => a + c.w, 0) + (cs.length - 1) * 10;
  if (total() > budget) {
    const h = cs.find((c) => c.id === 'host');
    if (h && h.dot) {
      h.shown = '';
      h.w = chipH;
    }
  }
  if (total() > budget) {
    for (const c of [...cs].reverse()) {
      if (total() <= budget || !c.shown) continue;
      const others = total() - c.w,
        maxLabel = budget - others - 32 - (c.dot ? 22 : 0);
      const f = fitLine(c.label, {
        maxW: Math.max(ss.size * 2, maxLabel),
        size: ss.size,
        min: ss.size,
        weight: 600,
        measure: m,
      });
      c.shown = f.text;
      c.cut = f.cut;
      c.w = Math.ceil(f.width + 32 + (c.dot ? 22 : 0));
    }
  }
  let right = W - T.PAD - (spec.hdrReserve || 0);
  for (const c of cs) {
    right -= c.w;
    ops.push({
      t: 'chip',
      id: c.id,
      box: { x: right, y: cy, w: c.w, h: chipH },
      text: c.label,
      shown: c.shown,
      size: ss.size,
      min: ss.size,
      cut: !!c.cut,
      shrunk: false,
      data: true,
      fg: c.fg,
      bg: c.bg,
      tint: !!c.tint,
      dot: c.dot || null,
    });
    right -= 10;
  }
  const titleMaxW = Math.max(40, right - x - 8),
    tb = titleBase(hh, kind);
  const ft = fitLine(spec.title || '', {
    maxW: titleMaxW,
    size: ts.size,
    min: ts.min,
    weight: ts.weight,
    measure: m,
  });
  ops.push({
    t: 'text',
    id: 'title',
    role: 'title',
    box: textBox(x, tb, ft.width, ft.size),
    text: String(spec.title || ''),
    shown: ft.text,
    size: ft.size,
    min: ts.min,
    cut: ft.cut,
    shrunk: ft.shrunk,
    data: !!data.title,
    weight: ts.weight,
    family: 'sans',
    x,
    y: tb,
    colour: T.C.text,
  });
  if (spec.sub) {
    const fs = fitLine(spec.sub, {
      maxW: W - T.PAD - x - (spec.hdrReserve || 0),
      size: ss.size,
      min: ss.min,
      weight: ss.weight,
      measure: m,
    });
    const sb = subBase(hh);
    ops.push({
      t: 'text',
      id: 'sub',
      role: 'meta',
      box: textBox(x, sb, fs.width, fs.size),
      text: String(spec.sub),
      shown: fs.text,
      size: fs.size,
      min: ss.min,
      cut: fs.cut,
      shrunk: fs.shrunk,
      data: !!data.sub,
      weight: ss.weight,
      family: 'sans',
      x,
      y: sb,
      colour: T.C.textDim,
    });
  }
  ops.push({ t: 'rect', id: 'hairline', box: { x: 16, y: hh, w: W - 32, h: 2 }, fill: T.C.line });
  if (spec.banner) {
    const by = hh + 24,
      fb = fitLine(spec.banner, {
        maxW: W - 2 * T.PAD,
        size: ss.size,
        min: ss.min,
        weight: 650,
        measure: m,
      });
    ops.push({
      t: 'text',
      id: 'banner',
      role: 'meta',
      box: textBox(T.PAD, by, fb.width, fb.size),
      text: String(spec.banner),
      shown: fb.text,
      size: fb.size,
      min: ss.min,
      cut: fb.cut,
      shrunk: fb.shrunk,
      data: !!data.banner,
      weight: 650,
      family: 'sans',
      x: T.PAD,
      y: by,
      colour: T.C.danger,
    });
  }
  return ops;
}

export function toastOps(spec, { W, H, m }) {
  const lines = [spec.title, spec.sub, spec.banner].filter(Boolean);
  const big = spec.size === 'big';
  const lh = big ? 66 : 42,
    top = H / 2 - ((lines.length - 1) * lh) / 2;
  return lines.map((l, i) => {
    const size = i === 0 ? (big ? 54 : 30) : big ? 40 : 26,
      weight = i === 0 ? 650 : 500;
    const f = fitLine(l, { maxW: W - 2 * T.PAD, size, min: size, weight, measure: m });
    const y = top + i * lh + 10;
    return {
      t: 'text',
      id: 'toast' + i,
      role: 'toast',
      box: textBox(W / 2 - f.width / 2, y, f.width, size),
      text: String(l),
      shown: f.text,
      size: f.size,
      min: size,
      cut: f.cut,
      shrunk: false,
      data: true,
      weight,
      family: 'sans',
      x: W / 2,
      y,
      align: 'center',
      colour: '#eef1f7',
    };
  });
}

// a toast with a tone: the tone's icon at the left, the text beside it, an accent stripe at the left edge (painted from the rect)
export function toneToastOps(spec, { W, H, m }) {
  const t = T.toneOf(spec.tone),
    size = 30,
    isz = 44,
    x0 = 56;
  const f = fitLine(String(spec.title || ''), {
    maxW: W - x0 - isz - 16 - T.PAD,
    size,
    min: size,
    weight: 650,
    measure: m,
  });
  const cy = H / 2,
    y = Math.round(cy + size * 0.35);
  return [
    {
      t: 'rect',
      id: 'toast-stripe',
      box: { x: 10, y: Math.round(cy - H * 0.3), w: 10, h: Math.round(H * 0.6) },
      fill: t.fg,
      r: 5,
    },
    {
      t: 'icon',
      id: 'toast-icon',
      box: { x: x0, y: Math.round(cy - isz / 2), w: isz, h: isz },
      name: spec.sym || t.glyph,
      size: isz,
      colour: t.fg,
    },
    {
      t: 'text',
      id: 'toast0',
      role: 'toast',
      box: textBox(x0 + isz + 16, y, f.width, size),
      text: String(spec.title || ''),
      shown: f.text,
      size: f.size,
      min: size,
      cut: f.cut,
      shrunk: false,
      data: true,
      weight: 650,
      family: 'sans',
      x: x0 + isz + 16,
      y,
      colour: '#eef1f7',
    },
  ];
}

// The chat's prompt box (permission / question): the label, the wrapped text (at most 4 lines, "…" when cut) and, without option buttons, the options
export function promptOps(spec, { W, H, kind, m }) {
  const pr = spec.prompt,
    ops = [];
  const perm = pr.kind === 'permission';
  const bodyBottom = Math.round(H * 0.46);
  const top = pr.box && pr.box.top != null ? pr.box.top : bodyBottom + 8,
    bottom = pr.box && pr.box.bottom != null ? pr.box.bottom : H - 250;
  const x = LEGACY_PAD + 16,
    w = W - 2 * LEGACY_PAD - 32;
  ops.push({
    t: 'rect',
    id: 'promptbox',
    box: { x: LEGACY_PAD - 6, y: top, w: W - 2 * LEGACY_PAD + 12, h: Math.max(60, bottom - top) },
    fill: 'prompt',
    perm,
    r: 24,
  });
  const lab = perm ? 'PERMISSION' : 'QUESTION';
  ops.push({
    t: 'text',
    id: 'promptlabel',
    role: 'tag',
    box: textBox(x, top + 38, m(lab, 20, 800, 'sans'), 20),
    text: lab,
    shown: lab,
    size: 20,
    min: 20,
    cut: false,
    data: false,
    weight: 800,
    family: 'sans',
    x,
    y: top + 38,
    colour: perm ? T.C.danger : T.C.warn,
  });
  const size = FONT.body - 2,
    family = perm ? 'mono' : 'sans',
    weight = 500;
  const f = T.font(kind, 'body');
  const bh = Math.max(60, bottom - top) - 80 - 12;
  const fb = fitBlock(String(pr.text || ''), {
    w,
    h: bh,
    size,
    min: Math.min(size, f.min),
    line: FONT.line,
    maxLines: 4,
    weight,
    family,
    measure: m,
  });
  let ty = top + 80;
  fb.lines.forEach((line, i) => {
    ops.push({
      t: 'text',
      id: 'prompt' + i,
      role: 'prompt',
      box: textBox(x, ty, m(line, fb.size, weight, family), fb.size),
      text: line,
      shown: line,
      size: fb.size,
      min: Math.min(size, f.min),
      cut: fb.cut && i === fb.lines.length - 1,
      data: true,
      weight,
      family,
      x,
      y: ty,
      colour: perm ? mix(T.C.danger, T.C.text, 0.65) : T.C.text,
    });
    ty += fb.lineH;
  });
  const hasOpt = (spec.buttons || []).some((b) => String(b.id).startsWith('opt-'));
  if (!hasOpt) {
    let oy = ty + 6;
    for (const [i, o] of (Array.isArray(pr.options) ? pr.options : []).entries()) {
      if (oy > bottom - 10) break;
      const fo = fitLine(`${o.n} · ${shortOption(o.label, 300)}`, {
        maxW: w,
        size: FONT.small,
        min: FONT.small,
        weight: 500,
        measure: m,
      });
      ops.push({
        t: 'text',
        id: 'promptopt' + i,
        role: 'row',
        box: textBox(x, oy, fo.width, FONT.small),
        text: String(o.label),
        shown: fo.text,
        size: fo.size,
        min: FONT.small,
        cut: fo.cut,
        data: true,
        weight: 500,
        family: 'sans',
        x,
        y: oy,
        colour: T.C.textDim,
      });
      oy += FONT.small * FONT.line;
    }
  }
  return ops;
}
