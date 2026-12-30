// The host of the kind layers: loads them, hands them the room's objects and input, and keeps a layer that
// throws, answers nonsense or is slow from breaking the room.
import { KINDS, flagsOf, isExtKind, kindEntry, kindShown, loadKind, plain } from './kinds.js';

// a layer method is synchronous: what an async one returns is no answer, and its rejection is not left unhandled
const answer = (v) => {
  if (v && typeof v.then === 'function') {
    v.then(undefined, () => {});
    return null;
  }
  return v;
};

const point3 = (p) =>
  Array.isArray(p) && p.length >= 3 && p.slice(0, 3).every((x) => Number.isFinite(x)) ? p : null;

// the kinds an owner kind answers for (a pot kind may own a trellis kind, for example)
const ownedBy = (kind) => Object.keys(KINDS).filter((k) => KINDS[k].owner === kind);

function kindApi(api, kind, groupFor) {
  const base = api || {};
  const own = ownedBy(kind);
  const mine = (k) => k === kind || own.includes(k);
  return new Proxy(base, {
    get(target, prop, recv) {
      if (prop === 'parent') return groupFor(kind);
      if (prop === 'flags') return flagsOf(target.flags, KINDS[kind] && KINDS[kind].plugin);
      if (prop === 'objects') {
        return () => {
          const list = typeof target.objects === 'function' ? target.objects() : [];
          return (Array.isArray(list) ? list : []).filter((o) => o && mine(o.kind));
        };
      }
      if (prop === 'beginPlace') {
        return (opts) =>
          typeof target.beginPlace === 'function'
            ? target.beginPlace(opts && own.includes(opts.kind) ? opts.kind : kind, opts || {})
            : false;
      }
      if (prop === 'addObject') {
        return (roomPos, opts) =>
          typeof target.addObject === 'function'
            ? target.addObject(
                opts && own.includes(opts.kind) ? opts.kind : kind,
                roomPos,
                opts || {},
              )
            : null;
      }
      return Reflect.get(target, prop, recv);
    },
  });
}

