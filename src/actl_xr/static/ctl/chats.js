import { openChat } from '../chat/chat.js';
import { panelObjOf } from './panelgrab.js';
import { recNamed, shotNamed } from './record.js';
import { bodyOf, isPulled, layoutOp, selectedAgents } from './save.js';
import { forwardDir, panelAlias } from './start.js';
import { effectiveLayout, localHead } from './view.js';
import { zoomAttach, zoomToast } from './zoom.js';
import * as xrspace from '../fleet/space.js';
import * as xrstore from '../fleet/store.js';
import * as input from '../input/input.js';
import { facing, facingQuat, place as logicPlace } from '../math/geom.js';
import { isBandAction, runBandAction } from '../kinds/modes.js';
import { DEBUG_ALIAS } from '../menu/debug.js';
import { toastSpec } from '../menu/fit.js';
import { createPanel } from '../ui/panel.js';
import { freeChatSlot, planChatOpen } from '../ui/places.js';

export function toast(ctl, text) {
  if (!text) return;
  const msg = String(text).replace(/\s+/g, ' ').trim();
  if (!msg) return;
  const zm = /^Zoom (\d+) %$/.exec(msg);
  if (zm) {
    zoomToast(ctl, Number(zm[1]) / 100);
    return;
  } // one replaceable indicator, 1 s
  ctl.toasts.push({ text: msg, until: Date.now() + 3000 });
  ctl.toastLog.push(msg);
  if (ctl.toastLog.length > 20) ctl.toastLog.shift();
  while (ctl.toasts.length > 3) ctl.toasts.shift();
  drawToasts(ctl);
}

export function drawToasts(ctl) {
  const now = Date.now();
  while (ctl.toasts.length && ctl.toasts[0].until <= now) ctl.toasts.shift();
  if (!ctl.toasts.length) {
    if (ctl.toastPanel) {
      try {
        ctl.scene.removePanel(ctl.toastPanel.id);
      } catch {
        /* ignore */
      }
      ctl.toastPanel = null;
      ctl.toastPos = null;
      ctl.toastSig = '';
    }
    return;
  }
  if (!ctl.toastPanel) {
    ctl.toastPanel = createPanel({
      id: 'xr-toasts',
      w: 0.8,
      h: 0.12,
      kind: 'toast',
      THREE: ctl.scene.THREE,
    });
    if (typeof ctl.scene.addPanel === 'function') ctl.scene.addPanel(ctl.toastPanel);
    ctl.toastPos = null;
    ctl.toastSig = '';
  }
  const sig = ctl.toasts.map((t) => t.text).join('\n');
  if (sig !== ctl.toastSig) {
    ctl.toastSig = sig;
    // the panel's toast variant fits up to three lines (title, sub, banner) into the narrow 0.8 x 0.12 m strip
    try {
      ctl.toastPanel.draw(toastSpec(ctl.toasts.slice(0, 3).map((t) => t.text)));
    } catch {
      /* ignore */
    }
    updateToastPos(ctl, true);
  }
}

export function updateToastPos(ctl, force) {
  if (!ctl.toastPanel) return;
  const lh = localHead(ctl);
  const f = forwardDir(lh.yaw);
  const target = [lh.pos[0] + f[0] * 1.2, lh.pos[1] - 0.25, lh.pos[2] + f[2] * 1.2];
  if (!ctl.toastPos || force) ctl.toastPos = target.slice();
  else ctl.toastPos = ctl.toastPos.map((v, i) => v + (target[i] - v) * 0.1);
  try {
    ctl.toastPanel.setPlace(logicPlace(ctl.toastPos, facing(ctl.toastPos, lh.pos)));
  } catch {
    /* ignore */
  }
}

// ---- chats ------------------------------------------------------------------------------------------------
export function focusedChat(ctl) {
  let c = ctl.focusedId != null ? ctl.openChats.get(ctl.focusedId) : null;
  if (c && !c.closed) return c;
  let best = null;
  for (const x of ctl.openChats.values())
    if (!x.closed && (!best || (x._focusAt || 0) > (best._focusAt || 0))) best = x;
  return best;
}

export function focusChat(ctl, chat) {
  if (!chat || chat.closed) return;
  ctl.focusedId = chat.id;
  chat._focusAt = ++ctl.focusSeq;
  for (const c of ctl.openChats.values()) {
    const f = c.id === ctl.focusedId && !c.closed;
    if (c.focused !== f) {
      c.focused = f;
      c.draw();
    }
  }
  try {
    if (typeof ctl.scene.setSelected === 'function') ctl.scene.setSelected(selectedAgents(ctl));
  } catch {
    /* ignore */
  }
  if (ctl.inputSt) ctl.inputSt.focusChat = chat.ref;
}

