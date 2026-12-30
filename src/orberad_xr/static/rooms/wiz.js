import { steadyPoint } from './layout.js';
import {
  IDENTITY,
  PRESETS,
  ROOM,
  apply,
  checkPoints,
  invert,
  quality,
  roomPoints,
} from './room.js';
import { NAMED, cleanName, frameOfUse, uniqueNames, useFlags } from './tip.js';
import {
  approxCur,
  approxPreds,
  askApprox,
  cleanLabel,
  confirmApprox,
  declineApprox,
  editPlace,
  emitApprox,
  initial,
  isoOf,
  presetCheck,
  pushUndo,
  resolveApprox,
  resolveEdited,
  solveAlign,
} from './wizsolve.js';

export const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

export const fin = (x) => typeof x === 'number' && Number.isFinite(x);

export const r4 = (v) => {
  const n = Math.round(Number(v) * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
};

export const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

export const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export const posOf = (p) => (Array.isArray(p) ? p : p && Array.isArray(p.pos) ? p.pos : [0, 0, 0]);

export function step(st, ev) {
  const s = clone(st);
  const fx = [];
  const e = ev || {};
  if (!isObj(s)) return { st: s, fx };
  if (!Array.isArray(s.points)) s.points = [];
  if (!Array.isArray(s.samples)) s.samples = [];
  if (!Array.isArray(s.pendingGhosts)) s.pendingGhosts = [];
  if (typeof s.tracked !== 'boolean') s.tracked = true;

  if ((e.t === 'sample' || e.t === 'capture') && s.pendingGhosts.length && !s.ghostsEmitted) {
    for (const g of s.pendingGhosts) fx.push({ fx: 'ghost', i: g.i, pos: g.pos.slice() });
    s.ghostsEmitted = true;
  }

  const t = e.t;

  if (t === 'sample') {
    const now = Number(e.now);
    if (e.tracked === false) {
      s.tracked = false;
      s.samples = [];
    } else {
      s.tracked = true;
      if (Array.isArray(e.pos) && e.pos.length === 3 && e.pos.every(fin) && fin(now)) {
        s.samples.push({ t: now, pos: e.pos.slice() });
        const cut = now - 5000;
        if (s.samples.length > 240 || (s.samples[0] && s.samples[0].t < cut)) {
          s.samples = s.samples.filter((x) => x.t >= cut).slice(-240);
        }
      }
    }
    return { st: s, fx };
  }

  if (t === 'label') {
    // a type chip only names the NEXT point; it never retypes a placed one (and it is a no-op outside create).
    if (s.mode !== 'create') return { st: s, fx };
    s.nextLabel = cleanLabel(e.text);
    return { st: s, fx };
  }

  if (t === 'capture') {
    // a point ARMED for re-placing (Points > Re-place, one shot) is re-placed by the next capture, also after
    // Done. Selecting a point (to name, nudge, delete it) never re-places it: it did once, so after naming point 1 every later
    // capture overwrote point 1 and a four-point room kept one point.
    const editing = Number.isInteger(s.replaceI) && !!s.points[s.replaceI];
    if (s.closed || (s.stage !== 'capture' && !editing && s.mode !== 'align')) return { st: s, fx };
    const now = fin(Number(e.now))
      ? Number(e.now)
      : s.samples.length
        ? s.samples[s.samples.length - 1].t
        : s.now;
    if (fin(now)) s.now = now;
    if (s.tracked === false) {
      fx.push({ fx: 'toast', text: 'Tracking lost' });
      return { st: s, fx };
    }
    const pos = steadyPoint(s.samples, now);
    if (!pos) {
      fx.push({ fx: 'toast', text: 'Hold still' });
      return { st: s, fx };
    }
    if (editing) {
      const i = s.replaceI;
      s.replaceI = null;
      return editPlace(s, i, pos, fx);
    } // re-placed, not a new point

    if (s.mode === 'create') {
      const cap = s.presetCap ? PRESETS.points : NAMED.max;
      if (s.points.length >= cap) {
        fx.push({ fx: 'toast', text: 'At most ' + cap + ' points' });
        return { st: s, fx };
      }
      const i = s.points.length;
      const label = s.nextLabel || '';
      s.points.push({ pos: pos.slice(), label, orig: pos.slice(), use: i < NAMED.useDefault });
      s.nextLabel = '';
      s.samples = [];
      fx.push({ fx: 'marker', i, pos: pos.slice(), label });
      return { st: s, fx };
    }

    if (s.mode === 'align') {
      const need = s.need || 2;
      // a trigger capture while the prompt is open answers it with No (the prompt never blocks); while the
      // approximate alignment runs the points are confirmed by gripping their ghosts, not touched in order
      if (s.approx && s.approx.phase === 'ask') declineApprox(s, fx);
      else if (s.approx && s.approx.phase === 'on') {
        fx.push({
          fx: 'toast',
          text: 'Grip a ghost point and move it onto its real spot (Done when finished)',
        });
        return { st: s, fx };
      }
      if (s.points.length >= need) {
        // a capture beyond the stored points only says the wizard is done
        fx.push({
          fx: 'toast',
          text: 'All ' + need + ' points touched: ' + (s.result ? 'Accept or Redo' : 'press Done'),
        });
        return { st: s, fx };
      }
      if (s.stage !== 'capture') return { st: s, fx };
      const i = s.points.length;
      const calibPts =
        s.room && s.room.calib && Array.isArray(s.room.calib.points) ? s.room.calib.points : [];
      const cp = calibPts[i];
      const label = cp && typeof cp.label === 'string' ? cp.label : '';
      s.points.push({ pos: pos.slice(), label, orig: pos.slice() });
      s.samples = [];
      fx.push({ fx: 'marker', i, pos: pos.slice() });
      // the second point of a room with more stored points offers the approximate alignment (once per run)
      if (s.points.length === 2 && need > 2 && !s.approxAsked) {
        askApprox(s, fx, calibPts);
        return { st: s, fx };
      }
      // the capture of the last stored point solves by itself (the Done solve)
      if (s.points.length === need) {
        if (!solveAlign(s, fx))
          fx.push({ fx: 'toast', text: 'All ' + need + ' points touched: press Done' });
      }
      return { st: s, fx };
    }

    if (s.mode === 'check') {
      if (s.points.length >= 1) return { st: s, fx };
      const target = s.checkTarget;
      const errCm = target ? dist3(pos, target) * 100 : 0;
      if (errCm >= ROOM.checkCm) {
        const name =
          s.room && typeof s.room.name === 'string' && s.room.name ? s.room.name : 'this room';
        const text =
          errCm > ROOM.notRoomCm
            ? `This does not look like ${name}: align it or pick another room`
            : `Off by ${errCm.toFixed(1)} cm`;
        fx.push({ fx: 'toast', text });
        s.samples = [];
        return { st: s, fx };
      }
      s.points.push({ pos: pos.slice(), label: s.labels[0] || '' });
      s.samples = [];
      fx.push({ fx: 'marker', i: 0, pos: pos.slice() });
      const T = clone(s.checkT || IDENTITY);
      const res = { T, residualCm: errCm, quality: quality(errCm), floorDyCm: 0 };
      s.result = { ...res, strategy: 'stage+check' };
      s.stage = 'result';
      fx.push({ fx: 'result', T, residualCm: errCm, quality: res.quality, floorDyCm: 0 });
      return { st: s, fx };
    }

    if (s.mode === 'remark') {
      if (s.points.length >= 1) return { st: s, fx };
      s.points.push({ pos: pos.slice(), label: '' });
      s.samples = [];
      fx.push({ fx: 'marker', i: 0, pos: pos.slice() });
      const T = clone(s.checkT || IDENTITY);
      const rp = apply(invert(T), pos);
      s.roomPts = [rp];
      s.result = { T, residualCm: null, quality: null, floorDyCm: 0, roomPts: [rp] };
      s.stage = 'result';
      fx.push({ fx: 'result', T, residualCm: null, quality: null, floorDyCm: 0, roomPts: [rp] });
      return { st: s, fx };
    }
    return { st: s, fx };
  }

  // ---- edit placed points: select, re-place (here, or from afar: `pos`), nudge, delete, undo; the room frame is
  // solved again after every edit once the wizard has a result (the residual updates; a create-mode room saves its new points)
  // rename a point, mark it for the frame or as a named reference point
  if (t === 'name') {
    const i = Number.isInteger(e.i) ? e.i : s.editI;
    const text = cleanName(e.text);
    if (!Number.isInteger(i) || !s.points[i] || !text) return { st: s, fx };
    s.points[i].label = text;
    fx.push({
      fx: 'points',
      points: s.points.map((p, k) => ({ i: k, pos: p.pos.slice(), label: p.label || '' })),
    });
    resolveEdited(s, fx);
    return { st: s, fx };
  }
  if (t === 'edit-use') {
    const i = Number.isInteger(e.i) ? e.i : s.editI;
    if (!Number.isInteger(i) || !s.points[i] || s.mode !== 'create') return { st: s, fx };
    pushUndo(s);
    s.points[i].use = !!e.use;
    resolveEdited(s, fx);
    return { st: s, fx };
  }
  if (t === 'edit') {
    s.editI = Number.isInteger(e.i) && s.points[e.i] ? e.i : null;
    if (s.replaceI !== s.editI) s.replaceI = null;
    return { st: s, fx };
  }
  // arm (or disarm, i null) a one-shot re-place of point i by the next capture
  if (t === 'edit-arm') {
    s.replaceI = Number.isInteger(e.i) && s.points[e.i] ? e.i : null;
    if (s.replaceI != null) s.editI = s.replaceI;
    return { st: s, fx };
  }
  if (t === 'edit-place') {
    const i = Number.isInteger(e.i) ? e.i : s.editI;
    if (
      s.mode === 'align' &&
      s.approx &&
      s.approx.phase === 'on' &&
      Number.isInteger(i) &&
      i >= 2 &&
      Array.isArray(e.pos) &&
      e.pos.length === 3 &&
      e.pos.every(fin)
    ) {
      // a ghost released at its real spot is only MOVED (a draft); the Confirm press takes it into the solve. A
      // confirmed one moved again goes back to a draft (and out of the solve) until it is confirmed again
      const a = s.approx;
      if (a.conf[i]) {
        delete a.conf[i];
        a.order = a.order.filter((k) => k !== i);
        resolveApprox(s);
        if (s.stage === 'result') resolveEdited(s, fx);
      }
      a.draft[i] = e.pos.map(r4);
      a.cur = i;
      emitApprox(s, fx);
      return { st: s, fx };
    }
    if (!Number.isInteger(i) || !s.points[i]) return { st: s, fx };
    const pos =
      Array.isArray(e.pos) && e.pos.length === 3 && e.pos.every(fin)
        ? e.pos.slice()
        : steadyPoint(s.samples, fin(Number(e.now)) ? Number(e.now) : s.now);
    if (!pos) {
      fx.push({ fx: 'toast', text: 'Hold still' });
      return { st: s, fx };
    }
    return editPlace(s, i, pos, fx);
  }
  if (t === 'edit-nudge') {
    const i = Number.isInteger(e.i) ? e.i : s.editI;
    const d = Array.isArray(e.d) && e.d.length === 3 && e.d.every(fin) ? e.d : null;
    if (
      s.mode === 'align' &&
      s.approx &&
      s.approx.phase === 'on' &&
      Number.isInteger(i) &&
      s.approx.conf[i] &&
      d
    ) {
      confirmApprox(
        s,
        i,
        s.approx.conf[i].map((v, k) => r4(v + d[k])),
        fx,
        true,
      ); // a confirmed ghost nudged by hand
      return { st: s, fx };
    }
    if (!Number.isInteger(i) || !s.points[i] || !d) return { st: s, fx };
    return editPlace(
      s,
      i,
      s.points[i].pos.map((v, k) => v + d[k]),
      fx,
    );
  }
  if (t === 'edit-delete') {
    const i = Number.isInteger(e.i) ? e.i : s.editI;
    if (
      s.mode === 'align' &&
      s.approx &&
      s.approx.phase === 'on' &&
      Number.isInteger(i) &&
      s.approx.conf[i]
    ) {
      if (s.approx.learnS) delete s.approx.learnS[i];
      delete s.approx.conf[i]; // a confirmed ghost goes back to its predicted spot (and out of the solve)
      s.approx.order = s.approx.order.filter((k) => k !== i);
      resolveApprox(s);
      if (s.stage === 'result') resolveEdited(s, fx);
      emitApprox(s, fx);
      return { st: s, fx };
    }
    if (!Number.isInteger(i) || !s.points[i]) return { st: s, fx };
    pushUndo(s);
    s.points.splice(i, 1);
    s.editI = null;
    fx.push({
      fx: 'points',
      points: s.points.map((p, k) => ({ i: k, pos: p.pos.slice(), label: p.label || '' })),
    });
    resolveEdited(s, fx);
    return { st: s, fx };
  }
  if (t === 'edit-undo') {
    const prev = Array.isArray(s.editUndo) && s.editUndo.length ? s.editUndo.pop() : null;
    if (!prev) return { st: s, fx };
    s.points = prev;
    fx.push({
      fx: 'points',
      points: s.points.map((p, k) => ({ i: k, pos: p.pos.slice(), label: p.label || '' })),
    });
    resolveEdited(s, fx);
    return { st: s, fx };
  }

  // ---- approximate alignment from two points (align mode, room with more than two stored points)
  if (
    t === 'approx-yes' ||
    t === 'approx-no' ||
    t === 'approx-confirm' ||
    t === 'approx-confirm-cur' ||
    t === 'approx-accept'
  ) {
    if (s.mode !== 'align' || !s.approx || s.closed) return { st: s, fx };
    if (t === 'approx-no') {
      if (s.approx.phase === 'ask') declineApprox(s, fx);
      return { st: s, fx };
    }
    if (t === 'approx-yes') {
      if (s.approx.phase !== 'ask') return { st: s, fx };
      s.approx = { ...s.approx, phase: 'on', conf: {}, draft: {}, order: [], cur: null };
      emitApprox(s, fx);
      return { st: s, fx };
    }
    if (s.approx.phase !== 'on') return { st: s, fx };
    if (t === 'approx-confirm') {
      const i = Number.isInteger(e.i) ? e.i : -1;
      const pos =
        Array.isArray(e.pos) && e.pos.length === 3 && e.pos.every(fin) ? e.pos.map(r4) : null;
      if (i < 2 || i >= (s.need || 0) || !pos) return { st: s, fx };
      confirmApprox(s, i, pos, fx, true);
      return { st: s, fx };
    }
    if (t === 'approx-confirm-cur') {
      // the Confirm button: the point being placed (its moved ghost, else where it is predicted) enters the solve, the
      // frame is solved again from every confirmed point so the remaining ghosts move, and after the last one the final alignment runs
      const g = approxPreds(s).find((x) => x.i === approxCur(s));
      if (!g) return { st: s, fx };
      confirmApprox(s, g.i, g.pos, fx, !!g.moved);
      if (!approxPreds(s).length && !solveAlign(s, fx))
        fx.push({ fx: 'toast', text: 'Touch at least 2 points' });
      return { st: s, fx };
    }
    // 'Accept predicted points' (explicit): every point not nudged yet counts where it was predicted, then the usual solve
    for (const g of approxPreds(s)) if (!s.approx.conf[g.i]) confirmApprox(s, g.i, g.pos, fx);
    if (!solveAlign(s, fx)) fx.push({ fx: 'toast', text: 'Touch at least 2 points' });
    return { st: s, fx };
  }

  if (t === 'undo') {
    if (
      s.mode === 'align' &&
      s.approx &&
      s.approx.phase === 'on' &&
      Object.keys(s.approx.draft).length
    ) {
      delete s.approx.draft[
        s.approx.draft[s.approx.cur]
          ? s.approx.cur
          : Math.max(...Object.keys(s.approx.draft).map(Number))
      ]; // a moved ghost goes back to its prediction
      emitApprox(s, fx);
      return { st: s, fx };
    }
    if (
      s.mode === 'align' &&
      s.approx &&
      s.approx.phase === 'on' &&
      Object.keys(s.approx.conf).length
    ) {
      // the last confirmed ghost goes back to its predicted spot
      const k = s.approx.order.length
        ? s.approx.order[s.approx.order.length - 1]
        : Math.max(...Object.keys(s.approx.conf).map(Number));
      delete s.approx.conf[k];
      if (s.approx.learnS) delete s.approx.learnS[k];
      s.approx.order = s.approx.order.filter((x) => x !== k);
      resolveApprox(s);
      if (s.stage === 'result') {
        s.stage = 'capture';
        s.result = null;
        s.roomPts = null;
        s.acceptArmed = false;
      }
      emitApprox(s, fx);
      return { st: s, fx };
    }
    if (s.mode === 'align' && s.approx && s.points.length <= 2) {
      s.approx = null;
      s.approxAsked = false;
      fx.push({ fx: 'approx', phase: 'off', ghosts: [] });
    }
    if (s.points.length > 0) s.points.pop();
    if (s.stage === 'result') {
      s.stage = 'capture';
      s.result = null;
      s.roomPts = null;
      s.acceptArmed = false;
    }
    return { st: s, fx };
  }

  if (t === 'done') {
    if (s.closed || s.stage !== 'capture') return { st: s, fx };
    if (s.mode === 'create') {
      const pts = s.points.map((p) => p.pos);
      const use = s.points.map((p, i) =>
        typeof p.use === 'boolean' ? p.use : i < NAMED.useDefault,
      );
      // a preset may be a close-together set: only the server's 0.2 m between frame points applies, not the wide-frame rules
      const cp = s.presetCap
        ? presetCheck(pts.filter((p, i) => use[i]))
        : checkPoints(pts.filter((p, i) => use[i]));
      if (cp) {
        const text =
          cp === 'too-few'
            ? 'Touch at least 2 points'
            : cp === 'too-close'
              ? 'Points are too close'
              : 'Points are in a line';
        fx.push({ fx: 'toast', text });
        return { st: s, fx };
      }
      const names = uniqueNames(s.points.map((p, i) => p.label || 'Point ' + (i + 1)));
      const created = isoOf(s.now);
      if (s.presetCap) {
        // preset points are the touched points in ROOM coordinates through the aligned frame; nothing is aligned here
        const inv = invert(s.presetCap.T);
        const rpp = pts.map((p) => apply(inv, p).map(r4));
        s.closed = true;
        s.stage = 'done';
        fx.push({
          fx: 'save',
          patch: {
            preset: {
              id: s.presetCap.id,
              append: s.presetCap.append,
              created,
              points: rpp.map((pos, i) => ({ label: names[i], pos, use: use[i] })),
            },
          },
        });
        fx.push({ fx: 'close' });
        return { st: s, fx };
      }
      const T = frameOfUse(pts, use);
      const rp = roomPoints(T, pts).map((p) => p.map(r4));
      const points = rp.map((pos, i) => ({ label: names[i], pos, use: use[i] }));
      const res = { T, residualCm: 0, quality: 'good', floorDyCm: 0, roomPts: rp };
      s.result = { ...res, strategy: 'calib' };
      s.roomPts = rp;
      s.stage = 'result';
      fx.push({ fx: 'result', T, residualCm: 0, quality: 'good', floorDyCm: 0, roomPts: rp });
      fx.push({ fx: 'save', patch: { calib: { points, created } } });
      return { st: s, fx };
    }
    if (s.mode === 'align') {
      if (s.approx && s.approx.phase === 'ask') declineApprox(s, fx);
      if (!solveAlign(s, fx)) {
        const calibPts =
          s.room && s.room.calib && Array.isArray(s.room.calib.points) ? s.room.calib.points : [];
        const use = Array.isArray(s.use) && s.use.length ? s.use : useFlags(calibPts);
        const nUse = s.points.filter((p, i) => use[i]).length,
          allUse = use.filter(Boolean).length;
        const enough = nUse >= 2 && (allUse <= 3 || nUse >= 3);
        fx.push({
          fx: 'toast',
          text: enough
            ? 'Touch at least 2 points'
            : nUse < 2
              ? 'Touch at least 2 points'
              : 'Touch 3 points',
        });
      }
      return { st: s, fx };
    }
    return { st: s, fx };
  }

  if (t === 'accept') {
    if (s.closed || s.stage !== 'result') return { st: s, fx };
    const res = s.result || {};
    if (res.quality === 'poor' && !s.acceptArmed) {
      s.acceptArmed = true;
      return { st: s, fx };
    }
    if (s.mode === 'align' && s.approx && s.approx.firstAngle != null) {
      const rr =
        res.residualCm == null || !Number.isFinite(Number(res.residualCm))
          ? 'none'
          : Number(res.residualCm).toFixed(1);
      fx.push({
        fx: 'log',
        text:
          'approx summary: first-ghost angle ' +
          Number(s.approx.firstAngle).toFixed(1) +
          '°, final residual ' +
          rr +
          ' cm',
      });
    }
    if (s.mode === 'remark') {
      s.closed = true;
      s.stage = 'done';
      fx.push({ fx: 'close' });
      return { st: s, fx };
    }
    const now = fin(Number(e.now)) ? Number(e.now) : s.now;
    const aligned = {
      at: isoOf(now),
      strategy: res.strategy || (s.mode === 'check' ? 'stage+check' : 'calib'),
      residual_cm: res.residualCm == null ? null : res.residualCm,
      floor_dy_cm: res.floorDyCm == null ? null : res.floorDyCm,
    };
    const dev =
      typeof e.device === 'string'
        ? e.device
        : s.room && typeof s.room.device === 'string'
          ? s.room.device
          : null;
    if (dev) aligned.device = dev;
    if (Array.isArray(res.tilt)) aligned.tilt = res.tilt.slice(); // the room's tilt prior (absent = level)
    if (s.preset) aligned.preset = s.preset; // which alignment preset produced it (absent = the default)
    let fingerprint;
    if (isObj(e.fingerprint)) fingerprint = clone(e.fingerprint);
    else if (s.room && isObj(s.room.fingerprint)) fingerprint = clone(s.room.fingerprint);
    else fingerprint = { floor_y: null, stage: null, bounds: null };
    s.closed = true;
    s.stage = 'done';
    // the ghosts the user put on their true place teach the next run (only confirmed points that are still confirmed)
    if (s.mode === 'align' && s.approx && s.approx.learnS) {
      const samples = Object.keys(s.approx.learnS)
        .map(Number)
        .filter((k) => s.approx.conf && s.approx.conf[k])
        .sort((x, y) => x - y)
        .map((k) => s.approx.learnS[k]);
      if (samples.length) fx.push({ fx: 'learn', preset: s.preset || null, samples });
    }
    fx.push({ fx: 'save', patch: { aligned, fingerprint } });
    fx.push({ fx: 'close' });
    return { st: s, fx };
  }

  if (t === 'redo') {
    return { st: initial(s.mode, s.room), fx: [] };
  }

  if (t === 'cancel') {
    s.closed = true;
    fx.push({ fx: 'close' });
    return { st: s, fx };
  }

  return { st: s, fx };
}