export function createKindsHost(api) {
  const layers = new Map(); // kind -> layer
  const attempts = new Map(); // kind -> Promise<boolean> (module loaded / createKindLayer called once)
  const groups = new Map(); // base kind (the owner for an owned kind) -> THREE.Group per host (mode isolation)
  let latestObjects = null;
  let latestCtx = {};
  let disposed = false;
  let curMode = 'none';

  function groupFor(kind) {
    const ent = kindEntry(kind);
    const k = ent && ent.owner ? ent.owner : kind;
    if (groups.has(k)) return groups.get(k);
    const base = api || {};
    const THREE = base.THREE;
    const parent = base.parent;
    if (!THREE || typeof THREE.Group !== 'function' || !parent || typeof parent.add !== 'function')
      return parent;
    let g;
    try {
      g = new THREE.Group();
    } catch {
      return parent;
    }
    g.name = 'kind-' + k;
    try {
      parent.add(g);
    } catch {
      return parent;
    }
    g.visible = kindShown(k, curMode);
    groups.set(k, g);
    return g;
  }

  function objectsOf(kind, all) {
    const mine = [kind, ...ownedBy(kind)];
    return (Array.isArray(all) ? all : []).filter((o) => o && mine.includes(o.kind));
  }
  function syncLayer(kind, layer) {
    if (!layer || typeof layer.sync !== 'function') return;
    try {
      answer(layer.sync(objectsOf(kind, latestObjects || []), latestCtx || {}));
    } catch {
      /* a kind layer never breaks the room */
    }
  }
  function tellMode(layer) {
    if (curMode === 'none' || !layer || typeof layer.onMode !== 'function') return;
    try {
      answer(layer.onMode(curMode));
    } catch {
      /* ignore */
    }
  }
  function ensure(kind) {
    if (layers.has(kind)) return Promise.resolve(true);
    if (!isExtKind(kind)) return Promise.resolve(false);
    // an owned kind has no layer: its owner's layer answers for it
    const ent0 = kindEntry(kind);
    if (ent0 && ent0.owner) return ensure(ent0.owner);
    if (attempts.has(kind)) return attempts.get(kind);
    const entry = kindEntry(kind);
    if (entry && typeof entry.create === 'function') {
      // A create function (tests) is synchronous: the layer exists right away so sync() can call it at once.
      let layer = null;
      try {
        layer = entry.create(kindApi(api, kind, groupFor));
      } catch {
        layer = null;
      }
      if (layer && typeof layer === 'object') {
        layers.set(kind, layer);
        tellMode(layer);
      }
      const p = Promise.resolve(!!layer);
      attempts.set(kind, p);
      return p;
    }
    const p = (async () => {
      const fn = await loadKind(kind);
      if (typeof fn !== 'function') return false;
      let layer = null;
      try {
        layer = fn(kindApi(api, kind, groupFor));
      } catch {
        return false;
      }
      if (!layer || typeof layer !== 'object') return false;
      if (disposed) {
        try {
          if (typeof layer.dispose === 'function') layer.dispose();
        } catch {
          /* ignore */
        }
        return false;
      }
      layers.set(kind, layer);
      tellMode(layer);
      if (latestObjects !== null) syncLayer(kind, layer);
      return true;
    })();
    attempts.set(kind, p);
    return p;
  }
  function sync(objects, ctx) {
    latestObjects = Array.isArray(objects) ? objects : [];
    latestCtx = ctx && typeof ctx === 'object' ? ctx : {};
    const present = new Set();
    for (const o of latestObjects) {
      if (o && isExtKind(o.kind)) present.add(o.kind);
    }
    for (const kind of present) {
      if (!layers.has(kind)) {
        ensure(kind).catch(() => {});
      }
    }
    for (const [kind, layer] of layers) syncLayer(kind, layer);
  }
  function pick(origin, dir) {
    let best = null;
    for (const [kind, layer] of layers) {
      if (!kindShown(kind, curMode)) continue;
      if (!layer || typeof layer.pick !== 'function') continue;
      let hit = null;
      try {
        hit = answer(layer.pick(origin, dir));
      } catch {
        hit = null;
      }
      if (!hit || typeof hit !== 'object' || typeof hit.id !== 'string' || !hit.id) continue;
      const dist = Number(hit.dist);
      if (!Number.isFinite(dist)) continue;
      if (!best || dist < best.dist) {
        best = { kind, id: hit.id, dist, point: point3(hit.point) };
      }
    }
    return best;
  }
  function onInput(ev, info) {
    for (const [kind, layer] of layers) {
      if (!kindShown(kind, curMode)) continue;
      if (!layer || typeof layer.onInput !== 'function') continue;
      let got = false;
      try {
        got = answer(layer.onInput(ev, info));
      } catch {
        got = false;
      }
      if (got) return true;
    }
    return false;
  }
  function ghost(kind, obj) {
    const layer = layers.get(kind);
    if (!layer || typeof layer.ghost !== 'function') return false;
    try {
      return !!answer(layer.ghost(obj));
    } catch {
      return false;
    }
  }
  function frame(now, head) {
    for (const [, layer] of layers) {
      if (!layer || typeof layer.frame !== 'function') continue;
      try {
        answer(layer.frame(now, head));
      } catch {
        /* ignore */
      }
    }
  }
  // Server-sent events a kind may follow (see xr.server_events); layers without onServer ignore them.
  function server(evt) {
    for (const [, layer] of layers) {
      if (!layer || typeof layer.onServer !== 'function') continue;
      try {
        answer(layer.onServer(evt));
      } catch {
        /* ignore */
      }
    }
  }
  // a kind may claim a grip before the near grabs / pinches see it, and the stick while it holds something
  function claimGrip(hand) {
    for (const [kind, layer] of layers) {
      if (!kindShown(kind, curMode)) continue;
      if (!layer || typeof layer.claimGrip !== 'function') continue;
      let got = false;
      try {
        got = !!answer(layer.claimGrip(hand));
      } catch {
        got = false;
      }
      if (got) return true;
    }
    return false;
  }
  function stickClaim(hand) {
    for (const [kind, layer] of layers) {
      if (!kindShown(kind, curMode)) continue;
      if (!layer || typeof layer.stickClaim !== 'function') continue;
      let got = null;
      try {
        got = answer(layer.stickClaim(hand));
      } catch {
        got = null;
      }
      // 'room-point' and 'room-far' are the claims of the room tools themselves (rooms/ctlinput.js)
      if (typeof got === 'string' && got && got !== 'room-point' && got !== 'room-far') return got;
    }
    return null;
  }
  function stick(ev) {
    for (const [kind, layer] of layers) {
      if (!kindShown(kind, curMode)) continue;
      if (!layer || typeof layer.onStick !== 'function') continue;
      let got = false;
      try {
        got = !!answer(layer.onStick(ev));
      } catch {
        got = false;
      }
      if (got) return true;
    }
    return false;
  }
  // the room mode changed ('none' or an id of xr.modes); every loaded layer hears it, and B/Y goes to the first that takes it
  function mode(m) {
    curMode = typeof m === 'string' ? m : 'none';
    for (const [kind, group] of groups) {
      try {
        group.visible = kindShown(kind, curMode);
      } catch {
        /* ignore */
      }
    }
    for (const [, layer] of layers) {
      if (!layer || typeof layer.onMode !== 'function') continue;
      try {
        answer(layer.onMode(m));
      } catch {
        /* ignore */
      }
    }
  }
  function back(hand) {
    for (const [kind, layer] of layers) {
      if (!kindShown(kind, curMode)) continue;
      if (!layer || typeof layer.onBack !== 'function') continue;
      let got = false;
      try {
        got = !!answer(layer.onBack(hand));
      } catch {
        got = false;
      }
      if (got) return true;
    }
    return false;
  }
  // the rooms host routes logical actions to the active mode layer's button(action, hand, phase).
  function button(action, hand, phase) {
    const act = String(action || '');
    if (!act) return false;
    for (const [kind, layer] of layers) {
      if (!kindShown(kind, curMode)) continue;
      if (!layer || typeof layer.button !== 'function') continue;
      let got = false;
      try {
        got = !!answer(layer.button(act, hand, phase));
      } catch {
        got = false;
      }
      if (got) return true;
    }
    return false;
  }
  // the active layer's mode table / label texts (for the button clues); guarded, a layer may not export them
  function layerValue(method) {
    for (const [kind, layer] of layers) {
      if (!kindShown(kind, curMode)) continue;
      if (!layer || typeof layer[method] !== 'function') continue;
      try {
        const v = plain(answer(layer[method]()));
        if (v) return v;
      } catch {
        /* ignore */
      }
    }
    return null;
  }
  function bindings() {
    return layerValue('bindings');
  }
  function labels() {
    return layerValue('labels');
  }
  // the layers' own perf rows (layer perf() -> {line, data}), keyed by kind: the Debug log and the probe carry them
  function perf() {
    const out = [];
    for (const [kind, layer] of layers) {
      if (!layer || typeof layer.perf !== 'function') continue;
      try {
        const v = answer(layer.perf());
        if (v && typeof v.line === 'string')
          // the data goes into the probe report: what JSON cannot carry drops the entry here
          out.push({ key: kind, line: v.line, data: JSON.parse(JSON.stringify(v.data ?? null)) });
      } catch {
        /* ignore */
      }
    }
    return out;
  }
  async function open(kind) {
    const ok = await ensure(kind);
    if (!ok) return false;
    const layer = layers.get(kind);
    if (!layer || typeof layer.openPage !== 'function') return false;
    try {
      const res = await layer.openPage();
      return res !== false;
    } catch {
      return false;
    }
  }
  // a kind that can draw its page inside the Room panel answers hostPage() with {id, spec(), press(b), hide()}
  async function hosted(kind) {
    const ok = await ensure(kind);
    const layer = ok ? layers.get(kind) : null;
    if (!layer || typeof layer.hostPage !== 'function') return null;
    try {
      return layer.hostPage() || null;
    } catch {
      return null;
    }
  }
  // A server event for one kind: loads the layer when needed, then hands it the event.
  async function event(kind, d) {
    const ok = await ensure(kind);
    const layer = ok ? layers.get(kind) : null;
    if (!layer || typeof layer.onServer !== 'function') return false;
    try {
      return answer(layer.onServer(d)) !== false;
    } catch {
      return false;
    }
  }
  function hooks() {
    const out = {};
    for (const [kind, layer] of layers) {
      if (!layer) {
        out[kind] = null;
        continue;
      }
      try {
        out[kind] = typeof layer.hook === 'function' ? answer(layer.hook()) : null;
      } catch {
        out[kind] = null;
      }
    }
    return out;
  }
  function dispose() {
    disposed = true;
    for (const [, layer] of layers) {
      if (layer && typeof layer.dispose === 'function') {
        try {
          answer(layer.dispose());
        } catch {
          /* ignore */
        }
      }
    }
    for (const group of groups.values()) {
      try {
        if (group.parent && typeof group.parent.remove === 'function') group.parent.remove(group);
      } catch {
        /* ignore */
      }
    }
    groups.clear();
    layers.clear();
    attempts.clear();
    latestObjects = null;
    latestCtx = {};
  }
  return {
    ensure,
    has: (kind) => layers.has(kind),
    sync,
    pick,
    onInput,
    claimGrip,
    stickClaim,
    stick,
    mode,
    back,
    button,
    bindings,
    labels,
    perf,
    ghost,
    frame,
    server,
    open,
    hosted,
    event,
    hooks,
    dispose,
  };
}
