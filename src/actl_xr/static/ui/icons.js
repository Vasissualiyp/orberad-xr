import { FONT, SYMBOLS, TOK, alpha, mix, stateTone, symbolOf } from './text.js';
import * as T from './theme.js';

// icon tiles are drawn by a function another plugin may register (setGlyphDrawer): its icon set is not part of the boot closure
export let glyphDraw = null;

export function setGlyphDrawer(fn) {
  glyphDraw = typeof fn === 'function' ? fn : null;
}

export const LW = 1024; // logical width: every panel is laid out in 1024-wide units (1 web px ~ 2 units) and rasterised at `px`

export const PAD = FONT.pad;

// .btn variants of the web page (and .btn.perm n1..n3 of the permission dock) by the style names the callers use
export const BTN = {
  plain: { fill: TOK.card2, line: TOK.line, lw: 2, text: TOK.text, weight: 600 },
  rec: { fill: TOK.card2, line: TOK.line, lw: 2, text: TOK.text, weight: 600 },
  primary: {
    grad: [TOK.accent, mix(TOK.accent, TOK.accent2, 0.55)],
    line: null,
    lw: 0,
    text: TOK.accentInk,
    weight: 650,
    glow: alpha(TOK.accent, 0.3),
  },
  danger: {
    fill: mix(TOK.red, TOK.card2, 0.12),
    line: mix(TOK.red, TOK.card2, 0.55),
    lw: 2,
    text: TOK.red,
    weight: 650,
  },
  held: { fill: mix(TOK.red, TOK.card2, 0.3), line: TOK.red, lw: 3, text: '#ffffff', weight: 650 },
  perm1: {
    fill: mix(TOK.green, TOK.card2, 0.09),
    line: mix(TOK.green, TOK.card2, 0.7),
    lw: 3,
    text: TOK.text,
    weight: 650,
  },
  perm2: {
    fill: mix(TOK.accent, TOK.card2, 0.09),
    line: mix(TOK.accent, TOK.card2, 0.7),
    lw: 3,
    text: TOK.text,
    weight: 650,
  },
  perm3: {
    fill: mix(TOK.red, TOK.card2, 0.08),
    line: mix(TOK.red, TOK.card2, 0.7),
    lw: 3,
    text: TOK.text,
    weight: 650,
  },
  ghost: { fill: null, line: null, lw: 0, text: T.C.text, weight: 600 }, // the ghost's text is full contrast now (the Tuning Reset, the chat Close)
  // a button that wants attention without being the primary action (the menu's Room row with no / an uncalibrated room)
  attn: {
    fill: mix('#ffb020', TOK.card2, 0.16),
    line: '#ffb020',
    lw: 3,
    text: TOK.text,
    weight: 650,
  },
  // selected / on is its own look (surface fill, accent ring, accent text), never the primary action's gradient
  sel: { fill: T.SEL.fill, line: T.SEL.ring, lw: T.SEL.lw, text: T.SEL.text, weight: T.SEL.weight },
  // the chat's Send (T.STYLE_PAIRS send / sendOff), painted at full opacity even when disabled
  send: {
    fill: T.STYLE_PAIRS.send.bg,
    line: alpha('#ffffff', 0.35),
    lw: 2,
    text: T.STYLE_PAIRS.send.text,
    weight: 650,
    solid: true,
  },
  sendOff: {
    fill: T.STYLE_PAIRS.sendOff.bg,
    line: alpha(TOK.accent, 0.7),
    lw: 2,
    text: T.STYLE_PAIRS.sendOff.text,
    weight: 650,
    solid: true,
  },
  sending: {
    fill: T.STYLE_PAIRS.sending.bg,
    line: '#ffffff',
    lw: 3,
    text: T.STYLE_PAIRS.sending.text,
    weight: 650,
    solid: true,
  },
  sendErr: {
    fill: T.STYLE_PAIRS.sendErr.bg,
    line: TOK.red,
    lw: 3,
    text: T.STYLE_PAIRS.sendErr.text,
    weight: 650,
    solid: true,
  },
  // a Lock button while its object is locked (the lock red)
  locked: {
    fill: T.STYLE_PAIRS.locked.bg,
    line: alpha('#ffffff', 0.5),
    lw: 2,
    text: T.STYLE_PAIRS.locked.text,
    weight: 650,
    solid: true,
  },
};

export function rr(ctx, x, y, w, h, r) {
  const rad = Array.isArray(r) ? r : [r, r, r, r]; // tl tr br bl
  const q = rad.map((v) => Math.max(0, Math.min(v, w / 2, h / 2)));
  ctx.beginPath();
  ctx.moveTo(x + q[0], y);
  ctx.arcTo(x + w, y, x + w, y + h, q[1]);
  ctx.arcTo(x + w, y + h, x, y + h, q[2]);
  ctx.arcTo(x, y + h, x, y, q[3]);
  ctx.arcTo(x, y, x + w, y, q[0]);
  ctx.closePath();
}

