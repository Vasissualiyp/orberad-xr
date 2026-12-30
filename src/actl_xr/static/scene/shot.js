// headset screenshots. Pure (no DOM, no scene) except `encodeJpeg`, which needs a canvas: the size of the capture, the
// premultiplied-pixels-to-opaque step, the JPEG quality ladder, the list of named shots and the payload that goes with the report.
// tests/js/shot.test.mjs; the server side (add_shot) validates the same fields.

// the Tuning sliders (tuning/: 'shot.delay', 'shot.size', 'shot.quality'): countdown seconds, longest side in pixels, JPEG quality
export const SHOT = { delay: 3, size: 1280, quality: 0.8 };

export const LIM = {
  maxShots: 8,
  nameMax: 40,
  maxBytes: 600000,
  maxSide: 2048,
  minSide: 256,
  tries: 5,
  bg: [20, 23, 30],
};

// panels that are the user's tools, not the scene: hidden while the picture is taken (and listed in meta.hidden)
export const HIDE_IDS = ['xr-debug', 'xr-movesets', 'xr-shots', 'xr-tuning', 'xr-toasts'];

const fin = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

// the eye's aspect (width / height) from a column-major projection matrix: P[0] = 2n/(r-l), P[5] = 2n/(t-b)
export function aspectOf(proj) {
  const a =
    Array.isArray(proj) || (proj && typeof proj.length === 'number')
      ? fin(proj[5]) / (fin(proj[0]) || 1)
      : 1;
  return a > 0.2 && a < 5 ? a : 1;
}

// the render target's size: the longest side `size`, the eye's aspect, even integers
export function fitSize(aspect, size = SHOT.size) {
  const s = Math.max(LIM.minSide, Math.min(LIM.maxSide, Math.round(fin(size)) || SHOT.size));
  const a = aspect > 0.2 && aspect < 5 ? aspect : 1;
  const w = a >= 1 ? s : Math.round(s * a),
    h = a >= 1 ? Math.round(s / a) : s;
  return { w: w & ~1, h: h & ~1 };
}

// raw: the render target's RGBA bytes, bottom row first, the colour premultiplied by alpha (what a compositor blends over the camera);
// -> top row first, opaque: the colour over `bg` (passthrough is not in the picture: the page cannot see the camera)
export function compose(raw, w, h, bg = LIM.bg) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const s = (h - 1 - y) * w * 4,
      d = y * w * 4;
    for (let x = 0; x < w * 4; x += 4) {
      const k = 1 - raw[s + x + 3] / 255;
      out[d + x] = raw[s + x] + k * bg[0];
      out[d + x + 1] = raw[s + x + 1] + k * bg[1];
      out[d + x + 2] = raw[s + x + 2] + k * bg[2];
      out[d + x + 3] = 255;
    }
  }
  return out;
}

// the encoder's tries: the asked quality, then lower, then lower again at 3/4 of the size, until the picture fits `maxBytes`
export function ladder(quality = SHOT.quality) {
  const q = Math.max(0.3, Math.min(0.95, fin(quality) || SHOT.quality));
  const low = Math.max(0.3, q - 0.35);
  const steps = [
    [q, 1],
    [Math.max(0.3, q - 0.2), 1],
    [low, 1],
    [Math.min(low, 0.5), 0.75],
    [Math.min(low, 0.4), 0.55],
  ];
  return steps.slice(0, LIM.tries);
}

// -> {b64, bytes, w, h, quality}; `make(w, h)` returns a canvas (2d). Browser only (the tests cover ladder / compose / the store).
export async function encodeJpeg(data, w, h, quality, maxBytes = LIM.maxBytes, make) {
  const mk =
    make ||
    ((cw, ch) => {
      const c = document.createElement('canvas');
      c.width = cw;
      c.height = ch;
      return c;
    });
  const src = mk(w, h);
  src.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
  let last = null;
  for (const [q, f] of ladder(quality)) {
    let c = src;
    if (f < 1) {
      c = mk(Math.round(w * f), Math.round(h * f));
      c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    }
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', q));
    if (!blob) continue;
    const b64 = await new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result).split(',')[1] || '');
      fr.onerror = rej;
      fr.readAsDataURL(blob);
    });
    last = { b64, bytes: blob.size, w: c.width, h: c.height, quality: q };
    if (blob.size <= maxBytes) return last;
  }
  if (last) last.tooBig = true;
  return last;
}

