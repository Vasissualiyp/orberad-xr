import { measureFn } from './atlas.js';
import { BTN, PAD, drawIcon, drawOrbBadge, font, glyphDraw, rr } from './icons.js';
import { paintRow as paintMd } from './md.js';
import { uxAccentIcon, uxText } from './panelwidgets.js';
import { FONT, TOK, alpha, markerTone, mix, toolTone } from './text.js';
import * as T from './theme.js';
import { layoutRows } from './ui.js';
import { sliderGeom } from './widgets.js';

// ---- the static layer -------------------------------------------------------------------------------------------
const snap = (pn, v) => Math.round(v * pn.k) / pn.k; // integer device-pixel baselines and x (no sub-pixel smearing of the glyphs)

export const text = (pn, s, x, y) => pn.ctx.fillText(s, snap(pn, x), snap(pn, y));

export function drawBackground(pn, spec) {
  if (spec.bare) return;
  if (spec.variant === 'toast') {
    rr(pn.ctx, 2, 2, pn.W - 4, pn.H - 4, 28);
    pn.ctx.fillStyle = 'rgba(30, 35, 48, .94)';
    pn.ctx.fill();
    pn.ctx.lineWidth = 2;
    pn.ctx.strokeStyle = 'rgba(255, 255, 255, .1)';
    pn.ctx.stroke();
    return;
  }
  rr(pn.ctx, 2, 2, pn.W - 4, pn.H - 4, T.RADIUS.panel);
  if (spec.split) pn.ctx.fillStyle = T.C.surface;
  else {
    const g = pn.ctx.createLinearGradient(0, 0, 0, pn.H);
    g.addColorStop(0, pn.BODY_TOP);
    g.addColorStop(1, pn.BODY_BOT);
    pn.ctx.fillStyle = g;
  }
  pn.ctx.fill();
  const frame = spec.frame || 'plain';
  pn.ctx.lineWidth = frame === 'focus' || frame === 'confirm' ? 5 : 2;
  pn.ctx.strokeStyle =
    frame === 'focus' ? T.accentOf(pn.kind) : frame === 'confirm' ? T.C.danger : T.C.line2;
  pn.ctx.stroke();
  pn.ctx.save();
  rr(pn.ctx, 2, 2, pn.W - 4, pn.H - 4, T.RADIUS.panel);
  pn.ctx.clip();
  pn.ctx.fillStyle = 'rgba(255, 255, 255, .05)';
  pn.ctx.fillRect(0, 2, pn.W, 2);
  pn.ctx.restore();
  if (!spec.split) drawGrips(pn);
}

// the grab pill and the two resize arcs: visual only (hit testing is unchanged); not on the wrist pill or the toasts
export function drawGrips(pn) {
  if (pn.kind === 'exit' || pn.kind === 'toast') return;
  pn.ctx.save();
  pn.ctx.fillStyle = T.C.line2;
  rr(pn.ctx, pn.W / 2 - 48, pn.H - 16, 96, 8, 4);
  pn.ctx.fill();
  pn.ctx.strokeStyle = T.C.line2;
  pn.ctx.lineWidth = 3;
  pn.ctx.lineCap = 'round';
  const e = 12,
    r = 28;
  pn.ctx.beginPath();
  pn.ctx.moveTo(e + r, pn.H - e);
  pn.ctx.arc(e + r, pn.H - e - r, r, Math.PI / 2, Math.PI);
  pn.ctx.stroke();
  pn.ctx.beginPath();
  pn.ctx.moveTo(pn.W - e, pn.H - e - r);
  pn.ctx.arc(pn.W - e - r, pn.H - e - r, r, 0, Math.PI / 2);
  pn.ctx.stroke();
  pn.ctx.restore();
}