export function font(size, weight = FONT.weight, family = FONT.family) {
  return `${weight} ${size}px ${family}`;
}

// Line icons in the style of the web's .ic (24-unit box, round caps): the set lives in ICONS of theme.js
const icons = new Map();

function iconPath(name) {
  if (!T.ICONS[name] || typeof Path2D !== 'function') return null;
  if (!icons.has(name)) icons.set(name, new Path2D(T.ICONS[name]));
  return icons.get(name);
}

export function drawIcon(ctx, name, cx, cy, size, colour, lw = 1.9) {
  const p = iconPath(name);
  if (!p) return false;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = colour;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (T.FILLED.includes(name)) {
    ctx.fillStyle = colour;
    ctx.fill(p);
  } else ctx.stroke(p);
  ctx.restore();
  return true;
}

const paths = new Map();

export function symPath(d) {
  if (typeof Path2D !== 'function') return null;
  if (!paths.has(d)) paths.set(d, new Path2D(d));
  return paths.get(d);
}

// The harness symbol alone (SYMBOLS of text.js, a 24-unit box) centred on cx, cy with half-size `r`, in one colour.
export function drawSymbol(ctx, cx, cy, r, colour, kind) {
  const s = SYMBOLS[symbolOf(kind)];
  ctx.save();
  ctx.translate(cx, cy);
  const k = r / 12;
  ctx.scale(k, k);
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = (s.width || 2) * 1.15;
  if (s.strokes) {
    const p = symPath(s.strokes);
    if (p) ctx.stroke(p);
  }
  if (s.ellipses)
    for (const e of s.ellipses) {
      ctx.beginPath();
      ctx.ellipse(0, 0, e.rx, e.ry, (e.a * Math.PI) / 180, 0, Math.PI * 2);
      ctx.stroke();
    }
  if (s.bar) ctx.fillRect(s.bar.x, s.bar.y, s.bar.w, s.bar.h);
  if (s.dot) {
    ctx.beginPath();
    ctx.arc(0, 0, s.dot, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// The graph node of an agent (the web graph's node): a dark disc with a host-colour rim, the harness symbol in the host colour, the state ring
// and the glyph badge. `r` is the disc radius in canvas units. Also used for the orb glyph atlas of the scene.
export function drawOrbBadge(
  ctx,
  cx,
  cy,
  r,
  { colour = TOK.grey, kind = 'claude', state = 'idle', ring = true, glyph = null } = {},
) {
  const s = SYMBOLS[symbolOf(kind)];
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = mix(colour, TOK.bg2, 0.16);
  ctx.fill();
  ctx.lineWidth = r * 0.08;
  ctx.strokeStyle = alpha(colour, 0.55);
  ctx.stroke();
  ctx.translate(cx, cy);
  const k = r / 13;
  ctx.scale(k, k);
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = s.width || 2;
  if (s.strokes) {
    const p = symPath(s.strokes);
    if (p) ctx.stroke(p);
  }
  if (s.ellipses)
    for (const e of s.ellipses) {
      ctx.beginPath();
      ctx.ellipse(0, 0, e.rx, e.ry, (e.a * Math.PI) / 180, 0, Math.PI * 2);
      ctx.stroke();
    }
  if (s.bar) ctx.fillRect(s.bar.x, s.bar.y, s.bar.w, s.bar.h);
  if (s.dot) {
    ctx.beginPath();
    ctx.arc(0, 0, s.dot, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  const tone = stateTone(state);
  if (ring && state && state !== 'idle') {
    ctx.save();
    ctx.lineWidth = r * 0.16;
    ctx.lineCap = 'round';
    ctx.strokeStyle = tone;
    ctx.beginPath();
    if (state === 'working') ctx.arc(cx, cy, r * 1.22, -Math.PI * 0.85, -Math.PI * 0.25);
    else if (state === 'background') {
      ctx.arc(cx, cy, r * 1.22, Math.PI * 0.6, Math.PI * 1.4);
      ctx.moveTo(
        cx + r * 1.22 * Math.cos(-Math.PI * 0.4),
        cy + r * 1.22 * Math.sin(-Math.PI * 0.4),
      );
      ctx.arc(cx, cy, r * 1.22, -Math.PI * 0.4, Math.PI * 0.4);
    } else ctx.arc(cx, cy, r * 1.22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  const g =
    glyph != null
      ? glyph
      : { needs_permission: '!', waiting_input: '?', done: '✓', error: '×', limited: '‖' }[state];
  if (g) {
    const br = r * 0.46,
      bx = cx + r * 0.82,
      by = cy - r * 0.82;
    ctx.save();
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = tone;
    ctx.fill();
    ctx.lineWidth = r * 0.08;
    ctx.strokeStyle = TOK.bg2;
    ctx.stroke();
    ctx.fillStyle = state === 'waiting_input' || state === 'done' ? '#10131a' : '#ffffff';
    ctx.font = font(Math.round(br * 1.45), 800);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(g, bx, by + br * 0.06);
    ctx.restore();
  }
}
