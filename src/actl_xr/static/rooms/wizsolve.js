import { TIPCAL } from './layout.js';
import * as LRN from './learn.js';
import {
  DEFAULT_PRESET,
  IDENTITY,
  PRESETS,
  ROOM,
  activePresetId,
  apply,
  approxFromTwo,
  fromPose,
  invert,
  quality,
  roomForPreset,
  roomPoints,
  tiltPrior,
} from './room.js';
import { approxCondition, predictRest } from './solve.js';
import { NAMED, frameOfUse, solveNamed, uniqueNames, useFlags } from './tip.js';
import { clone, dist3, fin, isObj, posOf, r4 } from './wiz.js';

export function isoOf(now) {
  if (typeof now === 'string' && now) return now;
  if (fin(Number(now))) return new Date(Number(now)).toISOString();
  return new Date(0).toISOString();
}

export function cleanLabel(text) {
  return String(text == null ? '' : text)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .slice(0, 40);
}

function asT(x) {
  if (!x) return null;
  if (Array.isArray(x.q) && Array.isArray(x.t)) return { q: x.q.slice(), t: x.t.slice() };
  if (Array.isArray(x.pos) && Array.isArray(x.rot)) return fromPose(x.pos, x.rot);
  return null;
}

function predT(r) {
  if (!isObj(r)) return null;
  return asT(r.predT) || asT(r.checkT) || asT(r.pred) || asT(r.T) || asT(r.stageT) || null;
}

function ghostPos(g) {
  if (Array.isArray(g)) return g.slice();
  if (g && Array.isArray(g.pos)) return g.pos.slice();
  return null;
}

function explicitGhosts(r) {
  if (!isObj(r)) return null;
  const src = Array.isArray(r.ghosts)
    ? r.ghosts
    : Array.isArray(r.ghost)
      ? r.ghost
      : Array.isArray(r.predicted)
        ? r.predicted
        : null;
  if (!src) return null;
  const out = [];
  for (let i = 0; i < src.length; i++) {
    const p = ghostPos(src[i]);
    if (p) out.push({ i, pos: p });
  }
  return out;
}

function checkTargetOf(r, pred, calibPts) {
  if (isObj(r)) {
    for (const k of ['checkPos', 'ghostPos']) {
      if (Array.isArray(r[k])) return r[k].slice();
    }
  }
  const eg = explicitGhosts(r);
  if (eg && eg.length) return eg[0].pos.slice();
  if (pred && calibPts[0]) return apply(pred, posOf(calibPts[0]));
  if (calibPts[0]) return posOf(calibPts[0]).slice();
  return null;
}

// opts.preset: {id, name, T, append} captures an alignment preset's points in the room's own
// coordinates through the aligned frame T instead of defining the frame. The align wizard uses the room's chosen preset's points.
export function initial(mode, room, opts) {
  const m = mode || 'create';
  const r = isObj(room) ? clone(roomForPreset(room)) : {};
  const presetCap =
    m === 'create' && opts && isObj(opts.preset) && isObj(opts.preset.T)
      ? { id: String(opts.preset.id || ''), T: clone(opts.preset.T), append: !!opts.preset.append }
      : null;
  const pred = predT(r);
  const calibPts =
    m === 'align' || m === 'check'
      ? r.calib && Array.isArray(r.calib.points)
        ? r.calib.points
        : []
      : [];
  let need = 1;
  let labels = [];
  if (m === 'align') {
    need = calibPts.length || 2;
    labels = calibPts.map((p) => (p && typeof p.label === 'string' ? p.label : ''));
  } else if (m === 'check') {
    need = 1;
    labels = calibPts.slice(0, 1).map((p) => (p && typeof p.label === 'string' ? p.label : ''));
  } else if (m === 'remark') {
    need = 1;
  } else {
    need = presetCap ? PRESETS.points : NAMED.max; // up to 12 named points (the first 3 define the frame unless changed)
  }

  let ghosts = [];
  if (m === 'align') {
    const eg = explicitGhosts(r);
    if (eg) ghosts = eg;
    else if (pred) ghosts = calibPts.map((p, i) => ({ i, pos: apply(pred, posOf(p)) }));
  } else if (m === 'check') {
    const cg = explicitGhosts(r);
    if (cg && cg.length) ghosts = cg.slice(0, 1);
    else {
      const t = checkTargetOf(r, pred, calibPts);
      if (t) ghosts = [{ i: 0, pos: t }];
    }
  } else if (m === 'remark') {
    const obj = isObj(r.object) ? r.object : isObj(r.obj) ? r.obj : Array.isArray(r.pos) ? r : null;
    if (obj && pred && Array.isArray(obj.pos)) ghosts = [{ i: 0, pos: apply(pred, obj.pos) }];
    else {
      const eg = explicitGhosts(r);
      if (eg && eg.length) ghosts = eg.slice(0, 1);
    }
  }

  const checkTarget = m === 'check' ? checkTargetOf(r, pred, calibPts) : null;
  const checkT = pred || clone(IDENTITY);

  return {
    mode: m,
    room: r,
    stage: 'capture',
    points: [],
    label: '',
    nextLabel: '',
    labels,
    need,
    use: m === 'align' ? useFlags(calibPts) : [],
    samples: [],
    tracked: true,
    now: null,
    result: null,
    acceptArmed: false,
    roomPts: null,
    ghosts,
    pendingGhosts: ghosts.map((g) => ({ i: g.i, pos: g.pos.slice() })),
    ghostsEmitted: false,
    approx: null, // null | {phase: 'ask'|'on'|'declined', T, conf: {i: pos}, mismatchCm, warn}
    approxAsked: false,
    preset:
      m === 'align' && isObj(room) && activePresetId(room) !== DEFAULT_PRESET
        ? activePresetId(room)
        : null,
    presetCap,
    checkTarget,
    checkT,
    closed: false,
  };
}

