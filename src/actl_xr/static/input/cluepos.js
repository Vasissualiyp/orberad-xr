// Where each clue points on the controllers. Pure (no DOM, no THREE, no clock); node-tested (tests/js/cluepos.test.mjs).
// Every number is a Tuning key (`cp.<hand>.<control>.<field>`, per device, server-validated through xr.TUNING; the page is hidden from
// the Tuning topics and edited on Debug > Tools > Clue positions). Defaults are all zero (scale 1) = today's anchors, byte for byte.
//   point controls (trig bump grip stick): x y z = a nudge of the anchor, metres in grip space, +-0.08
//   cluster controls (dpad = L.UP/DOWN/LEFT/RIGHT, face = A B X Y and L.X/L.Y): cx cy cz = the centre moved by, rx ry rz = the cluster turned
//   about its centre (degrees, +-180, R = Rz Ry Rx), s = the distance of every button from the centre times s (0.3-3):
//   p = c + R * (s * (p0 - c0)), c = c0 + (cx, cy, cz), c0 = mean of the cluster's default anchors.
export const CP_PAGE = 'Clue positions';

export const CP_RANGE = { off: 0.08, rot: 180, sMin: 0.3, sMax: 3 };

export const POINT_CTLS = ['trig', 'bump', 'grip', 'stick'];

export const CTL_NAMES = {
  trig: 'Trigger',
  bump: 'Bumper',
  grip: 'Grip',
  stick: 'Stick',
  dpad: 'D-pad',
  face: 'Buttons',
};

// the controls of each hand (the left controller has the D-pad, both have the face buttons: right A B X Y, left X Y)
export const HAND_CTLS = {
  left: ['trig', 'bump', 'grip', 'stick', 'dpad', 'face'],
  right: ['trig', 'bump', 'grip', 'stick', 'face'],
};

export const FIELDS = {
  point: ['x', 'y', 'z'],
  cluster: ['cx', 'cy', 'cz', 'rx', 'ry', 'rz', 's'],
};

export const kindOf = (ctl) => (ctl === 'dpad' || ctl === 'face' ? 'cluster' : 'point');

export const FIELD_LABEL = {
  x: 'x',
  y: 'y',
  z: 'z',
  cx: 'centre x',
  cy: 'centre y',
  cz: 'centre z',
  rx: 'turn x',
  ry: 'turn y',
  rz: 'turn z',
  s: 'spread',
};

export const keyOf = (hand, ctl, f) => `cp.${hand}.${ctl}.${f}`;

export function fieldRange(f) {
  if (f === 's') return { min: CP_RANGE.sMin, max: CP_RANGE.sMax, step: 0.05, def: 1 };
  if (f[0] === 'r') return { min: -CP_RANGE.rot, max: CP_RANGE.rot, step: 1, def: 0 };
  return { min: -CP_RANGE.off, max: CP_RANGE.off, step: 0.001, def: 0 };
}

// the flat table the Tuning tables use (field = the key itself) and the rows tuning/rows.js adds
export const CP = {};

export const CP_ROWS = [];

for (const hand of ['left', 'right']) {
  for (const ctl of HAND_CTLS[hand]) {
    for (const f of FIELDS[kindOf(ctl)]) {
      const k = keyOf(hand, ctl, f),
        r = fieldRange(f);
      CP[k] = r.def;
      CP_ROWS.push([
        k,
        'CP',
        k,
        r.min,
        r.max,
        r.step,
        `${hand} ${CTL_NAMES[ctl]} ${FIELD_LABEL[f]}`,
        CP_PAGE,
      ]);
    }
  }
}

export const CP_KEYS = CP_ROWS.map((r) => r[0]);

// First-guess anchors (grip space, metres) of the controls the page cannot bind to an action: they only get a clue in "show all".
export const EXTRA_ANCHORS = {
  right: {
    'R.TRIG': [-0.004, -0.03, -0.025],
    'R.BUMP': [-0.004, 0.025, -0.03],
    'R.GRIP': [-0.02, -0.01, 0.045],
  },
  left: {
    'L.TRIG': [0.004, -0.03, -0.025],
    'L.BUMP': [0.004, 0.025, -0.03],
    'L.GRIP': [0.02, -0.01, 0.045],
  },
};

// every control a hand can show a clue for in "show all" (canonical names; a logical button taught onto the other hand keeps its own)
export const SHOW_ALL = {
  right: ['R.A', 'R.B', 'R.X', 'R.Y', 'R.STICK', 'R.TRIG', 'R.BUMP', 'R.GRIP'],
  left: [
    'L.UP',
    'L.DOWN',
    'L.LEFT',
    'L.RIGHT',
    'L.X',
    'L.Y',
    'L.STICK',
    'L.TRIG',
    'L.BUMP',
    'L.GRIP',
  ],
};

const FACE = new Set(['R.A', 'R.B', 'R.X', 'R.Y', 'L.X', 'L.Y']);

const DPAD = new Set(['L.UP', 'L.DOWN', 'L.LEFT', 'L.RIGHT']);