function drawChip(pn, op) {
  const { x, y, w: cw, h: ch } = op.box;
  rr(pn.ctx, x, y, cw, ch, ch / 2);
  pn.ctx.fillStyle = op.tint ? alpha(op.bg, 0.16) : op.bg;
  pn.ctx.fill();
  pn.ctx.textBaseline = 'middle';
  pn.ctx.textAlign = 'left';
  if (op.dot && !op.shown) {
    pn.ctx.beginPath();
    pn.ctx.arc(x + cw / 2, y + ch / 2, 7, 0, Math.PI * 2);
    pn.ctx.fillStyle = op.dot;
    pn.ctx.fill();
    pn.ctx.textBaseline = 'alphabetic';
    return;
  }
  let tx = x + 16;
  if (op.dot) {
    pn.ctx.beginPath();
    pn.ctx.arc(x + 20, y + ch / 2, 7, 0, Math.PI * 2);
    pn.ctx.fillStyle = op.dot;
    pn.ctx.fill();
    tx += 18;
  }
  pn.ctx.fillStyle = op.fg;
  pn.ctx.font = font(op.size, 600);
  text(pn, op.shown, tx, y + ch / 2 + 1);
  pn.ctx.textBaseline = 'alphabetic';
}

// one fitted text op (a header line, a body row, a prompt line)
function drawTextOp(pn, op) {
  pn.ctx.font = font(op.size, op.weight, op.family === 'mono' ? FONT.mono : FONT.family);
  pn.ctx.fillStyle = op.colour;
  pn.ctx.textAlign = op.align || 'left';
  pn.ctx.textBaseline = 'alphabetic';
  text(pn, op.shown, op.x, op.y);
  pn.ctx.textAlign = 'left';
}

export function drawOps(pn, ops) {
  for (const op of ops) {
    if (op.t === 'rect') {
      if (op.id === 'promptbox') continue; // drawn by drawPrompt (needs the tone)
      pn.ctx.save();
      if (op.r) {
        rr(pn.ctx, op.box.x, op.box.y, op.box.w, op.box.h, op.r);
        pn.ctx.fillStyle = op.fill;
        pn.ctx.fill();
        if (op.stroke) {
          pn.ctx.lineWidth = 2;
          pn.ctx.strokeStyle = op.stroke;
          pn.ctx.stroke();
        }
      } else {
        pn.ctx.fillStyle = op.fill;
        pn.ctx.fillRect(op.box.x, op.box.y, op.box.w, op.box.h);
      }
      pn.ctx.restore();
    } else if (op.t === 'orb') drawOrbBadge(pn.ctx, op.cx, op.cy, op.r, op.badge);
    else if (op.t === 'icon') {
      if (op.accent)
        uxAccentIcon(
          pn,
          op.name,
          op.box.x + op.box.w / 2,
          op.box.y + op.box.h / 2,
          op.size,
          op.colour || T.C.text,
          2.1,
        );
      else
        drawIcon(
          pn.ctx,
          op.name,
          op.box.x + op.box.w / 2,
          op.box.y + op.box.h / 2,
          op.size,
          op.colour || T.C.text,
          2.1,
        );
    } else if (op.t === 'chip') drawChip(pn, op);
    else if (op.t === 'text' && op.id !== 'row' && !/^row\d/.test(op.id) && !/^prompt/.test(op.id))
      drawTextOp(pn, op);
  }
}

