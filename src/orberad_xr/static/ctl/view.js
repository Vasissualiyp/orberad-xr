import { frameCands } from './aim.js';
import { refreshChatDraw } from './chats.js';
import { applyLabels } from './fx.js';
import { immInside } from './pinch.js';
import {
  layoutOp,
  pulledMap,
  redrawNow,
  resyncLayout,
  saveNow,
  scheduleRedraw,
  selectedAgents,
} from './save.js';
import { dist3 } from './start.js';
import * as xrlabels from '../fleet/labels.js';
import { sceneModel } from '../fleet/model.js';
import * as xrstore from '../fleet/store.js';
import * as fold from '../grab/fold.js';
import { bound } from '../kernel/bound.js';
import { xterm } from '../kernel/colour.js';
import { OLD_PANEL_SIZE } from '../kernel/dims.js';
import * as net from '../kernel/net.js';
import { recenterHome, worldToLocal } from '../math/geom.js';
import { freeChatSlot } from '../ui/places.js';

export function setWristHand(ctl, h) {
  ctl.wristHand = h === 'right' ? 'right' : 'left';
  try {
    if (typeof ctl.scene.setWristHand === 'function') ctl.scene.setWristHand(ctl.wristHand);
  } catch {
    /* ignore */
  }
  try {
    if (ctl.prefs && typeof ctl.prefs.set === 'function')
      ctl.prefs.set({ wristHand: ctl.wristHand });
  } catch {
    /* no storage */
  }
  if (ctl.menu) ctl.menu.draw();
  ctl.dlog.add('view', 'exit pill on the ' + ctl.wristHand + ' wrist');
}

// the world group's floor shift (a 'local' reference space, or the floor offset's world fallback) is part of the home transform:
// a world point converted without it was off by that much in height
export function homeObj(ctl) {
  const h = ctl.view || (ctl.layout && ctl.layout.home) || { yaw: 0 };
  let fy = 0;
  try {
    fy = typeof ctl.scene.floorOffset === 'function' ? Number(ctl.scene.floorOffset()) || 0 : 0;
  } catch {
    fy = 0;
  }
  if (!fy) return h;
  const p = Array.isArray(h.pos) && h.pos.length === 3 ? h.pos : [0, 0, 0];
  return { ...h, pos: [p[0], fy, p[2]] };
}

export function homeYaw(ctl) {
  const h = homeObj(ctl);
  return Number.isFinite(Number(h.yaw)) ? Number(h.yaw) : 0;
}

export function applyView(ctl) {
  try {
    if (typeof ctl.scene.setHome === 'function') ctl.scene.setHome(homeYaw(ctl), homeObj(ctl).pos);
  } catch {
    /* ignore */
  }
}

export function headState(ctl) {
  try {
    const h = ctl.scene.head && ctl.scene.head();
    if (h && Array.isArray(h.pos)) return { pos: h.pos.slice(0, 3), yaw: Number(h.yaw) || 0 };
  } catch {
    /* no head pose */
  }
  return { pos: [0, 1.6, 0], yaw: 0 };
}

export function localHead(ctl) {
  const h = headState(ctl),
    hy = homeYaw(ctl);
  return { pos: worldToLocal(h.pos, homeObj(ctl)), yaw: h.yaw - hy };
}

function bgFor(ctl) {
  if (ctl.fakeCam) return 'passthrough';
  const b = (ctl.layout && ctl.layout.background) || 'auto';
  if (b === 'void' || b === 'passthrough') return b;
  return ctl.mode === 'ar' ? 'passthrough' : 'void';
}

function applyBackground(ctl) {
  try {
    if (typeof ctl.scene.setBackground === 'function') ctl.scene.setBackground(bgFor(ctl));
  } catch {
    /* ignore */
  }
}

