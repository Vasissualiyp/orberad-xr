import { LABELS, clone, isoNow } from './ctl.js';
import { applyOp, calibRoom, log, nowMs, saveTipCal, toast } from './ctlsave.js';
import { syncMarkers, updateLayer } from './ctlviews.js';
import { recentNames, rememberName, startWizard, wizSend } from './ctlwiz.js';
import { TIPCAL } from './layout.js';
import * as LRN from './learn.js';
import {
  DEFAULT_PRESET,
  PRESETS,
  activePresetId,
  apply,
  nextPresetName,
  presetAdd,
  presetDelete,
  presetList,
  presetRename,
  presetSetPoints,
} from './room.js';
import { NAMED, cleanName, uniqueNames, useFlags } from './tip.js';
import { movedCm } from './wizsolve.js';

// ---- Room > Points (named calibration and reference points; editing while a wizard runs) ------------
// the list the Points page shows: the wizard's points while it runs (editable), else the room's stored points (rename, frame /
// reference, delete, go to)
export function pointsList(rc) {
  if (rc.wizState.active && rc.wizState.st && Array.isArray(rc.wizState.st.points)) {
    const moved = movedCm(rc.wizState.st);
    const use =
      rc.wizState.mode === 'align'
        ? rc.wizState.st.use || []
        : rc.wizState.st.points.map((p, i) =>
            typeof p.use === 'boolean' ? p.use : i < NAMED.useDefault,
          );
    const conf =
      rc.wizState.mode === 'align' && rc.wizState.st.approx && rc.wizState.st.approx.conf
        ? rc.wizState.st.approx.conf
        : {};
    const extra = Object.keys(conf)
      .map(Number)
      .sort((a, b) => a - b)
      .map((i) => ({
        i,
        label:
          (calibRoom(rc).calib &&
            calibRoom(rc).calib.points &&
            calibRoom(rc).calib.points[i] &&
            calibRoom(rc).calib.points[i].label) ||
          '',
        pos: conf[i].slice(0, 3),
        moved: 0,
        use: use[i] !== false,
        resid: rc.wizState.perCm ? rc.wizState.perCm[i] : null,
      }));
    return rc.wizState.st.points
      .map((p, i) => ({
        i,
        label:
          p.label ||
          (rc.wizState.mode === 'align'
            ? (calibRoom(rc).calib &&
                calibRoom(rc).calib.points &&
                calibRoom(rc).calib.points[i] &&
                calibRoom(rc).calib.points[i].label) ||
              ''
            : ''),
        pos: p.pos.slice(0, 3),
        moved: moved[i] || 0,
        use: use[i] !== false,
        resid: rc.wizState.perCm ? rc.wizState.perCm[i] : null,
      }))
      .concat(extra);
  }
  const pts =
    calibRoom(rc).calib && Array.isArray(calibRoom(rc).calib.points)
      ? calibRoom(rc).calib.points
      : [];
  const use = useFlags(pts);
  return pts.map((p, i) => ({
    i,
    label: p.label || '',
    pos: (p.pos || [0, 0, 0]).slice(0, 3),
    moved: 0,
    use: use[i],
    resid: null,
    stored: true,
  }));
}

const presetSelId = (rc) =>
  presetList(rc.room).some((p) => p.id === rc.presetSel) ? rc.presetSel : activePresetId(rc.room);

export function presetsInfo(rc) {
  const list = presetList(rc.room).map((p) => ({
    id: p.id,
    name: p.name,
    n: p.points.length,
    isDefault: p.isDefault,
    points: p.points.map((x) => ({ label: x.label || '' })),
  }));
  return {
    list,
    sel: presetSelId(rc),
    active: activePresetId(rc.room),
    canCapture: !!rc.roomT && !rc.ro && !rc.wizState.active,
    confirmDelete: rc.presetDelArmed,
  };
}

