import { openNewGroup } from '../chat/confirm.js';
import { agentGid, projectGid } from './aim.js';
import { toast } from './chats.js';
import { startPanelTween } from './facing.js';
import { fbButtonOf } from './hold.js';
import { noteUiPlace, panelObjOf } from './panelgrab.js';
import { bodyOf, layoutOp, layoutOps, redrawNow } from './save.js';
import { fin3 } from './start.js';
import { homeObj, localHead, redraw } from './view.js';
import { drawnModel } from '../fleet/layout.js';
import { dropAction, dropTarget } from '../fleet/model.js';
import * as xrstore from '../fleet/store.js';
import * as xrimmerse from '../grab/immerse.js';
import * as relax from '../grab/relax.js';
import { busyHoverOk, handIdle as logicHandIdle, localOffset } from '../input/rules.js';
import { localToWorld } from '../math/geom.js';

export function normDragId(ctl, fx, hit) {
  let kind = fx.kind,
    id = fx.id;
  if (kind === 'button') {
    kind = 'panel';
    id =
      (hit && hit.panel) ||
      (typeof id === 'string' && id.includes(':') ? id.slice(0, id.lastIndexOf(':')) : id);
  }
  return { kind, id };
}

function syncCarried(ctl) {
  if (typeof ctl.scene.setCarried !== 'function') return;
  try {
    ctl.scene.setCarried(Object.values(ctl.carried).map((c) => ({ kind: c.kind, id: c.id })));
  } catch {
    /* ignore */
  }
}

function ghostScale(ctl, kind, id) {
  const gid =
    kind === 'agent' ? agentGid(ctl, id) : kind === 'project' ? projectGid(ctl, id) : null;
  const b = gid != null ? bodyOf(ctl, 'group', gid) : null;
  return b && Number.isFinite(b.s) && b.s > 0 ? xrimmerse.capScale(b.s) : 1; // the ghost is drawn at the capped item size
}

export function setGhostLocal(ctl, hand, obj, pos) {
  if (typeof ctl.scene.setGhost !== 'function') return;
  let p = null;
  if (obj && (obj.kind === 'agent' || obj.kind === 'project')) {
    if (!obj.scale) obj = { ...obj, scale: ghostScale(ctl, obj.kind, obj.id) };
    const c = ctl.carried[hand];
    if (!c || c.kind !== obj.kind || c.id !== obj.id) {
      ctl.carried[hand] = { kind: obj.kind, id: obj.id };
      syncCarried(ctl);
    }
  } else if (ctl.carried[hand]) {
    delete ctl.carried[hand];
    syncCarried(ctl);
  }
  if (obj && Array.isArray(pos)) {
    try {
      p = localToWorld(pos, homeObj(ctl));
    } catch {
      p = pos;
    }
  }
  // the ghost's local track (the spring field's driver); only an agent / project ghost counts
  if (obj && (obj.kind === 'agent' || obj.kind === 'project') && fin3(pos)) {
    const tr = ctl.ghostAt[hand] || (ctl.ghostAt[hand] = []),
      t = Date.now();
    tr.push({ p: pos.slice(0, 3), t });
    while (tr.length > 2 && t - tr[0].t > 120) tr.shift();
  } else delete ctl.ghostAt[hand];
  try {
    ctl.scene.setGhost(hand, obj || null, p);
  } catch {
    /* ignore */
  }
}

// one idle test for the whole page (input/rules.js handIdle); the kinds ask it through the rooms host
export function handIdleNow(ctl, hand) {
  try {
    return logicHandIdle(hand, {
      drag: ctl.inputSt && ctl.inputSt.drag,
      panelCarry: ctl.panelCarry,
      panelGrabs: ctl.panelGrabs,
      carried: ctl.carried,
      bodyDrags: ctl.bodyDrags,
      nearGrabs: ctl.nearGrabs,
      gravHolds: ctl.gravHolds,
      alyxHolds: ctl.alyxHolds,
      scrollGrabs: ctl.scrollGrabs,
      spins: ctl.spins,
      facings: ctl.facings,
      panelRs: ctl.panelRs,
      pinchSt: ctl.pinchSt,
      held: Object.fromEntries(ctl.slides.holding().map((h) => [h, 1])),
    });
  } catch {
    return true;
  } // (a state map not built yet = idle)
}

