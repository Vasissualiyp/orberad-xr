import { STRATEGIES, clone, dist3, isoNow, poseFromXR, r4, rigidOf, withTimeout } from './ctl.js';
import { drawMenu } from './ctlpoints.js';
import { applyOp, log, nowMs, setBase, toast } from './ctlsave.js';
import { syncAnchors, syncMarkers, updateLayer } from './ctlviews.js';
import { roomApi as roomNetApi } from './net.js';
import { apply, compose, fromPose, invert, toPose } from './room.js';
import {
  averageTransforms,
  boundsSummary,
  matchBounds,
  plan,
  stageFingerprint,
  stageTransform,
} from './solve.js';
import * as roomStore from './store.js';

// ---- capabilities / stage space / anchors -----------------------------------------------------------------------
export function computeCaps(rc) {
  let granted = [];
  try {
    if (rc.xrSession && rc.xrSession.enabledFeatures)
      granted = Array.from(rc.xrSession.enabledFeatures).map(String);
  } catch {
    granted = [];
  }
  return {
    anchors: granted.includes('anchors'),
    persist: !!(rc.xrSession && typeof rc.xrSession.restorePersistentAnchor === 'function'),
    stage: granted.includes('bounded-floor'),
  };
}

export function requestStageSpace(rc) {
  if (rc.stageReq !== 'idle') return;
  if (!rc.caps.stage || !rc.xrSession || typeof rc.xrSession.requestReferenceSpace !== 'function') {
    rc.stageReq = 'failed';
    return;
  }
  rc.stageReq = 'pending';
  Promise.resolve()
    .then(() => rc.xrSession.requestReferenceSpace('bounded-floor'))
    .then((space) => {
      rc.stageSpace = space;
      rc.stageReq = 'done';
      try {
        const bg = space && space.boundsGeometry;
        if (bg && typeof bg.length === 'number' && bg.length) {
          rc.stageBounds = Array.from(bg).map((p) => ({ x: Number(p.x), z: Number(p.z) }));
          if (!rc.boundsNow) rc.boundsNow = boundsSummary(rc.stageBounds);
        }
      } catch {
        /* no bounds */
      }
    })
    .catch(() => {
      rc.stageReq = 'failed';
      log(rc, 'room', 'bounded-floor refused');
    });
}