// which control a drawn clue belongs to: `logical` drawn on `hand`
export function controlOf(hand, logical) {
  if (hand !== 'left' && hand !== 'right') return null;
  const l = String(logical || '');
  let ctl = null;
  if (FACE.has(l)) ctl = 'face';
  else if (DPAD.has(l)) ctl = 'dpad';
  else if (/\.STICK$/.test(l)) ctl = 'stick';
  else if (/\.TRIG$/.test(l)) ctl = 'trig';
  else if (/\.BUMP$/.test(l)) ctl = 'bump';
  else if (/\.GRIP$/.test(l)) ctl = 'grip';
  return ctl && HAND_CTLS[hand].includes(ctl) ? ctl : null;
}

// the logical buttons whose default anchors define a cluster's centre c0 on a hand
export const CLUSTER_MEMBERS = {
  left: { dpad: ['L.UP', 'L.DOWN', 'L.LEFT', 'L.RIGHT'], face: ['L.X', 'L.Y'] },
  right: { face: ['R.A', 'R.B', 'R.X', 'R.Y'] },
};

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

const num = (t, k, d) => (t && fin(Number(t[k])) ? Number(t[k]) : d);

export function pointOffset(table, hand, ctl) {
  return ['x', 'y', 'z'].map((f) => num(table, keyOf(hand, ctl, f), 0));
}

export function clusterParams(table, hand, ctl) {
  const g = (f) => num(table, keyOf(hand, ctl, f), fieldRange(f).def);
  return { c: [g('cx'), g('cy'), g('cz')], r: [g('rx'), g('ry'), g('rz')], s: g('s') };
}

export function isDefault(table, hand, ctl) {
  for (const f of FIELDS[kindOf(ctl)])
    if (Math.abs(num(table, keyOf(hand, ctl, f), fieldRange(f).def) - fieldRange(f).def) > 1e-12)
      return false;
  return true;
}

export function anyMoved(table) {
  for (const hand of ['left', 'right'])
    for (const ctl of HAND_CTLS[hand]) if (!isDefault(table, hand, ctl)) return true;
  return false;
}

// R = Rz * Ry * Rx applied to v (degrees)
export function rotEuler(deg, v) {
  const [a, b, c] = deg.map((d) => (d * Math.PI) / 180);
  const [x, y, z] = v;
  const y1 = y * Math.cos(a) - z * Math.sin(a),
    z1 = y * Math.sin(a) + z * Math.cos(a);
  const x2 = x * Math.cos(b) + z1 * Math.sin(b),
    z2 = -x * Math.sin(b) + z1 * Math.cos(b);
  return [x2 * Math.cos(c) - y1 * Math.sin(c), x2 * Math.sin(c) + y1 * Math.cos(c), z2];
}

export function clusterPoint(p0, c0, par) {
  const d = [p0[0] - c0[0], p0[1] - c0[1], p0[2] - c0[2]].map((v) => v * par.s);
  const r = rotEuler(par.r, d);
  return [c0[0] + par.c[0] + r[0], c0[1] + par.c[1] + r[1], c0[2] + par.c[2] + r[2]];
}

const mean = (list) =>
  [0, 1, 2].map((i) => list.reduce((s, p) => s + p[i], 0) / (list.length || 1));

// the placed anchor of a clue: base = its default anchor, defaultOf(logical) = default anchor of a cluster member on this hand
export function place(base, hand, logical, defaultOf, table = CP) {
  const b = Array.isArray(base) ? base.slice(0, 3) : [0, 0, 0.025];
  const ctl = controlOf(hand, logical);
  if (!ctl || !table || isDefault(table, hand, ctl)) return b;
  if (kindOf(ctl) === 'point') {
    const o = pointOffset(table, hand, ctl);
    return [b[0] + o[0], b[1] + o[1], b[2] + o[2]];
  }
  const members = ((CLUSTER_MEMBERS[hand] && CLUSTER_MEMBERS[hand][ctl]) || [])
    .map((l) => (typeof defaultOf === 'function' ? defaultOf(l) : null))
    .filter(Array.isArray);
  const c0 = members.length ? mean(members) : b;
  return clusterPoint(b, c0, clusterParams(table, hand, ctl));
}

// the clue list for "show all": every canonical control gets a clue, the unbound ones read "(unbound)"
export function allClues(bound) {
  const list = Array.isArray(bound) ? bound.slice() : [];
  const have = new Set(list.map((c) => c && c.logical));
  for (const hand of ['left', 'right']) {
    for (const logical of SHOW_ALL[hand]) {
      if (!have.has(logical)) list.push({ logical, hand, text: '(unbound)' });
    }
  }
  return list;
}

// only the values that differ from the defaults, as the JSON Copy settings prints
export function copyJson(table) {
  const out = {};
  for (const k of CP_KEYS) {
    const [, hand, ctl, f] = k.split('.');
    const v = num(table, k, fieldRange(f).def);
    if (Math.abs(v - fieldRange(f).def) > 1e-12) out[k] = v;
  }
  return JSON.stringify(out);
}

export function keysOf(hand, ctl) {
  return FIELDS[kindOf(ctl)].map((f) => keyOf(hand, ctl, f));
}