export function syncWatch(ctl, force = false) {
  const refs = [...new Set([...ctl.openChats.values()].filter((c) => !c.closed).map((c) => c.ref))];
  const key = refs.join(',');
  if (ctl.streamHandle) {
    try {
      ctl.streamHandle.setWatch(refs);
    } catch {
      /* ignore */
    }
  }
  if (!ctl.streamHandle || (!force && key === ctl.lastWatchKey)) {
    ctl.lastWatchKey = key;
    return;
  }
  ctl.lastWatchKey = key;
  if (typeof ctl.api.watch === 'function') {
    try {
      const r = ctl.api.watch(refs, ctl.tab);
      if (r && r.catch) r.catch(() => {});
    } catch {
      /* ignore */
    }
  }
}

function afterChatsChanged(ctl) {
  syncWatch(ctl);
}

export function chatClosed(ctl, chat) {
  ctl.openChats.delete(chat.id);
  if (ctl.focusedId === chat.id) {
    ctl.focusedId = null;
    const best = focusedChat(ctl);
    if (best) focusChat(ctl, best);
  }
  if (ctl.inputSt) {
    const fc = focusedChat(ctl);
    ctl.inputSt.focusChat = fc ? fc.ref : null;
  }
  afterChatsChanged(ctl);
}

export function refChanged(ctl) {
  const fc = focusedChat(ctl);
  if (ctl.inputSt && fc) ctl.inputSt.focusChat = fc.ref;
  afterChatsChanged(ctl);
}

export function fallbackPanelPlace(ctl) {
  const lh = localHead(ctl);
  const taken = [...ctl.openChats.values()]
    .filter((c) => !c.closed && c.place)
    .map((c) => c.place.pos);
  return freeChatSlot(lh.pos, lh.yaw, taken).place;
}

export function openChatPanel(ctl, ref, place, opts = {}) {
  const { focus = true } = opts;
  for (let guard = 0; guard < 8; guard++) {
    const plan = planChatOpen(
      [...ctl.openChats.values()].map((c) => ({
        id: c.id,
        ref: c.ref,
        closed: c.closed,
        focusAt: c._focusAt,
      })),
      ref,
    );
    if (plan.kind === 'focus') {
      const c = ctl.openChats.get(plan.id);
      if (focus) focusChat(ctl, c);
      return c;
    }
    if (!plan.evict) break;
    const oldest = ctl.openChats.get(plan.evict);
    if (oldest) oldest.close();
    ctl.openChats.delete(plan.evict);
  }
  const chat = openChat(ctl.ctx, ref, place || fallbackPanelPlace(ctl));
  ctl.openChats.set(chat.id, chat);
  zoomAttach(ctl, chat, chat.id);
  if (focus) focusChat(ctl, chat);
  afterChatsChanged(ctl);
  chat.refresh();
  return chat;
}

