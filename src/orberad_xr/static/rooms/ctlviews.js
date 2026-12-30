import { ROOMTIP } from '../kernel/dims.js';
import { isExtKind, isKnownKind } from '../kinds/kinds.js';
import { poseFromAny, r4, rayFromPose } from './ctl.js';
import { drawMenu } from './ctlpoints.js';
import { refHeadNow } from './ctlprobe.js';
import { log, nowMs, pushAlignLine, saveTipCal, statusNow, toast } from './ctlsave.js';
import { PIVOT, TIPCAL } from './layout.js';
import { IDENTITY, apply, applyRot } from './room.js';
import {
  FAR,
  dotRadius,
  farPoint,
  pivotSolve,
  resolveTip,
  tipLine as roomMathTipLine,
} from './tip.js';

// ---- layer sync ------------------------------------------------------------------------------------------------
export function markerList(rc) {
  const out = [];
  if (rc.modeSt.mode !== 'none') return out; // a room mode shows only its own objects
  for (const [i, m] of rc.wizMarkers)
    out.push({ i, pos: m.pos.slice(0, 3), kind: 'captured', label: m.label || '' });
  for (const [i, g] of rc.wizGhosts)
    out.push({ i, pos: g.pos.slice(0, 3), kind: 'ghost', label: g.label || '' });
  for (const [i, g] of rc.predGhosts)
    out.push({ i, pos: g.pos.slice(0, 3), kind: 'ghost', label: g.label || '' });
  for (const [i, g] of rc.approxGhosts)
    out.push({ i, pos: g.pos.slice(0, 3), kind: 'ghost', label: g.label || '' });
  if (rc.gotoPos && nowMs(rc) < rc.gotoUntil)
    out.push({ i: -100, pos: rc.gotoPos.slice(0, 3), kind: 'check', label: rc.gotoLabel }); // Go to
  return out;
}

export function syncMarkers(rc, force = false) {
  if (!rc.layer) return;
  const list = markerList(rc);
  const sig = JSON.stringify(list);
  if (!force && sig === rc.lastMarkersSig) return;
  rc.lastMarkersSig = sig;
  try {
    rc.layer.setMarkers(list);
  } catch {
    /* ignore */
  }
}

export function setLayerGhost(rc, obj) {
  if (!rc.layer) return;
  const sig = obj ? JSON.stringify(obj) : '';
  if (sig === rc.lastGhostSig) return;
  rc.lastGhostSig = sig;
  try {
    rc.layer.setGhost(obj || null);
  } catch {
    /* ignore */
  }
}

function anchorVisuals(rc) {
  const out = [];
  if (rc.roomT && rc.sessionAnchor)
    out.push({
      id: 'session',
      pos: rc.roomT.t.slice(0, 3).map(r4),
      rot: rc.roomT.q.slice(0, 4),
      kind: 'session',
    });
  for (const it of rc.restoredAnchors) {
    if (!it || !it.pose || !it.place) continue;
    out.push({
      id: it.place.id,
      pos: it.pose.pos.map(r4),
      rot: it.pose.rot.slice(0, 4),
      kind: 'persistent',
    });
  }
  if (rc.roomT && rc.room) {
    for (const a of rc.room.anchors || []) {
      if (!a || rc.restoredAnchors.some((it) => it.place && it.place.id === a.id)) continue;
      try {
        out.push({
          id: a.id,
          pos: apply(rc.roomT, a.pos || [0, 0, 0]).map(r4),
          rot: (applyRot(rc.roomT, a.rot || [0, 0, 0, 1]) || [0, 0, 0, 1]).map(
            (v) => Math.round(v * 1e5) / 1e5,
          ),
          kind: 'persistent',
        });
      } catch {
        /* skip */
      }
    }
  }
  return out.slice(0, 16);
}

export function syncAnchors(rc, force = false) {
  if (!rc.layer || typeof rc.layer.setAnchors !== 'function') return;
  const list = rc.modeSt.mode !== 'none' ? [] : anchorVisuals(rc);
  const sig = JSON.stringify(list);
  if (!force && sig === rc.lastAnchorsSig) return;
  rc.lastAnchorsSig = sig;
  try {
    rc.layer.setAnchors(list);
  } catch {
    /* ignore */
  }
}

// debug objects only in the debug layer; ext kinds go to the kinds host. An object of a kind that no plugin
// names is neither
export const debugObjs = (rc, list) =>
  (Array.isArray(list) ? list : []).filter((o) => o && isKnownKind(o.kind) && !isExtKind(o.kind));

const extObjs = (rc, list) =>
  (Array.isArray(list) ? list : []).filter((o) => o && isExtKind(o.kind));