// the body rows: one bubble per user block (.r-user), one box per marker block (.turn.marker), then the fitted text ops
export function drawRows(pn, rows, bodyBottom, clipTop = 104, rowOps = null) {
  if (!Array.isArray(rows) || !rows.length) return;
  const ops = rowOps || layoutRows(rows, { W: pn.W, kind: pn.kind, measure: measureFn });
  pn.ctx.save();
  pn.ctx.beginPath();
  pn.ctx.rect(0, clipTop, pn.W, Math.max(0, bodyBottom - clipTop));
  pn.ctx.clip();
  pn.ctx.textBaseline = 'alphabetic';
  pn.ctx.textAlign = 'left';
  const blocks = new Map();
  rows.forEach((r, i) => {
    const key = r.b != null ? r.kind + ':' + r.b : r.kind + ':i' + i;
    const bl = blocks.get(key) || { kind: r.kind, top: Infinity, bot: -Infinity, label: r.label };
    bl.top = Math.min(bl.top, r.y - FONT.body);
    bl.bot = Math.max(bl.bot, r.y + FONT.body * 0.38);
    if (r.label && !bl.label) bl.label = r.label;
    blocks.set(key, bl);
  });
  for (const bl of blocks.values()) {
    if (bl.kind === 'user') {
      const x0 = PAD + 40,
        y0 = bl.top - 10,
        y1 = bl.bot + 12;
      rr(pn.ctx, x0, y0, pn.W - PAD - x0, y1 - y0, [32, 32, 12, 32]);
      const g = pn.ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, mix(TOK.accent, TOK.card, 0.13));
      g.addColorStop(1, mix(TOK.accent, TOK.card, 0.08));
      pn.ctx.fillStyle = g;
      pn.ctx.fill();
      pn.ctx.lineWidth = 2;
      pn.ctx.strokeStyle = alpha(TOK.accent, 0.22);
      pn.ctx.stroke();
    } else if (bl.kind === 'marker') {
      const tone = markerTone(bl.label);
      const y0 = bl.top - 12,
        y1 = bl.bot + 12;
      rr(pn.ctx, PAD, y0, pn.W - 2 * PAD, y1 - y0, TOK.r2 * 2);
      pn.ctx.fillStyle = tone === TOK.muted ? TOK.card : mix(tone, TOK.card, 0.08);
      pn.ctx.fill();
      pn.ctx.lineWidth = 2;
      pn.ctx.strokeStyle = tone === TOK.muted ? TOK.line : alpha(tone, 0.45);
      pn.ctx.stroke();
    }
  }
  for (const op of ops) {
    if (op.rowKind === 'tool') {
      // a finished tool card of the web chat: dimmed (.55), the tool kind's accent bar and dot, the summary in mono
      pn.ctx.save();
      pn.ctx.globalAlpha = 0.62;
      const tone = toolTone(op.tool);
      pn.ctx.fillStyle = tone;
      pn.ctx.fillRect(PAD, op.y - FONT.small, 6, FONT.small * 1.3);
      pn.ctx.beginPath();
      pn.ctx.arc(PAD + 26, op.y - FONT.small * 0.36, 6, 0, Math.PI * 2);
      pn.ctx.fill();
      drawTextOp(pn, { ...op, colour: TOK.text });
      pn.ctx.restore();
    } else if (op.md)
      paintMd(pn.ctx, op, { TOK, FONT, right: op.right || pn.W - PAD }); // markdown runs
    else drawTextOp(pn, op);
  }
  pn.ctx.restore();
}

export function drawPrompt(pn, spec, ops) {
  const box = ops.find((o) => o.id === 'promptbox');
  if (!box) return;
  const tone = box.perm ? TOK.red : TOK.amber;
  rr(pn.ctx, box.box.x, box.box.y, box.box.w, box.box.h, TOK.r2 * 2);
  pn.ctx.fillStyle = mix(tone, TOK.card, 0.08);
  pn.ctx.fill();
  pn.ctx.strokeStyle = alpha(tone, 0.45);
  pn.ctx.lineWidth = 2;
  pn.ctx.stroke();
  // the kind's icon at the right end of the label row; a permission's command sits in a sunken code block
  const bx = box.box,
    lines = ops.filter((o) => o.t === 'text' && /^prompt\d/.test(o.id));
  drawIcon(pn.ctx, box.perm ? 'shield' : 'help', bx.x + bx.w - 40, bx.y + 28, 30, tone, 2.1);
  if (box.perm && lines.length) {
    const y0 = Math.max(bx.y + 52, lines[0].y - lines[0].size - 8),
      y1 = lines[lines.length - 1].y + lines[lines.length - 1].size * 0.45 + 8;
    rr(pn.ctx, bx.x + 12, y0, bx.w - 24, y1 - y0, 14);
    pn.ctx.fillStyle = T.C.sunken;
    pn.ctx.fill();
    pn.ctx.lineWidth = 2;
    pn.ctx.strokeStyle = T.C.line;
    pn.ctx.stroke();
  }
  for (const op of ops) if (op.t === 'text' && /^prompt/.test(op.id)) drawTextOp(pn, op);
}

