import { mark } from '../kernel/diag.js';
import { STRATEGIES, dist3, isoNow, r2, r4 } from './ctl.js';
import { createSessionAnchor, currentFingerprint, measureMetrics } from './ctlanchors.js';
import { drawMenu, savePresetPoints } from './ctlpoints.js';
import { applyOp, calibRoom, deviceId, log, notifyAligned, setBase, toast } from './ctlsave.js';
import { updateLayer } from './ctlviews.js';
import { resetWizard } from './ctlwiz.js';
import { ROOM, apply, frameFromPoints, roomPoints } from './room.js';

export function evaluateCheck(rc, capturedPos, fx) {
  if (!rc.wizState.active || rc.wizState.mode !== 'check') return;
  const p1 =
    calibRoom(rc).calib && Array.isArray(calibRoom(rc).calib.points)
      ? calibRoom(rc).calib.points[0]
      : null;
  if (!p1 || !rc.roomT) {
    resetWizard(rc);
    return;
  }
  let errCm = null;
  if (Array.isArray(capturedPos)) {
    try {
      const pred = apply(rc.roomT, p1.pos);
      errCm = dist3(capturedPos, pred) * 100;
    } catch {
      errCm = null;
    }
  }
  if (errCm == null && fx && fx.residualCm != null && Number.isFinite(Number(fx.residualCm)))
    errCm = Math.abs(Number(fx.residualCm));
  if (errCm == null) errCm = 0;
  const stageCheck = rc.activeStrategy === 'stage'; // the check (menu or not) is what verifies a stage hint
  if (stageCheck) {
    if (errCm < ROOM.checkCm) {
      rc.activeStrategy = 'stage+check';
      rc.needsCheck = false;
      rc.lastResidualCm = errCm;
      measureMetrics(rc, rc.roomT);
      const aligned = {
        at: isoNow(),
        strategy: 'stage+check',
        residual_cm: r2(errCm),
        floor_dy_cm: rc.lastFloorDyCm == null ? null : r2(rc.lastFloorDyCm),
        device: deviceId(rc),
      };
      const fingerprint = currentFingerprint(rc);
      applyOp(rc, { op: 'aligned', aligned, fingerprint });
      createSessionAnchor(rc);
      mark('room stage+check ' + errCm.toFixed(1) + ' cm');
      log(rc, 'room', 'stage check ' + errCm.toFixed(1) + ' cm');
      toast(rc, `Check ok · ${errCm.toFixed(1)} cm`);
      notifyAligned(rc);
      resetWizard(rc);
      updateLayer(rc, true);
      drawMenu(rc);
    } else if (errCm <= ROOM.notRoomCm) {
      toast(rc, `Check missed by ${errCm.toFixed(1)} cm — Menu > Room > Align`);
      resetWizard(rc);
    } else {
      toast(
        rc,
        `This does not look like ${rc.room.name || 'this room'}: align it or pick another room`,
      );
      setBase(rc, null);
      rc.activeStrategy = null;
      rc.needsCheck = false;
      resetWizard(rc);
      updateLayer(rc, true);
      drawMenu(rc);
    }
    return;
  }
  if (errCm < ROOM.checkCm) {
    toast(rc, `Check ok · ${errCm.toFixed(1)} cm`);
    resetWizard(rc);
    drawMenu(rc);
  } else if (errCm <= ROOM.notRoomCm) {
    toast(rc, `Check missed by ${errCm.toFixed(1)} cm — Menu > Room > Align`);
    resetWizard(rc);
  } else {
    toast(
      rc,
      `This does not look like ${rc.room.name || 'this room'}: align it or pick another room`,
    );
  }
}

function computeCreateT(rc) {
  if (rc.wizState.result && rc.wizState.result.T) return rc.wizState.result.T;
  const pts = rc.wizState.sessPts.filter(Boolean);
  if (pts.length >= 2) {
    try {
      return frameFromPoints(pts[0], pts[1]);
    } catch {
      return null;
    }
  }
  return null;
}

function buildCalibFromSess(rc) {
  const Tnew = computeCreateT(rc);
  if (!Tnew) return null;
  const sessPts = [];
  for (let i = 0; i < rc.wizState.sessPts.length; i++)
    if (rc.wizState.sessPts[i]) sessPts[i] = rc.wizState.sessPts[i];
  const present = [];
  for (let i = 0; i < sessPts.length; i++) if (sessPts[i]) present.push({ i, pos: sessPts[i] });
  if (present.length < 2) return null;
  let roomPts = null;
  if (rc.wizState.result && Array.isArray(rc.wizState.result.roomPts))
    roomPts = rc.wizState.result.roomPts;
  else {
    try {
      roomPts = roomPoints(
        Tnew,
        present.map((x) => x.pos),
      );
    } catch {
      roomPts = null;
    }
  }
  if (!roomPts || roomPts.length !== present.length) return null;
  const points = present.map((x, j) => {
    const rp = roomPts[j];
    const pos = Array.isArray(rp && rp.pos)
      ? rp.pos.map(r4)
      : Array.isArray(rp)
        ? rp.slice(0, 3).map(r4)
        : [0, 0, 0];
    // the name comes from the placed point, not from the chip list by index
    const wp = rc.wizState.st && rc.wizState.st.points ? rc.wizState.st.points[x.i] : null;
    const lab = (wp && wp.label) || 'Point ' + (x.i + 1);
    return { label: lab, pos };
  });
  return { points, created: isoNow() };
}

