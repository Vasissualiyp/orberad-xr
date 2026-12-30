import {
  ROOM,
  ROOM_TIP_DEFAULT,
  ROOM_TIP_FWD,
  clone,
  dist3,
  fin,
  isObj,
  posOf,
  qNorm,
} from './room.js';
import { hasRoomPlaces, isRoomSpace, toLocal, toRoom } from './solve.js';
import { adoptTable } from '../tuning/tune.js';

export function resolveLayout(layout, ctx) {
  if (!isObj(layout)) return layout;
  if (!hasRoomPlaces(layout)) return layout;
  const c = ctx || {};
  const rid = c.rid == null ? null : c.rid;
  const T = c.T || null;
  const view = c.view;
  const out = clone(layout);
  const convert = (pl) => (rid != null && pl.space.room === rid && T ? toLocal(pl, T, view) : null);

  if (isObj(out.groups)) {
    for (const k of Object.keys(out.groups)) {
      const pl = out.groups[k];
      if (!pl || !isRoomSpace(pl.space)) continue;
      const conv = convert(pl);
      if (conv) out.groups[k] = conv;
      else delete out.groups[k];
    }
  }
  if (Array.isArray(out.panels)) {
    for (const p of out.panels) {
      if (!p || !p.place || !isRoomSpace(p.place.space)) continue;
      const conv = convert(p.place);
      if (conv) p.place = conv;
      else delete p.place;
    }
  }
  if (isObj(out.pulled)) {
    for (const k of Object.keys(out.pulled)) {
      const pl = out.pulled[k];
      if (!pl || !isRoomSpace(pl.space)) continue;
      const conv = convert(pl);
      if (conv) out.pulled[k] = conv;
      else delete out.pulled[k];
    }
  }
  return out;
}

export function pinPlace(place, ctx, kind) {
  const c = ctx || {};
  if (!place || !c.rid || !c.T || !c.pin) return place;
  if (isRoomSpace(place.space)) return place;
  const pin = effectivePin(c.pin);
  const on =
    kind === 'chat' ? pin.chats : kind === 'group' ? pin.groups : kind === 'ui' ? pin.ui : false;
  if (!on) return place;
  return toRoom(place, c.T, c.view, c.rid);
}

// a room whose pin.set is not true is pinned for everything (chats, groups, ui on); a toggle writes set: true so an
// explicit off is kept. No room / missing pin behaves as the pinned default with set false.
export function effectivePin(pin) {
  if (!isObj(pin) || pin.set !== true) return { chats: true, groups: true, ui: true, set: false };
  return { chats: !!pin.chats, groups: !!pin.groups, ui: pin.ui !== false, set: true };
}

// the launch prompt follows the wrist (never pinned to the room, never restored from a saved place)
export const UI_SKIP = new Set(['exit', 'confirm', 'newgroup', 'room-prompt']);

// the place of a UI panel in room coordinates (uiToRoom) and back to local (uiToLocal); no `space` key.
const okPlace = (p) =>
  isObj(p) && okV3(p.pos) && Array.isArray(p.rot) && p.rot.length === 4 && p.rot.every(fin);

export function uiToRoom(place, w, T, view) {
  if (!okPlace(place)) return null;
  const r = toRoom(place, T, view, 'ui');
  const out = { pos: r.pos, rot: r.rot };
  const ww = Number(w);
  if (fin(ww) && ww > 0) out.w = ww;
  return out;
}

export function uiToLocal(entry, T, view) {
  if (!okPlace(entry)) return null;
  const r = toLocal(entry, T, view);
  if (!r) return null;
  const out = { pos: r.pos, rot: r.rot };
  const ww = Number(entry.w);
  if (fin(ww) && ww > 0) out.w = ww;
  return out;
}

export function snapFloor(pos, kind, bottom) {
  const p = Array.isArray(pos) ? pos : posOf(pos);
  const b = fin(Number(bottom)) ? Number(bottom) : 0;
  const bottomY = (Number(p[1]) || 0) - b;
  const always = kind === 'grid' || kind === 'pillar';
  if (!always && Math.abs(bottomY) > 0.1 + 1e-12) return p.slice();
  const y = Object.is(b, -0) ? 0 : b;
  return [p[0], y, p[2]];
}

export function nextNumber(objects) {
  const used = new Set();
  for (const o of Array.isArray(objects) ? objects : []) {
    if (!o) continue;
    const n = Number(o.n);
    if (Number.isInteger(n) && n >= 1 && n <= 99) used.add(n);
  }
  for (let i = 1; i <= 99; i++) if (!used.has(i)) return i;
  return null;
}

