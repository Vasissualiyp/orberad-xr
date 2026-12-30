import { openConfirm } from './confirm.js';
import {
  CONT_HIDE,
  bodyW,
  chatPage,
  measureWith,
  mergeTurns,
  nowOf,
  onlineOf,
  refParts,
  successorRef,
  toastOf,
} from './page.js';
import * as store from '../fleet/store.js';
import * as view from '../fleet/view.js';
import { PANEL, panelPx } from '../grab/scale.js';
import * as xrscroll from '../input/scroll.js';
import { mark } from '../kernel/diag.js';
import { D, OLD_PANEL_SIZE, rasterPx } from '../kernel/dims.js';
import { createPanel } from '../ui/panel.js';
import * as send from '../ui/send.js';
import * as xrtext from '../ui/text.js';

const ELSEWHERE = 'Answer this one on the phone or desktop';

// Core takes a question's answer by part, not as sent text. The reply to the first part from the
// option pressed or the text typed; null where one reply cannot answer the question.
function replyTo(parts, text) {
  const part = parts[0];
  if (part.multi || parts.some((p) => p !== part && p.required)) return null;
  const want = String(text).trim();
  const same = (x) => typeof x === 'string' && x.toLowerCase() === want.toLowerCase();
  const options = Array.isArray(part.options) ? part.options : [];
  const option =
    options.find((o) => String(o.n) === want) ||
    options.find((o) => same(o.label) || same(o.value));
  return option
    ? { key: part.key, values: [option.label], text: '' }
    : { key: part.key, values: [], text: want };
}

