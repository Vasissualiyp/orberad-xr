// the movement recorder. Pure (no DOM, no scene): quantised frames, delta coding, the recorder with its caps, the list of
// named movesets and the payload that goes with the probe report. tests/js/rec.test.mjs; the Python side decodes the same rows.

export const REC = {
  hz: 30,
  maxS: 60,
  maxBytes: 200000,
  maxSets: 10,
  nameMax: 40,
  postBytes: 220000,
  maxMarks: 50,
  markMax: 40,
  maxAimLog: 50,
};

export const ENC = 'd1'; // every row is the difference to the row before (the first to zeros); integers only

const HAND = ['src', 'x', 'y', 'z', 'qx', 'qy', 'qz', 'qw', 'btn', 'sx', 'sy', 'trig', 'grip'];

// t: ms since the start; head: mm and yaw in mrad; per hand: src 0 none 1 grip 2 hand 3 ray, pose in mm, quaternion x1000 (qw >= 0),
// btn: bit i = button i pressed, stick and the two analogue values x100
export const FIELDS = ['t', 'hx', 'hy', 'hz', 'hyaw'].concat(
  HAND.map((f) => 'l' + f),
  HAND.map((f) => 'r' + f),
);

export const NF = FIELDS.length; // 31

const SRC = { grip: 1, hand: 2, ray: 3 };

const fin = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

const q = (v, k) => Math.round(fin(v) * k) || 0; // || 0: no -0

// snap: {head: {pos: [x,y,z], yaw}, hands: {left?, right?: {src, pos, rot, buttons: [{pressed, value}], stick: {x, y}}}}
// -> NF integers (absolute); a missing hand is all zeros
export function packFrame(t, snap) {
  const row = new Array(NF).fill(0);
  row[0] = Math.max(0, Math.round(fin(t)));
  const h = snap && snap.head;
  if (h && Array.isArray(h.pos)) {
    row[1] = q(h.pos[0], 1000);
    row[2] = q(h.pos[1], 1000);
    row[3] = q(h.pos[2], 1000);
    row[4] = q(h.yaw, 1000);
  }
  [
    ['left', 5],
    ['right', 5 + HAND.length],
  ].forEach(([side, o]) => {
    const c = snap && snap.hands && snap.hands[side];
    if (!c || !Array.isArray(c.pos) || !Array.isArray(c.rot)) return;
    row[o] = SRC[c.src] || 1;
    row[o + 1] = q(c.pos[0], 1000);
    row[o + 2] = q(c.pos[1], 1000);
    row[o + 3] = q(c.pos[2], 1000);
    const s = c.rot[3] < 0 ? -1 : 1; // q and -q are the same turn: keep the half with qw >= 0 so a flip is not a jump
    for (let i = 0; i < 4; i++) row[o + 4 + i] = q(s * c.rot[i], 1000);
    let m = 0;
    const b = Array.isArray(c.buttons) ? c.buttons : [];
    for (let i = 0; i < b.length && i < 24; i++) if (b[i] && b[i].pressed) m |= 1 << i;
    row[o + 8] = m;
    row[o + 9] = q(c.stick && c.stick.x, 100);
    row[o + 10] = q(c.stick && c.stick.y, 100);
    row[o + 11] = q(b[0] && b[0].value, 100);
    row[o + 12] = q(b[1] && b[1].value, 100);
  });
  return row;
}

const delta = (row, prev) => row.map((v, i) => v - (prev ? prev[i] : 0));

export function encodeRows(rows) {
  let prev = null;
  return rows.map((r) => {
    const d = delta(r, prev);
    prev = r;
    return d;
  });
}

export function decodeRows(enc) {
  const out = [];
  let prev = new Array(NF).fill(0);
  for (const d of Array.isArray(enc) ? enc : []) {
    if (!Array.isArray(d) || d.length !== NF) continue;
    prev = d.map((v, i) => prev[i] + v);
    out.push(prev);
  }
  return out;
}

