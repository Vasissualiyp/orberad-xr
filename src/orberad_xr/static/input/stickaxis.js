// Stick grammar of a held room object. Pure: no DOM, no clock, no THREE.
// The thumbstick is split into four sectors by the two diagonals; a dead zone of +-deadDeg around each diagonal does nothing, so a
// push never moves AND turns an object. forward / back = distance along the grab ray, left / right = yaw (objects that may turn).
// A sector sticks (hysteresis `hystDeg`) so a push near a boundary does not flicker, and so does the magnitude threshold (`magOn` to
// start, `magOff` to stop). Stick y < 0 is forward (the browser's gamepad convention, like rooms/tip.js farStick). tests/js/stickaxis.test.mjs.
export const STICKAX = {
  deadDeg: 15,
  hystDeg: 3,
  magOn: 0.35,
  magOff: 0.2,
  distMPerS: 1.2,
  rotDegPerS: 90,
};

const num = (x, d = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : d);

const RAD = 180 / Math.PI;

// the sector of a stick position, `prev` = the sector it was in ('fwd'|'back'|'left'|'right'|null); null inside a dead zone or below
// the magnitude threshold
export function sector(x, y, prev = null, P = STICKAX) {
  const xx = num(x),
    yy = num(y);
  const mag = Math.hypot(xx, yy);
  const on = prev ? num(P.magOff, STICKAX.magOff) : num(P.magOn, STICKAX.magOn);
  if (!(mag >= on) || mag < 1e-9) return null;
  const a = Math.atan2(xx, -yy) * RAD; // 0 = forward, +90 = right, +-180 = back
  const dead = Math.max(0, Math.min(44, num(P.deadDeg, STICKAX.deadDeg)));
  const hyst = Math.max(0, num(P.hystDeg, STICKAX.hystDeg));
  const centres = { fwd: 0, right: 90, back: 180, left: -90 };
  const half = (s) => 45 - Math.max(0, dead - (s === prev ? hyst : 0));
  const diff = (s) => {
    let d = Math.abs(a - centres[s]) % 360;
    if (d > 180) d = 360 - d;
    return d;
  };
  let best = null;
  for (const s of Object.keys(centres))
    if (diff(s) <= half(s)) {
      if (!best || diff(s) < diff(best)) best = s;
    }
  return best;
}

// one stick event of a held object -> {st, dist, yaw}: metres to move along the grab ray (+ = away) and radians of yaw (the codebase's yaw: positive = counter-clockwise seen from above, so
// a stick to the right is positive: the object's near side, the one facing the user, moves toward the user's right). st = {sector}. canRotate false (objects that never turn): left / right does nothing.
export function stickStep(st, ev, { canRotate = true, P = STICKAX } = {}) {
  const prev = st && st.sector ? st.sector : null;
  const s = sector(ev && ev.x, ev && ev.y, prev, P);
  const dt = Math.max(0, Math.min(0.25, num(ev && ev.dt, 0)));
  const mag = Math.min(1, Math.hypot(num(ev && ev.x), num(ev && ev.y)));
  const out = { st: { sector: s }, dist: 0, yaw: 0 };
  if (!s) return out;
  if (s === 'fwd' || s === 'back')
    out.dist = (s === 'fwd' ? 1 : -1) * num(P.distMPerS, STICKAX.distMPerS) * mag * dt;
  else if (canRotate)
    out.yaw = (((s === 'right' ? 1 : -1) * num(P.rotDegPerS, STICKAX.rotDegPerS)) / RAD) * mag * dt;
  return out;
}

// one stick event of a hand holding a sphere -> {st, y, yaw}. y is the stick's forward / back push for the distance
// rule that was already there (pushPull / rigid push), kept ONLY in the forward / back sectors; yaw (radians, the codebase's
// sign) comes only from the left / right sectors; a diagonal gives neither, so a sphere never moves and turns in one push.
export function sphereStick(st, ev, P = STICKAX) {
  const r = stickStep(st, ev, { canRotate: true, P });
  const s = r.st.sector;
  return { st: r.st, y: s === 'fwd' || s === 'back' ? num(ev && ev.y) : 0, yaw: r.yaw };
}
