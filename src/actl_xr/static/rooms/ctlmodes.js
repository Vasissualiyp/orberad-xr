import { get as pointItem } from '../kernel/points.js';
import { KINDS, isExtKind, kindEntry } from '../kinds/kinds.js';
import { modeStep } from '../kinds/modes.js';
import { clone } from './ctl.js';
import {
  advanceRestore,
  applyRestoredAnchorsT,
  applySessionAnchor,
  initPlan,
  requestStageSpace,
  updateRestoredAnchors,
  updateStagePose,
} from './ctlanchors.js';
import { updateGhosts } from './ctlobjects.js';
import { drawMenu } from './ctlpoints.js';
import { refHeadNow, runTryCalls } from './ctlprobe.js';
import { applyOp, log, nowMs, toast } from './ctlsave.js';
import {
  activeTip,
  advanceTipCal,
  controllersList,
  scanControllers,
  setLayerGhost,
  syncMarkers,
  syncTipLayer,
  updateLayer,
} from './ctlviews.js';
import { cancelTools, wizSend } from './ctlwiz.js';
import { ROOM } from './room.js';
import { farPoint } from './tip.js';

export function frame(rc, time, xrFrame) {
  if (rc.disposed || rc.deleted || !rc.room) return;
  rc.frameCount++;
  if (xrFrame) rc.lastXrFrame = xrFrame;
  const now = nowMs(rc);
  let tracked = true;
  if (xrFrame && rc.h.refSpace) {
    try {
      const vp =
        typeof xrFrame.getViewerPose === 'function' ? xrFrame.getViewerPose(rc.h.refSpace) : null;
      if (!vp) {
        if (!rc.lostAt) rc.lostAt = now;
      } else if (vp.emulatedPosition) {
        rc.emulatedSeen = true;
        if (!rc.lostAt) rc.lostAt = now;
      } else rc.lostAt = 0;
    } catch {
      if (!rc.lostAt) rc.lostAt = now;
    }
    tracked = !(rc.lostAt && now - rc.lostAt >= 1000);
  }
  if (rc.caps.stage) {
    requestStageSpace(rc);
    updateStagePose(rc);
  }
  updateRestoredAnchors(rc);
  if (rc.sessionAnchor) applySessionAnchor(rc);
  else if (rc.activeStrategy === 'anchor' && rc.restoredAnchors.length) applyRestoredAnchorsT(rc);
  scanControllers(rc);
  if (rc.tipCal.active) {
    try {
      advanceTipCal(rc, now);
    } catch {
      /* ignore */
    }
  }
  if (!rc.planStarted) {
    rc.planStarted = true;
    initPlan(rc);
  }
  if (rc.planState) advanceRestore(rc, now);
  if (rc.handCtl && rc.handCtl.active()) rc.handCtl.frame(now);
  try {
    syncAlignIso(rc);
  } catch {
    /* ignore */
  }
  if (rc.kindsHost) {
    try {
      rc.kindsHost.frame(now, refHeadNow(rc));
    } catch {
      /* ignore */
    }
  }
  updateGhosts(rc);
  if (rc.gotoPos && now >= rc.gotoUntil) {
    rc.gotoPos = null;
    rc.lastMarkersSig = '';
    syncMarkers(rc, true);
  }
  if (
    (rc.wizState.active || rc.placingKind || rc.dragObj) &&
    now - rc.activityAt > ROOM.wizIdleMs
  ) {
    const what = rc.wizState.active ? 'Calibration' : rc.placingKind ? 'Placing' : 'Moving';
    cancelTools(rc);
    toast(rc, what + ' cancelled: nothing captured for 60 s');
  }
  if (rc.wizState.active) {
    const tip = activeTip(rc);
    if (!rc.tipWarned && now - rc.wizStartedAt > 2500) {
      if (!tip || !tip.pos) {
        rc.tipWarned = true;
        toast(
          rc,
          'No tracked controller tip: this headset reports no grip or hand pose, so points cannot be captured',
        );
        log(rc, 'room', 'no tracked tip');
      } else {
        rc.tipWarned = true;
        log(rc, 'room', 'tip from ' + tip.source + (tip.source === 'ray' ? ' origin' : ''));
      }
    }
    // from afar the point is far.dist along the ray; a point dragged by ray + grip follows its ray
    const pd = rc.wizState.pointDrag;
    if (pd) {
      const pr = rc.lastRayRef[pd.hand] || null,
        pp = pr ? farPoint(pr, pd.dist) : null;
      if (pp) {
        pd.pos = pp;
        const m = rc.wizMarkers.get(pd.i) || rc.approxGhosts.get(pd.i);
        if (m) {
          m.pos = pp.slice();
          rc.lastMarkersSig = '';
          syncMarkers(rc, true);
        }
      }
    }
    const fr = rc.wizState.far.on ? rc.lastRayRef[rc.activeTipHand] || null : null;
    const sp = fr
      ? farPoint(fr, rc.wizState.far.dist)
      : tip && tip.pos
        ? tip.pos.slice(0, 3)
        : null;
    if (
      sp &&
      (!rc.tipMovedAt ||
        Math.hypot(sp[0] - rc.tipMovedAt[0], sp[1] - rc.tipMovedAt[1], sp[2] - rc.tipMovedAt[2]) >
          0.05)
    ) {
      rc.tipMovedAt = sp.slice();
      rc.activityAt = now;
    }
    if (sp) {
      rc.wizState.lastSample = { pos: sp.slice(0, 3), now };
      wizSend(rc, { t: 'sample', pos: sp.slice(0, 3), now, tracked });
    } else if (!tracked) {
      wizSend(rc, { t: 'sample', pos: [0, 0, 0], now, tracked: false });
    }
  }
  syncTipLayer(rc);
  if (!rc.triedStarted && rc.frameCount >= 5 && rc.xrSession && rc.lastXrFrame && rc.h.refSpace) {
    rc.triedStarted = true;
    runTryCalls(rc);
  }
  updateLayer(rc, false);
}