export function applyLayoutToScene(ctl) {
  applyView(ctl);
  applyBackground(ctl);
  const rl = effectiveLayout(ctl);
  for (const chat of ctl.openChats.values()) {
    if (chat.closed) continue;
    const p = (Array.isArray(rl.panels) ? rl.panels : []).find((x) => x && x.id === chat.id);
    if (p && p.place) {
      chat.place = p.place;
      if (!ctl.panelTweens.has(chat.id))
        try {
          chat.panel.setPlace(p.place);
        } catch {
          /* ignore */
        }
    }
    if (
      p &&
      Array.isArray(p.size) &&
      Number.isFinite(p.size[0]) &&
      Math.abs(p.size[0] - OLD_PANEL_SIZE[0]) > 1e-6 &&
      Math.abs(p.size[0] - chat.width) > 1e-3 &&
      typeof chat.setWidth === 'function'
    )
      chat.setWidth(p.size[0]);
    chat.draw();
  }
}

function cardFor(ctl, ref) {
  const cards = ctl.store && ctl.store.cards;
  if (!cards) return null;
  if (typeof cards.get === 'function') {
    const c = cards.get(ref);
    if (c) return c;
    if (typeof cards.values === 'function') {
      for (const x of cards.values()) if (x && (x.id || x.host + '/' + x.key) === ref) return x;
    }
  }
  return null;
}

export function syncChatCards(ctl) {
  for (const chat of [...ctl.openChats.values()]) {
    if (chat.closed) continue;
    const c = cardFor(ctl, chat.ref);
    if (c) chat.onCard(c);
  }
}

export function hoverKey(ctl) {
  const hv = ctl.inputSt.hover || {};
  return (
    Object.keys(hv)
      .sort()
      .map((k) => {
        const h = hv[k];
        return h
          ? k +
              ':' +
              (h.kind || '') +
              ':' +
              (h.id || '') +
              ':' +
              (h.button || '') +
              ':' +
              (h.panel || '')
          : k + ':none';
      })
      .join('|') +
    '|' +
    (immInside(ctl) || '')
  ); // the names depend on being inside a sphere
}

// every hand's hover hit and tip target as [{kind, id}] (the label policy's hovers)
function hoverRefs(ctl) {
  const out = [];
  const hv = ctl.inputSt.hover || {};
  for (const hand of Object.keys(hv)) {
    const h = hv[hand];
    if (h && h.id && (h.kind === 'agent' || h.kind === 'group' || h.kind === 'project'))
      out.push({ kind: h.kind, id: h.id });
  }
  for (const t of Object.values(ctl.tipTargets)) if (t) out.push({ kind: t.kind, id: t.id });
  return out;
}

// the tag's agents: a hovered agent, or a hovered group's agents as before (a project's members never take the tag)
export function collectHoverIds(ctl, m) {
  if (!m) return [];
  return xrlabels.hoverAgentIds(
    m,
    hoverRefs(ctl).filter((h) => h.kind !== 'project'),
  );
}

// the id of the first group body (not fading) that contains the head (a not-yet-immersive sphere)
function groupContainingHead(ctl) {
  if (!ctl.scene || !ctl.scene.bodies || typeof ctl.scene.bodies.list !== 'function') return null;
  const hd = localHead(ctl).pos;
  for (const b of ctl.scene.bodies.list()) {
    if (!b || b.kind !== 'group' || b.fade) continue;
    if (dist3(hd, b.pos) < b.r) return b.id;
  }
  return null;
}

export function labelPlanNow(ctl, m) {
  const head = localHead(ctl).pos;
  const insideGid = immInside(ctl) || groupContainingHead(ctl);
  const plan = xrlabels.labelPlan(m, {
    immersedGid: immInside(ctl),
    focusGid: ctl.selectedGid,
    hovers: hoverRefs(ctl),
    head,
  });
  const agents = Array.isArray(m.agents) ? m.agents : [];
  const keep = hoverRefs(ctl)
    .filter((h) => h && h.kind === 'agent')
    .map((h) => h.id);
  if (ctl.inputSt.focusChat) keep.push(ctl.inputSt.focusChat);
  for (const a of agents) if (a && a.needs) keep.push(a.id);
  // one candidate list for the whole pick (objPosOf would rebuild it per agent)
  const at = new Map(
    frameCands(ctl)
      .filter((c) => c.kind === 'agent')
      .map((c) => [c.id, c.pos]),
  );
  const r = xrlabels.crowdLabels({
    ids: plan.agents,
    agents,
    posOf: (id) => at.get(id) || null,
    head,
    keep,
    prev: ctl.crowdPicks,
    insideGid,
  });
  ctl.crowdPicks = r.picks;
  ctl.crowdOn = r.picks.size > 0;
  return { ...plan, agents: r.ids };
}