export function drawDraft(pn, spec) {
  // .msg: the composer field (rounded 16 px, --card, hairline); a chat's field is `draftH` high and leaves `draftInset` at its right for the buttons inside it
  const draftY = pn.H - 232,
    dh = spec.draftH || 58,
    inset = spec.draftInset || 0;
  rr(pn.ctx, PAD, draftY, pn.W - 2 * PAD, dh, spec.draftH ? dh / 2 : 32);
  pn.ctx.fillStyle = TOK.card;
  pn.ctx.fill();
  pn.ctx.strokeStyle = spec.draft ? TOK.line2 : TOK.line;
  pn.ctx.lineWidth = 2;
  pn.ctx.stroke();
  pn.ctx.font = font(FONT.body - 2, FONT.weight);
  pn.ctx.fillStyle = spec.draft ? TOK.text : TOK.muted;
  pn.ctx.textBaseline = 'middle';
  pn.ctx.textAlign = 'left';
  let dt = String(spec.draft || '');
  if (spec.draftDim) pn.ctx.fillStyle = TOK.muted; // the draft being sent is dimmed
  if (spec.busy) {
    dt = (dt ? dt + '  ' : '') + spec.busy;
    pn.ctx.fillStyle = spec.draftDim ? TOK.muted : TOK[spec.busyTone] || TOK.accent;
  } // "Transcribing…" while voice is on its way
  if (!dt) dt = spec.placeholder || 'Message… (hold A/X to talk)';
  let shown = dt;
  while (shown.length > 1 && pn.ctx.measureText(shown + '…').width > pn.W - 2 * PAD - 48 - inset)
    shown = shown.slice(1);
  if (shown !== dt) shown = '…' + shown.slice(1);
  text(pn, shown, PAD + 24, draftY + (spec.draftH ? dh / 2 + 1 : 30));
  pn.ctx.textBaseline = 'alphabetic';
}