function applyPresetPatch(rc, patch) {
  if (!patch) return false;
  if (patch.calib) applyOp(rc, { op: 'calib', calib: patch.calib });
  if (patch.presets)
    applyOp(rc, {
      op: 'presets',
      presets: patch.presets,
      ...(patch.preset !== undefined ? { preset: patch.preset } : {}),
    });
  else if (patch.preset !== undefined) applyOp(rc, { op: 'preset', preset: patch.preset });
  return true;
}

// choose the preset the room aligns with; in the middle of an alignment the wizard starts again with its points
function usePreset(rc, id, andAlign) {
  if (rc.ro || !presetList(rc.room).some((p) => p.id === id)) return false;
  if (activePresetId(rc.room) !== id) {
    applyPresetPatch(rc, { preset: id === DEFAULT_PRESET ? null : id });
    log(rc, 'room', 'preset in use ' + id);
  }
  if ((rc.wizState.active && rc.wizState.mode === 'align') || andAlign)
    startWizard(rc, 'align', {});
  drawMenu(rc);
  return true;
}

function capturePreset(rc, id, append) {
  if (rc.ro || !rc.roomT) {
    toast(rc, 'Align the room first');
    return false;
  }
  return startWizard(rc, 'create', {
    presetOpts: {
      id: id || '',
      name: id ? '' : nextPresetName(rc.room),
      T: rc.roomT,
      append: !!append,
    },
  });
}

// the Done of a preset capture: the points are in room coordinates already
export function savePresetPoints(rc, pp) {
  let patch = null;
  if (!pp.id) {
    const r = presetAdd(
      rc.room,
      rc.wizState.presetName || nextPresetName(rc.room),
      pp.points,
      pp.created,
    );
    if (r) {
      patch = r.patch;
      rc.presetSel = r.id;
    }
  } else {
    const cur = presetList(rc.room).find((x) => x.id === pp.id);
    const merged = (pp.append && cur ? cur.points.concat(pp.points) : pp.points).slice(
      0,
      PRESETS.points,
    );
    const names = uniqueNames(merged.map((p, i) => p.label || 'Point ' + (i + 1)));
    patch = presetSetPoints(
      rc.room,
      pp.id,
      merged.map((p, i) => ({ ...p, label: names[i] })),
      pp.created,
    );
  }
  if (!patch) {
    toast(rc, 'Could not save the preset');
    return false;
  }
  applyPresetPatch(rc, patch);
  toast(rc, 'Preset saved');
  return true;
}

function editPresetPoints(rc, id, fn) {
  const cur = presetList(rc.room).find((x) => x.id === id);
  if (!cur || rc.ro) return false;
  const list = fn(clone(cur.points));
  if (!list || list.length < 2 || list.filter((p) => p.use !== false).length < 2) {
    toast(rc, 'A preset needs at least 2 frame points');
    return false;
  }
  return applyPresetPatch(rc, presetSetPoints(rc.room, id, list, cur.created || isoNow()));
}