// the align solve (the Done solve, also run by itself after the last stored point). Returns true and pushes the
// result fx when it solved; false leaves the stage in capture.
export function solveAlign(s, fx) {
  const calibPts =
    s.room && s.room.calib && Array.isArray(s.room.calib.points) ? s.room.calib.points : [];
  const use = Array.isArray(s.use) && s.use.length ? s.use : useFlags(calibPts);
  const sess = alignSess(s);
  const nUse = sess.filter((p, i) => p && use[i]).length,
    allUse = use.filter(Boolean).length;
  // the frame points
  // two frame points are enough when the room has at most three (a third is the check), three when it has more

  const approxOn = !!(s.approx && s.approx.phase === 'on');
  const enough = nUse >= 2 && (allUse <= 3 || nUse >= 3 || approxOn);
  if (!enough) return false;
  const solved = solveNamed(
    calibPts.map((p) => posOf(p)),
    sess,
    use,
    tiltPrior(s.room),
  );
  if (!solved) return false;
  const residualCm = solved.residualCm;
  const q = residualCm == null ? null : quality(residualCm);
  const res = {
    T: solved.T,
    residualCm,
    quality: q,
    floorDyCm: solved.floorDyCm,
    perCm: solved.perCm,
    ...tiltFields(solved),
  };
  s.result = { ...res, strategy: 'calib' };
  s.stage = 'result';
  fx.push({ fx: 'result', ...res });
  return true;
}

// the tilt the solve's T carries (stored as aligned.tilt, the room's prior), its model and the fit diagnostic
function tiltFields(solved) {
  return {
    tilt: Array.isArray(solved.tilt) ? solved.tilt.slice() : null,
    model: solved.model || 'level',
    fit: solved.fit ? clone(solved.fit) : null,
  };
}

export function presetCheck(pts) {
  if (pts.length < 2) return 'too-few';
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) if (dist3(pts[i], pts[j]) < 0.2) return 'too-close';
  return null;
}

// ---- edit helpers
export function pushUndo(s) {
  if (!Array.isArray(s.editUndo)) s.editUndo = [];
  s.editUndo.push(clone(s.points));
  if (s.editUndo.length > 20) s.editUndo.shift();
}

export function editPlace(s, i, pos, fx) {
  pushUndo(s);
  const p = s.points[i];
  if (!Array.isArray(p.orig)) p.orig = p.pos.slice();
  p.pos = pos.map(r4);
  s.samples = [];
  fx.push({ fx: 'marker', i, pos: p.pos.slice() });
  resolveEdited(s, fx);
  if (s.mode === 'align' && s.approx && s.approx.phase === 'on' && i < 2) refreshApprox(s, fx); // the frame follows a nudged first/second point
  return { st: s, fx };
}