// ---- the room modes. modes.modeStep decides; this applies the effects ---------------------------
export const modeItem = (rc, m) =>
  typeof m === 'string' && m !== 'none' ? pointItem('xr.modes', m) : null;

const modeKind = (rc, m) => Object.keys(KINDS).find((k) => KINDS[k] && KINDS[k].mode === m) || null;

function applyModeFx(rc, fx) {
  for (const f of Array.isArray(fx) ? fx : []) {
    if (!f) continue;
    if (f.fx === 'toast' && f.text) toast(rc, f.text);
    else if (f.fx === 'exited') {
      if (rc.placingKind) cancelPlace(rc);
      if (rc.kindsHost) rc.kindsHost.mode('none');
      // the Room panel stays through a keepMenu mode's toggle (room-toggle); any other way out closes it (the palette's Done, setMode('none'));
      // Back never closes the Room panel (leaving a mode with B keeps it as it was)
      if (
        (modeItem(rc, f.mode) || {}).keepMenu &&
        f.why !== 'room-toggle' &&
        f.why !== 'back' &&
        rc.menu &&
        !rc.menu.hidden
      ) {
        try {
          rc.menu.close();
        } catch {
          /* ignore */
        }
      }
      log(rc, 'room', 'mode off ' + f.mode + ' (' + (f.why || '') + ')');
    }
  }
  updateLayer(rc, true);
  drawMenu(rc);
}

export function leaveModeNow(rc, why) {
  if (rc.modeSt.mode === 'none') return false;
  const r = modeStep(rc.modeSt, { t: 'exit', now: nowMs(rc), why });
  rc.modeSt = r.st;
  applyModeFx(rc, r.fx);
  return true;
}

// a grab in progress is committed where it is (the layer's onMode('none') runs its release path), then the mode ends
export function toolStarts(rc) {
  if (rc.modeSt.mode === 'none') return;
  const r = modeStep(rc.modeSt, { t: 'tool', now: nowMs(rc) });
  rc.modeSt = r.st;
  applyModeFx(rc, r.fx);
}

export function setMode(rc, m, opts = {}) {
  const now = nowMs(rc);
  const cur = rc.modeSt.mode;
  if (opts.enterOnly && cur === m) return Promise.resolve(true);
  const r = modeStep(rc.modeSt, {
    t: 'enter',
    mode: m,
    now,
    ro: rc.ro,
    hand: !!(rc.handCtl && rc.handCtl.active()),
    wizard: !!rc.wizState.active,
  });
  rc.modeSt = r.st;
  applyModeFx(rc, r.fx);
  const entered = r.fx.find((f) => f && f.fx === 'entered');
  if (!entered || !rc.kindsHost) return Promise.resolve(!!entered);
  const kind = modeKind(rc, entered.mode);
  rc.kindsHost.mode(entered.mode); // the other kinds' groups go at once; the mode's own layer (maybe still loading) hears it again below
  rc.activityAt = nowMs(rc);
  log(rc, 'room', 'mode on ' + entered.mode);
  return rc.kindsHost
    .ensure(kind)
    .then((ok) => {
      if (rc.modeSt.mode !== entered.mode) return false;
      if (!ok) {
        leaveModeNow(rc, 'failed');
        toast(rc, 'The ' + entered.mode + ' mode could not open');
        return false;
      }
      rc.kindsHost.mode(entered.mode);
      updateLayer(rc, true);
      return true;
    })
    .catch(() => {
      leaveModeNow(rc, 'failed');
      return false;
    });
}