export function pressPresets(rc, b) {
  const here = { page: 'presets' };
  const sel = presetSelId(rc);
  if (b !== 'preset-delete') rc.presetDelArmed = false;
  if (b.startsWith('preset-sel-')) {
    rc.presetSel = b.slice(11);
    return here;
  }
  if (rc.ro) return here;
  if (b === 'preset-use') {
    usePreset(rc, sel, false);
    return here;
  }
  if (b === 'preset-align') {
    usePreset(rc, sel, true);
    return { page: 'room' };
  }
  if (b === 'preset-new') {
    if (capturePreset(rc, '', false)) return { page: 'room' };
    return here;
  }
  if (b === 'preset-add' || b === 'preset-recap') {
    if (sel !== DEFAULT_PRESET && capturePreset(rc, sel, b === 'preset-add'))
      return { page: 'room' };
    return here;
  }
  if (b === 'preset-rename') {
    const cur = presetList(rc.room).find((x) => x.id === sel);
    const v =
      cur && !cur.isDefault && typeof rc.h.prompt === 'function'
        ? rc.h.prompt('Preset name', cur.name)
        : null;
    if (v != null) {
      const patch = presetRename(rc.room, sel, v);
      if (patch) applyPresetPatch(rc, patch);
      else toast(rc, 'That name is empty or taken');
    }
    return here;
  }
  if (b === 'preset-delete') {
    if (sel === DEFAULT_PRESET) return here;
    if (!rc.presetDelArmed) {
      rc.presetDelArmed = true;
      return here;
    }
    rc.presetDelArmed = false;
    const wasActive = activePresetId(rc.room) === sel;
    applyPresetPatch(rc, presetDelete(rc.room, sel));
    rc.presetSel = null;
    if (wasActive && rc.wizState.active && rc.wizState.mode === 'align')
      startWizard(rc, 'align', {});
    return here;
  }
  if (b.startsWith('preset-pt-del-')) {
    const k = Number(b.slice(14));
    editPresetPoints(rc, sel, (list) => list.filter((_, j) => j !== k));
    return here;
  }
  return here;
}

export function pointsInfo(rc) {
  return {
    wizard: !!rc.wizState.active,
    mode: rc.wizState.mode,
    points: pointsList(rc),
    sel: rc.wizState.editI,
    far: { ...rc.wizState.far },
    armed:
      rc.wizState.st && Number.isInteger(rc.wizState.st.replaceI) ? rc.wizState.st.replaceI : null,
    draft: rc.wizState.nameDraft,
    recent: recentNames(rc),
    voice: !!rc.wizState.voice,
    labels: LABELS.slice(),
    residualCm: rc.wizState.result ? rc.wizState.result.residualCm : null,
    quality: rc.wizState.result ? rc.wizState.result.quality : null,
    undo: !!(
      rc.wizState.st &&
      Array.isArray(rc.wizState.st.editUndo) &&
      rc.wizState.st.editUndo.length
    ),
    aligned: !!rc.roomT,
    tipCal: {
      active: rc.tipCal.active,
      left: !!(TIPCAL && TIPCAL.left),
      right: !!(TIPCAL && TIPCAL.right),
    },
    learn: LRN.hasLearned(rc.room && rc.room.learn, activePresetId(rc.room))
      ? {
          text: LRN.summary(
            rc.room.learn,
            activePresetId(rc.room),
            ((calibRoom(rc).calib && calibRoom(rc).calib.points) || []).map(
              (p) => (p && p.label) || '',
            ),
          ),
        }
      : null,
  };
}

// a stored point edited outside the wizard (rename, frame / reference, delete): the calib is written again (expect_rev save)
function editStored(rc, fn) {
  const pts =
    calibRoom(rc).calib && Array.isArray(calibRoom(rc).calib.points)
      ? clone(calibRoom(rc).calib.points)
      : null; // the preset in use
  if (!pts || rc.ro) return false;
  const use = useFlags(pts);
  let list = pts.map((p, i) => ({ label: p.label || '', pos: p.pos, use: use[i] }));
  list = fn(list);
  if (!list || list.filter((p) => p.use).length < 2) {
    toast(rc, 'A room needs at least 2 frame points');
    return false;
  }
  const names = uniqueNames(list.map((p, i) => p.label || 'Point ' + (i + 1)));
  applyPresetPatch(
    rc,
    presetSetPoints(
      rc.room,
      activePresetId(rc.room),
      list.map((p, i) => ({ label: names[i], pos: p.pos, use: !!p.use })),
      (calibRoom(rc).calib && calibRoom(rc).calib.created) || isoNow(),
    ),
  );
  drawMenu(rc);
  updateLayer(rc, true);
  return true;
}