export function steadyPoint(samples, now) {
  const n = Number(now);
  if (!fin(n)) return null;
  const list = (Array.isArray(samples) ? samples : [])
    .map((s) => ({ t: Number(s && s.t), pos: s && s.pos }))
    .filter(
      (s) =>
        fin(s.t) &&
        Array.isArray(s.pos) &&
        s.pos.length === 3 &&
        s.pos.every(fin) &&
        s.t <= n + 1e-9,
    )
    .sort((a, b) => a.t - b.t);
  if (list.length < 3) return null;
  if (n - list[list.length - 1].t > ROOM.steadyStaleMs + 1e-9) return null;
  const end = n - ROOM.pressLagMs;
  const start = end - ROOM.steadyMs;
  const win = list.filter((s) => s.t >= start - 1e-9 && s.t <= end + 1e-9);
  if (win.length < 3) return null;
  if (win[0].t > start + ROOM.steadyCoverMs + 1e-9) return null;
  if (win[win.length - 1].t < end - ROOM.steadyCoverMs - 1e-9) return null;
  const mean = (ps) => {
    const sum = [0, 0, 0];
    for (const s of ps) for (let k = 0; k < 3; k++) sum[k] += s.pos[k];
    return sum.map((v) => v / ps.length);
  };
  const m = mean(win);
  for (const s of win) if (dist3(s.pos, m) > ROOM.steadySpread + 1e-12) return null;
  const third = Math.max(1, Math.floor(win.length / 3));
  const a = win.slice(0, third),
    b = win.slice(win.length - third);
  const ta = a.reduce((x, s) => x + s.t, 0) / a.length;
  const tb = b.reduce((x, s) => x + s.t, 0) / b.length;
  if (tb > ta) {
    const speed = dist3(mean(a), mean(b)) / ((tb - ta) / 1000);
    if (speed > ROOM.steadySpeed + 1e-12) return null;
  }
  return m.map((v) => {
    const r = Number(v.toFixed(9));
    return Object.is(r, -0) ? 0 : r;
  });
}

const STATUS_COLOUR = {
  anchored: '#3ecf6e',
  calibrated: '#4aa3ff',
  stage: '#ffb020',
  'needs-check': '#ffb020',
  unaligned: '#8b93a3',
};

const TEXT_CODE = {
  anchored: 'anchored',
  '⚓ anchored': 'anchored',
  calibrated: 'calibrated',
  '◎ calibrated': 'calibrated',
  stage: 'stage',
  '△ stage, unverified': 'stage',
  check: 'needs-check',
  'needs-check': 'needs-check',
  '! check': 'needs-check',
  unaligned: 'unaligned',
  '○ not aligned': 'unaligned',
};

function statusResult(code, residualCm, approx) {
  if (code === 'anchored')
    return { code: 'anchored', colour: STATUS_COLOUR.anchored, text: '⚓ anchored' };
  if (code === 'stage')
    return { code: 'stage', colour: STATUS_COLOUR.stage, text: '△ stage, unverified' };
  if (code === 'needs-check')
    return { code: 'needs-check', colour: STATUS_COLOUR['needs-check'], text: '! check' };
  if (code === 'calibrated') {
    const r = fin(residualCm) ? Number(residualCm) : null;
    // a provisional two-point alignment (aligned.approx) says so until the user finishes
    if (approx)
      return {
        code: 'calibrated',
        colour: STATUS_COLOUR.calibrated,
        text: '◎ approximate · refine',
        approx: true,
      };
    return {
      code: 'calibrated',
      colour: STATUS_COLOUR.calibrated,
      text: r == null ? '◎ calibrated' : `◎ calibrated ${r.toFixed(1)} cm`,
    };
  }
  return { code: 'unaligned', colour: STATUS_COLOUR.unaligned, text: '○ not aligned' };
}

