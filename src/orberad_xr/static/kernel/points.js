// The extension points of the headset page. Other plugins add room kinds, modes, menu pages, panels, tuning tables, probes,
// actions, a dictation provider, server events, gallery entries and fit cases here; the core reads them when it needs them, never
// at module load, so the order in which bundles register does not matter. When the page runs inside the program, start-up binds
// these lists to the SDK's points (bindSdk); tests and the gallery use the local lists directly.
export const POINTS = Object.freeze({
  'xr.room_kinds': 'kind',
  'xr.modes': 'id',
  'xr.menu_pages': 'id',
  'xr.panels': 'kind',
  'xr.tuning': 'table',
  'xr.probes': 'id',
  'xr.actions': 'id',
  'xr.dictation': 'id',
  'xr.server_events': 'name',
  'xr.gallery': 'id',
  'xr.fit_cases': 'id',
});

const lists = new Map(Object.keys(POINTS).map((p) => [p, []]));

let sdkPoints = null;

let frozen = false;

function check(point) {
  if (!lists.has(point)) throw new Error('unknown point ' + point);
}

// add one item; a second item with the same key is an error that names both owners
export function contribute(point, item, owner = '') {
  check(point);
  if (frozen) throw new Error('points are frozen');
  if (!item || typeof item !== 'object') throw new Error(point + ': an item is an object');
  const key = POINTS[point];
  const k = item[key];
  if (typeof k !== 'string' || !k) throw new Error(point + ': the item has no ' + key);
  const list = lists.get(point);
  const was = list.find((x) => x.item[key] === k);
  if (was)
    throw new Error(
      point + ': ' + k + ' is given by ' + (was.owner || '?') + ' and ' + (owner || '?'),
    );
  list.push({ item, owner });
  return item;
}

export function items(point) {
  check(point);
  if (sdkPoints) return sdkPoints.items(point);
  return lists.get(point).map((x) => x.item);
}

export function get(point, key) {
  const k = POINTS[point];
  return items(point).find((x) => x && x[k] === key) || null;
}

// The page start-up: define every point on the SDK before the plugins register, then read from it.
export function defineOn(sdk) {
  for (const [name, key] of Object.entries(POINTS)) sdk.points.define(name, { key });
}

export function bindSdk(sdk) {
  sdkPoints = sdk && sdk.points ? sdk.points : null;
}

export function freeze() {
  frozen = true;
}

// tests only: forget every local contribution
export function reset() {
  for (const l of lists.values()) l.length = 0;
  frozen = false;
  sdkPoints = null;
}