function applyName(rc, i, text) {
  const name = cleanName(text);
  if (!name || !Number.isInteger(i)) return false;
  rememberName(rc, name);
  if (rc.wizState.active) {
    wizSend(rc, { t: 'name', i, text: name, now: nowMs(rc) });
    drawMenu(rc);
    return true;
  }
  return editStored(rc, (list) => {
    if (list[i]) list[i].label = name;
    return list;
  });
}

// the voice answer fills the draft only (the user applies it)
export function nameText(rc, text, why) {
  rc.wizState.voice = false;
  const t = cleanName(text);
  if (t) rc.wizState.nameDraft = t;
  else toast(rc, why && why !== 'silence' ? String(why) : 'Nothing heard');
  drawMenu(rc);
}

// Go to: a pulsing ring at that point for 8 s
function goTo(rc, i) {
  const p = pointsList(rc)[i];
  if (!p) return false;
  const pos = p.stored && rc.roomT ? apply(rc.roomT, p.pos) : p.pos;
  rc.gotoPos = pos.slice(0, 3);
  rc.gotoUntil = nowMs(rc) + 8000;
  rc.gotoLabel = '→ ' + (p.label || 'Point ' + (i + 1));
  rc.lastMarkersSig = '';
  syncMarkers(rc, true);
  toast(rc, 'Look for the ring: ' + (p.label || 'Point ' + (i + 1)));
  return true;
}