function syncAlignIso(rc) {
  const a = !!rc.wizState.active;
  if (a === rc.alignIso) return;
  rc.alignIso = a;
  if (rc.kindsHost) rc.kindsHost.mode(a ? 'align' : rc.modeSt.mode);
  updateLayer(rc, true);
  log(rc, 'room', 'isolation ' + (a ? 'align' : 'off'));
}

export const isoModeNow = (rc) => (rc.alignIso ? 'align' : rc.modeSt.mode);

// B/Y or a layer's own back: the layer says whether it is placing and whether it is at its root; the effects come back to it
export function modeBack(rc, o = {}) {
  const r = modeStep(rc.modeSt, {
    t: 'back',
    now: nowMs(rc),
    placing: !!o.placing,
    atRoot: o.atRoot !== false,
    pinned: o.pinned || null,
  });
  rc.modeSt = r.st;
  applyModeFx(rc, r.fx);
  return r.fx;
}

// ---- RoomApi (for kinds) and the hand controller ------------------------------------------------
export function beginPlace(rc, kind, opts = {}) {
  if (rc.ro || rc.deleted) return false;
  const e = kindEntry(kind);
  if (!e) return false;
  if (e.needsAligned && !rc.roomT) {
    toast(rc, 'Align the room first');
    return false;
  }
  const o = opts && typeof opts === 'object' ? opts : {};
  rc.placingKind = kind;
  rc.placingGhostPos = null;
  rc.placingExt = {
    ext: o.ext !== undefined ? clone(o.ext) : null,
    label: typeof o.label === 'string' ? o.label : '',
    ...(typeof o.clamp === 'function' ? { clamp: o.clamp } : {}),
    ...(typeof o.onDrop === 'function' ? { onDrop: o.onDrop } : {}),
  };
  rc.activityAt = nowMs(rc);
  drawMenu(rc);
  return true;
}

export function cancelPlace(rc) {
  if (rc.placingKind && isExtKind(rc.placingKind) && rc.kindsHost) {
    try {
      rc.kindsHost.ghost(rc.placingKind, null);
    } catch {
      /* ignore */
    }
  }
  rc.placingKind = null;
  rc.placingGhostPos = null;
  rc.placingExt = null;
  setLayerGhost(rc, null);
  drawMenu(rc);
}

// the optional why only names the write for the kinds' write guards and their logs
function withWhy(rc, why, fn) {
  const prev = rc.opWhy;
  rc.opWhy = typeof why === 'string' ? why : prev;
  try {
    return fn();
  } finally {
    rc.opWhy = prev;
  }
}

export function updateObject(rc, id, patch = {}, why) {
  const p = patch && typeof patch === 'object' ? patch : {};
  const op = { op: 'obj-set', id };
  if (Object.prototype.hasOwnProperty.call(p, 'label')) op.label = p.label;
  if (Object.prototype.hasOwnProperty.call(p, 'ext')) op.ext = p.ext;
  return withWhy(rc, why, () => applyOp(rc, op));
}

// a carried object is saved with its pose only (position, yaw), like a hand-mode move
export function moveObject(rc, id, pos, rot, why) {
  return withWhy(rc, why, () => applyOp(rc, { op: 'obj-move', id, pos, rot }));
}

export function refControllers(rc) {
  const out = [];
  for (const c of controllersList(rc)) {
    if (!c) continue;
    const gp = c.gripPose;
    // `from` (grip | hand | ray) goes along: an object grab locks its pose source (a press read outside the
    // XR frame is another source, a few cm away)
    out.push({
      hand: c.hand || 'mouse',
      gripPose:
        gp && Array.isArray(gp.pos) && gp.pos.length >= 3
          ? {
              pos: gp.pos.slice(0, 3).map(Number),
              rot: Array.isArray(gp.rot) ? gp.rot.slice(0, 4).map(Number) : [0, 0, 0, 1],
              ...(typeof gp.from === 'string' ? { from: gp.from } : {}),
            }
          : null,
    });
  }
  return out;
}

export function removeObject(rc, id) {
  return applyOp(rc, { op: 'obj-remove', id });
}

export function pulse(rc, hand, intensity, ms) {
  if (typeof rc.h.haptic === 'function') {
    try {
      rc.h.haptic(hand, intensity, ms);
      return;
    } catch {
      /* fall through */
    }
  }
  try {
    if (!rc.xrSession || !rc.xrSession.inputSources) return;
    for (const src of Array.from(rc.xrSession.inputSources)) {
      if (!src || src.handedness !== hand) continue;
      const act = src.gamepad && src.gamepad.hapticActuators;
      const a = Array.isArray(act) ? act[0] : act && act[0];
      if (a && typeof a.pulse === 'function') {
        const r = a.pulse(intensity, ms);
        if (r && typeof r.catch === 'function') r.catch(() => {});
        return;
      }
    }
  } catch {
    /* haptics never throw into the room controller */
  }
}