export function handleWizSave(rc, patch) {
  if (patch.preset) {
    // a preset's points (room coordinates): nothing is aligned or recalibrated
    savePresetPoints(rc, patch.preset);
    resetWizard(rc);
    drawMenu(rc);
    return;
  }
  if (rc.wizState.mode === 'create') {
    const calib = patch.calib || buildCalibFromSess(rc);
    if (calib) applyOp(rc, { op: 'calib', calib });
    // a new calibration redefines the frame and clears the hand offset.
    applyOp(rc, { op: 'manual', manual: null });
    const Tnew = computeCreateT(rc);
    if (Tnew) setBase(rc, Tnew);
    rc.activeStrategy = 'calib';
    rc.needsCheck = false;
    const res = rc.wizState.result || {};
    rc.lastResidualCm = res.residualCm == null ? 0 : Number(res.residualCm);
    rc.lastFloorDyCm = res.floorDyCm == null ? 0 : Number(res.floorDyCm);
    measureMetrics(rc, Tnew);
    const aligned = {
      at: isoNow(),
      strategy: 'calib',
      residual_cm: r2(rc.lastResidualCm),
      floor_dy_cm: r2(rc.lastFloorDyCm),
      device: deviceId(rc),
    };
    const fingerprint = currentFingerprint(rc);
    applyOp(rc, { op: 'aligned', aligned, fingerprint });
    mark('room calibrate ' + rc.lastResidualCm.toFixed(1) + ' cm');
    log(rc, 'room', 'create residual ' + r2(rc.lastResidualCm) + ' cm');
    createSessionAnchor(rc);
    resetWizard(rc);
    updateLayer(rc, true);
    drawMenu(rc);
    toast(rc, 'Room calibrated');
  } else if (rc.wizState.mode === 'align') {
    const res = rc.wizState.result || {};
    const Tnew = res.T || patch.T || rc.baseT;
    if (!Tnew) {
      toast(rc, 'Could not align the room');
      resetWizard(rc);
      return;
    }
    // an align with points keeps the manual offset (setBase composes baseT with room.manual).
    setBase(rc, Tnew);
    rc.activeStrategy = (patch.aligned && patch.aligned.strategy) || 'calib';
    if (!STRATEGIES.includes(rc.activeStrategy)) rc.activeStrategy = 'calib';
    rc.needsCheck = false;
    rc.lastResidualCm =
      patch.aligned && patch.aligned.residual_cm != null
        ? Number(patch.aligned.residual_cm)
        : res.residualCm == null
          ? null
          : Number(res.residualCm);
    rc.lastFloorDyCm =
      patch.aligned && patch.aligned.floor_dy_cm != null
        ? Number(patch.aligned.floor_dy_cm)
        : res.floorDyCm == null
          ? null
          : Number(res.floorDyCm);
    measureMetrics(rc, Tnew);
    const aligned = {
      ...(patch.aligned && typeof patch.aligned === 'object' ? patch.aligned : {}),
      at: (patch.aligned && patch.aligned.at) || isoNow(),
      strategy: rc.activeStrategy,
      residual_cm: rc.lastResidualCm == null ? null : r2(rc.lastResidualCm),
      floor_dy_cm: rc.lastFloorDyCm == null ? null : r2(rc.lastFloorDyCm),
      device: (patch.aligned && patch.aligned.device) || deviceId(rc),
    };
    const fingerprint = currentFingerprint(rc);
    applyOp(rc, { op: 'aligned', aligned, fingerprint });
    mark('room align ' + (rc.lastResidualCm == null ? '?' : rc.lastResidualCm.toFixed(1)) + ' cm');
    log(
      rc,
      'room',
      'align residual ' + (rc.lastResidualCm == null ? '-' : r2(rc.lastResidualCm)) + ' cm',
    );
    createSessionAnchor(rc);
    const nPts =
      rc.wizState.st && Array.isArray(rc.wizState.st.points) ? rc.wizState.st.points.length : 0;
    const resTxt =
      rc.lastResidualCm != null && Number.isFinite(Number(rc.lastResidualCm))
        ? ', residual ' + Number(rc.lastResidualCm).toFixed(1) + ' cm'
        : '';
    const fdy =
      rc.lastFloorDyCm != null && Number.isFinite(Number(rc.lastFloorDyCm))
        ? Math.abs(Number(rc.lastFloorDyCm))
        : 0;
    resetWizard(rc);
    updateLayer(rc, true);
    drawMenu(rc);
    // the alignment feedback names the points, the residual and any bad floor offset
    toast(
      rc,
      'Room is aligned: ' +
        nPts +
        ' points' +
        resTxt +
        (fdy > ROOM.floorWarnCm
          ? '; the floor is ' + Math.round(fdy) + ' cm off: check the points'
          : ''),
    );
  }
}
