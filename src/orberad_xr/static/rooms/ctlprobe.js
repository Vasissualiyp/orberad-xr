import {
  API_KEYS,
  RESTARTS,
  STRATEGIES,
  localToWorld,
  poseFromXR,
  quatForward,
  r2,
  rotYVec,
} from './ctl.js';
import { currentBounds, probeStrategy } from './ctlanchors.js';
import { drawMenu } from './ctlpoints.js';
import { getView, log, nowMs, setBase, toast } from './ctlsave.js';
import { updateLayer } from './ctlviews.js';
import * as roomHand from './hand.js';
import { apiPresence, roomsBlock, stageInfo, tryCalls } from './probe.js';
import { compose, fromPose } from './room.js';

// ---- probe block -------------------------------------------------------------------------------------------------
function requestedFeatures(rc) {
  try {
    if (rc.xrSession && Array.isArray(rc.xrSession.requestedFeatures))
      return rc.xrSession.requestedFeatures.map(String).slice(0, 16);
    if (rc.xrSession && rc.xrSession.__requestedFeatures)
      return Array.from(rc.xrSession.__requestedFeatures).map(String).slice(0, 16);
  } catch {
    /* ignore */
  }
  const out = ['local-floor', 'bounded-floor', 'hand-tracking'];
  if (rc.mode === 'ar') out.push('anchors');
  return out;
}

function grantedFeatures(rc) {
  try {
    return rc.xrSession && rc.xrSession.enabledFeatures
      ? Array.from(rc.xrSession.enabledFeatures).map(String).slice(0, 16)
      : [];
  } catch {
    return [];
  }
}

function apiBlock(rc) {
  let a = {};
  try {
    const got = apiPresence(rc.xrSession, rc.lastXrFrame);
    if (got && typeof got === 'object') a = { ...got };
  } catch {
    a = {};
  }
  const out = {};
  for (const k of API_KEYS) out[k] = typeof a[k] === 'boolean' ? a[k] : false;
  return out;
}

function stageBlock(rc) {
  if (!rc.stageSpace || !rc.stagePose) return null;
  let si = null;
  try {
    si = stageInfo(rc.stageSpace, rc.stagePose);
  } catch {
    si = null;
  }
  if (si && typeof si === 'object') {
    const out = {};
    if (Number.isFinite(Number(si.n))) out.n = Math.max(0, Math.min(256, Math.round(Number(si.n))));
    if (Number.isFinite(Number(si.area))) out.area = Number(si.area);
    if (Number.isFinite(Number(si.perim))) out.perim = Number(si.perim);
    out.pose =
      si.pose && typeof si.pose === 'object'
        ? si.pose
        : { pos: rc.stagePose.pos.slice(), rot: rc.stagePose.rot.slice() };
    return out;
  }
  const b = currentBounds(rc);
  if (!b) return null;
  return {
    n: b.n,
    area: b.area,
    perim: b.perim,
    pose: { pos: rc.stagePose.pos.slice(), rot: rc.stagePose.rot.slice() },
  };
}

function roomProbeBlock(rc) {
  if (!rc.roomT) return null;
  const resCm =
    rc.lastResidualCm != null
      ? rc.lastResidualCm
      : rc.room.aligned && rc.room.aligned.residual_cm != null
        ? Number(rc.room.aligned.residual_cm)
        : null;
  const floorDy =
    rc.lastFloorDyCm != null
      ? rc.lastFloorDyCm
      : rc.room.aligned && rc.room.aligned.floor_dy_cm != null
        ? Number(rc.room.aligned.floor_dy_cm)
        : null;
  return {
    strategy: probeStrategy(rc),
    residual_cm:
      resCm != null && Number.isFinite(Number(resCm))
        ? Math.max(0, Math.min(1000, r2(resCm)))
        : null,
    floor_dy_cm:
      floorDy != null && Number.isFinite(Number(floorDy))
        ? Math.max(-1000, Math.min(1000, r2(floorDy)))
        : null,
    stage_dcm:
      rc.stageDcm != null && Number.isFinite(Number(rc.stageDcm))
        ? Math.max(0, r2(rc.stageDcm))
        : null,
    anchor_dcm:
      rc.anchorDcm != null && Number.isFinite(Number(rc.anchorDcm))
        ? Math.max(0, r2(rc.anchorDcm))
        : null,
  };
}