// how far each point moved from where it was first placed (cm)
export function movedCm(st) {
  return (st && Array.isArray(st.points) ? st.points : []).map((p) =>
    Array.isArray(p.orig) ? Math.round(dist3(p.pos, p.orig) * 1000) / 10 : 0,
  );
}

// the residual of the current points against the room's calibration (align) or of the frame they define (create): re-solved after
// an edit when the wizard already has a result (create: the new points are saved again; align: Accept saves)
export function resolveEdited(s, fx) {
  if (s.stage !== 'result') return;
  if (s.mode === 'create') {
    const pts = s.points.map((p) => p.pos);
    const use = s.points.map((p, i) => (typeof p.use === 'boolean' ? p.use : i < NAMED.useDefault));
    const T = frameOfUse(pts, use);
    if (!T) {
      s.stage = 'capture';
      s.result = null;
      s.roomPts = null;
      fx.push({ fx: 'toast', text: 'Too few or badly placed frame points: place more' });
      return;
    }
    const rp = roomPoints(T, pts).map((p) => p.map(r4));
    const names = uniqueNames(s.points.map((p, i) => p.label || 'Point ' + (i + 1)));
    s.result = { T, residualCm: 0, quality: 'good', floorDyCm: 0, roomPts: rp, strategy: 'calib' };
    s.roomPts = rp;
    fx.push({ fx: 'result', T, residualCm: 0, quality: 'good', floorDyCm: 0, roomPts: rp });
    fx.push({
      fx: 'save',
      patch: {
        calib: {
          points: rp.map((pos, k) => ({ label: names[k], pos, use: use[k] })),
          created: isoOf(s.now),
        },
      },
    });
    return;
  }
  if (s.mode === 'align') {
    const n = s.points.length;
    if (n < 2) {
      s.stage = 'capture';
      s.result = null;
      return;
    }
    const calibPts =
      s.room && s.room.calib && Array.isArray(s.room.calib.points) ? s.room.calib.points : [];
    const use = Array.isArray(s.use) && s.use.length ? s.use : useFlags(calibPts);
    const solved = solveNamed(
      calibPts.map((p) => posOf(p)),
      alignSess(s),
      use,
      tiltPrior(s.room),
    );
    if (!solved) {
      s.stage = 'capture';
      s.result = null;
      return;
    }
    const residualCm = solved.residualCm;
    const q = residualCm == null ? null : quality(residualCm);
    s.result = {
      T: solved.T,
      residualCm,
      quality: q,
      floorDyCm: solved.floorDyCm,
      strategy: 'calib',
      perCm: solved.perCm,
      ...tiltFields(solved),
    };
    s.acceptArmed = false;
    fx.push({
      fx: 'result',
      T: solved.T,
      residualCm,
      quality: q,
      floorDyCm: solved.floorDyCm,
      perCm: solved.perCm,
      ...tiltFields(solved),
    });
  }
}

// ---- approximate alignment helpers (align mode)
const storedPts = (s) =>
  s.room && s.room.calib && Array.isArray(s.room.calib.points) ? s.room.calib.points : [];

// the session positions of every stored point index: touched / confirmed ones, null for the rest (a predicted point never counts)
function alignSess(s) {
  const n = Math.max(s.need || 0, s.points.length);
  const out = [];
  for (let i = 0; i < n; i++) out[i] = s.points[i] ? s.points[i].pos : null;
  if (s.approx && s.approx.phase === 'on')
    for (const k of Object.keys(s.approx.conf || {})) out[Number(k)] = s.approx.conf[k].slice();
  return out;
}

// places of the points not confirmed yet: where the user moved the ghost (a draft), else where the current frame predicts it. The
// ghost being placed (`approxCur`) carries a ▶.
export function approxPreds(s) {
  const a = s.approx;
  if (!a || !a.T) return [];
  const calib = storedPts(s);
  const cur = approxCur(s);
  const shown = LRN.adjustedPoints(calib, s.room && s.room.learn, s.preset); // predicted + learned delta (the SOLVE still uses the stored points)
  return predictRest(a.T, shown, 2)
    .filter((g) => !(a.conf && a.conf[g.i]) && g.i < Math.max(s.need || 0, calib.length))
    .map((g) => ({
      i: g.i,
      pos: a.draft && a.draft[g.i] ? a.draft[g.i].slice() : g.pos,
      moved: !!(a.draft && a.draft[g.i]),
      label:
        (g.i === cur ? '▶ ' : '') +
        (calib[g.i] && typeof calib[g.i].label === 'string' ? calib[g.i].label : ''),
    }));
}

