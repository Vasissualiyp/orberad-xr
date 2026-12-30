import { pillTint } from './audit.js';
import { BTN, drawIcon, font, rr, symPath } from './icons.js';
import { text } from './paneldraw.js';
import { TOK, alpha, mix } from './text.js';
import * as T from './theme.js';

// ---- the painters of the widget catalogue (one per widget, sharing `box` / `lab` / `ringed`) -----------------------------
const uxTone = (pn, t) => T.toneOf(t).fg;

function uxBox(pn, op, fill, line, lw = 2) {
  // a rounded box in the widget's own radius
  const b = op.box,
    r = op.r != null ? op.r : Math.min(b.h / 2, T.RADIUS.ctrl);
  rr(pn.ctx, b.x, b.y, b.w, b.h, r);
  if (fill) {
    pn.ctx.fillStyle = fill;
    pn.ctx.fill();
  }
  if (line) {
    pn.ctx.lineWidth = lw;
    pn.ctx.strokeStyle = line;
    pn.ctx.stroke();
  }
  return r;
}

function uxSel(pn, op, r) {
  // the selected look: an accent ring inside the box
  const b = op.box,
    lw = T.SEL.lw;
  pn.ctx.lineWidth = lw;
  pn.ctx.strokeStyle = T.SEL.ring;
  rr(pn.ctx, b.x + lw / 2, b.y + lw / 2, b.w - lw, b.h - lw, Math.max(0, r - lw / 2));
  pn.ctx.stroke();
}

export function uxText(pn, s, x, y, size, weight, colour, align = 'left') {
  if (s == null || s === '') return;
  pn.ctx.font = font(size, weight);
  pn.ctx.fillStyle = colour;
  pn.ctx.textAlign = align;
  pn.ctx.textBaseline = 'middle';
  text(pn, String(s), x, y);
}

export const uxAccentIcon = (pn, name, cx, cy, size, colour, lw = 2) => {
  drawIcon(pn.ctx, name, cx, cy, size, colour, lw);
  const part = T.ACCENT_PART[name];
  if (part) {
    const p = symPath(part);
    if (p) {
      pn.ctx.save();
      pn.ctx.translate(cx - size / 2, cy - size / 2);
      pn.ctx.scale(size / 24, size / 24);
      pn.ctx.fillStyle = T.C.accent;
      pn.ctx.fill(p);
      pn.ctx.restore();
    }
  }
};

// one line of a widget: icon, label (fitted by the page builder into op.lines[0]); returns the text start
export function uxSegment(pn, op) {
  const b = op.box,
    pos = op.segPos || 'only',
    R = Math.min(b.h / 2, T.RADIUS.ctrl),
    z = 0;
  const rad =
    pos === 'first'
      ? [R, z, z, R]
      : pos === 'last'
        ? [z, R, R, z]
        : pos === 'mid'
          ? [z, z, z, z]
          : [R, R, R, R];
  rr(pn.ctx, b.x, b.y, b.w, b.h, rad);
  pn.ctx.fillStyle = T.C.sunken;
  pn.ctx.fill();
  pn.ctx.lineWidth = 2;
  pn.ctx.strokeStyle = T.C.line;
  pn.ctx.stroke();
  if (pos === 'mid' || pos === 'first') {
    pn.ctx.fillStyle = T.C.line;
    pn.ctx.fillRect(b.x + b.w - 1, b.y + b.h * 0.22, 2, b.h * 0.56);
  }
  if (op.on) {
    const i = 6;
    rr(pn.ctx, b.x + i, b.y + i, b.w - 2 * i, b.h - 2 * i, Math.max(4, R - i));
    pn.ctx.fillStyle = T.C.raised;
    pn.ctx.fill();
    pn.ctx.lineWidth = T.SEL.lw;
    pn.ctx.strokeStyle = T.SEL.ring;
    pn.ctx.stroke();
  }
  const col = op.on ? T.SEL.text : T.C.text,
    size = op.size,
    lab = (op.lines && op.lines[0]) || '',
    has = !!lab;
  const isz = op.iconW ? Math.round(size * 1.05) : op.sym && !has ? Math.round(b.h * 0.5) : 0;
  pn.ctx.font = font(size, op.on ? 650 : 600);
  const tw = has ? pn.ctx.measureText(lab).width : 0,
    gap = has && isz ? 10 : 0,
    all = isz + gap + tw,
    x0 = b.x + (b.w - all) / 2,
    cy = b.y + b.h / 2;
  if (isz) drawIcon(pn.ctx, op.sym, x0 + isz / 2, cy, isz, col, 2.1);
  uxText(pn, lab, x0 + isz + gap, cy + 1, size, op.on ? 650 : 600, col);
}

