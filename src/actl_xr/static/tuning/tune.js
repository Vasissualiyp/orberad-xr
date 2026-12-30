// The Tuning panel's one table. Every slider names a field of a constants table (ALYX, FLICK2, PHYS, ...) and its range; the
// defaults ARE those tables' values (read once, at load), so changing a default later is one edit in its own module. `apply`
// writes a value set into the tables (missing keys go back to the default), so every pure function that reads `P = ALYX` etc. sees
// the tuned number without new plumbing. Values are saved per device through /api/x/xr/tuning; tuning.py mirrors the ranges and
// checks them on the server, tests/test_tuning.py holds the two against each other. Pure apart from `apply`.
import { LABEL } from '../fleet/labels.js';
import { PHYS } from '../fleet/phys.js';
import { FLOOR, SPACE, WORLDROT } from '../fleet/space.js';
import { ALYX } from '../grab/alyx.js';
import { ARC } from '../grab/arc.js';
import { FOLD } from '../grab/fold.js';
import { GRAB } from '../grab/grab.js';
import { FLICK2, GRAV } from '../grab/gravity.js';
import { IMM } from '../grab/immerse.js';
import { JITTER } from '../grab/jitter.js';
import { PROT } from '../grab/pgrab.js';
import { READY } from '../grab/ready.js';
import { RELAX } from '../grab/relax.js';
import { ROT3 } from '../grab/scale.js';
import { AMB } from '../grab/spin.js';
import { SPRING } from '../grab/spring.js';
import { SWIM } from '../grab/swim.js';
import { THROW } from '../grab/throw.js';
import { TIP } from '../grab/tip.js';
import { BTN } from '../input/buttons.js';
import { CP, CP_PAGE } from '../input/cluepos.js';
import { HAP } from '../input/haptic.js';
import { MENUG } from '../input/menugest.js';
import { STICKAX } from '../input/stickaxis.js';
import {
  D,
  LAYOUT3D,
  POINTSTICK,
  RASTER,
  ROOMTIP,
  ROTFILTER,
  STICK,
  USER,
} from '../kernel/dims.js';
import { items } from '../kernel/points.js';
import { ROOMQ } from '../kernel/quality.js';
import { CONT } from '../math/cont.js';
import { NEAR } from '../math/near.js';
import { TARGET } from '../math/target.js';
import { HL } from '../scene/hl.js';
import { PICK } from '../scene/look.js';
import { SHOT } from '../scene/shot.js';
import { ROWS } from './rows.js';
import { CAP } from '../ui/btncap.js';
import { UIFB } from '../ui/feedback.js';
import { setPpd } from '../ui/panelsize.js';
import { UPLOAD } from '../ui/upload.js';
import { ZOOMC } from '../ui/zoom.js';

// PIVOT (the room module) stays out of the boot chunk: mirrored inline, the room module adoptTable()s its own
const PIVOT = { minSamples: 30, minSpreadDeg: 30, maxRmsCm: 1.0, seconds: 4 };

// CLUES (ctl/clues.js, show 0 = look / 1 = always) is mirrored inline too; the module adoptTable()s its own
const CLUES = { on: 1, show: 0, lookDeg: 28, size: 0.012 };

const TABLES = {
  ROOMQ,
  ALYX,
  ARC,
  FLICK2,
  GRAV,
  PHYS,
  ROT3,
  NEAR,
  D,
  USER,
  STICK,
  WORLDROT,
  RASTER,
  FLOOR,
  ROOMTIP,
  POINTSTICK,
  RELAX,
  GRAB,
  READY,
  JITTER,
  THROW,
  TARGET,
  SPACE,
  ROTFILTER,
  MENUG,
  SHOT,
  STICKAX,
  IMM,
  PROT,
  ZOOMC,
  SWIM,
  TIP,
  HL,
  LABEL,
  SPRING,
  CONT,
  FOLD,
  AMB,
  PICK,
  LAYOUT3D,
  UIFB,
  HAP,
  BTN,
  PIVOT,
  CLUES,
  CP,
  CAP,
};

// TUNE, KEYS and PAGES grow when another plugin adds a table (xr.tuning); they never shrink, and the core rows come first
const rowOf = ([key, t, field, min, max, step, label, page]) =>
  Object.freeze({ key, table: t, field, min, max, step, label, page, def: TABLES[t][field] });

export const TUNE = Object.fromEntries(ROWS.map((r) => [r[0], rowOf(r)]));

export const KEYS = ROWS.map((r) => r[0]);

export const PAGES = [...new Set(ROWS.map((r) => r[7]))].filter((p) => p !== CP_PAGE); // the clue positions page is not a Tuning topic

const added = new Set();

const TUNE_KEY = /^[a-z][a-zA-Z0-9]*\.[a-zA-Z][a-zA-Z0-9]*$/;

