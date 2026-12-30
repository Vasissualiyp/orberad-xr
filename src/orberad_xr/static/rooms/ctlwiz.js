import { bound } from '../kernel/bound.js';
import { createApproxPrompt } from './approx.js';
import { LABELS, clone, isoNow, r2 } from './ctl.js';
import { currentFingerprint } from './ctlanchors.js';
import { evaluateCheck, handleWizSave } from './ctlcheck.js';
import { toolStarts } from './ctlmodes.js';
import { finishRemark } from './ctlpins.js';
import { drawMenu } from './ctlpoints.js';
import {
  applyOp,
  calibRoom,
  deviceId,
  log,
  nowMs,
  pushAlignLine,
  setBase,
  toast,
} from './ctlsave.js';
import {
  debugObjs,
  hiddenRooms,
  scanControllers,
  setDebugHidden,
  setLayerGhost,
  syncMarkers,
  syncTipLayer,
  updateLayer,
} from './ctlviews.js';
import * as LRN from './learn.js';
import { PRESETS, quality as roomMathQuality } from './room.js';
import { NAMED, cleanName } from './tip.js';
import { step as roomWizStep } from './wiz.js';
import { initial } from './wizsolve.js';

export function recentNames(rc) {
  try {
    const v = JSON.parse(globalThis.localStorage.getItem(rc.RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, NAMED.recent) : [];
  } catch {
    return [];
  }
}

export function rememberName(rc, n) {
  const name = cleanName(n);
  if (!name) return;
  const list = [
    name,
    ...recentNames(rc).filter((x) => x.toLowerCase() !== name.toLowerCase()),
  ].slice(0, NAMED.recent);
  try {
    globalThis.localStorage.setItem(rc.RECENT_KEY, JSON.stringify(list));
  } catch {
    /* no storage */
  }
}

export function resetWizard(rc) {
  const wasActive = rc.wizState.active;
  rc.wizState.active = false;
  rc.wizState.mode = null;
  rc.wizState.st = null;
  rc.wizState.result = null;
  rc.wizState.nextType = null;
  rc.wizState.sessPts = [];
  rc.wizState.remarkId = null;
  rc.wizState.remarkLabel = '';
  rc.wizState.note = '';
  rc.wizState.acceptArmed = false;
  rc.wizState.checkDone = false;
  rc.wizState.count = 0;
  rc.wizState.lastSample = null;
  rc.wizState.manualCheck = false;
  rc.wizState.captured = false;
  rc.wizState.refused = false;
  rc.wizState.far = { on: false, dist: rc.wizState.far ? rc.wizState.far.dist : 1.0, acc: 0 };
  rc.wizState.editI = null;
  rc.wizState.pointDrag = null;
  rc.wizState.perCm = null;
  rc.wizState.approx = null;
  rc.wizMarkers.clear();
  rc.wizGhosts.clear();
  rc.predGhosts.clear();
  rc.approxGhosts.clear();
  rc.approxSig = '';
  if (rc.approxPrompt) rc.approxPrompt.hide();
  rc.lastMarkersSig = '';
  syncMarkers(rc, true);
  setLayerGhost(rc, null);
  // the wizard ended (accepted, done, cancelled): the calibration's debug shapes go away until asked for
  if (
    wasActive &&
    rc.room &&
    debugObjs(rc, rc.room.objects).length &&
    !hiddenRooms(rc).includes(rc.rid)
  ) {
    setDebugHidden(rc, true);
    log(rc, 'room', 'wizard ended: debug objects hidden');
    updateLayer(rc, true);
  }
  drawMenu(rc);
}

export function currentLabel(rc) {
  if (rc.wizState.mode === 'create') {
    const i = rc.wizState.nextType;
    return i != null ? rc.wizState.labels[i] || '' : '';
  }
  // the point to touch NEXT, never past the stored list (index count when count < total, else '')
  const pts =
    calibRoom(rc).calib && Array.isArray(calibRoom(rc).calib.points)
      ? calibRoom(rc).calib.points
      : [];
  const count = rc.wizMarkers.size;
  if (count >= pts.length) return '';
  const p = pts[count];
  return p && p.label ? p.label : '';
}

export function nextPointInfo(rc) {
  if (!rc.wizState.active) return null;
  const count = rc.wizMarkers.size;
  if (rc.wizState.mode === 'align') {
    const pts =
      calibRoom(rc).calib && Array.isArray(calibRoom(rc).calib.points)
        ? calibRoom(rc).calib.points
        : [];
    if (count >= pts.length) return null;
    const n = count + 1;
    const p = pts[count];
    return { n, name: (p && p.label) || 'Point ' + n };
  }
  if (rc.wizState.mode === 'create') {
    const n = count + 1;
    const nl =
      rc.wizState.st && typeof rc.wizState.st.nextLabel === 'string'
        ? rc.wizState.st.nextLabel
        : '';
    const chip =
      rc.wizState.nextType != null && rc.wizState.labels[rc.wizState.nextType]
        ? rc.wizState.labels[rc.wizState.nextType]
        : '';
    return { n, name: nl || chip || 'Point ' + n };
  }
  return null;
}

// Esc, the 60 s timeout and the menu's Cancel: leave every room tool, never touching the room itself.
export function cancelTools(rc) {
  const was =
    rc.wizState.active || !!rc.placingKind || !!rc.dragObj || !!(rc.handCtl && rc.handCtl.active());
  rc.placingKind = null;
  rc.placingGhostPos = null;
  rc.dragObj = null;
  rc.placingExt = null;
  if (rc.handCtl && rc.handCtl.active()) rc.handCtl.cancel();
  setLayerGhost(rc, null);
  if (rc.wizState.active) resetWizard(rc);
  else drawMenu(rc);
  return was;
}

export function startWizard(rc, wizMode, opts = {}) {
  toolStarts(rc);
  resetWizard(rc);
  const roomArg = clone(rc.room);
  if (rc.roomT) {
    roomArg.predT = clone(rc.roomT);
    roomArg.checkT = clone(rc.roomT);
  }
  if (wizMode === 'remark' && opts.id) {
    const obj = (rc.room.objects || []).find((x) => x.id === opts.id);
    if (obj) roomArg.object = clone(obj);
  }
  let st = null;
  try {
    st = initial(wizMode, roomArg, opts.presetOpts ? { preset: opts.presetOpts } : undefined);
  } catch (err) {
    log(rc, 'room', 'wizard failed: ' + ((err && err.message) || err));
    toast(rc, 'Calibration unavailable');
    return false;
  }
  rc.wizState.active = true;
  rc.wizState.mode = wizMode;
  rc.wizState.st = st;
  rc.activityAt = rc.wizStartedAt = nowMs(rc);
  rc.tipWarned = false;
  rc.wizState.labels = LABELS.slice();
  rc.wizState.labelIndex = 0;
  rc.wizState.nextType = null;
  rc.wizState.manualCheck = !!opts.manualCheck;
  rc.wizState.presetName = opts.presetOpts ? opts.presetOpts.name || '' : '';
  if (wizMode === 'remark') {
    rc.wizState.remarkId = opts.id || null;
    const o = (rc.room.objects || []).find((x) => x.id === rc.wizState.remarkId);
    rc.wizState.remarkLabel = o ? `#${o.n} ${o.kind}` : 'object';
  }
  toast(
    rc,
    opts.presetOpts
      ? "Touch the preset's points with the controller tip, then Done (up to " +
          PRESETS.points +
          ')'
      : 'Touch a point with the controller tip and press the trigger. Menu > Room > Cancel stops',
  );
  // the 6 mm tip dot shows from this moment (not one frame later)
  try {
    scanControllers(rc);
    syncTipLayer(rc);
  } catch {
    /* no controllers yet */
  }
  drawMenu(rc);
  return true;
}

export function wizSend(rc, ev) {
  if (!rc.wizState.active || !rc.wizState.st) return;
  if (ev && ev.t !== 'sample') rc.activityAt = nowMs(rc);
  let res = null;
  try {
    res = roomWizStep(rc.wizState.st, ev);
  } catch (err) {
    log(rc, 'room', 'wizard step failed: ' + ((err && err.message) || err));
    return;
  }
  if (!res) return;
  if (res.st) rc.wizState.st = res.st;
  const fxList = Array.isArray(res.fx) ? res.fx : res.fx ? [res.fx] : [];
  for (const fx of fxList) {
    try {
      handleWizFx(rc, fx);
    } catch (err) {
      log(rc, 'room', 'wizard fx failed: ' + ((err && err.message) || err));
    }
  }
}

function handleWizFx(rc, fx) {
  if (!fx || typeof fx !== 'object' || !fx.fx) return;
  if (fx.fx === 'marker') {
    const i = Number.isFinite(Number(fx.i)) ? Number(fx.i) : rc.wizMarkers.size;
    const pos = Array.isArray(fx.pos)
      ? fx.pos.slice(0, 3).map(Number)
      : rc.wizState.lastSample
        ? rc.wizState.lastSample.pos.slice(0, 3)
        : null;
    if (!pos) return;
    rc.wizState.sessPts[i] = pos.slice();
    // in create the capture's own label (fx.label, empty = Point n) names the marker; the chip one-shot clears
    const label =
      rc.wizState.mode === 'create'
        ? typeof fx.label === 'string'
          ? fx.label
          : ''
        : (calibRoom(rc).calib &&
            calibRoom(rc).calib.points &&
            calibRoom(rc).calib.points[i] &&
            calibRoom(rc).calib.points[i].label) ||
          '';
    if (rc.wizState.mode === 'create') rc.wizState.nextType = null;
    rc.wizMarkers.set(i, { i, pos, label });
    rc.wizState.count = rc.wizMarkers.size;
    rc.wizState.captured = true;
    rc.lastMarkersSig = '';
    syncMarkers(rc, true);
    if (rc.wizState.mode === 'check' && !rc.wizState.checkDone) {
      rc.wizState.checkDone = true;
      evaluateCheck(rc, pos, null);
    } else if (rc.wizState.mode === 'remark') finishRemark(rc, pos);
    else drawMenu(rc);
    return;
  }
  if (fx.fx === 'ghost') {
    const i = Number.isFinite(Number(fx.i)) ? Number(fx.i) : rc.wizGhosts.size;
    if (Array.isArray(fx.pos)) {
      rc.wizGhosts.set(i, { i, pos: fx.pos.slice(0, 3).map(Number), label: fx.label || '' });
      rc.lastMarkersSig = '';
      syncMarkers(rc, true);
    }
    return;
  }
  if (fx.fx === 'toast') {
    const text = String(fx.text || '');
    if (/hold still|tracking lost/i.test(text)) rc.wizState.refused = true;
    if (rc.wizState.active && rc.wizState.mode === 'check') {
      if (/^This does not look like/.test(text)) {
        toast(rc, text);
        setBase(rc, null);
        rc.activeStrategy = null;
        rc.needsCheck = false;
        resetWizard(rc);
        updateLayer(rc, true);
        drawMenu(rc);
        return;
      }
      if (/^Off by/.test(text)) {
        toast(rc, text + ' — Menu > Room > Align');
        resetWizard(rc);
        return;
      }
    }
    toast(rc, text);
    return;
  }
  if (fx.fx === 'approx') {
    handleApproxFx(rc, fx);
    return;
  }
  if (fx.fx === 'points') {
    // an edit renumbered the points (a delete, an undo, a rename): the markers are rebuilt from the wizard's list
    rc.wizMarkers.clear();
    rc.wizState.sessPts = [];
    for (const p of Array.isArray(fx.points) ? fx.points : []) {
      rc.wizMarkers.set(p.i, { i: p.i, pos: p.pos.slice(0, 3), label: p.label || '' });
      rc.wizState.sessPts[p.i] = p.pos.slice(0, 3);
    }
    rc.wizState.count = rc.wizMarkers.size;
    rc.lastMarkersSig = '';
    syncMarkers(rc, true);
    drawMenu(rc);
    return;
  }
  if (fx.fx === 'result') {
    handleWizResult(rc, fx);
    return;
  }
  if (fx.fx === 'learn') {
    // the confirmed ghosts teach the next two-point run (never the solve)
    const next = LRN.merge(rc.room && rc.room.learn, fx.preset, fx.samples);
    if (applyOp(rc, { op: 'learn', learn: next }))
      log(
        rc,
        'room',
        'learned ' +
          (Array.isArray(fx.samples) ? fx.samples.length : 0) +
          ' ghost offset(s): ' +
          LRN.summary(next, fx.preset),
      );
    return;
  }
  if (fx.fx === 'save') {
    handleWizSave(rc, fx.patch || {});
    return;
  }
  if (fx.fx === 'close') {
    resetWizard(rc);
    return;
  }
  if (fx.fx === 'log') {
    const t = String(fx.text || '');
    if (t) {
      log(rc, 'room', t);
      pushAlignLine(rc, t);
    }
    return;
  }
}

// the approximate alignment. 'ask' shows the prompt; 'on' (Yes) sets the room frame from the two points
// (provisional: aligned.approx) and draws the predicted ghosts of the other points; 'off' (No / undo / cancel) removes both.
export function approxAnswer(rc, yes) {
  if (!rc.wizState.active) return;
  log(rc, 'room', 'approx ' + (yes ? 'yes' : 'no'));
  wizSend(rc, { t: yes ? 'approx-yes' : 'approx-no', now: nowMs(rc) });
  drawMenu(rc);
}

function ensureApproxPrompt(rc) {
  if (rc.approxPrompt) return rc.approxPrompt;
  rc.approxPrompt = createApproxPrompt({
    scene: rc.scene,
    head: () => (typeof rc.h.head === 'function' ? rc.h.head() : { pos: [0, 1.6, 0], yaw: 0 }),
    registerPanel: rc.h.registerPanel,
    unregisterPanel: rc.h.unregisterPanel,
    answer: bound(rc, approxAnswer),
    log: (t) => log(rc, 'room', t),
  });
  return rc.approxPrompt;
}

function handleApproxFx(rc, fx) {
  if (!rc.wizState.active) return;
  const total =
    calibRoom(rc).calib && Array.isArray(calibRoom(rc).calib.points)
      ? calibRoom(rc).calib.points.length
      : 0;
  if (fx.phase === 'ask') {
    rc.wizState.approx = {
      phase: 'ask',
      mismatchCm: fx.mismatchCm,
      warn: !!fx.warn,
      weak: !!fx.weak,
      hM: fx.hM,
      worstCm: fx.worstCm,
      farLabel: fx.farLabel || '',
    };
    // the pair's conditioning goes into the log (the probe) with the prompt
    log(
      rc,
      'room',
      'approx pair ' +
        (fx.hM == null ? '-' : fx.hM) +
        ' m across, worst ghost ~' +
        (fx.worstCm == null ? '-' : fx.worstCm) +
        ' cm' +
        (fx.weak ? ' (weak)' : '') +
        (fx.tilt ? ', tilt prior ' + fx.tilt.join(',') + ' deg' : ''),
    );
    if (
      !ensureApproxPrompt(rc).show({
        rest: Math.max(0, total - 2),
        mismatchCm: fx.mismatchCm || 0,
        warn: !!fx.warn,
        weak: !!fx.weak,
        hM: fx.hM,
        worstCm: fx.worstCm,
        farLabel: fx.farLabel || '',
      })
    ) {
      // no panel (no canvas): the menu's own Yes / No buttons carry the question
      toast(rc, 'Approximate alignment from these 2 points? Menu > Room');
    }
    drawMenu(rc);
    return;
  }
  if (fx.phase === 'on') {
    if (rc.approxPrompt) rc.approxPrompt.hide();
    const sig = fx.T ? JSON.stringify([fx.T.q, fx.T.t]) : '';
    if (fx.T && sig !== rc.approxSig) {
      // the first Yes, or the first two points were nudged: the frame follows
      const first = !rc.approxSig;
      rc.approxSig = sig;
      setBase(rc, fx.T);
      rc.activeStrategy = 'calib';
      rc.needsCheck = false;
      rc.lastResidualCm = null;
      rc.lastFloorDyCm = fx.T.t[1] * 100;
      const dy = Math.max(-1000, Math.min(1000, r2(rc.lastFloorDyCm)));
      const apPreset =
        rc.wizState.st && rc.wizState.st.preset ? { preset: rc.wizState.st.preset } : {};
      applyOp(rc, {
        op: 'aligned',
        aligned: {
          at: isoNow(),
          strategy: 'calib',
          residual_cm: null,
          floor_dy_cm: dy,
          device: deviceId(rc),
          approx: true,
          ...apPreset,
          ...(Array.isArray(fx.tilt) ? { tilt: fx.tilt.slice(0, 2) } : {}),
        },
        fingerprint: currentFingerprint(rc),
      });
      log(
        rc,
        'room',
        'approx frame from ' +
          (2 + (Array.isArray(fx.confirmed) ? fx.confirmed.length : 0)) +
          ' points' +
          (first ? '' : ' (updated)') +
          ', mismatch ' +
          (fx.mismatchCm == null ? '-' : fx.mismatchCm) +
          ' cm',
      );
      updateLayer(rc, true);
    }
    rc.wizGhosts.clear(); // an older estimate's ghosts (stage / restored frame) give way to the approximate frame's
    rc.approxGhosts.clear();
    for (const g of Array.isArray(fx.ghosts) ? fx.ghosts : [])
      rc.approxGhosts.set(g.i, { i: g.i, pos: g.pos.slice(0, 3), label: g.label || '' });
    const cg = (Array.isArray(fx.ghosts) ? fx.ghosts : []).find((g) => g.i === fx.cur); // the ghost the Confirm button takes
    rc.wizState.approx = {
      phase: 'on',
      confirmed: Array.isArray(fx.confirmed) ? fx.confirmed.length : 0,
      left: rc.approxGhosts.size,
      warn: !!fx.warn,
      learnNote: fx.learnNote || '',
      cur: Number.isInteger(fx.cur) ? fx.cur : null,
      curLabel: cg ? String(cg.label || '').replace(/^▶ /, '') : '',
      curMoved: !!(cg && cg.moved),
    };
    // a confirmed point is a captured marker; one sent back to its ghost (undo) loses it
    for (const k of [...rc.wizMarkers.keys()])
      if (k >= 2 && rc.approxGhosts.has(k)) {
        rc.wizMarkers.delete(k);
        delete rc.wizState.sessPts[k];
      }
    rc.wizState.count = rc.wizMarkers.size;
    rc.lastMarkersSig = '';
    syncMarkers(rc, true);
    drawMenu(rc);
    return;
  }
  // off: declined, undone or cancelled (the provisional frame, if any, stays until the user finishes or realigns)
  if (rc.approxPrompt) rc.approxPrompt.hide();
  rc.approxGhosts.clear();
  rc.wizState.approx = null;
  rc.lastMarkersSig = '';
  syncMarkers(rc, true);
  drawMenu(rc);
}

function handleWizResult(rc, fx) {
  if (!rc.wizState.active) return;
  const residualCm = fx.residualCm == null ? null : Number(fx.residualCm);
  const quality =
    fx.quality ||
    (residualCm == null
      ? null
      : typeof roomMathQuality === 'function'
        ? roomMathQuality(residualCm)
        : null);
  rc.wizState.result = {
    T: fx.T || null,
    residualCm,
    quality,
    floorDyCm: fx.floorDyCm == null ? null : Number(fx.floorDyCm),
    roomPts: Array.isArray(fx.roomPts) ? clone(fx.roomPts) : null,
  };
  rc.wizState.perCm = Array.isArray(fx.perCm) ? fx.perCm.slice() : null;
  // the level vs full (tilted) fit of the touched points goes into the log, so a probe shows the room's tilt
  if (fx.fit && typeof fx.fit === 'object') {
    const f = fx.fit,
      n2 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : '-');
    log(
      rc,
      'room',
      'fit level ' +
        n2(f.levelCm) +
        ' cm, full ' +
        n2(f.fullCm) +
        ' cm, tilt ' +
        n2(f.tiltDeg) +
        ' deg [' +
        (Array.isArray(f.tilt) ? f.tilt.join(',') : '-') +
        '], F ' +
        n2(f.F) +
        '/' +
        n2(f.crit) +
        ' -> ' +
        (fx.model || 'level'),
    );
  }
  if (rc.wizState.mode === 'check') {
    if (!rc.wizState.checkDone) {
      rc.wizState.checkDone = true;
      const pos = rc.wizState.lastSample ? rc.wizState.lastSample.pos : null;
      evaluateCheck(rc, pos, fx);
    }
    return;
  }
  if (rc.wizState.mode === 'remark') {
    rc.wizState.captured = true;
    const pos = Array.isArray(fx.pos)
      ? fx.pos
      : fx.pose && Array.isArray(fx.pose.pos)
        ? fx.pose.pos
        : rc.wizState.lastSample
          ? rc.wizState.lastSample.pos
          : null;
    if (pos) finishRemark(rc, pos);
    return;
  }
  drawMenu(rc);
}