// the head moves: a crowded group's nearest names are re-picked four times a second (only names change: setLabelState)
export function crowdTick(ctl, now) {
  if (!ctl.crowdOn || now - ctl.crowdAt < 250) return;
  ctl.crowdAt = now;
  applyLabels(ctl);
}

export function effectiveLayout(ctl) {
  if (!ctl.rooms) return ctl.layout;
  let T = null;
  try {
    T = typeof ctl.rooms.T === 'function' ? ctl.rooms.T() : null;
  } catch {
    T = null;
  }
  if (
    ctl.effMemo &&
    ctl.effMemo.layout === ctl.layout &&
    ctl.effMemo.T === T &&
    ctl.effMemo.view === ctl.view &&
    ctl.effMemo.rooms === ctl.rooms
  )
    return ctl.effMemo.out;
  let out = ctl.layout;
  try {
    const rl = ctl.rooms.resolveLayout(ctl.layout);
    out = rl || ctl.layout;
  } catch {
    out = ctl.layout;
  }
  ctl.effMemo = { layout: ctl.layout, T, view: ctl.view, rooms: ctl.rooms, out };
  return out;
}

function syncRoomChats(ctl, rl) {
  if (!ctl.rooms || !rl || !Array.isArray(rl.panels)) return;
  for (const chat of ctl.openChats.values()) {
    if (chat.closed) continue;
    if (ctl.panelTweens && ctl.panelTweens.has(chat.id)) continue;
    const d =
      ctl.inputSt &&
      ctl.inputSt.drag &&
      Object.values(ctl.inputSt.drag).some((x) => x && x.kind === 'panel' && x.id === chat.id);
    if (d) continue;
    const p = rl.panels.find((x) => x && x.id === chat.id);
    if (!p || !p.place) continue;
    const key = JSON.stringify([p.place.pos, p.place.rot, p.place.space]);
    const cur = chat.place || {};
    if (key === JSON.stringify([cur.pos, cur.rot, cur.space])) continue;
    chat.place = p.place;
    try {
      if (chat.panel && typeof chat.panel.setPlace === 'function') chat.panel.setPlace(p.place);
    } catch {
      /* ignore */
    }
    try {
      chat.draw();
    } catch {
      /* ignore */
    }
  }
}

export function redraw(ctl) {
  ctl.lastRedraw = Date.now();
  const rl = effectiveLayout(ctl);
  syncRoomChats(ctl, rl);
  ctl.model = sceneModel(
    xrstore.fleetOf(ctl.store),
    fold.patchView(xrstore.groupsOf(ctl.store), ctl.foldLocal),
    rl,
    {
      colour: xterm,
      focusGid: ctl.selectedGid,
      hoverId: null,
      side: ctl.side,
      graph: xrstore.graphOf(ctl.store),
    },
  );
  const hoverIds = collectHoverIds(ctl, ctl.model);
  const plan = labelPlanNow(ctl, ctl.model);
  try {
    if (typeof ctl.scene.update === 'function') {
      const snap = ctl.snapOnce,
        snapIds = [...ctl.snapItems];
      ctl.snapOnce = new Set();
      ctl.snapItems = new Set();
      const groups = snap.size
        ? ctl.model.groups.map((g) => (snap.has(g.id) ? { ...g, snap: true } : g))
        : ctl.model.groups;
      ctl.scene.update(
        { ...ctl.model, groups },
        {
          labels: plan.agents,
          projects: plan.projects,
          snapIds,
          selectedGid: ctl.selectedGid,
          hoverIds,
          selectedIds: selectedAgents(ctl),
          now: Date.now(),
          pulled: pulledMap(ctl),
        },
      );
    }
  } catch (err) {
    console.error(err);
  }
}

