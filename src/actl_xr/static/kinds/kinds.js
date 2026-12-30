import { items } from '../kernel/points.js';

export const KINDS = {};

const KIND_RE = /^[a-z][a-z0-9]{1,15}$/;

const DEBUG = ['cube', 'axes', 'ruler', 'grid', 'pillar', 'pin'];

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

const imports = new Map();

const fromPoint = new Set();

export const plain = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

// `x[<plugin>]` of the listing (xr.session_fields on the server), for the kinds of that plugin
export const flagsOf = (all, plugin) =>
  (plugin && plain(all) && hasOwn(all, plugin) && plain(all[plugin])) || {};

// the kinds of the point that are not in KINDS yet; owners first, so an owned kind finds its owner
function pull() {
  let list;
  try {
    list = items('xr.room_kinds');
  } catch {
    return;
  }
  const todo = list.filter((it) => it && !fromPoint.has(it.kind));
  todo.sort((a, b) => (a.owner ? 1 : 0) - (b.owner ? 1 : 0));
  for (const it of todo) {
    fromPoint.add(it.kind);
    try {
      registerKind(it.kind, it);
    } catch {
      /* a bad item is left out; the boot report of the plugin names it */
    }
  }
}

export function registerKind(kind, entry) {
  const bad = () => {
    throw new Error('bad kind');
  };
  if (typeof kind !== 'string' || !KIND_RE.test(kind) || DEBUG.includes(kind)) bad();
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) bad();
  const hasModule =
    typeof entry.load === 'function' ||
    (typeof entry.module === 'string' && entry.module.length > 0);
  const hasCreate = typeof entry.create === 'function';
  const owned =
    typeof entry.owner === 'string' && hasOwn(KINDS, entry.owner) && entry.owner !== kind;
  if (!hasModule && !hasCreate && !owned) bad();
  if (typeof entry.menu !== 'string' || entry.menu.length > 40) bad();
  KINDS[kind] = {
    module: typeof entry.module === 'string' && entry.module ? entry.module : null,
    create: hasCreate ? entry.create : null,
    menu: entry.menu,
    radius: entry.radius ?? 0.1,
    needsAligned: !!entry.needsAligned,
  };
  if (typeof entry.load === 'function') KINDS[kind].load = entry.load;
  if (typeof entry.plugin === 'string' && entry.plugin) KINDS[kind].plugin = entry.plugin;
  // attach(flags): load the layer when the rooms attach
  if (typeof entry.attach === 'function')
    KINDS[kind].attach = (all) => entry.attach(flagsOf(all, entry.plugin));
  if (typeof entry.guardWrite === 'function') KINDS[kind].guardWrite = entry.guardWrite;
  if (typeof entry.alignSkip === 'function') KINDS[kind].alignSkip = entry.alignSkip;
  if (typeof entry.bounds === 'function') KINDS[kind].bounds = entry.bounds; // bounds(obj): its local box for the near grab
  if (typeof entry.sym === 'string' && entry.sym) KINDS[kind].sym = entry.sym;
  // optional placement fields (see KINDS): only kept when given, so plain entries keep their exact shape
  if (entry.faceUser) KINDS[kind].faceUser = true;
  if (Number.isFinite(entry.max) && entry.max > 0) KINDS[kind].max = entry.max;
  if (typeof entry.label === 'string') KINDS[kind].label = entry.label;
  if (typeof entry.defaultExt === 'function') KINDS[kind].defaultExt = entry.defaultExt;
  if (typeof entry.mode === 'string' && entry.mode) KINDS[kind].mode = entry.mode; // the kind's room mode (an id of xr.modes)
  if (typeof entry.owner === 'string' && hasOwn(KINDS, entry.owner) && entry.owner !== kind)
    KINDS[kind].owner = entry.owner; // owned kind
  return KINDS[kind];
}

export function isExtKind(kind) {
  pull();
  return typeof kind === 'string' && hasOwn(KINDS, kind);
}

// a kind the page can draw and change: a debug shape, or one a plugin registered
export function isKnownKind(kind) {
  return DEBUG.includes(kind) || isExtKind(kind);
}

export function kindEntry(kind) {
  return isExtKind(kind) ? KINDS[kind] : null;
}

// whether a kind is shown in a room mode; an owned kind follows its owner's mode.
export function kindShown(kind, mode) {
  if (!mode || mode === 'none') return true;
  const e = isExtKind(kind) ? KINDS[kind] : null;
  if (!e) return false;
  const own = e.owner ? (isExtKind(e.owner) ? KINDS[e.owner].mode : null) : e.mode;
  return own === mode;
}

export function kindEntries() {
  pull();
  return Object.keys(KINDS)
    .filter((kind) => !KINDS[kind].owner)
    .map((kind) => ({
      kind,
      button: 'kind-' + kind,
      text: KINDS[kind].menu,
      mode: KINDS[kind].mode || null,
      ...(KINDS[kind].sym ? { sym: KINDS[kind].sym } : {}),
    }))
    .sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
}

// the write guards of all kinds, owned ones too, in the order of the kind names
export function kindGuards() {
  pull();
  return Object.keys(KINDS)
    .sort()
    .map((kind) => KINDS[kind].guardWrite)
    .filter(Boolean);
}

export async function loadKind(kind) {
  const entry = kindEntry(kind);
  if (!entry) return null;
  if (typeof entry.create === 'function') return entry.create;
  if (!entry.load && !entry.module) return null;
  const key = kind + '|' + (entry.module || 'load');
  if (imports.has(key)) return imports.get(key);
  // `module` is a URL the page can import (a plugin's own asset path); `load` a function of the plugin that imports it
  const p = Promise.resolve()
    .then(() => (entry.load ? entry.load() : import(entry.module)))
    .then((fn) =>
      typeof fn === 'function'
        ? fn
        : fn && typeof fn.createKindLayer === 'function'
          ? fn.createKindLayer
          : null,
    )
    .catch(() => null);
  imports.set(key, p);
  return p;
}

export { createKindsHost } from './host.js';