export function setHoverLocal(ctl, hand, hit) {
  if (typeof ctl.scene.setHover !== 'function') return;
  let h = hit || null;
  if (
    h &&
    !handIdleNow(ctl, hand) &&
    !busyHoverOk(h, !!(ctl.inputSt.drag && ctl.inputSt.drag[hand]))
  )
    h = null; // a busy hand lights nothing else
  if (h && Array.isArray(h.point)) {
    try {
      h = { ...h, point: localToWorld(h.point, homeObj(ctl)) };
    } catch {
      /* keep local */
    }
  }
  try {
    ctl.scene.setHover(hand, h);
  } catch {
    /* ignore */
  }
  try {
    ctl.hx.hover(
      hand,
      h && h.kind !== 'button' && h.kind !== 'panel' ? { kind: h.kind, id: h.id } : null,
      'ray',
    );
  } catch {
    /* no haptics */
  }
  const fk = h && h.kind === 'button' && h.panel ? h.panel + '|' + h.button : null;
  if (fk !== (ctl.fbHover[hand] || null)) {
    ctl.fbHover[hand] = fk;
    if (fk) {
      const b = fbButtonOf(ctl, h.panel, h.button);
      if (b && !b.static) ctl.feedback.emit({ t: 'hover', hand, disabled: !!b.disabled });
    }
  }
}

export function handleDrop(ctl, hand, drag) {
  setGhostLocal(ctl, hand, null, null);
  if (!drag) return;
  const d = { ...drag };
  if (d.kind === 'button') {
    d.kind = 'panel';
    d.id =
      d.panel ||
      (typeof d.id === 'string' && d.id.includes(':')
        ? d.id.slice(0, d.id.lastIndexOf(':'))
        : d.id);
  }
  if (!d.head) d.head = localHead(ctl);
  const to = Array.isArray(d.to) ? d.to : d.from;
  d.to = to;
  if (!ctl.model) redraw(ctl);
  let target;
  // judged where the spheres are drawn, not at their saved homes
  let dm = ctl.model;
  try {
    const drawn = {};
    if (ctl.scene.bodies)
      for (const b of ctl.scene.bodies.list())
        if (b.kind === 'group' && !b.fade) {
          const g = bodyOf(ctl, 'group', b.id);
          drawn[b.id] = {
            pos: b.pos,
            s: g ? g.s : 1,
            q: g && Array.isArray(g.q) ? g.q : null,
            br: g && Array.isArray(g.br) ? g.br : null,
          };
        } // q = the sphere's turn
    dm = drawnModel(ctl.model, drawn);
  } catch {
    dm = ctl.model;
  }
  try {
    target = dropTarget(d.to, dm, { exclude: d.kind === 'group' ? d.id : null });
  } catch {
    target = { kind: 'empty' };
  }
  let action = null;
  try {
    action = dropAction(d, target, dm);
  } catch (err) {
    console.error(err);
    return;
  }
  if (!action || action.op === 'none') return;
  const fail = (err) => toast(ctl, (err && err.message) || 'Could not complete the drop');
  if (action.op === 'move') {
    Promise.resolve(ctl.api.moveAgents(action.ids || [d.id], action.gid)).catch(fail);
  } else if (action.op === 'join') {
    // the joined agent keeps the spot it was dropped at (no snap onto the member ring)
    const ref = (action.ids && action.ids[0]) || d.id;
    Promise.resolve(ctl.api.joinProject(action.ids || [d.id], action.pid))
      .then(() => ctl.api.groups())
      .then((g) => {
        if (g) {
          xrstore.setGroups(ctl.store, g);
          redrawNow(ctl);
        } // the project's members changed: the model must know before the offset is written
        if (Array.isArray(action.off)) {
          ctl.snapItems.add('agent:' + ref); // the dropped item stays exactly where the hand put it
          layoutOp(ctl, { op: 'offset', ref, gid: action.gid, off: action.off });
          relaxAfterDrop(ctl, action.gid, 'agent:' + ref, hand);
        }
      })
      .catch(fail);
  } else if (action.op === 'project-offset') {
    // a project head moved inside its group: the crystal / master and the ring members follow it
    const pr =
      ctl.model && ctl.model.projects ? ctl.model.projects.find((x) => x.id === action.pid) : null;
    const g0 =
      ctl.model && ctl.model.groups ? ctl.model.groups.find((x) => x.id === action.gid) : null;
    const old =
      ctl.layout &&
      ctl.layout.projects &&
      ctl.layout.projects[action.pid] &&
      ctl.layout.projects[action.pid].gid === action.gid &&
      Array.isArray(ctl.layout.projects[action.pid].off)
        ? ctl.layout.projects[action.pid].off
        : pr && g0
          ? localOffset(pr.pos, g0)
          : action.off;
    const delta = [0, 1, 2].map((i) => Math.round((action.off[i] - old[i]) * 1e4) / 1e4);
    ctl.snapItems.add('project:' + action.pid);
    if (d.kind === 'agent') ctl.snapItems.add('agent:' + d.id);
    layoutOp(ctl, {
      op: 'project-offset',
      pid: action.pid,
      gid: action.gid,
      off: action.off,
      members: pr ? (pr.members || []).slice() : [],
      delta,
    });
    relaxAfterDrop(ctl, action.gid, 'project:' + action.pid, hand);
  } else if (action.op === 'offset') {
    ctl.snapItems.add('agent:' + (action.ref != null ? action.ref : d.id));
    layoutOp(ctl, {
      op: 'offset',
      ref: action.ref != null ? action.ref : d.id,
      gid: action.gid,
      off: action.off,
    });
    relaxAfterDrop(ctl, action.gid, 'agent:' + (action.ref != null ? action.ref : d.id), hand);
  } else if (action.op === 'place-group') {
    // the sphere lands where the ghost stood (no flight across the space) and keeps the hand's velocity
    ctl.snapOnce.add(action.gid);
    layoutOp(ctl, { op: 'place-group', gid: action.gid, place: action.place });
    if (Array.isArray(d.throwV) && ctl.scene.bodies)
      ctl.scene.bodies.kick('group', action.gid, d.throwV);
  } else if (action.op === 'place-panel') {
    const o = panelObjOf(ctl, action.id);
    const from =
      o && o.panel && o.panel.mesh
        ? { pos: o.panel.mesh.position.toArray(), rot: o.panel.mesh.quaternion.toArray() }
        : null;
    if (o && o.ex && typeof o.ex.setPlace === 'function') {
      o.ex.setPlace(action.place);
      noteUiPlace(ctl, action.id, action.place, null);
    } // menu, debug: session panels, not in the layout
    else layoutOp(ctl, { op: 'panel-move', id: action.id, place: action.place });
    // the window kept its orientation while carried (only the ghost turned): now it travels and turns to the ghost's place
    if (o && o.panel && from) startPanelTween(ctl, action.id, o.panel, from, action.place);
    if (o && o.chat && Number.isFinite(d.scale)) {
      const w = o.chat.width;
      layoutOp(ctl, {
        op: 'panel-size',
        id: action.id,
        size: [Math.round(w * 1e4) / 1e4, Math.round(w * 1.25 * 1e4) / 1e4],
      });
    }
  } else if (action.op === 'newgroup') {
    const nd = { ...d, id: (action.ids && action.ids[0]) || d.id, at: action.at, to: action.at };
    try {
      openNewGroup(ctl.ctx, nd);
    } catch (err) {
      fail(err);
    }
  }
}

