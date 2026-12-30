import { row } from '../ui/place.js';
import * as xrtext from '../ui/text.js';
import * as T from '../ui/theme.js';
import { page as UIPage } from '../ui/ui.js';
import { chip as UIChip, fitLabel, headerH, iconBtn } from '../ui/widgets.js';
import { zH, zW, zoomNow } from '../ui/zoom.js';

const W = 1024; // logical panel width; chats are rasterised at 2048 px (ui/panel.js)

const PAD = 28;

export const bodyW = () => zW(W) - 2 * PAD; // the transcript's wrap width at the panel's zoom

export function nowOf(ctx) {
  return typeof ctx.now === 'function' ? ctx.now() : Date.now();
}

export function onlineOf(ctx) {
  return typeof ctx.isOnline === 'function' ? !!ctx.isOnline() : true;
}

export function toastOf(ctx, text) {
  if (text && typeof ctx.toast === 'function') ctx.toast(text);
}

export function measureWith(panel, size) {
  const n = typeof size === 'number' ? size : xrtext.FONT.body;
  return (text) => {
    if (panel && typeof panel.measure === 'function') {
      try {
        const v = panel.measure(text, size);
        if (Number.isFinite(v)) return v;
      } catch {
        /* fall back to an estimate */
      }
    }
    return String(text ?? '').length * n * 0.55;
  };
}

export function refParts(ref) {
  const s = String(ref || '');
  const i = s.indexOf('/');
  return i < 0 ? { host: '', key: s } : { host: s.slice(0, i), key: s.slice(i + 1) };
}

export function mergeTurns(oldTurns, incoming) {
  const out = Array.isArray(oldTurns) ? oldTurns.slice() : [];
  for (const t of incoming || []) {
    if (!t) continue;
    const id = t.id;
    if (id != null) {
      const i = out.findIndex((x) => x && x.id === id);
      if (i >= 0) {
        out[i] = t;
        continue;
      }
    }
    out.push(t);
  }
  return out.slice(-80);
}

export function successorRef(ctx, card) {
  if (!card || !Array.isArray(card.handoff_to) || !card.handoff_to.length) return null;
  const last = card.handoff_to[card.handoff_to.length - 1];
  const ref = last && last.ref;
  if (ref == null || ref === card.ref) return null;
  const cards = ctx.store && ctx.store.cards;
  let next = null;
  if (cards && typeof cards.get === 'function') next = cards.get(ref);
  if (!next && cards && typeof cards.values === 'function') {
    for (const c of cards.values())
      if (c && (c.id || c.host + '/' + c.key) === ref) {
        next = c;
        break;
      }
  }
  if (!next || next.state === 'dead') return null;
  return { ref, sid: last.sid, name: last.name };
}

// ---- the chat page ---------------------------------------------------------------------------------------
// A chat is a split panel: the static layer (header, the permission / question box and its options), the transcript tiles in between and
// the dock (draft field, button rows) in the bottom 250 units. `chatPage(s, measure)` lays all of it out and says where the transcript may
// draw (viewTop .. viewBot: it ends just above the prompt box, so no row is half hidden under it).
export const CHAT_H = Math.round(T.LW * 1.25); // every chat is 1.25 times as high as wide

const DOCK_H = 250,
  MIN_VIEW = 240;

const PERM_SYM = ['check', 'shield', 'close'];

export const CONT_HIDE = new Set(['working', 'background', 'needs_permission', 'waiting_input']);

// the option buttons: 3 columns, then 2, then 1 (full width): the first that shows every label uncut at its smallest size (two lines allowed);
// none: the one with the fewest cut labels. A permission option is `full` (never cut); a question option is user data (may end in "…").
function optionRows(btns, { maxH, measure, strict = false }) {
  const kind = 'chat',
    w = zW() - 2 * T.PAD,
    h = T.ctrlH(kind, 'std'),
    n = btns.length;
  const tries = [3, 2, 1].filter((c) => c <= Math.max(1, n));
  let pick = null;
  for (const cols of tries) {
    const r = row(btns, { x: T.PAD, y: 0, w, h, measure, kind, cols });
    // strict (permission): a label also counts against a layout when it needed a second line or a smaller size, so the answers stay legible
    const cuts = r.buttons.filter((b) => {
      const l = fitLabel(b, { kind, measure });
      return l.cut || (strict && (l.shrunk || l.lines.length > 1));
    }).length;
    const fits = r.bottom <= maxH;
    if (!fits && pick && pick.fits) continue;
    if (!pick || (fits && !pick.fits) || (fits === pick.fits && cuts <= pick.cuts))
      pick = { cols, r, cuts, fits };
    if (fits && !cuts) break;
  }
  return pick;
}