export function updateStagePose(rc) {
  if (!rc.stageSpace || !rc.lastXrFrame || !rc.h.refSpace) return;
  try {
    if (typeof rc.lastXrFrame.getPose !== 'function') return;
    const xp = rc.lastXrFrame.getPose(rc.stageSpace, rc.h.refSpace);
    const pose = poseFromXR(xp);
    if (pose) rc.stagePose = pose;
    if (!rc.boundsNow && rc.stageBounds) {
      try {
        rc.boundsNow = boundsSummary(rc.stageBounds);
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* not tracked yet */
  }
}

function resetAnchorRestore(rc) {
  rc.anchorRestore = { started: false, settled: false, settledAt: 0 };
}

export function updateRestoredAnchors(rc) {
  if (!rc.restoredAnchors.length || !rc.lastXrFrame || !rc.h.refSpace) return;
  for (const it of rc.restoredAnchors) {
    try {
      const space = it.anchor && (it.anchor.anchorSpace || it.anchor);
      if (!space || typeof rc.lastXrFrame.getPose !== 'function') continue;
      const xp = rc.lastXrFrame.getPose(space, rc.h.refSpace);
      const pose = poseFromXR(xp);
      if (pose) it.pose = pose;
    } catch {
      /* anchor not tracked */
    }
  }
}

function restoredAnchorTransforms(rc) {
  const list = [];
  for (const it of rc.restoredAnchors) {
    if (!it || !it.pose || !it.place) continue;
    try {
      const pRef = fromPose(it.pose.pos, it.pose.rot);
      const pRoom = fromPose(it.place.pos || [0, 0, 0], it.place.rot || [0, 0, 0, 1]);
      list.push(compose(pRef, invert(pRoom)));
    } catch {
      /* skip */
    }
  }
  return list;
}

export function applyRestoredAnchorsT(rc) {
  const list = restoredAnchorTransforms(rc);
  if (!list.length) return false;
  let Tn = null;
  try {
    Tn = averageTransforms(list);
  } catch {
    Tn = null;
  }
  if (!Tn) Tn = list[0];
  if (!Tn) return false;
  setBase(rc, Tn);
  return true;
}

export function applySessionAnchor(rc) {
  if (!rc.sessionAnchor || !rc.lastXrFrame || !rc.h.refSpace) return;
  try {
    const space =
      rc.sessionAnchor.anchor && (rc.sessionAnchor.anchor.anchorSpace || rc.sessionAnchor.anchor);
    if (!space || typeof rc.lastXrFrame.getPose !== 'function') return;
    const xp = rc.lastXrFrame.getPose(space, rc.h.refSpace);
    const pose = poseFromXR(xp);
    if (!pose) return;
    const poseT = fromPose(pose.pos, pose.rot);
    setBase(rc, poseT);
  } catch {
    /* keep previous */
  }
}

export function deleteForgetHandles(rc) {
  const handles = Array.isArray(rc.listing.room_forget)
    ? rc.listing.room_forget.filter((x) => typeof x === 'string' && x).slice(0, 64)
    : [];
  if (!handles.length) return;
  const del =
    rc.xrSession && typeof rc.xrSession.deletePersistentAnchor === 'function'
      ? rc.xrSession.deletePersistentAnchor.bind(rc.xrSession)
      : null;
  if (!del) return;
  Promise.all(
    handles.map((hnd) =>
      withTimeout(
        Promise.resolve()
          .then(() => del(hnd))
          .catch(() => null),
        1500,
      ),
    ),
  ).then(() => {
    try {
      const p = roomNetApi.forgetDone(handles);
      if (p && p.catch) p.catch(() => {});
    } catch {
      /* ignore */
    }
    log(rc, 'room', 'forgot ' + handles.length + ' anchors');
  });
}

export function createSessionAnchor(rc) {
  // the anchor is created from the base frame (never from roomT with the manual offset on top).
  if (rc.ro || !rc.baseT || !rc.xrSession || !rc.lastXrFrame || !rc.caps.anchors) return;
  if (typeof rc.lastXrFrame.createAnchor !== 'function') return;
  const Tcopy = clone(rc.baseT);
  const anchorPromise = Promise.resolve().then(() =>
    rc.lastXrFrame.createAnchor(rigidOf(toPose(Tcopy)), rc.h.refSpace),
  );
  anchorPromise
    .then((anchor) => {
      if (!anchor || rc.disposed) return;
      rc.sessionAnchor = { anchor, tAnchor: invert(Tcopy) };
      log(rc, 'room', 'session anchor created');
      syncAnchors(rc, true);
      if (typeof anchor.requestPersistentHandle === 'function') {
        Promise.resolve()
          .then(() => anchor.requestPersistentHandle())
          .then((handle) => {
            if (!handle) return;
            const place = {
              id: roomStore.newAnchorId(Math.random),
              handle: String(handle).slice(0, 64),
              pos: [0, 0, 0],
              rot: [0, 0, 0, 1],
              created: isoNow(),
            };
            applyOp(rc, { op: 'anchor-add', anchor: place });
          })
          .catch((err) =>
            log(rc, 'room', 'persistent handle failed: ' + ((err && err.message) || err)),
          );
      }
    })
    .catch((err) => log(rc, 'room', 'createAnchor failed: ' + ((err && err.message) || err)));
}

// ---- strategy plan --------------------------------------------------------------------------------------
export function probeStrategy(rc) {
  if (rc.activeStrategy === 'manual') return 'manual';
  const s = rc.activeStrategy || (rc.room.aligned && rc.room.aligned.strategy) || 'calib';
  return STRATEGIES.includes(s) ? s : 'calib';
}

export function currentBounds(rc) {
  if (rc.boundsNow) return rc.boundsNow;
  if (rc.stageBounds) {
    try {
      return boundsSummary(rc.stageBounds);
    } catch {
      return null;
    }
  }
  return null;
}

export function currentFingerprint(rc) {
  const fp = { floor_y: null, stage: null, bounds: null };
  const fpT = rc.baseT;
  if (fpT) {
    try {
      fp.floor_y = r4(apply(fpT, [0, 0, 0])[1]);
    } catch {
      fp.floor_y = null;
    }
  }
  if (rc.stagePose && fpT) {
    try {
      fp.stage = stageFingerprint(fpT, rc.stagePose);
    } catch {
      fp.stage = null;
    }
  }
  const b = currentBounds(rc);
  if (b) fp.bounds = b;
  return fp;
}

export function measureMetrics(rc, Tnew) {
  if (!Tnew) return;
  const old = rc.room.fingerprint;
  if (rc.stagePose && old && old.stage) {
    try {
      const Ts = stageTransform(rc.stagePose, old.stage);
      if (Ts) {
        rc.stageDcm = dist3(apply(Tnew, [0, 0, 0]), apply(Ts, [0, 0, 0])) * 100;
        log(rc, 'room', 'stage dcm ' + rc.stageDcm.toFixed(1));
      }
    } catch {
      /* ignore */
    }
  }
  const aTList = restoredAnchorTransforms(rc);
  if (aTList.length) {
    try {
      const at = averageTransforms(aTList) || aTList[0];
      if (at) {
        rc.anchorDcm = dist3(apply(Tnew, [0, 0, 0]), apply(at, [0, 0, 0])) * 100;
        log(rc, 'room', 'anchor dcm ' + rc.anchorDcm.toFixed(1));
      }
    } catch {
      /* ignore */
    }
  }
}

function hintAlign(rc) {
  if (rc.hintShown || rc.ro) return;
  rc.hintShown = true;
  toast(rc, 'Room not aligned: Menu > Room > Align');
  if (rc.handCtl && (rc.room.objects || []).length) rc.handCtl.showHint();
}

export function initPlan(rc) {
  const have = {
    handles: (rc.room.anchors || []).filter((a) => a && typeof a.handle === 'string' && a.handle)
      .length,
    stagePose: !!(rc.caps.stage && rc.room.fingerprint && rc.room.fingerprint.stage),
  };
  let order = [];
  try {
    order = plan({ ...rc.caps }, clone(rc.room), have);
  } catch (err) {
    log(rc, 'room', 'plan failed: ' + ((err && err.message) || err));
    order = [];
  }
  if (!Array.isArray(order)) order = [];
  order = order.filter((x) => ['anchor', 'stage', 'calib', 'create'].includes(x));
  const tail =
    rc.room.calib && Array.isArray(rc.room.calib.points) && rc.room.calib.points.length >= 2
      ? 'calib'
      : 'create';
  if (!order.length || !['calib', 'create'].includes(order[order.length - 1])) order.push(tail);
  log(rc, 'room', 'plan ' + order.join(','));
  rc.planState = { order, idx: 0, phase: 'start', waitAt: 0 };
}

export function advanceRestore(rc, now) {
  if (!rc.planState) return;
  let guard = 0;
  while (rc.planState && guard++ < 8) {
    if (rc.planState.idx >= rc.planState.order.length) {
      rc.planState = null;
      hintAlign(rc);
      return;
    }
    const step = rc.planState.order[rc.planState.idx];
    if (step === 'anchor') {
      const fn =
        rc.xrSession && typeof rc.xrSession.restorePersistentAnchor === 'function'
          ? rc.xrSession.restorePersistentAnchor.bind(rc.xrSession)
          : null;
      const entries = (rc.room.anchors || []).filter(
        (a) => a && typeof a.handle === 'string' && a.handle,
      );
      if (!fn || !entries.length) {
        rc.planState.idx++;
        rc.planState.phase = 'start';
        continue;
      }
      if (!rc.anchorRestore.started) {
        rc.anchorRestore.started = true;
        rc.anchorRestore.settled = false;
        rc.anchorRestore.waitAt = now;
        Promise.all(
          entries.slice(0, 16).map((e) =>
            withTimeout(
              Promise.resolve()
                .then(() => fn(e.handle))
                .then((a) => (a ? { anchor: a, place: e, pose: null } : null))
                .catch(() => null),
              2000,
            ),
          ),
        )
          .then((list) => {
            rc.restoredAnchors = list.filter(Boolean);
            rc.anchorRestore.settled = true;
            rc.anchorRestore.settledAt = nowMs(rc);
          })
          .catch(() => {
            rc.anchorRestore.settled = true;
            rc.anchorRestore.settledAt = nowMs(rc);
          });
        return;
      }
      if (!rc.anchorRestore.settled) return;
      updateRestoredAnchors(rc);
      const list = restoredAnchorTransforms(rc);
      if (list.length) {
        let Tn = null;
        try {
          Tn = averageTransforms(list);
        } catch {
          Tn = null;
        }
        if (!Tn) Tn = list[0];
        if (Tn) {
          setBase(rc, Tn);
          rc.activeStrategy = 'anchor';
          rc.needsCheck = false;
          rc.lastResidualCm = null;
          rc.lastFloorDyCm = null;
          log(rc, 'room', 'anchor restore ' + list.length);
          rc.planState = null;
          updateLayer(rc, true);
          drawMenu(rc);
          return;
        }
      }
      if (!rc.restoredAnchors.length || now - rc.anchorRestore.settledAt > 1200) {
        log(rc, 'room', 'anchor restore found none');
        resetAnchorRestore(rc);
        rc.planState.idx++;
        rc.planState.phase = 'start';
        continue;
      }
      return;
    }
    if (step === 'stage') {
      if (rc.planState.phase !== 'stage-wait') {
        rc.planState.phase = 'stage-wait';
        rc.planState.waitAt = now;
      }
      requestStageSpace(rc);
      updateStagePose(rc);
      if (!rc.stageSpace && rc.stageReq === 'pending') {
        if (now - rc.planState.waitAt > 3000) {
          log(rc, 'room', 'stage space timeout');
          rc.planState.idx++;
          rc.planState.phase = 'start';
          continue;
        }
        return;
      }
      if (!rc.stagePose) {
        if (rc.stageReq === 'done' && now - rc.planState.waitAt < 1000) return;
        log(rc, 'room', 'stage unavailable');
        rc.planState.idx++;
        rc.planState.phase = 'start';
        continue;
      }
      const fp = rc.room.fingerprint;
      if (!fp || !fp.stage) {
        rc.planState.idx++;
        rc.planState.phase = 'start';
        continue;
      }
      if (!rc.boundsNow) {
        if (now - rc.planState.waitAt < 1000) return;
        log(rc, 'room', 'stage bounds unavailable');
        rc.planState.idx++;
        rc.planState.phase = 'start';
        continue;
      }
      if (!matchBounds(fp.bounds, rc.boundsNow)) {
        log(rc, 'room', 'bounds mismatch');
        rc.planState.idx++;
        rc.planState.phase = 'start';
        continue;
      }
      let Ts = null;
      try {
        Ts = stageTransform(rc.stagePose, fp.stage);
      } catch {
        Ts = null;
      }
      if (!Ts) {
        rc.planState.idx++;
        rc.planState.phase = 'start';
        continue;
      }
      setBase(rc, Ts);
      rc.activeStrategy = 'stage';
      rc.needsCheck = false;
      rc.lastResidualCm = null;
      rc.lastFloorDyCm = null;
      log(rc, 'room', 'stage hint applied');
      rc.planState = null;
      updateLayer(rc, true);
      const p1 =
        rc.room.calib && Array.isArray(rc.room.calib.points) ? rc.room.calib.points[0] : null;
      if (p1) {
        try {
          rc.predGhosts.set(0, { i: 0, pos: apply(rc.roomT, p1.pos), label: p1.label || '' });
          syncMarkers(rc, true);
        } catch {
          /* ignore */
        }
        toast(rc, 'Room placed from the stage hint, unverified: Menu > Room > Check point 1');
      }
      drawMenu(rc);
      return;
    }
    if (step === 'calib') {
      log(rc, 'room', 'align by calibration');
      rc.planState = null;
      hintAlign(rc);
      drawMenu(rc);
      return;
    }
    if (step === 'create') {
      log(rc, 'room', 'create calibration');
      rc.planState = null;
      hintAlign(rc);
      drawMenu(rc);
      return;
    }
    rc.planState.idx++;
    rc.planState.phase = 'start';
  }
}