export function uxTile(pn, op) {
  const b = op.box,
    r = uxBox(pn, op, op.on ? T.SEL.fill : T.C.surface2, T.C.line);
  if (op.on) uxSel(pn, op, r);
  const col = op.on ? T.SEL.text : T.C.text,
    isz = Math.round(b.h * 0.34);
  if (op.sym) drawIcon(pn.ctx, op.sym, b.x + b.w / 2, b.y + b.h * 0.3, isz, col, 2.2);
  const ls = (op.lines || []).filter(Boolean),
    lh = Math.round(op.size * T.LINE),
    y0 = b.y + b.h * 0.62 - ((ls.length - 1) * lh) / 2 + (op.subShown ? -lh * 0.25 : 0);
  ls.forEach((l, i) =>
    uxText(pn, l, b.x + b.w / 2, y0 + i * lh, op.size, op.on ? 650 : 600, col, 'center'),
  );
  if (op.subShown)
    uxText(
      pn,
      op.subShown,
      b.x + b.w / 2,
      y0 + (ls.length - 1) * lh + Math.round(op.subSize * T.LINE) * 0.95,
      op.subSize,
      500,
      T.C.textDim,
      'center',
    );
}

export function uxTab(pn, op) {
  const b = op.box,
    cy = b.y + b.h / 2 - 3,
    lab = (op.lines && op.lines[0]) || '';
  pn.ctx.fillStyle = T.C.line;
  pn.ctx.fillRect(b.x, b.y + b.h - 2, b.w, 2);
  const col = op.on ? T.C.accent : T.C.textDim,
    w0 = op.countW || 0;
  pn.ctx.font = font(op.size, op.on ? 700 : 600);
  const tw = pn.ctx.measureText(lab).width,
    isz = op.iconW ? Math.round(op.size * 1.05) : 0,
    all = isz + (isz ? 8 : 0) + tw + w0,
    x0 = b.x + (b.w - all) / 2;
  if (isz) drawIcon(pn.ctx, op.sym, x0 + isz / 2, cy, isz, col, 2.1);
  uxText(pn, lab, x0 + isz + (isz ? 8 : 0), cy + 1, op.size, op.on ? 700 : 600, col);
  if (op.count != null) {
    const cw = w0 - 8,
      cx = x0 + isz + (isz ? 8 : 0) + tw + 8,
      ch = Math.round(op.size * 1.3);
    rr(pn.ctx, cx, cy - ch / 2, cw, ch, ch / 2);
    pn.ctx.fillStyle = op.on ? alpha(T.C.accent, 0.22) : T.C.raised;
    pn.ctx.fill();
    uxText(
      pn,
      String(op.count),
      cx + cw / 2,
      cy + 1,
      Math.round(op.size * 0.82),
      700,
      col,
      'center',
    );
  }
  if (op.on) {
    pn.ctx.fillStyle = T.C.accent;
    rr(pn.ctx, b.x + 12, b.y + b.h - 6, b.w - 24, 4, 2);
    pn.ctx.fill();
  }
}

function uxPillAt(pn, x, y, w, h, tone, label, size, colour) {
  // the status pill (dot + word on a tint)
  const c = colour || uxTone(pn, tone);
  rr(pn.ctx, x, y, w, h, h / 2);
  pn.ctx.fillStyle = alpha(c, pillTint(tone, colour));
  pn.ctx.fill(); // the grey (idle) tint is lighter: 4.5:1 for its word
  pn.ctx.beginPath();
  pn.ctx.arc(x + h * 0.48, y + h / 2, h * 0.17, 0, Math.PI * 2);
  pn.ctx.fillStyle = c;
  pn.ctx.fill();
  uxText(pn, label, x + h * 0.48 + h * 0.17 + 10, y + h / 2 + 1, size, 650, c);
}

