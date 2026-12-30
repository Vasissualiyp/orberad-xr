import { controllerRay } from './aim.js';
import { focusedChat, syncOpenPanelsFromLayout, toast } from './chats.js';
import { exitOff } from './debug.js';
import { endAlyx, endGrav, setGravTarget } from './gravity.js';
import { isLive } from './sources.js';
import { fin3, forwardDir, rotY } from './start.js';
import { applyLayoutToScene, effectiveLayout, homeYaw, localHead, redraw } from './view.js';
import { clampScale } from '../fleet/layout.js';
import * as xrspace from '../fleet/space.js';
import * as xrstore from '../fleet/store.js';
import * as work from '../fleet/work.js';
import { place as logicPlace } from '../math/geom.js';

// Pulled objects: the layout's `pulled` places, for the scene as ref -> {pos, open}
// the pulled places as drawn (a room-pinned entry resolved to the local frame)
export function pulledRaw(ctl) {
  const l = effectiveLayout(ctl);
  return l && l.pulled && typeof l.pulled === 'object' ? l.pulled : {};
}

export function pulledMap(ctl) {
  const out = new Map();
  for (const [ref, pl] of Object.entries(pulledRaw(ctl)))
    if (pl && Array.isArray(pl.pos))
      out.set(ref, {
        pos: pl.pos.slice(),
        open: ctl.selectedGid === ref,
        ...(Number.isFinite(pl.scale) ? { scale: pl.scale } : {}),
      });
  return out;
}

export const isPulled = (ctl, ref) => Object.prototype.hasOwnProperty.call(pulledRaw(ctl), ref);

export function bodyOf(ctl, kind, id) {
  try {
    return ctl.scene.bodies ? ctl.scene.bodies.get(kind, id) : null;
  } catch {
    return null;
  }
}

const pulledBody = (ctl, ref) => bodyOf(ctl, 'group', ref) || bodyOf(ctl, 'agent', ref);

function wsLive(ctl, head = null) {
  const keep = new Set();
  for (const ref of Object.keys(pulledRaw(ctl))) {
    const b = pulledBody(ctl, ref);
    if (b && (b.held || b.flying)) keep.add(ref);
  }
  return work.liveRefs(pulledRaw(ctl), {
    posOf: (ref) => {
      const b = pulledBody(ctl, ref);
      const pl = pulledRaw(ctl)[ref];
      return b ? b.pos : pl && Array.isArray(pl.pos) ? pl.pos : null;
    },
    rOf: (ref) => {
      const b = pulledBody(ctl, ref);
      return b ? b.r * (b.s || 1) : xrspace.SPACE.wsMaxR;
    },
    head: head || localHead(ctl).pos,
    keep,
  });
}

// a pulled object that is not near any more stops being pulled: a group keeps its place (with its scale), an agent goes home
export function leaveOpsFor(ctl, ref, pos) {
  const isGroup =
    !!bodyOf(ctl, 'group', ref) ||
    !!(ctl.model && ctl.model.groups && ctl.model.groups.some((g) => g.id === ref));
  const pl = pulledRaw(ctl)[ref];
  const sc = pl && Number.isFinite(Number(pl.scale)) ? clampScale(pl.scale) : null;
  let to = pos;
  if (isGroup && fin3(pos)) {
    const b = bodyOf(ctl, 'group', ref);
    to = xrspace.clampFree(pos, b ? b.r * (sc || 1) : 0.3, [0, xrspace.SPACE.eye, 0], {
      inside: (sc || 1) > 1,
    });
  }
  return work.leaveOps(ref, { kind: isGroup ? 'group' : 'agent', pos: to, scale: sc });
}