// One table of another plugin (an item of xr.tuning): {table, values, rows: [[key, field, min, max, step, label, page]]}. `values`
// is the plugin's own constants object, so its pure functions read the tuned numbers as the core's do. Throws on a bad row; a key
// or table name that is taken is an error naming it.
export function addTable({ table, values, rows } = {}) {
  if (typeof table !== 'string' || !/^[A-Z][A-Z0-9_]{1,23}$/.test(table))
    throw new Error('bad tuning table name');
  if (TABLES[table] || added.has(table)) throw new Error('tuning table ' + table + ' exists');
  if (!values || typeof values !== 'object' || !Array.isArray(rows))
    throw new Error('tuning table ' + table + ': values and rows');
  const fresh = [];
  for (const r of rows) {
    const [key, field, min, max, step, label, page] = Array.isArray(r) ? r : [];
    if (
      typeof key !== 'string' ||
      !TUNE_KEY.test(key) ||
      TUNE[key] ||
      fresh.some((x) => x[0] === key)
    )
      throw new Error('tuning key ' + key + ' is bad or taken');
    if (!fin(values[field]) || !fin(min) || !fin(max) || !fin(step) || !(min < max) || !(step > 0))
      throw new Error('tuning key ' + key + ': numbers');
    if (typeof label !== 'string' || !label || typeof page !== 'string' || !page)
      throw new Error('tuning key ' + key + ': label and page');
    fresh.push([key, table, field, min, max, step, label, page]);
  }
  TABLES[table] = values;
  added.add(table);
  for (const r of fresh) {
    ROWS.push(r);
    TUNE[r[0]] = rowOf(r);
    KEYS.push(r[0]);
    if (!PAGES.includes(r[7])) PAGES.push(r[7]);
  }
  return fresh.length;
}

// the tables of the point xr.tuning that are not in yet (called at the start of the controller,
// when the plugins of the page have registered and before the saved values are read)
export function pullTables(list = items('xr.tuning')) {
  let n = 0;
  for (const it of Array.isArray(list) ? list : []) {
    if (!it || added.has(it.table)) continue;
    try {
      n += addTable(it);
    } catch (err) {
      console.warn('xr tuning: ' + (err && err.message));
    }
  }
  return n;
}

export const defaults = () => Object.fromEntries(KEYS.map((k) => [k, TUNE[k].def]));

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

const decimals = (s) => {
  const t = String(s);
  const i = t.indexOf('.');
  return i < 0 ? 0 : t.length - i - 1;
};

// one value: clamped to its range and rounded to its step's decimals; null for an unknown key or a non-number
export function clampOne(key, v) {
  const r = TUNE[key];
  const x = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (!r || !fin(x)) return null;
  const c = Math.max(r.min, Math.min(r.max, x));
  const n = Math.max(decimals(r.step), 4);
  return Number(c.toFixed(n));
}

// a stored or pasted set: only known keys with finite numbers, clamped; values equal to the default are dropped (so a later default
// change reaches every device that never moved that slider)
export function clean(values) {
  const out = {};
  if (!values || typeof values !== 'object' || Array.isArray(values)) return out;
  for (const k of KEYS) {
    if (!(k in values)) continue;
    const v = clampOne(k, values[k]);
    if (v != null && Math.abs(v - TUNE[k].def) > 1e-12) out[k] = v;
  }
  return out;
}

export const valueOf = (values, key) =>
  values && key in values && fin(values[key]) ? values[key] : TUNE[key] ? TUNE[key].def : null;

// a slider step: -1 / +1 a step, or a bar segment `seg` of `n` (0..n-1) sets the value to that fraction of the range
export function stepValue(key, cur, dir) {
  const r = TUNE[key];
  return clampOne(key, (fin(cur) ? cur : r.def) + dir * r.step);
}

export function segValue(key, seg, n = 10) {
  const r = TUNE[key];
  return clampOne(key, r.min + ((r.max - r.min) * Math.max(0, Math.min(n - 1, seg))) / (n - 1));
}

export function segOf(key, v, n = 10) {
  const r = TUNE[key];
  return Math.round(
    ((Math.max(r.min, Math.min(r.max, v)) - r.min) / (r.max - r.min || 1)) * (n - 1),
  );
}

// the JSON the user pastes back ("make these the defaults"): only what differs from the defaults, sorted
export function copyText(values) {
  const c = clean(values);
  return JSON.stringify(
    Object.fromEntries(
      Object.keys(c)
        .sort()
        .map((k) => [k, c[k]]),
    ),
  );
}

// a lazily loaded module's own constants object takes a table's place (its current, possibly tuned, values are copied in), so
// later apply() calls reach it: a lazily loaded module of another plugin, which this file cannot import, reads its own object
// a slider drag shows its value at once (the table only; the release saves it through setTuning)
export function setLive(key, v) {
  const r = TUNE[key];
  const x = clampOne(key, v);
  if (!r || x == null) return null;
  TABLES[r.table][r.field] = x;
  return x;
}

export function adoptTable(name, obj) {
  const cur = TABLES[name];
  if (!cur || !obj || typeof obj !== 'object' || cur === obj) return false;
  for (const k of KEYS) {
    const r = TUNE[k];
    if (r.table === name) obj[r.field] = cur[r.field];
  }
  TABLES[name] = obj;
  return true;
}

// write a value set into the constants tables (every key: its value or its default)
export function apply(values) {
  const c = clean(values);
  for (const k of KEYS) {
    const r = TUNE[k];
    TABLES[r.table][r.field] = k in c ? c[k] : r.def;
  }
  // the DPI raster density and the per-frame upload budget live in modules that do not import the tables
  setPpd(RASTER.ppd);
  UPLOAD.mpx = RASTER.uploadMpx;
  return c;
}