export function uxNav(pn, op) {
  const b = op.box,
    r = uxBox(
      pn,
      op,
      op.style === 'attn' ? mix('#ffb020', TOK.card2, 0.16) : T.C.surface2,
      op.style === 'attn' ? '#ffb020' : T.C.line,
      op.style === 'attn' ? 3 : 2,
    );
  void r;
  const cy = b.y + b.h / 2,
    d = Math.round(b.h * 0.62),
    cx = b.x + 20 + d / 2;
  pn.ctx.beginPath();
  pn.ctx.arc(cx, cy, d / 2, 0, Math.PI * 2);
  pn.ctx.fillStyle = alpha(T.C.accent, 0.16);
  pn.ctx.fill();
  if (op.sym)
    drawIcon(pn.ctx, op.sym, cx, cy, op.iconSize || Math.round(d * 0.55), T.C.accent, 2.1);
  const tx = b.x + (op.leadW || d + 28),
    ls = (op.lines || []).filter(Boolean),
    lh = Math.round(op.size * T.LINE),
    two = !!op.subShown;
  const ty = cy - (two ? Math.round(op.subSize * T.LINE) / 2 : 0) + (ls.length > 1 ? -lh / 2 : 0);
  ls.forEach((l, i) => uxText(pn, l, tx, ty + i * lh + 1, op.size, 650, T.C.text));
  if (two)
    uxText(
      pn,
      op.subShown,
      tx,
      ty + (ls.length - 1) * lh + Math.round(op.size * T.LINE) * 0.62 + 4,
      op.subSize,
      500,
      T.C.textDim,
    );
  let right = b.x + b.w - 20;
  if (op.chevron) {
    drawIcon(pn.ctx, 'chevron', right - 12, cy, 36, T.C.textDim, 2.2);
    right -= 44;
  }
  if (op.pill) {
    const ph = Math.max(40, Math.round(op.subSize ? op.subSize * 1.6 : op.size * 1.3)),
      pw = op.pillW - 16;
    uxPillAt(
      pn,
      right - pw,
      cy - ph / 2,
      pw,
      ph,
      op.pill.tone,
      op.pill.text,
      op.subSize || Math.round(op.size * 0.8),
    );
  }
}

export function uxRow(pn, op) {
  // a list row: the fill is a page rect behind its text; the button paints the bar, the icon and the hairline
  const b = op.box;
  if (op.on) {
    pn.ctx.fillStyle = T.C.accent;
    rr(pn.ctx, b.x + 2, b.y + 6, 6, b.h - 12, 3);
    pn.ctx.fill();
  }
  if (op.sym)
    drawIcon(
      pn.ctx,
      op.sym,
      b.x + 8 + (op.lead || 0) / 2 + 4,
      b.y + b.h / 2,
      Math.round(b.h * 0.5),
      op.on ? T.C.accent : T.C.text,
      2.1,
    );
}

export function uxCard(pn, op) {
  const b = op.box,
    r = uxBox(pn, op, T.C.surface2, op.on ? T.SEL.ring : T.C.line, op.on ? T.SEL.lw : 2);
  const tw = op.thumbW || 0,
    pad = 8,
    th = b.h - 2 * pad;
  pn.ctx.save();
  rr(pn.ctx, b.x + pad, b.y + pad, tw - pad, th, Math.max(8, r - pad));
  pn.ctx.clip();
  pn.ctx.fillStyle = T.C.sunken;
  pn.ctx.fillRect(b.x + pad, b.y + pad, tw - pad, th);
  const im = op.image;
  if (im && (im.width || im.videoWidth)) {
    const iw = im.width || im.videoWidth,
      ih = im.height || im.videoHeight,
      sc = Math.max((tw - pad) / iw, th / ih),
      dw = iw * sc,
      dh = ih * sc;
    try {
      pn.ctx.drawImage(im, b.x + pad + (tw - pad - dw) / 2, b.y + pad + (th - dh) / 2, dw, dh);
    } catch {
      /* a closed bitmap: the placeholder stays */
    }
  } else
    drawIcon(
      pn.ctx,
      op.glyph && T.ICONS[op.glyph] ? op.glyph : 'image',
      b.x + pad + (tw - pad) / 2,
      b.y + b.h / 2,
      Math.round(th * 0.34),
      T.C.textDim,
      2.2,
    );
  pn.ctx.restore();
  const tx = b.x + (op.textX || tw + 16),
    ls = (op.lines || []).filter(Boolean);
  ls.forEach((l, i) =>
    uxText(
      pn,
      l,
      tx,
      b.y + 18 + op.size * 0.8 + i * Math.round(op.size * T.LINE),
      op.size,
      650,
      T.C.text,
    ),
  );
  if (op.subShown)
    uxText(
      pn,
      op.subShown,
      tx,
      b.y + 18 + op.size * 0.8 + Math.max(1, ls.length) * Math.round(op.size * T.LINE) + 4,
      op.subSize,
      500,
      T.C.textDim,
    );
}

