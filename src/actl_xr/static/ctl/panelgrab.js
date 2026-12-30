import { controllerRay } from './aim.js';
import { localRayOf } from './gravity.js';
import { ctrlOf } from './hold.js';
import { roomPromptDraw } from './roomwire.js';
import { layoutOp, layoutOps, redrawNow } from './save.js';
import { reraster, settleSize, sizeKindOf } from './size.js';
import { applyLayoutToScene, homeYaw } from './view.js';
import * as pgrab from '../grab/pgrab.js';
import * as xrscale from '../grab/scale.js';
import { place as logicPlace } from '../math/geom.js';
import * as xrnear from '../math/near.js';
import { lockHintSpec } from '../menu/fit.js';
import { MENU_W } from '../menu/menu.js';
import { createPanel } from '../ui/panel.js';
import * as panelsize from '../ui/panelsize.js';
import * as spawn from '../ui/spawn.js';

// a panel being shown turns about the head until it covers no open window and none covers it (two panels at
// the same spot: the nearer quad took every ray, so the one behind answered nothing until it was dragged clear). Once, at the show.
export function spawnClear(ctl, id) {
  try {
    const ex = ctl.extraPanels.get(id),
      P = ex && ex.obj && ex.obj.panel,
      T = ctl.scene.THREE,
      cam = ctl.scene.camera;
    if (
      !P ||
      !P.mesh ||
      !P.mesh.parent ||
      !T ||
      !cam ||
      !spawn.isSpawnKind(ex.kind) ||
      ex.obj.hidden
    )
      return false;
    const wp = (m) => {
      m.updateMatrixWorld(true);
      const v = new T.Vector3();
      m.getWorldPosition(v);
      return [v.x, v.y, v.z];
    };
    const obs = [],
      ids = [];
    const add = (oid, Q, kind, hidden) => {
      if (
        oid === id ||
        !Q ||
        !Q.mesh ||
        !Q.mesh.parent ||
        Q.mesh.visible === false ||
        hidden ||
        (kind !== 'chat' && !spawn.isSpawnKind(kind))
      )
        return;
      obs.push({ pos: wp(Q.mesh), w: Q.w, h: Q.h });
      ids.push(oid);
    };
    for (const [oid, e] of ctl.extraPanels)
      add(oid, e.obj && e.obj.panel, e.kind, !!(e.obj && e.obj.hidden));
    for (const [cid, c] of ctl.openChats) if (!c.closed) add(cid, c.panel, 'chat', false);
    if (!obs.length) return false;
    const head = wp(cam);
    const r = spawn.clearTurn(head, { pos: wp(P.mesh), w: P.w, h: P.h }, obs);
    if (!r.turn) {
      if (r.hits.length)
        ctl.dlog.add(
          'view',
          'spawn ' + id + ': no clear spot near ' + r.hits.map((i) => ids[i]).join(','),
        );
      return false;
    }
    const parent = P.mesh.parent;
    const lp = parent.worldToLocal(new T.Vector3(r.pos[0], r.pos[1], r.pos[2]));
    const pq = new T.Quaternion();
    parent.getWorldQuaternion(pq);
    const wq = new T.Quaternion();
    P.mesh.getWorldQuaternion(wq);
    const nq = spawn.turnRot([wq.x, wq.y, wq.z, wq.w], r.turn);
    const lq = pq
      .clone()
      .invert()
      .multiply(new T.Quaternion(nq[0], nq[1], nq[2], nq[3]));
    const old = ex.obj.place && typeof ex.obj.place === 'object' ? ex.obj.place : null;
    const place = { ...(old || {}), pos: [lp.x, lp.y, lp.z], rot: [lq.x, lq.y, lq.z, lq.w] };
    if (typeof ex.obj.setPlace === 'function') ex.obj.setPlace(place);
    else {
      P.setPlace(place);
      const pd = Object.getOwnPropertyDescriptor(ex.obj, 'place');
      if (pd && pd.writable) ex.obj.place = place; // a plain stored place (the no-room page) follows too
    }
    ctl.dlog.add(
      'view',
      'spawn ' +
        id +
        ' turned ' +
        Math.round((r.turn * 180) / Math.PI) +
        ' deg clear of ' +
        r.hits.map((i) => ids[i]).join(','),
    );
    return true;
  } catch (err) {
    console.error(err);
    return false;
  }
}

