import { MOTION } from './theme.js';

// [intensity 0..1, ms] per event; `refuse` = [intensity, ms, pulses] (pulses 60 ms apart)
export const HAPTIC = {
  hover: [0.08, 8],
  press: [0.3, 15],
  detent: [0.12, 6],
  arm: [0.5, 30],
  confirm: [0.6, 40],
  refuse: [0.2, 10, 2],
};

export const REFUSE_GAP = 60;

export const HOVER_MIN_MS = 80; // at most one hover pulse per hand per 80 ms

// the Tuning page "Feel" (tune.js UIFB rows, tuning.py TUNING): haptics 0/1, haptic gain 0.25-2, sound 0/1 (default off)
export const UIFB = { haptics: 1, haptic: 1, sound: 0 };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const EVENTS = Object.keys(HAPTIC);

// ev {t, hand, disabled} -> [{hand, v, ms, at}] ([] = nothing). A hover on a disabled control is silent; a press on one is a refuse.
export function decide(ev, prefs = UIFB) {
  if (!ev || typeof ev !== 'object' || !prefs || !prefs.haptics) return [];
  const hand = ev.hand;
  if (!hand || hand === 'mouse') return [];
  let t = ev.t;
  if (!EVENTS.includes(t)) return [];
  if (ev.disabled) {
    if (t === 'hover') return [];
    if (t === 'press') t = 'refuse';
  }
  const [v0, ms, pulses = 1] = HAPTIC[t];
  const gain = Number.isFinite(Number(prefs.haptic)) ? clamp(Number(prefs.haptic), 0.25, 2) : 1;
  const v = Math.round(clamp(v0 * gain, 0, 1) * 1000) / 1000;
  return Array.from({ length: pulses }, (_, i) => ({ hand, v, ms, at: i * REFUSE_GAP }));
}

// the click of one event (WebAudio sine, <= 40 ms, gain 0.05) or null; only when prefs.sound
export const SOUND = {
  hover: [1500, 12],
  press: [880, 28],
  detent: [1200, 14],
  arm: [520, 40],
  confirm: [1040, 40],
  refuse: [220, 40],
};

export function soundFor(ev, prefs = UIFB) {
  if (!prefs || !prefs.sound || !ev || ev.t === 'hover') return null;
  let t = ev.t;
  if (ev.disabled && t === 'press') t = 'refuse';
  const s = SOUND[t];
  return s ? { freq: s[0], ms: Math.min(40, s[1]), gain: 0.05 } : null;
}

// { emit(ev), stats() }: `haptic(hand, v, ms)` and `audio({freq, ms, gain})` are the host's; `now()` its clock (ms); `prefs` read live (the Tuning table)
export function createFeedback({
  haptic,
  audio,
  now = () => Date.now(),
  prefs = UIFB,
  schedule = (fn, ms) => setTimeout(fn, ms),
} = {}) {
  const lastHover = {};
  const st = { haptics: 0, sounds: 0, byType: {}, rateLimited: 0 };
  return {
    emit(ev) {
      if (!ev || !EVENTS.includes(ev.t)) return 0;
      const hand = ev.hand || 'mouse',
        t = now();
      if (ev.t === 'hover') {
        if (t - (lastHover[hand] == null ? -1e9 : lastHover[hand]) < HOVER_MIN_MS) {
          st.rateLimited++;
          return 0;
        }
        lastHover[hand] = t;
      }
      let n = 0;
      if (typeof haptic === 'function') {
        for (const p of decide(ev, prefs)) {
          const go = () => {
            try {
              haptic(p.hand, p.v, p.ms);
            } catch {
              /* no actuator */
            }
          };
          if (p.at > 0) schedule(go, p.at);
          else go();
          n++;
          st.haptics++;
        }
      }
      const snd = typeof audio === 'function' ? soundFor(ev, prefs) : null;
      if (snd) {
        try {
          audio(snd);
          st.sounds++;
        } catch {
          /* no audio */
        }
      }
      if (n) st.byType[ev.t] = (st.byType[ev.t] || 0) + 1;
      return n;
    },
    stats: () => ({ ...st, byType: { ...st.byType } }),
  };
}

// a WebAudio click for `soundFor`'s answer (the host passes it as `audio`); lazy context, never throws
export function webAudio(
  AC = typeof globalThis !== 'undefined'
    ? globalThis.AudioContext || globalThis.webkitAudioContext
    : null,
) {
  let ctx = null;
  return ({ freq, ms, gain }) => {
    if (!AC) return;
    if (!ctx) ctx = new AC();
    const o = ctx.createOscillator(),
      g = ctx.createGain(),
      t = ctx.currentTime;
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g);
    g.connect(ctx.destination);
    o.start(t);
    o.stop(t + ms / 1000 + 0.01);
  };
}

// ---- the motion math of the overlay quads ------------------------------------------------------------------------------------------------
export const easeOut = (x) => 1 - (1 - clamp(x, 0, 1)) ** 3;

// 0..1 progress of a transition started at t0 lasting `ms` (0 ms = already there)
export const progressAt = (t0, now, ms) => (ms > 0 ? clamp((now - t0) / ms, 0, 1) : 1);

// the knob of a switch card (the same geometry panel.js paints): x of its centre for state `on`, and its radius
export function knobGeom(box, on) {
  const tw = Math.round(box.h * 1.4),
    th = Math.round(box.h * 0.6),
    tx = box.x + box.w - 24 - tw,
    ty = box.y + (box.h - th) / 2,
    kr = th / 2 - 6;
  return { x: on ? tx + tw - th / 2 : tx + th / 2, y: ty + th / 2, r: kr };
}

// where the sliding knob is at `now` when it left the old state at t0
export function knobAt(box, from, to, t0, now, ms = MOTION.knob) {
  const a = knobGeom(box, from),
    b = knobGeom(box, to),
    k = easeOut(progressAt(t0, now, ms));
  return { x: a.x + (b.x - a.x) * k, y: a.y, r: a.r, k, done: k >= 1 };
}

// the busy shimmer: the [x0, x1] window (0..1 of the control's width) at `now`; a 35 % wide band sweeping once per `ms`
export function shimmerWin(now, ms = MOTION.shimmer, band = 0.35) {
  const f = (((now % ms) + ms) % ms) / ms,
    x0 = f * (1 + band) - band;
  return [x0, x0 + band];
}

// the draining ring of an armed control: 1 at the arm, 0 at `until`
export const armLeft = (until, now, ms = MOTION.arm) =>
  clamp((until - now) / Math.max(1, ms), 0, 1);

// the opacity of the hover glow `ms` after it started (the fade-in); motion off = 1
export const hoverK = (t0, now, motion = true, ms = MOTION.hoverIn) =>
  motion ? progressAt(t0, now, ms) : 1;

// the tooltip appears after `delay` ms of hover on a control that has one
export const tipDue = (since, now, delay = MOTION.tipDelay) =>
  since != null && now - since >= delay;
