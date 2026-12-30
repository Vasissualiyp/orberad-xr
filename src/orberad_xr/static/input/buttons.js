import { parseSlot } from './logical.js';

// one controller button binding table per hand (pure, no DOM / three). A source is `{b: index}` (a gamepad button) or
// `{dpad: 'up'|'down'|'left'|'right'}`; `short` = released before BTN.longMs, `long` = held >= BTN.longMs. The xr-standard table is kept as
// XRSTD; DEFAULT covers the right A/B/X/Y and the left D-pad, and learned bindings (prefs.btnMap) come before the defaults.
export const XRSTD = { trigger: 0, squeeze: 1, touchpad: 2, stick: 3, a: 4, b: 5, thumbrest: 6 };

export const BTN = { longMs: 650, dpadAxis: 0.6, logMax: 20 };

export const ACTIONS = ['talk', 'back', 'recentre', 'lockFace', 'lockUpright'];

export const DEFAULT = {
  right: {
    talk: [{ b: 4 }],
    back: [{ b: 5, short: true }],
    recentre: [
      { b: 5, long: true },
      { b: 3, long: true },
    ],
    lockFace: [{ b: 4 }],
    lockUpright: [{ b: 5 }],
  },
  left: {
    talk: [{ b: 4 }, { dpad: 'up' }],
    back: [
      { b: 5, short: true },
      { dpad: 'left', short: true },
      { dpad: 'down', short: true },
    ],
    recentre: [
      { b: 5, long: true },
      { b: 3, long: true },
      { dpad: 'right', long: true },
    ],
    lockFace: [{ b: 4 }, { dpad: 'up' }],
    lockUpright: [{ b: 5 }, { dpad: 'down' }],
  },
};

const HANDS = ['left', 'right'];

const cloneSrc = (s) => ({ ...s });

const srcKey = (s) => (s && s.b != null ? 'b:' + s.b : 'd:' + (s && s.dpad));

const cloneTable = (t) => {
  const out = {};
  for (const hand of HANDS) {
    out[hand] = {};
    const h = t && t[hand] && typeof t[hand] === 'object' ? t[hand] : {};
    for (const act of Object.keys(h))
      out[hand][act] = Array.isArray(h[act]) ? h[act].filter(Boolean).map(cloneSrc) : [];
  }
  return out;
};

// learned = {left: {action: [src]}, right: {...}} from prefs; learned sources come FIRST, defaults stay (never mutates either input)
export function merge(def, learned) {
  const out = {};
  const base = def || DEFAULT,
    lr = learned && typeof learned === 'object' ? learned : {};
  for (const hand of HANDS) {
    const bh = base[hand] && typeof base[hand] === 'object' ? base[hand] : {};
    const lh = lr[hand] && typeof lr[hand] === 'object' ? lr[hand] : {};
    const acts = [
      ...ACTIONS,
      ...Object.keys(bh).filter((a) => !ACTIONS.includes(a)),
      ...Object.keys(lh).filter((a) => !ACTIONS.includes(a) && !(a in bh)),
    ];
    out[hand] = {};
    for (const act of acts) {
      const ls = Array.isArray(lh[act]) ? lh[act].filter(Boolean).map(cloneSrc) : [];
      const ds = Array.isArray(bh[act]) ? bh[act].filter(Boolean).map(cloneSrc) : [];
      out[hand][act] = [...ls, ...ds];
    }
  }
  return out;
}

// a learned map from prefs is validated on load: per hand, per known ACTION, sources {b: int 0..31, short?, long?}
// or {dpad: up|down|left|right, short?, long?}; anything else is dropped.
const DPADS = ['up', 'down', 'left', 'right'];

export function cleanLearned(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const hand of HANDS) {
    const h = v[hand];
    if (!h || typeof h !== 'object' || Array.isArray(h)) continue;
    for (const act of ACTIONS) {
      if (!Array.isArray(h[act])) continue;
      const list = [];
      for (const s of h[act].slice(0, 8)) {
        if (!s || typeof s !== 'object') continue;
        let src = null;
        if (Number.isInteger(s.b) && s.b >= 0 && s.b <= 31) src = { b: s.b };
        else if (DPADS.includes(s.dpad)) src = { dpad: s.dpad };
        if (!src) continue;
        if (s.short === true) src.short = true;
        if (s.long === true) src.long = true;
        list.push(src);
      }
      if (list.length) {
        out[hand] = out[hand] || {};
        out[hand][act] = list;
      }
    }
  }
  return out;
}