// an open() of a window that is already shown re-places it at its fixed spot (the Room page on every open): checked again after it
export function spawnWrap(ctl, obj) {
  if (!obj || obj.__spawnWrapped || typeof obj.open !== 'function') return;
  const open0 = obj.open;
  obj.open = function spawnOpen(...args) {
    const r = open0.apply(this, args);
    const id = obj.panel && obj.panel.id;
    if (id && ctl.extraPanels.has(id) && !(r && typeof r.then === 'function')) spawnClear(ctl, id);
    return r;
  };
  obj.__spawnWrapped = true;
}

export function panelObjOf(ctl, id) {
  const chat = ctl.openChats.get(id);
  if (chat) return { panel: chat.panel, place: chat.place, chat };
  const ex = ctl.extraPanels.get(id);
  if (ex && ex.obj && ex.obj.panel) return { panel: ex.obj.panel, place: ex.obj.place, ex: ex.obj };
  return null;
}

export function carryPanel(ctl, id, pos) {
  const o = panelObjOf(ctl, id);
  if (!o || !o.panel || !o.place || !Array.isArray(pos)) return;
  ctl.panelTweens.delete(id);
  try {
    o.panel.setPlace({ ...o.place, pos: pos.slice(0, 3) });
  } catch {
    /* gone */
  }
}

export function uncarryPanel(ctl, id) {
  const o = panelObjOf(ctl, id);
  if (o && o.panel && o.place) {
    try {
      o.panel.setPlace(o.place);
    } catch {
      /* gone */
    }
  }
}

export function panelPosOf(ctl, id) {
  const o = panelObjOf(ctl, id);
  return o && o.place && Array.isArray(o.place.pos) ? o.place.pos : null;
}

// ---- the one-hand panel grab, on the panel AS IT IS DRAWN NOW (grab/pgrab.js)
function panelWidthOf(ctl, id) {
  const o = panelObjOf(ctl, id);
  if (!o) return 0.9;
  if (o.chat) return o.chat.width;
  if (ctl.menu && id === ctl.menu.id) return ctl.menu.width();
  return o.panel.w * (o.panel.scale || 1);
}

// the mesh's pose (a carry, a resize or a drop tween moves it before the stored place changes: never grab the stored place)
export function panelPose(ctl, id) {
  const o = panelObjOf(ctl, id);
  if (!o || !o.panel) return null;
  const m = o.panel.mesh,
    width = panelWidthOf(ctl, id);
  if (m && m.position && m.quaternion)
    return { pos: m.position.toArray(), rot: m.quaternion.toArray(), width };
  return o.place && Array.isArray(o.place.pos)
    ? { pos: o.place.pos.slice(), rot: (o.place.rot || [0, 0, 0, 1]).slice(), width }
    : null;
}

// where a ray meets a panel's plane (null: behind, or along it)
function panelPlaneHit(ctl, pose, ray) {
  if (!pose || !ray) return null;
  const n = xrnear.qrot(pose.rot, [0, 0, 1]),
    d = ray.dir,
    dn = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
  if (Math.abs(dn) < 0.05) return null;
  const t =
    ((pose.pos[0] - ray.origin[0]) * n[0] +
      (pose.pos[1] - ray.origin[1]) * n[1] +
      (pose.pos[2] - ray.origin[2]) * n[2]) /
    dn;
  return t > 0 ? [0, 1, 2].map((i) => ray.origin[i] + d[i] * t) : null;
}

// the point projected onto the panel's plane (a hand touching it)
export function panelProject(ctl, pose, p) {
  const n = xrnear.qrot(pose.rot, [0, 0, 1]),
    k = (p[0] - pose.pos[0]) * n[0] + (p[1] - pose.pos[1]) * n[1] + (p[2] - pose.pos[2]) * n[2];
  return [p[0] - n[0] * k, p[1] - n[1] * k, p[2] - n[2] * k];
}

// the grab ray plus the controller's rotation in local space (the panel follows its roll and pitch too)
function panelRayOf(ctl, hand) {
  const ray = localRayOf(ctl, hand),
    c = ctrlOf(ctl, hand);
  if (!ray || !c || !c.obj) return ray;
  try {
    const r = controllerRay(ctl, c);
    return { ...ray, rot: pgrab.yawed(r.rot, -homeYaw(ctl)) };
  } catch {
    return ray;
  }
}