// one decoded row as named values (for tests and the dump)
export function named(row) {
  const o = {};
  FIELDS.forEach((f, i) => {
    o[f] = row[i];
  });
  return o;
}

// The recorder: at most `hz` rows a second, `maxS` seconds, `maxBytes` of JSON. sample() says false once a cap is reached (the caller
// stops). Rows are delta coded as they come, so the size is known without a second pass.
export function createRecorder({ hz = REC.hz, maxS = REC.maxS, maxBytes = REC.maxBytes } = {}) {
  const gap = 1000 / hz - 1;
  let t0 = 0,
    last = -1e9,
    prev = null,
    active = false,
    bytes = 2,
    capped = null,
    frames = [],
    marks = [],
    meta = {},
    aimLog = [];
  const r = {
    get active() {
      return active;
    },
    get elapsed() {
      return active || frames.length ? (last > -1e8 ? last - t0 : 0) : 0;
    },
    get count() {
      return frames.length;
    },
    get capped() {
      return capped;
    },
    due(now) {
      return active && now - last >= gap;
    },
    // meta: what is useful to know when comparing runs (aim mode, mode, build, the hands' profiles); aimLog gets every later change
    start(now, m = {}) {
      t0 = now;
      last = -1e9;
      prev = null;
      active = true;
      bytes = 2;
      capped = null;
      frames = [];
      marks = [];
      meta = { ...m };
      aimLog = m.aim ? [[0, m.aim]] : [];
    },
    // a free-text marker at the current time ("here it wobbled"); -> the stored text or null
    mark(now, text) {
      const t = markText(text);
      if (!active || !t || marks.length >= REC.maxMarks) return null;
      marks.push([Math.max(0, Math.round(now - t0)), t]);
      return t;
    },
    aim(now, v) {
      if (
        active &&
        v &&
        (!aimLog.length || aimLog[aimLog.length - 1][1] !== v) &&
        aimLog.length < REC.maxAimLog
      )
        aimLog.push([Math.max(0, Math.round(now - t0)), v]);
    },
    get marks() {
      return marks.length;
    },
    sample(now, snap) {
      if (!active) return false;
      if (now - t0 > maxS * 1000) {
        capped = 'time';
        return false;
      }
      if (now - last < gap) return true;
      const row = packFrame(now - t0, snap),
        d = delta(row, prev);
      const add = JSON.stringify(d).length + 1;
      if (bytes + add > maxBytes) {
        capped = 'size';
        return false;
      }
      bytes += add;
      last = now;
      prev = row;
      frames.push(d);
      return true;
    },
    // -> {t0, dur, rate, n, frames, capped} or null when there is nothing worth keeping (fewer than 2 rows)
    stop() {
      if (!active) return null;
      active = false;
      if (frames.length < 2) return null;
      const dur = Math.round(last - t0);
      return {
        t0: Math.round(t0),
        dur,
        rate: hz,
        n: frames.length,
        frames,
        capped,
        marks,
        meta: { ...meta, aimLog },
      };
    },
    cancel() {
      active = false;
      frames = [];
    },
  };
  return r;
}

// ---- the named movesets -------------------------------------------------------------------------------------------------------------
export function createStore() {
  return { sets: [], counter: 0 };
}

export function cleanName(s) {
  const t = String(s == null ? '' : s)
    .replace(/[^\x20-\x7e -￿]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return t.slice(0, REC.nameMax).trim();
}

function uniqueName(store, name, exceptId) {
  const taken = new Set(
    store.sets.filter((m) => m.id !== exceptId).map((m) => m.name.toLowerCase()),
  );
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; i < 100; i++) {
    const cand = name.slice(0, REC.nameMax - String(i).length - 1) + ' ' + i;
    if (!taken.has(cand.toLowerCase())) return cand;
  }
  return name;
}

export function markText(s) {
  return cleanName(s).slice(0, REC.markMax);
}

