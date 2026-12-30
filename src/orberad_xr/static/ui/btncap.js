import * as T from './theme.js';
import { page } from './ui.js';

export const CAP = {
  ms: 30000, // auto-exit
  maxLines: 80, // lines kept for the report (the Debug log keeps its own)
  reportChars: 2000,
}; // not frozen: Debug > Tuning > Buttons writes cap.ms

// xr-standard indices (oculus-touch / the headset through SteamVR): a guess for the log only, never a binding
const GUESS = {
  0: 'trigger',
  1: 'grip',
  2: 'touchpad',
  3: 'stick click',
  4: { right: 'A', left: 'X' },
  5: { right: 'B', left: 'Y' },
  6: 'thumbrest / menu?',
  7: 'menu?',
  8: 'system?',
  12: 'D-pad up',
  13: 'D-pad down',
  14: 'D-pad left',
  15: 'D-pad right',
};

export function nameGuess(hand, src) {
  if (src && typeof src === 'object' && src.dpad) return 'D-pad ' + String(src.dpad) + ' (axes)';
  const b = src && typeof src === 'object' ? src.b : src;
  const g = GUESS[b];
  if (g == null) return '?';
  if (typeof g === 'object') return g[hand === 'left' ? 'left' : 'right'] || '?';
  return g;
}

const L = (hand) => (hand === 'right' ? 'R' : hand === 'left' ? 'L' : String(hand || '?'));

export function capOff() {
  return { on: false, t0: 0, until: 0, n: 0, down: { left: {}, right: {} }, lines: [], why: '' };
}

export function capStart(now, P = CAP) {
  const t = Number(now) || 0;
  return {
    on: true,
    t0: t,
    until: t + (Number(P.ms) || CAP.ms),
    n: 0,
    down: { left: {}, right: {} },
    lines: ['cap start (' + Math.round((Number(P.ms) || CAP.ms) / 1000) + ' s, log only)'],
    why: '',
  };
}

const push = (st, line, P) => {
  st.lines.push(line);
  const m = Number(P.maxLines) || CAP.maxLines;
  while (st.lines.length > m) st.lines.shift();
};

// one controller read: `down` = the indices pressed now (Set or array), `dpad` = 'up'|'down'|'left'|'right'|null (axes D-pad).
// Returns {st, lines} (lines = the new log lines of this read). Edges only; nothing is fired.
export function capStep(st0, hand, down, dpad, now, P = CAP) {
  if (!st0 || !st0.on) return { st: st0 || capOff(), lines: [] };
  const st = {
    ...st0,
    down: { left: { ...(st0.down.left || {}) }, right: { ...(st0.down.right || {}) } },
    lines: st0.lines.slice(),
  };
  const hk = hand === 'left' ? 'left' : 'right';
  const was = st.down[hk];
  const t = Number(now) || 0;
  const nowSet = new Set(
    Array.from(down || [])
      .map(Number)
      .filter(Number.isInteger),
  );
  const keyNow = new Set([...nowSet].map((i) => 'b' + i));
  if (dpad) keyNow.add('d' + dpad);
  const out = [];
  for (const k of keyNow) {
    if (was[k] != null) continue;
    was[k] = t;
    st.n += 1;
    const src = k[0] === 'b' ? { b: Number(k.slice(1)) } : { dpad: k.slice(1) };
    const line =
      'cap ' +
      L(hand) +
      ' ' +
      (src.b != null ? src.b : 'dpad-' + src.dpad) +
      ' down (' +
      nameGuess(hk, src) +
      ')';
    out.push(line);
    push(st, line, P);
  }
  for (const k of Object.keys(was)) {
    if (keyNow.has(k)) continue;
    const ms = Math.max(0, Math.round(t - was[k]));
    delete was[k];
    const src = k[0] === 'b' ? { b: Number(k.slice(1)) } : { dpad: k.slice(1) };
    const line =
      'cap ' +
      L(hand) +
      ' ' +
      (src.b != null ? src.b : 'dpad-' + src.dpad) +
      ' up ' +
      ms +
      ' ms (' +
      nameGuess(hk, src) +
      ')';
    out.push(line);
    push(st, line, P);
  }
  return { st, lines: out };
}