// the device widgets (a switch, a slider bar, a colour swatch, the colour / white mode square); text comes fitted
// from buttonOps (op.lines / op.size), the geometry from sliderGeom
function drawWidget(pn, op) {
  // a status pill is inert (static + disabled for the hit test), not a disabled control: it is painted at full strength
  const b = op.box,
    dis = !!op.disabled && !(op.static && op.widget === 'pill'),
    r = op.r != null ? op.r : Math.min(b.h / 2, T.RADIUS.ctrl);
  const sty = BTN[op.style] || BTN.plain;
  const lab = (op.lines && op.lines[0]) || '';
  const label = (x, align = 'left') => {
    if (!lab) return;
    pn.ctx.font = font(op.size, sty.weight);
    pn.ctx.fillStyle = TOK.text;
    pn.ctx.textAlign = align;
    pn.ctx.textBaseline = 'middle';
    text(pn, lab, x, b.y + b.h / 2 + 1);
  };
  pn.ctx.save();
  pn.ctx.globalAlpha = dis && !sty.solid ? 0.45 : 1;
  if (op.ux && pn.UXP[op.widget]) {
    pn.UXP[op.widget](op);
    pn.ctx.restore();
    return;
  } // the widget catalogue
  const card = () => {
    rr(pn.ctx, b.x, b.y, b.w, b.h, r);
    pn.ctx.fillStyle = sty.fill || TOK.card2;
    pn.ctx.fill();
    pn.ctx.lineWidth = 2;
    pn.ctx.strokeStyle = sty.line || TOK.line;
    pn.ctx.stroke();
  };
  if (op.widget === 'switch') {
    card();
    label(b.x + 28);
    const tw = Math.round(b.h * 1.4),
      th = Math.round(b.h * 0.6),
      tx = b.x + b.w - 24 - tw,
      ty = b.y + (b.h - th) / 2,
      kr = th / 2 - 6;
    rr(pn.ctx, tx, ty, tw, th, th / 2);
    pn.ctx.fillStyle = op.on ? TOK.green : '#4b5365';
    pn.ctx.fill();
    pn.ctx.beginPath();
    pn.ctx.arc(op.on ? tx + tw - th / 2 : tx + th / 2, ty + th / 2, kr, 0, Math.PI * 2);
    pn.ctx.fillStyle = '#ffffff';
    pn.ctx.fill();
  } else if (op.widget === 'slider') {
    card();
    label(b.x + 24);
    const g = sliderGeom(b, !!lab),
      v = Math.max(0, Math.min(1, Number(op.value) || 0)),
      ty = g.cy - g.th / 2,
      kx = g.x0 + (g.x1 - g.x0) * v;
    rr(pn.ctx, g.x0 - g.th / 2, ty, g.x1 - g.x0 + g.th, g.th, g.th / 2);
    if (Array.isArray(op.grad) && op.grad.length) {
      const gr = pn.ctx.createLinearGradient(g.x0, 0, g.x1, 0);
      for (const [pos, col] of op.grad) gr.addColorStop(Math.max(0, Math.min(1, pos)), col);
      pn.ctx.fillStyle = gr;
      pn.ctx.fill();
    } else {
      pn.ctx.fillStyle = '#3a4152';
      pn.ctx.fill();
      pn.ctx.save();
      rr(pn.ctx, g.x0 - g.th / 2, ty, kx - g.x0 + g.th / 2, g.th, g.th / 2);
      pn.ctx.fillStyle = TOK.accent;
      pn.ctx.fill();
      pn.ctx.restore();
    }
    pn.ctx.beginPath();
    pn.ctx.arc(kx, g.cy, g.r, 0, Math.PI * 2);
    pn.ctx.fillStyle = op.thumb || '#ffffff';
    pn.ctx.fill();
    pn.ctx.lineWidth = 5;
    pn.ctx.strokeStyle = '#ffffff';
    pn.ctx.stroke();
    pn.ctx.lineWidth = 2;
    pn.ctx.strokeStyle = 'rgba(0,0,0,.45)';
    pn.ctx.beginPath();
    pn.ctx.arc(kx, g.cy, g.r + 2.5, 0, Math.PI * 2);
    pn.ctx.stroke();
    if (op.ux) {
      // value text in the label zone, the default tick, the detent ticks
      if (op.valueText && lab)
        uxText(
          pn,
          op.valueText,
          g.x0 - Math.round(b.h * 0.42) - 4,
          b.y + b.h / 2 + 1,
          Math.round(op.size),
          700,
          T.C.text,
          'right',
        );
      const marks = [];
      if (op.steps >= 2 && op.steps <= 20)
        for (let i = 0; i <= op.steps; i++) marks.push(i / op.steps);
      pn.ctx.fillStyle = 'rgba(255,255,255,.38)';
      for (const m of marks)
        pn.ctx.fillRect(g.x0 + (g.x1 - g.x0) * m - 1, g.cy + g.th / 2 + 3, 2, 8);
      if (op.def != null) {
        const dx = g.x0 + (g.x1 - g.x0) * Math.max(0, Math.min(1, op.def));
        pn.ctx.fillStyle = '#ffffff';
        pn.ctx.fillRect(dx - 1, g.cy - g.th / 2 - 12, 2, 12);
      }
    }
  } else if (op.widget === 'glyph') {
    // an icon tile; no glyph = the "default" slash
    card();
    if (op.glyph && glyphDraw)
      glyphDraw(pn.ctx, op.glyph, b.x + b.w / 2, b.y + b.h / 2, Math.round(b.h * 0.56), TOK.text);
    else {
      pn.ctx.lineWidth = 5;
      pn.ctx.strokeStyle = TOK.muted;
      pn.ctx.beginPath();
      pn.ctx.moveTo(b.x + b.w * 0.3, b.y + b.h * 0.7);
      pn.ctx.lineTo(b.x + b.w * 0.7, b.y + b.h * 0.3);
      pn.ctx.stroke();
    }
    if (op.picked) {
      pn.ctx.lineWidth = 6;
      pn.ctx.strokeStyle = '#ffffff';
      rr(pn.ctx, b.x + 3, b.y + 3, b.w - 6, b.h - 6, r);
      pn.ctx.stroke();
    }
  } else if (op.widget === 'swatch') {
    rr(pn.ctx, b.x, b.y, b.w, b.h, r);
    pn.ctx.fillStyle = op.colour || TOK.card2;
    pn.ctx.fill();
    if (!op.colour) {
      pn.ctx.lineWidth = 5;
      pn.ctx.strokeStyle = TOK.muted;
      pn.ctx.beginPath();
      pn.ctx.moveTo(b.x + b.w * 0.3, b.y + b.h * 0.7);
      pn.ctx.lineTo(b.x + b.w * 0.7, b.y + b.h * 0.3);
      pn.ctx.stroke();
    }
    pn.ctx.lineWidth = op.picked ? 6 : 2;
    pn.ctx.strokeStyle = op.picked ? '#ffffff' : 'rgba(255,255,255,.35)';
    rr(
      pn.ctx,
      b.x + pn.ctx.lineWidth / 2,
      b.y + pn.ctx.lineWidth / 2,
      b.w - pn.ctx.lineWidth,
      b.h - pn.ctx.lineWidth,
      r,
    );
    pn.ctx.stroke();
    if (lab) {
      const ls = op.lines.filter(Boolean),
        lh = Math.round(op.size * T.LINE);
      pn.ctx.font = font(op.size, 700);
      pn.ctx.fillStyle = '#10131a';
      pn.ctx.textAlign = 'center';
      pn.ctx.textBaseline = 'middle';
      ls.forEach((l, i) =>
        text(pn, l, b.x + b.w / 2, b.y + b.h / 2 + 1 + (i - (ls.length - 1) / 2) * lh),
      );
    }
  } else if (op.widget === 'mode') {
    // the colour / white mode square: a rainbow half and a white half; the current mode's half is ringed
    card();
    const m = Math.round(b.h * 0.2),
      ix = b.x + m,
      iy = b.y + m,
      iw = b.w - 2 * m,
      ih = b.h - 2 * m;
    pn.ctx.save();
    rr(pn.ctx, ix, iy, iw, ih, 10);
    pn.ctx.clip();
    const gr = pn.ctx.createLinearGradient(ix, iy, ix + iw / 2, iy);
    ['#ff3b30', '#ffcc00', '#34c759', '#0a84ff', '#bf5af2'].forEach((c, i, a) =>
      gr.addColorStop(i / (a.length - 1), c),
    );
    pn.ctx.fillStyle = gr;
    pn.ctx.fillRect(ix, iy, iw / 2, ih);
    const wg = pn.ctx.createLinearGradient(ix + iw / 2, iy, ix + iw, iy);
    wg.addColorStop(0, '#ffb25a');
    wg.addColorStop(1, '#cfe3ff');
    pn.ctx.fillStyle = wg;
    pn.ctx.fillRect(ix + iw / 2, iy, iw / 2, ih);
    pn.ctx.restore();
    pn.ctx.lineWidth = 5;
    pn.ctx.strokeStyle = '#ffffff';
    const hx = op.mode === 'white' ? ix + iw / 2 : ix;
    rr(pn.ctx, hx + 2.5, iy + 2.5, iw / 2 - 5, ih - 5, 8);
    pn.ctx.stroke();
  }
  pn.ctx.restore();
}