// the lock buttons of the hand that holds the panel: X/A (button 4) holds its facing, Y/B (button 5) keeps it upright
function panelLocks(ctl, hand) {
  const c = ctrlOf(ctl, hand),
    d = c && c.padDown;
  return d && ctl.pollFrame - d.at <= 1 ? { y: !!d.a, t: !!d.b } : { y: false, t: false };
}

function lockHintTick(ctl) {
  const hand = Object.keys(ctl.panelGrabs)[0],
    g = hand && ctl.panelGrabs[hand],
    o = g && panelObjOf(ctl, g.id),
    pose = g && panelPose(ctl, g.id);
  if (!g || !o || !pose) {
    if (ctl.lockHint) {
      try {
        ctl.scene.removePanel(ctl.lockHint.id);
      } catch {
        /* ignore */
      }
      ctl.lockHint = null;
      ctl.lockHintSig = '';
    }
    return;
  }
  const lk = panelLocks(ctl, hand);
  if (!ctl.lockHint) {
    ctl.lockHint = createPanel({
      id: 'xr-lockhint',
      w: 0.8,
      h: 0.12,
      kind: 'toast',
      THREE: ctl.scene.THREE,
    });
    if (typeof ctl.scene.addPanel === 'function') ctl.scene.addPanel(ctl.lockHint);
    ctl.lockHintSig = '';
  }
  const sig = (lk.y ? 'y' : '-') + (lk.t ? 't' : '-') + (pgrab.PROT.fullRot ? 'f' : 'n');
  if (sig !== ctl.lockHintSig) {
    ctl.lockHintSig = sig;
    try {
      ctl.lockHint.draw(lockHintSpec(lk, !!pgrab.PROT.fullRot));
    } catch {
      /* ignore */
    }
  }
  const hh = (o.panel.h || pose.width * 1.25) * (o.panel.scale || 1),
    d = xrnear.qrot(pose.rot, [0, -(hh / 2 + 0.1), 0.01]);
  try {
    ctl.lockHint.setPlace({
      pos: [0, 1, 2].map((i) => pose.pos[i] + d[i]),
      rot: pose.rot,
      space: 'local-floor',
    });
  } catch {
    /* ignore */
  }
}

// `point`: the grab point when it is known (a hand on the panel, the marker a two-hand resize hands over); else the ray's hit now
export function beginPanelGrab(ctl, hand, id, point = null) {
  const pose = panelPose(ctl, id),
    ray = panelRayOf(ctl, hand);
  if (!pose || !ray) return false;
  const hit = point || panelPlaneHit(ctl, pose, ray);
  if (!hit) return false;
  const st = pgrab.begin(pose, ray, hit);
  if (!st) return false;
  ctl.panelTweens.delete(id);
  const o = panelObjOf(ctl, id);
  if (o && o.chat) o.chat.rasterHold = true;
  ctl.panelGrabs[hand] = {
    id,
    st,
    place0: { pos: pose.pos, rot: pose.rot },
    w0: pose.width,
    stickAt: 0,
  };
  ctl.dlog.add('near', 'grab panel ' + id + ' at local ' + st.L.map((x) => x.toFixed(2)).join(','));
  return true;
}

function applyPanelPose(ctl, id, pose) {
  const o = panelObjOf(ctl, id);
  if (!o || !o.panel || !pose) return;
  if (o.chat) {
    if (Math.abs(o.chat.width - pose.width) > 1e-5) o.chat.setWidth(pose.width);
  } else if (ctl.menu && id === ctl.menu.id && Math.abs(ctl.menu.width() - pose.width) > 1e-5)
    ctl.menu.setWidth(pose.width);
  else if (
    o.ex &&
    Math.abs(panelWidthOf(ctl, id) - pose.width) > 1e-5 &&
    typeof o.panel.setSize === 'function'
  )
    o.panel.setSize(pose.width); // any page
  try {
    o.panel.setPlace({
      pos: pose.pos,
      rot: pose.rot,
      space: (o.place && o.place.space) || 'local-floor',
    });
  } catch {
    /* gone */
  }
}

export function panelGrabTick(ctl) {
  for (const hand of Object.keys(ctl.panelGrabs)) {
    const g = ctl.panelGrabs[hand],
      ray = panelRayOf(ctl, hand);
    if (g && ray) applyPanelPose(ctl, g.id, pgrab.follow(g.st, ray, panelLocks(ctl, hand)));
  }
  lockHintTick(ctl);
}