export function hiddenRooms(rc) {
  try {
    const v = JSON.parse(globalThis.localStorage.getItem(rc.DEBUG_HIDE_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function setDebugHidden(rc, hide) {
  if (!rc.rid) return;
  const list = hiddenRooms(rc).filter((x) => x !== rc.rid);
  if (hide) list.push(rc.rid);
  try {
    globalThis.localStorage.setItem(rc.DEBUG_HIDE_KEY, JSON.stringify(list.slice(-40)));
  } catch {
    /* no storage */
  }
}

export const debugHiddenNow = (rc) =>
  !!rc.rid &&
  !rc.wizState.active &&
  !(rc.handCtl && rc.handCtl.active()) &&
  hiddenRooms(rc).includes(rc.rid);

export function toggleDebug(rc, show) {
  const want = show === undefined ? debugHiddenNow(rc) : !!show; // true = shown
  setDebugHidden(rc, !want);
  log(rc, 'room', 'debug objects ' + (want ? 'shown' : 'hidden'));
  updateLayer(rc, true);
  drawMenu(rc);
  return want;
}

// Unaligned: the layer stays hidden unless the room already holds debug objects (then they show grey in the session frame).
// In hand mode it is always shown (identity if unaligned) so the room gizmo is grabbable.
function layerT(rc) {
  if (rc.handCtl && rc.handCtl.active()) return rc.roomT || IDENTITY;
  if (rc.roomT) return rc.roomT;
  return !debugHiddenNow(rc) && debugObjs(rc, rc.room && rc.room.objects).length ? IDENTITY : null;
}

export function updateLayer(rc, force = false) {
  const st = statusNow(rc);
  const tsig = JSON.stringify([layerT(rc), st.code, st.colour, st.text]);
  if (force || tsig !== rc.lastTransformSig) {
    rc.lastTransformSig = tsig;
    try {
      rc.layer.setTransform(layerT(rc), st);
    } catch {
      /* ignore */
    }
  }
  const rsig = rc.roomT
    ? JSON.stringify([
        rc.roomT.q.map((v) => +Number(v).toFixed(5)),
        rc.roomT.t.map((v) => +Number(v).toFixed(4)),
      ])
    : 'null';
  if (rsig !== rc.lastRedrawSig) {
    rc.lastRedrawSig = rsig;
    try {
      if (typeof rc.h.redraw === 'function') rc.h.redraw();
    } catch {
      /* ignore */
    }
  }
  const all = rc.room && Array.isArray(rc.room.objects) ? rc.room.objects : [];
  const view = rc.handCtl ? rc.handCtl.viewObjects(all) : all;
  const objs = debugHiddenNow(rc) || rc.modeSt.mode !== 'none' ? [] : debugObjs(rc, view); // no debug objects inside a room mode
  const osig = JSON.stringify([objs, rc.hoverObjectId, rc.selectedObjectId]);
  if (force || osig !== rc.lastObjectsSig) {
    rc.lastObjectsSig = osig;
    try {
      rc.layer.setObjects(objs, { hoverId: rc.hoverObjectId, selectedId: rc.selectedObjectId });
    } catch {
      /* ignore */
    }
  }
  if (rc.kindsHost) {
    try {
      rc.kindsHost.sync(view, {
        T: rc.roomT || IDENTITY,
        aligned: !!rc.roomT && !(rc.handCtl && rc.handCtl.active()),
        status: st,
        hand: !!(rc.handCtl && rc.handCtl.active()),
        ro: rc.ro,
        mode: rc.modeSt.mode,
        total: all.length, // every room object (the kinds only see their own), for a kind's 48-object check
      });
    } catch {
      /* ignore */
    }
  }
  syncMarkers(rc, force);
  syncAnchors(rc, force);
}

export function refreshRoomViews(rc, force = false) {
  if (rc.deleted) {
    updateLayer(rc, true);
    drawMenu(rc);
    return;
  }
  updateLayer(rc, force);
  drawMenu(rc);
}

export function drawMenuSoon(rc) {
  const n = nowMs(rc);
  if (n - rc.menuSoonAt > 200) {
    rc.menuSoonAt = n;
    drawMenu(rc);
  }
}

// ---- controller poses / tips ------------------------------------------------------------------------------------
// the point that counts is the target-ray ORIGIN (the controller's tip), a hand's fingertip, or (Tuning: Room
// tip = grip) the grip centre; roomMath.resolveTip. The old order (grip first) is the fallback for poses it cannot read.
function controllerTipOf(rc, c) {
  if (!c) return null;
  // a controller with an emulated hand uses its target-ray origin (+ room.tipFwd); a pure hand uses the fingertip.
  // The live tuning table ROOMTIP is passed explicitly; its fwd default is ROOM_TIP_FWD (wired in kernel/dims.js).
  // the target-ray rotation (same controller pose) lets a calibrated tip offset turn with the controller.
  let cc = c;
  if (c.rayPose && !Array.isArray(c.rayPose.rot) && c.gripPose && Array.isArray(c.gripPose.rot)) {
    cc = { ...c, rayPose: { ...c.rayPose, rot: c.gripPose.rot.slice(0, 4).map(Number) } };
  }
  try {
    const t = resolveTip({ ...cc, pure: c.pure === true }, ROOMTIP);
    if (t) return t;
  } catch {
    /* fall through */
  }
  for (const [key, src] of [
    ['gripPose', 'grip'],
    ['fingertip', 'hand'],
    ['rayPose', 'ray'],
  ]) {
    if (key === 'fingertip' && c.pure !== true) continue;
    const val = c[key];
    if (!val) continue;
    const p = poseFromAny(val);
    if (p) return { pos: p.pos, rot: p.rot, source: src };
    if (key === 'rayPose' && Array.isArray(val.origin))
      return { pos: val.origin.slice(0, 3).map(Number), rot: [0, 0, 0, 1], source: 'ray' };
  }
  return null;
}

// every placement logs the resolved tip and the ray origin / grip distance; the last line goes in the probe
export function logTipForHand(rc, hand) {
  const hName = hand || 'mouse';
  const list = controllersList(rc);
  const c = list.find((x) => x && (x.hand || 'mouse') === hName) || null;
  const tip =
    rc.tips[hName] && rc.tips[hName].pos
      ? rc.tips[hName]
      : c
        ? controllerTipOf(rc, c)
        : activeTip(rc);
  if (!c && !tip) return;
  let line = '';
  try {
    line = roomMathTipLine(hName, c || {}, tip || { source: '-' });
  } catch {
    line = '';
  }
  if (!line) return;
  rc.lastTipLine = line;
  log(rc, 'room', line);
}

function controllerRayOf(rc, c) {
  if (!c) return null;
  const rotOf = (p) =>
    p && Array.isArray(p.rot) && p.rot.length >= 4 && p.rot.slice(0, 4).every(Number.isFinite)
      ? p.rot.slice(0, 4).map(Number)
      : null;
  const rp = c.rayPose;
  if (rp) {
    if (Array.isArray(rp.origin) && Array.isArray(rp.dir)) {
      const l = Math.hypot(rp.dir[0], rp.dir[1], rp.dir[2]) || 1;
      const rot = rotOf(rp) || rotOf(c.gripPose);
      return {
        origin: rp.origin.slice(0, 3),
        dir: [rp.dir[0] / l, rp.dir[1] / l, rp.dir[2] / l],
        ...(rot ? { rot } : {}),
      };
    }
    const p = poseFromAny(rp);
    if (p) return { ...rayFromPose(p), rot: p.rot.slice(0, 4) };
  }
  const g = controllerTipOf(rc, c);
  return g
    ? { ...rayFromPose(g), ...(Array.isArray(g.rot) ? { rot: g.rot.slice(0, 4).map(Number) } : {}) }
    : null;
}

export function controllersList(rc) {
  try {
    const l = typeof rc.h.controllers === 'function' ? rc.h.controllers() : [];
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
}

export function scanControllers(rc) {
  const list = controllersList(rc);
  for (const c of list) {
    if (!c) continue;
    if (c.gripPose) {
      if (c.gripPose.from === 'grip' || !c.gripPose.from) rc.tipFlags.grip = true;
      else if (c.gripPose.from === 'hand') rc.tipFlags.fingertip = true;
    }
    if (c.fingertip) rc.tipFlags.fingertip = true;
    const hand = c.hand || 'mouse';
    const tip = controllerTipOf(rc, c);
    if (tip) rc.tips[hand] = tip;
    const ray = controllerRayOf(rc, c);
    if (ray) rc.lastRayRef[hand] = ray;
  }
  if (!rc.tips.mouse && rc.lastRayRef.mouse)
    rc.tips.mouse = {
      pos: rc.lastRayRef.mouse.origin.slice(0, 3),
      rot: [0, 0, 0, 1],
      source: 'ray',
    };
  if (!rc.activeTipHand || !rc.tips[rc.activeTipHand]) {
    const k = Object.keys(rc.tips).find((x) => rc.tips[x] && rc.tips[x].pos);
    if (k) rc.activeTipHand = k;
  }
}

export function activeTip(rc) {
  if (rc.activeTipHand && rc.tips[rc.activeTipHand] && rc.tips[rc.activeTipHand].pos)
    return rc.tips[rc.activeTipHand];
  for (const k of Object.keys(rc.tips)) if (rc.tips[k] && rc.tips[k].pos) return rc.tips[k];
  return null;
}

export function syncTipLayer(rc) {
  if (!rc.layer || typeof rc.layer.setTip !== 'function') return;
  const show = !!(rc.wizState.active || (rc.placingKind && rc.tipMode));
  const keys = new Set([
    ...Object.keys(rc.tips),
    ...Object.keys(rc.lastTipSig),
    'left',
    'right',
    'mouse',
  ]);
  const head = refHeadNow(rc);
  for (const hand of keys) {
    let pos = show && rc.tips[hand] && rc.tips[hand].pos ? rc.tips[hand].pos.slice(0, 3) : null;
    // the far point replaces the active hand's dot; it gets a cross and a plumb line to the floor
    const far = !!(
      show &&
      rc.wizState.active &&
      rc.wizState.far.on &&
      hand === rc.activeTipHand &&
      rc.lastRayRef[hand]
    );
    if (far) pos = farPoint(rc.lastRayRef[hand], rc.wizState.far.dist);
    // the dot keeps the angular size of a 2 cm dot at arm's length, however far it is
    const r =
      pos && head && Array.isArray(head.pos)
        ? dotRadius(Math.hypot(pos[0] - head.pos[0], pos[1] - head.pos[1], pos[2] - head.pos[2]))
        : FAR.dotR;
    const sig = pos ? JSON.stringify(pos) + r.toFixed(3) + far : '';
    if (rc.lastTipSig[hand] === sig) continue;
    rc.lastTipSig[hand] = sig;
    try {
      rc.layer.setTip(hand, pos, { r, plumb: far });
    } catch {
      /* ignore */
    }
  }
}

export function rayForHand(rc, hand) {
  const list = controllersList(rc);
  for (const c of list)
    if (c && (c.hand || 'mouse') === hand) {
      const r = controllerRayOf(rc, c);
      if (r) return r;
    }
  return rc.lastRayRef[hand] || (hand !== 'mouse' ? rc.lastRayRef.mouse : null) || null;
}

function tipCalPose(rc, hand) {
  const list = controllersList(rc);
  const c = list.find((x) => x && (x.hand || 'mouse') === hand) || null;
  if (!c) return null;
  const r = controllerRayOf(rc, c);
  if (
    !r ||
    !Array.isArray(r.origin) ||
    !Array.isArray(r.rot) ||
    r.rot.length < 4 ||
    !r.rot.every(Number.isFinite)
  )
    return null;
  return { pos: r.origin.slice(0, 3).map(Number), rot: r.rot.slice(0, 4).map(Number) };
}

export function advanceTipCal(rc, now) {
  if (!rc.tipCal.active) return;
  const hand = rc.tipCal.active;
  const pose = tipCalPose(rc, hand);
  if (pose && rc.tipCal.samples.length < 600) rc.tipCal.samples.push(pose);
  if (now - rc.tipCal.startedAt < PIVOT.seconds * 1000) return;
  const res = pivotSolve(rc.tipCal.samples);
  rc.tipCal.active = null;
  rc.tipCal.samples = [];
  if (res && res.ok) {
    if (TIPCAL) TIPCAL[hand] = { off: res.off.slice(0, 3) };
    saveTipCal(rc);
    const distCm = Math.hypot(res.off[0], res.off[1], res.off[2]) * 100;
    toast(
      rc,
      'Tip calibrated: ' +
        distCm.toFixed(1) +
        ' cm from the ray origin, rms ' +
        res.rmsCm.toFixed(1) +
        ' cm',
    );
    const line =
      'tip calibrated ' +
      (hand === 'left' ? 'L' : 'R') +
      ': off ' +
      res.off.map((v) => Number(v).toFixed(4)).join(', ') +
      ', rms ' +
      Number(res.rmsCm).toFixed(2);
    log(rc, 'room', line);
    pushAlignLine(rc, line);
  } else {
    const why =
      res && res.why === 'few'
        ? 'not enough tracked samples'
        : res && res.why === 'spread'
          ? 'turn the controller over a wider angle'
          : 'the tip moved (rms ' + (res ? Number(res.rmsCm).toFixed(1) : '-') + ' cm)';
    toast(rc, 'Tip not calibrated: ' + why);
    log(rc, 'room', 'tip calibration failed ' + hand + ': ' + ((res && res.why) || 'failed'));
  }
  drawMenu(rc);
}