export function newId(now, rnd = Math.random()) {
  return (
    (Math.floor(now) % 1e9).toString(36) +
    Math.floor(rnd * 1e6)
      .toString(36)
      .padStart(4, '0')
  );
}

// -> the stored moveset, or null (nothing recorded). The oldest unattached/sent one makes room when the list is full.
export function add(store, rec, now = Date.now(), rnd = Math.random()) {
  if (!rec) return null;
  store.counter += 1;
  const m = {
    id: newId(now, rnd),
    name: uniqueName(store, 'moveset ' + store.counter),
    attach: true,
    sent: false,
    ...rec,
  };
  store.sets.push(m);
  while (store.sets.length > REC.maxSets) {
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
  m.sent = false; // a renamed moveset goes up again under its new name (the server keeps one file per id)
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

// what the next report carries: attached, not yet sent, as many as fit under `budget` bytes of JSON -> {sets, ids}
export function payload(store, budget = REC.postBytes) {
  const sets = [],
    ids = [];
  let used = 0;
  for (const m of store.sets) {
    if (!m.attach || m.sent) continue;
    const size = JSON.stringify(m.frames).length + 200;
    if (used + size > budget) continue;
    used += size;
    sets.push({
      id: m.id,
      name: m.name,
      t0: m.t0,
      dur: m.dur,
      rate: m.rate,
      enc: ENC,
      frames: m.frames,
      marks: m.marks || [],
      meta: m.meta || {},
    });
    ids.push(m.id);
  }
  return { sets, ids };
}

export function markSent(store, ids) {
  for (const m of store.sets) if (ids.includes(m.id)) m.sent = true;
}

// one line per moveset for the panel
export function describe(m) {
  return `${m.name} · ${(m.dur / 1000).toFixed(1)} s · ${m.n} rows${m.marks && m.marks.length ? ', ' + m.marks.length + ' marks' : ''}${m.meta && m.meta.aim ? ' · ' + m.meta.aim : ''}${m.capped ? ' (cut: ' + m.capped + ')' : ''} · ${m.attach ? (m.sent ? 'sent' : 'attached') : 'not attached'}`;
}

// the card's sub line (without the name) and the thumbnail: the head's path from above as points inside w x h (pure)
export function cardSub(m) {
  return `${(m.dur / 1000).toFixed(1)} s · ${m.n} rows${m.marks && m.marks.length ? ' · ' + m.marks.length + ' marks' : ''}${m.meta && m.meta.aim ? ' · ' + m.meta.aim : ''}${m.capped ? ' (cut: ' + m.capped + ')' : ''}`;
}

export function trace(m, w, h, maxPts = 120, pad = 12) {
  const rows = decodeRows(m && m.frames);
  if (rows.length < 2) return [];
  const step = Math.max(1, Math.ceil(rows.length / maxPts));
  const xs = [],
    zs = [];
  for (let i = 0; i < rows.length; i += step) {
    xs.push(rows[i][1]);
    zs.push(rows[i][3]);
  }
  const last = rows[rows.length - 1];
  if ((rows.length - 1) % step) {
    xs.push(last[1]);
    zs.push(last[3]);
  }
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    z0 = Math.min(...zs),
    z1 = Math.max(...zs);
  const span = Math.max(1, x1 - x0, z1 - z0, 300),
    sc = Math.min((w - 2 * pad) / span, (h - 2 * pad) / span); // >= 0.3 m wide: a still head is a dot in the middle
  const cx = (x0 + x1) / 2,
    cz = (z0 + z1) / 2;
  return xs.map((x, i) => ({
    x: Math.round(w / 2 + (x - cx) * sc),
    y: Math.round(h / 2 + (zs[i] - cz) * sc),
  }));
}

// the page's one list (the controller is rebuilt per session, the report is sent from the start page): ctl records into it, page/probe.js's
// report() sends its payload
export const session = createStore();
