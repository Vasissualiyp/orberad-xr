import { sector } from '../input/stickaxis.js';
import { get as pointItem } from '../kernel/points.js';
import { LW } from './theme.js';

// Tuning panel.zoomRate (e-folds per second at a full push), panel.zoomMin / panel.zoomMax; preview / commitMs:
// during a two-grip stick gesture the transcript is drawn as a GPU preview (previewSlices below) and rasterised once at the end.
// `preview = 0` restores the old paced behaviour.
export const ZOOMC = { rate: 0.7, min: 0.5, max: 3, shownMs: 1000, preview: 1, commitMs: 250 };

// The largest zoom-IN each kind keeps clean (tests/js/fit.test.mjs lays every FIT_CASE of the kind out at it and at the minimum): a page
// sized to fit its worst strings at 100 % has no room to grow (fixed rows, a chat's dock and prompt box, the slider's ten segments), so a
// kind not listed zooms OUT only (max 1); lists that page by themselves (the log, a plugin's paged windows) go further. A page kind of
// another plugin names its own `zoomMax` in its xr.panels item.
export const KIND_MAX = { chat: 1.1, newgroup: 1.9, debug: 1.15, movesets: 1.1, shots: 1.1 };

const pluginMax = (kind) => {
  try {
    const it = typeof kind === 'string' ? pointItem('xr.panels', kind) : null;
    return it && Number(it.zoomMax) > 0 ? Number(it.zoomMax) : null;
  } catch {
    return null;
  }
};

const num = (x, d = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : d);

export const maxFor = (kind, P = ZOOMC) =>
  Math.min(num(P.max, ZOOMC.max), kind in KIND_MAX ? KIND_MAX[kind] : pluginMax(kind) || 1);

export function clampZoom(z, kind = null, P = ZOOMC) {
  const v = Number(z);
  const lo = Math.min(1, num(P.min, ZOOMC.min)),
    hi = Math.max(lo, maxFor(kind, P));
  return Number.isFinite(v) ? Math.round(Math.max(lo, Math.min(hi, v)) * 1000) / 1000 : 1;
}

export const percent = (z) => Math.round(num(z, 1) * 100) + ' %';

// ---- the build context ----------------------------------------------------------------------------------------------------------------
let CUR = 1;

export const zoomNow = () => CUR;

// run `fn` with `z` as the zoom every builder sees (restored after; builders are synchronous)
export function withZoom(z, fn) {
  const prev = CUR;
  CUR = Number(z) > 0 ? Number(z) : 1;
  try {
    return fn();
  } finally {
    CUR = prev;
  }
}

export const zW = (W = LW) => W / CUR; // layout width in units of the current zoom

export const zH = (H) => (CUR === 1 ? H : Math.round(H / CUR)); // layout height

// ---- the stick ------------------------------------------------------------------------------------------------------------------------
// One stick event of a hand in a two-grip gesture on a panel: forward (up) zooms in, back zooms out, left / right and the dead zones around
// the diagonals do nothing (stickaxis.js sector). `st` = {z, sector}; ev = {x, y, dt}; the zoom changes by e^(rate x push x dt) so the speed
// is the same at every zoom. -> {st, z, changed}
export function stickZoom(st, ev, kind = null, P = ZOOMC, stickP) {
  const z0 = num(st && st.z, 1);
  const s = sector(ev && ev.x, ev && ev.y, st && st.sector ? st.sector : null, stickP);
  const out = { st: { z: z0, sector: s }, z: z0, changed: false };
  if (s !== 'fwd' && s !== 'back') return out;
  const dt = Math.max(0, Math.min(0.25, num(ev && ev.dt)));
  const mag = Math.min(1, Math.hypot(num(ev && ev.x), num(ev && ev.y)));
  const z = clampZoom(
    z0 * Math.exp((s === 'fwd' ? 1 : -1) * num(P.rate, ZOOMC.rate) * mag * dt),
    kind,
    P,
  );
  out.st.z = z;
  out.z = z;
  out.changed = z !== z0;
  return out;
}