export function openChatForRef(ctl, ref) {
  for (const c of ctl.openChats.values()) {
    if (c.ref === ref && !c.closed) {
      focusChat(ctl, c);
      ctl.dlog.add('chat', 'focus ' + ref);
      return c;
    }
  }
  const rl = effectiveLayout(ctl);
  const rawSaved = (Array.isArray(ctl.layout.panels) ? ctl.layout.panels : []).find(
    (p) => p && p.type === 'chat' && p.agent === ref,
  );
  const saved = rawSaved
    ? Array.isArray(rl.panels)
      ? rl.panels.find((p) => p && p.id === rawSaved.id)
      : null
    : null;
  const savedPlace = saved && saved.place ? saved.place : null;
  let place;
  // an agent in the workspace (pulled itself or inside a pulled group) gets its chat beside it
  const ag = ctl.model && ctl.model.agents ? ctl.model.agents.find((a) => a.id === ref) : null;
  const nearBody = isPulled(ctl, ref)
    ? bodyOf(ctl, 'agent', ref)
    : ag && isPulled(ctl, ag.gid)
      ? bodyOf(ctl, 'group', ag.gid)
      : null;
  if (nearBody) {
    const lh = localHead(ctl);
    const pos = xrspace.chatNear(nearBody.pos, nearBody.r * nearBody.s, lh);
    place = logicPlace(pos, facingQuat(pos, lh.pos));
    if (rawSaved && savedPlace) {
      const c = ctl.openChats.get(saved.id);
      layoutOp(ctl, { op: 'panel-move', id: saved.id, place });
      if (c) {
        c.place = place;
        c.panel.setPlace(place);
      }
    } else if (!rawSaved) {
      const res = xrstore.addChatPanel(ctl.layout, ref, place, Math.random);
      const p =
        res && res.layout && res.layout.panels
          ? res.layout.panels.find((x) => x.id === res.id)
          : null;
      if (p) layoutOp(ctl, { op: 'panel-add', panel: p });
    }
  } else if (rawSaved && savedPlace) place = savedPlace;
  else {
    place = fallbackPanelPlace(ctl);
    if (!rawSaved) {
      const res = xrstore.addChatPanel(ctl.layout, ref, place, Math.random);
      const p =
        res && res.layout && res.layout.panels
          ? res.layout.panels.find((x) => x.id === res.id)
          : null;
      if (p) layoutOp(ctl, { op: 'panel-add', panel: p });
    }
  }
  ctl.dlog.add('chat', 'open ' + ref + ' (' + (ctl.openChats.size + 1) + ' open)');
  return openChatPanel(ctl, ref, place, { focus: true });
}

export function syncOpenPanelsFromLayout(ctl) {
  const rl = effectiveLayout(ctl);
  const saved = (Array.isArray(rl.panels) ? rl.panels : []).filter((p) => p && p.type === 'chat');
  for (const chat of [...ctl.openChats.values()]) {
    const p = saved.find((x) => x.id === chat.id);
    if (!p) chat.close();
    else if (p.place) {
      chat.place = p.place;
      if (!ctl.panelTweens.has(chat.id))
        try {
          chat.panel.setPlace(p.place);
        } catch {
          /* ignore */
        }
      chat.draw();
    }
  }
  for (const p of saved) {
    if (ctl.openChats.has(p.id)) continue;
    if ([...ctl.openChats.values()].some((c) => c.id === p.id)) continue;
    if (ctl.openChats.size >= 4) break;
    openChatPanel(ctl, p.agent, p.place, { focus: false });
  }
}

export function pressPanel(ctl, panelId0, button) {
  // the Debug tabs' old panel ids address the Debug panel while that tab is shown (a stale id of a page not shown does nothing)
  let panelId = panelId0;
  if (DEBUG_ALIAS[panelId] && !ctl.extraPanels.has(panelId)) {
    if (!(ctl.debugPanel && !ctl.debugPanel.closed && ctl.debugPanel.tab === DEBUG_ALIAS[panelId]))
      return;
    panelId = ctl.debugPanel.id;
  }
  // an id that names a page of another panel (xr.panels `aliases`: {id: {of, page}}) is that panel while the page is shown
  const alias = !ctl.extraPanels.has(panelId) ? panelAlias(panelId) : null;
  if (alias) {
    const pal = ctl.extraPanels.get(alias.of);
    if (!(pal && pal.obj && !pal.obj.hidden && pal.obj.page === alias.page)) return;
    panelId = alias.of;
  }
  ctl.lastPressedPanel = { id: panelId, at: Date.now() };
  const po = panelObjOf(ctl, panelId);
  if (po && po.panel && typeof po.panel.flash === 'function') po.panel.flash(button); // the pressed state (overlay, no repaint)
  const chat = ctl.openChats.get(panelId);
  if (chat) {
    focusChat(ctl, chat);
    const p = chat.press(button);
    if (p && p.catch) p.catch((err) => toast(ctl, (err && err.message) || 'Failed'));
    return;
  }
  // a button another plugin put on the band of the room mode that is on
  if (isBandAction(button)) {
    runBandAction(ctl.rooms ? ctl.rooms.mode() : 'none', button);
    return;
  }
  const ex = ctl.extraPanels.get(panelId);
  if (ex && ex.obj && typeof ex.obj.press === 'function') {
    const p = ex.obj.press(button);
    if (p && p.catch) p.catch((err) => toast(ctl, (err && err.message) || 'Failed'));
  }
}

export function chatByRef(ctl, ref) {
  for (const c of ctl.openChats.values()) if (c.ref === ref && !c.closed) return c;
  return null;
}