export function uxChip(pn, op) {
  const b = op.box,
    r = uxBox(pn, op, op.on ? T.SEL.fill : T.C.surface2, T.C.line);
  if (op.on) uxSel(pn, op, r);
  const col = op.on ? T.SEL.text : T.C.text,
    lab = (op.lines && op.lines[0]) || '',
    size = op.size;
  pn.ctx.font = font(size, op.on ? 650 : 600);
  const tw = lab ? pn.ctx.measureText(lab).width : 0,
    isz = op.iconW ? Math.round(size * 1.05) : 0,
    dot = op.dot ? 22 : 0;
  const all = dot + isz + (isz ? 8 : 0) + tw,
    x0 = b.x + (b.w - all) / 2,
    cy = b.y + b.h / 2;
  if (dot) {
    pn.ctx.beginPath();
    pn.ctx.arc(x0 + 8, cy, 7, 0, Math.PI * 2);
    pn.ctx.fillStyle = op.dot;
    pn.ctx.fill();
  }
  if (isz) drawIcon(pn.ctx, op.sym, x0 + dot + isz / 2, cy, isz, col, 2.1);
  uxText(pn, lab, x0 + dot + isz + (isz ? 8 : 0), cy + 1, size, op.on ? 650 : 600, col);
}

export function uxSteps(pn, op) {
  const b = op.box,
    n = op.n || 1,
    cy = b.y + b.h / 2,
    gap = Math.min(56, Math.floor((b.w - 40) / Math.max(1, n))),
    x0 = b.x + b.w / 2 - ((n - 1) * gap) / 2;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * gap,
      cur = op.current === i,
      done = i < (op.done || 0);
    pn.ctx.beginPath();
    pn.ctx.arc(x, cy, cur ? 13 : 9, 0, Math.PI * 2);
    if (done) {
      pn.ctx.fillStyle = T.C.accent;
      pn.ctx.fill();
    } else {
      pn.ctx.lineWidth = 3;
      pn.ctx.strokeStyle = T.C.line2;
      pn.ctx.stroke();
    }
    if (cur) {
      pn.ctx.lineWidth = 4;
      pn.ctx.strokeStyle = T.C.accent;
      pn.ctx.stroke();
    }
  }
}

export function uxProgress(pn, op) {
  const b = op.box,
    lab = (op.lines && op.lines[0]) || '',
    col = uxTone(pn, op.tone || 'accent'),
    th = 10,
    y = b.y + b.h - th - 8;
  uxText(pn, lab, b.x, b.y + (b.h - th - 8) / 2, op.size, 600, T.C.textDim);
  if (op.frac != null)
    uxText(
      pn,
      Math.round(op.frac * 100) + '%',
      b.x + b.w,
      b.y + (b.h - th - 8) / 2,
      op.size,
      700,
      T.C.text,
      'right',
    );
  rr(pn.ctx, b.x, y, b.w, th, th / 2);
  pn.ctx.fillStyle = T.C.line;
  pn.ctx.fill();
  const f = op.frac == null ? 0.3 : Math.max(0, Math.min(1, op.frac));
  if (f > 0) {
    rr(pn.ctx, b.x, y, Math.max(th, b.w * f), th, th / 2);
    pn.ctx.fillStyle = col;
    pn.ctx.fill();
  }
}

export function uxField(pn, op) {
  const b = op.box,
    r = uxBox(pn, op, T.C.sunken, op.filled ? T.C.line2 : T.C.line);
  void r;
  const lab = (op.lines && op.lines[0]) || '';
  uxText(
    pn,
    lab,
    b.x + 24,
    b.y + b.h / 2 + 1,
    op.size,
    op.filled ? 500 : 500,
    op.filled ? T.C.text : T.C.textDim,
  );
}