function pruneStale(ctl, refs, why) {
  const ops = [];
  for (const ref of refs) {
    const b = pulledBody(ctl, ref),
      pl = pulledRaw(ctl)[ref];
    ops.push(
      ...leaveOpsFor(
        ctl,
        ref,
        b ? b.pos.slice() : pl && Array.isArray(pl.pos) ? pl.pos.slice() : null,
      ),
    );
    if (why === 'workspace leave') ctl.dlog.add('space', 'workspace leave ' + ref);
  }
  return layoutOps(ctl, ops);
}

export function pruneAtLoad(ctl) {
  if (ctl.wsPruned || ctl.ro || !ctl.model) return;
  ctl.wsPruned = true;
  const stale = wsLive(ctl, [0, xrspace.SPACE.eye, 0]).stale;
  if (!stale.length) return;
  pruneStale(ctl, stale, 'workspace pruned');
  ctl.dlog.add('space', 'workspace pruned ' + stale.length + ' stale');
}

export function pull(ctl, kind, id, why = 'flick', at = null) {
  if (ctl.ro || isPulled(ctl, id)) return false;
  // the workspace counts only what is near (held and flying bodies count as live); stale entries heal first
  let lr = wsLive(ctl);
  if (lr.live.length >= xrspace.SPACE.wsMax) {
    if (lr.stale.length) {
      pruneStale(ctl, lr.stale, 'workspace leave');
      lr = wsLive(ctl);
    }
    if (lr.live.length >= xrspace.SPACE.wsMax) {
      toast(ctl, work.fullText(lr.live.length));
      return false;
    }
  }
  const lh = localHead(ctl);
  const occ = lr.live.map((ref) => ({ pos: pulledRaw(ctl)[ref].pos, r: xrspace.SPACE.wsMaxR }));
  const slot = Array.isArray(at) ? at : xrspace.freeWorkspaceSlot(lh, ctl.side, occ); // Alyx: the catch point at the hand
  layoutOp(ctl, { op: 'pull', ref: id, place: logicPlace(slot, [0, 0, 0, 1]) });
  ctl.dlog.add('space', 'pull ' + kind + ' ' + id + ' (' + why + ')');
  return true;
}

export function unpull(ctl, kind, id, why = 'flick') {
  if (ctl.ro || !isPulled(ctl, id)) return false;
  if (ctl.selectedGid === id) ctl.selectedGid = null;
  const b = bodyOf(ctl, kind, id);
  layoutOp(ctl, { op: 'unpull', ref: id });
  // it flies home: a kick toward the home slot, the weak spring finishes the way
  if (b && ctl.scene.bodies)
    ctl.scene.bodies.kick(
      kind,
      id,
      [(b.home[0] - b.pos[0]) * 2.2, (b.home[1] - b.pos[1]) * 2.2, (b.home[2] - b.pos[2]) * 2.2],
      4,
    );
  ctl.dlog.add('space', 'send home ' + kind + ' ' + id + ' (' + why + ')');
  return true;
}

export function setSide(ctl, next, why) {
  ctl.side = xrspace.normSide(next);
  try {
    if (ctl.prefs && typeof ctl.prefs.set === 'function') ctl.prefs.set({ side: ctl.side });
  } catch {
    /* no storage */
  }
  try {
    if (typeof ctl.scene.setSide === 'function') ctl.scene.setSide(ctl.side);
  } catch {
    /* ignore */
  }
  ctl.dlog.add(
    'space',
    'agent side ' + why + ' yaw ' + ctl.side.yaw.toFixed(2) + ' pitch ' + ctl.side.pitch.toFixed(2),
  );
  redrawNow(ctl);
  if (ctl.menu) ctl.menu.draw();
}

export function setAim(ctl, v) {
  ctl.aim = ctl.AIMS.includes(v) ? v : 'ray';
  ctl.rec.aim(Date.now(), ctl.aim);
  try {
    if (ctl.prefs && typeof ctl.prefs.set === 'function') ctl.prefs.set({ aim: ctl.aim });
  } catch {
    /* no storage */
  }
  for (const hand of Object.keys(ctl.gravTargets)) setGravTarget(ctl, hand, null);
  for (const hand of Object.keys(ctl.gravHolds)) endGrav(ctl, hand, true);
  for (const hand of Object.keys(ctl.alyxHolds)) endAlyx(ctl, hand, true);
  ctl.dlog.add('space', 'aim ' + ctl.aim);
  if (ctl.menu) ctl.menu.draw();
}