// a button from its fitted op: label lines (shrunk / wrapped / cut by fitLabel), the icon, the muted number prefix
export function drawButton(pn, op) {
  if (op.widget) return drawWidget(pn, op);
  const b = op.box;
  const sty = BTN[op.style] || BTN.plain;
  const dis = !!op.disabled && !op.static;
  const r = op.r != null ? op.r : Math.min(b.h / 2, T.RADIUS.ctrl);
  pn.ctx.save();
  pn.ctx.globalAlpha = dis ? 0.45 : 1;
  if (sty.glow && !dis) {
    pn.ctx.shadowColor = sty.glow;
    pn.ctx.shadowBlur = 24;
    pn.ctx.shadowOffsetY = 6;
  }
  if (op.style !== 'ghost' || sty.fill) {
    rr(pn.ctx, b.x, b.y, b.w, b.h, r);
    if (sty.grad) {
      const g = pn.ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
      g.addColorStop(0, sty.grad[0]);
      g.addColorStop(1, sty.grad[1]);
      pn.ctx.fillStyle = g;
      pn.ctx.fill();
    } else if (sty.fill) {
      pn.ctx.fillStyle = sty.fill;
      pn.ctx.fill();
    }
  }
  pn.ctx.shadowColor = 'transparent';
  pn.ctx.shadowBlur = 0;
  pn.ctx.shadowOffsetY = 0;
  if (sty.grad) {
    // inset 0 1px 0 rgba(255,255,255,.22)
    pn.ctx.save();
    rr(pn.ctx, b.x, b.y, b.w, b.h, r);
    pn.ctx.clip();
    pn.ctx.fillStyle = 'rgba(255, 255, 255, .22)';
    pn.ctx.fillRect(b.x, b.y + 1, b.w, 2);
    pn.ctx.restore();
  }
  if (sty.line && sty.lw) {
    pn.ctx.lineWidth = sty.lw;
    pn.ctx.strokeStyle = sty.line;
    rr(pn.ctx, b.x + sty.lw / 2, b.y + sty.lw / 2, b.w - sty.lw, b.h - sty.lw, r);
    pn.ctx.stroke();
  }
  if (!op.noText) {
    const size = op.size,
      lines = op.lines,
      lh = Math.round(size * T.LINE);
    pn.ctx.textAlign = 'left';
    pn.ctx.textBaseline = 'middle';
    pn.ctx.font = font(size, sty.weight);
    const textW = Math.max(0, ...lines.map((l) => (l ? pn.ctx.measureText(l).width : 0)));
    const hasText = lines.some(Boolean);
    const tw = op.iconW + op.numW + (hasText ? textW : op.numW ? -12 : -10);
    let x = b.x + (b.w - tw) / 2;
    const cy = b.y + b.h / 2 + 1;
    if (op.iconW) {
      drawIcon(pn.ctx, op.sym, x + size * 0.52, cy - 1, size * 1.05, sty.text, 2.1);
      x += op.iconW;
    }
    if (op.num) {
      pn.ctx.font = font(size, 800);
      pn.ctx.fillStyle = TOK.muted;
      text(pn, op.num, x, cy - ((lines.length - 1) * lh) / 2);
      x += op.numW;
    }
    pn.ctx.font = font(size, sty.weight);
    pn.ctx.fillStyle = sty.text;
    lines.forEach((l, i) => {
      if (l) text(pn, l, x, cy + (i - (lines.length - 1) / 2) * lh);
    });
  }
  pn.ctx.restore();
}