// ---- the named shots -----------------------------------------------------------------------------------------------------------------
export function createStore() {
  return { sets: [], counter: 0 };
}

export function cleanName(s) {
  const t = String(s == null ? '' : s)
    .replace(/[^\x20-\x7e -￿]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return t.slice(0, LIM.nameMax).trim();
}

function uniqueName(store, name, exceptId) {
  const taken = new Set(
    store.sets.filter((m) => m.id !== exceptId).map((m) => m.name.toLowerCase()),
  );
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; i < 100; i++) {
    const cand = name.slice(0, LIM.nameMax - String(i).length - 1) + ' ' + i;
    if (!taken.has(cand.toLowerCase())) return cand;
  }
  return name;
}

export function newId(now, rnd = Math.random()) {
  return (
    's' +
    (Math.floor(now) % 1e9).toString(36) +
    Math.floor(rnd * 1e6)
      .toString(36)
      .padStart(4, '0')
  );
}

// shot: {b64, bytes, w, h, quality, meta}; -> the stored shot. A full list drops the oldest sent / unattached one first.
export function add(store, shot, now = Date.now(), rnd = Math.random()) {
  if (!shot || !shot.b64) return null;
  store.counter += 1;
  const m = {
    ...shot,
    id: newId(now, rnd),
    name: uniqueName(store, 'shot ' + store.counter),
    t: now,
    attach: true,
    sent: false,
    uploaded: false,
  };
  store.sets.push(m);
  while (store.sets.length > LIM.maxShots) {
    const i = store.sets.findIndex((x) => x.sent || !x.attach);
    store.sets.splice(i >= 0 ? i : 0, 1);
  }
  return m;
}

export function rename(store, id, name) {
  const m = store.sets.find((x) => x.id === id),
    n = cleanName(name);
  if (!m || !n) return false;
  m.name = uniqueName(store, n, id);
  m.sent = false; // the new name goes up (the server keeps one file per id; the picture is not sent twice)
  return true;
}

export function setAttach(store, id, on) {
  const m = store.sets.find((x) => x.id === id);
  if (!m) return false;
  m.attach = !!on;
  return true;
}

export function discard(store, id) {
  const i = store.sets.findIndex((x) => x.id === id);
  if (i < 0) return false;
  store.sets.splice(i, 1);
  return true;
}

// what the next report posts: attached, not yet sent. Each is its own request body: {id, name, meta, image?} (image only the first time)
export function pending(store) {
  return store.sets
    .filter((m) => m.attach && !m.sent)
    .map((m) => ({
      id: m.id,
      body: {
        id: m.id,
        name: m.name,
        meta: m.meta || {},
        ...(m.uploaded ? {} : { image: m.b64, fmt: 'jpeg' }),
      },
    }));
}

export function markSent(store, id) {
  const m = store.sets.find((x) => x.id === id);
  if (m) {
    m.sent = true;
    m.uploaded = true;
  }
}

// one line per shot for the panel
export function describe(m) {
  const mt = m.meta || {};
  return `${m.name} · ${m.w}x${m.h} · ${Math.round((m.bytes || 0) / 1024)} KB${mt.aim ? ' · ' + mt.aim : ''}${m.tooBig ? ' (large)' : ''} · ${m.attach ? (m.sent ? 'sent' : 'attached') : 'not attached'}`;
}

// the card's sub line (without the name) and the thumbnail's source: the JPEG already in memory (nothing is uploaded or logged)
export function cardSub(m) {
  const mt = m.meta || {};
  return `${m.w}x${m.h} · ${Math.round((m.bytes || 0) / 1024)} KB${mt.aim ? ' · ' + mt.aim : ''}${m.tooBig ? ' (large)' : ''}`;
}

export const thumbSrc = (m) => (m && m.b64 ? 'data:image/jpeg;base64,' + m.b64 : null);

// the session's one list (the controller is rebuilt per session; the page's report() posts it)
export const session = createStore();