// ---- memory (prefs.panelZ, {id: zoom}) -------------------------------------------------------------------------------------------------
// bad entries dropped, the rest clamped for their kind; 1 is the default and is not stored
export function cleanZooms(raw, kindOf, P = ZOOMC) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, z] of Object.entries(raw)) {
    const v = Number(z);
    if (!Number.isFinite(v)) continue;
    const c = clampZoom(v, typeof kindOf === 'function' ? kindOf(id) : null, P);
    if (Math.abs(c - 1) > 1e-6) out[id] = c;
  }
  return out;
}

// the new remembered map after setting `id` to `z` (1 removes it)
export function remember(map, id, z) {
  const out = { ...(map && typeof map === 'object' && !Array.isArray(map) ? map : {}) };
  if (Math.abs(num(z, 1) - 1) < 1e-6) delete out[id];
  else out[id] = Math.round(z * 1000) / 1000;
  return out;
}

// ---- pacing ---------------------------------------------------------------------------------------------------------------
// A zoom gesture changes the zoom on every stick event (~72 per second). Each change used to relayout and re-raster the whole panel
// (a 2048 x 2900 canvas paint + upload for a mode's palette, every transcript tile of a chat), which is what dropped the frame rate
// for seconds. The new zoom is now applied at most once per `minMs` (leading edge at once, the latest wanted zoom on a trailing timer), so
// a 2 s gesture rasterises about a dozen times instead of ~140 and always ends at the zoom shown in the toast.
export const ZPACE = { minMs: 180 };

// st = {last: ms of the last apply | undefined}; -> {apply: true} now, or {apply: false, wait: ms until the trailing apply}
export function paceStep(st, now, P = ZPACE) {
  const last = st && Number.isFinite(st.last) ? st.last : -Infinity;
  const gap = num(P && P.minMs, ZPACE.minMs);
  if (now - last >= gap) return { apply: true, wait: 0 };
  return { apply: false, wait: Math.max(1, Math.ceil(last + gap - now)) };
}

// ---- GPU preview of a zoom gesture -------------------------------------------------------------------------------
// Content units on view = viewH / r (bottom-anchored like the transcript: vBot = contentH - pos, vTop = vBot - viewH / r). A tile i that
// overlaps [vTop, vBot] is drawn as one quad from the tile's existing texture: vertical repeat / offset crop the tile and the quad is
// positioned in panel units; horizontally r >= 1 shows the left 1/r (the right edge is cropped while previewing), r < 1 draws the whole
// tile narrower, left aligned. r is clamped to [0.25, 4]. Pure; tests/js/zoompreview.test.mjs.
export function previewSlices({
  contentH = 0,
  pos = 0,
  viewTop = 0,
  viewH = 1,
  H = 1,
  w = 1,
  h = 1,
  TILE = 512,
  r = 1,
} = {}) {
  const out = [];
  const ch = num(contentH, 0),
    vh = Math.max(1, num(viewH, 1));
  if (!(ch > 0)) return out;
  const rr = Math.max(0.25, Math.min(4, num(r, 1)));
  const vBot = ch - num(pos, 0),
    vTop = vBot - vh / rr;
  const first = Math.max(0, Math.floor(vTop / TILE)),
    last = Math.floor((vBot - 1e-6) / TILE);
  const repeatX = rr >= 1 ? 1 / rr : 1,
    sx = rr >= 1 ? w : w * rr,
    x = rr >= 1 ? 0 : -w / 2 + (w * rr) / 2;
  for (let i = first; i <= last; i++) {
    if ((i + 1) * TILE <= 0 || i * TILE >= Math.max(ch, 1)) continue;
    const a = Math.max(vTop, i * TILE),
      b = Math.min(vBot, (i + 1) * TILE);
    if (b <= a) continue;
    out.push({
      i,
      a,
      b,
      repeatX,
      repeatY: (b - a) / TILE,
      offsetY: 1 - (b - i * TILE) / TILE,
      sx,
      sy: (((b - a) * rr) / H) * h,
      x,
      y: (0.5 - (viewTop + (a - vTop) * rr + ((b - a) * rr) / 2) / H) * h,
    });
  }
  return out;
}