// s: { title, sub, badge, host, chip, banner, prompt {kind, text, options}, draft, placeholder, busy, focused, voiceOn, held, dis, sendOff }
export function chatPage(s = {}, measure) {
  const kind = 'chat',
    H = zH(CHAT_H),
    W = zW(),
    inner = W - 2 * T.PAD,
    DOCK_TOP = H - DOCK_H;
  const viewTop = s.banner ? 148 : 120;
  const pr = s.prompt || null,
    buttons = [];
  let viewBot = DOCK_TOP,
    box = null;
  if (pr) {
    const perm = pr.kind === 'permission';
    const opts = (pr.options || []).slice(0, 9);
    // yes / always / no read by their icon, a question's choice is a circle; where the icon costs a label its last words (a tall
    // prompt, a zoomed panel) the options are laid out again without them
    const mk = (icons) =>
      opts.map((o, i) => ({
        id: 'opt-' + String(o.n),
        label: String(o.n) + ' · ' + xrtext.shortOption(o.label || '', 300),
        disabled: !!s.dis,
        style: perm && opts.length <= 3 ? 'perm' + (i + 1) : 'plain',
        full: perm,
        data: !perm,
        ...(icons ? { sym: perm ? (opts.length <= 3 ? PERM_SYM[i] : 'check') : 'select' } : {}),
      }));
    const text = String(pr.text || ''),
      size = xrtext.FONT.body - 2,
      family = perm ? 'mono' : 'sans';
    const textOf = (maxLines) =>
      xrtext.fitBlock(text, {
        w: W - 2 * xrtext.FONT.pad - 32,
        size,
        min: Math.min(size, T.font(kind, 'body').min),
        line: xrtext.FONT.line,
        maxLines,
        weight: 500,
        family,
        measure,
      });
    const place = (btns) => {
      let ch = null;
      for (const ml of [4, 2]) {
        const fb = textOf(ml),
          boxH = Math.max(120, 80 + fb.lines.length * fb.lineH + 16);
        const maxH = DOCK_TOP - 8 - 8 - viewTop - MIN_VIEW - boxH;
        const o = btns.length ? optionRows(btns, { maxH, measure, strict: perm }) : null;
        ch = { boxH, o };
        if (!o || o.fits) break;
      }
      return ch;
    };
    const cutOf = (ch) =>
      !!ch.o && ch.o.r.buttons.some((b) => fitLabel(b, { kind, measure }).cut && !b.data);
    let chosen = place(mk(true));
    if (cutOf(chosen)) {
      const plain = place(mk(false));
      if (!cutOf(plain) || plain.o.cuts < chosen.o.cuts) chosen = plain;
    }
    const optH = chosen.o ? chosen.o.r.bottom : 0;
    const optTop = DOCK_TOP - 8 - optH,
      bottom = chosen.o ? optTop - 8 : DOCK_TOP - 8;
    box = { top: bottom - chosen.boxH, bottom };
    viewBot = box.top - 8;
    if (chosen.o) for (const b of chosen.o.r.buttons) buttons.push({ ...b, y: b.y + optTop });
  }
  // the dock: the draft field (drawn by the panel at H-232) with its trailing buttons INSIDE it (clear x only with a draft, the
  // push-to-talk mic, the round Send), and under it the Continue chip at the left and the scroll arrows at the right. Close moved to the header.
  const FIELD_H = 64,
    TS = FIELD_H - 12,
    fy = H - 232 + 6;
  const trail = [];
  if (String(s.draft || ''))
    trail.push({ id: 'clear', sym: 'close', tip: 'Clear draft', disabled: !!s.dis });
  if (s.voiceOn)
    trail.push({
      id: 'mic',
      sym: 'mic',
      tip: 'Hold to talk',
      style: s.held ? 'held' : 'plain',
      disabled: !!s.dis,
    });
  // while a send is pending the button is the amber "sending" disc (shimmering, presses ignored); a failed send is red = retry
  const sv = s.sendView || null;
  const sendOff = sv ? sv.style === 'sending' || !!s.dis : !!s.dis || !!s.sendOff;
  const sendStyle = sv ? sv.style : sendOff ? 'sendOff' : 'send';
  trail.push({
    id: 'send',
    sym: sv && sv.style === 'sendErr' ? 'refresh' : 'send',
    tip: sv ? sv.tip : 'Send',
    style: sendStyle,
    disabled: sendOff,
    r: TS / 2,
    ...(sv && sv.busy ? { busy: true } : {}),
  });
  const trailBtns = trail.map((b, i) => ({
    ...iconBtn(b.id, b.sym, {
      tip: b.tip,
      style: b.style || 'plain',
      disabled: b.disabled,
      ...(b.busy ? { busy: true } : {}),
    }),
    ...(b.r ? { r: b.r } : {}),
    x: W - PAD - 6 - (trail.length - i) * TS - (trail.length - 1 - i) * 6,
    y: fy,
    w: TS,
    h: TS,
  }));
  const rowY = H - 152,
    rowH = T.ctrlH(kind, 'std');
  const scrollBtns = [
    iconBtn('up', 'up', { tip: 'Scroll up', disabled: !!s.dis }),
    iconBtn('down', 'down', { tip: 'Scroll down', disabled: !!s.dis }),
  ].map((b, i) => ({
    ...b,
    x: W - PAD - (2 - i) * rowH - (1 - i) * 12,
    y: rowY,
    w: rowH,
    h: rowH,
  }));
  const cont =
    s.cont === false
      ? []
      : row([{ ...UIChip('continue', 'Continue', { sym: 'continue' }), disabled: !!s.dis }], {
          x: PAD,
          y: rowY,
          w: W - 2 * PAD - 2 * rowH - 24,
          h: rowH,
          measure,
          kind,
        }).buttons;
  buttons.push(...trailBtns, ...cont, ...scrollBtns);
  // the header's close button (the right end, the chips make room); the panel's own hdrReserve keeps them clear of it
  const hsz = Math.max(T.ctrlMin(kind), 56),
    hh = headerH(kind);
  buttons.push({
    ...iconBtn('close', 'close', { tip: 'Close' }),
    x: W - PAD - hsz,
    y: Math.round((hh - hsz) / 2) + 2,
    w: hsz,
    h: hsz,
  });
  const spec = {
    kind,
    title: s.title || '',
    sub: s.sub || '',
    badge: s.badge || null,
    host: s.host || null,
    chip: s.chip || null,
    banner: s.banner || null,
    data: { title: true, sub: true, banner: true },
    placeholder: s.placeholder || '',
    busy: (sv && sv.note) || s.busy || null,
    split: true,
    rows: [],
    ...(sv ? { busyTone: sv.tone, draftDim: !!sv.dim } : {}),
    prompt: pr ? { kind: pr.kind, text: pr.text, options: pr.options, box } : null,
    draft: s.draft || '',
    draftH: FIELD_H,
    draftInset: trail.length * (TS + 6) + 6,
    hdrReserve: hsz + 16,
    frame: s.focused ? 'focus' : 'plain',
    buttons,
  };
  if (zoomNow() !== 1) spec.zoom = zoomNow();
  return { spec, viewTop, viewBot, box, bottom: rowY + rowH };
}