function relaxAfterDrop(ctl, gid, key, hand) {
  if (ctl.ro || !relax.RELAX.on || !ctl.model) return;
  let it = null;
  try {
    it = relax.itemsOf(ctl.model, gid);
  } catch {
    it = null;
  }
  if (!it || !it.items.length) return;
  const pinned = new Set([key]);
  for (const [h, c] of Object.entries(ctl.carried))
    if (h !== hand && c) pinned.add(c.kind + ':' + c.id);
  let moves = [];
  try {
    moves = relax.relax(it.items, { pinned, R: it.R });
  } catch {
    moves = [];
  }
  if (!moves.length) return;
  ctl.dlog.add('drop', 'relax ' + gid + ' moved ' + moves.length);
  // ONE write (one batch, one save, one rebuild); the spring field settles the drawn move at frame rate (relax.stepped 1 = the older timed steps)
  const steps =
    relax.RELAX.stepped && relax.RELAX.settleMs > 0 ? Math.max(1, relax.RELAX.settleSteps) : 1;
  const last = new Map(moves.map((m) => [m.key, m.from.slice()]));
  const write = (k) => {
    if (ctl.disposedCtl) return;
    const ops = [];
    for (const m of relax.lerpMoves(moves, k)) {
      if (m.kind === 'agent') ops.push({ op: 'offset', ref: m.id, gid, off: m.off });
      else {
        const pr =
          ctl.model && ctl.model.projects ? ctl.model.projects.find((x) => x.id === m.id) : null;
        const prev = last.get(m.key);
        ops.push({
          op: 'project-offset',
          pid: m.id,
          gid,
          off: m.off,
          members: pr ? (pr.members || []).slice() : [],
          delta: [0, 1, 2].map((i) => Math.round((m.off[i] - prev[i]) * 1e4) / 1e4),
        });
      }
      last.set(m.key, m.off.slice());
    }
    layoutOps(ctl, ops);
  };
  if (steps === 1) {
    write(1);
    return;
  }
  for (let n = 1; n <= steps; n++) {
    const t = setTimeout(
      () => {
        ctl.relaxTimers.delete(t);
        write(n / steps);
      },
      Math.round((relax.RELAX.settleMs / steps) * n),
    );
    ctl.relaxTimers.add(t);
  }
}