// ---- SSE ------------------------------------------------------------------------------------------------------
function onFleet(ctl, d) {
  if (!d) return;
  try {
    xrstore.applyEvent(ctl.store, d);
  } catch (err) {
    console.error(err);
  }
  syncChatCards(ctl);
  scheduleRedraw(ctl);
}

function onTurns(ctl, d) {
  if (!d || !d.agent) return;
  for (const chat of [...ctl.openChats.values()]) {
    if (!chat.closed && chat.ref === d.agent) chat.onTurns();
  }
}

// an event another plugin asked for (xr.server_events): to one room kind's layer (`kind`), to every loaded layer as {t, data}
// (`t`), or to the item's own handle(data)
function onPluginEvent(ctl, it, d) {
  if (it.kind) {
    if (ctl.rooms) {
      try {
        ctl.rooms.kindEvent(it.kind, d);
      } catch {
        /* ignore */
      }
    }
    return;
  }
  if (it.t) {
    if (ctl.rooms && typeof ctl.rooms.serverEvent === 'function') {
      try {
        ctl.rooms.serverEvent(it.t, d);
      } catch {
        /* ignore */
      }
    }
    return;
  }
  if (typeof it.handle === 'function') it.handle(d);
}

function onXrEvent(ctl, d) {
  if (!d) return;
  if (d.device != null && d.device === ctl.ownDevice) return;
  if (ctl.rooms && typeof d.kind === 'string' && d.kind.startsWith('room-')) {
    try {
      if (ctl.rooms.onServer(d)) return;
    } catch {
      /* fall through */
    }
  }
  if (ctl.pending.length || ctl.saving) return;
  resyncLayout(ctl);
}

function onLive(ctl, v) {
  const next = typeof v === 'object' && v !== null ? !!(v.live ?? v.online) : !!v;
  const was = ctl.online;
  ctl.online = next;
  if (next && !was) {
    try {
      ctl.api
        .fleet()
        .then((f) => {
          xrstore.loadFleet(ctl.store, f);
          syncChatCards(ctl);
          redrawNow(ctl);
        })
        .catch(() => {});
    } catch {
      /* ignore */
    }
    for (const c of ctl.openChats.values()) if (!c.closed) c.refresh();
    if (ctl.pending.length) saveNow(ctl);
  }
  if (next !== was || next) refreshChatDraw(ctl);
}

export function startStream(ctl) {
  if (ctl.streamHandle) return;
  const refs = [...new Set([...ctl.openChats.values()].filter((c) => !c.closed).map((c) => c.ref))];
  ctl.lastWatchKey = refs.join(',');
  ctl.streamHandle = net.stream({
    tab: ctl.tab,
    watch: refs,
    on: {
      fleet: bound(ctl, onFleet),
      turns: bound(ctl, onTurns),
      xr: bound(ctl, onXrEvent),
      live: bound(ctl, onLive),
      x: bound(ctl, onPluginEvent),
    },
  });
}

// Recenter: the space's forward is where the head looks now, its origin under the head. `bring` also puts the chats in front again.
export function recenterNow(ctl, bring) {
  const h = headState(ctl);
  ctl.view = recenterHome(h.pos, h.yaw);
  applyView(ctl);
  ctl.viewSet = true;
  layoutOp(ctl, { op: 'home', yaw: ctl.view.yaw });
  if (ctl.menu) ctl.menu.reset();
  if (bring) {
    const lh = localHead(ctl);
    const placed = [];
    for (const c of ctl.openChats.values()) {
      if (c.closed) continue;
      const slot = freeChatSlot(lh.pos, lh.yaw, placed).place;
      placed.push(slot.pos);
      c.place = slot;
      try {
        c.panel.setPlace(slot);
      } catch {
        /* ignore */
      }
      layoutOp(ctl, { op: 'panel-move', id: c.id, place: slot });
      c.draw();
    }
  }
  ctl.dlog.add(
    'view',
    (bring ? 'bring to me' : 'recenter') +
      ' yaw ' +
      ctl.view.yaw.toFixed(2) +
      ' at ' +
      ctl.view.pos[0].toFixed(2) +
      ',' +
      ctl.view.pos[2].toFixed(2),
  );
  redrawNow(ctl);
}