export const chatSpec = (s, measure) => chatPage(s, measure).spec;

// the permission confirm panel: a shield in the header, what the agent asked in a code card, then the exact option (in full, up to 300
// characters) about to be sent in a card coloured like its button in the chat; Cancel at the left, the danger Confirm at the right
const permTone = (n) =>
  String(n) === '1' ? xrtext.TOK.green : String(n) === '2' ? xrtext.TOK.accent : xrtext.TOK.red;

export function confirmSpec(s = {}, measure) {
  return UIPage({
    kind: 'confirm',
    H: Math.round((T.LW * 0.63) / 0.7),
    title: 'Confirm answer',
    sub: s.name ? 'Send to ' + s.name : '',
    sym: 'shield',
    data: { sub: true },
    chip: { text: 'permission', colour: xrtext.TOK.red },
    frame: 'confirm',
    measure,
    sections: [
      {
        card: {
          heading: 'The agent is asking',
          sections: [{ text: s.text || '', role: 'mono', maxLines: 4, data: true }],
        },
      },
      {
        card: {
          heading: 'You are about to send',
          sections: [
            {
              text:
                String(s.option && s.option.n != null ? s.option.n : '') +
                ' · ' +
                xrtext.shortOption((s.option && s.option.label) || '', 300),
              role: 'heading',
              maxLines: 8,
              colour: permTone(s.option && s.option.n),
            },
          ],
        },
      },
    ],
    footer: {
      buttons: [
        { id: 'cancel', label: 'Cancel', sym: 'close' },
        {
          id: 'confirm',
          label: s.busy ? 'Sending…' : 'Confirm',
          sym: s.busy ? null : 'check',
          style: 'danger',
          disabled: !s.on || !!s.busy,
          full: true,
        },
      ],
      h: 'big',
    },
  }).spec;
}

export function newGroupSpec(s = {}, measure) {
  return UIPage({
    kind: 'newgroup',
    H: Math.round((T.LW * 0.63) / 0.7),
    title: 'New group',
    sub: s.agent || '',
    sym: 'people',
    data: { sub: true },
    chip: { text: 'group', colour: xrtext.TOK.accent },
    frame: 'confirm',
    measure,
    sections: [
      {
        card: {
          heading: 'New group here?',
          sections: [
            { text: s.name || '', role: 'heading', maxLines: 2, data: true, colour: T.C.accent },
            { text: 'Create it, move the agent in', role: 'meta', maxLines: 1 },
          ],
        },
      },
    ],
    footer: {
      buttons: [
        { id: 'cancel', label: 'Cancel', sym: 'close' },
        {
          id: 'create',
          label: s.busy ? 'Creating…' : 'Create',
          sym: s.busy ? null : 'plus',
          style: 'primary',
          disabled: !!s.busy,
        },
      ],
      h: 'big',
    },
  }).spec;
}