function uiKindOf(ctl, id) {
  const ex = ctl.extraPanels.get(id);
  return ex && ex.kind ? ex.kind : null;
}

function uiWidthOf(ctl, id) {
  if (ctl.menu && id === ctl.menu.id) return ctl.menu.width();
  const ex = ctl.extraPanels.get(id);
  return ex && ex.obj && ex.obj.panel ? ex.obj.panel.w * (ex.obj.panel.scale || 1) : null;
}

export function noteUiPlace(ctl, id, place, width) {
  const kind = uiKindOf(ctl, id);
  if (!kind || !place) return;
  ctl.movedThisSession.add(kind);
  if (!ctl.rooms || typeof ctl.rooms.savePlace !== 'function') return;
  const w = Number.isFinite(width) ? width : uiWidthOf(ctl, id);
  try {
    ctl.rooms.savePlace(kind, place, Number.isFinite(w) ? w : undefined);
  } catch {
    /* best effort */
  }
}

export function restoreUiPlaces(ctl) {
  if (!ctl.rooms || typeof ctl.rooms.uiPlace !== 'function') return;
  let n = 0;
  for (const [id, ex] of ctl.extraPanels) {
    const kind = ex.kind,
      obj = ex.obj;
    if (
      !kind ||
      !obj ||
      obj.closed ||
      ctl.movedThisSession.has(kind) ||
      (ctl.roomMath && ctl.roomMath.UI_SKIP.has(kind))
    )
      continue;
    let pl = null;
    try {
      pl = ctl.rooms.uiPlace(kind);
    } catch {
      pl = null;
    }
    if (!pl || !Array.isArray(pl.pos)) continue;
    const place = {
      pos: pl.pos.slice(0, 3),
      rot: (pl.rot || [0, 0, 0, 1]).slice(0, 4),
      space: (obj.place && obj.place.space) || 'local-floor',
    };
    try {
      if (ctl.menu && id === ctl.menu.id) {
        if (Number.isFinite(pl.w)) ctl.menu.setWidth(pl.w);
        ctl.menu.setPlace(place);
      } else {
        if (Number.isFinite(pl.w) && obj.panel && typeof obj.panel.setSize === 'function') {
          obj.panel.setSize(pl.w);
          reraster(ctl, id, pl.w);
        }
        if (typeof obj.setPlace === 'function') obj.setPlace(place);
        else if (obj.panel) {
          obj.panel.setPlace(place);
          obj.place = place;
        }
      }
      n++;
    } catch {
      /* gone */
    }
  }
  if (n) ctl.dlog.add('room', 'room places restored ' + n);
}

export function onRoomAligned(ctl) {
  if (!ctl.rooms) return;
  applyLayoutToScene(ctl);
  redrawNow(ctl);
  restoreUiPlaces(ctl);
  roomPromptSync(ctl);
}

// the "not aligned" prompt (and the menu's Room row) follow the room's state however it got aligned (first prompt or Menu > Room > Align)
function roomPromptSync(ctl) {
  try {
    if (ctl.roomPromptPanel && !ctl.roomPromptPanel.closed) roomPromptDraw(ctl);
  } catch {
    /* ignore */
  } // redraw (an alignment that starts closes it by roomPromptStep)
  try {
    if (ctl.menu) ctl.menu.draw();
  } catch {
    /* ignore */
  }
}