export function pressPoints(rc, b) {
  const info = pointsInfo(rc),
    sel = info.sel;
  if (b.startsWith('pt-sel-')) {
    const i = Number(b.slice(7));
    rc.wizState.editI = rc.wizState.editI === i ? null : i;
    if (rc.wizState.active) wizSend(rc, { t: 'edit', i: rc.wizState.editI, now: nowMs(rc) });
    return { page: 'points' };
  }
  if (b === 'pt-back') {
    rc.wizState.editI = null;
    if (rc.wizState.active) wizSend(rc, { t: 'edit', i: null, now: nowMs(rc) });
    return { page: 'room' };
  }
  if (b === 'pt-replace') {
    if (rc.wizState.active && Number.isInteger(sel)) {
      const armed = rc.wizState.st && rc.wizState.st.replaceI === sel;
      wizSend(rc, { t: 'edit-arm', i: armed ? null : sel, now: nowMs(rc) });
      if (!armed)
        toast(
          rc,
          'Pull the trigger where ' +
            ((info.points[sel] && info.points[sel].label) || 'Point ' + (sel + 1)) +
            ' goes',
        );
    }
    return { page: 'points' };
  }
  if (b === 'pt-far') {
    rc.wizState.far.on = !rc.wizState.far.on;
    return { page: 'points' };
  }
  if (b === 'pt-undo') {
    wizSend(rc, { t: 'edit-undo', now: nowMs(rc) });
    return { page: 'points' };
  }
  if (b === 'pt-name-voice') {
    rc.wizState.voice = !rc.wizState.voice;
    try {
      if (typeof rc.h.nameVoice === 'function') rc.h.nameVoice(rc.wizState.voice);
    } catch {
      rc.wizState.voice = false;
    }
    return { page: 'points' };
  }
  if (b === 'pt-name-type') {
    const v =
      typeof rc.h.prompt === 'function'
        ? rc.h.prompt('Point name', rc.wizState.nameDraft || '')
        : null;
    if (v != null) rc.wizState.nameDraft = cleanName(v);
    return { page: 'points' };
  }
  if (b.startsWith('pt-chip-')) {
    const k = Number(b.slice(8));
    if (LABELS[k]) rc.wizState.nameDraft = LABELS[k];
    return { page: 'points' };
  }
  if (b.startsWith('pt-recent-')) {
    const k = Number(b.slice(10));
    const r = recentNames(rc);
    if (r[k]) rc.wizState.nameDraft = r[k];
    return { page: 'points' };
  }
  if (b === 'pt-name-apply') {
    // with no point selected during a create wizard, Apply names the NEXT point (typed or voice draft)
    if (Number.isInteger(sel)) {
      if (rc.wizState.nameDraft) applyName(rc, sel, rc.wizState.nameDraft);
    } else if (rc.wizState.active && rc.wizState.mode === 'create' && rc.wizState.nameDraft) {
      rememberName(rc, rc.wizState.nameDraft);
      rc.wizState.nextType = null;
      wizSend(rc, { t: 'label', text: rc.wizState.nameDraft, now: nowMs(rc) });
    }
    return { page: 'points' };
  }
  // tip pivot calibration (L / R) and clear
  if (b === 'pt-tipcal-left' || b === 'pt-tipcal-right') {
    if (rc.ro) return { page: 'points' };
    const hand = b === 'pt-tipcal-left' ? 'left' : 'right';
    if (rc.tipCal.active === hand) {
      rc.tipCal.active = null;
      rc.tipCal.samples = [];
      toast(rc, 'Tip calibration cancelled');
      drawMenu(rc);
      return { page: 'points' };
    }
    rc.tipCal.active = hand;
    rc.tipCal.startedAt = nowMs(rc);
    rc.tipCal.samples = [];
    toast(rc, 'Rest the controller tip on one spot and turn the controller for 4 seconds');
    log(rc, 'room', 'tip cal start ' + hand);
    drawMenu(rc);
    return { page: 'points' };
  }
  if (b === 'pt-learn-forget') {
    // forget what the two-point runs learned for the preset in use
    if (rc.ro) return { page: 'points' };
    if (
      applyOp(rc, {
        op: 'learn',
        learn: LRN.forget(rc.room && rc.room.learn, activePresetId(rc.room)),
      })
    ) {
      log(rc, 'room', 'learned offsets forgotten');
      toast(rc, 'Learned offsets forgotten');
    }
    drawMenu(rc);
    return { page: 'points' };
  }
  if (b === 'pt-tipcal-clear') {
    if (rc.ro) return { page: 'points' };
    if (TIPCAL) {
      TIPCAL.left = null;
      TIPCAL.right = null;
    }
    saveTipCal(rc);
    log(rc, 'room', 'tip calibration cleared');
    toast(rc, 'Tip calibration cleared');
    drawMenu(rc);
    return { page: 'points' };
  }
  if (!Number.isInteger(sel)) return { page: 'points' };
  if (b.startsWith('pt-goto')) {
    goTo(rc, sel);
    return { page: 'points' };
  }
  if (b === 'pt-use') {
    const p = info.points[sel];
    if (!p) return { page: 'points' };
    if (rc.wizState.active) wizSend(rc, { t: 'edit-use', i: sel, use: !p.use, now: nowMs(rc) });
    else
      editStored(rc, (list) => {
        list[sel].use = !p.use;
        return list;
      });
    return { page: 'points' };
  }
  if (b === 'pt-del') {
    if (rc.wizState.active) {
      wizSend(rc, { t: 'edit-delete', i: sel, now: nowMs(rc) });
      rc.wizState.editI = null;
    } else if (editStored(rc, (list) => list.filter((_, k) => k !== sel))) rc.wizState.editI = null;
    return { page: 'points' };
  }
  if (b.startsWith('pt-nudge-') && rc.wizState.active) {
    // pt-nudge-x+ / -y- ...: 1 cm along a room axis
    const ax = 'xyz'.indexOf(b[9]),
      sg = b[10] === '-' ? -1 : 1;
    if (ax >= 0) {
      const d = [0, 0, 0];
      d[ax] = 0.01 * sg;
      wizSend(rc, { t: 'edit-nudge', i: sel, d, now: nowMs(rc) });
    }
    return { page: 'points' };
  }
  return { page: 'points' };
}

export function drawMenu(rc) {
  if (!rc.menu || rc.disposed) return;
  try {
    if (rc.menu.page || true) rc.menu.draw();
  } catch {
    /* ignore */
  }
}