export function setGlass(ctl, v) {
  ctl.glass = Math.max(0, Math.min(1, Math.round(Number(v) * 10) / 10));
  try {
    if (ctl.prefs && typeof ctl.prefs.set === 'function') ctl.prefs.set({ glass: ctl.glass });
  } catch {
    /* no storage */
  }
  try {
    if (typeof ctl.scene.setGlass === 'function') ctl.scene.setGlass(ctl.glass);
  } catch {
    /* ignore */
  }
  if (ctl.menu) ctl.menu.draw();
}

// "Agents here": the side's centre where a controller ray points now (else where the head looks)
export function agentsHere(ctl) {
  let dir = null;
  for (const c of ctl.xrControllers) {
    if (isLive(ctl, c.obj)) {
      const r = controllerRay(ctl, c);
      dir = rotY(r.dir, -homeYaw(ctl));
      break;
    }
  }
  if (!dir) {
    const lh = localHead(ctl);
    dir = forwardDir(lh.yaw);
  }
  setSide(ctl, xrspace.sideFromDir(dir), 'here');
}

// the agent whose chat is focused wears the selection ring
export function selectedAgents(ctl) {
  const fc = focusedChat(ctl);
  return fc && !fc.closed ? [fc.ref] : [];
}

export function redrawNow(ctl) {
  if (ctl.redrawTimer) {
    clearTimeout(ctl.redrawTimer);
    ctl.redrawTimer = null;
  }
  redraw(ctl);
}

export function scheduleRedraw(ctl) {
  if (ctl.redrawTimer) return;
  const wait = Math.max(0, 250 - (Date.now() - ctl.lastRedraw));
  ctl.redrawTimer = setTimeout(() => {
    ctl.redrawTimer = null;
    redraw(ctl);
  }, wait);
}

function scheduleSave(ctl, delay = 1000) {
  if (ctl.ro) return;
  if (ctl.saveTimer) clearTimeout(ctl.saveTimer);
  ctl.saveTimer = setTimeout(() => {
    ctl.saveTimer = null;
    saveNow(ctl);
  }, delay);
}

export async function saveNow(ctl) {
  if (ctl.ro || ctl.saving || !ctl.pending.length) return;
  ctl.saving = true;
  const ops = ctl.pending.splice(0, ctl.pending.length);
  const id = ctl.layout.id;
  try {
    const answer = await ctl.api.xrSave(id, xrstore.savePayload(ctl.layout));
    ctl.saving = false;
    ctl.conflicts = 0;
    if (answer && typeof answer === 'object') {
      let next = answer;
      if (ctl.pending.length) {
        try {
          const replayed = xrstore.replay(answer, ctl.pending.slice());
          if (replayed) next = replayed;
        } catch {
          /* keep server answer */
        }
      }
      ctl.layout = next;
      applyLayoutToScene(ctl);
      redrawNow(ctl);
    }
    if (ctl.pending.length) scheduleSave(ctl, 50);
  } catch (err) {
    ctl.saving = false;
    if (err && err.status === 409 && err.data && err.data.layout) {
      ctl.conflicts++;
      const allOps = ops.concat(ctl.pending.splice(0, ctl.pending.length));
      if (ctl.conflicts >= 3) {
        ctl.layout = err.data.layout;
        ctl.conflicts = 0;
        applyLayoutToScene(ctl);
        redrawNow(ctl);
        toast(ctl, 'Layout changed on another device');
      } else {
        let replayed = null;
        try {
          replayed = xrstore.replay(err.data.layout, allOps);
        } catch {
          replayed = null;
        }
        ctl.layout = replayed || err.data.layout;
        ctl.pending.push(...allOps);
        applyLayoutToScene(ctl);
        redrawNow(ctl);
        scheduleSave(ctl, 20);
      }
    } else if (err && err.status === 0) {
      ctl.pending.unshift(...ops);
    } else {
      ctl.pending.unshift(...ops);
      toast(ctl, (err && err.message) || 'Could not save layout');
      scheduleSave(ctl, 5000);
    }
  }
}