// Reset places: the menu back at the head, chats / groups (and pulled objects) from their room places to local ones
export function resetRoomPlaces(ctl, which) {
  if (which === 'menu' || which === 'all') {
    if (ctl.menu && typeof ctl.menu.reset === 'function') {
      try {
        ctl.menu.reset();
      } catch {
        /* ignore */
      }
    }
    ctl.movedThisSession.delete('menu');
  }
  const chats = which === 'chats' || which === 'all',
    groups = which === 'groups' || which === 'all';
  if (!(chats || groups) || !ctl.rooms || !ctl.roomMath || ctl.ro) return;
  let T = null,
    room = null;
  try {
    T = ctl.rooms.T();
    room = ctl.rooms.room();
  } catch {
    return;
  }
  if (!T || !room || !ctl.layout) return;
  const inRoom = (pl) => !!(pl && pl.space && pl.space.room === room.id);
  const ops = [];
  if (chats)
    for (const p of Array.isArray(ctl.layout.panels) ? ctl.layout.panels : []) {
      if (!p || !inRoom(p.place)) continue;
      const local = ctl.roomMath.toLocal(p.place, T, ctl.view);
      if (local) ops.push({ op: 'panel-move', id: p.id, place: local });
    }
  if (groups) {
    for (const [gid, pl] of Object.entries(ctl.layout.groups || {})) {
      if (!inRoom(pl)) continue;
      const local = ctl.roomMath.toLocal(pl, T, ctl.view);
      if (local) {
        if (Number.isFinite(pl.scale)) local.scale = pl.scale;
        ops.push({ op: 'place-group', gid, place: local });
      }
    }
    for (const [ref, pl] of Object.entries(ctl.layout.pulled || {})) {
      if (!inRoom(pl)) continue;
      const local = ctl.roomMath.toLocal(pl, T, ctl.view);
      if (local) {
        if (Number.isFinite(pl.scale)) local.scale = pl.scale;
        ops.push({ op: 'pull', ref, place: local });
      }
    }
  }
  if (ops.length) {
    layoutOps(ctl, ops, true);
    ctl.dlog.add('room', 'room places reset (' + which + '): ' + ops.length + ' back to local');
  }
}

export function endPanelGrab(ctl, hand, commit = true) {
  const g = ctl.panelGrabs[hand];
  delete ctl.panelGrabs[hand];
  if (!g) return;
  const o = panelObjOf(ctl, g.id);
  if (o && o.chat) o.chat.rasterHold = false;
  if (!commit) {
    applyPanelPose(ctl, g.id, { ...g.place0, width: g.w0 });
    if (o && o.chat) o.chat.draw();
    return;
  }
  const pose = panelPose(ctl, g.id);
  if (!o || !pose) return;
  const place = {
    ...logicPlace(pose.pos, pose.rot),
    space: (o.place && o.place.space) || 'local-floor',
  };
  const resized = Math.abs(pose.width - g.w0) > 1e-4;
  if (o.chat) {
    o.chat.place = place;
    layoutOp(ctl, { op: 'panel-move', id: g.id, place });
    if (resized)
      layoutOp(ctl, {
        op: 'panel-size',
        id: g.id,
        size: [Math.round(pose.width * 1e4) / 1e4, Math.round(pose.width * 1.25 * 1e4) / 1e4],
      });
    o.chat.draw();
  } else if (ctl.menu && g.id === ctl.menu.id) {
    ctl.menu.setPlace(place);
    if (resized) {
      try {
        if (ctl.prefs && typeof ctl.prefs.set === 'function') ctl.prefs.set({ menuW: pose.width });
      } catch {
        /* no storage */
      }
    }
    noteUiPlace(ctl, g.id, place, pose.width);
  } else if (o.ex && typeof o.ex.setPlace === 'function') {
    o.ex.setPlace(place);
    noteUiPlace(ctl, g.id, place, pose.width);
    if (resized) settleSize(ctl, g.id, pose.width);
  }
  ctl.dlog.add(
    'near',
    'drop panel ' +
      g.id +
      ' at ' +
      pose.pos.map((x) => x.toFixed(2)).join(',') +
      (resized ? ' width ' + pose.width.toFixed(2) : ''),
  );
}

// the stick on a held panel: distance only; with the trigger held, the width only
export function panelStick(ctl, hand, y, dt, trig, axesI) {
  const g = ctl.panelGrabs[hand];
  if (!g) return false;
  const opts =
    ctl.menu && g.id === ctl.menu.id
      ? { minW: MENU_W.min, maxW: MENU_W.max }
      : panelsize.limits(sizeKindOf(ctl, g.id)) || {
          minW: xrscale.PANEL.minW,
          maxW: xrscale.PANEL.maxW,
        };
  const r = pgrab.stick(g.st, { y, dt, trig, ...opts });
  g.st = r.st;
  const now = Date.now();
  if (r.moved && now - g.stickAt > 500) {
    g.stickAt = now;
    ctl.dlog.add(
      'near',
      'panel stick dist ' + r.dist.toFixed(2) + ' scale ' + r.scale.toFixed(2) + ' axes ' + axesI,
    );
  }
  return true;
}