function driftProbeBlock(rc) {
  const via = probeStrategy(rc);
  return rc.driftRows.slice(0, 48).map((r) => ({
    n: Number.isFinite(Number(r.n)) ? Math.max(1, Math.min(99, Math.round(Number(r.n)))) : 1,
    kind: typeof r.kind === 'string' ? r.kind : 'cube',
    cm: Math.max(0, Math.min(10000, Number(r.cm) || 0)),
    deg: Math.max(0, Math.min(180, Number(r.deg) || 0)),
    via: STRATEGIES.includes(r.via) ? r.via : via,
  }));
}

export function runTryCalls(rc) {
  if (!rc.xrSession || !rc.lastXrFrame || !rc.h.refSpace) {
    rc.triedStarted = true;
    return;
  }
  try {
    const p = tryCalls(rc.xrSession, rc.lastXrFrame, rc.h.refSpace, {
      now: () => nowMs(rc),
      timeoutMs: 1500,
    });
    Promise.resolve(p)
      .then((list) => {
        if (Array.isArray(list)) rc.tried = list.slice(0, 24);
      })
      .catch(() => {});
  } catch {
    /* ignore */
  }
}

export function probeRooms(rc) {
  const parts = {
    requested: requestedFeatures(rc),
    granted: grantedFeatures(rc),
    api: apiBlock(rc),
    tried: Array.isArray(rc.tried) ? rc.tried.slice(0, 24) : [],
    stage: stageBlock(rc),
    resets: Math.max(0, Math.min(1000, Math.round(rc.resets))),
    emulated: !!rc.emulatedSeen,
    tip: { grip: !!rc.tipFlags.grip, fingertip: !!rc.tipFlags.fingertip },
    room: roomProbeBlock(rc),
    drift: driftProbeBlock(rc),
    restart: RESTARTS.includes(rc.restartChoice) ? rc.restartChoice : null,
  };
  try {
    const out = roomsBlock(parts);
    if (out && typeof out === 'object') return out;
  } catch (err) {
    log(rc, 'room', 'probe block failed: ' + ((err && err.message) || err));
  }
  return parts;
}

// ---- reference space reset --------------------------------------------------------------------------------------
export function onRefReset(rc, evt) {
  rc.resets++;
  log(rc, 'room', 'reference space reset ' + rc.resets);
  if (rc.sessionAnchor || (rc.activeStrategy === 'anchor' && rc.restoredAnchors.length)) {
    // anchors re-resolve; keep the room and let the frame loop recompute T
    return;
  }
  if (!rc.roomT) return;
  try {
    if (evt && evt.transform) {
      const p = poseFromXR({ transform: evt.transform });
      if (p) {
        const moveT = fromPose(p.pos, p.rot);
        if (rc.baseT || !rc.roomT) setBase(rc, compose(moveT, rc.baseT || rc.roomT));
        else rc.roomT = compose(moveT, rc.roomT); // aligned by hand only: no base frame to carry the offset
      }
    }
  } catch {
    /* keep old T */
  }
  rc.needsCheck = true;
  updateLayer(rc, true);
  drawMenu(rc);
  toast(rc, 'Reference space reset — check the room');
}

// ---- per-frame -------------------------------------------------------------------------------------------------
export function refHeadNow(rc) {
  try {
    if (rc.lastXrFrame && rc.h.refSpace && typeof rc.lastXrFrame.getViewerPose === 'function') {
      const vp = rc.lastXrFrame.getViewerPose(rc.h.refSpace);
      const tr = vp && vp.transform;
      if (tr && tr.position && tr.orientation) {
        return {
          pos: [Number(tr.position.x) || 0, Number(tr.position.y) || 0, Number(tr.position.z) || 0],
          yaw: roomHand.yawOfQuat([
            Number(tr.orientation.x) || 0,
            Number(tr.orientation.y) || 0,
            Number(tr.orientation.z) || 0,
            Number(tr.orientation.w == null ? 1 : tr.orientation.w),
          ]),
          dir: quatForward(tr.orientation),
        };
      }
    }
  } catch {
    /* fall back to the local head */
  }
  const lh = typeof rc.h.head === 'function' ? rc.h.head() : null;
  const view = getView(rc);
  if (lh && Array.isArray(lh.pos)) {
    return {
      pos: localToWorld(lh.pos, view),
      yaw: (Number(lh.yaw) || 0) + (Number(view.yaw) || 0),
      ...(Array.isArray(lh.dir) && lh.dir.length === 3
        ? { dir: rotYVec(lh.dir, view.yaw || 0) }
        : {}),
    };
  }
  return { pos: [0, 1.6, 0], yaw: Number(view.yaw) || 0 };
}