function pinOp(ctl, op) {
  if (!ctl.rooms || !op || typeof op !== 'object') return op;
  let kind = null;
  if (op.op === 'panel-add' || op.op === 'panel-move') kind = 'chat';
  else if (op.op === 'place-group' || op.op === 'pull') kind = 'group'; // a pulled place is pinned like a group's
  if (!kind) return op;
  if (op.op === 'panel-add') {
    if (!op.panel || !op.panel.place) return op;
    const pl = ctl.rooms.pinPlace(op.panel.place, kind);
    return pl === op.panel.place ? op : { ...op, panel: { ...op.panel, place: pl } };
  }
  if (!op.place) return op;
  const pl = ctl.rooms.pinPlace(op.place, kind);
  return pl === op.place ? op : { ...op, place: pl };
}

export function layoutOp(ctl, op) {
  if (!op) return false;
  const used = pinOp(ctl, op);
  let next = null;
  try {
    next = xrstore.layoutOp(ctl.layout, used);
  } catch {
    next = null;
  }
  if (!next) return false;
  ctl.layout = next;
  if (!ctl.ro) {
    ctl.pending.push(used);
    scheduleSave(ctl);
  }
  applyLayoutToScene(ctl);
  redrawNow(ctl);
  return true;
}

// several ops as ONE write (one pending batch, one save, one redraw): the relaxation's settle steps
export function layoutOps(ctl, ops, raw = false) {
  if (!Array.isArray(ops) || !ops.length) return false;
  let cur = ctl.layout,
    did = false;
  const used = [];
  for (const op of ops) {
    const u = raw ? op : pinOp(ctl, op);
    let next = null;
    try {
      next = xrstore.layoutOp(cur, u);
    } catch {
      next = null;
    }
    if (!next) continue;
    cur = next;
    did = true;
    used.push(u);
  }
  if (!did) return false;
  ctl.layout = cur;
  if (!ctl.ro) {
    ctl.pending.push(...used);
    scheduleSave(ctl);
  }
  applyLayoutToScene(ctl);
  redrawNow(ctl);
  return true;
}

export function flushSave(ctl) {
  if (ctl.ro || !ctl.pending.length) return;
  const ops = ctl.pending.splice(0, ctl.pending.length);
  try {
    const payload = xrstore.savePayload(ctl.layout);
    ctl.api.xrSave(ctl.layout.id, payload).catch(() => {
      ctl.pending.unshift(...ops);
    });
  } catch {
    ctl.pending.unshift(...ops);
  }
}

export async function resyncLayout(ctl) {
  if (ctl.resyncing) return;
  ctl.resyncing = true;
  try {
    const xr = await ctl.api.xrGet();
    if (xr) {
      // an op made while the GET was on its way (a landed throw, a drop) is replayed onto the answer: an older layout from the
      // server must never put a released sphere back where it was
      if (xr.layout) {
        let next = xr.layout;
        if (ctl.pending.length) {
          try {
            next = xrstore.replay(xr.layout, ctl.pending.slice()) || xr.layout;
          } catch {
            next = xr.layout;
          }
        }
        ctl.layout = next;
      }
      if (xr.ro != null) ctl.ro = !!xr.ro;
    }
    syncOpenPanelsFromLayout(ctl);
    applyLayoutToScene(ctl);
    redrawNow(ctl);
  } catch (err) {
    if (err && err.status === 404) {
      exitOff(ctl);
    }
  } finally {
    ctl.resyncing = false;
  }
}