// a trigger press on the panel (the select event) while capturing: logged as such (`onStop` = it was on the Stop button)
export function capSelect(st0, hand, onStop, P = CAP) {
  if (!st0 || !st0.on) return { st: st0 || capOff(), lines: [] };
  const st = { ...st0, lines: st0.lines.slice(), n: st0.n + 1 };
  const line = 'cap ' + L(hand) + ' select (trigger)' + (onStop ? ' on Stop' : ' swallowed');
  push(st, line, P);
  return { st, lines: [line] };
}

export const capLeft = (st, now) =>
  st && st.on ? Math.max(0, Number(st.until) - (Number(now) || 0)) : 0;

// the timer: an expired capture stops by itself
export function capTick(st, now, P = CAP) {
  if (!st || !st.on) return { st, stopped: false, lines: [] };
  if (capLeft(st, now) > 0) return { st, stopped: false, lines: [] };
  return capStop(st, 'timer', now, P);
}

export function capStop(st0, why, now, P = CAP) {
  if (!st0 || !st0.on) return { st: st0 || capOff(), stopped: false, lines: [] };
  const held = [];
  for (const hk of ['left', 'right'])
    for (const k of Object.keys(st0.down[hk] || {}))
      held.push(L(hk) + (k[0] === 'b' ? k.slice(1) : 'dpad-' + k.slice(1)));
  const line =
    'cap stop (' +
    String(why || 'stop') +
    ') after ' +
    Math.round(Math.max(0, (Number(now) || 0) - st0.t0) / 1000) +
    ' s, ' +
    st0.n +
    ' presses' +
    (held.length ? ', still held ' + held.join(' ') : '');
  const st = { ...st0, on: false, why: String(why || 'stop'), lines: st0.lines.slice() };
  push(st, line, P);
  return { st, stopped: true, lines: [line], held };
}

// the indicator's text
export function capText(st, now) {
  if (!st || !st.on) return '';
  return (
    'Capturing buttons (log only) · ' +
    Math.ceil(capLeft(st, now) / 1000) +
    ' s left · ' +
    st.n +
    (st.n === 1 ? ' press' : ' presses')
  );
}

// the report field: the last lines joined, capped
export function capReport(st, P = CAP) {
  const s = (st && Array.isArray(st.lines) ? st.lines : []).join(' | ');
  const m = Number(P.reportChars) || CAP.reportChars;
  return s.length > m ? s.slice(s.length - m) : s;
}

// ---- the indicator panel (xr-capture, 0.36 x 0.18 m, kind room-prompt sizing, fixed id): the countdown and a big Stop ----------------
export const CAP_PANEL = Object.freeze({ id: 'xr-capture', w: 0.36, h: 0.18 });

const CAP_H = Math.round((T.LW * CAP_PANEL.h) / CAP_PANEL.w);

export function capSpec(st, now, measure) {
  const last =
    st && Array.isArray(st.lines) && st.lines.length ? String(st.lines[st.lines.length - 1]) : '';
  return page({
    kind: 'room-prompt',
    H: CAP_H,
    frame: 'plain',
    measure,
    title: 'Capture buttons',
    sym: 'debug',
    chip: { text: 'log only', colour: '#ffb020' },
    sections: [
      { text: capText(st, now) || 'Capture stopped', role: 'body', maxLines: 1, data: true },
      {
        text: last || 'Press any button: it is only logged',
        role: 'mono',
        maxLines: 1,
        data: true,
      },
    ],
    footer: {
      buttons: [{ id: 'cap-stop', label: 'Stop', sym: 'stop', style: 'danger' }],
      h: 'std',
    },
  }).spec;
}