export function statusOf(room, sess) {
  let s = sess;
  if (typeof s === 'string') s = { code: s };
  if (!isObj(s)) s = {};
  let hint =
    s.code != null ? s.code : s.status != null ? s.status : s.state != null ? s.state : null;
  if (typeof hint === 'string' && TEXT_CODE[hint]) hint = TEXT_CODE[hint];
  const needsCheck = !!(s.needsCheck || s.needs_check || s.reset || hint === 'needs-check');
  const hasT = Object.prototype.hasOwnProperty.call(s, 'T');
  if (hint === 'unaligned' || (hasT && s.T == null)) return statusResult('unaligned');
  if (needsCheck) return statusResult('needs-check');
  let strategy = s.strategy != null ? s.strategy : s.aligned && s.aligned.strategy;
  if (strategy == null && hint) strategy = hint;
  if (strategy === 'anchor' || strategy === 'anchored' || hint === 'anchored')
    return statusResult('anchored');
  if (strategy === 'stage') return statusResult('stage');
  if (
    strategy === 'calib' ||
    strategy === 'calibrated' ||
    strategy === 'stage+check' ||
    hint === 'calibrated'
  ) {
    let r = s.residualCm;
    if (!fin(r)) r = s.residual_cm;
    if (!fin(r)) r = s.residual;
    if (!fin(r) && isObj(s.result)) r = s.result.residualCm;
    if (!fin(r) && isObj(s.aligned)) {
      r = fin(s.aligned.residual_cm) ? s.aligned.residual_cm : s.aligned.residualCm;
    }
    if (!fin(r) && room && isObj(room.aligned)) {
      r = fin(room.aligned.residual_cm) ? room.aligned.residual_cm : room.aligned.residualCm;
    }
    const approx = !!(
      s.approx ||
      (isObj(s.aligned) && s.aligned.approx) ||
      (room && isObj(room.aligned) && room.aligned.approx)
    );
    return statusResult('calibrated', r, approx);
  }
  return statusResult('unaligned');
}

// ---- the controller tip -------------------------------------------------------------------------------------
export const okV3 = (v) =>
  Array.isArray(v) &&
  v.length >= 3 &&
  v.slice(0, 3).every((x) => typeof x === 'number' && Number.isFinite(x));

export const unit3 = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : null;
};

// the far end of the controller lies FORWARD of its aim (target-ray) origin. The measured scene
// offset is: beam start = ray origin (0 m), glow marker radius = 0.011 m, no controller mesh is drawn; a tracked controller's
// physical tip is ~6 cm ahead of the aim origin, so the default forward offset is 0.06 m. ROOMTIP.fwd's default is this,
// so the Tuning slider starts here; a pure function applies any forward offset along the pointing direction.
export function tipConfig(T) {
  if (!T || typeof T !== 'object') return { ...ROOM_TIP_DEFAULT };
  const grip = Number(T.grip);
  const fwd = Number(T.fwd);
  return { grip: Number.isFinite(grip) ? grip : 0, fwd: Number.isFinite(fwd) ? fwd : ROOM_TIP_FWD };
}

export function controllerTipForward(origin, dir, fwd = ROOM_TIP_FWD) {
  if (!okV3(origin)) return null;
  const d = okV3(dir) ? unit3(dir) : null;
  const k = Number.isFinite(Number(fwd)) ? Number(fwd) : ROOM_TIP_FWD;
  return d ? [0, 1, 2].map((i) => origin[i] + d[i] * k) : origin.slice(0, 3);
}

// tip pivot calibration. While the physical controller tip rests on one spot p, the target-ray pose
// (R_i, t_i) turns about it: R_i o + t_i = p, with o the tip offset in the controller frame. Least squares over o and p.
export const PIVOT = { minSamples: 30, minSpreadDeg: 30, maxRmsCm: 1.0, seconds: 4 };

adoptTable('PIVOT', PIVOT); // the Tuning rows room.pivot* reach this table

export const TIPCAL = { left: null, right: null };

export const quatMat = (q) => {
  const [x, y, z, w] = qNorm(q);
  const xx = x * x,
    yy = y * y,
    zz = z * z,
    xy = x * y,
    xz = x * z,
    yz = y * z,
    wx = w * x,
    wy = w * y,
    wz = w * z;
  return [
    [1 - 2 * (yy + zz), 2 * (xy - wz), 2 * (xz + wy)],
    [2 * (xy + wz), 1 - 2 * (xx + zz), 2 * (yz - wx)],
    [2 * (xz - wy), 2 * (yz + wx), 1 - 2 * (xx + yy)],
  ];
};

export const quatAngleDeg = (a, b) => {
  const qa = qNorm(a),
    qb = qNorm(b);
  let d = Math.abs(qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3]);
  d = Math.max(-1, Math.min(1, d));
  return (2 * Math.acos(d) * 180) / Math.PI;
};