// ---- push-to-talk -----------------------------------------------------------------------------------------
function appendVoiceText(ctl, text) {
  const t = String(text ?? '').trim();
  if (!t) return;
  if (ctl.kindVoice && ctl.pttHeldRef === ctl.kindVoice.ref) {
    ctl.kindVoice.fn(t);
    return;
  }
  let chat = ctl.pttHeldRef ? chatByRef(ctl, ctl.pttHeldRef) : null;
  if (!chat) chat = focusedChat(ctl);
  if (chat) {
    chat.appendDraft(t);
    focusChat(ctl, chat);
    return;
  }
  let ng = null;
  for (const ex of ctl.extraPanels.values()) if (ex.kind === 'newgroup') ng = ex.obj;
  if (ng) ng.setName(t);
}

export function handleVoiceText(ctl, text, why) {
  const t = String(text ?? '').trim();
  if (ctl.pttHeldRef === ctl.REC_NAME_REF) {
    ctl.pttHeldRef = null;
    recNamed(ctl, t);
    return;
  }
  if (ctl.pttHeldRef === ctl.SHOT_NAME_REF) {
    ctl.pttHeldRef = null;
    shotNamed(ctl, t);
    return;
  }
  if (ctl.pttHeldRef === ctl.ROOM_NAME_REF) {
    ctl.pttHeldRef = null;
    if (ctl.rooms && typeof ctl.rooms.nameText === 'function') ctl.rooms.nameText(t, why);
    return;
  }
  if (t) {
    appendVoiceText(ctl, t);
    ctl.pttHeldRef = null;
    return;
  }
  ctl.pttHeldRef = null;
  if (why === 'silence' || why === 'dropped' || !why) toast(ctl, 'Nothing heard');
  else toast(ctl, String(why));
}

export function refreshChatDraw(ctl) {
  for (const c of ctl.openChats.values()) if (!c.closed) c.draw();
}

export function micFeed(ctl, ev) {
  const r = input.micStep(ctl.mic, ev);
  const was = ctl.mic.state;
  ctl.mic = r.st;
  if (was !== ctl.mic.state)
    ctl.dlog.add(
      'voice',
      'mic ' + was + ' -> ' + ctl.mic.state + ' (' + ev.t + (ev.hand ? ' ' + ev.hand : '') + ')',
    );
  for (const f of r.fx) {
    if (f.fx === 'start') {
      if (!ctl.voiceOn) {
        toast(ctl, 'Voice is off');
        micFeed(ctl, { t: 'error' });
        return;
      }
      if (ctl.ptt.held) ctl.ptt.stop(); // the A/X push to talk of another chat ends first
      const c = chatByRef(ctl, f.ref);
      if (c) focusChat(ctl, c);
      ctl.pttHeldRef = f.ref;
      ctl.ptt.start(f.ref);
      refreshChatDraw(ctl);
    } else if (f.fx === 'stop') {
      ctl.micStopAt = Date.now();
      if (ctl.ptt.held && ctl.ptt.target === f.ref) stopPtt(ctl);
      else refreshChatDraw(ctl);
    }
  }
}

// stopping -> idle once nothing is recorded or transcribed any more (a cancelled or silent stop has no answer to wait for)
export function micTick(ctl, now) {
  if (ctl.mic.state === 'stopping' && !ctl.ptt.held && !ctl.ptt.busy && now - ctl.micStopAt > 1500)
    micFeed(ctl, { t: 'done' });
}

export function startPtt(ctl, ref) {
  if (!ctl.voiceOn) {
    toast(ctl, 'Voice is off');
    return;
  }
  if (ctl.ptt.held) return;
  ctl.pttHeldRef = ref;
  ctl.ptt.start(ref);
  refreshChatDraw(ctl);
}

export function stopPtt(ctl) {
  ctl.ptt.stop();
  refreshChatDraw(ctl);
}

export function cancelPtt(ctl) {
  ctl.ptt.cancel();
  ctl.pttHeldRef = null;
  refreshChatDraw(ctl);
}

export function togglePtt(ctl, ref) {
  if (!ctl.voiceOn) {
    toast(ctl, 'Voice is off');
    return;
  }
  if (ctl.ptt.held && ctl.ptt.target === ref) {
    stopPtt(ctl);
    return;
  }
  if (ctl.ptt.held) ctl.ptt.stop();
  const c = chatByRef(ctl, ref);
  if (c) focusChat(ctl, c);
  ctl.pttHeldRef = ref;
  ctl.ptt.start(ref);
  refreshChatDraw(ctl);
}
