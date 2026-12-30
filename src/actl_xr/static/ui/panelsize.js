import { PANEL, panelPx } from '../grab/scale.js';
import { items } from '../kernel/points.js';
import { LW, geom } from './theme.js';

export const KINDS = {
  chat: { min: PANEL.minW, max: PANEL.maxW },
  menu: { min: 0.3, max: 1.6 },
  debug: { min: 0.4, max: 2.4 },
  tuning: { min: 0.4, max: 2.4 },
  movesets: { min: 0.4, max: 2.4 },
  shots: { min: 0.4, max: 2.4 },
  room: { min: 0.3, max: 2.0 }, // the Room page and every sub-page (points, wizard, a kind's hosted page, align by hand)
  confirm: { min: 0.3, max: 1.6 },
  newgroup: { min: 0.3, max: 1.6 },
  'room-prompt': { min: 0.25, max: 1.2 },
};

// not resizable on purpose
export const FIXED = {
  exit: 'the Exit pill rides on the wrist at a fixed size (it must stay pressable and findable)',
};

// panels that exist but are not registered as pages (never grabbed, never hit by a ray)
export const NOT_PANELS = {
  'xr-toasts': 'toast strip',
  'xr-lockhint': 'lock hint strip under a held panel',
  'xr-tag': 'hover label',
  hello: 'hello scene label',
};

// a panel id that is fixed whatever its kind (the 20 s room hint is non-interactive and removes itself)
export const FIXED_IDS = {
  'xr-room-hint': 'a non-interactive hint that hides itself after 20 s',
  'xr-room-approx': 'a two-button prompt that goes away on the answer',
};

export const RASTER_CAP = 3072; // px of a non-chat page's raster at most (a chat's cap is PANEL.pxMax)

// the page kinds of other plugins (xr.panels): `size: {min, max}` makes one resizable, `fixed: 'why'` states why it is not
const pulled = new Set();

function pull() {
  let list;
  try {
    list = items('xr.panels');
  } catch {
    return;
  }
  for (const it of list) {
    if (!it || pulled.has(it.kind) || KINDS[it.kind] || FIXED[it.kind]) continue;
    pulled.add(it.kind);
    if (it.fixedIds && typeof it.fixedIds === 'object')
      for (const [id, why] of Object.entries(it.fixedIds))
        if (typeof why === 'string') FIXED_IDS[id] = why;
    const s = it.size;
    if (s && Number(s.min) > 0 && Number(s.max) >= Number(s.min))
      KINDS[it.kind] = { min: Number(s.min), max: Number(s.max) };
    else if (typeof it.fixed === 'string' && it.fixed) FIXED[it.kind] = it.fixed;
  }
}

export function isResizable(kind, id = null) {
  pull();
  return !!(KINDS[kind] && !(id != null && FIXED_IDS[id]));
}

export function limits(kind) {
  pull();
  const k = KINDS[kind];
  return k ? { minW: k.min, maxW: k.max } : null;
}

export const clampWidth = (kind, w) => {
  pull();
  const k = KINDS[kind] || KINDS.chat;
  const v = Number(w);
  return Number.isFinite(v) ? Math.max(k.min, Math.min(k.max, v)) : k.min;
};

// {kind, width, place, opts} for scale.js rayBegin of a registered panel (null: not resizable); `panel` = {w, h, scale}
export function resizeSpec(kind, id, panel, place) {
  if (!isResizable(kind, id) || !panel || !place || !Array.isArray(place.pos)) return null;
  const L = limits(kind),
    s = panel.scale || 1;
  return {
    kind,
    width: panel.w * s,
    place,
    opts: { minW: L.minW, maxW: L.maxW, aspect: panel.h / panel.w },
  };
}

// the raster width a page of `width` m needs to stay as sharp as at its base size (stepped, capped); never below the base
export function rasterPx(basePx, baseW, width, cap = RASTER_CAP) {
  return Math.min(cap, panelPx(basePx, width, baseW, cap));
}

// the remembered sizes of a device: {id: width}; bad entries dropped, the rest clamped for their kind
export function cleanSizes(raw, kindOf) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, w] of Object.entries(raw)) {
    const kind = typeof kindOf === 'function' ? kindOf(id) : null;
    if (!kind || !KINDS[kind] || !Number.isFinite(Number(w))) continue;
    out[id] = Math.round(clampWidth(kind, w) * 1e4) / 1e4;
  }
  return out;
}

// the DPI-aware raster width of a panel from its physical size and viewing distance
export const RASTER_PPD = 40; // texels per degree at the default distance (about 1.6x a 25 ppd display; leaves room for fbScale)

const PPD_MIN = 24,
  PPD_MAX = 64,
  RASTER_MIN = 512;

let currentPpd = RASTER_PPD;

// called when Tuning raster.ppd changes (clamped 24-64); existing panels re-raster at their next draw
export function setPpd(v) {
  const n = Number(v);
  currentPpd = Number.isFinite(n) ? Math.max(PPD_MIN, Math.min(PPD_MAX, n)) : RASTER_PPD;
  return currentPpd;
}

export const getPpd = () => currentPpd;

// the angular width of the panel at its default distance (GEOM), times ppd, stepped up to 256 px, clamped to [512, cap]
export function rasterFor(kind, widthM, { ppd = currentPpd, cap = RASTER_CAP, dist } = {}) {
  const g = geom(kind);
  const w = Number(widthM) > 0 ? Number(widthM) : g.w,
    d = Number(dist) > 0 ? Number(dist) : g.dist;
  const deg = ((w / d) * 180) / Math.PI; // small-angle width
  const px = Math.ceil((deg * ppd) / 256) * 256;
  return Math.max(RASTER_MIN, Math.min(cap, px));
}
