// kinetic chat scrolling (pos = units from the end; stick, grab + fling, friction, rubber band). Pure; tests/js/scroll.test.mjs.
export const SCROLL = {
  stickSpeed: 2400,
  stickRate: 10,
  friction: 4,
  spring: 180,
  band: 260,
  vMax: 7000,
  impulse: 1500,
  stop: 6,
  maxH: 1 / 120,
};

export function initial(max = 0) {
  return { pos: 0, vel: 0, max: Math.max(0, Number(max) || 0), grab: null, gv: 0 };
}

const rubber = (x) => SCROLL.band * (1 - Math.exp(-Math.max(0, x) / SCROLL.band)) * 0.55;

export function resize(st, max, grow = 0) {
  const s = { ...st, max: Math.max(0, Number(max) || 0) };
  if (st.pos > 0.5 && grow > 0) s.pos = st.pos + grow;
  if (!s.grab) s.pos = Math.min(s.pos, s.max + 0.0);
  return s;
}

export function step(st, dt, input = {}) {
  const s = { ...st, grab: st.grab ? { ...st.grab } : null };
  const t = Math.max(0, Math.min(0.1, Number(dt) || 0));
  const inp = input || {};
  const stick = Number(inp.stick) || 0;
  const gy = Number.isFinite(inp.grab) ? inp.grab : null;
  if (inp.impulse) {
    s.vel += Math.sign(inp.impulse) * SCROLL.impulse;
  }
  if (gy != null) {
    if (!s.grab) {
      s.grab = { y0: gy, pos0: s.pos, raw: s.pos };
      s.gv = 0;
      s.vel = 0;
    }
    const raw = s.grab.pos0 - (gy - s.grab.y0);
    const prev = s.pos;
    s.grab.raw = raw;
    s.pos = raw < 0 ? -rubber(-raw) : raw > s.max ? s.max + rubber(raw - s.max) : raw;
    if (t > 0) s.gv = s.gv * 0.5 + 0.5 * ((s.pos - prev) / t);
    return s;
  }
  if (s.grab) {
    s.grab = null;
    s.vel = Math.max(-SCROLL.vMax, Math.min(SCROLL.vMax, s.gv));
    s.gv = 0;
  }
  if (!t) return s;
  const n = Math.max(1, Math.ceil(t / SCROLL.maxH - 1e-9)),
    h = t / n;
  const c = 2 * Math.sqrt(SCROLL.spring);
  for (let i = 0; i < n; i++) {
    const over = s.pos < 0 ? s.pos : s.pos > s.max ? s.pos - s.max : 0;
    if (over) {
      s.vel += (-SCROLL.spring * over - c * s.vel) * h;
    } else if (stick) {
      const want = -stick * SCROLL.stickSpeed;
      s.vel += (want - s.vel) * (1 - Math.exp(-SCROLL.stickRate * h));
    } else {
      s.vel *= Math.exp(-SCROLL.friction * h);
    }
    s.vel = Math.max(-SCROLL.vMax, Math.min(SCROLL.vMax, s.vel));
    s.pos += s.vel * h;
    if (stick && !over && (s.pos < 0 || s.pos > s.max)) {
      s.pos = Math.max(0, Math.min(s.max, s.pos));
      s.vel = 0;
    }
  }
  const inside = s.pos >= -0.5 && s.pos <= s.max + 0.5;
  if (inside && !stick && Math.abs(s.vel) < SCROLL.stop) {
    s.vel = 0;
    if (s.pos < 0.5 && s.pos > -0.5) s.pos = 0;
    if (Math.abs(s.pos - s.max) < 0.5) s.pos = s.max;
  }
  return s;
}

export const moving = (st) =>
  !!(st && (st.grab || Math.abs(st.vel) > 0 || st.pos < 0 || st.pos > st.max));