// The actions a source is bound to on a hand (for the press-edge log; learned included).
export function boundActions(table, hand, src) {
  const k = srcKey(src),
    h = table && table[hand];
  if (!h) return [];
  return ACTIONS.filter((a) => Array.isArray(h[a]) && h[a].some((s) => srcKey(s) === k));
}

// D-pad of a gamepad: (a) standard buttons 12..15; (b) axes 0/1 only when the stick was seen on axes 2/3 (dpadOf never reads the stick pair).
export function dpadOf(pad, stickPair) {
  if (!pad) return null;
  const buttons = pad.buttons || [];
  const n = typeof buttons.length === 'number' ? buttons.length : 0;
  if (n >= 16) {
    const p = (i) => !!(buttons[i] && buttons[i].pressed);
    if (p(12)) return 'up';
    if (p(13)) return 'down';
    if (p(14)) return 'left';
    if (p(15)) return 'right';
  }
  if (stickPair === 2) {
    const ax = pad.axes || [];
    const x = Number(ax[0]) || 0,
      y = Number(ax[1]) || 0;
    if (Math.abs(x) >= BTN.dpadAxis || Math.abs(y) >= BTN.dpadAxis) {
      if (Math.abs(y) > Math.abs(x)) return y < 0 ? 'up' : 'down';
      return x < 0 ? 'left' : 'right';
    }
  }
  return null;
}

// One frame's raw pad: all pressed button indices up to 32 + the D-pad direction.
export function sample(pad, stickPair) {
  const down = new Set();
  const buttons = pad && pad.buttons ? Array.from(pad.buttons) : [];
  for (let i = 0; i < buttons.length && i < 32; i++)
    if (buttons[i] && buttons[i].pressed) down.add(i);
  return { down, dpad: dpadOf(pad, stickPair) };
}