// the ghost the Confirm button takes: the one moved last, else the first one not confirmed
export function approxCur(s) {
  const a = s.approx;
  if (!a) return null;
  const left = predictRest(a.T || IDENTITY, storedPts(s), 2)
    .map((g) => g.i)
    .filter((i) => !(a.conf && a.conf[i]));
  return left.includes(a.cur) ? a.cur : left.length ? left[0] : null;
}

// the frame is solved again from every point confirmed so far (the first two always count) so the ghosts still to
// place move to better predictions; with fewer than two usable points it stays the two-point frame
export function resolveApprox(s) {
  const a = s.approx;
  if (!a) return;
  const calib = storedPts(s);
  const use = Array.isArray(s.use) && s.use.length ? s.use : useFlags(calib);
  const solved = solveNamed(
    calib.map((p) => posOf(p)),
    alignSess(s),
    use,
    tiltPrior(s.room),
  );
  if (solved) {
    a.T = solved.T;
    a.tilt = Array.isArray(solved.tilt) ? solved.tilt.slice() : null;
    return;
  }
  const r = approxFromTwo(
    calib.slice(0, 2),
    s.points.slice(0, 2).map((p) => p.pos),
    tiltPrior(s.room),
  );
  if (r.ok) {
    a.T = r.T;
    a.tilt = r.tilt;
  }
}

export function emitApprox(s, fx) {
  const a = s.approx;
  const cond = a.cond || null;
  fx.push({
    fx: 'approx',
    phase: a.phase,
    T: a.T ? clone(a.T) : null,
    mismatchCm: a.mismatchCm == null ? null : a.mismatchCm,
    warn: !!a.warn,
    tilt: Array.isArray(a.tilt) ? a.tilt.slice() : null,
    weak: !!(cond && cond.weak),
    hM: cond ? cond.h : null,
    worstCm: cond ? cond.worstCm : null,
    far: cond ? cond.far : null,
    farLabel: cond ? cond.farLabel : '',
    ghosts: a.phase === 'on' ? approxPreds(s) : [],
    confirmed:
      a.phase === 'on'
        ? Object.keys(a.conf || {})
            .map(Number)
            .sort((x, y) => x - y)
        : [],
    cur: a.phase === 'on' ? approxCur(s) : null,
    learnNote:
      a.phase === 'on' || a.phase === 'ask'
        ? LRN.summary(
            s.room && s.room.learn,
            s.preset,
            storedPts(s).map((p) => (p && typeof p.label === 'string' ? p.label : '')),
          )
        : '',
  });
}

export function askApprox(s, fx, calibPts) {
  s.approxAsked = true;
  const r = approxFromTwo(
    calibPts.slice(0, 2),
    s.points.slice(0, 2).map((p) => p.pos),
    tiltPrior(s.room),
  );
  if (!r.ok) {
    s.approx = { phase: 'declined', reason: r.reason };
    fx.push({
      fx: 'toast',
      text:
        r.reason === 'close'
          ? 'No approximate alignment: the first two points are less than ' +
            ROOM.approxMinH +
            ' m apart horizontally. Touch the rest yourself'
          : 'No approximate alignment possible: touch the rest yourself',
    });
    return;
  }
  s.approx = {
    phase: 'ask',
    T: r.T,
    tilt: r.tilt,
    mismatchCm: Math.round(r.mismatchCm * 10) / 10,
    warn: r.warn,
    conf: {},
    draft: {},
    order: [],
    cur: null,
    cond: condOf(calibPts, r.mismatchCm),
  };
  emitApprox(s, fx);
}

// how well the first two stored points condition the approximate frame (approxCondition) and the ghost
// expected to be farthest off (the one to confirm first: its confirm fixes the yaw for every other ghost)
function condOf(calibPts, mismatchCm = 0) {
  const c = approxCondition(
    calibPts.slice(0, Math.min(calibPts.length, NAMED.max)),
    undefined,
    mismatchCm,
  );
  const w = c.unc.reduce((b, u) => (!b || u.cm > b.cm ? u : b), null);
  const lab =
    w && calibPts[w.i] && typeof calibPts[w.i].label === 'string' ? calibPts[w.i].label : '';
  return {
    weak: c.weak,
    h: c.h,
    worstCm: c.worstCm,
    lever: c.lever,
    far: w ? w.i : null,
    farLabel: lab || (w ? 'Point ' + (w.i + 1) : ''),
  };
}