export function uxIcon(pn, op) {
  const b = op.box,
    sty = BTN[op.style] || BTN.plain,
    r = Math.min(b.h / 2, T.RADIUS.ctrl);
  const lk = T.iconLook(sty); // a gradient style (primary) fills its disc too (it painted the dark surface: black on black)
  uxBox(pn, op, lk.fill, op.on ? T.SEL.ring : sty.line || T.C.line, op.on ? T.SEL.lw : 2);
  void r;
  const col = lk.icon,
    cx = b.x + b.w / 2,
    cy = b.y + b.h / 2,
    sz = op.iconSize || Math.round(b.h * 0.5);
  if (op.sym) uxAccentIcon(pn, op.sym, cx, cy, sz, op.on ? T.SEL.text : col, 2.1);
  if (op.badge != null && op.badge !== '' && Number(op.badge) !== 0) {
    const s = String(op.badge),
      br = Math.round(b.h * 0.22);
    pn.ctx.beginPath();
    pn.ctx.arc(b.x + b.w - br * 0.6, b.y + br * 0.6, br, 0, Math.PI * 2);
    pn.ctx.fillStyle = T.C.danger;
    pn.ctx.fill();
    uxText(
      pn,
      s,
      b.x + b.w - br * 0.6,
      b.y + br * 0.6 + 1,
      Math.round(br * 1.1),
      800,
      '#ffffff',
      'center',
    );
  }
}

export function uxValue(pn, op) {
  const b = op.box,
    lab = (op.lines && op.lines[0]) || '';
  if (op.valueText != null && op.valueText !== '') {
    uxBox(pn, op, T.C.sunken, T.C.line);
    uxText(pn, lab, b.x + b.w / 2, b.y + b.h / 2 + 1, op.size, 700, T.C.text, 'center');
  } else uxText(pn, lab, b.x + 8, b.y + b.h / 2 + 1, op.size, 600, T.C.text);
}

export function uxPill(pn, op) {
  const b = op.box,
    lab = (op.lines && op.lines[0]) || '';
  uxPillAt(pn, b.x, b.y, b.w, b.h, op.tone, lab, op.size);
}

export function uxSwitch(pn, op) {
  const b = op.box,
    sty = BTN[op.style] || BTN.plain,
    r = op.r != null ? op.r : Math.min(b.h / 2, T.RADIUS.ctrl),
    cy = b.y + b.h / 2;
  rr(pn.ctx, b.x, b.y, b.w, b.h, r);
  pn.ctx.fillStyle = sty.fill || TOK.card2;
  pn.ctx.fill();
  pn.ctx.lineWidth = 2;
  pn.ctx.strokeStyle = sty.line || TOK.line;
  pn.ctx.stroke();
  const tw = Math.round(b.h * 1.4),
    th = Math.round(b.h * 0.6),
    tx = b.x + b.w - 24 - tw,
    ty = b.y + (b.h - th) / 2,
    kr = th / 2 - 6;
  let x = b.x + 28;
  const lab = (op.lines && op.lines[0]) || '',
    two = !!op.subShown,
    lh = Math.round(op.size * T.LINE);
  if (op.sym) {
    const isz = Math.round(op.size * 1.15);
    drawIcon(pn.ctx, op.sym, x + isz / 2, cy, isz, TOK.text, 2.1);
    x += isz + 12;
  }
  uxText(pn, lab, x, cy + (two ? -Math.round(lh * 0.38) : 1), op.size, sty.weight, TOK.text);
  if (two) uxText(pn, op.subShown, x, cy + Math.round(lh * 0.5), op.subSize, 500, T.C.textDim);
  rr(pn.ctx, tx, ty, tw, th, th / 2);
  pn.ctx.fillStyle = op.on ? TOK.green : '#4b5365';
  pn.ctx.fill();
  const gx = op.on ? tx + th * 0.5 : tx + tw - th * 0.5,
    gy = ty + th / 2,
    gs = th * 0.2; // the glyph sits on the side the knob left: I (on) / O (off)
  pn.ctx.lineWidth = 4;
  pn.ctx.lineCap = 'round';
  pn.ctx.strokeStyle = op.on ? 'rgba(255,255,255,.9)' : 'rgba(255,255,255,.55)';
  if (op.on) {
    pn.ctx.beginPath();
    pn.ctx.moveTo(gx, gy - gs);
    pn.ctx.lineTo(gx, gy + gs);
    pn.ctx.stroke();
  } else {
    pn.ctx.beginPath();
    pn.ctx.arc(gx, gy, gs, 0, Math.PI * 2);
    pn.ctx.stroke();
  }
  pn.ctx.beginPath();
  pn.ctx.arc(op.on ? tx + tw - th / 2 : tx + th / 2, ty + th / 2, kr, 0, Math.PI * 2);
  pn.ctx.fillStyle = '#ffffff';
  pn.ctx.fill();
}