// The per-hand state machine: rising / falling edges, held levels (talk / lockFace / lockUpright), `back` on a short release, `recentre`
// once when a long source has been held BTN.longMs, and learning the next press edge to an action.
export function createButtons({ table, learned: learnedInit = null, now = Date.now } = {}) {
  const base = cloneTable(table || DEFAULT);
  const learnedT = {};
  learnedInit = cleanLearned(learnedInit);
  if (learnedInit && typeof learnedInit === 'object') {
    for (const hand of HANDS) {
      const lh = learnedInit[hand];
      if (!lh || typeof lh !== 'object') continue;
      for (const act of Object.keys(lh)) {
        if (!Array.isArray(lh[act])) continue;
        const arr = lh[act].filter(Boolean).map(cloneSrc);
        if (arr.length) {
          learnedT[hand] = learnedT[hand] || {};
          learnedT[hand][act] = arr;
        }
      }
    }
  }
  let eff = merge(base, learnedT);
  let armed = null;
  const states = {
    left: { down: new Map(), fired: new Set(), suppress: new Set() },
    right: { down: new Map(), fired: new Set(), suppress: new Set() },
  };
  const edgeLog = [];

  const learnedCopy = () => {
    const out = { left: {}, right: {} };
    for (const hand of HANDS) {
      const lh = learnedT[hand];
      if (!lh) continue;
      for (const act of Object.keys(lh))
        if (Array.isArray(lh[act]) && lh[act].length) out[hand][act] = lh[act].map(cloneSrc);
    }
    return out;
  };
  const sourceText = (src) => (src.b != null ? String(src.b) : 'dpad-' + src.dpad);

  const api = {
    step(hand, s, t) {
      const h = hand === 'left' || hand === 'right' ? hand : null;
      const time = Number.isFinite(Number(t)) ? Number(t) : now();
      const empty = {
        edges: [],
        actions: { talk: false, lockFace: false, lockUpright: false },
        fired: [],
      };
      if (!h) return empty;
      const hs = states[h];
      const down = s && s.down ? s.down : new Set();
      const dpad = s && s.dpad ? s.dpad : null;
      const cur = new Map();
      for (const idx of down) {
        const i = Number(idx);
        if (!Number.isInteger(i) || i < 0 || i > 31) continue;
        if (i >= 12 && i <= 15 && dpad) continue; // standard D-pad buttons are the `dpad` source
        const src = { b: i };
        cur.set(srcKey(src), src);
      }
      if (dpad) {
        const src = { dpad };
        cur.set(srcKey(src), src);
      }
      const edges = [],
        fired = [];

      // rising edges (and learning: the next press edge becomes a learned source)
      for (const [k, src] of cur) {
        if (hs.down.has(k)) continue;
        hs.down.set(k, { src, at: time });
        hs.fired.delete(k);
        edges.push({ src, down: true, ms: 0 });
        if (armed) {
          const eligible =
            src.b != null
              ? src.b !== 0 && src.b !== 1 && !(src.b >= 12 && src.b <= 15)
              : !!src.dpad;
          if (eligible) {
            const act = armed;
            const ls = cloneSrc(src);
            if (act === 'back') ls.short = true;
            else if (act === 'recentre') ls.long = true;
            learnedT[h] = learnedT[h] || {};
            const prev = Array.isArray(learnedT[h][act]) ? learnedT[h][act] : [];
            learnedT[h][act] = [ls, ...prev.filter((x) => srcKey(x) !== k)];
            eff = merge(base, learnedT);
            hs.suppress.add(k); // the learning press itself does not act (its release neither)
            armed = null;
          }
        }
      }

      // falling edges: `back` fires on the release of a short source held under BTN.longMs
      for (const [k, rec] of [...hs.down]) {
        if (cur.has(k)) continue;
        const ms = Math.max(0, time - rec.at);
        hs.down.delete(k);
        hs.fired.delete(k);
        const supp = hs.suppress.delete(k);
        edges.push({ src: rec.src, down: false, ms });
        if (supp) continue;
        const handT = eff[h] || {};
        const backEntries = Array.isArray(handT.back)
          ? handT.back.filter((x) => srcKey(x) === k)
          : [];
        if (backEntries.some((x) => x.short) && ms < BTN.longMs)
          fired.push({ action: 'back', hand: h, src: rec.src });
      }

      // long sources: recentre fires once when held BTN.longMs
      const handT = eff[h] || {};
      const recEntries = Array.isArray(handT.recentre) ? handT.recentre : [];
      for (const [k, rec] of hs.down) {
        if (!cur.has(k) || hs.suppress.has(k) || hs.fired.has(k)) continue;
        if (!recEntries.some((x) => srcKey(x) === k && x.long)) continue;
        if (time - rec.at >= BTN.longMs) {
          hs.fired.add(k);
          fired.push({ action: 'recentre', hand: h, src: rec.src });
        }
      }

      // held levels
      const actions = { talk: false, lockFace: false, lockUpright: false };
      for (const act of ['talk', 'lockFace', 'lockUpright']) {
        const list = Array.isArray(handT[act]) ? handT[act] : [];
        actions[act] = list.some((src) => {
          const k = srcKey(src);
          return cur.has(k) && !hs.suppress.has(k);
        });
      }

      // edge log (last BTN.logMax)
      for (const e of edges) {
        const k = srcKey(e.src);
        const bound = ACTIONS.filter(
          (a) => Array.isArray(handT[a]) && handT[a].some((x) => srcKey(x) === k),
        );
        const line =
          (h === 'right' ? 'R' : 'L') +
          ' ' +
          sourceText(e.src) +
          ' ' +
          (e.down ? 'down' : 'up ' + Math.round(e.ms) + ' ms') +
          ' -> ' +
          (bound.length ? bound.join(', ') : '(none)');
        edgeLog.push(line);
        if (edgeLog.length > BTN.logMax) edgeLog.shift();
      }
      return { edges, actions, fired };
    },
    // arm: the next press edge (any button except 0, 1; or a dpad direction) on either hand becomes a learned source
    learn(action) {
      armed = action && ACTIONS.includes(action) ? action : null;
      return armed;
    },
    learned: learnedCopy,
    reset() {
      for (const hand of HANDS) delete learnedT[hand];
      eff = merge(base, {});
      armed = null;
      for (const hand of HANDS) {
        states[hand].fired.clear();
        states[hand].suppress.clear();
      }
    },
    log: () => edgeLog.slice(),
  };
  return api;
}