export function declineApprox(s, fx) {
  s.approx = { phase: 'declined' };
  fx.push({ fx: 'approx', phase: 'off', ghosts: [], confirmed: [] });
}

export function confirmApprox(s, i, pos, fx, learn = false) {
  const a = s.approx;
  const calibPts = storedPts(s);
  const p0 = s.points[0] && Array.isArray(s.points[0].pos) ? s.points[0].pos : null;
  const p1 = s.points[1] && Array.isArray(s.points[1].pos) ? s.points[1].pos : null;
  const predG = a.T ? predictRest(a.T, calibPts, 2).find((g) => g.i === i) : null;
  const pred = predG ? predG.pos.slice() : null;
  if (pred && p0 && p1 && Array.isArray(pos) && pos.length >= 3) {
    const m = [(p0[0] + p1[0]) / 2, (p0[2] + p1[2]) / 2];
    const h = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
    const v1x = pred[0] - m[0],
      v1z = pred[2] - m[1];
    const v2x = pos[0] - m[0],
      v2z = pos[2] - m[1];
    const ang = (Math.atan2(v1x * v2z - v1z * v2x, v1x * v2x + v1z * v2z) * 180) / Math.PI;
    const err = dist3(pred, pos) * 100;
    const lever = Math.hypot(v1x, v1z);
    const mismatch = Math.max(0, Number(a.mismatchCm) || 0);
    const sigma = Math.max(ROOM.approxSigmaCm, mismatch / Math.sqrt(2));
    const label = (calibPts[i] && calibPts[i].label) || 'Point ' + (i + 1);
    const tip = TIPCAL && (TIPCAL.left || TIPCAL.right) ? 'cal' : 'raw';
    const f2 = (v) => Number(v).toFixed(2);
    const f1 = (v) => Number(v).toFixed(1);
    fx.push({
      fx: 'log',
      text:
        'approx ghost ' +
        label +
        ': err ' +
        f1(err) +
        ' cm, angle ' +
        f1(ang) +
        '° about the pair midpoint (pred ' +
        f2(pred[0]) +
        ',' +
        f2(pred[2]) +
        ' conf ' +
        f2(pos[0]) +
        ',' +
        f2(pos[2]) +
        '), h ' +
        f2(h) +
        ' m, lever ' +
        f2(lever) +
        ' m, mismatch ' +
        f1(mismatch) +
        ' cm, sigma ' +
        f2(sigma) +
        ' cm, tip ' +
        tip,
    });
    if (a.firstAngle == null) a.firstAngle = ang;
  }
  if (learn) {
    // remember where the point really was against the two-point frame (committed at Accept, dropped by Undo)
    const T2 = approxFromTwo(
      calibPts.slice(0, 2),
      s.points.slice(0, 2).map((p) => p.pos),
      tiltPrior(s.room),
    );
    const smp = T2.ok
      ? LRN.sampleOf(i, pos, posOf(calibPts[i]), T2.T, apply, invert, [0, 1], isoOf(s.now))
      : null;
    if (smp) (a.learnS || (a.learnS = {}))[i] = smp;
  } else if (a.learnS) delete a.learnS[i];
  a.conf[i] = pos.slice();
  delete a.draft[i];
  a.order = a.order.filter((k) => k !== i).concat(i);
  resolveApprox(s);
  fx.push({ fx: 'marker', i, pos: pos.slice() });
  s.samples = [];
  if (s.stage === 'result') resolveEdited(s, fx);
  emitApprox(s, fx);
}

// the first two points moved: the approximate frame and the predicted ghosts are solved again
function refreshApprox(s, fx) {
  const r = approxFromTwo(
    storedPts(s).slice(0, 2),
    s.points.slice(0, 2).map((p) => p.pos),
    tiltPrior(s.room),
  );
  if (!r.ok) return;
  s.approx.mismatchCm = Math.round(r.mismatchCm * 10) / 10;
  s.approx.warn = r.warn;
  s.approx.cond = condOf(storedPts(s), r.mismatchCm);
  resolveApprox(s);
  emitApprox(s, fx);
}