export function openChat(ctx, ref, place) {
  const THREE = ctx.scene && ctx.scene.THREE;
  const list = () => {
    try {
      const L = typeof ctx.layout === 'function' ? ctx.layout() : null;
      return L && Array.isArray(L.panels) ? L.panels : [];
    } catch {
      return [];
    }
  };
  const known = list().find((p) => p && p.type === 'chat' && p.agent === ref);
  const id = (known && known.id) || store.newPanelId(Math.random);
  // the saved size wins; the old 0.6 m default (unreadable in a headset) is read as the new default width
  const savedW = known && Array.isArray(known.size) ? Number(known.size[0]) : NaN;
  const width =
    Number.isFinite(savedW) && Math.abs(savedW - OLD_PANEL_SIZE[0]) > 1e-6 ? savedW : D.panelW;
  const panel = createPanel({ id, w: width, h: width * 1.25, kind: 'chat', THREE });
  const chat = {
    width,
    ref,
    id,
    panel,
    draft: '',
    scroll: 0,
    place: place || { pos: [0, 1.6, -1], rot: [0, 0, 0, 1], space: 'local-floor' },
    turns: [],
    cursor: null,
    card: null,
    brief: null,
    banner: '',
    gone: false,
    rows: 0,
    promptKind: null,
    focused: false,
    closed: false,
    _scrollMax: 0,
    sc: xrscroll.initial(0), // kinetic scroll: pos = units from the end
    scrollIn: { stick: 0, stickAt: 0, grab: null, impulse: 0 },
    _lay: null,
    _layKey: '',
    _trVersion: 0,
    _confirm: null,
    _timer: null,
    _busySend: false,
    sendSt: send.initial(),
    _sendTimer: null,
  };
  if (typeof panel.setPlace === 'function') panel.setPlace(chat.place);
  if (typeof ctx.scene.addPanel === 'function') ctx.scene.addPanel(panel);

  const displayName = () =>
    (chat.card && (chat.card.name || chat.card.sid || chat.card.key)) || refParts(chat.ref).key;
  const disabledWrite = () =>
    !!(ctx.ro || !onlineOf(ctx) || chat.gone || (chat.card && chat.card.state === 'dead'));

  chat.spec = () => {
    const c = chat.card || {
      ...refParts(chat.ref),
      sid: refParts(chat.ref).key,
      kind: '',
      state: '',
    };
    const ctext = xrtext.cardText(c);
    const pv = chat.gone
      ? { kind: null, text: '', options: [], expectSince: null, multi: false }
      : xrtext.promptView(chat.card, chat.brief);
    chat.promptKind = pv.kind || null;
    const prompt = pv.kind ? { kind: pv.kind, text: pv.text, options: pv.options } : null;
    const offline = !onlineOf(ctx);
    const bannerBits = [];
    if (chat.banner) bannerBits.push(chat.banner);
    if (chat.gone && chat.banner !== 'Agent gone') bannerBits.push('Agent gone');
    else if (c.state === 'dead') bannerBits.push('dead');
    if (offline) bannerBits.push('offline');
    const banner = bannerBits.length ? bannerBits.join(' · ') : null;

    const dis = disabledWrite();
    const goneDis = dis || chat.gone;
    const held = !!(
      ctx.voiceOn &&
      typeof ctx.isVoiceHeld === 'function' &&
      ctx.isVoiceHeld() &&
      typeof ctx.voiceTarget === 'function' &&
      ctx.voiceTarget() === chat.ref
    );
    const chipText = offline
      ? 'offline'
      : xrtext.STATE_WORD[c.state] || ctext.state || c.state || '';
    const look = typeof ctx.agentLook === 'function' ? ctx.agentLook(chat.ref) : null;
    const hostColour = (look && look.colour) || xrtext.TOK.grey;
    // the dock: scroll, talk (mic), Send (.btn.primary), Clear, Continue, Close; permission options like .btn.perm n1..n3
    const page = chatPage(
      {
        title: ctext.title,
        sub: [c.kind, c.title].filter(Boolean).join(' · ') || ctext.sub,
        badge: { colour: hostColour, kind: c.kind || 'claude', state: c.state || 'idle' },
        host: c.host ? { text: xrtext.hostShort(c.host), colour: hostColour } : null,
        chip: { text: chipText, colour: offline ? xrtext.TOK.red : xrtext.stateTone(c.state) },
        banner,
        prompt,
        draft: chat.draft,
        focused: chat.focused,
        voiceOn: !!ctx.voiceOn,
        held,
        dis: goneDis,
        sendOff: !String(chat.draft || '').trim(),
        cont: !CONT_HIDE.has(c.state), // Continue only where it can help: not while the agent works or asks
        placeholder:
          'Message ' + (c.kind || 'agent') + '…' + (ctx.voiceOn ? '  (hold A/X to talk)' : ''),
        busy:
          typeof ctx.voiceBusy === 'function' && ctx.voiceBusy(chat.ref) ? 'Transcribing…' : null,
        sendView: send.view(chat.sendSt),
      },
      panel.measureFn,
    );
    chat.relayout(page.viewTop, page.viewBot);
    chat.rows = chat._lay ? chat._lay.rows.length : 0;
    return page.spec;
  };

  chat.draw = () => {
    if (chat.closed) return;
    // the focused chat is rasterised at 2560 px (2.8 px per mm of a 0.9 m panel), the others at 1536 px to save texture memory
    // a panel made bigger by two hands is rasterised at more pixels so its text stays as sharp
    // never while two hands resize it; the release re-rasterises once

    if (typeof panel.setPx === 'function' && !chat.rasterHold)
      panel.setPx(
        panelPx(rasterPx(chat.focused ? 'chatFocus' : 'chat'), chat.width, D.panelW),
        false,
      );
    const spec = chat.spec();
    if (typeof panel.draw === 'function') panel.draw(spec);
    if (typeof panel.setBusy === 'function') panel.setBusy('send', chat.sendSt.phase === 'sending'); // the sweeping shimmer
  };

  // The transcript layout, cached per turn; the panel's transcript layer repaints only when its version changes.
  // transcript layer gets it with a version, so it repaints only for new text, never for a draft, a hover or a scroll.
  const wrapCache = new WeakMap();
  const widths = new Map();
  const measureFast = (text) => {
    const t = String(text ?? '');
    let v = widths.get(t);
    if (v === undefined) {
      v = measureWith(panel, xrtext.FONT.body)(t);
      if (widths.size > 20000) widths.clear();
      widths.set(t, v);
    }
    return v;
  };
  // a markdown run is measured in its own font (bold, mono, heading size); cached like measureFast
  const measureStyled = (text, size, weight, family) => {
    const t = String(text ?? ''),
      key = size + '|' + weight + '|' + family + '|' + t;
    let v = widths.get(key);
    if (v === undefined) {
      try {
        v = Number(panel.measure(t, size, weight, family));
      } catch {
        v = NaN;
      }
      if (!Number.isFinite(v)) v = t.length * size * (family === 'mono' ? 0.6 : 0.55);
      if (widths.size > 20000) widths.clear();
      widths.set(key, v);
    }
    return v;
  };
  let turnsRef = null;
  chat.relayout = (viewTop, viewBot) => {
    const key = bodyW() + '|' + chat.turns.length + '|' + viewTop + '|' + viewBot;
    if (chat._lay && turnsRef === chat.turns && key === chat._layKey) return false;
    const t0 = globalThis.performance ? performance.now() : 0;
    const before = chat._lay ? chat._lay.contentH : 0;
    const lay = xrtext.chatLayout(chat.turns, {
      width: bodyW(),
      measure: measureFast,
      measureStyled,
      cache: wrapCache,
    });
    const layoutMs = (globalThis.performance ? performance.now() : 0) - t0; // feeds panel.zoomCost().layoutMs
    const textChanged = turnsRef !== chat.turns || !chat._lay;
    turnsRef = chat.turns;
    chat._lay = lay;
    chat._layKey = key;
    if (textChanged) chat._trVersion++;
    const vh = Math.max(1, viewBot - viewTop);
    chat._scrollMax = Math.max(0, lay.contentH - vh);
    chat.sc = xrscroll.resize(chat.sc, chat._scrollMax, Math.max(0, lay.contentH - before));
    if (typeof panel.setTranscript === 'function') {
      panel.setTranscript({
        rows: lay.rows,
        contentH: lay.contentH,
        version: chat._trVersion,
        viewTop,
        viewBot,
        layoutMs,
      });
      panel.setScroll(chat.sc.pos);
    }
    mark(
      'chat layout ' +
        lay.rows.length +
        ' rows ' +
        Math.round(((globalThis.performance ? performance.now() : 0) - t0) * 10) / 10 +
        ' ms',
    );
    return true;
  };
  // one frame of kinetic scrolling: the stick (held within the last 120 ms), a grab, a button's kick
  chat.tickScroll = (dt, now) => {
    if (chat.closed) return false;
    const inp = chat.scrollIn;
    const stick = now - inp.stickAt < 120 ? inp.stick : 0;
    const was = chat.sc;
    if (!stick && inp.grab == null && !inp.impulse && !was.grab && !xrscroll.moving(was))
      return false;
    chat.sc = xrscroll.step(was, dt, { stick, grab: inp.grab, impulse: inp.impulse });
    inp.impulse = 0;
    if (chat.sc.pos !== was.pos && typeof panel.setScroll === 'function')
      panel.setScroll(chat.sc.pos);
    chat.scroll = chat.sc.pos;
    return true;
  };

  chat.setDraft = (text) => {
    chat.draft = String(text ?? '');
    chat.draw();
  };

  chat.appendDraft = (text) => {
    const t = String(text ?? '').trim();
    if (!t) return;
    chat.draft = chat.draft ? String(chat.draft).replace(/\s+$/, '') + ' ' + t : t;
    chat.draw();
  };

  const applyTranscript = (data, replace) => {
    const list0 = data && Array.isArray(data.turns) ? data.turns : [];
    if (data && data.cursor != null) chat.cursor = data.cursor;
    if (replace || (data && data.reset)) chat.turns = list0.slice(-80);
    else chat.turns = mergeTurns(chat.turns, list0);
  };

  chat.refresh = async () => {
    if (chat.closed || chat.gone) return;
    try {
      const [raw, page] = await Promise.all([
        ctx.api.agent(chat.ref),
        ctx.api.transcript(chat.ref, { limit: 60 }),
      ]);
      if (chat.closed) return;
      const ag = view.agent(raw),
        tr = view.turns(page);
      if (ag) {
        const card = ag.card || ag;
        const before = chat.ref;
        chat.onCard(card);
        if (chat.ref !== before) return;
        if (ag.brief !== undefined) chat.brief = ag.brief;
      }
      applyTranscript(tr, true);
      chat.draw();
    } catch (err) {
      if (chat.closed) return;
      if (err && err.status === 404) {
        chat.gone = true;
        chat.banner = 'Agent gone';
        if (chat._confirm) chat._confirm.close();
        chat.draw();
        return;
      }
      if (err && err.status === 0) {
        chat.draw();
        return;
      }
      chat.banner = (err && err.message) || '';
      chat.draw();
    }
  };

  chat.onTurns = async () => {
    if (chat.closed || chat.gone) return;
    try {
      const opts = chat.cursor ? { since: chat.cursor, limit: 60 } : { limit: 60 };
      const tr = view.turns(await ctx.api.transcript(chat.ref, opts));
      if (chat.closed) return;
      applyTranscript(tr, !!(tr && tr.reset));
      chat.draw();
    } catch (err) {
      if (err && err.status === 404) {
        chat.gone = true;
        chat.banner = 'Agent gone';
        chat.draw();
      }
    }
  };

  chat.onCard = (card) => {
    if (chat.closed || !card) return;
    const next = successorRef(ctx, card);
    if (next) {
      if (chat._confirm) chat._confirm.close();
      chat.ref = next.ref;
      chat.turns = [];
      chat.cursor = null;
      chat.card = null;
      chat.brief = null;
      chat.gone = false;
      chat.banner = '';
      chat.draft = '';
      if (typeof ctx.layoutOp === 'function')
        ctx.layoutOp({ op: 'panel-agent', id: chat.id, agent: next.ref });
      if (typeof ctx.refChanged === 'function') ctx.refChanged(chat);
      toastOf(ctx, 'Handed off to ' + (next.name || next.sid || next.ref));
      chat.draw();
      chat.refresh();
      return;
    }
    chat.card = card;
    if (card.state === 'dead') chat.banner = 'dead';
    else if (chat.banner === 'dead') chat.banner = '';
    if (chat._confirm && typeof chat._confirm.onCard === 'function') chat._confirm.onCard(card);
    chat.draw();
  };

  // Text goes to core's send; while a question is pending it answers the question, as sending it
  // did before (core's send refuses then).
  const deliver = (text) => {
    const pv = xrtext.promptView(chat.card, chat.brief);
    const parts = pv.kind === 'question' ? chat.card.question?.parts : null;
    if (!parts?.length) return ctx.api.send(chat.ref, text);
    const reply = replyTo(parts, text);
    if (!reply) return Promise.reject(new Error(ELSEWHERE));
    return ctx.api.reply(chat.ref, [reply], pv.expectSince);
  };

  // what the person is told when it did not go out; a prompt that changed is read again
  const whyNot = (err) => {
    const code = err && err.data && err.data.code;
    if (err && err.status === 409 && (!code || code === 'stale')) {
      chat.refresh();
      return 'The agent moved on';
    }
    if (err && err.status === 0) return 'offline';
    return (err && err.message) || 'Send failed';
  };

  const sendText = async (text, okToast) => {
    if (disabledWrite() || chat._busySend) return;
    chat._busySend = true;
    try {
      await deliver(text);
      if (okToast) toastOf(ctx, okToast);
    } catch (err) {
      toastOf(ctx, whyNot(err));
      return false;
    } finally {
      chat._busySend = false;
    }
    return true;
  };

  // Send shows "Sending…" at once, ignores presses while pending, goes back to normal on the answer, red + retry on a failure
  const sendTick = () => {
    if (chat._sendTimer) {
      clearTimeout(chat._sendTimer);
      chat._sendTimer = null;
    }
    const next = send.tick(chat.sendSt, nowOf(ctx));
    if (next !== chat.sendSt) {
      chat.sendSt = next;
      if (!chat.closed) chat.draw();
    }
    const p = chat.sendSt.phase;
    if (!chat.closed && (p === 'sending' || p === 'sent')) {
      const left = p === 'sending' ? send.SEND.timeoutMs : send.SEND.sentMs;
      chat._sendTimer = setTimeout(sendTick, Math.max(50, left - (nowOf(ctx) - chat.sendSt.at)));
    }
  };
  const sendDraft = async () => {
    const r = send.press(chat.sendSt, chat.draft, nowOf(ctx));
    if (!r.go) return;
    const seq = r.seq,
      name = displayName();
    chat.sendSt = r.st;
    chat.draw();
    sendTick();
    let ok = false,
      why = '';
    try {
      await deliver(r.go);
      ok = true;
    } catch (err) {
      why = whyNot(err);
    }
    if (chat.closed) return;
    const was = chat.sendSt;
    chat.sendSt = send.answer(chat.sendSt, seq, ok, nowOf(ctx), why);
    if (ok && was.seq === seq) {
      if (String(chat.draft) === was.text) chat.draft = '';
      toastOf(ctx, 'Sent to ' + name);
    } else if (!ok) {
      toastOf(ctx, why);
      if (typeof ctx.haptic === 'function') ctx.haptic('refuse');
    }
    chat.draw();
    sendTick();
  };

  chat.press = async (button) => {
    if (chat.closed || typeof button !== 'string') return;
    if (chat.gone && button !== 'close') return;
    if (button === 'header') {
      chat.draw();
      return;
    }
    if (button === 'up') {
      chat.scrollIn.impulse = 1;
      return;
    }
    if (button === 'down') {
      chat.scrollIn.impulse = -1;
      return;
    }
    if (button === 'clear') {
      chat.draft = '';
      chat.draw();
      return;
    }
    if (button === 'close') {
      chat.close();
      return;
    }
    if (button === 'mic') {
      if (!ctx.voiceOn) return;
      if (disabledWrite()) return;
      if (typeof ctx.togglePtt === 'function') ctx.togglePtt(chat.ref);
      return;
    }
    if (button === 'send') {
      if (disabledWrite()) return;
      await sendDraft();
      return;
    }
    if (button === 'continue') {
      if (disabledWrite()) return;
      await sendText('continue', 'Sent to ' + displayName());
      return;
    }
    if (button.startsWith('opt-')) {
      if (disabledWrite()) return;
      const n = button.slice(4);
      const pv = xrtext.promptView(chat.card, chat.brief);
      if (!pv || !pv.kind) return;
      const option = (pv.options || []).find((o) => String(o.n) === n);
      if (!option) return;
      if (pv.kind === 'permission') {
        openConfirm(ctx, chat, option);
        return;
      }
      if (pv.kind === 'question') {
        if (pv.multi) {
          toastOf(ctx, ELSEWHERE);
          return;
        }
        const ok = await sendText(
          String(option.n),
          'Answered ' + displayName() + ' · ' + xrtext.shortOption(option.label || ''),
        );
        if (ok) chat.draw();
      }
    }
  };

  chat.setWidth = (w) => {
    const v = Math.max(PANEL.minW, Math.min(PANEL.maxW, Number(w) || width));
    chat.width = v;
    panel.setSize(v);
  };
  // the session is over: give the panel back without touching the saved layout (close() would forget the chat)
  chat.release = () => {
    if (chat.closed) return;
    chat.closed = true;
    if (chat._timer) {
      clearInterval(chat._timer);
      chat._timer = null;
    }
    if (chat._confirm) {
      const c = chat._confirm;
      chat._confirm = null;
      try {
        c.close();
      } catch {
        /* closed */
      }
    }
    if (typeof ctx.scene.removePanel === 'function') ctx.scene.removePanel(chat.id);
    try {
      panel.dispose();
    } catch {
      /* gone */
    }
  };
  chat.close = () => {
    if (chat.closed) return;
    chat.closed = true;
    if (chat._timer) {
      clearInterval(chat._timer);
      chat._timer = null;
    }
    if (chat._sendTimer) {
      clearTimeout(chat._sendTimer);
      chat._sendTimer = null;
    }
    if (chat._confirm) {
      const c = chat._confirm;
      chat._confirm = null;
      try {
        c.close();
      } catch {
        /* already closed */
      }
    }
    if (typeof ctx.scene.removePanel === 'function') ctx.scene.removePanel(chat.id);
    if (typeof ctx.layoutOp === 'function') ctx.layoutOp({ op: 'panel-close', id: chat.id });
    if (typeof ctx.chatClosed === 'function') ctx.chatClosed(chat);
  };

  panel.setSize(width);
  chat.draw();
  if (typeof setInterval === 'function') {
    chat._timer = setInterval(() => {
      if (!chat.closed) chat.refresh();
    }, 15000);
  }
  return chat;
}
